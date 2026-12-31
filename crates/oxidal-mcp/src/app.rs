// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.
//! The rest of the app, one feature at a time: the same requests that Oxidal's
//! own screens send. The request formats come from the generated contract, so
//! they are always the ones this version of Oxidal accepts.
use crate::device::{Device, new_id};
use serde_json::{Map, Value, json};

const CONTRACT: &str = include_str!("../../../apps/web/src/generated/contract.schema.json");
/// The most an output level may rise in one request.
const LOUDER: f64 = 6.0;

#[derive(Clone, Copy, PartialEq)]
enum Way {
    /// The request is sent as it is, with the revision that was just read.
    Command,
    /// Only what changes is sent; the rest stays as it is.
    Merge,
}
struct Feature {
    name: &'static str,
    read: &'static str,
    write: &'static str,
    format: &'static str,
    way: Way,
    about: &'static str,
}
const fn feature(
    name: &'static str,
    at: (&'static str, &'static str),
    format: &'static str,
    way: Way,
    about: &'static str,
) -> Feature {
    Feature {
        name,
        read: at.0,
        write: at.1,
        format,
        way,
        about,
    }
}

const FEATURES: &[Feature] = &[
    feature(
        "tempo",
        ("tempo", "tempo"),
        "tempo_command",
        Way::Command,
        "Tempo that delays and the metronome follow",
    ),
    feature(
        "metronome",
        ("metronome", "metronome"),
        "metronome_request",
        Way::Command,
        "Metronome, drummer sounds, count-in and speed trainer",
    ),
    feature(
        "player",
        ("player", "player/commands"),
        "player_request",
        Way::Command,
        "Backing track: play, stop, speed, loop a section, stems, level. Send the command alone. Assets are in backing_tracks",
    ),
    feature(
        "backing_tracks",
        ("media", ""),
        "",
        Way::Command,
        "Songs and mixes on the device. Reading only",
    ),
    feature(
        "backing_order",
        ("player", "player/order"),
        "player_order",
        Way::Command,
        "Order of the backing tracks. Send every ID",
    ),
    feature(
        "set_list",
        ("presets/set-list", "presets/set-list"),
        "occurrence_edit",
        Way::Command,
        "Entries of the set list: order, starting scene, backing track, chord sheet. Add a preset with library and append_set",
    ),
    feature(
        "library",
        ("presets/catalog", "presets/catalog"),
        "library_update",
        Way::Command,
        "Rename, duplicate or move a preset, and add presets to the set list",
    ),
    feature(
        "preset_details",
        ("presets/details", "presets/details"),
        "preset_details_update",
        Way::Command,
        "Description, genres and tags of the player's own presets",
    ),
    feature(
        "levels",
        ("levels", "levels"),
        "unit_levels",
        Way::Merge,
        "Input trim, output level, gate and mono for the whole device",
    ),
    feature(
        "transpose",
        ("transpose", "transpose"),
        "transpose",
        Way::Merge,
        "Shifts the whole guitar by semitones, with steadier chords (smooth_chords) or its own brightness kept (keep_tone)",
    ),
    feature(
        "preset_level",
        ("boosts", "boosts"),
        "boost_update",
        Way::Command,
        "Loudness of one preset or scene against the others",
    ),
    feature(
        "scene_blend",
        ("scene-blends", "scene-blends"),
        "scene_blend_update",
        Way::Command,
        "How long the old scene fades out, for each preset",
    ),
    feature(
        "tuner",
        ("tuner", "tuner"),
        "tuner_update",
        Way::Command,
        "Tuner on or off, and whether it mutes",
    ),
    feature(
        "room_eq",
        ("venues", "venues/commands"),
        "venue_request",
        Way::Command,
        "EQ profiles for rooms and speakers. Send the command alone",
    ),
    feature(
        "guitars",
        ("guitars", "guitars"),
        "guitars",
        Way::Merge,
        "The player's guitars, their trims and which one is active",
    ),
    feature(
        "switches",
        ("presets/switch-layout/rig/", "presets/switch-layout/rig/"),
        "switch_layout_update",
        Way::Command,
        "On-screen and foot switches of one preset. Send its revision as preset",
    ),
    feature(
        "midi",
        ("midi/map", "midi/map"),
        "midi_map_update",
        Way::Merge,
        "MIDI inputs and what foot controllers do. Read the guide topic oxidal/midi first",
    ),
    feature(
        "bank",
        ("presets/keep-ready", "presets/keep-ready"),
        "keep_ready",
        Way::Merge,
        "Presets that switch without a gap, in order",
    ),
    feature(
        "effect_settings",
        ("presets/block-settings", "presets/block-settings"),
        "block_settings_command",
        Way::Command,
        "Saved settings for single effects",
    ),
    feature(
        "startup",
        ("startup", "startup"),
        "startup_update",
        Way::Command,
        "Which preset plays when the device is switched on",
    ),
    feature(
        "rig",
        ("rig-audio", "rig-audio"),
        "rig_audio_command",
        Way::Command,
        "The playing rig: turn a path or stomp group on or off, change an EQ block, reset or load one effect's settings, discard unsaved changes. Send {kind, command}; sessions and revisions are filled in",
    ),
];
/// The rig actions that the other tools do not cover and that leave the audio
/// setup alone.
const RIG: [&str; 7] = [
    "branch",
    "stomp_group",
    "branch_sleep",
    "eq",
    "restore_plugin_defaults",
    "apply_block_settings",
    "discard_changes",
];

