// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.
//! Distances compare the raw takes. The audition player's gain adjustment
//! is for listening only and never enters the ranking.
use super::{Reply, Tools, Value, json, required, rows};
use std::time::{Duration, Instant};

pub(super) const FILTERS: [&str; 7] = [
    "gain_db",
    "dynamics_db",
    "brightness_hz",
    "width_percent",
    "sustain_db",
    "cost_blocks",
    "deadline_percent_p95",
];
pub(super) const BANDS: [&str; 6] = ["lows", "low_mids", "mids", "high_mids", "presence", "fizz"];
pub(super) fn round(x: f64) -> f64 {
    (x * 100.).round() / 100.
}

fn difference(a: &Value, b: &Value, key: &str) -> Option<f64> {
    Some(round(b[key].as_f64()? - a[key].as_f64()?))
}

fn features(take: &Value, live: &Value) -> Value {
    let m = &take["measurements"];
    let dry = &m["di"]["signal"];
    let gain = difference(dry, m, "rms_dbfs");
    let d = &take["details"];
    let cost = d["captures"]
        .as_array()
        .zip(d["effects"].as_array())
        .map(|(a, b)| a.len() + b.len());
    json!({"gain_db":gain,"dynamics_db":m["loud_to_soft_db"],"brightness_hz":m["centre_hz"],
        "width_percent":m["width_percent"],"sustain_db":m["sustain_db"],"attack_ms":m["attack_ms"],
        "cost_blocks":cost,"cpu_percent":null,"deadline_percent_p95":(live["matching_label"]==take["label"]).then_some(&live["deadline_percent_p95"]),"raw_lufs":take["raw_lufs"],"preview_gain_db":take["gain_db"]})
}

pub(super) fn diagnosis(m: &Value) -> Value {
    let mut checks = vec![];
    let above = |key: &str, limit: f64| m[key].as_f64().is_some_and(|v| v >= limit);
    if above("peak_dbfs", -1.) {
        checks.push("Very little output headroom. Reduce the scene output, then check earlier stages for clipping.");
    }
    if above("mono_loss_db", 3.) {
        checks.push("Mono loses at least 3 dB. Audition one parallel lane at a time to isolate possible cancellation.");
    }
    if above("pause_noise_db", -50.) {
        checks.push("Noise in pauses is within 50 dB of playing. Compare the dry track before moving the gate.");
    }
    if m["sustain_db"].as_f64().is_some_and(|v| v < -30.) {
        checks.push(
            "Fast decay. Compare the same DI with the gate bypassed before calling it a cutoff.",
        );
    }
    if above("squash_db", 6.) {
        checks.push("Considerable compression. Compare with one gain stage bypassed.");
    }
    json!({"checks":checks,"peak_dbfs":m["peak_dbfs"],"mono_loss_db":m["mono_loss_db"],
        "pause_noise_db":m["pause_noise_db"],"sustain_db":m["sustain_db"],"squash_db":m["squash_db"],
        "unknown":"A missing pause or onset leaves noise or decay unknown. A solo take cannot establish masking in a mix."})
}

fn accepts(features: &Value, filters: &Value) -> Result<bool, String> {
    if filters.is_null() {
        return Ok(true);
    }
    let mut accepted = true;
    for (key, range) in filters.as_object().ok_or("Use named measurement ranges.")? {
        if !FILTERS.contains(&key.as_str()) {
            return Err(format!("Unknown measurement {key}."));
        }
        let Some([lo, hi]) = range.as_array().map(Vec::as_slice) else {
            return Err("Each range needs [minimum,maximum].".into());
        };
        if !(lo.is_null() || lo.is_number()) || !(hi.is_null() || hi.is_number()) {
            return Err("Use numbers or null for range endpoints.".into());
        }
        let (min, max) = (
            lo.as_f64().unwrap_or(f64::NEG_INFINITY),
            hi.as_f64().unwrap_or(f64::INFINITY),
        );
        if min > max {
            return Err("Minimum exceeds maximum.".into());
        }
        accepted &= features[key]
            .as_f64()
            .is_some_and(|n| (min..=max).contains(&n));
    }
    Ok(accepted)
}

fn distance(target: &Value, m: &Value, takes: &[Value]) -> Reply {
    let mut bands = json!({});
    let mut sum = 0.;
    for name in BANDS {
        let level = |v: &Value| {
            v["regions_db"][name]
                .as_f64()
                .map(|x| x.max(-60.))
                .ok_or("Missing frequency measurements.")
        };
        let delta = level(m)? - level(target)?;
        bands[name] = round(delta).into();
        sum += delta * delta;
    }
    let spectral = (sum / BANDS.len() as f64).sqrt();
    let mut weight = 1;
    let mut total = spectral / 6.;
    let mut missing = Vec::new();
    let mut excluded = Vec::new();
    let mut delta = json!({"bands_db":bands,"spectral_rms_db":round(spectral)});
    // Each term contributes one unit for the stated difference. Missing
    // measurements remain unknown rather than implying an exact match.
    for (key, scale) in [
        ("attack_ms", 30.),
        ("punch_db", 6.),
        ("loud_to_soft_db", 6.),
        ("width_percent", 25.),
        ("sustain_db", 6.),
        ("ring_out_seconds", 0.5),
    ] {
        let gap = difference(target, m, key);
        delta[key] = json!(gap);
        // A truncated tail is a lower bound. Use the same denominator for
        // every take, including the unfiltered baseline.
        let usable = |v: &Value| {
            v[key].is_number() && (key != "ring_out_seconds" || v["still_ringing"] != true)
        };
        if let Some(x) = gap {
            if usable(target) && usable(m) && takes.iter().all(|t| usable(&t["measurements"])) {
                total += x.abs() / scale;
                weight += 1;
                continue;
            }
        } else {
            missing.push(key);
        }
        excluded.push(key);
    }
    Ok(
        json!({"distance":round(total/f64::from(weight)),"delta":delta,"missing":missing,"excluded_from_score":excluded}),
    )
}

