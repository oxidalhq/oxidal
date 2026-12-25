// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Download the stem-splitting models when the player asks for them.
//!
//! Oxidal does not ship these files. They come straight from their publisher at
//! one fixed revision, after the player accepts the publisher's terms, and are
//! used only when they match the checksums below.
//! @see docs/media.md#local-splitter-runtime
use crate::{Shared, failure};
use axum::{
    Json,
    extract::{Path, State, rejection::JsonRejection},
    http::{StatusCode, header},
    response::{IntoResponse, Response},
};
use oxidal_splitter::SplitMode;
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    fs::{self, File},
    io::Write,
    path::{Path as FsPath, PathBuf},
    sync::{
        Arc, Mutex, MutexGuard,
        atomic::{AtomicBool, AtomicU64, Ordering},
    },
    time::Duration,
};

const SOURCE: &str =
    "https://huggingface.co/HRSadeghi/demucs-onnx/resolve/9128f6ee0f1b8e333b5b8d12613aefb3bebc249a";
/// Free space left on the device after a download.
const RESERVE_BYTES: u64 = 512 * 1024 * 1024;

struct Item {
    name: &'static str,
    bytes: u64,
    sha256: &'static str,
}

/// The same files as thirdparty/demucs-onnx/SHA256SUMS.models, settings first.
fn items(mode: SplitMode) -> [Item; 2] {
    match mode {
        SplitMode::Four => [
            Item {
                name: "htdemucs.json",
                bytes: 279,
                sha256: "d808ba80fc27032bf9e035af8de7efc1c31306a3c156322e1c56d8312f3b4117",
            },
            Item {
                name: "htdemucs.onnx",
                bytes: 168_683_222,
                sha256: "abaac48bc8fd55fa672268c8f13228b9b00f52f0c4cd10945048982eca4643bc",
            },
        ],
        SplitMode::Six => [
            Item {
                name: "htdemucs_6s.json",
                bytes: 333,
                sha256: "c770b3a2c1583b555f6da293c753547bab5e52d3995432ea50ec72bab510bcb0",
            },
            Item {
                name: "htdemucs_6s.onnx",
                bytes: 110_396_023,
                sha256: "8bf891f10eb208f6fd945f427c8e348ddddef38069d47b8afb7d4aabc24bc15f",
            },
        ],
    }
}

fn total(mode: SplitMode) -> u64 {
    items(mode).iter().map(|item| item.bytes).sum()
}

/// Whether stem splitting is ready, and what can be downloaded for it.
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SplitterSetup {
    /// The splitter program that ships with Oxidal is on this device.
    pub program_installed: bool,
    pub models: Vec<SplitterModel>,
    pub download: Option<SplitterDownload>,
    /// How the last download ended, when it failed.
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SplitterModel {
    pub mode: SplitMode,
    pub bytes: u64,
    pub installed: bool,
    /// Downloaded here, so it can be removed here.
    pub removable: bool,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SplitterDownload {
    pub mode: SplitMode,
    pub done_bytes: u64,
    pub total_bytes: u64,
}

#[derive(Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct InstallSplitterModel {
    /// The player has read the publisher's terms for these files.
    pub terms_accepted: bool,
}

#[derive(Debug, Clone)]
struct Active {
    mode: SplitMode,
    done: Arc<AtomicU64>,
    cancel: Arc<AtomicBool>,
}

#[derive(Debug, Default)]
struct Progress {
    active: Option<Active>,
    error: Option<String>,
}

#[derive(Debug, Default)]
pub(crate) struct Models {
    pub(crate) directory: PathBuf,
    progress: Mutex<Progress>,
}

impl Models {
    pub(crate) fn new(directory: PathBuf) -> Self {
        Self {
            directory,
            ..Default::default()
        }
    }
    fn progress(&self) -> MutexGuard<'_, Progress> {
        self.progress.lock().unwrap_or_else(|e| e.into_inner())
    }
    fn has(&self, mode: SplitMode) -> bool {
        items(mode)
            .iter()
            .all(|item| self.directory.join(item.name).is_file())
    }
    fn stop(&self) {
        if let Some(active) = &self.progress().active {
            active.cancel.store(true, Ordering::Relaxed);
        }
    }
}

