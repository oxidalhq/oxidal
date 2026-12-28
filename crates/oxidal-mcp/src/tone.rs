// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.
//! Read-only tone measurements and copy proposals. The normal preset tools
//! own validation, saving, undo and playback. See docs/ai-assistants.md.
mod analysis;
mod recipes;

use crate::tools::Tools;
use serde_json::{Value, json};

type Reply = Result<Value, String>;

fn text<'a>(v: &'a Value, key: &str) -> &'a str {
    v[key].as_str().unwrap_or_default()
}
fn rows<'a>(v: &'a Value, key: &str) -> &'a [Value] {
    v[key].as_array().map_or(&[], Vec::as_slice)
}
fn required<'a>(v: &'a Value, key: &str) -> Result<&'a str, String> {
    v[key]
        .as_str()
        .filter(|s| !s.trim().is_empty())
        .ok_or_else(|| format!("Supply {key}."))
}

pub(crate) fn schema() -> Value {
    let range =
        json!({"type":"array","items":{"type":["number","null"]},"minItems":2,"maxItems":2});
    let mut filters = json!({});
    for key in analysis::FILTERS {
        filters[key] = range.clone();
    }
    json!({"type":"object","required":["action"],"properties":{
        "action":{"type":"string","enum":["explore","match","compare","repair","combine","family"]},
        "id":{"type":"string","description":"Expected revealed audition ID. Required to repair a labelled take."},
        "label":{"type":"string","enum":["A","B","C"],"description":"Explore relative to this take or repair it. Defaults to the original."},
        "filters":{"type":"object","properties":filters,"additionalProperties":false,"description":"Inclusive [min,max], null for open end. Cost counts capture and effect instances, not CPU."},
        "sections":{"type":"array","minItems":1,"maxItems":4,"description":"Match each section against the three revealed takes. Use a song and optional stem with start and seconds, or a revealed label as the target.","items":{"type":"object","properties":{
            "song":{"type":"string"},"part":{"type":"string"},"start":{"type":"number","minimum":0},"seconds":{"type":"number","minimum":2,"maximum":20},
            "label":{"type":"string","enum":["A","B","C"]},"layered":{"type":"boolean"},"bleed":{"type":"boolean"},"unlike_playing":{"type":"boolean"}}}},
        "revisions":{"type":"array","minItems":2,"maxItems":2,"items":{"type":"string"},"description":"Compare the first saved recipe with the second."},
        "goal":{"type":"string","enum":["headroom","headphones","practice","recording","mono","stereo","lighter","guitar","gate","noise","mix"]},
        "scenes":{"type":"array","minItems":1,"maxItems":16,"items":{"type":"object","required":["revision","scene"],"properties":{
            "revision":{"type":"string"},"scene":{"type":"string","description":"Exact name or ID"},"name":{"type":"string","description":"New scene name"},"level_db":{"type":"number","minimum":-12,"maximum":12}}}},
        "name":{"type":"string","description":"New copy name."},
        "revision":{"type":"string","description":"Family source, including its scenes. Omit for a gear search."},
        "slot":{"type":"string","description":"JSON pointer to a capture block such as /after/0. Hold the rest of the chain fixed."},
        "kind":{"type":"string","enum":["amp","amp-cab","pedal","cab","space","effect"]},
        "query":{"type":"string","description":"Observed name or possible label from a photo. Confirm uncertain matches before building."},
        "size":{"type":"string","enum":["lite","full"]},
        "move_to":{"type":"integer","minimum":0,"description":"Alternatively move a block to this zero-based position in the same serial section."}
    }})
}

