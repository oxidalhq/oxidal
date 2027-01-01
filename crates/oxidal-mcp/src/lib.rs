// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.
//! Lets any AI program that speaks MCP find gear and build presets on an
//! Oxidal device. The device's own server answers MCP messages with
//! [`respond`]; the program in this crate does the same over standard input
//! and output, for development.
mod app;
mod arrange;
mod device;
mod drive;
mod edit;
mod gig;
mod guide;
mod listen;
mod morph;
mod notes;
mod options;
mod practice;
mod recipe;
mod review;
mod send_song;
mod session;
mod session_media;
mod session_presets;
mod songs;
mod tone;
mod tools;

pub use device::{Setup, taste_lock};
pub use guide::skill_archive;
pub use send_song::UploadCode;
use serde_json::{Value, json};
use tools::LIST;
pub use tools::{Access, Tools};

fn instructions(access: Access) -> String {
    let mut guide = String::from(
        "Oxidal is a guitar multi-effects unit. Unless you have the oxidal-presets skill, read the guide topic start before the first change. Find presets close to the requested sound, read the best one and look up gear on the device. Read the player's taste with the guide tool. Offer a few choices when the request is open. Use find_song for songs on the device. Use app to read settings. Listen can return clips and measurements. Ask before sending audio. Say what you measured and let the player's ears decide.",
    );
    if access == Access::Look {
        guide.push_str(
            " Look access can explain the rig and suggest changes. Leave edits to the player.",
        );
    } else {
        guide.push_str(" Before a group of changes use session begin, then checkpoint. Preview before a confirmed keep, undo or discard. Describe irreversible effects before asking for consent. Read the guide topics chains and nam before building a complex rig, songs before preparing a song and live before a show. Build and check the preset, then use edit_preset to improve it. Use audition to compare saved presets on the same dry phrase. Use tone after reveal, arrange before a timeline save, gig for set checks and practice for dry takes and bounded comparisons. Use prepare_song for backing tracks and chord sheets, and add_note for playing instructions.");
        if access == Access::Play {
            guide.push_str(" Play access can change the playing sound, record guitar and change settings. Ask before loading a preset unless the player already asked to load it. Use morph to move between scenes and save_changes to keep live edits.");
        } else {
            guide.push_str(" Create access saves presets without loading them. The player can open them from Mine.");
        }
    }
    guide
}

const VERSIONS: [&str; 3] = ["2025-06-18", "2025-03-26", "2024-11-05"];

fn prompts(access: Access) -> Vec<Value> {
    let mut prompts = Vec::new();
    if access >= Access::Create {
        prompts.push(json!(
        {"name": "preset_like", "title": "Preset like…", "description": "Build a preset for a sound, from gear on the device",
            "arguments": [{"name": "sound", "description": "A sound, song, player or genre", "required": true},
                {"name": "scenes", "description": "Scene names, such as Clean, Rhythm, Dirt, Lead"}]}));
    }
    prompts.push(json!({"name": "why_this_sound", "title": "Why does it sound like this?", "description": "Explain the playing rig and suggest one change",
            "arguments": [{"name": "problem", "description": "What bothers you, such as muddy or harsh", "required": true}]}));
    prompts
}
fn prompt(access: Access, name: &str, args: &Value) -> Option<String> {
    let given = |key: &str, usual: &str| args[key].as_str().unwrap_or(usual).to_owned();
    match name {
        "preset_like" if access >= Access::Create => Some(format!(
            "Build me a preset like this: {}. Scenes: {}. Use only gear on my Oxidal. Balance the scenes and tell me why you chose each block. {}",
            given("sound", ""),
            given("scenes", "Clean, Rhythm, Dirt, Lead"),
            if access == Access::Play {
                "Ask before you load it."
            } else {
                "Leave it in Mine for me to try."
            }
        )),
        "why_this_sound" => Some(format!(
            "Look at the rig that is playing on my Oxidal. This bothers me: {}. Explain the likely cause simply, then suggest one change at a time.",
            given("problem", "")
        )),
        _ => None,
    }
}
fn answer(tools: &mut Tools, method: &str, params: &Value) -> Result<Value, (i32, String)> {
    let name = params["name"].as_str().unwrap_or("");
    Ok(match method {
        "initialize" => json!({
            "protocolVersion": params["protocolVersion"].as_str().filter(|v| VERSIONS.contains(v)).unwrap_or(VERSIONS[0]),
            "capabilities": {"tools": {}, "resources": {}, "prompts": {}},
            "serverInfo": {"name": "oxidal", "title": "Oxidal", "version": env!("CARGO_PKG_VERSION")}, "instructions": instructions(tools.access)}),
        "ping" => json!({}),
        "tools/list" => {
            json!({"tools": LIST.iter().filter(|t| t.access <= tools.access).map(|t| t.describe(tools.access)).collect::<Vec<_>>()})
        }
        "tools/call" => match tools.call(name, &params["arguments"]) {
            Ok(mut value) => {
                let media = value.as_object_mut().and_then(|v| v.remove("_media"));
                let mut content = vec![json!({"type": "text", "text": value.to_string()})];
                if let Some(Value::Array(media)) = media {
                    content.extend(media);
                }
                json!({"content": content})
            }
            Err(why) => json!({"content": [{"type": "text", "text": why}], "isError": true}),
        },
        "resources/list" => {
            json!({"resources": [{"uri": "oxidal://taste", "name": "Player's taste", "mimeType": "text/markdown",
            "description": "What this player has liked and disliked"}]})
        }
        "resources/templates/list" => json!({"resourceTemplates": []}),
        "resources/read" if params["uri"] == "oxidal://taste" => {
            json!({"contents": [{"uri": "oxidal://taste", "mimeType": "text/markdown",
            "text": std::fs::read_to_string(tools.taste_file()).unwrap_or_else(|_| "Nothing yet.".into())}]})
        }
        "prompts/list" => json!({"prompts": prompts(tools.access)}),
        "prompts/get" => match prompt(tools.access, name, &params["arguments"]) {
            Some(text) => {
                json!({"messages": [{"role": "user", "content": {"type": "text", "text": text}}]})
            }
            None => return Err((-32602, format!("No prompt {name}"))),
        },
        _ => return Err((-32601, format!("No method {method}"))),
    })
}

