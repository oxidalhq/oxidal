// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Local files use the same verified audition store without provider credentials.
use crate::{Shared, failure};
use axum::{
    Json,
    body::Bytes,
    extract::{
        Query, State,
        rejection::{BytesRejection, QueryRejection},
    },
    http::{StatusCode, header},
    response::{IntoResponse, Response},
};
use oxidal_presets::{Error, ModelAsset, ModelStore};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use std::sync::Arc;
#[derive(Debug, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct LocalModel {
    pub id: String,
    pub title: String,
    pub name: String,
    pub format: String,
    pub sha256: String,
    /// The TONE3000 tone it came from; absent for a file added on this unit,
    /// which carries no provider data.
    #[serde(default, skip_serializing_if = "is_local")]
    pub tone_id: u64,
    /// The tone's gear type (amp, pedal, cab…), when known.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub gear: String,
    /// Display-only relative import folder; never used as a storage path.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub folder: String,
    /// Actual bounded WAV-header readings; absent for NAM/unsupported headers.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub audio: Option<oxidal_presets::WavInfo>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub nam: Option<oxidal_presets::NamInfo>,
    /// Persisted metadata of this downloaded tone, available without an account request.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub provider_tone: Option<crate::provider::catalog::Tone>,
}
fn is_local(tone_id: &u64) -> bool {
    *tone_id == 0
}
impl LocalModel {
    fn new(id: String, asset: ModelAsset) -> Self {
        Self {
            nam: serde_json::from_value(asset.tone["oxidal_nam"].clone()).ok(),
            provider_tone: if asset.tone_id > 0 {
                serde_json::from_value(asset.tone.clone()).ok()
            } else {
                None
            },
            audio: None,
            id,
            folder: asset.tone["oxidal_folder"].as_str().unwrap_or("").into(),
            gear: asset
                .tone
                .get("gear")
                .and_then(|g| g.as_str())
                .unwrap_or("")
                .chars()
                .take(64)
                .collect(),
            tone_id: asset.tone_id,
            title: asset.title,
            name: asset.name,
            format: asset.format,
            sha256: asset.sha256,
        }
    }
}
#[derive(Debug, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct LocalModelPage {
    pub data: Vec<LocalModel>,
    pub next: Option<String>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Upload {
    name: String,
    folder: Option<String>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct List {
    after: Option<String>,
    /// Include models downloaded from TONE3000, not only local files.
    #[serde(default)]
    all: bool,
    format: Option<String>,
    query: Option<String>,
    /// Only files directly in this folder; empty is the top level.
    folder: Option<String>,
    /// Only tones of this gear type, such as amp, amp-cab or pedal.
    gear: Option<String>,
}
/// The player's folders for one kind of file, with how many each holds.
#[derive(Debug, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct ModelFolderList {
    pub folders: Vec<oxidal_presets::FolderCount>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct FolderQuery {
    format: Option<String>,
    #[serde(default)]
    all: bool,
}
fn error(error: Error) -> Response {
    match error {
        Error::Conflict(message) => failure(StatusCode::CONFLICT, message),
        Error::Invalid(message) => failure(StatusCode::UNPROCESSABLE_ENTITY, message),
        Error::Io(_) => failure(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Local model storage is unavailable",
        ),
    }
}
pub(super) async fn capture_levels(
    State(shared): State<Arc<Shared>>,
    axum::extract::Path(id): axum::extract::Path<String>,
) -> Response {
    let root = shared.config.preset_dir.join("audition-models");
    let permit = match shared.bundle_work.clone().try_acquire_owned() {
        Ok(p) => p,
        Err(_) => return failure(StatusCode::CONFLICT, "A library file is being checked"),
    };
    let access = shared.library_access.clone().read_owned().await;
    match tokio::task::spawn_blocking(move || {
        let (_permit, _access) = (permit, access);
        ModelStore::new(root).capture_levels(&id)
    })
    .await
    {
        Ok(Ok(levels)) => Json(levels).into_response(),
        Ok(Err(e)) => error(e),
        Err(_) => failure(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Capture reference check stopped",
        ),
    }
}
/// One NAM capture or IR, exactly as it was stored.
pub(super) async fn download(
    State(shared): State<Arc<Shared>>,
    axum::extract::Path(id): axum::extract::Path<String>,
) -> Response {
    let root = shared.config.preset_dir.join("audition-models");
    let access = shared.library_access.clone().read_owned().await;
    let read = tokio::task::spawn_blocking(move || {
        let _access = access;
        let (asset, path) = ModelStore::new(root).read(&id)?;
        if asset.tone["oxidal_collection"].is_array() {
            return Err(Error::Invalid(
                "Download the files of this group one by one",
            ));
        }
        Ok((asset, std::fs::read(path)?))
    })
    .await;
    match read {
        Ok(Ok((asset, bytes))) => {
            let (kind, extension) = if asset.format == "nam" {
                ("application/json", "nam")
            } else {
                ("audio/wav", "wav")
            };
            let name = crate::backup::file_name(&asset.title);
            (
                [
                    (header::CONTENT_TYPE, kind.to_owned()),
                    (
                        header::CONTENT_DISPOSITION,
                        format!("attachment; filename=\"{name}.{extension}\""),
                    ),
                    (header::CACHE_CONTROL, "no-store".to_owned()),
                ],
                bytes,
            )
                .into_response()
        }
        Ok(Err(Error::Io(e))) if e.kind() == std::io::ErrorKind::NotFound => {
            failure(StatusCode::NOT_FOUND, "This file is no longer in Library")
        }
        Ok(Err(e)) => error(e),
        Err(_) => failure(
            StatusCode::INTERNAL_SERVER_ERROR,
            "The file could not be read",
        ),
    }
}
pub(super) async fn upload(
    State(shared): State<Arc<Shared>>,
    query: Result<Query<Upload>, QueryRejection>,
    body: Result<Bytes, BytesRejection>,
) -> Response {
    let Ok(Query(query)) = query else {
        return failure(StatusCode::BAD_REQUEST, "Choose a file name");
    };
    let bytes = match body {
        Ok(bytes) => bytes,
        Err(e) => return failure(e.status(), "File exceeds the 32 MiB upload limit"),
    };
    let root = shared.config.preset_dir.join("audition-models");
    let access = shared.library_access.clone().read_owned().await;
    match tokio::task::spawn_blocking(move || {
        let _access = access;
        ModelStore::new(root).stage_local_in_folder(&query.name, query.folder.as_deref(), &bytes)
    })
    .await
    {
        Ok(Ok((id, asset))) => (
            StatusCode::CREATED,
            [(header::CACHE_CONTROL, "no-store")],
            Json(LocalModel::new(id, asset)),
        )
            .into_response(),
        Ok(Err(e)) => error(e),
        Err(_) => failure(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Local file staging stopped",
        ),
    }
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Collection {
    pub assets: Vec<String>,
}
pub(super) async fn collection(
    State(shared): State<Arc<Shared>>,
    request: Result<Json<Collection>, axum::extract::rejection::JsonRejection>,
) -> Response {
    let Ok(Json(request)) = request else {
        return failure(StatusCode::BAD_REQUEST, "Choose local collection assets");
    };
    let root = shared.config.preset_dir.join("audition-models");
    let access = shared.library_access.clone().read_owned().await;
    match tokio::task::spawn_blocking(move || {
        let _access = access;
        ModelStore::new(root).collection(&request.assets)
    })
    .await
    {
        Ok(Ok((id, asset))) => (
            StatusCode::CREATED,
            [(header::CACHE_CONTROL, "no-store")],
            Json(LocalModel::new(id, asset)),
        )
            .into_response(),
        Ok(Err(e)) => error(e),
        Err(_) => failure(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Local collection staging stopped",
        ),
    }
}
pub(super) async fn list(
    State(shared): State<Arc<Shared>>,
    query: Result<Query<List>, QueryRejection>,
) -> Response {
    let Ok(Query(query)) = query else {
        return failure(StatusCode::BAD_REQUEST, "Invalid local model cursor");
    };
    let root = shared.config.preset_dir.join("audition-models");
    let access = shared.library_access.clone().read_owned().await;
    match tokio::task::spawn_blocking(move || {
        let _access = access;
        let store = ModelStore::new(root);
        let (rows, next) = store.filtered_page_in(
            query.after.as_deref(),
            query.all,
            query.format.as_deref(),
            query.query.as_deref().unwrap_or(""),
            &oxidal_presets::Place {
                folder: query.folder.clone(),
                gear: query.gear.clone(),
            },
        )?;
        // Show each file in the folder the player arranged it in.
        let folders = store.folders()?;
        let data = rows
            .into_iter()
            .map(|(id, asset)| {
                let audio = if asset.format == "ir" {
                    store.wav_info(&id).ok().flatten()
                } else {
                    None
                };
                let mut model = LocalModel::new(id, asset);
                model.folder = folders.of(&model.id, &model.folder).to_owned();
                model.audio = audio;
                model
            })
            .collect();
        Ok::<_, Error>(LocalModelPage { data, next })
    })
    .await
    {
        Ok(Ok(page)) => ([(header::CACHE_CONTROL, "no-store")], Json(page)).into_response(),
        Ok(Err(e)) => error(e),
        Err(_) => failure(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Local model listing stopped",
        ),
    }
}

/// The player's folders for one kind of file.
pub(super) async fn folders(
    State(shared): State<Arc<Shared>>,
    query: Result<Query<FolderQuery>, QueryRejection>,
) -> Response {
    let Ok(Query(query)) = query else {
        return failure(StatusCode::BAD_REQUEST, "Invalid folder request");
    };
    let root = shared.config.preset_dir.join("audition-models");
    let access = shared.library_access.clone().read_owned().await;
    match tokio::task::spawn_blocking(move || {
        let _access = access;
        ModelStore::new(root).folder_counts(query.format.as_deref(), query.all)
    })
    .await
    {
        Ok(Ok(folders)) => (
            [(header::CACHE_CONTROL, "no-store")],
            Json(ModelFolderList { folders }),
        )
            .into_response(),
        Ok(Err(e)) => error(e),
        Err(_) => failure(StatusCode::INTERNAL_SERVER_ERROR, "Folder listing stopped"),
    }
}
/// Creates, renames, deletes or fills a folder; files keep their identity.
pub(super) async fn edit_folders(
    State(shared): State<Arc<Shared>>,
    query: Result<Query<FolderQuery>, QueryRejection>,
    body: Result<Json<oxidal_presets::FolderEdit>, axum::extract::rejection::JsonRejection>,
) -> Response {
    let (Ok(Query(query)), Ok(Json(edit))) = (query, body) else {
        return failure(StatusCode::BAD_REQUEST, "Invalid folder change");
    };
    let root = shared.config.preset_dir.join("audition-models");
    let access = shared.library_access.clone().write_owned().await;
    match tokio::task::spawn_blocking(move || {
        let _access = access;
        let store = ModelStore::new(root);
        store.edit_folders(&edit)?;
        store.folder_counts(query.format.as_deref(), query.all)
    })
    .await
    {
        Ok(Ok(folders)) => Json(ModelFolderList { folders }).into_response(),
        Ok(Err(e)) => error(e),
        Err(_) => failure(StatusCode::INTERNAL_SERVER_ERROR, "Folder change stopped"),
    }
}
