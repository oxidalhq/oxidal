// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.
//! Notes on a preset: cards on the rig's map, and one line for each scene that
//! Gig Mode shows. A note never changes the sound or the preset's version, and
//! notes that are already there stay as they are.
//! @see docs/interface.md#canvas-notes
use crate::device::{Device, new_id};
use serde_json::{Value, json};

const SCENE_LINE: usize = 80;
/// A note's width when it has none of its own, and the gap to the next one.
const WIDTH: f64 = 200.0;
const GAP: f64 = 24.0;

fn list<'v>(v: &'v Value, key: &str) -> &'v [Value] {
    v[key].as_array().map(Vec::as_slice).unwrap_or(&[])
}

/// The scenes' names and IDs from a stored preset.
fn scenes(manifest: &Value) -> Vec<(&str, &str)> {
    manifest["extensions"]
        .as_object()
        .into_iter()
        .flatten()
        .filter(|(key, _)| key.starts_with("urn:oxidal:scenes:"))
        .flat_map(|(_, v)| list(v, "scenes"))
        .filter_map(|s| Some((s["name"].as_str()?, s["id"].as_str()?)))
        .collect()
}

/// How many paths lie on top of each other at most.
fn lanes(chain: &[Value]) -> usize {
    let of = |paths: &Value| -> usize {
        let each = |c: &Value| lanes(c.as_array().map(Vec::as_slice).unwrap_or(&[]));
        match paths {
            Value::Object(all) => all.values().map(each).sum(),
            Value::Array(all) => all.iter().map(each).sum(),
            _ => 0,
        }
    };
    chain
        .iter()
        .map(|b| of(&b["parallel"]))
        .max()
        .unwrap_or(0)
        .max(1)
}

pub fn read(device: &Device, revision: &str, manifest: &Value) -> Value {
    let map = device
        .get(&format!("presets/rigs/{revision}/notes"))
        .unwrap_or(Value::Null);
    let lines = device
        .get(&format!("presets/rigs/{revision}/scene-notes"))
        .unwrap_or(Value::Null);
    let by_scene: serde_json::Map<_, _> = scenes(manifest)
        .into_iter()
        .filter_map(|(name, id)| Some((name.to_owned(), lines["notes"].get(id)?.clone())))
        .collect();
    json!({"map": list(&map, "notes").iter().map(|n| n["text"].clone()).collect::<Vec<_>>(), "scenes": by_scene})
}

pub fn add(device: &Device, args: &Value, recipe: &Value) -> Result<Value, String> {
    let revision = args["revision"].as_str().unwrap_or("");
    let said = args["text"].as_str().unwrap_or("").trim();
    if said.is_empty() {
        return Err("A note needs text.".into());
    }
    if let Some(wanted) = args["scene"].as_str() {
        let saved = device.get(&format!("presets/rigs/{revision}"))?;
        return scene_line(device, revision, &saved["manifest"], wanted, said, args);
    }
    let path = format!("presets/rigs/{revision}/notes");
    let held = device.get(&path)?;
    let mut notes = list(&held, "notes").to_vec();
    if notes.iter().any(|n| n["text"] == said) {
        return Ok(json!({"saved": true, "note": "That note was already there."}));
    }
    let paths = recipe["paths"].as_object().map_or(0, |all| {
        all.values()
            .map(|c| lanes(c.as_array().map(Vec::as_slice).unwrap_or(&[])))
            .sum()
    });
    let rows = paths
        .max(lanes(list(recipe, "before")))
        .max(lanes(list(recipe, "after")));
    // Below the chain, because a note grows downwards, and right of the others.
    let x = notes
        .iter()
        .filter_map(|n| Some(n["x"].as_f64()? + n["w"].as_f64().unwrap_or(WIDTH) + GAP))
        .fold(0.0, f64::max);
    notes.push(json!({"id": new_id()?, "text": said, "tone": "paper", "x": x, "y": 60.0 + 90.0 * rows as f64,
        "perform": args["gig"] == true, "fixed": args["chords"] == true}));
    device.put(
        &path,
        &json!({"expected": held["revision"], "notes": notes}),
    )?;
    Ok(
        json!({"saved": true, "where": "On the rig's map in Oxidal, below the chain. The player can move it."}),
    )
}

fn scene_line(
    device: &Device,
    revision: &str,
    manifest: &Value,
    wanted: &str,
    said: &str,
    args: &Value,
) -> Result<Value, String> {
    let all = scenes(manifest);
    let (name, id) = all
        .iter()
        .find(|(name, id)| name.eq_ignore_ascii_case(wanted) || *id == wanted)
        .ok_or_else(|| {
            let names: Vec<_> = all.iter().map(|(name, _)| *name).collect();
            format!(
                "No scene is called \"{wanted}\". It has: {}",
                names.join(", ")
            )
        })?;
    if said.chars().count() > SCENE_LINE || said.contains('\n') {
        return Err(format!(
            "A scene note is one line of up to {SCENE_LINE} characters, because it is read on stage. Put longer text on the map by leaving out scene."
        ));
    }
    let path = format!("presets/rigs/{revision}/scene-notes");
    let held = device.get(&path)?;
    if let Some(now) = held["notes"][*id].as_str()
        && now != said
        && args["replace"] != true
    {
        return Err(format!(
            "{name} already has the note \"{now}\". Ask the player, then send replace."
        ));
    }
    device.put(
        &path,
        &json!({"expected": held["revision"], "scene": id, "text": said}),
    )?;
    Ok(json!({"saved": true, "scene": name, "where": "Below the scene name in Gig Mode."}))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn counts_paths_inside_paths() {
        let chain = json!([{"gear": "1:1"}, {"parallel": {"a": [{"gear": "1:1"}],
            "b": [{"parallel": {"c": [], "d": []}}]}}]);
        assert_eq!(lanes(chain.as_array().unwrap()), 3);
        assert_eq!(lanes(&[]), 1);
    }
}
