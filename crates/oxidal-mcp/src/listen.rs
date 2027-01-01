// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! The AI's ears: presets played in the background with the player's own dry
//! recording, and songs, each described in numbers and compared.
//! @see docs/ai-assistants.md#let-it-listen
use crate::device::Device;
use serde_json::{Value, json};
use std::time::{Duration, Instant};

/// Sounds that were already played, by their request, oldest first. Clips take
/// about a megabyte each, so only the newest few are kept. The second list names
/// the clips that went out with the answers so far of an unfinished request.
#[derive(Debug, Default)]
pub struct Heard(Vec<(String, Value)>, Vec<String>);
impl Heard {
    /// Whether to attach a clip now. A long list takes several calls, and each
    /// clip goes with one of them. Asking again after the last sends them all.
    fn attach(&mut self, key: &str) -> bool {
        let new = !self.1.iter().any(|k| k == key);
        if new {
            self.1.push(key.into());
        }
        new
    }
    fn get(&self, key: &str) -> Option<&Value> {
        self.0.iter().find(|(k, _)| k == key).map(|(_, v)| v)
    }
    fn add(&mut self, key: String, report: Value) {
        let big = |v: &Value| v["wav"].is_string() || v["picture"].is_string();
        if big(&report) && self.0.iter().filter(|(_, v)| big(v)).count() >= CLIPS {
            let oldest = self.0.iter().position(|(_, v)| big(v)).unwrap_or(0);
            self.0.remove(oldest);
        }
        if self.0.len() >= KEEP {
            self.0.remove(0);
        }
        self.0.push((key, report));
    }
}

