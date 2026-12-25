// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Notes on the rig canvas: reminders, riffs, lyrics and chords that a
//! player keeps beside a preset. They never change the sound, save the moment
//! they are edited and never mark a preset as unsaved. They are kept per
//! preset identity (the manifest `id`), so they follow a preset through
//! renames and new versions, and a saved copy starts its own set. They live
//! in `presets/canvas-notes/`, which library backups already include.
//! @see docs/interface.md
use crate::{Shared, failure, media::write_atomic, media_api::no_store};
use axum::{
    Json,
    extract::{Path, State, rejection::JsonRejection},
    http::StatusCode,
    response::Response,
};
use oxidal_presets::BundleStore;
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use std::{
    collections::HashSet,
    fs, io,
    path::{Path as FsPath, PathBuf},
    sync::Arc,
    time::{SystemTime, UNIX_EPOCH},
};

/// Room for a song's lyrics with chords in one note.
pub const MAX_NOTE_CHARS: usize = 20_000;
/// Notes one preset keeps.
pub const MAX_NOTES: usize = 100;
/// All of a preset's note text together, in UTF-8 bytes, so the file stays
/// quick to read and well inside the preset file's own size limit.
pub const MAX_NOTES_BYTES: usize = 256 * 1024;
/// How far from IN a note may sit, in canvas units.
const MAX_DISTANCE: f64 = 1_000_000.0;

/// The paper colour of a note.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum NoteTone {
    Paper,
    Sage,
    Rose,
    Sky,
}

/// One note. `x` and `y` are canvas units from the chain's IN connector, so
/// a note keeps its place while the chain grows or the view moves.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct CanvasNote {
    pub id: String,
    /// Plain text with `**bold**`, `*italic*`, `__underline__` and
    /// `~~strike~~` markers; line breaks are kept.
    pub text: String,
    pub tone: NoteTone,
    pub x: f64,
    pub y: f64,
    /// Width and height chosen by the player; otherwise it fits its text.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub w: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub h: Option<f64>,
    /// Shown on Perform too.
    #[serde(default)]
    pub perform: bool,
    /// Fixed-width text, so chords stay above their words.
    #[serde(default)]
    pub fixed: bool,
}

/// A preset's notes and the revision to send back with a change.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct CanvasNotes {
    /// Changes with every save; empty before the first note.
    pub revision: String,
    pub notes: Vec<CanvasNote>,
}

/// Replace a preset's notes. `expected` must be the revision last read, so
/// an edit from another screen is never overwritten unseen.
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct CanvasNotesUpdate {
    pub expected: String,
    pub notes: Vec<CanvasNote>,
}

