// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! TONE3000 presets that name a capture without containing it.
//!
//! A preset made for TONE3000's own plugin can hold, for a block, only the
//! capture's TONE3000 download address; the plugin downloads it with the
//! player's account when the preset opens. Oxidal does not download while
//! playing. Instead, `named` lists those blocks in an isolated engine, the
//! daemon downloads each capture once with the connected account, and
//! `complete` saves a copy in Mine with every capture inside, which then plays
//! offline. The original preset is never changed. Nothing here plays audio or
//! touches the network.
//! @see docs/library.md
use crate::{Engine, model_preparation};
use oxidal_audio::lifecycle::{ModelAssignment, valid_preset_name};
use oxidal_presets::OwnedStore;
use serde::{Deserialize, Serialize};
use std::{
    path::Path,
    time::{Duration, Instant},
};

const FRAMES: usize = 128;

/// A block whose capture the preset only names.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct NamedCapture {
    pub block_id: String,
    pub tone_id: u64,
    pub model_id: u64,
    /// The tone's TONE3000 title, for the player.
    pub title: String,
}

/// Why a block did not load, for messages.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Missing {
    /// The preset names this TONE3000 capture but does not contain it.
    Named(NamedCapture),
    /// The block failed for another reason (a damaged or unsupported capture),
    /// or the preset's bytes were not at hand to tell.
    Failed {
        block_id: String,
        title: String,
        model_id: Option<u64>,
    },
}

fn find_block<'a>(chain: &'a serde_json::Value, id: &str) -> Option<&'a serde_json::Value> {
    match chain {
        serde_json::Value::Object(map) => {
            if map.get("blockId").and_then(|v| v.as_str()) == Some(id) {
                return Some(chain);
            }
            map.values().find_map(|v| find_block(v, id))
        }
        serde_json::Value::Array(items) => items.iter().find_map(|v| find_block(v, id)),
        _ => None,
    }
}

/// Classifies a failed block from the engine's chain description. The chain
/// lists a block's captures by id and name only, so a capture counts as named
/// when the preset's own bytes hold its TONE3000 download address.
pub fn classify(chain: &serde_json::Value, block_id: &str, preset: Option<&[u8]>) -> Missing {
    let block = find_block(chain, block_id);
    let tone = block.and_then(|b| b.get("tone"));
    let title = tone
        .and_then(|t| t.get("title"))
        .and_then(|t| t.as_str())
        .unwrap_or("Capture")
        .chars()
        .take(128)
        .collect::<String>();
    let active = block
        .and_then(|b| b.get("activeModelId"))
        .and_then(serde_json::Value::as_u64)
        .filter(|id| *id > 0);
    let listed = active.filter(|id| {
        tone.and_then(|t| t.get("models"))
            .and_then(|m| m.as_array())
            .is_some_and(|models| {
                models
                    .iter()
                    .any(|m| m.get("id").and_then(serde_json::Value::as_u64) == Some(*id))
            })
    });
    let tone_id = tone
        .and_then(|t| t.get("id"))
        .and_then(serde_json::Value::as_u64)
        .filter(|id| *id > 0);
    let named = listed.filter(|id| preset.is_some_and(|bytes| names_download(bytes, *id)));
    match (tone_id, named) {
        (Some(tone_id), Some(model_id)) => Missing::Named(NamedCapture {
            block_id: block_id.to_owned(),
            tone_id,
            model_id,
            title,
        }),
        _ => Missing::Failed {
            block_id: block_id.to_owned(),
            title,
            model_id: active,
        },
    }
}

/// Whether the preset holds the TONE3000 download address of `model`.
fn names_download(preset: &[u8], model: u64) -> bool {
    let needle = format!("/api/v1/models/{model}/download");
    let needle = needle.as_bytes();
    preset.windows(needle.len()).any(|window| window == needle)
}

/// Plain words for a block that did not load.
pub fn describe(missing: &Missing) -> String {
    match missing {
        Missing::Named(capture) => format!(
            "{} (TONE3000 capture {}) is only named by this preset, not inside it",
            capture.title, capture.model_id
        ),
        Missing::Failed {
            title,
            model_id: Some(model),
            ..
        } => format!("{title} (TONE3000 capture {model}) could not be loaded"),
        Missing::Failed { title, .. } => format!("{title} could not be loaded"),
    }
}

/// Loads a preset and waits until every block has loaded or failed.
fn settle(engine: &mut Engine) -> Result<serde_json::Value, Box<dyn std::error::Error>> {
    let deadline = Instant::now() + Duration::from_secs(30);
    let (mut left, mut right) = (vec![0.0; FRAMES], vec![0.0; FRAMES]);
    loop {
        engine.pump()?;
        engine.process(&mut left, &mut right)?;
        let state = engine.runtime()?;
        if state["truncated"] == true {
            return Err("The preset is larger than this engine accepts".into());
        }
        let blocks = state["blocks"].as_array().ok_or("Missing runtime blocks")?;
        if blocks
            .iter()
            .all(|b| b["loadFailed"] == true || (b["loaded"] == true && b["modelLoading"] != true))
        {
            return Ok(state);
        }
        if Instant::now() >= deadline {
            return Err("The preset's captures did not finish loading".into());
        }
        std::thread::sleep(Duration::from_millis(2));
    }
}

