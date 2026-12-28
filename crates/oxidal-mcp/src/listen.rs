// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! The AI's ears: presets played in the background with the player's own dry
//! recording, and songs, each described in numbers and compared.
//! @see docs/ai-assistants.md#let-it-listen
use crate::device::Device;
use serde_json::{Value, json};
use std::{
    collections::BTreeMap,
    time::{Duration, Instant},
};

/// Some programs give up after a minute, so a long list takes several calls.
const PATIENCE: Duration = Duration::from_secs(22);
const KEEP: usize = 200;
/// Rumble and air say little about a guitar tone.
const COMPARED: [&str; 6] = ["lows", "low_mids", "mids", "high_mids", "presence", "fizz"];

fn text<'v>(v: &'v Value, key: &str) -> &'v str {
    v[key].as_str().unwrap_or("")
}
fn list<'v>(v: &'v Value, key: &str) -> &'v [Value] {
    v[key].as_array().map(Vec::as_slice).unwrap_or(&[])
}
fn tenth(x: f64) -> f64 {
    (x * 10.0).round() / 10.0
}

fn recordings(device: &Device) -> Result<Vec<Value>, String> {
    let media = device.get("media")?;
    let mut found: Vec<Value> = list(&media, "assets")
        .iter()
        .filter(|a| a["kind"] == "di")
        .map(|a| {
            let play = &a["renders"][0];
            let seconds = play["frames"].as_f64().unwrap_or(0.0)
                / play["rate"].as_f64().unwrap_or(1.0).max(1.0);
            json!({"recording": a["id"], "title": a["title"], "seconds": tenth(seconds),
                "guitar": a["provenance"]["input"]["guitar_profile"], "recorded": a["created_at"]})
        })
        .collect();
    found.sort_by(|a, b| text(b, "recorded").cmp(text(a, "recorded")));
    Ok(found)
}

/// What the device is asked for one sound, and the sound's name.
fn request(
    device: &Device,
    sound: &Value,
    recording: Option<&str>,
    seconds: f64,
) -> Result<(String, Value), String> {
    if !text(sound, "song").is_empty() {
        let mut ask = json!({"kind": "song", "song": sound["song"], "seconds": seconds});
        for key in ["part", "start"] {
            if !sound[key].is_null() {
                ask[key] = sound[key].clone();
            }
        }
        let part = text(sound, "part");
        let name = if part.is_empty() { "song" } else { part };
        return Ok((name.to_owned(), ask));
    }
    let revision = text(sound, "revision");
    if revision.len() != 64 {
        return Err("Each sound needs a preset's 64 character revision, or a song.".into());
    }
    let saved = device.get(&format!("presets/rigs/{revision}"))?;
    let manifest = &saved["manifest"];
    let scenes: Vec<&Value> = manifest["extensions"]
        .as_object()
        .into_iter()
        .flatten()
        .filter(|(key, _)| key.starts_with("urn:oxidal:scenes:"))
        .flat_map(|(_, v)| list(v, "scenes"))
        .collect();
    let wanted = text(sound, "scene");
    let mut name = text(manifest, "name").to_owned();
    let mut scene = Value::Null;
    if !wanted.is_empty() {
        let found = scenes
            .iter()
            .find(|s| text(s, "name").eq_ignore_ascii_case(wanted))
            .ok_or_else(|| {
                let names: Vec<_> = scenes.iter().map(|s| text(s, "name")).collect();
                format!(
                    "{name} has no scene \"{wanted}\". It has: {}.",
                    names.join(", ")
                )
            })?;
        name = format!("{name} · {}", text(found, "name"));
        scene = found["id"].clone();
    }
    Ok((
        name,
        json!({"kind": "rig", "revision": revision, "scene": scene, "recording": recording, "seconds": seconds}),
    ))
}

/// How another sound differs from the first one. Loudness is left out on
/// purpose: Oxidal evens it out.
fn compare(first: &Value, other: &Value) -> Value {
    let gap = |key: &str| Some(tenth(other[key].as_f64()? - first[key].as_f64()?));
    let mut regions = serde_json::Map::new();
    let mut sum = 0.0;
    for name in COMPARED {
        let of = |v: &Value| v["regions_db"][name].as_f64().unwrap_or(-60.0).max(-60.0);
        let gap = of(other) - of(first);
        sum += gap * gap;
        regions.insert(name.into(), tenth(gap).into());
    }
    json!({"tone_distance_db": tenth((sum / COMPARED.len() as f64).sqrt()), "regions_db": regions,
        "punch_db": gap("punch_db"), "width_percent": gap("width_percent"), "ring_out_seconds": gap("ring_out_seconds")})
}

