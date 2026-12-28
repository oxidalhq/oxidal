// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.
//! Morph: moves the playing rig between two of its scenes.
//! @see docs/morph.md
use crate::device::Device;
use serde_json::{Value, json};

fn scene<'c>(control: &'c Value, wanted: &str) -> Result<&'c Value, String> {
    let all = control["scenes"]["scenes"]
        .as_array()
        .map(Vec::as_slice)
        .unwrap_or(&[]);
    all.iter()
        .find(|s| {
            s["name"]
                .as_str()
                .is_some_and(|n| n.eq_ignore_ascii_case(wanted))
                || s["id"] == wanted
        })
        .ok_or_else(|| {
            let names: Vec<_> = all.iter().filter_map(|s| s["name"].as_str()).collect();
            format!(
                "The playing preset has no scene \"{wanted}\". It has: {}",
                names.join(", ")
            )
        })
}

fn position(args: &Value) -> Result<Option<Value>, String> {
    Ok(match &args["move"] {
        Value::Null => None,
        Value::String(s) if s == "target" => Some(json!({"kind": "gate", "down": true})),
        Value::String(s) if s == "base" => Some(json!({"kind": "gate", "down": false})),
        v => {
            let percent = v
                .as_f64()
                .filter(|p| (0.0..=100.0).contains(p))
                .ok_or("move is target, base or a number from 0 to 100.")?;
            Some(json!({"kind": "set", "position": percent / 100.0}))
        }
    })
}

pub fn run(device: &Device, args: &Value) -> Result<Value, String> {
    let gesture = position(args)?;
    let rig = device.get("rig-audio")?;
    let control = &rig["control"];
    let base = control["scene"].as_str().ok_or(
        "Morph needs a playing preset with scenes, on one of its scenes. Use play_scene first.",
    )?;
    let saved = device.get("morph")?;
    let held = saved
        .as_array()
        .into_iter()
        .flatten()
        .find(|p| p["base"] == base)
        .cloned()
        .unwrap_or(Value::Null);
    let name = |id: &Value| {
        scene(control, id.as_str().unwrap_or(""))
            .map(|s| s["name"].clone())
            .unwrap_or(Value::Null)
    };
    let target = match args["target"].as_str() {
        Some(wanted) => scene(control, wanted)?["id"].clone(),
        None if control["morph"]["target"].is_string() => control["morph"]["target"].clone(),
        None if held["target"].is_string() => held["target"].clone(),
        None => return Err("Send target, the scene to move towards.".into()),
    };
    if target == base {
        return Err("The target is the scene that is playing. Choose another one, or use play_scene to change the base.".into());
    }
    let time = |key: &str, usual: u64| -> Result<Value, String> {
        let ms = args[key].as_u64().or(held[key].as_u64()).unwrap_or(usual);
        (10..=10_000)
            .contains(&ms)
            .then(|| json!(ms))
            .ok_or(format!("{key} is 10 to 10000."))
    };
    let (rise, fall) = (time("rise_ms", 1200)?, time("fall_ms", 2000)?);
    let mut result = json!({"base": name(&json!(base)), "target": name(&target), "rise_ms": rise, "fall_ms": fall});
    if args["save"] == true {
        let mode = args["mode"]
            .as_str()
            .or(held["mode"].as_str())
            .unwrap_or("toggle");
        let mut profile = json!({"revision": control["source_revision"], "base": base, "target": target, "rise_ms": rise,
            "fall_ms": fall, "steps": args["steps"].as_u64().or(held["steps"].as_u64()).unwrap_or(4), "mode": mode});
        // The player's footswitch stays assigned.
        if held["binding"].is_object() {
            profile["binding"] = held["binding"].clone();
        }
        device.post(
            "morph",
            &json!({"session": control["session"], "base": base, "profile": profile}),
        )?;
        result["saved"] = json!(
            "For this scene of this version of the preset. The player assigns a footswitch in Oxidal under Scenes, Morph."
        );
    }
    if let Some(gesture) = gesture {
        let after = device
            .post("rig-audio", &json!({"session": rig["session"], "expected_revision": rig["revision"], "action": {"kind": "morph", "command": {
                "session": control["session"], "expected_revision": control["revision"], "base": base, "target": target,
                "rise_ms": rise, "fall_ms": fall, "gesture": gesture}}}))
            .map_err(|why| format!("{why}. Morph moves path levels and smooth effect settings, so the two scenes must share blocks and differ in those."))?;
        result["morph"] = after["control"]["morph"].clone();
    }
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_a_position() {
        assert_eq!(
            position(&json!({"move": 50})).unwrap().unwrap()["position"],
            0.5
        );
        assert_eq!(
            position(&json!({"move": "base"})).unwrap().unwrap()["down"],
            false
        );
        assert!(position(&json!({"move": 101})).is_err());
        assert!(position(&json!({})).unwrap().is_none());
    }
}