/// Every block that did not load, classified.
fn missing(engine: &mut Engine, bytes: &[u8]) -> Result<Vec<Missing>, Box<dyn std::error::Error>> {
    engine.load_preset(bytes)?;
    let state = settle(engine)?;
    let failed: Vec<String> = state["blocks"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|b| b["loadFailed"] == true)
        .filter_map(|b| b["blockId"].as_str().map(str::to_owned))
        .collect();
    if failed.is_empty() {
        return Ok(Vec::new());
    }
    let chain = engine.chain()?;
    Ok(failed
        .iter()
        .map(|id| classify(&chain, id, Some(bytes)))
        .collect())
}

/// The captures a preset names but does not contain. A block that fails for
/// any other reason makes this an error, because downloading cannot fix it.
pub fn named(bytes: &[u8]) -> Result<Vec<NamedCapture>, Box<dyn std::error::Error>> {
    let mut engine = Engine::new(48000.0, FRAMES)?;
    let mut named = Vec::new();
    for item in missing(&mut engine, bytes)? {
        match item {
            Missing::Named(capture) => named.push(capture),
            failed => return Err(describe(&failed).into()),
        }
    }
    Ok(named)
}

/// Puts a downloaded capture into each named block, leaves out the named
/// blocks in `remove` (captures TONE3000 no longer has), checks that the result
/// loads completely in a fresh engine, and saves it in Mine. `source` is the
/// original's sha256 when the preset came from the original library. Returns
/// the new owned id.
pub fn complete(
    root: &Path,
    bytes: &[u8],
    name: &str,
    source: Option<&str>,
    assignments: &[ModelAssignment],
    remove: &[String],
) -> Result<String, Box<dyn std::error::Error>> {
    let name = name.trim();
    if !valid_preset_name(name) {
        return Err("Invalid preset name".into());
    }
    if assignments.is_empty() || assignments.iter().any(|a| a.insertion.is_some()) {
        return Err("None of the named captures could be fetched".into());
    }
    let mut engine = Engine::new(48000.0, FRAMES)?;
    let before = missing(&mut engine, bytes)?;
    let mut wanted: Vec<&str> = before
        .iter()
        .map(|item| match item {
            Missing::Named(capture) => Ok(capture.block_id.as_str()),
            failed => Err(describe(failed)),
        })
        .collect::<Result<_, _>>()?;
    let mut given: Vec<&str> = assignments
        .iter()
        .map(|a| a.target.as_str())
        .chain(remove.iter().map(String::as_str))
        .collect();
    wanted.sort_unstable();
    given.sort_unstable();
    if wanted != given {
        return Err("The preset's named captures changed; check it again".into());
    }
    for id in remove {
        engine.remove_block(id)?;
    }
    model_preparation::restore(&mut engine, root, assignments, FRAMES)?;
    engine
        .wait_ready()
        .map_err(|error| format!("The downloaded captures did not load: {error}"))?;
    let saved = engine.save_preset(name)?;
    // A fresh engine proves every capture is now inside the saved preset.
    let mut verify = Engine::new(48000.0, FRAMES)?;
    verify.load_preset(&saved)?;
    verify
        .wait_ready()
        .map_err(|error| format!("The saved copy is still incomplete: {error}"))?;
    let store = OwnedStore::new(root.join("owned"));
    let info = match source {
        Some(original) => store.save(original, &saved)?,
        None => store.save_created(&saved)?,
    };
    Ok(info.id)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn chain(active: u64) -> serde_json::Value {
        serde_json::json!({"lanes":[{"blocks":[
            {"blockId":"b1","kind":"tone","activeModelId":active,
             "tone":{"id":88038,"title":"Alabs Cetus",
                     "models":[{"id":555445,"name":"Medium"},{"id":9,"name":"Other"}]}}
        ]}]})
    }
    const PRESET: &[u8] =
        br#"..."model_url":"https://www.tone3000.com/api/v1/models/555445/download/payflg5hncd.nam"..."#;

    #[test]
    fn a_failed_block_whose_address_is_in_the_preset_is_named() {
        assert_eq!(
            classify(&chain(555445), "b1", Some(PRESET)),
            Missing::Named(NamedCapture {
                block_id: "b1".into(),
                tone_id: 88038,
                model_id: 555445,
                title: "Alabs Cetus".into(),
            })
        );
        assert!(describe(&classify(&chain(555445), "b1", Some(PRESET))).contains("only named"));
    }

    #[test]
    fn other_failures_name_the_capture_without_claiming_a_download() {
        // No address for the active capture: a download cannot fix it.
        let other = classify(&chain(9), "b1", Some(PRESET));
        assert!(matches!(
            other,
            Missing::Failed {
                model_id: Some(9),
                ..
            }
        ));
        assert_eq!(
            describe(&other),
            "Alabs Cetus (TONE3000 capture 9) could not be loaded"
        );
        // Without the preset's bytes the block is described, not classified as named.
        assert!(matches!(
            classify(&chain(555445), "b1", None),
            Missing::Failed { .. }
        ));
        assert!(matches!(
            classify(&chain(555445), "missing", Some(PRESET)),
            Missing::Failed { model_id: None, .. }
        ));
    }
}
