// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! First setup: the step a player reached, kept on the device because the
//! browser may return at another address after a Wi-Fi change, and the test
//! sound that proves an interface works.
//! @see docs/device-service.md
use crate::{Shared, failure};
use axum::{
    Json,
    extract::{State, rejection::JsonRejection},
    http::{StatusCode, header},
    response::{IntoResponse, Response},
};
use oxidal_audio::{
    lifecycle::AudioPhase,
    test_sound::{TestSound, TestSoundResult},
};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use std::{
    path::PathBuf,
    sync::{Arc, Mutex},
};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum SetupStep {
    Wifi,
    Effects,
    Audio,
    Level,
    Tone,
    Controller,
}

/// `step` is empty before setup starts and after it ends.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct SetupProgress {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub step: Option<SetupStep>,
    #[serde(default)]
    pub done: Vec<SetupStep>,
    #[serde(default)]
    pub skipped: Vec<SetupStep>,
    /// The player reached the end or chose Go to Rig.
    #[serde(default)]
    pub finished: bool,
}
impl SetupProgress {
    fn valid(&self) -> bool {
        let mut all: Vec<_> = self.done.iter().chain(&self.skipped).collect();
        let count = all.len();
        all.sort_by_key(|step| **step as u8);
        all.dedup();
        all.len() == count
    }
}

#[derive(Debug)]
pub(crate) struct Store {
    path: PathBuf,
    state: Mutex<SetupProgress>,
}
impl Store {
    /// A missing or damaged file only means setup starts from the beginning.
    pub(crate) fn load(path: PathBuf) -> Self {
        let state = std::fs::read(&path)
            .ok()
            .and_then(|bytes| serde_json::from_slice::<SetupProgress>(&bytes).ok())
            .filter(SetupProgress::valid)
            .unwrap_or_default();
        Self {
            path,
            state: Mutex::new(state),
        }
    }
    fn get(&self) -> SetupProgress {
        self.state.lock().unwrap().clone()
    }
    fn set(&self, next: SetupProgress) -> Result<SetupProgress, String> {
        let mut state = self.state.lock().unwrap();
        let bytes = serde_json::to_vec(&next).map_err(|e| e.to_string())?;
        crate::media::write_atomic(&self.path, &bytes).map_err(|e| e.to_string())?;
        *state = next;
        Ok(state.clone())
    }
}

pub(super) async fn state(State(shared): State<Arc<Shared>>) -> Response {
    (
        [(header::CACHE_CONTROL, "no-store")],
        Json(shared.setup.get()),
    )
        .into_response()
}

pub(super) async fn update(
    State(shared): State<Arc<Shared>>,
    body: Result<Json<SetupProgress>, JsonRejection>,
) -> Response {
    let Ok(Json(next)) = body else {
        return failure(StatusCode::BAD_REQUEST, "Invalid setup progress");
    };
    if !next.valid() {
        return failure(StatusCode::UNPROCESSABLE_ENTITY, "Invalid setup progress");
    }
    match tokio::task::spawn_blocking(move || shared.setup.set(next)).await {
        Ok(Ok(saved)) => Json(saved).into_response(),
        _ => failure(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Could not save setup progress",
        ),
    }
}

/// Plays once through an interface that nothing else is using.
pub(super) async fn test_sound(
    State(shared): State<Arc<Shared>>,
    body: Result<Json<TestSound>, JsonRejection>,
) -> Response {
    let Ok(Json(request)) = body else {
        return failure(StatusCode::BAD_REQUEST, "Invalid test sound request");
    };
    let in_use = [
        shared.playback.snapshot().phase,
        shared.rig_playback.snapshot().phase,
        shared.graph_playback.snapshot().phase,
    ]
    .into_iter()
    .any(|phase| {
        matches!(
            phase,
            AudioPhase::Starting | AudioPhase::Running | AudioPhase::Stopping
        )
    });
    if in_use {
        return failure(
            StatusCode::CONFLICT,
            "Audio is running. Stop it before playing the test sound",
        );
    }
    let Ok(_operation) = shared.audio_change.operation() else {
        return failure(StatusCode::CONFLICT, crate::audio_change::BUSY);
    };
    let Ok(permit) = crate::audio::PROBE.try_acquire() else {
        return failure(
            StatusCode::CONFLICT,
            "The interface is already being checked",
        );
    };
    match tokio::task::spawn_blocking(move || {
        let _permit = permit;
        oxidal_audio::test_sound::play(&request)
    })
    .await
    {
        Ok(Ok(result)) => Json::<TestSoundResult>(result).into_response(),
        Ok(Err(error)) => failure(StatusCode::UNPROCESSABLE_ENTITY, &error),
        Err(_) => failure(StatusCode::SERVICE_UNAVAILABLE, "The test sound failed"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn progress_survives_a_restart_and_damage_starts_again() {
        let root = std::env::temp_dir().join(format!("oxidal-setup-{}", std::process::id()));
        std::fs::create_dir_all(&root).unwrap();
        let path = root.join("setup.json");
        let store = Store::load(path.clone());
        assert_eq!(store.get(), SetupProgress::default());
        let next = SetupProgress {
            step: Some(SetupStep::Audio),
            done: vec![SetupStep::Wifi],
            skipped: vec![SetupStep::Effects],
            finished: false,
        };
        store.set(next.clone()).unwrap();
        assert_eq!(Store::load(path.clone()).get(), next);
        std::fs::write(&path, b"{").unwrap();
        assert_eq!(Store::load(path).get(), SetupProgress::default());
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn a_step_is_done_or_skipped_once() {
        let both = SetupProgress {
            done: vec![SetupStep::Wifi],
            skipped: vec![SetupStep::Wifi],
            ..Default::default()
        };
        assert!(!both.valid());
    }
}