/// Fetch one file and publish it only when its size and checksum match.
async fn fetch(
    client: &reqwest::Client,
    url: &str,
    path: &FsPath,
    item: &Item,
    active: &Active,
) -> Result<(), String> {
    let network = |_| "The download was interrupted. Check the internet connection.".to_owned();
    let disk = |_| "The model could not be saved on this device.".to_owned();
    let mut response = client
        .get(url)
        .send()
        .await
        .and_then(reqwest::Response::error_for_status)
        .map_err(network)?;
    let partial = path.with_extension("part");
    let mut file = File::create(&partial).map_err(disk)?;
    let mut digest = Sha256::new();
    let mut received = 0;
    while let Some(chunk) = response.chunk().await.map_err(network)? {
        if active.cancel.load(Ordering::Relaxed) {
            return Err("Download cancelled.".into());
        }
        received += chunk.len() as u64;
        if received > item.bytes {
            break;
        }
        digest.update(&chunk);
        file.write_all(&chunk).map_err(disk)?;
        active.done.fetch_add(chunk.len() as u64, Ordering::Relaxed);
    }
    if received != item.bytes || format!("{:x}", digest.finalize()) != item.sha256 {
        return Err(
            "The downloaded model differs from the expected file, so it was not used.".into(),
        );
    }
    tokio::task::spawn_blocking(move || file.sync_all())
        .await
        .map_err(|_| "The model could not be saved on this device.".to_owned())?
        .map_err(disk)?;
    fs::rename(&partial, path).map_err(disk)
}

async fn download(directory: &FsPath, active: &Active) -> Result<(), String> {
    fs::create_dir_all(directory)
        .map_err(|_| "The model folder could not be made on this device.".to_owned())?;
    let client = reqwest::Client::builder()
        .user_agent("oxidal")
        .https_only(true)
        .connect_timeout(Duration::from_secs(15))
        .read_timeout(Duration::from_secs(60))
        .build()
        .map_err(|_| "The download could not start.".to_owned())?;
    for item in items(active.mode) {
        let path = directory.join(item.name);
        let result = fetch(
            &client,
            &format!("{SOURCE}/{}", item.name),
            &path,
            &item,
            active,
        )
        .await;
        if result.is_err() {
            let _ = fs::remove_file(path.with_extension("part"));
        }
        result?;
    }
    Ok(())
}

fn setup(shared: &Shared) -> SplitterSetup {
    let models = &shared.split_jobs.downloads;
    let progress = models.progress();
    SplitterSetup {
        program_installed: shared.split_jobs.program_installed(),
        models: [SplitMode::Four, SplitMode::Six]
            .into_iter()
            .map(|mode| SplitterModel {
                mode,
                bytes: total(mode),
                installed: shared.split_jobs.has_model(mode),
                removable: models.has(mode),
            })
            .collect(),
        download: progress.active.as_ref().map(|active| SplitterDownload {
            mode: active.mode,
            done_bytes: active.done.load(Ordering::Relaxed),
            total_bytes: total(active.mode),
        }),
        error: progress.error.clone(),
    }
}

fn reply(shared: &Shared) -> Response {
    ([(header::CACHE_CONTROL, "no-store")], Json(setup(shared))).into_response()
}

pub(crate) async fn state(State(shared): State<Arc<Shared>>) -> Response {
    reply(&shared)
}

