// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.
//! Practice uses the same local dry recordings and single rendering slot as audition.
//! @see docs/ai-assistants.md
use crate::device::Device;
use serde_json::{Value, json};
pub(crate) fn schema() -> Value {
    json!({"type":"object","required":["action"],"additionalProperties":false,"properties":{
    "action":{"enum":["coach","start","resume","next","status","cancel"]},
    "passage":{"type":"object","description":"Labelled DI passage as in audition, including recording, start, seconds, guitar, pickup, tuning, level and passage."},
    "bpm":{"type":"number","minimum":30,"maximum":300},
    "step":{"type":"number","minimum":0,"maximum":20},
    "take_index":{"type":"integer","minimum":0,"maximum":8,"description":"Take for the next exercise. Zero is the main passage, then alternatives in order."},
    "next_bpm":{"type":"number","minimum":30,"maximum":300,"description":"Override the suggested next tempo without changing the measured take."},
    "count_in":{"type":"integer","minimum":0,"maximum":16},
    "offset_ms":{"type":"number","description":"First expected beat relative to passage start."},
    "takes":{"type":"array","maxItems":8,"description":"Alternative labelled passages of the same exercise for review."},
    "id":{"type":"string","description":"Current comparison id from status."},
    "rounds":{"type":"array","maxItems":12,"items":{"type":"array","minItems":3,"maxItems":3,"items":{"type":"object","required":["revision"]}},"description":"Each round contains an original and two alternatives with revision and optional scene."},
    "max_candidates":{"type":"integer","minimum":3,"maximum":36},
    "max_bytes":{"type":"integer","description":"Cumulative stereo PCM allowance."},
    "max_seconds":{"type":"integer","description":"Wall clock budget including review and interruption."},
    "confirm":{"type":"boolean","description":"Only after agreement to start, resume or replace the reviewed comparison."}
    }})
}
pub(crate) fn run(d: &Device, args: &Value) -> Result<Value, String> {
    let mut request = args.clone();
    let action =
        match args["action"].as_str() {
            Some("coach") => "coach",
            Some("status") => "status",
            Some("cancel") => "cancel",
            Some(a @ ("start" | "resume" | "next")) if args["confirm"] == true => match a {
                "start" => "experiment",
                "resume" => "resume",
                _ => "next",
            },
            _ => return Err(
                "Choose a practice action. Explain changes and ask before passing confirm:true."
                    .into(),
            ),
        };
    request["action"] = action.into();
    let mut out = d.post("audition", &request)?;
    if action == "coach" {
        return Ok(out);
    }
    let c = &mut out["comparison"];
    if let Some(takes) = c.get_mut("takes").and_then(Value::as_array_mut) {
        for take in takes {
            if let Some(o) = take.as_object_mut() {
                o.remove("url");
            }
        }
    }
    Ok(json!({"comparison":c}))
}