/// The answer to one message. A message without an ID is a notice and gets none.
pub fn respond(tools: &mut Tools, message: &Value) -> Option<Value> {
    let id = message.get("id")?;
    let method = message["method"].as_str()?;
    Some(match answer(tools, method, &message["params"]) {
        Ok(result) => json!({"jsonrpc": "2.0", "id": id, "result": result}),
        Err((code, why)) => {
            json!({"jsonrpc": "2.0", "id": id, "error": {"code": code, "message": why}})
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn tools_that_change_the_sound_are_hidden_until_the_player_allows_them() {
        let mut tools = Tools::new(Access::Create, Setup::default());
        let listed = answer(&mut tools, "tools/list", &Value::Null)
            .unwrap()
            .to_string();
        assert!(listed.contains("build_preset") && !listed.contains("load_preset"));
        let refused = answer(
            &mut tools,
            "tools/call",
            &json!({"name": "load_preset", "arguments": {}}),
        )
        .unwrap();
        assert_eq!(refused["isError"], true);
    }
    #[test]
    fn setup_offers_only_the_actions_for_this_connection() {
        for access in [Access::Look, Access::Create, Access::Play] {
            let mut tools = Tools::new(access, Setup::default());
            let create = access >= Access::Create;
            let play = access == Access::Play;
            let list = answer(&mut tools, "tools/list", &Value::Null).unwrap();
            let tool = |name: &str| {
                list["tools"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .find(|item| item["name"] == name)
            };
            let listen = tool("listen").unwrap();
            let app = tool("app").unwrap();
            assert_eq!(listen["annotations"]["readOnlyHint"], !create);
            assert_eq!(listen["annotations"]["destructiveHint"], play);
            assert_eq!(app["annotations"]["destructiveHint"], play);
            assert_eq!(
                listen["inputSchema"]["properties"]["record"].is_object(),
                play
            );
            assert_eq!(
                listen["inputSchema"]["properties"]["sounds"]["items"]["properties"]["keep"]
                    .is_object(),
                create
            );
            assert_eq!(app["annotations"]["readOnlyHint"], !play);
            assert_eq!(
                app["inputSchema"]["properties"]["request"].is_object(),
                play
            );
            assert_eq!(tool("undo").is_some(), play);
            assert_eq!(tool("session").is_some(), create);
            assert_eq!(tool("audition").is_some(), create);
            if create {
                assert_eq!(
                    tool("timeline").unwrap()["inputSchema"]["properties"]["save"].is_object(),
                    play
                );
            }
            for name in ["build_preset", "edit_preset"] {
                assert_eq!(tool(name).is_some(), create);
                if let Some(entry) = tool(name) {
                    for field in ["play", "discard_unsaved"] {
                        assert_eq!(entry["inputSchema"]["properties"][field].is_object(), play);
                    }
                }
            }
            let prompts = answer(&mut tools, "prompts/list", &Value::Null).unwrap();
            assert_eq!(
                prompts["prompts"].as_array().unwrap().len(),
                if create { 2 } else { 1 }
            );
            assert_eq!(
                answer(&mut tools, "prompts/get", &json!({"name":"preset_like"})).is_ok(),
                create
            );
            assert!(answer(&mut tools, "prompts/get", &json!({"name":"why_this_sound"})).is_ok());
            let hello = answer(&mut tools, "initialize", &Value::Null).unwrap();
            let guide = hello["instructions"].as_str().unwrap();
            assert_eq!(guide.contains("edit_preset"), create);
            assert_eq!(guide.contains("save_changes"), play);
        }
    }

    #[test]
    fn every_tool_describes_its_input() {
        for tool in LIST {
            assert_eq!(
                tool.describe(Access::Play)["inputSchema"]["type"],
                "object",
                "{}",
                tool.name
            );
            assert!(
                tool.describe(Access::Play)["inputSchema"]["properties"].is_object(),
                "{}",
                tool.name
            );
        }
    }
}