#[derive(Debug, PartialEq)]
pub(crate) enum NotesError {
    Invalid(&'static str),
    Stale,
    Missing,
    Damaged,
    Storage,
}

fn safe_id(id: &str, limit: usize) -> bool {
    !id.is_empty()
        && id.len() <= limit
        && id
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_')
}

fn finite(value: f64, min: f64, max: f64) -> bool {
    value.is_finite() && value >= min && value <= max
}

/// Checks a full set of notes before it is kept.
pub(crate) fn check(notes: &[CanvasNote]) -> Result<(), NotesError> {
    if notes.len() > MAX_NOTES {
        return Err(NotesError::Invalid("A preset keeps up to 100 notes"));
    }
    let mut ids = HashSet::new();
    let mut bytes = 0;
    for note in notes {
        if !safe_id(&note.id, 64) || !ids.insert(note.id.as_str()) {
            return Err(NotesError::Invalid("Each note needs its own short ID"));
        }
        if note.text.chars().count() > MAX_NOTE_CHARS {
            return Err(NotesError::Invalid("A note holds up to 20,000 characters"));
        }
        bytes += note.text.len();
        if !finite(note.x, -MAX_DISTANCE, MAX_DISTANCE)
            || !finite(note.y, -MAX_DISTANCE, MAX_DISTANCE)
            || note.w.is_some_and(|w| !finite(w, 140.0, MAX_DISTANCE))
            || note.h.is_some_and(|h| !finite(h, 72.0, MAX_DISTANCE))
        {
            return Err(NotesError::Invalid(
                "A note's place or size is out of range",
            ));
        }
    }
    if bytes > MAX_NOTES_BYTES {
        return Err(NotesError::Invalid(
            "This preset's notes are full; shorten or remove one",
        ));
    }
    Ok(())
}

fn folder(presets: &FsPath) -> PathBuf {
    presets.join("canvas-notes")
}

/// The preset identity behind a saved revision.
fn identity(presets: &FsPath, revision: &str) -> Result<String, NotesError> {
    let manifest = BundleStore::new(presets.join("bundles"))
        .manifest(revision)
        .map_err(|_| NotesError::Missing)?;
    if !safe_id(&manifest.id, 128) {
        return Err(NotesError::Missing);
    }
    Ok(manifest.id)
}

pub(crate) fn read(presets: &FsPath, revision: &str) -> Result<CanvasNotes, NotesError> {
    let id = identity(presets, revision)?;
    load(&folder(presets).join(format!("{id}.json")))
}

fn load(path: &FsPath) -> Result<CanvasNotes, NotesError> {
    match fs::read(path) {
        Ok(bytes) => {
            let notes: CanvasNotes =
                serde_json::from_slice(&bytes).map_err(|_| NotesError::Damaged)?;
            check(&notes.notes).map_err(|_| NotesError::Damaged)?;
            Ok(notes)
        }
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(CanvasNotes {
            revision: String::new(),
            notes: vec![],
        }),
        Err(_) => Err(NotesError::Storage),
    }
}

fn next_revision() -> String {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or_default();
    format!("{nanos:x}")
}

pub(crate) fn write(
    presets: &FsPath,
    revision: &str,
    update: CanvasNotesUpdate,
) -> Result<CanvasNotes, NotesError> {
    check(&update.notes)?;
    let id = identity(presets, revision)?;
    let dir = folder(presets);
    let path = dir.join(format!("{id}.json"));
    let current = load(&path)?;
    if current.revision != update.expected {
        return Err(NotesError::Stale);
    }
    if update.notes.is_empty() {
        return match fs::remove_file(&path) {
            Ok(()) => Ok(CanvasNotes {
                revision: String::new(),
                notes: vec![],
            }),
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(current),
            Err(_) => Err(NotesError::Storage),
        };
    }
    fs::create_dir_all(&dir).map_err(|_| NotesError::Storage)?;
    let saved = CanvasNotes {
        revision: next_revision(),
        notes: update.notes,
    };
    let bytes = serde_json::to_vec(&saved).map_err(|_| NotesError::Storage)?;
    write_atomic(&path, &bytes).map_err(|_| NotesError::Storage)?;
    Ok(saved)
}

fn respond(result: Result<impl Serialize, NotesError>) -> Response {
    match result {
        Ok(notes) => no_store(StatusCode::OK, notes),
        Err(NotesError::Invalid(reason)) => failure(StatusCode::UNPROCESSABLE_ENTITY, reason),
        Err(NotesError::Stale) => failure(
            StatusCode::CONFLICT,
            "These notes changed on another screen; reopen them to see the latest",
        ),
        Err(NotesError::Missing) => {
            failure(StatusCode::NOT_FOUND, "No saved preset at this revision")
        }
        Err(NotesError::Damaged) => failure(
            StatusCode::INTERNAL_SERVER_ERROR,
            "This preset's notes file is damaged",
        ),
        Err(NotesError::Storage) => failure(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Notes could not be read or saved",
        ),
    }
}

fn valid_revision(revision: &str) -> bool {
    revision.len() == 64
        && revision
            .bytes()
            .all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c))
}

pub(crate) async fn view(
    State(shared): State<Arc<Shared>>,
    Path(revision): Path<String>,
) -> Response {
    view_notes(shared, revision, read).await
}

