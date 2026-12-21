// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Get the captures a TONE3000 preset only names.
//!
//! Some presets made for TONE3000's plugin hold a capture's download address
//! instead of the capture. `GET` lists those blocks; `POST` downloads each
//! capture once with the connected account (reusing one already on the
//! device) and saves a copy in Mine with every capture inside, which then plays
//! offline. The original is never changed, and nothing here plays audio. The
//! native work runs in an isolated one-shot worker.
//! @see docs/library.md
use super::download::StageModel;
use crate::{Shared, failure};
use axum::{
    Json,
    extract::{Path as UrlPath, State},
    http::StatusCode,
    response::{IntoResponse, Response},
};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use std::{
    collections::BTreeMap,
    path::{Path, PathBuf},
    process::Stdio,
    sync::Arc,
    time::Duration,
};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    process::Command,
};

/// A block whose capture the preset names but does not contain.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct NamedCapture {
    pub block_id: String,
    pub tone_id: u64,
    pub model_id: u64,
    pub title: String,
}

#[derive(Debug, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct NamedCaptures {
    /// Empty when every capture is inside the preset.
    pub captures: Vec<NamedCapture>,
}

#[derive(Debug, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct CompleteCaptures {
    /// The name for the complete copy in Mine, normally the preset's own name.
    pub name: String,
}

#[derive(Debug, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct CapturesCompleted {
    /// The new preset in Mine, with every capture inside.
    pub owned_id: String,
    /// Captures fetched from TONE3000 now.
    pub downloaded: usize,
    /// Captures that were already on the device.
    pub reused: usize,
    /// Blocks left out of the copy because TONE3000 no longer has their capture.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub left_out: Vec<String>,
}

fn valid_reference(kind: &str, id: &str) -> bool {
    match kind {
        "original" => id.len() == 64 && id.bytes().all(|b| b.is_ascii_hexdigit()),
        "owned" => {
            !id.is_empty()
                && id.len() <= 128
                && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
        }
        _ => false,
    }
}

/// Runs the native worker once with one request line and returns its stdout.
/// A refusal is returned as the worker's own message.
async fn run(
    worker: &PathBuf,
    root: &Path,
    mode: &str,
    request: serde_json::Value,
) -> Result<String, String> {
    if !worker.is_absolute() || !worker.is_file() {
        return Err("Native worker unavailable".into());
    }
    let root = std::fs::canonicalize(root).map_err(|_| "Library unavailable".to_owned())?;
    std::fs::create_dir_all(root.join("create-runtime"))
        .map_err(|_| "Library unavailable".to_owned())?;
    let mut line = serde_json::to_vec(&request).map_err(|_| "Invalid request".to_owned())?;
    line.push(b'\n');
    // Low priority: the check may run while a rig plays.
    let nice = Path::new("/usr/bin/nice");
    let mut command = if nice.is_file() {
        let mut command = Command::new(nice);
        command.args(["-n", "10"]).arg(worker);
        command
    } else {
        Command::new(worker)
    };
    let mut child = command
        .arg(mode)
        .env("OXIDAL_PRESET_DIR", &root)
        .env("OXIDAL_QUALIFICATION_DATA", root.join("create-runtime"))
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .spawn()
        .map_err(|_| "Cannot start the native worker".to_owned())?;
    let result = tokio::time::timeout(Duration::from_secs(180), async {
        let mut input = child.stdin.take().ok_or("Worker input unavailable")?;
        input
            .write_all(&line)
            .await
            .map_err(|_| "Worker input failed")?;
        drop(input);
        let (mut output, mut errors) = (vec![], vec![]);
        let mut stdout = child
            .stdout
            .take()
            .ok_or("Worker output unavailable")?
            .take(256 * 1024);
        let mut stderr = child
            .stderr
            .take()
            .ok_or("Worker output unavailable")?
            .take(64 * 1024);
        let (out, err) = tokio::join!(
            stdout.read_to_end(&mut output),
            stderr.read_to_end(&mut errors)
        );
        out.map_err(|_| "Worker output failed")?;
        err.map_err(|_| "Worker output failed")?;
        let status = child.wait().await.map_err(|_| "Worker stopped")?;
        Ok::<_, &'static str>((status.success(), output, errors))
    })
    .await;
    match result {
        Ok(Ok((true, output, _))) => {
            String::from_utf8(output).map_err(|_| "Invalid worker reply".into())
        }
        Ok(Ok((false, _, errors))) => {
            let text = String::from_utf8_lossy(&errors);
            let reason = text
                .lines()
                .rev()
                .find_map(|line| line.strip_prefix("Error: "))
                .map(|reason| {
                    reason
                        .trim_matches('"')
                        .chars()
                        .take(400)
                        .collect::<String>()
                })
                .unwrap_or_else(|| "The native worker could not read this preset".into());
            Err(reason)
        }
        Ok(Err(error)) => Err(error.into()),
        Err(_) => {
            let _ = child.start_kill();
            Err("Reading the preset timed out".into())
        }
    }
}

