// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! What the library lists show of files that never change after they are saved.
//! Reading and checking every saved preset for every list takes seconds on a
//! Raspberry Pi. Lists only: opening or playing a preset always checks its files.
use crate::Result;
use serde::{Serialize, de::DeserializeOwned};
use std::{
    cell::Cell,
    collections::BTreeMap,
    fs,
    path::{Path, PathBuf},
    sync::{Mutex, PoisonError},
};

/// Size and time of a file. A file whose stamp differs is read again.
pub type Stamp = (u64, u128);

pub fn stamp(path: &Path) -> Result<Stamp> {
    let metadata = fs::symlink_metadata(path)?;
    if !metadata.is_file() {
        return Err(crate::Error::Invalid("Stored file is not a regular file"));
    }
    Ok((metadata.len(), crate::store::modified(&metadata)))
}

type Known<T> = BTreeMap<String, (Vec<Stamp>, T)>;

#[derive(Debug)]
pub struct Remembered<T>(Mutex<BTreeMap<PathBuf, Known<T>>>);

impl<T: Clone> Default for Remembered<T> {
    fn default() -> Self {
        Self::new()
    }
}

impl<T: Clone> Remembered<T> {
    pub const fn new() -> Self {
        Self(Mutex::new(BTreeMap::new()))
    }
    /// One value for each id, in order. `read` runs only for an id that is new
    /// or whose files changed. A second caller waits for the first, so the
    /// same files are not read twice at once. Ids no longer listed are dropped.
    pub fn list(
        &self,
        folder: &Path,
        ids: &[String],
        stamps: impl Fn(&str) -> Result<Vec<Stamp>>,
        read: impl Fn(&str) -> Result<T>,
    ) -> Result<Vec<T>> {
        let mut folders = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        let known = folders.entry(folder.to_owned()).or_default();
        let mut values = Vec::with_capacity(ids.len());
        for id in ids {
            // Taken before reading: a file replaced meanwhile is read again next time.
            let now = stamps(id)?;
            let value = match known.get(id) {
                Some((then, value)) if *then == now => value.clone(),
                _ => {
                    known.remove(id);
                    let value = read(id)?;
                    known.insert(id.clone(), (now, value.clone()));
                    value
                }
            };
            values.push(value);
        }
        if known.len() > ids.len() {
            let listed: std::collections::BTreeSet<_> = ids.iter().collect();
            known.retain(|id, _| listed.contains(id));
        }
        Ok(values)
    }
}

impl<T: Clone + Serialize + DeserializeOwned> Remembered<T> {
    /// Like `list`, and also kept in the hidden `file` of the folder, so a
    /// library of thousands is not read again after every start. The file is
    /// only a shortcut: without it, everything is read once more.
    pub fn list_kept(
        &self,
        folder: &Path,
        file: &str,
        ids: &[String],
        stamps: impl Fn(&str) -> Result<Vec<Stamp>>,
        read: impl Fn(&str) -> Result<T>,
    ) -> Result<Vec<T>> {
        let path = folder.join(file);
        {
            let mut folders = self.0.lock().unwrap_or_else(PoisonError::into_inner);
            folders.entry(folder.to_owned()).or_insert_with(|| {
                fs::read(&path)
                    .ok()
                    .and_then(|bytes| serde_json::from_slice(&bytes).ok())
                    .unwrap_or_default()
            });
        }
        let new = Cell::new(false);
        let values = self.list(folder, ids, stamps, |id| {
            new.set(true);
            read(id)
        })?;
        if new.get() {
            let folders = self.0.lock().unwrap_or_else(PoisonError::into_inner);
            if let Some(Ok(bytes)) = folders.get(folder).map(serde_json::to_vec) {
                let temporary = folder.join(format!("{file}.{}.tmp", std::process::id()));
                if fs::write(&temporary, bytes).is_err() || fs::rename(&temporary, path).is_err() {
                    let _ = fs::remove_file(temporary);
                }
            }
        }
        Ok(values)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;

    #[test]
    fn reads_a_file_once_until_it_changes_and_forgets_removed_ones() {
        let folder = std::env::temp_dir().join(format!("oxidal-remembered-{}", std::process::id()));
        fs::create_dir_all(&folder).unwrap();
        for (name, text) in [("a", "one"), ("b", "two")] {
            fs::write(folder.join(name), text).unwrap();
        }
        let remembered = Remembered::new();
        let reads = RefCell::new(Vec::new());
        let list = |ids: &[&str]| {
            reads.borrow_mut().clear();
            let ids: Vec<String> = ids.iter().map(|id| (*id).into()).collect();
            let values = remembered.list(
                &folder,
                &ids,
                |id| Ok(vec![stamp(&folder.join(id))?]),
                |id| {
                    reads.borrow_mut().push(id.to_owned());
                    Ok(fs::read_to_string(folder.join(id))?)
                },
            );
            (values.ok(), reads.borrow().join(" "))
        };
        let both = Some(vec!["one".to_owned(), "two".to_owned()]);
        assert_eq!(list(&["a", "b"]), (both.clone(), "a b".into()));
        assert_eq!(list(&["a", "b"]), (both, String::new()));
        fs::write(folder.join("b"), "three").unwrap();
        assert_eq!(
            list(&["a", "b"]),
            (Some(vec!["one".into(), "three".into()]), "b".into())
        );
        assert_eq!(list(&["a"]), (Some(vec!["one".into()]), String::new()));
        assert_eq!(list(&["b"]), (Some(vec!["three".into()]), "b".into()));
        fs::remove_file(folder.join("b")).unwrap();
        assert_eq!(list(&["b"]), (None, String::new()));
        fs::remove_dir_all(folder).unwrap();
    }

    #[test]
    fn a_kept_list_survives_a_restart_and_a_damaged_file() {
        let folder = std::env::temp_dir().join(format!("oxidal-kept-{}", std::process::id()));
        fs::create_dir_all(&folder).unwrap();
        fs::write(folder.join("a"), "one").unwrap();
        // A new value stands for a new start of Oxidal.
        let reads_after_start = |ids: &[String]| {
            let reads = Cell::new(0);
            let values = Remembered::new().list_kept(
                &folder,
                ".kept.json",
                ids,
                |id| Ok(vec![stamp(&folder.join(id))?]),
                |id| {
                    reads.set(reads.get() + 1);
                    Ok(fs::read_to_string(folder.join(id))?)
                },
            );
            (values.unwrap(), reads.get())
        };
        let a = ["a".to_owned()];
        assert_eq!(reads_after_start(&a), (vec!["one".to_owned()], 1));
        assert_eq!(reads_after_start(&a), (vec!["one".to_owned()], 0));
        fs::write(folder.join("a"), "longer").unwrap();
        assert_eq!(reads_after_start(&a), (vec!["longer".to_owned()], 1));
        fs::write(folder.join(".kept.json"), "{broken").unwrap();
        assert_eq!(reads_after_start(&a), (vec!["longer".to_owned()], 1));
        assert_eq!(reads_after_start(&[]), (vec![], 0));
        fs::remove_dir_all(folder).unwrap();
    }
}
