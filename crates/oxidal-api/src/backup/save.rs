// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Saving the library as one file while Oxidal keeps playing.
//!
//! The library is held still only while the list is made. Settings are read
//! then. Presets, captures and recordings are never rewritten, so each gets a
//! second name (a hard link) in a private folder and is sent from there: a
//! preset deleted during the download is still in the backup.
//! @see docs/library.md#library-backup
use super::{
    contents::{self, Belongs, CHECKSUMS, Kind, Layout, MANIFEST},
    tar,
};
use crate::{Shared, failure, media, sheets};
use axum::{
    body::{Body, Bytes},
    extract::{Path, Query, State, rejection::QueryRejection},
    http::{StatusCode, header},
    response::{IntoResponse, Response},
};
use oxidal_presets::{BundleStore, CatalogStore, LibraryKind};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeSet,
    fs,
    io::{self, Read},
    path::PathBuf,
    sync::Arc,
};
use tokio::sync::{OwnedSemaphorePermit, mpsc};

/// Prefix of the private folders that hold the second names.
const SAVING: &str = ".saving-";
const PIECE: usize = 256 * 1024;
pub(super) const FORMAT: u32 = 2;
pub(super) const CONTENT: &str = "Oxidal library backup";

/// What a backup would hold now.
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct BackupSizes {
    /// About how large the file is without recordings.
    pub library_bytes: u64,
    /// About how much recordings, stems and mixes add.
    pub recordings_bytes: u64,
    /// Recordings: backing tracks, dry guitars and reamps.
    pub recordings: usize,
    /// False when the media storage cannot be read, so recordings and chord
    /// sheets are not saved.
    pub media: bool,
}

#[derive(Debug, Default, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Choice {
    #[serde(default)]
    recordings: bool,
}

/// `manifest.json`, the first file of a backup.
#[derive(Debug, Serialize, Deserialize)]
pub(super) struct Manifest {
    pub format: u32,
    pub content: String,
    #[serde(default)]
    pub version: Option<String>,
    #[serde(default)]
    pub created_at: Option<String>,
    #[serde(default)]
    pub recordings: bool,
    /// For someone who opens the file by hand: what is in it and what is not.
    #[serde(default)]
    pub includes: Vec<String>,
    #[serde(default)]
    pub excludes: Vec<String>,
}

#[derive(Debug, Serialize, Deserialize)]
pub(super) struct Checksum {
    pub path: String,
    pub bytes: u64,
    pub sha256: String,
}
/// `checksums.json`, the last file of a backup.
#[derive(Debug, Serialize, Deserialize)]
pub(super) struct Checksums {
    pub files: Vec<Checksum>,
}

enum Source {
    Bytes(Vec<u8>),
    File(PathBuf),
}
struct Row {
    name: String,
    size: u64,
    source: Source,
}

/// Removes the second names when the download ends, however it ends.
struct Folders(Vec<PathBuf>);
impl Drop for Folders {
    fn drop(&mut self) {
        for folder in &self.0 {
            let _ = fs::remove_dir_all(folder);
        }
    }
}

struct Prepared {
    rows: Vec<Row>,
    total: u64,
    _folders: Folders,
}

/// Clears what a power cut during a download left behind.
pub(super) fn clear_leftovers(layout: &Layout) {
    for root in [Some(&layout.presets), layout.media.as_ref()]
        .into_iter()
        .flatten()
    {
        let Ok(entries) = fs::read_dir(root) else {
            continue;
        };
        for entry in entries.flatten() {
            if entry.file_name().to_string_lossy().starts_with(SAVING) {
                let _ = fs::remove_dir_all(entry.path());
            }
        }
    }
}