/// Answers for original presets, which never change, so each is read once.
static CHECKED: std::sync::Mutex<BTreeMap<String, Vec<NamedCapture>>> =
    std::sync::Mutex::new(BTreeMap::new());

async fn list(
    shared: &Shared,
    kind: &str,
    id: &str,
) -> Result<Vec<NamedCapture>, (StatusCode, String)> {
    let cached = (kind == "original")
        .then(|| CHECKED.lock().ok().and_then(|map| map.get(id).cloned()))
        .flatten();
    if let Some(captures) = cached {
        return Ok(captures);
    }
    let worker = shared.config.native_worker.clone().ok_or((
        StatusCode::SERVICE_UNAVAILABLE,
        "Native worker unavailable".to_owned(),
    ))?;
    let root = shared.config.preset_dir.clone();
    let _library = shared.library_access.read().await;
    let reply = run(
        &worker,
        &root,
        "--named-captures",
        serde_json::json!({"kind": kind, "id": id}),
    )
    .await
    .map_err(|error| (StatusCode::UNPROCESSABLE_ENTITY, error))?;
    let captures: Vec<NamedCapture> = serde_json::from_str(reply.trim()).map_err(|_| {
        (
            StatusCode::BAD_GATEWAY,
            "Invalid reply from the native worker".to_owned(),
        )
    })?;
    if kind == "original"
        && let Ok(mut map) = CHECKED.lock()
    {
        if map.len() >= 2000 {
            map.clear();
        }
        map.insert(id.to_owned(), captures.clone());
    }
    Ok(captures)
}

pub(crate) async fn named(
    State(shared): State<Arc<Shared>>,
    UrlPath((kind, id)): UrlPath<(String, String)>,
) -> Response {
    if !valid_reference(&kind, &id) {
        return failure(StatusCode::BAD_REQUEST, "Unknown preset");
    }
    match list(&shared, &kind, &id).await {
        Ok(captures) => Json(NamedCaptures { captures }).into_response(),
        Err((status, error)) => failure(status, &error),
    }
}

