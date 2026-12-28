// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.
//! Lets Claude or Codex find gear and build presets on an Oxidal device. The
//! device's own server answers MCP messages with [`respond`]; the program in
//! this crate does the same over standard input and output, for development.
mod app;
mod device;
mod edit;
mod guide;
mod listen;
mod morph;
mod notes;
mod recipe;
mod songs;
mod tools;

pub use device::Setup;
use serde_json::{Value, json};
use tools::LIST;
pub use tools::{Access, Tools};

const GUIDE: &str = "Oxidal is a guitar multi-effects unit. Work in this order: read the player's taste (the guide topic taste), find presets close to the sound and read the best one, find gear, build, then check. To improve it, use edit_preset. The guide tool holds the reference: read chains before a complex rig and nam before choosing capture sizes. Offer a few different choices when the request is open. Oxidal also splits songs into stems, plays backing tracks and shows chord sheets: use find_song and prepare_song for that, never another program. Use add_note for playing instructions and reminders. morph moves smoothly between two scenes, save_changes keeps what was turned by hand, and app reaches the rest of Oxidal: tempo, metronome, backing player, set list, levels, tuner, switches and MIDI. listen is your ears: it plays the player's own dry recording through presets in the background describes the tone in numbers and returns the processed sound. Use it before you say that a preset is brighter, tighter or closer to a song, and to choose between versions. Numbers narrow the choice; the player's ears decide. Ask before loading a preset unless the player already asked for it to be loaded.";

const VERSIONS: [&str; 3] = ["2025-06-18", "2025-03-26", "2024-11-05"];

fn prompts() -> Value {
    json!([
        {"name": "preset_like", "title": "Preset like…", "description": "Build a preset for a sound, from gear on the device",
            "arguments": [{"name": "sound", "description": "A sound, song, player or genre", "required": true},
                {"name": "scenes", "description": "Scene names, such as Clean, Rhythm, Dirt, Lead"}]},
        {"name": "why_this_sound", "title": "Why does it sound like this?", "description": "Explain the playing rig and suggest one change",
            "arguments": [{"name": "problem", "description": "What bothers you, such as muddy or harsh", "required": true}]}
    ])
}
fn prompt(name: &str, args: &Value) -> Option<String> {
    let given = |key: &str, usual: &str| args[key].as_str().unwrap_or(usual).to_owned();
    match name {
        "preset_like" => Some(format!(
            "Build me a preset like this: {}. Scenes: {}. Use only gear on my Oxidal. Balance the scenes, tell me why you chose each block, and ask before you load it.",
            given("sound", ""),
            given("scenes", "Clean, Rhythm, Dirt, Lead")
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
            "serverInfo": {"name": "oxidal", "title": "Oxidal", "version": env!("CARGO_PKG_VERSION")}, "instructions": GUIDE}),
        "ping" => json!({}),
        "tools/list" => {
            json!({"tools": LIST.iter().filter(|t| t.access <= tools.access).map(tools::Tool::describe).collect::<Vec<_>>()})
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
        "prompts/list" => json!({"prompts": prompts()}),
        "prompts/get" => match prompt(name, &params["arguments"]) {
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
    fn every_tool_describes_its_input() {
        for tool in LIST {
            assert_eq!(
                tool.describe()["inputSchema"]["type"],
                "object",
                "{}",
                tool.name
            );
            assert!(
                tool.describe()["inputSchema"]["properties"].is_object(),
                "{}",
                tool.name
            );
        }
    }
}