fn manifest(sheets: bool, mappings: bool, recordings: bool) -> Vec<u8> {
    let includes = [
        ("presets", true),
        (contents::MAPPINGS, mappings),
        (sheets::FILE_NAME, sheets),
        ("media", recordings),
    ];
    serde_json::to_vec_pretty(&Manifest {
        format: FORMAT,
        content: CONTENT.into(),
        version: Some(env!("CARGO_PKG_VERSION").into()),
        created_at: Some(media::now_iso()),
        recordings,
        includes: includes
            .into_iter()
            .filter(|(_, saved)| *saved)
            .map(|(name, _)| name.to_owned())
            .collect(),
        excludes: [
            "TONE3000 sign-in",
            "assistant names and keys",
            "control audit",
            "monitor history",
        ]
        .map(String::from)
        .into(),
    })
    .expect("manifest serializes")
}

fn checksums(files: Vec<Checksum>) -> Vec<u8> {
    serde_json::to_vec(&Checksums { files }).expect("checksums serialize")
}

fn total(rows: &[Row]) -> u64 {
    // Every checksum has the same length, so the list's size is known now.
    let list = checksums(
        rows.iter()
            .map(|row| Checksum {
                path: row.name.clone(),
                bytes: row.size,
                sha256: "0".repeat(64),
            })
            .collect(),
    );
    rows.iter()
        .map(|row| tar::stored_size(&row.name, row.size))
        .sum::<u64>()
        + tar::stored_size(CHECKSUMS, list.len() as u64)
        + tar::END.len() as u64
}

/// What the player chose to save.
#[derive(Debug, Clone)]
enum Chosen {
    Library {
        recordings: bool,
    },
    /// One preset made in Oxidal, with the captures and IRs kept inside it.
    Preset {
        revision: String,
        /// The preset's own identity, which its notes are kept under.
        id: String,
        /// The name shown in Library, when the player changed it.
        label: Option<String>,
    },
}

impl Chosen {
    fn holds(&self, name: &str) -> bool {
        match self {
            Self::Library { .. } => true,
            Self::Preset { revision, id, .. } => {
                name.strip_prefix("presets/bundles/")
                    .and_then(|rest| rest.strip_prefix(revision.as_str()))
                    .is_some_and(|rest| rest.starts_with('/'))
                    || name
                        .strip_prefix("presets/canvas-notes/")
                        .and_then(|rest| rest.strip_prefix(id.as_str()))
                        .is_some_and(|rest| matches!(rest, ".json" | ".scenes.json"))
            }
        }
    }
}

/// The caller holds the library still. A file on another disk, or a disk that
/// has no hard links, is read from its own place instead.
fn prepare(layout: &Layout, sheets: Option<Vec<u8>>, chosen: &Chosen) -> io::Result<Prepared> {
    let whole = matches!(chosen, Chosen::Library { .. });
    let recordings = matches!(chosen, Chosen::Library { recordings: true });
    let id = media::new_id();
    let mut folders = Folders(Vec::new());
    let mut second_name = |root: &PathBuf, n: usize, file: &PathBuf| -> io::Result<PathBuf> {
        let folder = root.join(format!("{SAVING}{id}"));
        if !folders.0.contains(&folder) {
            media::create_private_dir(&folder)?;
            folders.0.push(folder.clone());
        }
        let path = folder.join(n.to_string());
        match fs::hard_link(file, &path) {
            Ok(()) => Ok(path),
            Err(e) if e.kind() == io::ErrorKind::NotFound => Err(e),
            Err(_) => Ok(file.clone()),
        }
    };
    let bytes = |name: &str, bytes: Vec<u8>| Row {
        name: name.into(),
        size: bytes.len() as u64,
        source: Source::Bytes(bytes),
    };
    let mut rows = vec![bytes(
        MANIFEST,
        manifest(
            sheets.is_some(),
            whole && layout.mappings.is_file(),
            recordings,
        ),
    )];
    if let Some(sheets) = sheets {
        rows.push(bytes(sheets::FILE_NAME, sheets));
    }
    if let Chosen::Preset {
        revision,
        label: Some(label),
        ..
    } = chosen
    {
        let labels = serde_json::json!({
            "labels": {(format!("rig:{revision}")): label}, "archived": [], "order": []
        });
        rows.push(bytes(
            "presets/library.json",
            labels.to_string().into_bytes(),
        ));
    }
    for (n, (name, path, _)) in layout.files(recordings)?.into_iter().enumerate() {
        if !chosen.holds(&name) {
            continue;
        }
        if contents::belongs(&name) == Belongs::Settings {
            rows.push(bytes(&name, fs::read(path)?));
            continue;
        }
        let root = if name.starts_with("media/") {
            layout.media.as_ref().expect("media files need its folder")
        } else {
            &layout.presets
        };
        let path = match second_name(root, n, &path) {
            Ok(path) => path,
            // Pictures come and go while presets are browsed.
            Err(e) if e.kind() == io::ErrorKind::NotFound => continue,
            Err(e) => return Err(e),
        };
        rows.push(Row {
            name,
            // Measured on the second name: a title changed since the list was
            // made replaces the file, and the second name keeps the old one.
            size: fs::metadata(&path)?.len(),
            source: Source::File(path),
        });
    }
    Ok(Prepared {
        total: total(&rows),
        rows,
        _folders: folders,
    })
}