fn ranking(
    takes: &[Value],
    target: &Value,
    filters: &Value,
    baseline: &Value,
    section: &Value,
    live: &Value,
) -> Reply {
    let mut candidates = Vec::new();
    let mut points = Vec::new();
    let mut reasons = Vec::new();
    if section["song"].is_string() {
        reasons.push("The reference performance may differ. Layered guitars and bleed cannot be separated by these measurements.");
        if section["part"] != "guitar" {
            reasons.push("Other instruments may mask the guitar.");
        }
    }
    for (key, why) in [
        ("layered", "Layered takes reported."),
        ("bleed", "Bleed reported."),
        ("unlike_playing", "Unlike picking or phrasing reported."),
    ] {
        if section[key] == true {
            reasons.push(why);
        }
    }
    if target["still_ringing"] == true
        || takes
            .iter()
            .any(|v| v["measurements"]["still_ringing"] == true)
    {
        reasons
            .push("A tail was still ringing at the end of the recording. Tail length is excluded.");
    }
    if super::reference::short(section, target) {
        reasons.push("The song ended before the requested section finished.");
    }
    let mut baseline_distance = None;
    for take in takes {
        let f = features(take, live);
        let m = &take["measurements"];
        let mut item = distance(target, m, takes)?;
        if take["label"] == baseline["label"] {
            baseline_distance = item["distance"].as_f64();
        }
        if !accepts(&f, filters)? {
            continue;
        }
        points
            .push(json!({"label":take["label"],"x_hz":f["brightness_hz"],"y_db":f["dynamics_db"]}));
        item["features"] = f;
        item["diagnosis"] = diagnosis(m);
        for key in [
            "label",
            "name",
            "scene",
            "scene_name",
            "revision",
            "original",
        ] {
            item[key] = take[key].clone();
        }
        candidates.push(item);
    }
    candidates.sort_by(|a, b| {
        a["distance"]
            .as_f64()
            .unwrap_or_default()
            .total_cmp(&b["distance"].as_f64().unwrap_or_default())
    });
    if !target["attack_ms"].is_number()
        || !target["sustain_db"].is_number()
        || takes.iter().any(|t| {
            !t["measurements"]["attack_ms"].is_number()
                || !t["measurements"]["sustain_db"].is_number()
        })
    {
        reasons.push("A full rise or sustain window was missing. Compare the notes by ear.");
    }
    let best = candidates.first().and_then(|v| v["distance"].as_f64());
    let tie = best.is_some() && best == candidates.get(1).and_then(|v| v["distance"].as_f64());
    let improvement = best.zip(baseline_distance).map(|(a, b)| round(b - a));
    let shortlist: Vec<_> = candidates
        .iter()
        .map(|v| json!({"revision":v["revision"],"scene":v["scene"]}))
        .collect();
    Ok(
        json!({"target":section,"seconds_measured":target["seconds"],"map":points,"neighbours":candidates,"baseline_distance":baseline_distance,"improvement":improvement,"tie":tie,
        "stop": if best.is_none() {"No qualifying sound."} else if tie {"Tie. Blind listening can decide."} else if improvement.is_some_and(|d| d<=0.) {"No improvement over baseline."} else {"Three-take budget exhausted. Audition the shortlist before another change."},
        "confidence":if reasons.is_empty(){"same passage"}else{"limited"},"reasons":reasons,
        "shortlist":shortlist}),
    )
}

