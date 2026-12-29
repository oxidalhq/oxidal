// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.
//! Match each repeated song by occurrence, never by its position or title.
use super::{Device, Value, json, list, monitor};
use std::collections::{BTreeMap, BTreeSet};

fn number(e: &Value, key: &str, min: u64, max: u64) -> Result<u64, String> {
    e[key]
        .as_u64()
        .filter(|n| (min..=max).contains(n))
        .ok_or_else(|| format!("Send {key} from {min} to {max}."))
}

fn occupied(v: &Value, cc: u64) -> bool {
    match v {
        Value::Object(o) => v["controller"] == cc || o.values().any(|x| occupied(x, cc)),
        Value::Array(a) => a.iter().any(|x| occupied(x, cc)),
        _ => false,
    }
}

pub(super) fn switches(map: &Value, devices: &Value, args: &Value) -> Result<Value, String> {
    let observations = match args.get("observed") {
        None => &[][..],
        Some(Value::Array(a)) if a.len() <= 64 => a.as_slice(),
        _ => return Err("Send at most 64 observed MIDI messages.".into()),
    };
    let mut actions = vec![];
    let mut assigned = vec![];
    for action in ["next", "previous", "mute", "tuner", "tap", "boost"] {
        if map["navigation"][action].is_object() {
            assigned.push(action)
        } else {
            actions.push(action)
        }
    }
    let mut used = BTreeSet::new();
    let mut proposals = vec![];
    let mut rejected = vec![];
    for (index, o) in observations.iter().enumerate() {
        let source = o["input"]
            .as_str()
            .filter(|s| !s.is_empty())
            .ok_or("Include the observed MIDI input ID.")?;
        let cc = number(o, "controller", 0, 127)?;
        let channel = number(o, "channel", 1, 16)?;
        let value = number(o, "value", 0, 127)?;
        let configured = std::iter::once(map)
            .chain(list(map, "extra_inputs"))
            .any(|m| m["input"] == source && (m["channel"] == 0 || m["channel"] == channel));
        let reason = if !configured {
            Some("Source or channel is not enabled.")
        } else if devices["available"] != true
            || !list(devices, "inputs").iter().any(|i| i["id"] == source)
        {
            Some("Input is offline.")
        } else if value < 64 {
            Some("Release or low value.")
        } else if matches!(cc, 0 | 32) {
            Some("Bank select is reserved.")
        } else if occupied(map, cc) || !used.insert(cc) {
            Some("Already used or observed.")
        } else if proposals.len() >= actions.len() {
            Some("All requested actions have candidates.")
        } else {
            None
        };
        if let Some(reason) = reason {
            rejected.push(json!({"index":index,"reason":reason}));
        } else {
            proposals.push(json!({"index":index,"input":source,"channel":channel,"controller":cc,"action":actions[proposals.len()]}));
        }
    }
    Ok(
        json!({"revision":map["revision"],"input":map["input"],"inputs_online":list(devices,"inputs").iter().map(|v|&v["id"]).collect::<Vec<_>>(),
        "mapped":assigned,"unmapped":actions,"proposed":proposals,"ignored":rejected,
        "scope":"Navigation bindings affect all enabled inputs. Test in MIDI Learn on each controller before saving. Program changes are left for set recall."}),
    )
}

// Compare only calibration entries verified against this exact revision and output mode.
pub(super) fn level(row: &Value, calibration: &Value, boosts: &Value) -> Value {
    let scene = &row["entry"]["settings"]["scene"];
    let Some(reading) = list(calibration, "entries").iter().find(|e| {
        let v = &e["verified_rig"];
        v["revision"] == row["content"]
            && if scene.is_null() {
                v["opening"] == true
            } else {
                v["scene"] == *scene
            }
    }) else {
        return Value::Null;
    };
    let (Some(key), Some(raw), Some(correction)) = (
        reading["key"].as_str(),
        reading["lufs"].as_f64(),
        reading["offset_db"].as_f64(),
    ) else {
        return Value::Null;
    };
    let boost = |k: &str| boosts["boosts"][k].as_f64().unwrap_or_default();
    let gain =
        (boost(key) + key.split_once('#').map_or(0., |(base, _)| boost(base))).clamp(-12., 12.);
    json!({"raw_lufs":raw,"offset_db":correction,"boost_db":gain,"estimated_lufs":raw+correction+gain})
}

