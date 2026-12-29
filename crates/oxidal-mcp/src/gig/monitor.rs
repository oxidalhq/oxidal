// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.
//! Keep instantaneous meter readings separate from history and player observations.
use super::{Device, EVENTS, STEPS, Value, json, list};
use std::collections::BTreeSet;

fn fresh(m: &Value) -> bool {
    m["audio"].is_object() && m["audio_age_ms"].as_u64().is_some_and(|age| age <= 1000)
}

pub(super) fn load(m: &Value) -> Value {
    let a = &m["audio"];
    if !fresh(m) {
        return Value::Null;
    }
    let pct = |metric: &str| -> Option<f64> {
        let d = a["deadline_us"].as_f64().filter(|n| *n > 0.)?;
        Some(a[metric].as_f64()? * 100. / d)
    };
    json!({"p95_percent":pct("process_us_p95"),"peak_percent":pct("process_us_peak"),
        "late_blocks":a["deadline_misses"],"xruns":m["xruns"],"limited_frames":a["limited_frames"]})
}

pub(super) fn sample(m: &Value, step: &str) -> Value {
    let max_input = |field: &str| {
        list(&m["audio"], "input")
            .iter()
            .filter_map(|v| v[field].as_f64())
            .reduce(f64::max)
    };
    let peak = max_input("peak_dbfs").filter(|_| fresh(m));
    let noise = max_input("rms_dbfs").filter(|_| fresh(m) && step == "silence");
    json!({"step":step,"sample":m["sequence"],"preset":m["preset"],"scene":m["scene_id"],
    "age_ms":m["audio_age_ms"],"input_peak_dbfs":peak,"input_headroom_db":peak.map(|p|-p),
    "input_noise_rms_dbfs":noise,"live_load":load(m),
    "advice": match peak{
        None=>"No fresh audio. Start the rig and repeat this step.",
        Some(p) if p>=0.=>"Input reached full scale. Lower the input gain and try again.",
        Some(_) if step=="silence"=>"Check the noise floor with the guitar connected and strings damped.",
        _=>"Repeat at stage dynamics and watch the loudest channel."
    }})
}

pub(super) fn soundcheck(d: &Device, args: &Value) -> Result<Value, String> {
    let mut report = json!({"steps":STEPS,"room_acoustics":null,"guide":[
        "Play a soft clean phrase. Listen for gate cutoff.",
        "Use the hardest rhythm attack of the set. Check headroom.",
        "Switch to lead. Compare the level with rhythm.",
        "Let a sustained chord ring across the busiest switch. Check late blocks and tails.",
        "Damp the strings without muting the input. Measure the noise floor."
    ],"scope":"Call with step during each phrase. Each reading is a snapshot of the loudest input channel. Load counters cover the worker lifetime. No audio is recorded."});
    if let Some(step) = args.get("step") {
        let label = step
            .as_str()
            .filter(|s| STEPS.contains(s))
            .ok_or("Choose one of the five soundcheck steps.")?;
        let m = d.get("monitor")?;
        report["reading"] = sample(&m, label);
        let index = STEPS.iter().position(|s| *s == label).unwrap();
        report["next"] = json!(STEPS.get(index + 1));
        if m["preset"]["kind"] == "rig" && m["preset"]["id"].is_string() {
            let levels = d.get("calibration")?;
            let boosts = d.get("boosts")?;
            let mut balance = vec![];
            for e in list(&levels, "entries")
                .iter()
                .filter(|e| e["verified_rig"]["revision"] == m["preset"]["id"])
            {
                let scene = &e["verified_rig"]["scene"];
                let row = json!({"entry":{"settings":{"scene":scene}},"content":m["preset"]["id"]});
                balance.push(json!({"scene":scene,"saved_reference":super::set::level(&row,&levels,&boosts)}));
            }
            report["saved_scene_balance"] = json!(balance);
        }
    }
    Ok(report)
}

fn bound(args: &Value, key: &str, default: u64) -> Result<u64, String> {
    match args.get(key) {
        None => Ok(default),
        Some(v) => v
            .as_u64()
            .ok_or_else(|| format!("Send {key} in Unix milliseconds.")),
    }
}

fn history_counts(m: &Value) -> [Option<u64>; 5] {
    let a = &m["audio"];
    let clips = |k: &str| {
        let channels = a[k].as_array()?;
        if channels.is_empty() {
            return None;
        }
        channels
            .iter()
            .try_fold(0_u64, |n, c| n.checked_add(c["clips"].as_u64()?))
    };
    [
        a["deadline_misses"].as_u64(),
        m["xruns"].as_u64(),
        a["limited_frames"].as_u64(),
        clips("input"),
        clips("output"),
    ]
}

