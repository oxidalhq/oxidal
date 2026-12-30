// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Exclusive permanent deletion, independent of HTTP cancellation and PCM ownership.
//! @see docs/presets/format.md
use crate::{Shared, failure};
use axum::{
    Json,
    extract::{
        Query, State,
        rejection::{JsonRejection, QueryRejection},
    },
    http::StatusCode,
    response::{IntoResponse, Response},
};
use oxidal_audio::lifecycle::{AudioPhase, StartAudio};
use oxidal_presets::{
    Error, LibraryKind, LibraryReference, ModelRemovalRequest, RemovalReferences, RemovalRequest,
    RemovalStore,
};
use std::{collections::BTreeSet, sync::Arc};
use tokio::sync::oneshot;
pub(super) type Forget = (LibraryReference, oneshot::Sender<Result<(), String>>);

pub(super) fn native_reference(settings: &StartAudio) -> Option<LibraryReference> {
    (!settings.draft).then(|| LibraryReference {
        kind: if settings.owned {
            LibraryKind::Owned
        } else {
            LibraryKind::Original
        },
        id: settings.preset_id.clone(),
    })
}
fn active(phase: AudioPhase, device: bool) -> bool {
    device
        || matches!(
            phase,
            AudioPhase::Starting | AudioPhase::Running | AudioPhase::Stopping
        )
}
fn assets(value: &serde_json::Value, found: &mut BTreeSet<String>) {
    match value {
        serde_json::Value::Object(fields) => {
            for (key, value) in fields {
                if key == "asset" {
                    if let Some(id) = value.as_str() {
                        found.insert(id.into());
                    }
                } else {
                    assets(value, found);
                }
            }
        }
        serde_json::Value::Array(values) => {
            for value in values {
                assets(value, found);
            }
        }
        _ => (),
    }
}
fn references(
    shared: &Shared,
    selected: &LibraryReference,
) -> (RemovalReferences, Option<&'static str>) {
    let mut refs = RemovalReferences::default();
    let native = shared.playback.snapshot();
    let mixed = shared.rig_playback.snapshot();
    let graph = shared.graph_playback.snapshot();
    let mut reason = None;
    let mut inspect =
        |source: Option<LibraryReference>, running: bool, value: serde_json::Value| {
            if running && let Some(source) = source.clone() {
                refs.active.push(source);
            }
            if running || source.as_ref() != Some(selected) {
                assets(&value, &mut refs.model_assets);
            }
        };
    inspect(
        native.configured.as_ref().and_then(native_reference),
        active(native.phase, native.device_owned),
        serde_json::to_value(&native).expect("serializable playback snapshot"),
    );
    inspect(
        mixed.configured.as_ref().map(|s| LibraryReference {
            kind: LibraryKind::Rig,
            id: s.revision.clone(),
        }),
        active(mixed.phase, mixed.device_owned),
        serde_json::to_value(&mixed).expect("serializable playback snapshot"),
    );
    if let Some(settings) = &mixed.configured
        && (active(mixed.phase, mixed.device_owned)
            || selected.kind != LibraryKind::Rig
            || settings.revision != selected.id)
    {
        refs.active
            .extend(settings.prepared.iter().map(|p| LibraryReference {
                kind: LibraryKind::Rig,
                id: p.revision.clone(),
            }));
    }
    if active(native.phase, native.device_owned)
        && let Some(id) = native.saved_copy
    {
        refs.active.push(LibraryReference {
            kind: LibraryKind::Owned,
            id,
        });
    }
    // The receipt outlives a switch for clients waiting for Save. Only its
    // sounding source can still be about to adopt the exported revision.
    if active(mixed.phase, mixed.device_owned)
        && let Some(save) = &mixed.save
        && mixed
            .control
            .as_ref()
            .is_some_and(|control| control.session == save.source_session)
        && let Some(id) = &save.saved_revision
    {
        refs.active.push(LibraryReference {
            kind: LibraryKind::Rig,
            id: id.clone(),
        });
    }
    if active(graph.phase, graph.device_owned) {
        if let Some(id) = graph.configured.as_ref().and_then(|s| s.library_id.clone()) {
            refs.active.push(LibraryReference {
                kind: LibraryKind::Graph,
                id,
            });
        }
        if let Some(id) = graph.saved_copy {
            refs.active.push(LibraryReference {
                kind: LibraryKind::Graph,
                id,
            });
        }
    }
    if mixed.save.as_ref().is_some_and(|s| s.running) {
        reason =
            Some("A preset is being saved. Wait for it to finish, then review deletion again.");
    }
    if selected.kind == LibraryKind::Graph
        && graph
            .configured
            .as_ref()
            .is_some_and(|s| s.library_id.is_none())
    {
        reason = Some(
            "This effects session has no saved-source identity. Recall a saved effects preset before deleting library entries.",
        );
    }
    if selected.kind == LibraryKind::Graph
        && matches!(shared.boot.snapshot(), Ok(Some(crate::audio_boot::Choice::Effects { settings })) if settings.library_id.is_none())
    {
        reason = Some(
            "The boot effects session has no saved-source identity. Turn off Start on boot or recall and save its boot choice again before deleting effects presets.",
        );
    }
    // The startup sound is a dependency too (7.25): deleting it would leave
    // the next boot with nothing to play.
    if let Ok(Some(choice)) = shared.boot.snapshot() {
        let startup = match &choice {
            crate::audio_boot::Choice::Native { settings, .. } => native_reference(settings),
            crate::audio_boot::Choice::Mixed { settings, .. } => Some(LibraryReference {
                kind: LibraryKind::Rig,
                id: settings.revision.clone(),
            }),
            crate::audio_boot::Choice::Effects { settings } => {
                settings.library_id.clone().map(|id| LibraryReference {
                    kind: LibraryKind::Graph,
                    id,
                })
            }
        };
        if let Some(startup) = startup {
            if &startup == selected {
                reason = Some(
                    "Oxidal plays this preset at startup. Choose another startup sound or Nothing plays in Settings → Audio, then delete it.",
                );
            }
            refs.active.push(startup);
        }
    }
    if reason.is_some() {
        refs.active.push(selected.clone());
    }
    (refs, reason)
}
fn error(error: Error) -> Response {
    let status = match error {
        Error::Conflict(_) => StatusCode::CONFLICT,
        Error::Invalid(_) => StatusCode::UNPROCESSABLE_ENTITY,
        Error::Io(_) => StatusCode::INTERNAL_SERVER_ERROR,
    };
    failure(status, &error.to_string())
}
pub(super) async fn preview(
    State(shared): State<Arc<Shared>>,
    query: Result<Query<LibraryReference>, QueryRejection>,
) -> Response {
    let Ok(Query(entry)) = query else {
        return failure(StatusCode::BAD_REQUEST, "Choose a library entry");
    };
    // The owned task retains exclusive admission through cancellation and all file work.
    tokio::spawn(async move {
        let _access = shared.library_access.clone().write_owned().await;
        let (references, reason) = references(&shared, &entry);
        let root = shared.config.preset_dir.clone();
        match tokio::task::spawn_blocking(move || {
            RemovalStore::new(root).preview(entry.kind, &entry.id, &references)
        })
        .await
        {
            Ok(Ok(mut preview)) => {
                if let Some(reason) = reason {
                    preview.blocked = Some(reason.into());
                }
                Json(preview).into_response()
            }
            Ok(Err(e)) => error(e),
            Err(_) => failure(StatusCode::INTERNAL_SERVER_ERROR, "Deletion preview failed"),
        }
    })
    .await
    .unwrap_or_else(|_| {
        failure(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Deletion preview interrupted",
        )
    })
}
pub(super) async fn remove(
    State(shared): State<Arc<Shared>>,
    body: Result<Json<RemovalRequest>, JsonRejection>,
) -> Response {
    if let Some(reason) = shared.protect.refuse(false) {
        return crate::protect::locked(reason).into_response();
    }
    let Ok(Json(request)) = body else {
        return failure(StatusCode::BAD_REQUEST, "Invalid deletion confirmation");
    };
    tokio::spawn(async move {
        let _access = shared.library_access.clone().write_owned().await;
        let entry = LibraryReference {
            kind: request.entry_kind,
            id: request.id.clone(),
        };
        let (references, _) = references(&shared, &entry);
        let root = shared.config.preset_dir.clone();
        let saves = shared.clone();
        let result = tokio::task::spawn_blocking(move || {
            saves.rig_playback.settle();
            RemovalStore::new(root)
                .begin(&request, &references)?
                .commit()
        })
        .await;
        match result {
            Ok(Ok(mut result)) => {
                // Commit first: an unsuccessful staging/commit leaves owner memory untouched.
                // The exclusive gate prevents Start/Resume until stale stopped state is cleared.
                result.cleanup_pending |= shared.playback.forget(entry.clone()).await.is_err();
                result.cleanup_pending |= shared.rig_playback.forget(entry.clone()).await.is_err();
                result.cleanup_pending |=
                    shared.graph_playback.forget(entry.clone()).await.is_err();
                result.cleanup_pending |= shared.midi_map.forget(entry.kind, &entry.id).is_err();
                result.cleanup_pending |= shared.boot.reload().is_err();
                Json(result).into_response()
            }
            Ok(Err(e)) => error(e),
            Err(_) => failure(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Deletion interrupted; refresh the library before retrying",
            ),
        }
    })
    .await
    .unwrap_or_else(|_| {
        failure(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Deletion interrupted; refresh the library before retrying",
        )
    })
}