pub(crate) async fn install(
    State(shared): State<Arc<Shared>>,
    Path(mode): Path<SplitMode>,
    body: Result<Json<InstallSplitterModel>, JsonRejection>,
) -> Response {
    if let Some(reason) = shared.protect.refuse(false) {
        return crate::protect::locked(reason).into_response();
    }
    if !body.is_ok_and(|Json(body)| body.terms_accepted) {
        return failure(
            StatusCode::BAD_REQUEST,
            "Read and accept the publisher's terms first",
        );
    }
    if !shared.split_jobs.program_installed() {
        return failure(
            StatusCode::CONFLICT,
            "The splitter program is not installed on this device",
        );
    }
    let models = &shared.split_jobs.downloads;
    let space = models
        .directory
        .parent()
        .and_then(|parent| crate::media::filesystem_space(parent).ok());
    if space.is_none_or(|(free, _)| free < total(mode) + RESERVE_BYTES) {
        return failure(
            StatusCode::INSUFFICIENT_STORAGE,
            "There is not enough free space for this model",
        );
    }
    let active = Active {
        mode,
        done: Arc::default(),
        cancel: Arc::default(),
    };
    {
        let mut progress = models.progress();
        if progress.active.is_some() {
            return failure(StatusCode::CONFLICT, "Another model is downloading");
        }
        progress.error = None;
        progress.active = Some(active.clone());
    }
    let worker = shared.clone();
    tokio::spawn(async move {
        let models = &worker.split_jobs.downloads;
        let result = download(&models.directory, &active).await;
        let cancelled = active.cancel.load(Ordering::Relaxed);
        let mut progress = models.progress();
        progress.active = None;
        progress.error = result.err().filter(|_| !cancelled);
    });
    reply(&shared)
}

/// Stop a running download, or delete a model that was downloaded here.
pub(crate) async fn remove(
    State(shared): State<Arc<Shared>>,
    Path(mode): Path<SplitMode>,
) -> Response {
    if let Some(reason) = shared.protect.refuse(false) {
        return crate::protect::locked(reason).into_response();
    }
    let models = &shared.split_jobs.downloads;
    let downloading = models
        .progress()
        .active
        .as_ref()
        .is_some_and(|active| active.mode == mode);
    if downloading {
        models.stop();
        return reply(&shared);
    }
    if shared.split_jobs.busy() {
        return failure(StatusCode::CONFLICT, "Wait for the current split to finish");
    }
    for item in items(mode) {
        match fs::remove_file(models.directory.join(item.name)) {
            Err(error) if error.kind() != std::io::ErrorKind::NotFound => {
                return failure(
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "The model could not be removed",
                );
            }
            _ => {}
        }
    }
    reply(&shared)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn active() -> Active {
        Active {
            mode: SplitMode::Four,
            done: Arc::default(),
            cancel: Arc::default(),
        }
    }

    #[test]
    fn models_match_the_checked_list() {
        let list = include_str!("../../../thirdparty/demucs-onnx/SHA256SUMS.models");
        for item in [SplitMode::Four, SplitMode::Six]
            .into_iter()
            .flat_map(items)
        {
            assert!(list.contains(&format!("{}  {}", item.sha256, item.name)));
        }
    }

    #[tokio::test]
    async fn only_the_expected_file_is_published() {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}/", listener.local_addr().unwrap());
        let app = axum::Router::new().route("/", axum::routing::get(|| async { "model" }));
        tokio::spawn(async move { axum::serve(listener, app).await });
        let directory =
            std::env::temp_dir().join(format!("oxidal-model-{}", crate::media::new_id()));
        fs::create_dir_all(&directory).unwrap();
        let path = directory.join("model.onnx");
        let client = reqwest::Client::new();
        let good = Item {
            name: "model.onnx",
            bytes: 5,
            sha256: "9372c470eeadd5ecd9c3c74c2b3cb633f8e2f2fad799250a0f70d652b6b825e4",
        };
        let wrong = Item {
            sha256: "00",
            ..good
        };
        let long = Item { bytes: 4, ..good };
        assert!(
            fetch(&client, &url, &path, &wrong, &active())
                .await
                .is_err()
        );
        assert!(fetch(&client, &url, &path, &long, &active()).await.is_err());
        let cancelled = active();
        cancelled.cancel.store(true, Ordering::Relaxed);
        assert!(
            fetch(&client, &url, &path, &good, &cancelled)
                .await
                .is_err()
        );
        assert!(!path.exists());
        let running = active();
        fetch(&client, &url, &path, &good, &running).await.unwrap();
        assert_eq!(fs::read(&path).unwrap(), b"model");
        assert_eq!(running.done.load(Ordering::Relaxed), 5);
        fs::remove_dir_all(directory).unwrap();
    }
}
