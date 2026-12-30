// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.
//! Read-only tone measurements and copy proposals. The normal preset tools
//! own validation, saving, undo and playback. See docs/ai-assistants.md.
mod analysis;
mod board;
mod recipes;
mod reference;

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
        "action":{"type":"string","enum":["explore","match","compare","repair","combine","family","photo","export","mix"]},
        "live":{"type":"boolean","description":"Include current rig timing for explore, match or mix."},
        "lane":{"type":"string","description":"Active parallel path to mute in one scene for a phase check."},
        "observations":{"type":"array","minItems":1,"maxItems":12,"description":"Photo labels in signal order. First request candidates, then confirm each choice by gear ID or effect URI.","items":{"type":"object","required":["kind","query"],"properties":{"kind":{"type":"string","enum":["amp","amp-cab","pedal","cab","space","effect"]},"query":{"type":"string"},"choice":{"type":"string"}}}},
        "id":{"type":"string","description":"Expected revealed audition ID. Required to repair a labelled take."},
        "label":{"type":"string","enum":["A","B","C"],"description":"Explore relative to this take or repair it. Defaults to the original."},
        "filters":{"type":"object","properties":filters,"additionalProperties":false,"description":"Inclusive [min,max], null for open end. cost_blocks counts capture and effect instances. deadline_percent_p95 checks live audio timing and excludes untimed takes."},
        "sections":{"type":"array","minItems":1,"maxItems":4,"description":"For mix, use a backing song or stem for each section. Otherwise match each section against the three revealed takes. Use a song and optional stem with start and seconds, or a revealed label as the target.","items":{"type":"object","properties":{
            "song":{"type":"string"},"part":{"type":"string"},"start":{"type":"number","minimum":0},"seconds":{"type":"number","minimum":2,"maximum":20},
            "label":{"type":"string","enum":["A","B","C"]},"layered":{"type":"boolean"},"bleed":{"type":"boolean"},"unlike_playing":{"type":"boolean"}}}},
        "revisions":{"type":"array","minItems":2,"maxItems":2,"items":{"type":"string"},"description":"Compare the first saved recipe with the second."},
        "goal":{"type":"string","enum":["headroom","headphones","practice","recording","mono","stereo","lighter","guitar","gate","noise","mix","phase","bypass"]},
        "scenes":{"type":"array","minItems":1,"maxItems":16,"items":{"type":"object","required":["revision","scene"],"properties":{
            "revision":{"type":"string"},"scene":{"type":"string","description":"Exact name or ID"},"name":{"type":"string","description":"New scene name"},"level_db":{"type":"number","minimum":-12,"maximum":12}}}},
        "name":{"type":"string","description":"New copy name."},
        "revision":{"type":"string","description":"Family or export source, including its scenes. Omit for a gear search."},
        "slot":{"type":"string","description":"Family or bypass repair pointer to a block such as /after/0. Hold the rest of the chain fixed."},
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
        "photo" => board::photo(t, args),
        "export" => board::export(t, args),
        action @ ("explore" | "match" | "repair" | "mix") => {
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
            let live =
                if args["live"] == true || args["filters"].get("deadline_percent_p95").is_some() {
                    reference::live(&t.device()?.get("rig-audio")?, takes)
                } else {
                    Value::Null
                };
            let mut result = analysis::explore(t, args, takes, baseline, &live)?;
            if rows(&result["overall"], "ranking").len() == 3 {
                result["blind_retest"] = reference::retest(c);
            }
            if !live.is_null() {
                result["live"] = live;
            }
            result["id"] = c["id"].clone();
            result["passage"] = c["passage"].clone();
            Ok(result)
        }
        _ => Err(
            "Choose explore, match, compare, repair, combine, family, photo, export or mix.".into(),
        ),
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
                    "/api/v1/native/defaults" => json!({"settings":{"parameters":{}}}),
                    _ => panic!("Unexpected request to {path}"),
                };
                Ok((200, reply.to_string()))
            })),
            ..Setup::default()
        };
        let mut t = Tools::new(Access::Create, setup);
        let mut photo = json!({"action":"photo","observations":[{"kind":"amp","query":"unavailable"},{"kind":"cab","query":"unavailable"}]});
        let suggestions = t.call("tone", &photo).unwrap();
        assert!(suggestions.get("copy").is_none());
        for i in 0..2 {
            photo["observations"][i]["choice"] =
                suggestions["observations"][i]["candidates"][0]["choice"].clone();
        }
        let copy = t.call("tone", &photo).unwrap();
        assert_eq!(
            copy["copy"]["recipe"]["before"][1]["gear"],
            photo["observations"][1]["choice"]
        );
        photo["observations"][1]["choice"] = photo["observations"][0]["choice"].clone();
        assert!(t.call("tone", &photo).is_err());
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
        let measurement = |attack| json!({"regions_db":{"rumble":-40,"lows":-1,"low_mids":-20,"mids":-20,"high_mids":-20,"presence":-25,"fizz":-26,"air":-40},"attack_ms":attack,"sustain_db":-5});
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
        assert_eq!(result["overall"]["tie"], true);
        assert_eq!(result["overall"]["section_conflict"], true);
        assert_eq!(result["overall"]["ranking"][0]["label"], "B");
        let mix = t
            .call(
                "tone",
                &json!({"action":"mix","sections":[{"song":"target"}]}),
            )
            .unwrap();
        assert_eq!(mix["sections"][0]["takes"][1]["strongest"], "lows");
        assert!(mix.get("blind_retest").is_none());
        assert!(
            t.call("tone", &json!({"action":"mix","sections":[{"label":"A"}]}))
                .is_err()
        );
    }
}