pub(super) fn review(history: &Value, args: &Value) -> Result<Value, String> {
    let start = bound(args, "from_ms", 0)?;
    let end = bound(args, "to_ms", u64::MAX)?;
    if start > end {
        return Err("The end must not precede the start.".into());
    }
    let mut timeline = vec![];
    let mut rows = vec![];
    let mut previous: Option<&Value> = None;
    for record in history["records"]
        .as_array()
        .ok_or("Monitor records unavailable.")?
    {
        let at = record["recorded_at_ms"]
            .as_u64()
            .ok_or("Missing monitor time.")?;
        if !(start..=end).contains(&at) {
            continue;
        }
        rows.push((at, record));
        let m = &record["readings"];
        let prev = previous.map(|p| &p["readings"]).unwrap_or(&Value::Null);
        let current = history_counts(m);
        let before = history_counts(prev);
        let same = previous.is_some_and(|p| {
            record["recorder_session"] == p["recorder_session"]
                && record["audio_session"].is_string()
                && p["audio_session"] == record["audio_session"]
                && record["elapsed_ms"].as_u64() >= p["elapsed_ms"].as_u64()
        });
        // The first count after restart or a time filter is a baseline, not an incident.
        let mut changes = json!({});
        if same {
            for (i, key) in [
                "late_blocks",
                "xruns",
                "limited_frames",
                "input_clips",
                "output_clips",
            ]
            .iter()
            .enumerate()
            {
                if let (Some(now), Some(old)) = (current[i], before[i])
                    && now > old
                {
                    changes[*key] = json!(now - old);
                }
            }
        }
        let changed = previous.is_none()
            || prev["preset"] != m["preset"]
            || prev["scene_id"] != m["scene_id"]
            || prev["set_entry"]["entry"]["id"] != m["set_entry"]["entry"]["id"]
            || previous.is_some_and(|p| p["audio_session"] != record["audio_session"]);
        if changed || changes != json!({}) {
            timeline.push(json!({"source":"monitor","at_ms":at,"occurrence":m["set_entry"]["entry"]["id"],
                "preset":m["preset"],"scene":m["scene_id"],"sound_or_entry_changed":changed && previous.is_some(),
                "since_previous_sample":changes,"load":load(m)}));
        }
        previous = Some(record);
    }
    let array = |k: &str| match args.get(k) {
        None => Ok(&[][..]),
        Some(Value::Array(a)) if a.len() <= 128 => Ok(a.as_slice()),
        _ => Err(format!("Supply at most 128 items in {k}.")),
    };
    let events = array("events")?;
    let mut selected = BTreeSet::new();
    for index in array("keep")? {
        let i = index
            .as_u64()
            .filter(|i| *i < events.len() as u64)
            .ok_or("Choose a valid event index.")? as usize;
        if events[i]["kind"] != "adjustment" || !selected.insert(i) {
            return Err("Choose only distinct adjustments to keep.".into());
        }
    }
    let mut keep = vec![];
    for (index, e) in events.iter().enumerate() {
        let at = e["at_ms"]
            .as_u64()
            .ok_or("Give each event a Unix timestamp in milliseconds.")?;
        let kind = e["kind"]
            .as_str()
            .filter(|s| EVENTS.contains(s))
            .ok_or("Unknown event kind.")?;
        let detail = e["detail"]
            .as_str()
            .filter(|s| !s.trim().is_empty() && s.chars().count() <= 256)
            .ok_or("Include a short event description.")?;
        if !(start..=end).contains(&at) {
            if selected.contains(&index) {
                return Err("Selected adjustment falls outside this review.".into());
            }
            continue;
        }
        let nearby = rows
            .iter()
            .filter(|(t, _)| *t <= at && at - *t <= 5000)
            .max_by_key(|(t, _)| *t);
        let context=nearby.map(|(t,r)|json!({"sample_ms":t,"occurrence":r["readings"]["set_entry"]["entry"]["id"],"scene":r["readings"]["scene_id"]}));
        let line = json!({"at_ms":at,"source":"supplied","index":index,"kind":kind,"detail":detail,"preceding_sample":context});
        if selected.contains(&index) {
            keep.push(line.clone());
        }
        timeline.push(line);
    }
    timeline.sort_by_key(|r| r["at_ms"].as_u64());
    Ok(
        json!({"samples":rows.len(),"timeline":timeline,"selected_for_review":keep,"saved":false,
        "dropped_samples":history["dropped_samples"],"skipped_records":history["skipped_records"],"storage_error":history["storage_error"],
        "scope":"Recent device records only. Counter changes cover the interval between samples. Rapid changes can merge. Cue causes, MIDI, overrides and player interruptions require supplied observations. A preceding sample within five seconds is context only. Verify selected adjustments before saving separately."}),
    )
}