pub(super) fn explore(
    t: &mut Tools,
    args: &Value,
    takes: &[Value],
    baseline: &Value,
    live: &Value,
) -> Reply {
    let default = [json!({"label":baseline["label"]})];
    let mix = args["action"] == "mix";
    let sections = if args["action"] == "match" || mix {
        rows(args, "sections")
    } else {
        &default
    };
    if !(1..=4).contains(&sections.len()) {
        return Err("Choose one to four reference sections.".into());
    }
    let start = Instant::now();
    let mut results = Vec::new();
    for section in sections {
        if mix && !section["song"].is_string() {
            return Err("Choose a backing song or stem to check overlap.".into());
        }
        let report;
        let target = if section["song"].is_string() {
            if section.get("label").is_some() {
                return Err("Choose a song or a take per section.".into());
            }
            let seconds = section
                .get("seconds")
                .map_or(Some(4.), Value::as_f64)
                .filter(|s| (2.0..=20.0).contains(s))
                .ok_or("Use 2 to 20 seconds.")?;
            let offset = section
                .get("start")
                .map_or(Some(0.), Value::as_f64)
                .filter(|s| *s >= 0.)
                .ok_or("Use a nonnegative start time.")?;
            if start.elapsed() > Duration::from_secs(20) {
                break;
            }
            report=t.device()?.post("listen",&json!({"kind":"song","song":required(section,"song")?,"part":section["part"],"start":offset,"seconds":seconds}))?;
            &report
        } else {
            let take = takes
                .iter()
                .find(|v| section["label"] == v["label"])
                .ok_or("Supply a reference song or a revealed take label.")?;
            &take["measurements"]
        };
        results.push(if mix {
            super::reference::overlap(takes, target, section)?
        } else {
            ranking(takes, target, &args["filters"], baseline, section, live)?
        });
    }
    if mix {
        return Ok(
            json!({"sections":results,"remaining_sections":&sections[results.len()..],
            "method":"Per band, the smaller of each signal’s energy shares, in percent. Large overlaps suggest masking. This does not measure the actual mix level, timing or audibility.",
            "next":"After reveal, choose Preview backing in DI and reamps. Set the backing start to the same offset, then toggle Mute backing to compare at a fixed guitar level. The browser plays a mono backing excerpt."}),
        );
    }
    let overall = if results.len() == sections.len() {
        super::reference::overall(&results, baseline)
    } else {
        Value::Null
    };
    Ok(
        json!({"overall":overall,"baseline":baseline["label"],"remaining_sections":&sections[results.len()..],"sections":results,
        "method":"Lower is closer. Mean absolute differences in units of 6 dB spectral RMS, 30 ms attack, 6 dB punch, 6 dB dynamics, 25 width points, 6 dB sustain and 0.5 s ring-out. Only terms measured in the target and every take count for each section. Equal weight per section. Sustain compares the next 100–300 ms to peak. Gain compares raw output RMS to recorded DI. Block count estimates cost. The optional p95 measurement is the current rig’s share of its audio deadline.",
        "next":"Send remaining sections separately. For a new blind test use audition with the original first and two alternatives, after the player discards the old comparison. A tie or rejection is valid."}),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn identical_spectrum_does_not_hide_a_slower_attack_or_shorter_sustain() {
        let mut a = json!({"attack_ms":10.,"sustain_db":-3.,"lufs":-20.});
        for key in BANDS {
            a["regions_db"][key] = (-10.).into();
        }
        let mut b = a.clone();
        b["lufs"] = (-30.).into();
        assert_eq!(distance(&a, &b, &[]).unwrap()["distance"], 0.);
        b["attack_ms"] = 40.into();
        b["sustain_db"] = (-9.).into();
        let result = distance(&a, &b, &[]).unwrap();
        assert_eq!(result["delta"]["spectral_rms_db"], 0.);
        assert_eq!(result["distance"], 0.67);
        b["attack_ms"] = Value::Null;
        assert!(distance(&a, &b, &[]).unwrap()["delta"]["attack_ms"].is_null());
    }
    #[test]
    fn missing_attack_and_truncated_decay_cannot_reward_one_candidate() {
        let mut target = json!({"attack_ms":10,"ring_out_seconds":0.2});
        for band in BANDS {
            target["regions_db"][band] = (-10.).into();
        }
        let mut a = target.clone();
        a["attack_ms"] = 100.into();
        let mut b = target.clone();
        b["attack_ms"] = Value::Null;
        b["ring_out_seconds"] = 2.into();
        b["still_ringing"] = true.into();
        let takes = [json!({"measurements":a}), json!({"measurements":b})];
        let d = distance(&target, &a, &takes).unwrap();
        assert_eq!(d["distance"], 0.);
        assert_eq!(d["delta"]["attack_ms"], 90.);
        assert_eq!(distance(&target, &b, &takes).unwrap()["distance"], 0.);
        assert!(
            rows(&d, "excluded_from_score")
                .iter()
                .any(|v| v == "ring_out_seconds")
        );
    }

    #[test]
    fn measured_cost_filter_excludes_untimed_takes() {
        let live = json!({"matching_label":"A","deadline_percent_p95":20});
        let filter = json!({"deadline_percent_p95":[0,20]});
        assert!(accepts(&features(&json!({"label":"A"}), &live), &filter).unwrap());
        assert!(!accepts(&features(&json!({"label":"B"}), &live), &filter).unwrap());
    }

    #[test]
    fn unknown_is_not_zero_and_ranges_are_inclusive() {
        let f = json!({"gain_db":0.});
        assert!(accepts(&f, &json!({"gain_db":[null,0]})).unwrap());
        assert!(!accepts(&f, &json!({"sustain_db":[null,0]})).unwrap());
        assert!(accepts(&f, &json!({"gain_db":[3,2]})).is_err());
        assert!(accepts(&f, &json!({"made_up":[null,0]})).is_err());
    }
}