pub(super) fn entries(
    order: &Value,
    report: &Value,
    rigs: &[Value],
    calibration: &Value,
    boosts: &Value,
    map: &Value,
) -> Result<Vec<Value>, String> {
    if order["revision"].as_str().is_none() || order["revision"] != report["revision"] {
        return Err("Set order changed during rehearsal. Run check again.".into());
    }
    let rows = order["entries"].as_array().ok_or("Missing set order.")?;
    let reports = report["entries"]
        .as_array()
        .ok_or("Missing rehearsal checks.")?;
    let by_id: BTreeMap<_, _> = reports
        .iter()
        .filter_map(|r| Some((r["id"].as_str()?, r)))
        .collect();
    if by_id.len() != rows.len() || reports.len() != rows.len() {
        return Err("Set entries changed during rehearsal.".into());
    }
    let catalog: BTreeMap<_, _> = rigs
        .iter()
        .filter_map(|r| Some((r["revision"].as_str()?, r)))
        .collect();
    let mut result = vec![];
    let mut previous = None;
    for row in rows {
        let item = &row["entry"];
        let id = item["id"].as_str().ok_or("Missing occurrence ID.")?;
        let r = by_id.get(id).ok_or("Rehearsal and set entries differ.")?;
        let revision = row["content"].as_str().ok_or("Missing preset revision.")?;
        let rig = catalog.get(revision);
        let blocks = rig.and_then(|g| {
            g["native_instances"]
                .as_u64()?
                .checked_add(g["lv2_instances"].as_u64()?)
        });
        let level = level(row, calibration, boosts);
        let value = level["estimated_lufs"].as_f64();
        let jump = value
            .zip(previous)
            .map(|(current, before): (f64, f64)| current - before);
        previous = value;
        let scene = &item["settings"]["scene"];
        let mapped = !scene.is_null()
            && list(map, "entries")
                .iter()
                .filter(|e| e["entry"] == item["preset"])
                .any(|e| {
                    list(e, "bindings").iter().any(|b| {
                        b["scene"] == *scene
                            && !list(e, "disabled").iter().any(|x| {
                                x["kind"] == "scene"
                                    && x["program"] == b["program"]
                                    && x["controller"] == b["controller"]
                            })
                    })
                });
        let status = r["status"]
            .as_str()
            .filter(|s| matches!(*s, "prepared" | "loads_on_recall" | "blocked"))
            .ok_or("Unknown readiness for a set entry.")?;
        result.push(json!({"id":id,"name":row["name"],"revision":revision,"kind":item["preset"]["kind"],
            "scene":scene,"scene_midi_binding":scene.as_str().map(|_|mapped),"blocks":blocks,
            "status":status,"sound":r["sound"],"accompaniment":r["accompaniment"],"sheet":r["sheet"],
            "level":level,"change_lu":jump,"check_level":jump.map(|v|v.abs()>3.),
            "transition":match status{"blocked"=>"Resolve dependencies or rehearse a fallback.","prepared"=>"Prepared now. Rehearse overlaps and tails.",_=>"May restart audio. Leave time or prepare first."}}));
    }
    Ok(result)
}

pub(super) fn alternatives(rows: &mut [Value]) -> Value {
    let mut choices:Vec<_>=rows.iter().filter(|r|r["status"]!="blocked" && r["kind"]=="rig" && r["blocks"].is_u64())
        .map(|r|json!({"id":r["id"],"revision":r["revision"],"scene":r["scene"],"name":r["name"],"blocks":r["blocks"],"status":r["status"]})).collect();
    choices.sort_by_key(|c| (c["status"] != "prepared", c["blocks"].as_u64()));
    for r in rows {
        r["fallback"] = choices
            .iter()
            .find(|c| c["revision"] != r["revision"])
            .cloned()
            .unwrap_or(Value::Null);
    }
    choices.into_iter().next().unwrap_or(Value::Null)
}

pub(super) fn check(d: &Device, args: &Value) -> Result<Value, String> {
    let order = d.get("presets/set-list")?;
    if let Some(expected) = args.get("expected_revision")
        && *expected != order["revision"]
    {
        return Err("Set list changed. Read the current order before planning.".into());
    }
    let map = d.get("midi/map")?;
    let midi = switches(&map, &d.get("midi/devices")?, args)?;
    let rigs = d.pages("presets/rigs", "presets")?;
    let bank = d.get("presets/keep-ready")?;
    let levels = d.get("calibration")?;
    let boosts = d.get("boosts")?;
    let report = d.get("presets/set-list/rehearsal")?;
    let mut rows = entries(&order, &report, &rigs, &levels, &boosts, &map)?;
    let emergency = alternatives(&mut rows);
    let required: BTreeSet<_> = rows
        .iter()
        .filter(|r| r["kind"] == "rig" && r["status"] != "blocked")
        .filter_map(|r| r["revision"].as_str())
        .collect();
    let prepared: BTreeSet<_> = rows
        .iter()
        .filter(|r| r["kind"] == "rig" && r["status"] == "prepared")
        .filter_map(|r| r["revision"].as_str())
        .collect();
    let prepare: Vec<_> = required.difference(&prepared).copied().collect();
    let missing: Vec<_> = required
        .iter()
        .filter(|rev| !list(&bank, "revisions").iter().any(|b| b == **rev))
        .collect();
    let waiting = rows
        .iter()
        .filter(|e| e["status"] == "loads_on_recall")
        .count();
    let blocked = rows.iter().filter(|e| e["status"] == "blocked").count();
    let unmeasured = rows.iter().filter(|e| e["level"].is_null()).count();
    let monitor = d.get("monitor")?;
    let host = &monitor["host"];
    let available = host["memory_total_bytes"]
        .as_u64()
        .zip(host["memory_used_bytes"].as_u64())
        .and_then(|(total, used)| total.checked_sub(used));
    Ok(
        json!({"preview_only":true,"revision":order["revision"],"entries":rows,
        "blocked":blocked,"loads_on_recall":waiting,"unmeasured":unmeasured,"waiting_for_gear":list(&order,"waiting").len(),
        "bank":{"unique_playable_rigs":required.len(),"saved_slots":list(&bank,"revisions").len(),"missing_from_bank":missing,
            "prepared_playable_rigs":prepared.len(),"still_to_prepare":prepare,"memory_available_bytes":available,
            "all_prepared_now":!rows.is_empty()&&blocked==0&&waiting==0,"live_load":monitor::load(&monitor),
            "capacity":"Repeated songs share a prepared revision. Available RAM alone cannot guarantee that more rigs will fit. Rehearse the busiest transitions before relying on this bank. Block counts do not predict CPU."},
        "midi":midi,"emergency_rig":emergency,
        "guidance":"Try prepared alternatives first, then fewer blocks. Rehearse the listed occurrence and check its scene and level. No automatic substitution. Estimated jumps over 3 LU merit review."}),
    )
}