fn revealed(index: &Value, args: &Value) -> Result<(), String> {
    let c = &index["comparison"];
    if c["status"] != "ready" || c["revealed"] != true || rows(c, "takes").len() != 3 {
        return Err(
            "Use audition to finish a comparison, vote and explicitly reveal the takes first."
                .into(),
        );
    }
    if (args.get("id").is_some() && args["id"] != c["id"]) || !rows(c, "stale").is_empty() {
        return Err(
            "The comparison changed. Refresh audition before using these measurements.".into(),
        );
    }
    if !c["kept"].is_null() {
        return Err("This comparison has already been kept. Prepare a fresh comparison to verify its inputs.".into());
    }
    Ok(())
}
pub(crate) fn run(t: &mut Tools, args: &Value) -> Reply {
    match required(args, "action")? {
        "compare" => recipes::compare(t, args),
        "combine" => recipes::combine(t, args),
        "family" => recipes::family(t, args),
        action @ ("explore" | "match" | "repair") => {
            let index = t.device()?.post("audition", &json!({"action":"status"}))?;
            revealed(&index, args)?;
            let c = &index["comparison"];
            let takes = rows(c, "takes");
            let baseline = if args.get("label").is_some() {
                takes.iter().find(|r| r["label"] == args["label"])
            } else {
                takes.iter().find(|r| r["original"] == true)
            }
            .ok_or("Choose a revealed take.")?;
            if action == "repair" {
                required(args, "id")?;
                let mut result = recipes::repair(t, args, baseline)?;
                result["evidence"] = analysis::diagnosis(&baseline["measurements"]);
                return Ok(result);
            }
            let mut result = analysis::explore(t, args, takes, baseline)?;
            result["id"] = c["id"].clone();
            result["passage"] = c["passage"].clone();
            Ok(result)
        }
        _ => Err("Choose explore, match, compare, repair, combine or family.".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn protects_the_vote_and_refuses_stale_or_replaced_comparisons() {
        let mut index = json!({"comparison":{"status":"ready","id":"now","takes":[{},{},{}]}});
        let request = json!({"id":"now"});
        assert!(revealed(&index, &request).is_err());
        index["comparison"]["revealed"] = true.into();
        assert!(revealed(&index, &request).is_ok());
        assert!(revealed(&index, &json!({"id":"then"})).is_err());
        index["comparison"]["stale"] = json!(["B"]);
        assert!(revealed(&index, &request).is_err());
    }
}

#[cfg(test)]
mod workflows {
    use super::*;
    use crate::device::Setup;
    use crate::tools::Access;
    use std::sync::Arc;

    #[test]
    fn three_installed_amps_produce_four_scene_recipes_without_writes() {
        let mut voices = Vec::new();
        let mut gear = Vec::new();
        for (i, kind) in ["amp", "amp", "amp", "cab", "pedal", "pedal"]
            .iter()
            .enumerate()
        {
            voices.push(json!({"tone_id":i+1,"model_id":1,"source":{"preset":{"name":format!("Choice {i}"),"sha256":format!("{:064x}",i+1),"size_bytes":64}}}));
            gear.push(json!({"tone_id":i+1,"title":format!("Choice {i}"),"gear":kind}));
        }
        let setup = Setup {
            direct: Some(Arc::new(move |method, path, _| {
                assert_eq!(method, "GET");
                let reply = match path {
                    "/api/v1/tone3000/voice" => json!({"captures":voices}),
                    "/api/v1/models/local?all=true" => json!({"data":gear}),
                    "/api/v1/plugins/lv2?sample_rate=48000" => json!({"plugins":[]}),
                    _ => panic!("Unexpected request to {path}"),
                };
                Ok((200, reply.to_string()))
            })),
            ..Setup::default()
        };
        let mut t = Tools::new(Access::Create, setup);
        let result = t
            .call(
                "tone",
                &json!({"action":"family","kind":"amp","query":"unavailable"}),
            )
            .unwrap();
        assert_eq!(result["used_role_fallback"], true);
        assert_eq!(rows(&result, "copies").len(), 3, "{result}");
        for copy in rows(&result, "copies") {
            assert_eq!(rows(&copy["recipe"], "scenes").len(), 4);
            assert_eq!(copy["levels_db"], json!([0., 0., 0., 2.]));
            assert!(copy["recipe"]["replaces"].is_null());
            assert!(!copy.to_string().contains("sha256"));
        }
    }

    #[test]
    fn multiple_reference_sections_have_independent_winners_and_no_audio_exports() {
        let measurement = |attack| json!({"regions_db":{"lows":-1,"low_mids":-2,"mids":-3,"high_mids":-4,"presence":-5,"fizz":-6},"attack_ms":attack,"sustain_db":-5});
        let takes = vec![
            json!({"original":true,"label":"A","measurements":measurement(5)}),
            json!({"label":"B","measurements":measurement(35)}),
            json!({"label":"C","measurements":measurement(65)}),
        ];
        let setup = Setup {
            direct: Some(Arc::new(move |method, path, body| {
                assert_eq!(method, "POST");
                let request: Value = serde_json::from_str(&body.unwrap()).unwrap();
                let reply = match path {
                    "/api/v1/audition" => {
                        json!({"comparison":{"id":"abc","status":"ready","revealed":true,"takes":takes}})
                    }
                    "/api/v1/listen" => {
                        assert!(request.get("send").is_none());
                        measurement(if request["start"].as_f64().unwrap() > 0. {
                            65
                        } else {
                            35
                        })
                    }
                    _ => panic!("Unexpected request to {path}"),
                };
                Ok((200, reply.to_string()))
            })),
            ..Setup::default()
        };
        let mut t = Tools::new(Access::Create, setup);
        let result=t.call("tone",&json!({"action":"match","sections":[{"song":"target","start":0},{"song":"target","start":12,"layered":true}]})).unwrap();
        assert_eq!(result["sections"][0]["neighbours"][0]["label"], "B");
        assert_eq!(result["sections"][1]["neighbours"][0]["label"], "C");
        assert_eq!(result["sections"][1]["confidence"], "limited");
    }
}
