// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Local, revision-checked links between catalog presets and logical mixes.
use crate::{
    Shared, failure,
    media::{MediaError, Store, new_id, valid_id, write_atomic},
    media_api::{blocking, no_store, store},
    song_api,
    songs::{self, SongError},
};
use axum::{
    Json,
    extract::{State, rejection::JsonRejection},
    http::StatusCode,
    response::Response,
};
use oxidal_presets::{CatalogStore, LibraryKind, LibraryReference};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use std::{fs, io, path::PathBuf, sync::Arc};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum Scope {
    Rig,
    SetList,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Target {
    pub scope: Scope,
    pub preset: LibraryReference,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct MixLink {
    pub source: String,
    pub mix: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Entry {
    target: Target,
    mix: MixLink,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Records {
    revision: String,
    links: Vec<Entry>,
}

#[derive(Debug, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Resolved {
    pub target: Target,
    pub mix: MixLink,
    pub asset: Option<String>,
    pub title: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Links {
    pub revision: String,
    pub links: Vec<Resolved>,
}

#[derive(Debug, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Update {
    pub expected: String,
    pub target: Target,
    pub mix: Option<MixLink>,
}

/// Only this module writes the file. A running split holds the wider song
/// lock for minutes, so saving a preset must not wait for that one.
static WRITE: std::sync::Mutex<()> = std::sync::Mutex::new(());

/// Saving the playing rig over its preset happens in the background, so its
/// backing track and chord sheet move when that save has finished.
pub(super) fn follow_saves(shared: std::sync::Weak<Shared>) {
    let Some(mut states) = shared.upgrade().map(|s| s.rig_playback.subscribe()) else {
        return;
    };
    tokio::spawn(async move {
        let mut last = None;
        while states.changed().await.is_ok() {
            let Some((old, new)) = states.borrow_and_update().save.as_ref().and_then(|save| {
                let done = !save.running && save.error.is_none();
                done.then(|| Some((save.replaces.clone()?, save.saved_revision.clone()?)))?
            }) else {
                continue;
            };
            if last.replace((old.clone(), new.clone())) == Some((old.clone(), new.clone())) {
                continue;
            }
            let Some(shared) = shared.upgrade() else {
                return;
            };
            let work = tokio::task::spawn_blocking(move || {
                let kind = LibraryKind::Rig;
                // A save to a version that is not the main one leaves the preset
                // where it was, and its songs with it.
                let moved = oxidal_presets::CatalogStore::open(shared.config.preset_dir.clone())
                    .and_then(|catalog| catalog.is_superseded(kind, &old))
                    .unwrap_or(false);
                if let (true, Ok(media)) = (moved, &shared.media) {
                    let (old, new) = (
                        LibraryReference { kind, id: old },
                        LibraryReference { kind, id: new },
                    );
                    let _ = follow(media, &old, &new);
                    crate::sheets::follow(&shared, media, &old, &new);
                }
            });
            let _ = work.await;
        }
    });
}

/// A saved preset keeps its backing track when a new version replaces it.
pub(crate) fn follow(
    store: &Store,
    old: &LibraryReference,
    new: &LibraryReference,
) -> Result<(), MediaError> {
    let _write = WRITE.lock().unwrap_or_else(|e| e.into_inner());
    let mut record = load(store)?;
    if old == new || !record.links.iter().any(|entry| entry.target.preset == *old) {
        return Ok(());
    }
    record.links.retain(|entry| entry.target.preset != *new);
    for entry in &mut record.links {
        if entry.target.preset == *old {
            entry.target.preset = new.clone();
        }
    }
    record.revision = new_id();
    write_atomic(
        &path(store),
        &serde_json::to_vec(&record).expect("links serialize"),
    )?;
    Ok(())
}

/// Adds a backup's links from presets to mixes. A link made here stays.
/// `theirs` is the backup's own copy of the file.
pub(crate) fn join(
    store: &Store,
    theirs: &std::path::Path,
    apply: bool,
) -> Result<oxidal_presets::Joined, MediaError> {
    let damaged = |error| MediaError::Invalid(format!("Damaged song links: {error}"));
    let theirs: Records = serde_json::from_slice(&fs::read(theirs)?).map_err(damaged)?;
    let _write = WRITE.lock().unwrap_or_else(|e| e.into_inner());
    let mut record = load(store)?;
    let mut joined = oxidal_presets::Joined::default();
    for entry in theirs.links {
        if !valid_id(&entry.mix.source) || !valid_id(&entry.mix.mix) {
            return Err(MediaError::Invalid("Damaged song links".into()));
        }
        match record.links.iter().find(|own| own.target == entry.target) {
            None => {
                record.links.push(entry);
                joined.added += 1;
            }
            Some(own) if own.mix.source != entry.mix.source || own.mix.mix != entry.mix.mix => {
                joined.kept += 1;
            }
            Some(_) => {}
        }
    }
    if apply && joined.added > 0 {
        record.revision = new_id();
        write_atomic(
            &path(store),
            &serde_json::to_vec(&record).expect("links serialize"),
        )?;
    }
    Ok(joined)
}

fn path(store: &Store) -> PathBuf {
    store.root().join("song-links.json")
}

fn load(store: &Store) -> Result<Records, MediaError> {
    match fs::read(path(store)) {
        Ok(bytes) => serde_json::from_slice(&bytes)
            .map_err(|error| MediaError::Invalid(format!("Damaged song links: {error}"))),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(Records {
            revision: String::new(),
            links: vec![],
        }),
        Err(error) => Err(error.into()),
    }
}

fn resolve(store: &Store, record: Records) -> Links {
    Links {
        revision: record.revision,
        links: record
            .links
            .into_iter()
            .map(|entry| {
                let saved = songs::read_mix(store, &entry.mix.source, &entry.mix.mix)
                    .ok()
                    .filter(|record| store.manifest(&record.asset).is_ok());
                Resolved {
                    target: entry.target,
                    mix: entry.mix,
                    asset: saved.as_ref().map(|record| record.asset.clone()),
                    title: saved.map(|record| record.title),
                }
            })
            .collect(),
    }
}

pub(crate) fn set_defaults(store: &Store) -> Result<Vec<(LibraryReference, MixLink)>, MediaError> {
    Ok(load(store)?
        .links
        .into_iter()
        .filter(|entry| entry.target.scope == Scope::SetList)
        .map(|entry| (entry.target.preset, entry.mix))
        .collect())
}

pub(crate) fn in_use(store: &Store, source: &str, id: &str) -> Result<bool, MediaError> {
    Ok(load(store)?
        .links
        .iter()
        .any(|entry| entry.mix.source == source && entry.mix.mix == id))
}

pub(crate) async fn view(State(shared): State<Arc<Shared>>) -> Response {
    let store = match store(&shared) {
        Ok(store) => store,
        Err(response) => return *response,
    };
    match blocking(move || load(&store).map(|record| resolve(&store, record))).await {
        Ok(links) => no_store(StatusCode::OK, links),
        Err(response) => *response,
    }
}

pub(crate) async fn update(
    State(shared): State<Arc<Shared>>,
    body: Result<Json<Update>, JsonRejection>,
) -> Response {
    let Ok(Json(request)) = body else {
        return failure(StatusCode::BAD_REQUEST, "Send a saved target and mix");
    };
    let guard = shared.library_access.clone().read_owned().await;
    song_api::change(shared, move |store, shared| {
        let _guard = guard;
        let _write = WRITE.lock().unwrap_or_else(|e| e.into_inner());
        let mut record = load(store)?;
        if record.revision != request.expected {
            return Err(SongError::Stale);
        }
        if let Some(mix) = &request.mix {
            let root = &shared.config.preset_dir;
            let items = crate::presets::catalog_items(root)
                .and_then(|items| CatalogStore::open(root.clone())?.view(items))
                .map_err(|error| MediaError::Invalid(error.to_string()))?;
            if !items.items.iter().any(|item| {
                let target = &request.target.preset;
                item.kind == target.kind
                    && item.id == target.id
                    && !item.archived
                    && !item.superseded
                    && matches!(item.kind, LibraryKind::Owned | LibraryKind::Rig)
                    && (request.target.scope == Scope::Rig || item.in_set_list)
            }) {
                return Err(MediaError::Invalid(
                    "Choose an available saved rig or Set list entry".into(),
                )
                .into());
            }
            let saved = songs::read_mix(store, &mix.source, &mix.mix)?;
            store.manifest(&saved.asset)?;
        }
        record.links.retain(|entry| entry.target != request.target);
        if let Some(mix) = request.mix {
            record.links.push(Entry {
                target: request.target,
                mix,
            });
        }
        record.revision = new_id();
        write_atomic(
            &path(store),
            &serde_json::to_vec(&record).expect("links serialize"),
        )?;
        Ok(no_store(StatusCode::OK, resolve(store, record)))
    })
    .await
}