/// Every model file a configured, playing, prepared or boot session names.
/// Stopped sessions count: they can be resumed without asking.
fn model_references(shared: &Shared) -> RemovalReferences {
    let mut refs = RemovalReferences::default();
    for value in [
        serde_json::to_value(shared.playback.snapshot()),
        serde_json::to_value(shared.rig_playback.snapshot()),
        serde_json::to_value(shared.graph_playback.snapshot()),
    ]
    .into_iter()
    .flatten()
    {
        assets(&value, &mut refs.model_assets);
    }
    if let Ok(Some(choice)) = shared.boot.snapshot()
        && let Ok(value) = serde_json::to_value(&choice)
    {
        assets(&value, &mut refs.model_assets);
    }
    refs
}
#[derive(serde::Deserialize)]
pub(super) struct ModelQuery {
    id: String,
}
pub(super) async fn preview_model(
    State(shared): State<Arc<Shared>>,
    query: Result<Query<ModelQuery>, QueryRejection>,
) -> Response {
    let Ok(Query(ModelQuery { id })) = query else {
        return failure(StatusCode::BAD_REQUEST, "Choose a model");
    };
    tokio::spawn(async move {
        let _access = shared.library_access.clone().write_owned().await;
        let references = model_references(&shared);
        let root = shared.config.preset_dir.clone();
        match tokio::task::spawn_blocking(move || {
            RemovalStore::new(root).preview_model(&id, &references)
        })
        .await
        {
            Ok(Ok(preview)) => Json(preview).into_response(),
            Ok(Err(e)) => error(e),
            Err(_) => failure(StatusCode::INTERNAL_SERVER_ERROR, "Deletion preview failed"),
        }
    })
    .await
    .unwrap_or_else(|_| {
        failure(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Deletion preview interrupted",
        )
    })
}
pub(super) async fn remove_model(
    State(shared): State<Arc<Shared>>,
    body: Result<Json<ModelRemovalRequest>, JsonRejection>,
) -> Response {
    if let Some(reason) = shared.protect.refuse(false) {
        return crate::protect::locked(reason).into_response();
    }
    let Ok(Json(request)) = body else {
        return failure(StatusCode::BAD_REQUEST, "Invalid deletion confirmation");
    };
    tokio::spawn(async move {
        let _access = shared.library_access.clone().write_owned().await;
        let references = model_references(&shared);
        let root = shared.config.preset_dir.clone();
        match tokio::task::spawn_blocking(move || {
            RemovalStore::new(root)
                .begin_model(&request, &references)?
                .commit_model()
        })
        .await
        {
            Ok(Ok(result)) => Json(result).into_response(),
            Ok(Err(e)) => error(e),
            Err(_) => failure(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Deletion interrupted; refresh Sounds before retrying",
            ),
        }
    })
    .await
    .unwrap_or_else(|_| {
        failure(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Deletion interrupted; refresh Sounds before retrying",
        )
    })
}
#[derive(serde::Deserialize)]
pub(super) struct FolderQuery {
    path: String,
}
/// One check for a whole folder: every file, and what still uses each.
pub(super) async fn preview_folder(
    State(shared): State<Arc<Shared>>,
    query: Result<Query<FolderQuery>, QueryRejection>,
) -> Response {
    let Ok(Query(FolderQuery { path })) = query else {
        return failure(StatusCode::BAD_REQUEST, "Choose a folder");
    };
    tokio::spawn(async move {
        let _access = shared.library_access.clone().write_owned().await;
        let references = model_references(&shared);
        let root = shared.config.preset_dir.clone();
        match tokio::task::spawn_blocking(move || {
            RemovalStore::new(root).preview_folder(&path, &references)
        })
        .await
        {
            Ok(Ok(preview)) => Json(preview).into_response(),
            Ok(Err(e)) => error(e),
            Err(_) => failure(StatusCode::INTERNAL_SERVER_ERROR, "Deletion preview failed"),
        }
    })
    .await
    .unwrap_or_else(|_| {
        failure(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Deletion preview interrupted",
        )
    })
}
/// Deletes the unused files of a folder the player confirmed.
pub(super) async fn remove_folder(
    State(shared): State<Arc<Shared>>,
    body: Result<Json<oxidal_presets::FolderRemovalRequest>, JsonRejection>,
) -> Response {
    if let Some(reason) = shared.protect.refuse(false) {
        return crate::protect::locked(reason).into_response();
    }
    let Ok(Json(request)) = body else {
        return failure(StatusCode::BAD_REQUEST, "Invalid deletion confirmation");
    };
    tokio::spawn(async move {
        let _access = shared.library_access.clone().write_owned().await;
        let references = model_references(&shared);
        let root = shared.config.preset_dir.clone();
        match tokio::task::spawn_blocking(move || {
            RemovalStore::new(root).delete_folder(&request, &references)
        })
        .await
        {
            Ok(Ok(result)) => Json(result).into_response(),
            Ok(Err(e)) => error(e),
            Err(_) => failure(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Deletion interrupted; refresh Tones and IRs before retrying",
            ),
        }
    })
    .await
    .unwrap_or_else(|_| {
        failure(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Deletion interrupted; refresh Tones and IRs before retrying",
        )
    })
}
