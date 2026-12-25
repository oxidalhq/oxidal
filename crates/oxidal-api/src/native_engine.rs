// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Which engine runs A2 captures, read once per configured kernel from the native
//! worker. Display only. See docs/native-tone3000.md.
use crate::{Shared, failure};
use axum::{
    Json,
    extract::State,
    http::{StatusCode, header},
    response::{IntoResponse, Response},
};
use oxidal_tone3000::protocol::CaptureEngine;
use std::{process::Stdio, sync::Arc, time::Duration};
use tokio::sync::OnceCell;

// Cache both choices separately. The API describes the next worker. Changing
// the setting cannot replace a factory in the already playing worker.
static STANDARD: OnceCell<CaptureEngine> = OnceCell::const_new();
static A76: OnceCell<CaptureEngine> = OnceCell::const_new();

async fn read(shared: &Shared, a76: bool) -> Result<CaptureEngine, String> {
    let Some(path) = &shared.config.native_worker else {
        return Err("Native worker unavailable".into());
    };
    if !path.is_absolute() || !path.is_file() {
        return Err("Native worker unavailable".into());
    }
    let mut worker = tokio::process::Command::new(path);
    worker.env_remove("OXIDAL_PRESET_DIR");
    if a76 && std::env::var_os("OXIDAL_A2_ENGINE").is_none() {
        worker.env("OXIDAL_A2_ENGINE", "a76");
    }
    let output = tokio::time::timeout(
        Duration::from_secs(10),
        worker
            .arg("--engine-info")
            .stdin(Stdio::null())
            .stderr(Stdio::null())
            .kill_on_drop(true)
            .output(),
    )
    .await
    .map_err(|_| "Native engine report timed out".to_owned())?
    .map_err(|e| e.to_string())?;
    if !output.status.success() || output.stdout.len() > 4096 {
        return Err("Native engine report failed".into());
    }
    serde_json::from_slice(&output.stdout).map_err(|_| "Invalid native engine report".into())
}

pub(super) async fn state(State(shared): State<Arc<Shared>>) -> Response {
    let root = shared.config.preset_dir.clone();
    let a76 = match tokio::task::spawn_blocking(move || oxidal_tone3000::preferences::read(&root))
        .await
    {
        Ok(Ok(defaults)) => defaults.settings.cortex_a76_full,
        _ => {
            return failure(
                StatusCode::SERVICE_UNAVAILABLE,
                "Native defaults unavailable",
            );
        }
    };
    let cache = if a76 { &A76 } else { &STANDARD };
    match cache.get_or_try_init(|| read(&shared, a76)).await {
        Ok(engine) => ([(header::CACHE_CONTROL, "no-store")], Json(engine.clone())).into_response(),
        Err(error) => failure(StatusCode::SERVICE_UNAVAILABLE, &error),
    }
}