fn record(device: &Device, action: &str) -> Result<Value, String> {
    match action {
        "start" => {
            device.post("capture/record-di", &json!({}))?;
            Ok(json!({"recording_now": true,
                "next": "Ask the player to play the way they will use the sound: soft and hard, chords and single notes, with a short pause. After 10 to 15 seconds send record: keep."}))
        }
        "keep" | "cancel" => {
            device.post("capture/stop", &json!({"keep": action == "keep"}))?;
            let mut state = device.get("capture")?;
            for _ in 0..20 {
                if !matches!(text(&state, "phase"), "starting" | "running" | "finishing") {
                    break;
                }
                std::thread::sleep(Duration::from_millis(300));
                state = device.get("capture")?;
            }
            Ok(json!({"recording_now": false, "recordings": recordings(device)?}))
        }
        _ => Err("record is start, keep or cancel.".into()),
    }
}

pub fn listen(
    device: &Device,
    heard: &mut BTreeMap<String, Value>,
    args: &Value,
) -> Result<Value, String> {
    if let Some(action) = args["record"].as_str() {
        return record(device, action);
    }
    let known = recordings(device)?;
    let sounds = list(args, "sounds");
    if sounds.is_empty() {
        return Ok(json!({"recordings": known,
            "next": "Send sounds to listen to. A recording of the player's own guitar gives the most useful answer. They can make one in Oxidal: Library, DI and reamps, Record DI."}));
    }
    if sounds.len() > 6 {
        return Err("Listen to at most 6 sounds at once.".into());
    }
    let seconds = args["seconds"].as_f64().unwrap_or(10.0);
    if !(2.0..=20.0).contains(&seconds) {
        return Err("seconds is 2 to 20.".into());
    }
    let recording = match text(args, "recording") {
        "" => known.first(),
        id => Some(
            known
                .iter()
                .find(|r| r["recording"] == id)
                .ok_or("No dry recording has that ID. Call listen without sounds to see them.")?,
        ),
    };
    let id = recording.map(|r| text(r, "recording"));
    let asked = sounds
        .iter()
        .map(|sound| request(device, sound, id, seconds))
        .collect::<Result<Vec<_>, _>>()?;
    let start = Instant::now();
    let mut out: Vec<(usize, Value)> = Vec::new();
    let mut waiting = Vec::new();
    for (place, (name, ask)) in asked.iter().enumerate() {
        let key = ask.to_string();
        if !heard.contains_key(&key) {
            if start.elapsed() > PATIENCE {
                waiting.push(name.clone());
                continue;
            }
            match device.post("listen", ask) {
                Ok(report) => {
                    if heard.len() >= KEEP {
                        heard.clear();
                    }
                    heard.insert(key.clone(), report);
                }
                // Even out measures a new preset by itself first.
                Err(why) if why.contains("Even out") || why.contains("measurement is active") => {
                    std::thread::sleep(Duration::from_secs(2));
                    waiting.push(name.clone());
                    continue;
                }
                Err(why) => {
                    out.push((place, json!({"name": name, "failed": why})));
                    continue;
                }
            }
        }
        let mut sound = heard[&key].clone();
        sound["name"] = json!(name);
        out.push((place, sound));
    }
    let finished = waiting.is_empty();
    // Only the first sound asked for can be the target.
    if let Some(first) = heard.get(&asked[0].1.to_string()) {
        for (place, sound) in &mut out {
            if *place > 0 && sound["failed"].is_null() {
                sound["against_first"] = compare(first, sound);
            }
        }
    }
    let out: Vec<Value> = out.into_iter().map(|(_, sound)| sound).collect();
    let source = recording.map_or_else(
        || json!("A built-in test phrase, because there is no dry recording yet."),
        Clone::clone,
    );
    Ok(
        json!({"finished": finished, "played_with": source, "sounds": out, "not_heard_yet": waiting,
        "next": if finished { "" } else { "Call listen again with the same values. What was heard already is kept." }}),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compares_the_shape_of_the_tone_and_not_its_loudness() {
        let sound = |fizz: f64| {
            json!({"regions_db": {"lows": -6.0, "low_mids": -4.0, "mids": -5.0, "high_mids": -9.0, "presence": -14.0, "fizz": fizz},
                "punch_db": 12.0, "width_percent": 0.0, "lufs": fizz})
        };
        let same = compare(&sound(-20.0), &sound(-20.0));
        assert_eq!(same["tone_distance_db"], 0.0);
        let bright = compare(&sound(-20.0), &sound(-8.0));
        assert_eq!(bright["regions_db"]["fizz"], 12.0);
        assert_eq!(bright["tone_distance_db"], 4.9);
        assert!(bright["ring_out_seconds"].is_null());
    }
}