/// A JSON schema as one readable line.
fn line(v: &Value, all: &Value, depth: usize) -> String {
    if depth > 9 {
        return "…".into();
    }
    if let Some(name) = v["$ref"].as_str().and_then(|r| r.rsplit('/').next()) {
        return line(&all[name], all, depth + 1);
    }
    if !v["const"].is_null() {
        return v["const"].to_string();
    }
    if let Some(any) = v["enum"].as_array() {
        return any
            .iter()
            .map(Value::to_string)
            .collect::<Vec<_>>()
            .join("|");
    }
    if let Some(any) = v["oneOf"].as_array().or(v["anyOf"].as_array()) {
        return any
            .iter()
            .map(|x| line(x, all, depth + 1))
            .collect::<Vec<_>>()
            .join(" OR ");
    }
    if let Some(fields) = v["properties"].as_object() {
        let must = v["required"].as_array();
        let parts: Vec<_> = fields
            .iter()
            .map(|(k, x)| {
                let needed = must.is_some_and(|m| m.iter().any(|n| n == k));
                format!(
                    "{k}{}: {}",
                    if needed { "" } else { "?" },
                    line(x, all, depth + 1)
                )
            })
            .collect();
        return format!("{{{}}}", parts.join(", "));
    }
    if v["items"].is_object() {
        return format!("[{}]", line(&v["items"], all, depth + 1));
    }
    if v["additionalProperties"].is_object() {
        return format!(
            "{{name: {}}}",
            line(&v["additionalProperties"], all, depth + 1)
        );
    }
    let mut kind = match &v["type"] {
        Value::Array(any) => any
            .iter()
            .filter_map(Value::as_str)
            .collect::<Vec<_>>()
            .join("|"),
        other => other.as_str().unwrap_or("any").to_owned(),
    };
    if let (Some(low), Some(high)) = (v["minimum"].as_f64(), v["maximum"].as_f64()) {
        kind += &format!(" {low} to {high}");
    }
    kind
}

fn format(f: &Feature) -> String {
    let contract: Value = serde_json::from_str(CONTRACT).unwrap_or(Value::Null);
    let all = &contract["$defs"];
    let mut held = &contract["properties"][f.format];
    while let Some(name) = held["$ref"].as_str().and_then(|r| r.rsplit('/').next()) {
        held = &all[name];
    }
    // Only the part that the program has to write.
    if ["player", "room_eq"].contains(&f.name) {
        return line(&held["properties"]["command"], all, 0);
    }
    if f.name == "rig" {
        let action = &held["properties"]["action"];
        let action = action["$ref"]
            .as_str()
            .and_then(|r| r.rsplit('/').next())
            .map_or(action, |n| &all[n]);
        return action["oneOf"]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|a| RIG.iter().any(|k| a["properties"]["kind"]["const"] == *k))
            .map(|a| line(a, all, 0))
            .collect::<Vec<_>>()
            .join(" OR ");
    }
    line(held, all, 0)
}

/// The revision fields that the program leaves out.
fn fill(request: &mut Map<String, Value>, state: &Value) {
    request
        .entry("expected_revision")
        .or_insert_with(|| state["revision"].clone());
}

pub fn is_change(args: &Value) -> bool {
    args["request"].is_object()
}

