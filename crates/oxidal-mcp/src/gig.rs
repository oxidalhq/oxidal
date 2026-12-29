// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.
//! Read-only set preparation and review. A recommendation never recalls a sound.
//! See docs/library.md and docs/monitoring.md.
mod maintenance;
mod monitor;
mod rehearsal;
mod set;

use crate::device::Device;
#[cfg(test)]
use maintenance::duplicates;
use serde_json::{Value, json};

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
        "from_ms":{"type":"integer","minimum":0,"description":"Review or sample a soundcheck phrase from this Unix millisecond, inclusive."},
        "to_ms":{"type":"integer","minimum":0,"description":"Review or sample a soundcheck phrase through this Unix millisecond, inclusive."},
        "events":{"type":"array","items":event,"maxItems":128,"description":"Optional observed events to align with the device's sampled history. Never invent missing events."},
        "keep":{"type":"array","maxItems":128,"uniqueItems":true,"items":{"type":"integer","minimum":0},"description":"Zero-based indices in events of adjustments chosen by the player. Returns a review list without saving changes."},
        "keep_recorded":{"type":"array","maxItems":128,"uniqueItems":true,"items":{"type":"string","maxLength":128},"description":"For review, select device adjustment detail.id values to consider keeping. Nothing is saved."},
        "scan_models":{"type":"boolean","description":"For maintenance, check references to up to eight installed models. Use the returned next cursor to continue."},
        "after":{"type":"string","pattern":"^[a-f0-9]{64}$","description":"Model cursor returned by the previous maintenance scan."},
        "model":{"type":"string","maxLength":128,"description":"For maintenance, inspect references to one installed local model ID."}
    }})
}

fn list<'a>(v: &'a Value, key: &str) -> &'a [Value] {
    v[key].as_array().map_or(&[], Vec::as_slice)
}

pub(crate) fn run(d: &Device, args: &Value) -> Result<Value, String> {
    let fields: &[&str] = match args["action"].as_str() {
        Some("check") => &["expected_revision", "observed"],
        Some("soundcheck") => &["step", "from_ms", "to_ms"],
        Some("review") => &["from_ms", "to_ms", "events", "keep", "keep_recorded"],
        Some("maintenance") => &["model", "scan_models", "after"],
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
        _ => maintenance::preview(d, args),
    }
}

#[cfg(test)]
mod tests;