async fn view_notes<T: Serialize + Send + 'static>(
    shared: Arc<Shared>,
    revision: String,
    reader: fn(&FsPath, &str) -> Result<T, NotesError>,
) -> Response {
    if !valid_revision(&revision) {
        return failure(StatusCode::UNPROCESSABLE_ENTITY, "Invalid rig revision");
    }
    let presets = shared.config.preset_dir.clone();
    let guard = shared.library_access.clone().read_owned().await;
    let result = tokio::task::spawn_blocking(move || {
        let _guard = guard;
        reader(&presets, &revision)
    })
    .await
    .unwrap_or(Err(NotesError::Storage));
    respond(result)
}

pub(crate) async fn update(
    State(shared): State<Arc<Shared>>,
    Path(revision): Path<String>,
    body: Result<Json<CanvasNotesUpdate>, JsonRejection>,
) -> Response {
    update_notes(shared, revision, body, write).await
}

async fn update_notes<T: Serialize + Send + 'static, U: Send + 'static>(
    shared: Arc<Shared>,
    revision: String,
    body: Result<Json<U>, JsonRejection>,
    writer: fn(&FsPath, &str, U) -> Result<T, NotesError>,
) -> Response {
    if let Some(reason) = shared.protect.refuse(false) {
        return crate::protect::locked(reason);
    }
    if !valid_revision(&revision) {
        return failure(StatusCode::UNPROCESSABLE_ENTITY, "Invalid rig revision");
    }
    let Ok(Json(request)) = body else {
        return failure(StatusCode::BAD_REQUEST, "Send the notes and their revision");
    };
    let presets = shared.config.preset_dir.clone();
    // One writer at a time, alongside other library changes.
    let guard = shared.library_access.clone().write_owned().await;
    let result = tokio::task::spawn_blocking(move || {
        let _guard = guard;
        writer(&presets, &revision, request)
    })
    .await
    .unwrap_or(Err(NotesError::Storage));
    respond(result)
}

pub mod scenes;

#[cfg(test)]
mod tests {
    use super::*;

    fn note(id: &str, text: &str) -> CanvasNote {
        CanvasNote {
            id: id.into(),
            text: text.into(),
            tone: NoteTone::Paper,
            x: 40.0,
            y: -150.0,
            w: None,
            h: None,
            perform: false,
            fixed: false,
        }
    }

    #[test]
    fn accepts_lyrics_with_chords_and_rejects_oversized_sets() {
        let song = "G     D\nWalking down to the water\n".repeat(500);
        assert!(song.chars().count() < MAX_NOTE_CHARS);
        assert_eq!(check(&[note("a", &song)]), Ok(()));
        assert!(check(&[note("a", &"x".repeat(MAX_NOTE_CHARS + 1))]).is_err());
        let many: Vec<_> = (0..=MAX_NOTES)
            .map(|i| note(&format!("n{i}"), "hi"))
            .collect();
        assert!(check(&many).is_err());
        let heavy: Vec<_> = (0..14)
            .map(|i| note(&format!("n{i}"), &"x".repeat(MAX_NOTE_CHARS)))
            .collect();
        assert!(check(&heavy).is_err());
    }

    #[test]
    fn rejects_duplicate_or_unsafe_ids_and_bad_places() {
        assert!(check(&[note("a", "one"), note("a", "two")]).is_err());
        assert!(check(&[note("../x", "one")]).is_err());
        let mut far = note("a", "one");
        far.x = f64::NAN;
        assert!(check(&[far]).is_err());
        let mut tiny = note("a", "one");
        tiny.w = Some(20.0);
        assert!(check(&[tiny]).is_err());
    }

    #[test]
    fn saves_with_a_revision_check_and_removes_an_empty_set() {
        let dir = std::env::temp_dir().join(format!("oxidal-notes-{}", next_revision()));
        let path = dir.join("p.json");
        fs::create_dir_all(&dir).unwrap();
        let empty = load(&path).unwrap();
        assert_eq!(empty.revision, "");
        let saved = CanvasNotes {
            revision: "r1".into(),
            notes: vec![note("a", "**Bridge:** back off")],
        };
        write_atomic(&path, &serde_json::to_vec(&saved).unwrap()).unwrap();
        assert_eq!(load(&path).unwrap(), saved);
        fs::write(&path, b"{not json").unwrap();
        assert_eq!(load(&path), Err(NotesError::Damaged));
        fs::remove_dir_all(dir).unwrap();
    }
}