fn refused(f: &Feature, request: &Value, state: &Value) -> Option<String> {
    let kind = request["kind"]
        .as_str()
        .or(request["action"]["kind"].as_str())
        .unwrap_or("");
    if kind == "delete" {
        return Some("Assistants never delete. The player can do it in Oxidal.".into());
    }
    if f.name == "rig" && !RIG.contains(&kind) {
        return Some(format!(
            "This is not one of the rig actions: {}. Other tools load presets, switch scenes, turn knobs and save.",
            RIG.join(", ")
        ));
    }
    if f.name == "levels"
        && let (Some(new), Some(now)) = (
            request["output_level_db"].as_f64(),
            state["output_level_db"].as_f64(),
        )
        && new > now + LOUDER
    {
        return Some(format!(
            "The output is at {now} dB. Raise it by {LOUDER} dB at most in one step, to protect ears and speakers."
        ));
    }
    // A factory preset keeps its name and description; a copy can have any.
    let renames = f.name == "library" && ["rename", "visibility"].contains(&kind);
    if renames || f.name == "preset_details" {
        return Some("own".into());
    }
    None
}

pub fn run(device: &Device, args: &Value) -> Result<Value, String> {
    let name = args["feature"].as_str().unwrap_or("");
    let Some(f) = FEATURES.iter().find(|f| f.name == name) else {
        let all: Vec<_> = FEATURES
            .iter()
            .map(|f| json!({"feature": f.name, "about": f.about}))
            .collect();
        return Ok(json!({"features": all,
            "not_here": "Wi-Fi, passwords, audio interface, storage, updates, installing effects, TONE3000 and deleting stay with the player, in Oxidal."}));
    };
    let mut at = String::new();
    if f.read.ends_with('/') {
        at = args["preset"].as_str().unwrap_or("").to_owned();
        if at.len() != 64 || !at.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Err("Send the preset's revision as preset.".into());
        }
    }
    let state = device.get(&format!("{}{at}", f.read))?;
    if !is_change(args) {
        return Ok(
            json!({"feature": f.name, "about": f.about, "now": now(f, &state, args["find"].as_str().unwrap_or("")),
            "request_format": if f.write.is_empty() { "Reading only".into() } else { format(f) },
            "note": "Leave out revision and session fields: they are filled in."}),
        );
    }
    if f.write.is_empty() {
        return Err(format!("{name} can only be read."));
    }
    let request = &args["request"];
    match refused(f, request, &state) {
        Some(why) if why == "own" => {
            let id = request["id"].as_str().unwrap_or("");
            let saved = device.get(&format!("presets/rigs/{id}"));
            if !saved.is_ok_and(|s| crate::edit::is_mine(&s["manifest"])) {
                return Err("That is not the player's own preset, so it never changes. Copy it with edit_preset first.".into());
            }
        }
        Some(why) => return Err(why),
        None => {}
    }
    let path = format!("{}{at}", f.write);
    let body = body(f, request, &state)?;
    let sent = if f.name == "backing_order" {
        device.put(&path, &body)
    } else {
        device.post(&path, &body)
    };
    match sent {
        Ok(after) => {
            Ok(json!({"done": true, "now": now(f, &after, request["id"].as_str().unwrap_or(""))}))
        }
        Err(why) => Err(format!("{why}. The request format is {}", format(f))),
    }
}

fn body(f: &Feature, request: &Value, state: &Value) -> Result<Value, String> {
    let mut sent = request.as_object().cloned().unwrap_or_default();
    match f.name {
        "player" => {
            return Ok(json!({"requestId": new_id()?, "origin": "api", "command": request}));
        }
        "room_eq" => return Ok(json!({"expectedRevision": state["revision"], "command": request})),
        "backing_order" | "scene_blend" | "preset_level" | "startup" => {}
        "tuner" => {
            sent.entry("enabled")
                .or_insert_with(|| state["enabled"].clone());
        }
        "effect_settings" => {
            sent.insert("revision".into(), state["revision"].clone());
        }
        "rig" => {
            let control = &state["control"];
            if let Some(command) = sent.get_mut("command").and_then(Value::as_object_mut) {
                command.insert("session".into(), control["session"].clone());
                command.insert("expected_revision".into(), control["revision"].clone());
            }
            return Ok(
                json!({"session": state["session"], "expected_revision": state["revision"], "action": sent}),
            );
        }
        "metronome" | "tempo" => {
            // Starting, stopping and tapping take no revision.
            let kind = request["kind"].as_str().unwrap_or("");
            if ["settings", "select", "set_tap_note"].contains(&kind) {
                fill(&mut sent, state);
            }
            if kind == "settings"
                && let Some(mut all) = state["settings"].as_object().cloned()
            {
                all.extend(request["settings"].as_object().cloned().unwrap_or_default());
                sent.insert("settings".into(), Value::Object(all));
            }
        }
        _ if f.way == Way::Merge => {
            let mut all = state.as_object().cloned().unwrap_or_default();
            all.extend(sent);
            if f.name == "midi" {
                let revision = all.remove("revision").unwrap_or(Value::Null);
                all.insert("expected_revision".into(), revision);
            }
            return Ok(Value::Object(all));
        }
        _ => fill(&mut sent, state),
    }
    Ok(Value::Object(sent))
}

