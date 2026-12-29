// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.
//! Read-only set preparation and review. A recommendation never recalls a sound.
//! See docs/library.md and docs/monitoring.md.
mod monitor;
mod set;

use crate::device::Device;
use serde_json::{Value, json};
use std::collections::BTreeMap;

const STEPS: [&str; 5] = [
    "soft_clean",
    "hard_rhythm",
    "lead",
    "sustained_chord",
    "silence",
];
const EVENTS: [&str; 5] = ["cue", "override", "midi", "interruption", "adjustment"];

pub(crate) fn schema() -> Value {
    let observation = json!({
        "type":"object","required":["input","channel","controller","value"],"additionalProperties":false,
        "properties":{
            "input":{"type":"string","description":"Exact MIDI input ID from this device."},
            "channel":{"type":"integer","minimum":1,"maximum":16},
            "controller":{"type":"integer","minimum":0,"maximum":127},
            "value":{"type":"integer","minimum":0,"maximum":127}
        }
    });
    let event = json!({
        "type":"object","required":["at_ms","kind","detail"],"additionalProperties":false,
        "properties":{
            "at_ms":{"type":"integer","minimum":0,"description":"Unix milliseconds, on the same clock as the monitor."},
            "kind":{"type":"string","enum":EVENTS},
            "detail":{"type":"string","minLength":1,"maxLength":256}
        }
    });
    json!({"type":"object","additionalProperties":false,"required":["action"],"properties":{
        "action":{"type":"string","enum":["check","soundcheck","review","maintenance"]},
        "expected_revision":{"type":"string","description":"For check, reject an out-of-date set order."},
        "observed":{"type":"array","items":observation,"maxItems":64,"description":"For check, only CC messages actually observed during Learn. Proposals never change the MIDI map."},
        "step":{"type":"string","enum":STEPS,"description":"For soundcheck, the phrase the player is performing now. Omit for the guide."},
        "from_ms":{"type":"integer","minimum":0,"description":"Review from this Unix millisecond, inclusive."},
        "to_ms":{"type":"integer","minimum":0,"description":"Review through this Unix millisecond, inclusive."},
        "events":{"type":"array","items":event,"maxItems":128,"description":"Optional observed events to align with the device's sampled history. Never invent missing events."},
        "keep":{"type":"array","maxItems":128,"uniqueItems":true,"items":{"type":"integer","minimum":0},"description":"Zero-based indices in events of adjustments chosen by the player. Returns a review list without saving changes."},
        "model":{"type":"string","maxLength":128,"description":"For maintenance, inspect references to one installed local model ID."}
    }})
}

fn list<'a>(v: &'a Value, key: &str) -> &'a [Value] {
    v[key].as_array().map_or(&[], Vec::as_slice)
}

pub(crate) fn run(d: &Device, args: &Value) -> Result<Value, String> {
    let fields: &[&str] = match args["action"].as_str() {
        Some("check") => &["expected_revision", "observed"],
        Some("soundcheck") => &["step"],
        Some("review") => &["from_ms", "to_ms", "events", "keep"],
        Some("maintenance") => &["model"],
        _ => return Err("Choose check, soundcheck, review or maintenance.".into()),
    };
    if let Some(k) = args
        .as_object()
        .unwrap()
        .keys()
        .find(|k| *k != "action" && !fields.contains(&k.as_str()))
    {
        return Err(format!("The selected gig action does not accept {k}."));
    }
    match args["action"].as_str() {
        Some("check") => set::check(d, args),
        Some("soundcheck") => monitor::soundcheck(d, args),
        Some("review") => monitor::review(&d.get("monitor/history")?, args),
        _ => maintenance(d, args),
    }
}

fn duplicates(assets: &[Value]) -> Value {
    let mut originals = BTreeMap::<&str, Vec<&Value>>::new();
    let mut renders = BTreeMap::<(&str, u64, u64), Vec<Value>>::new();
    for a in assets {
        if let Some(hash) = a["source"]["sha256"].as_str().filter(|s| !s.is_empty()) {
            originals.entry(hash).or_default().push(&a["id"]);
        }
        for r in list(a, "renders") {
            if let (Some(hash), Some(rate), Some(channels)) = (
                r["sha256"].as_str(),
                r["rate"].as_u64(),
                r["channels"].as_u64(),
            ) {
                renders
                    .entry((hash, rate, channels))
                    .or_default()
                    .push(json!({"asset":a["id"],"rate":rate,"channels":channels}));
            }
        }
    }
    json!({"same_source":originals.into_values().filter(|g|g.len()>1).collect::<Vec<_>>(),
        "same_render":renders.into_values().filter(|g|g.len()>1).collect::<Vec<_>>()})
}

fn maintenance(d: &Device, args: &Value) -> Result<Value, String> {
    let model = if let Some(m) = args.get("model") {
        let id = m
            .as_str()
            .filter(|s| {
                (1..=128).contains(&s.len())
                    && s.bytes()
                        .all(|c| c.is_ascii_alphanumeric() || b"-_.".contains(&c))
            })
            .ok_or("Choose an installed local model ID.")?;
        let preview = d.get(&format!("models/local/removal?id={id}"))?;
        let users = &preview["model"]["protected_by"];
        if preview["model"]["id"] != id || !users.is_array() {
            return Err("Model reference check unavailable.".into());
        }
        json!({"id":id,"used_by":users,"blocked":preview["blocked"],"unused_candidate":users==&json!([])&&preview["blocked"].is_null()})
    } else {
        Value::Null
    };
    let media = d.get("media")?;
    let rehearsal = d.get("presets/set-list/rehearsal")?;
    let blocked = list(&rehearsal, "entries")
        .iter()
        .filter(|e| e["status"] == "blocked")
        .collect::<Vec<_>>();
    Ok(
        json!({"preview_only":true,"set_revision":rehearsal["revision"],"broken_entries":blocked,
        "media":duplicates(list(&media,"assets")),"quarantined_count":list(&media,"quarantined").len(),
        "model":model,"next":"Inspect links, saved versions and recordings in Library. Matching audio can have different uses. Remove items manually only after a fresh preview."}),
    )
}

#[cfg(test)]
mod tests;