type Sender = mpsc::Sender<io::Result<Bytes>>;

fn send(to: &Sender, bytes: impl Into<Bytes>) -> io::Result<()> {
    to.blocking_send(Ok(bytes.into()))
        .map_err(|_| io::Error::other("The download was closed"))
}

/// Writes the archive. Runs on a blocking thread and waits for the network.
fn write(prepared: &Prepared, to: &Sender) -> io::Result<()> {
    let mut sums = Vec::with_capacity(prepared.rows.len());
    for row in &prepared.rows {
        send(to, tar::header(&row.name, row.size))?;
        let sha256 = match &row.source {
            Source::Bytes(bytes) => {
                send(to, bytes.clone())?;
                Sha256::digest(bytes)
            }
            Source::File(path) => {
                let mut file = fs::File::open(path)?.take(row.size);
                let mut hash = Sha256::new();
                let mut left = row.size;
                while left > 0 {
                    let mut piece = vec![0; PIECE.min(left as usize)];
                    let length = file.read(&mut piece)?;
                    if length == 0 {
                        return Err(io::Error::other("A saved file changed its size"));
                    }
                    piece.truncate(length);
                    hash.update(&piece);
                    left -= length as u64;
                    send(to, piece)?;
                }
                hash.finalize()
            }
        };
        send(to, vec![0; tar::padding(row.size)])?;
        sums.push(Checksum {
            path: row.name.clone(),
            bytes: row.size,
            sha256: format!("{sha256:x}"),
        });
    }
    let list = checksums(sums);
    let size = list.len() as u64;
    send(to, tar::header(CHECKSUMS, size))?;
    send(to, list)?;
    send(to, vec![0; tar::padding(size)])?;
    send(to, tar::END.to_vec())
}

fn unavailable(reason: &str) -> Response {
    failure(StatusCode::SERVICE_UNAVAILABLE, reason)
}

fn layout(shared: &Shared) -> Result<Layout, &'static str> {
    Layout::new(&shared.config, shared.media.is_ok())
}

pub(crate) async fn sizes(State(shared): State<Arc<Shared>>) -> Response {
    let layout = match layout(&shared) {
        Ok(layout) => layout,
        Err(reason) => return unavailable(reason),
    };
    let access = shared.library_access.clone().read_owned().await;
    let work = tokio::task::spawn_blocking(move || -> io::Result<BackupSizes> {
        let _access = access;
        let (mut library_bytes, mut recordings_bytes) = (tar::END.len() as u64, 0);
        let mut recordings = BTreeSet::new();
        // The list of checksums adds about this much for each file.
        const CHECKSUM: u64 = 110;
        for (name, _, size) in layout.files(true)? {
            let stored = tar::stored_size(&name, size) + CHECKSUM + name.len() as u64;
            if name.starts_with("media/") {
                recordings_bytes += stored;
            } else {
                library_bytes += stored;
            }
            if let Belongs::To {
                kind: Kind::Recording,
                root,
            } = contents::belongs(&name)
            {
                recordings.insert(root.to_owned());
            }
        }
        Ok(BackupSizes {
            library_bytes,
            recordings_bytes,
            recordings: recordings.len(),
            media: layout.media.is_some(),
        })
    });
    match work.await {
        Ok(Ok(sizes)) => crate::media_api::no_store(StatusCode::OK, sizes),
        _ => unavailable("The library could not be measured"),
    }
}

