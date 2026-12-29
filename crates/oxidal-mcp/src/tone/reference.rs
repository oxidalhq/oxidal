// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.
//! Combine comparable section scores without conflating a loud take,
//! the current device workload or a dense backing with a closer match.
use super::analysis::{BANDS, round};
use super::{Reply, Value, json, rows};

pub(super) fn short(section: &Value, target: &Value) -> bool {
    section["song"].is_string()
        && target["seconds"]
            .as_f64()
            .is_some_and(|n| n + 0.05 < section["seconds"].as_f64().unwrap_or(4.))
}

pub(super) fn overall(sections: &[Value], baseline: &Value) -> Value {
    // Filters apply to take features, so each section has the same labels.
    let Some(first) = sections.first() else {
        return Value::Null;
    };
    let average = |values: &[f64]| round(values.iter().sum::<f64>() / values.len() as f64);
    let base = sections
        .iter()
        .map(|s| s["baseline_distance"].as_f64())
        .collect::<Option<Vec<_>>>();
    let mut ranked = Vec::new();
    for candidate in rows(first, "neighbours") {
        let Some(distances) = sections
            .iter()
            .map(|s| {
                rows(s, "neighbours")
                    .iter()
                    .find(|v| v["label"] == candidate["label"])?["distance"]
                    .as_f64()
            })
            .collect::<Option<Vec<_>>>()
        else {
            continue;
        };
        let mean = average(&distances);
        ranked.push(json!({"label":candidate["label"],"revision":candidate["revision"],"scene":candidate["scene"],
            "distance":mean,"by_section":distances,"improvement":base.as_ref().map(|b|round(average(b)-mean))}));
    }
    ranked.sort_by(|a, b| {
        a["distance"]
            .as_f64()
            .unwrap_or_default()
            .total_cmp(&b["distance"].as_f64().unwrap_or_default())
    });
    let best = ranked.first();
    let tied = best
        .zip(ranked.get(1))
        .is_some_and(|(a, b)| a["distance"] == b["distance"]);
    let compromise = best.is_some_and(|v| {
        sections.iter().any(|s| {
            !rows(s, "neighbours")
                .iter()
                .take_while(|item| item["distance"] == s["neighbours"][0]["distance"])
                .any(|item| item["label"] == v["label"])
        })
    });
    let stop = if best.is_none() {
        "No qualifying sound."
    } else if tied {
        "Overall tie. Blind listening can decide."
    } else if best
        .and_then(|v| v["improvement"].as_f64())
        .is_some_and(|n| n <= 0.)
    {
        "No mean improvement over baseline."
    } else if compromise {
        "Different sections favour different sounds. Check each section before choosing a compromise."
    } else {
        "Three takes measured. Stop and compare blind."
    };
    json!({"baseline":baseline["label"],"baseline_distance":base.as_ref().map(|b|average(b)),
        "ranking":ranked,"tie":tied,"section_conflict":compromise,"stop":stop,
        "limited":sections.iter().any(|s|s["confidence"]=="limited")})
}

pub(super) fn retest(c: &Value) -> Value {
    let mut takes: Vec<_> = rows(c, "takes").iter().collect();
    if takes.len() != 3
        || takes.iter().filter(|t| t["original"] == true).count() != 1
        || !c["passage"].is_object()
        || takes.iter().any(|t| !t["revision"].is_string())
    {
        return Value::Null;
    }
    takes.sort_by_key(|t| t["original"] != true);
    let sounds: Vec<_> = takes
        .iter()
        .map(|t| {
            let mut sound = json!({});
            for key in ["revision", "scene", "family", "version"] {
                if t[key].is_string() {
                    sound[key] = t[key].clone();
                }
            }
            sound
        })
        .collect();
    json!({"action":"start","passage":c["passage"],"sounds":sounds})
}

pub(super) fn live(rig: &Value, takes: &[Value]) -> Value {
    let audio = &rig["telemetry"];
    let ctl = &rig["control"];
    let revision = &rig["configured"]["revision"];
    let stable = rig["phase"] == "running"
        && ctl["modified"] == false
        && ctl["scene_transitioning"] == false
        && ctl["source_revision"] == *revision
        && revision.is_string()
        && audio["frames"].as_u64().is_some_and(|n| n > 0);
    let percent = audio["process_us_p95"]
        .as_f64()
        .zip(audio["deadline_us"].as_f64())
        .filter(|(p, d)| stable && *p >= 0. && *d > 0.)
        .map(|(p, d)| round(100. * p / d));
    let matched = takes.iter().find(|t| {
        percent.is_some()
            && t["revision"] == *revision
            && ctl["scene"].is_string()
            && t["scene"] == ctl["scene"]
    });
    json!({"revision":revision,"scene":ctl["scene"],"matching_label":matched.map(|t|&t["label"]),
        "deadline_percent_p95":percent,
        "scope":"Current unmodified playing rig only. The timing window can include earlier scenes. Missing timing is unknown. Block counts are estimates."})
}

pub(super) fn overlap(takes: &[Value], target: &Value, section: &Value) -> Reply {
    let mut reports = Vec::new();
    for take in takes {
        let mut bands = json!({});
        let mut highest = 0.;
        let mut strongest = None;
        let mut total = 0.;
        for key in BANDS.into_iter().chain(["rumble", "air"]) {
            let share = |m: &Value| {
                m["regions_db"][key]
                    .as_f64()
                    .map(|v| 100. * 10f64.powf(v / 10.))
                    .ok_or("Missing band energy.")
            };
            let amount = share(&take["measurements"])?.min(share(target)?);
            if amount > highest {
                highest = amount;
                strongest = Some(key);
            }
            bands[key] = round(amount).into();
            total += amount;
        }
        reports.push(
            json!({"label":take["label"],"overlap_percent":round(total.min(100.)),
            "bands_percent":bands,"strongest":strongest}),
        );
    }
    Ok(
        json!({"backing":section,"seconds_measured":target["seconds"],"truncated":short(section,target),"takes":reports}),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn no_timing_for_idle_or_edited_audio() {
        let mut rig = json!({"phase":"running","configured":{"revision":"one"},"control":{"source_revision":"one","scene":"clean","scene_transitioning":false,"modified":false},"telemetry":{"frames":128,"process_us_p95":300,"deadline_us":1000}});
        let takes = [json!({"label":"A","revision":"one","scene":"clean"})];
        assert_eq!(live(&rig, &takes)["deadline_percent_p95"], 30.);
        assert_eq!(live(&rig, &takes)["matching_label"], "A");
        rig["control"]["scene"] = "lead".into();
        assert!(live(&rig, &takes)["matching_label"].is_null());
        rig["control"]["modified"] = true.into();
        assert!(live(&rig, &takes)["deadline_percent_p95"].is_null());
        rig["control"]["modified"] = false.into();
        rig["phase"] = "stopped".into();
        assert!(live(&rig, &takes)["deadline_percent_p95"].is_null());
    }
    #[test]
    fn retest_is_original_first_and_drops_old_labels() {
        let c = json!({"passage":{"guitar":"one"},"takes":[{"revision":"b","label":"A"},{"revision":"a","scene":"two","label":"B","original":true},{"revision":"c","label":"C"}]});
        assert_eq!(
            retest(&c)["sounds"],
            json!([{"revision":"a","scene":"two"},{"revision":"b"},{"revision":"c"}])
        );
    }
}