/// Some programs give up after a minute, so a long list takes several calls.
const PATIENCE: Duration = Duration::from_secs(30);
const KEEP: usize = 200;
const CLIPS: usize = 8;
const PICTURE: &str = "Time runs from left to right. The bottom is 60 Hz and the top 12 kHz, on a musical scale, with dashed lines at 100, 200, 500, 1000, 2000, 5000 and 10000 Hz. Brighter means more energy; black is 70 dB below the loudest point of the same picture.";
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
    playing_db: f64,
    include: &[&str],
) -> Result<(String, Value), String> {
    let picture = include.contains(&"picture");
    if !text(sound, "song").is_empty() {
        let mut ask = json!({"kind": "song", "song": sound["song"], "seconds": seconds,
            "send": {"audio": include.contains(&"song_audio"), "picture": picture}});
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
    let mut ask = json!({"kind": "rig", "revision": revision, "scene": scene, "recording": recording, "seconds": seconds,
        "send": {"audio": include.contains(&"audio"), "picture": picture}});
    // Left out at the usual level, so that an older device still understands it.
    if playing_db != 0.0 {
        ask["playing_db"] = json!(playing_db);
    }
    if sound["keep"] == true {
        ask["keep"] = json!(name);
    }
    Ok((name, ask))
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

pub fn listen(device: &Device, heard: &mut Heard, args: &Value) -> Result<Value, String> {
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
    let playing_db = match &args["playing_db"] {
        Value::Null => 0.0,
        given => given
            .as_f64()
            .filter(|db| (-24.0..=6.0).contains(db))
            .ok_or("playing_db is -24 to 6. 0 is a hard strum, and -10 is soft playing.")?,
    };
    let include: Vec<&str> = match args["include"].as_array() {
        None => vec!["audio"],
        Some(given) => given.iter().filter_map(Value::as_str).collect(),
    };
    let one = |id: &str| {
        known
            .iter()
            .find(|r| r["recording"] == id)
            .ok_or("No dry recording has that ID. Call listen without sounds to see them.")
    };
    let recording = match text(args, "recording") {
        "" => known.first(),
        id => Some(one(id)?),
    };
    let id = recording.map(|r| text(r, "recording"));
    // A sound can have a riff of its own, such as chugs for one scene.
    let asked = sounds
        .iter()
        .map(|sound| {
            let own = match text(sound, "recording") {
                "" => recording,
                id => Some(one(id)?),
            };
            let id = own.map(|r| text(r, "recording"));
            request(device, sound, id, seconds, playing_db, &include)
        })
        .collect::<Result<Vec<_>, String>>()?;
    let start = Instant::now();
    let mut out: Vec<(usize, Value)> = Vec::new();
    let mut waiting = Vec::new();
    for (place, (name, ask)) in asked.iter().enumerate() {
        let key = ask.to_string();
        if heard.get(&key).is_none() {
            if start.elapsed() > PATIENCE {
                waiting.push(name.clone());
                continue;
            }
            let busy =
                |why: &str| why.contains("Even out") || why.contains("measurement is active");
            let mut played = device.post("listen", ask);
            // Even out measures a new preset by itself first.
            while played.as_ref().is_err_and(|why| busy(why)) && start.elapsed() < PATIENCE {
                std::thread::sleep(Duration::from_secs(1));
                played = device.post("listen", ask);
            }
            match played {
                Ok(report) => {
                    heard.add(key.clone(), report);
                }
                Err(why) if busy(&why) => {
                    waiting.push(name.clone());
                    continue;
                }
                Err(why) => {
                    out.push((place, json!({"name": name, "failed": why})));
                    continue;
                }
            }
        }
        let mut sound = heard.get(&key).cloned().unwrap_or_default();
        sound["name"] = json!(name);
        if ask["kind"] == "rig"
            && ask["recording"].as_str() != recording.map(|r| text(r, "recording"))
        {
            let own = known.iter().find(|r| r["recording"] == ask["recording"]);
            sound["played_with"] = own.map_or(Value::Null, |r| r["title"].clone());
        }
        if let Some(id) = sound["kept"].as_str() {
            sound["kept"] = json!({"id": id, "where": "Library, DI and reamps. The player can play it there and download it as WAV."});
        }
        out.push((place, sound));
    }
    let finished = waiting.is_empty();
    // Only the first sound asked for can be the target.
    if let Some(first) = heard.get(&asked[0].1.to_string()) {
        for (place, sound) in &mut out {
            // Another riff would differ by itself, so only the same one compares.
            let same = asked[*place].1["recording"] == asked[0].1["recording"];
            if *place > 0 && same && sound["failed"].is_null() {
                sound["against_first"] = compare(first, sound);
            }
        }
    }
    // The sound and the picture travel beside the text, not inside it.
    let mut media = Vec::new();
    let mut plain = Vec::new();
    for (place, mut sound) in out {
        let attach = heard.attach(&asked[place].1.to_string());
        for (key, kind, form) in [
            ("wav", "audio", "audio/wav"),
            ("picture", "image", "image/png"),
        ] {
            let Some(data) = sound.as_object_mut().and_then(|s| s.remove(key)) else {
                continue;
            };
            if !attach {
                sound["clip"] = json!("Came with an earlier answer.");
                continue;
            }
            media.push(json!({"type": "text", "text": format!("{} of {}:", if key == "wav" { "Sound" } else { "Picture" }, text(&sound, "name"))}));
            media.push(json!({"type": kind, "data": data, "mimeType": form}));
        }
        plain.push(sound);
    }
    if finished {
        heard.1.clear();
    }
    let pictures = include.contains(&"picture");
    // Each sound names its own recording when it was not this one.
    let shared = asked
        .iter()
        .any(|(_, ask)| ask["kind"] == "rig" && ask["recording"].as_str() == id);
    let source = recording.filter(|_| shared).map_or_else(
        || {
            json!(if recording.is_some() {
                "Each sound names its own recording."
            } else {
                "A built-in test phrase, because there is no dry recording yet."
            })
        },
        Clone::clone,
    );
    Ok(
        json!({"finished": finished, "played_with": source, "sounds": plain, "how_to_read_the_pictures": pictures.then_some(PICTURE), "_media": media, "not_heard_yet": waiting,
        "next": if finished { "" } else { "Call listen again now with the same values. It waits by itself, so do not sleep first. What was heard already is kept." }}),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::device::Setup;
    use std::sync::{Arc, Mutex};

    #[test]
    fn keeps_only_the_newest_clips() {
        let mut heard = Heard::default();
        for i in 0..CLIPS + 3 {
            heard.add(format!("n{i}"), json!({"lufs": i}));
            heard.add(format!("c{i}"), json!({"wav": "AAAA"}));
        }
        assert!(heard.get("c0").is_none() && heard.get("c2").is_none());
        assert!(heard.get("c3").is_some() && heard.get("n0").is_some());
    }
    #[test]
    fn sends_each_clip_once_while_a_list_is_unfinished() {
        let mut heard = Heard::default();
        assert!(heard.attach("verse"));
        assert!(!heard.attach("verse") && heard.attach("lead"));
        // The last answer ends the list: asking again sends everything.
        heard.1.clear();
        assert!(heard.attach("verse") && heard.attach("lead"));
    }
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
    #[test]
    fn plays_softer_on_request_and_passes_the_level_back() {
        let asked = Arc::new(Mutex::new(Vec::new()));
        let seen = asked.clone();
        let device = Device::connect(&Setup {
            direct: Some(Arc::new(move |_, path, body| {
                let reply = match path {
                    "/api/v1/media" => {
                        json!({"assets": [{"id": "riff", "kind": "di", "title": "Riff"}]})
                    }
                    "/api/v1/listen" => {
                        let ask: Value = serde_json::from_str(&body.unwrap()).unwrap();
                        let peak = -18.0 + ask["playing_db"].as_f64().unwrap_or(0.0);
                        seen.lock().unwrap().push(ask);
                        json!({"regions_db": {}, "input_peak_dbfs": peak})
                    }
                    _ => json!({"manifest": {"name": "Verse"}}),
                };
                Ok((200, reply.to_string()))
            })),
            ..Setup::default()
        })
        .unwrap();
        let mut heard = Heard::default();
        let revision = "a".repeat(64);
        let mut play = |playing: Value| {
            let mut args = json!({"sounds": [{"revision": revision}, {"song": "track"}]});
            if !playing.is_null() {
                args["playing_db"] = playing;
            }
            listen(&device, &mut heard, &args)
        };
        for (playing, peak) in [
            (Value::Null, -18.0),
            (json!(-10), -28.0),
            (json!(-24), -42.0),
            (json!(6), -12.0),
        ] {
            let answer = play(playing).unwrap();
            assert_eq!(answer["sounds"][0]["input_peak_dbfs"], peak);
        }
        for wrong in [json!(-24.5), json!(6.5), json!("soft")] {
            assert!(play(wrong).unwrap_err().contains("-24 to 6"));
        }
        // Each level is played once. The song has no level and is remembered.
        let asked = asked.lock().unwrap();
        let sent = |kind: &str| -> Vec<Value> {
            let of = |a: &&Value| a["kind"] == kind;
            let level = |a: &Value| a["playing_db"].clone();
            asked.iter().filter(of).map(level).collect()
        };
        assert_eq!(
            sent("rig"),
            [Value::Null, json!(-10.0), json!(-24.0), json!(6.0)]
        );
        assert_eq!(sent("song"), [Value::Null]);
    }
}