pub(crate) async fn library(
    State(shared): State<Arc<Shared>>,
    choice: Result<Query<Choice>, QueryRejection>,
) -> Response {
    let Ok(Query(choice)) = choice else {
        return failure(StatusCode::BAD_REQUEST, "Choose recordings=true or false");
    };
    let Ok(permit) = shared.backup_work.clone().try_acquire_owned() else {
        return failure(StatusCode::CONFLICT, super::BUSY);
    };
    let layout = match layout(&shared) {
        Ok(layout) => layout,
        Err(reason) => return unavailable(reason),
    };
    if shared.media.is_err() && (choice.recordings || shared.config.media_dir.is_some()) {
        return unavailable(
            "Recordings and chord sheets cannot be read now, so a backup would miss them",
        );
    }
    let store = shared.media.as_ref().ok().cloned();
    let day = media::now_iso();
    let file = format!("oxidal-backup-{}", &day[..10]);
    download(&shared, permit, file, move || {
        let sheets = match &store {
            Some(store) => sheets::backup_snapshot(store)?,
            None => None,
        };
        let recordings = choice.recordings;
        prepare(&layout, sheets, &Chosen::Library { recordings }).map_err(unread)
    })
    .await
}

/// One preset made in Oxidal, as a small backup that any Oxidal can load.
pub(crate) async fn preset(
    State(shared): State<Arc<Shared>>,
    Path(revision): Path<String>,
) -> Response {
    let Ok(permit) = shared.backup_work.clone().try_acquire_owned() else {
        return failure(StatusCode::CONFLICT, super::BUSY);
    };
    let layout = match layout(&shared) {
        Ok(layout) => layout,
        Err(reason) => return unavailable(reason),
    };
    let bundles = BundleStore::new(layout.presets.join("bundles"));
    let Ok(manifest) = bundles.manifest(&revision) else {
        return failure(StatusCode::NOT_FOUND, "This preset is no longer here");
    };
    let label = CatalogStore::open(layout.presets.clone())
        .and_then(|catalog| {
            catalog
                .label(LibraryKind::Rig, &revision, &manifest.name)
                .map(str::to_owned)
        })
        .ok()
        .filter(|label| *label != manifest.name);
    let file = file_name(label.as_deref().unwrap_or(&manifest.name));
    let chosen = Chosen::Preset {
        revision,
        id: manifest.id,
        label,
    };
    download(&shared, permit, file, move || {
        prepare(&layout, None, &chosen).map_err(unread)
    })
    .await
}

/// A preset's name as a file name that every system accepts.
pub(crate) fn file_name(name: &str) -> String {
    let words: String = name
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { ' ' })
        .collect();
    let name = words.split_whitespace().collect::<Vec<_>>().join("-");
    if name.is_empty() {
        "oxidal-preset".into()
    } else {
        name.chars().take(80).collect()
    }
}

fn unread(error: io::Error) -> Box<Response> {
    Box::new(if error.kind() == io::ErrorKind::StorageFull {
        failure(
            StatusCode::INSUFFICIENT_STORAGE,
            "No space to prepare a backup. Delete something first",
        )
    } else {
        unavailable("The library could not be read")
    })
}