/// The state, short enough to read. Long lists take a search.
fn now(f: &Feature, state: &Value, find: &str) -> Value {
    if f.name == "rig" {
        let c = &state["control"];
        return json!({"phase": state["phase"], "scene": c["scene"], "paths": c["branches"], "stomp_groups": c["stomp_groups"], "eq": c["eq"], "unsaved": c["modified"]});
    }
    let mut short = state.clone();
    let find = find.to_lowercase();
    if let Some(fields) = short.as_object_mut() {
        for (_, value) in fields.iter_mut() {
            if let Some(rows) = value.as_array_mut() {
                if !find.is_empty() {
                    rows.retain(|r| r.to_string().to_lowercase().contains(&find));
                }
                let whole = rows.len();
                rows.truncate(40);
                if whole > 40 {
                    rows.push(json!(format!("and {} more: send find", whole - 40)));
                }
            } else if let Some(map) = value.as_object_mut() {
                if !find.is_empty() && map.len() > 40 {
                    map.retain(|k, _| k.to_lowercase().contains(&find));
                }
                if map.len() > 40 {
                    *value = json!(format!("{} entries: send find with an ID", map.len()));
                }
            }
        }
    }
    short
}

#[cfg(test)]
mod tests {
    use super::*;

    fn of(name: &str) -> &'static Feature {
        FEATURES.iter().find(|f| f.name == name).unwrap()
    }

    #[test]
    fn every_feature_has_a_format() {
        for f in FEATURES.iter().filter(|f| !f.write.is_empty()) {
            let text = format(f);
            assert!(
                text.len() > 10 && !text.contains("null: any"),
                "{}: {text}",
                f.name
            );
        }
        for kind in RIG {
            assert!(format(of("rig")).contains(&format!("\"{kind}\"")), "{kind}");
        }
        assert!(!format(of("rig")).contains("\"start\""));
    }

    #[test]
    fn keeps_what_was_not_sent_and_fills_the_revision() {
        let state = json!({"input_trim_db": -3.5, "output_level_db": 2.0, "mono": true});
        let sent = body(of("levels"), &json!({"output_level_db": 1.0}), &state).unwrap();
        assert_eq!(
            sent,
            json!({"input_trim_db": -3.5, "output_level_db": 1.0, "mono": true})
        );
        let sent = body(
            of("midi"),
            &json!({"channel": 2}),
            &json!({"revision": "a", "channel": 1}),
        )
        .unwrap();
        assert_eq!(sent, json!({"expected_revision": "a", "channel": 2}));
        let rig =
            json!({"session": "s", "revision": 4, "control": {"session": "c", "revision": 9}});
        let sent = body(
            of("rig"),
            &json!({"kind": "branch", "command": {"branch": "b", "enabled": false}}),
            &rig,
        )
        .unwrap();
        assert_eq!(
            sent["action"]["command"],
            json!({"branch": "b", "enabled": false, "session": "c", "expected_revision": 9})
        );
    }

    #[test]
    fn refuses_deleting_loud_jumps_and_other_rig_actions() {
        let loud = json!({"output_level_db": 9.0});
        assert!(refused(of("levels"), &loud, &json!({"output_level_db": 0.0})).is_some());
        assert!(refused(of("levels"), &loud, &json!({"output_level_db": 5.0})).is_none());
        assert!(
            refused(
                of("room_eq"),
                &json!({"kind": "delete", "profile": "x"}),
                &Value::Null
            )
            .is_some()
        );
        assert!(refused(of("rig"), &json!({"kind": "reconfigure"}), &Value::Null).is_some());
    }
}
