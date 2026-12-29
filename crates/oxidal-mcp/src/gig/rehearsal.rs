// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.
//! Compare successive sampled player reports. Retain the device clock and
//! track frame so a review can distinguish repeated passages.
use super::{Value, json};

fn delta(now: &Value, before: &Value) -> Option<u64> {
    now.as_u64()?
        .checked_sub(before.as_u64()?)
        .filter(|n| *n > 0)
}

fn matches_plan(reading: &Value, plan: &Value) -> bool {
    plan["rest"] == false
        && plan["preset_revision"].is_string()
        && reading["preset"]["id"] == plan["preset_revision"]
        && (plan["scene"].is_null() || reading["scene_id"] == plan["scene"])
}

pub(super) fn events(record: &Value, previous: Option<&Value>, timeline: &mut Vec<Value>) {
    let now = &record["rehearsal"];
    if !now.is_object() {
        return;
    }
    let previous = previous.filter(|p| {
        p["rehearsal"].is_object()
            && record["recorder_session"].is_string()
            && p["recorder_session"] == record["recorder_session"]
            && delta(&record["elapsed_ms"], &p["elapsed_ms"]).is_some()
    });
    let old = previous.map_or(&Value::Null, |p| &p["rehearsal"]);
    let same_track = now["track"].is_string() && now["track"] == old["track"];
    let mut emit = |kind: &str, detail: Value| {
        timeline.push(
            json!({"source":"device","kind":kind,"at_ms":record["recorded_at_ms"],
            "track":now["track"],"frame":now["frame"],"rate":now["rate"],"detail":detail}),
        );
    };
    let underruns = same_track
        .then(|| delta(&now["underruns"], &old["underruns"]))
        .flatten();
    let interrupted = matches!(now["state"].as_str(), Some("interrupted" | "unavailable"));
    if now["state"] != old["state"]
        || now["track"] != old["track"]
        || underruns.is_some()
        || now["notice"] != old["notice"]
    {
        emit(
            if interrupted || underruns.is_some() {
                "interruption"
            } else {
                "player"
            },
            json!({"state":now["state"],"baseline":previous.is_none(),"notice":now["notice"],
                "underruns_since_previous":underruns,"level_db":now["level_db"]}),
        );
    }
    if let Some(count) = delta(&now["midi_sequence"], &old["midi_sequence"]) {
        emit(
            "midi",
            json!({"actions":count,"last_ok":now["last_midi_ok"],"sequence":now["midi_sequence"]}),
        );
    }
    let plan = &now["planned"];
    if plan.is_object()
        && (!same_track || old["planned"] != *plan || now["frame"].as_u64() < old["frame"].as_u64())
    {
        emit("cue", json!({"planned":plan,"baseline":previous.is_none()}));
    } else if let Some(p) = previous
        && same_track
        && now["state"] == "playing"
        && old["state"] == "playing"
        && now["notice"] == false
        && record["audio_session"].is_string()
        && record["audio_session"] == p["audio_session"]
        && matches_plan(&p["readings"], plan)
        && !matches_plan(&record["readings"], plan)
        && record["readings"]["preset"]["id"].is_string()
        && (plan["scene"].is_null() || record["readings"]["scene_id"].is_string())
    {
        emit(
            "possible_override",
            json!({"planned":plan,"observed_preset":record["readings"]["preset"],
            "observed_scene":record["readings"]["scene_id"],"cause":null}),
        );
    }
    if same_track
        && now["level_db"].is_number()
        && old["level_db"].is_number()
        && now["level_db"] != old["level_db"]
    {
        let key = format!(
            "{}/{}",
            record["recorder_session"].as_str().unwrap(),
            record["elapsed_ms"].as_u64().unwrap()
        );
        emit(
            "adjustment",
            json!({"id":key,"previous_backing_db":old["level_db"],"backing_db":now["level_db"]}),
        );
    }
}