/// Makes the list while the library is held still, then sends the files. The
/// download itself holds nothing, so presets can be saved while it runs.
async fn download(
    shared: &Shared,
    permit: OwnedSemaphorePermit,
    file: String,
    list: impl FnOnce() -> Result<Prepared, Box<Response>> + Send + 'static,
) -> Response {
    // Wait for a preset that is being saved first.
    let Ok(bundles) = shared.bundle_work.clone().acquire_owned().await else {
        return unavailable("Oxidal is closing");
    };
    let access = shared.library_access.clone().write_owned().await;
    let prepared = tokio::task::spawn_blocking(move || {
        let _held = (bundles, access);
        list()
    })
    .await;
    let prepared = match prepared {
        Ok(Ok(prepared)) => prepared,
        Ok(Err(response)) => return *response,
        Err(_) => return unavailable("The library could not be read"),
    };
    let length = prepared.total;
    let (to, mut from) = mpsc::channel(4);
    tokio::task::spawn_blocking(move || {
        let _permit = permit;
        // The library is free again by now, so the playing sound goes first.
        if let Err(error) = crate::background::run(|| write(&prepared, &to)) {
            // An error ends the download early, so the browser reports it.
            let _ = to.blocking_send(Err(error));
        }
    });
    let stream = async_stream::stream! {
        while let Some(piece) = from.recv().await {
            yield piece;
        }
    };
    (
        [
            (header::CONTENT_TYPE, "application/x-tar".to_owned()),
            (header::CONTENT_LENGTH, length.to_string()),
            (
                header::CONTENT_DISPOSITION,
                format!("attachment; filename=\"{file}.tar\""),
            ),
            (header::CACHE_CONTROL, "no-store".to_owned()),
        ],
        Body::from_stream(stream),
    )
        .into_response()
}

#[cfg(test)]
pub(super) mod tests {
    use super::{super::tar::tests::Temporary, *};
    use std::fs::File;