pub(crate) async fn complete(
    State(shared): State<Arc<Shared>>,
    UrlPath((kind, id)): UrlPath<(String, String)>,
    Json(request): Json<CompleteCaptures>,
) -> Response {
    // Preset names in Mine are at most 100 bytes; a longer title is shortened.
    let mut name = request.name.trim().to_owned();
    while name.len() > 100 {
        name.pop();
    }
    let name = name.trim_end().to_owned();
    if !valid_reference(&kind, &id) || !oxidal_audio::lifecycle::valid_preset_name(&name) {
        return failure(StatusCode::BAD_REQUEST, "Choose a preset and a valid name");
    }
    let Some(worker) = shared.config.native_worker.clone() else {
        return failure(StatusCode::SERVICE_UNAVAILABLE, "Native worker unavailable");
    };
    // One capture download at a time, shared with single-capture downloads.
    let _one = super::voice::ONE_AT_A_TIME.lock().await;
    let captures = match list(&shared, &kind, &id).await {
        Ok(captures) if captures.is_empty() => {
            return failure(
                StatusCode::CONFLICT,
                "Every capture is already inside this preset",
            );
        }
        Ok(captures) => captures,
        Err((status, error)) => return failure(status, &error),
    };
    let root = shared.config.preset_dir.clone();
    let kept: BTreeMap<(u64, u64), String> = {
        let root = root.clone();
        tokio::task::spawn_blocking(move || {
            super::voice::downloaded_models(&root)
                .into_iter()
                .map(|(tone, model, id)| ((tone, model), id))
                .collect()
        })
        .await
        .unwrap_or_default()
    };
    let (mut downloaded, mut reused) = (0, 0);
    let mut assets: BTreeMap<(u64, u64), String> = BTreeMap::new();
    // Captures TONE3000 no longer has: their blocks are left out of the copy.
    let mut gone: BTreeMap<(u64, u64), String> = BTreeMap::new();
    for capture in &captures {
        let key = (capture.tone_id, capture.model_id);
        if assets.contains_key(&key) || gone.contains_key(&key) {
            continue;
        }
        let asset = if let Some(id) = kept.get(&key) {
            reused += 1;
            id.clone()
        } else {
            match shared
                .account
                .stage_model(
                    StageModel {
                        tone_id: capture.tone_id,
                        model_id: capture.model_id,
                    },
                    root.join("audition-models"),
                    Some(shared.library_access.clone()),
                )
                .await
            {
                Ok(staged) => {
                    downloaded += 1;
                    staged.id
                }
                Err(error) if error.contains("not on TONE3000") => {
                    gone.insert(key, capture.title.clone());
                    continue;
                }
                Err(error) => {
                    return failure(
                        StatusCode::BAD_GATEWAY,
                        &format!(
                            "{} (TONE3000 capture {}): {error}",
                            capture.title, capture.model_id
                        ),
                    );
                }
            }
        };
        assets.insert(key, asset);
    }
    if assets.is_empty() {
        return failure(
            StatusCode::BAD_GATEWAY,
            "TONE3000 no longer has any of this preset's named captures",
        );
    }
    let mut assignments = Vec::new();
    let mut remove = Vec::new();
    for capture in &captures {
        match assets.get(&(capture.tone_id, capture.model_id)) {
            Some(asset) => {
                assignments.push(serde_json::json!({"target": capture.block_id, "asset": asset}))
            }
            None => remove.push(capture.block_id.clone()),
        }
    }
    let left_out: Vec<String> = gone.into_values().collect();
    let _library = shared.library_access.read().await;
    let reply = run(
        &worker,
        &root,
        "--complete-captures",
        serde_json::json!({"kind": kind, "id": id, "name": name, "assignments": assignments, "remove": remove}),
    )
    .await;
    match reply {
        Ok(line) => {
            let owned_id = line.trim().to_owned();
            if owned_id.is_empty() || !valid_reference("owned", &owned_id) {
                return failure(
                    StatusCode::BAD_GATEWAY,
                    "Invalid reply from the native worker",
                );
            }
            Json(CapturesCompleted {
                owned_id,
                downloaded,
                reused,
                left_out,
            })
            .into_response()
        }
        Err(error) => failure(StatusCode::UNPROCESSABLE_ENTITY, &error),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn preset_references_are_checked_before_any_work() {
        assert!(valid_reference("original", &"a".repeat(64)));
        assert!(!valid_reference("original", "../etc"));
        assert!(valid_reference("owned", "6f1c-2a"));
        assert!(!valid_reference("owned", "a/b"));
        assert!(!valid_reference("other", "x"));
    }
}
