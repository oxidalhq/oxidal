// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

use crate::{Error, Inspection, MAX_FILE_BYTES, Result, inspect};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use std::{
    collections::BTreeMap,
    fs::{self, File, OpenOptions},
    io::{Read, Write},
    path::PathBuf,
    sync::atomic::{AtomicU64, Ordering},
};

/// Imported TONE3000 presets the library holds. Preset packs ship a few hundred
/// files, and a file that bundles its captures is a few megabytes.
pub(crate) const MAX_ENTRIES: usize = 1024;
pub(crate) const MAX_LIBRARY_BYTES: u64 = 4 * 1024 * 1024 * 1024;
static NEXT_TEMP: AtomicU64 = AtomicU64::new(0);

/// What `list` remembers about one stored original.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
struct Remembered {
    size: u64,
    modified: u128,
    info: Inspection,
}
/// The hidden file beside the originals that holds their remembered details.
const DETAILS_FILE: &str = ".original-details.json";
pub(crate) fn modified(metadata: &fs::Metadata) -> u128 {
    metadata
        .modified()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map_or(0, |d| d.as_nanos())
}

#[derive(Debug, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Library {
    pub presets: Vec<Inspection>,
}

/// Single-daemon store. Serialize access, and call off the async/audio threads.
/// Each file is an immutable original addressed by its full SHA-256, never a user path.
#[derive(Debug)]
pub struct Store {
    root: PathBuf,
}
impl Store {
    pub fn new(root: PathBuf) -> Self {
        Self { root }
    }
    fn path(&self, id: &str) -> Result<PathBuf> {
        if id.len() != 64
            || !id
                .bytes()
                .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
        {
            return Err(Error::Invalid("Invalid preset identifier"));
        }
        Ok(self.root.join(format!("{id}.t3kpreset")))
    }
    /// Remembered details; a missing or unreadable file only means the
    /// originals are read again.
    fn details(&self) -> BTreeMap<String, Remembered> {
        fs::read(self.root.join(DETAILS_FILE))
            .ok()
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default()
    }
    /// Best effort: if the details cannot be written, the next listing reads
    /// the originals again.
    fn remember(&self, details: &BTreeMap<String, Remembered>) {
        let Ok(bytes) = serde_json::to_vec(details) else {
            return;
        };
        let temporary = self.root.join(format!(
            ".details-{}-{}.tmp",
            std::process::id(),
            NEXT_TEMP.fetch_add(1, Ordering::Relaxed)
        ));
        if fs::write(&temporary, bytes).is_err()
            || fs::rename(&temporary, self.root.join(DETAILS_FILE)).is_err()
        {
            let _ = fs::remove_file(&temporary);
        }
    }
    /// Stored originals and their total size, from file metadata alone.
    fn usage(&self) -> Result<(usize, u64)> {
        let entries = match fs::read_dir(&self.root) {
            Ok(entries) => entries,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok((0, 0)),
            Err(error) => return Err(error.into()),
        };
        let (mut count, mut size) = (0, 0u64);
        for entry in entries {
            let entry = entry?;
            if entry.path().extension().and_then(|s| s.to_str()) != Some("t3kpreset") {
                continue;
            }
            count += 1;
            size += entry.metadata()?.len();
        }
        Ok((count, size))
    }
    pub fn list(&self) -> Result<Library> {
        let entries = match fs::read_dir(&self.root) {
            Ok(entries) => entries,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                return Ok(Library {
                    presets: Vec::new(),
                });
            }
            Err(error) => return Err(error.into()),
        };
        // Originals never change, so their details are remembered by file size
        // and time. A file that is new or has changed on disk is read and
        // checked in full again; opening any original always checks it.
        let known = self.details();
        let mut remembered = BTreeMap::new();
        let mut presets = Vec::new();
        let mut size = 0u64;
        for entry in entries {
            let path = entry?.path();
            if path.extension().and_then(|s| s.to_str()) != Some("t3kpreset") {
                continue;
            }
            if presets.len() >= MAX_ENTRIES {
                return Err(Error::Invalid("Preset library entry limit exceeded"));
            }
            let id = path
                .file_stem()
                .and_then(|s| s.to_str())
                .ok_or(Error::Invalid("Invalid stored filename"))?;
            let metadata = fs::symlink_metadata(self.path(id)?)?;
            if !metadata.file_type().is_file() {
                return Err(Error::Invalid("Stored preset is not a regular file"));
            }
            let stamp = (metadata.len(), modified(&metadata));
            let info = match known.get(id) {
                Some(cached)
                    if (cached.size, cached.modified) == stamp && cached.info.sha256 == id =>
                {
                    // Worked out from the checksum, so details remembered
                    // before this mark existed stay correct.
                    let mut info = cached.info.clone();
                    info.factory = crate::native::is_tone3000_factory(id);
                    info
                }
                _ => inspect(&self.original(id)?)?,
            };
            size += metadata.len();
            if size > MAX_LIBRARY_BYTES {
                return Err(Error::Invalid("Preset library size limit exceeded"));
            }
            remembered.insert(
                id.to_owned(),
                Remembered {
                    size: stamp.0,
                    modified: stamp.1,
                    info: info.clone(),
                },
            );
            presets.push(info);
        }
        if remembered != known {
            self.remember(&remembered);
        }
        presets.sort_by(|a, b| a.name.cmp(&b.name).then(a.sha256.cmp(&b.sha256)));
        Ok(Library { presets })
    }
    pub fn original(&self, id: &str) -> Result<Vec<u8>> {
        let path = self.path(id)?;
        let metadata = fs::symlink_metadata(&path)?;
        if !metadata.file_type().is_file() {
            return Err(Error::Invalid("Stored preset is not a regular file"));
        }
        if metadata.len() > MAX_FILE_BYTES as u64 {
            return Err(Error::Invalid("Stored preset exceeds admission limit"));
        }
        let mut bytes = Vec::new();
        File::open(path)?
            .take(MAX_FILE_BYTES as u64 + 1)
            .read_to_end(&mut bytes)?;
        let info = inspect(&bytes)?;
        if info.sha256 != id {
            return Err(Error::Invalid("Stored preset integrity check failed"));
        }
        Ok(bytes)
    }
    pub fn import(&mut self, bytes: &[u8]) -> Result<Inspection> {
        let info = inspect(bytes)?;
        let path = self.path(&info.sha256)?;
        if path.try_exists()? {
            if self.original(&info.sha256)? != bytes {
                return Err(Error::Invalid("Stored preset integrity check failed"));
            }
            return Ok(info);
        }
        // Count stored files by their size on disk, without reading and checking
        // every original: a full library holds gigabytes.
        let (count, size) = self.usage()?;
        if count >= MAX_ENTRIES || size + bytes.len() as u64 > MAX_LIBRARY_BYTES {
            return Err(Error::Invalid("Preset library is full"));
        }
        fs::create_dir_all(&self.root)?;
        let temporary_path = self.root.join(format!(
            ".import-{}-{}.tmp",
            std::process::id(),
            NEXT_TEMP.fetch_add(1, Ordering::Relaxed)
        ));
        let mut output = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&temporary_path)?;
        let temporary = Temporary(temporary_path);
        output.write_all(bytes)?;
        output.sync_all()?;
        drop(output);
        // Atomic no-clobber publication on the same filesystem. A concurrent identical
        // import can win; verify it rather than replacing an existing original.
        match fs::hard_link(&temporary.0, &path) {
            Ok(()) => (),
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {
                if self.original(&info.sha256)? != bytes {
                    return Err(Error::Invalid("Stored preset integrity check failed"));
                }
            }
            Err(error) => return Err(error.into()),
        }
        // Remember the details now, so listing a large library does not read
        // every new original again.
        if let Ok(metadata) = fs::symlink_metadata(&path) {
            let mut details = self.details();
            details.insert(
                info.sha256.clone(),
                Remembered {
                    size: metadata.len(),
                    modified: modified(&metadata),
                    info: info.clone(),
                },
            );
            self.remember(&details);
        }
        Ok(info)
    }
}
#[derive(Debug)]
struct Temporary(PathBuf);
impl Drop for Temporary {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    const CURRENT: &[u8] = include_bytes!("../tests/fixtures/authored-current.t3kpreset");
    fn root() -> PathBuf {
        std::env::temp_dir().join(format!(
            "oxidal-store-{}-{}",
            std::process::id(),
            NEXT_TEMP.fetch_add(1, Ordering::Relaxed)
        ))
    }
    #[test]
    fn originals_are_immutable_deduplicated_and_survive_restart() {
        let root = root();
        let mut store = Store::new(root.clone());
        let info = store.import(CURRENT).unwrap();
        assert_eq!(store.import(CURRENT).unwrap(), info);
        assert_eq!(store.list().unwrap().presets.len(), 1);
        assert!(store.import(b"invalid").is_err());
        let reloaded = Store::new(root.clone());
        assert_eq!(reloaded.original(&info.sha256).unwrap(), CURRENT);
        assert_eq!(reloaded.list().unwrap().presets[0], info);
        assert!(reloaded.original("../escape").is_err());
        assert_eq!(
            fs::read_dir(&root)
                .unwrap()
                .filter(|e| e
                    .as_ref()
                    .unwrap()
                    .path()
                    .extension()
                    .is_some_and(|x| x == "t3kpreset"))
                .count(),
            1
        );
        fs::write(store.path(&info.sha256).unwrap(), b"corrupt").unwrap();
        assert!(store.original(&info.sha256).is_err());
        assert!(store.import(CURRENT).is_err());
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn usage_counts_stored_originals_without_reading_them() {
        let root = root();
        let mut store = Store::new(root.clone());
        assert_eq!(store.usage().unwrap(), (0, 0));
        store.import(CURRENT).unwrap();
        fs::write(root.join("notes.txt"), b"not a preset").unwrap();
        assert_eq!(store.usage().unwrap(), (1, CURRENT.len() as u64));
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn listing_remembers_details_and_reads_changed_files_again() {
        let root = root();
        let mut store = Store::new(root.clone());
        let info = store.import(CURRENT).unwrap();
        assert_eq!(store.list().unwrap().presets, vec![info.clone()]);
        assert!(root.join(DETAILS_FILE).is_file());
        // Remembered details are used while the file is unchanged.
        assert_eq!(store.list().unwrap().presets, vec![info.clone()]);
        // A damaged details file only means reading the originals again.
        fs::write(root.join(DETAILS_FILE), b"not json").unwrap();
        assert_eq!(store.list().unwrap().presets, vec![info.clone()]);
        // A changed original is read and checked again, not trusted.
        fs::write(store.path(&info.sha256).unwrap(), b"corrupt").unwrap();
        assert!(store.list().is_err());
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn failed_storage_does_not_report_import_success() {
        let root = root();
        fs::write(&root, b"not a directory").unwrap();
        assert!(Store::new(root.clone()).import(CURRENT).is_err());
        assert_eq!(fs::read(&root).unwrap(), b"not a directory");
        fs::remove_file(root).unwrap();
    }
    #[cfg(unix)]
    #[test]
    fn refuses_symlinked_payloads() {
        let root = root();
        fs::create_dir_all(&root).unwrap();
        let store = Store::new(root.clone());
        let original = root.join("outside");
        fs::write(&original, CURRENT).unwrap();
        let id = inspect(CURRENT).unwrap().sha256;
        std::os::unix::fs::symlink(original, store.path(&id).unwrap()).unwrap();
        assert!(store.original(&id).is_err());
        fs::remove_dir_all(root).unwrap();
    }
}