    /// A backup file as the download would send it.
    pub(crate) fn save(layout: &Layout, sheets: Option<Vec<u8>>, recordings: bool) -> Vec<u8> {
        let prepared = prepare(layout, sheets, &Chosen::Library { recordings }).unwrap();
        let expected = prepared.total;
        let (to, mut from) = mpsc::channel(4);
        let writer = std::thread::spawn(move || write(&prepared, &to));
        let mut out = Vec::new();
        while let Some(piece) = from.blocking_recv() {
            out.extend_from_slice(&piece.unwrap());
        }
        writer.join().unwrap().unwrap();
        assert_eq!(out.len() as u64, expected, "the announced size is exact");
        out
    }
    pub(crate) fn unit(root: &Temporary) -> Layout {
        let (presets, media) = (root.0.join("presets"), root.0.join("media"));
        fs::create_dir_all(&presets).unwrap();
        fs::create_dir_all(media.join("assets")).unwrap();
        Layout {
            presets,
            media: Some(media),
            mappings: root.0.join("mappings.json"),
        }
    }
    fn put(layout: &Layout, name: &str, bytes: &[u8]) {
        let path = layout.live(name).unwrap();
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, bytes).unwrap();
    }

    #[test]
    fn a_backup_holds_the_library_and_nothing_private() {
        let root = Temporary::new("save");
        let unit = unit(&root);
        let (hash, id) = ("a".repeat(64), "01J00000000000000000000000");
        let capture = format!("presets/audition-models/{hash}/model.nam");
        let recording = format!("media/assets/{id}/original.wav");
        put(&unit, "presets/library.json", b"{}");
        put(&unit, &capture, b"capture");
        put(&unit, "presets/assistants.json", b"PRIVATE");
        put(&unit, "presets/accounts/tone3000-account.json", b"PRIVATE");
        put(&unit, &recording, b"RIFF");
        put(&unit, "mappings.json", b"{}");
        for recordings in [false, true] {
            let bytes = save(&unit, Some(b"{}".to_vec()), recordings);
            assert!(!bytes.windows(7).any(|w| w == b"PRIVATE"));
            let path = root.0.join("backup.tar");
            fs::write(&path, &bytes).unwrap();
            let found = tar::entries(&mut File::open(&path).unwrap()).unwrap();
            let names: Vec<_> = found.iter().map(|e| e.name.as_str()).collect();
            assert_eq!(names.first(), Some(&MANIFEST));
            assert_eq!(names.last(), Some(&CHECKSUMS));
            assert!(names.contains(&capture.as_str()));
            assert!(names.contains(&"chord-sheets.json"));
            assert!(names.contains(&"mappings.json"));
            assert_eq!(names.contains(&recording.as_str()), recordings);
        }
        let left = fs::read_dir(&unit.presets)
            .unwrap()
            .flatten()
            .filter(|e| e.file_name().to_string_lossy().starts_with(SAVING))
            .count();
        assert_eq!(left, 0, "the second names are removed");
    }

    #[test]
    fn a_preset_deleted_during_the_download_is_still_saved() {
        let root = Temporary::new("save-delete");
        let unit = unit(&root);
        let name = format!("presets/audition-models/{}/model.nam", "b".repeat(64));
        put(&unit, &name, &[5; 600_000]);
        let prepared = prepare(&unit, None, &Chosen::Library { recordings: false }).unwrap();
        fs::remove_file(unit.live(&name).unwrap()).unwrap();
        let (to, mut from) = mpsc::channel(4);
        let writer = std::thread::spawn(move || write(&prepared, &to));
        let mut length = 0;
        while let Some(piece) = from.blocking_recv() {
            length += piece.unwrap().len();
        }
        writer.join().unwrap().unwrap();
        assert!(length > 600_000);
    }

    #[test]
    fn a_closed_download_stops_the_writer() {
        let root = Temporary::new("save-closed");
        let unit = unit(&root);
        put(&unit, "presets/library.json", b"{}");
        let prepared = prepare(&unit, None, &Chosen::Library { recordings: false }).unwrap();
        let (to, from) = mpsc::channel(1);
        drop(from);
        assert!(write(&prepared, &to).is_err());
    }

    #[test]
    fn one_preset_is_saved_without_the_rest_of_the_library() {
        let root = Temporary::new("save-one");
        let unit = unit(&root);
        let (one, two) = ("a".repeat(64), "b".repeat(64));
        for revision in [&one, &two] {
            put(
                &unit,
                &format!("presets/bundles/{revision}/manifest.json"),
                b"{}",
            );
        }
        for note in ["lead", "lead-two"] {
            put(&unit, &format!("presets/canvas-notes/{note}.json"), b"{}");
        }
        put(
            &unit,
            "presets/library.json",
            b"{\"order\":[\"everything\"]}",
        );
        put(&unit, "mappings.json", b"{}");
        let chosen = Chosen::Preset {
            revision: one.clone(),
            id: "lead".into(),
            label: Some("Encore".into()),
        };
        let prepared = prepare(&unit, None, &chosen).unwrap();
        let names: Vec<_> = prepared.rows.iter().map(|row| row.name.clone()).collect();
        assert_eq!(names.len(), 4, "{names:?}");
        assert!(names.contains(&format!("presets/bundles/{one}/manifest.json")));
        assert!(names.contains(&"presets/canvas-notes/lead.json".to_owned()));
        let labels = prepared
            .rows
            .iter()
            .find(|r| r.name == "presets/library.json");
        let Source::Bytes(bytes) = &labels.unwrap().source else {
            panic!("the name is written for this file");
        };
        let labels: serde_json::Value = serde_json::from_slice(bytes).unwrap();
        assert_eq!(labels["labels"][format!("rig:{one}")], "Encore");
        assert_eq!(labels["order"], serde_json::json!([]));
    }

    #[test]
    fn file_names_are_plain() {
        assert_eq!(file_name("Été \"Lead\" / 2"), "t-Lead-2");
        assert_eq!(file_name("ギター"), "oxidal-preset");
    }
}
