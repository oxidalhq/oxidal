// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Keep-ready membership moves in the same transaction as a rig's default content.
use super::{CatalogStore, Error, LibraryKind, Preferences, Result};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, BTreeSet},
    fs,
};

/// Slot bindings use id across edits and reordering. Readiness belongs to the worker.
/// @see docs/library.md#gapless-preset-switching
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct BankEntry {
    pub id: String,
    pub revision: String,
    #[serde(default)]
    pub pinned: bool,
    #[serde(default)]
    pub scene: Option<String>,
    #[serde(default)]
    pub fade_ms: Option<u16>,
}

impl BankEntry {
    fn new(id: String, revision: String) -> Self {
        Self {
            id,
            revision,
            pinned: false,
            scene: None,
            fade_ms: None,
        }
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct KeepReady {
    pub revisions: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub entries: Vec<BankEntry>,
}

impl KeepReady {
    fn checked(mut self) -> Result<Self> {
        if self.entries.is_empty() {
            let mut seen = BTreeSet::new();
            self.revisions.retain(|r| seen.insert(r.clone()));
        }
        let mut unique = BTreeSet::new();
        for revision in &self.revisions {
            LibraryKind::Rig.key(revision)?;
            if !unique.insert(revision) {
                return Err(Error::Invalid("Duplicate bank revision"));
            }
        }
        if self.entries.is_empty() {
            // Old installations stored only revisions. Use stable IDs even on a read-only open.
            self.entries = self
                .revisions
                .iter()
                .map(|r| BankEntry::new(r.clone(), r.clone()))
                .collect();
        }
        let mut ids = BTreeSet::new();
        if self.entries.len() != self.revisions.len()
            || self.entries.iter().zip(&self.revisions).any(|(e, r)| {
                &e.revision != r
                    || LibraryKind::Rig.key(&e.id).is_err()
                    || !ids.insert(&e.id)
                    || e.scene.as_ref().is_some_and(|s| {
                        s.is_empty() || s.len() > 256 || s.chars().any(char::is_control)
                    })
                    || e.fade_ms.is_some_and(|ms| !(1..=250).contains(&ms))
            })
        {
            return Err(Error::Invalid("Invalid Gapless Bank entry"));
        }
        Ok(self)
    }
}

impl CatalogStore {
    pub fn keep_ready(&self) -> Result<KeepReady> {
        if let Some(current) = &self.preferences.keep_ready {
            return current.clone().checked();
        }
        let path = self.root.join("keep-ready.json");
        match fs::symlink_metadata(&path) {
            Ok(m) if m.is_file() && m.len() <= 4096 => {
                serde_json::from_slice::<KeepReady>(&fs::read(path)?)
                    .map_err(|_| Error::Invalid("Invalid saved Keep ready list"))?
                    .checked()
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(KeepReady::default()),
            Err(e) => Err(e.into()),
            _ => Err(Error::Invalid("Invalid saved Keep ready list")),
        }
    }
    pub fn set_keep_ready(&mut self, request: KeepReady) -> Result<KeepReady> {
        let legacy = request.entries.is_empty();
        let mut next = request.checked()?;
        let mut candidate = self.preferences.clone();
        let old = self
            .keep_ready()?
            .entries
            .into_iter()
            .map(|e| (e.revision.clone(), e))
            .collect::<BTreeMap<_, _>>();
        for entry in &mut next.entries {
            if let Some(previous) = old.get(&entry.revision) {
                if legacy {
                    *entry = previous.clone();
                } else if previous.id != entry.id {
                    return Err(Error::Invalid("Bank entry changed. Reload the bank."));
                }
            } else if legacy {
                // A deleted MIDI target must not come back when the same revision is added again.
                candidate.bank_sequence = candidate
                    .bank_sequence
                    .checked_add(1)
                    .ok_or(Error::Invalid("Bank identifier exhausted"))?;
                entry.id = format!(
                    "{:x}",
                    Sha256::digest(format!(
                        "bank:{}:{}",
                        candidate.bank_sequence, entry.revision
                    ))
                );
            } else {
                return Err(Error::Invalid("Bank entry missing. Reload the bank."));
            }
        }
        candidate.keep_ready = Some(next.clone());
        self.persist(candidate)?;
        Ok(next)
    }
    pub(super) fn move_keep_ready(
        &self,
        candidate: &mut Preferences,
        old: &str,
        new: &str,
    ) -> Result<()> {
        if let (Some(old), Some(new)) = (old.strip_prefix("rig:"), new.strip_prefix("rig:")) {
            let mut current = self.keep_ready()?;
            if current.revisions.iter().any(|r| r == old) {
                let mut seen = BTreeSet::new();
                for entry in &mut current.entries {
                    if entry.revision == old {
                        new.clone_into(&mut entry.revision);
                    }
                }
                current.entries.retain(|e| seen.insert(e.revision.clone()));
                current.revisions = current.entries.iter().map(|e| e.revision.clone()).collect();
                candidate.keep_ready = Some(current.checked()?);
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn selection(count: usize) -> KeepReady {
        KeepReady {
            revisions: (0..count).map(|n| format!("{n:064x}")).collect(),
            entries: vec![],
        }
    }

    #[test]
    fn arbitrary_membership_preserves_bindings_and_refuses_stale_edits() {
        let path = std::env::temp_dir().join(format!(
            "oxidal-bank-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        for size in [0, 1, 4, 5, 24, 500] {
            let mut store = CatalogStore::open(path.clone()).unwrap();
            let bank = store.set_keep_ready(selection(size)).unwrap();
            assert_eq!(bank.entries.len(), size);
            assert_eq!(
                CatalogStore::open(path.clone())
                    .unwrap()
                    .keep_ready()
                    .unwrap()
                    .entries,
                bank.entries
            );
        }
        let mut store = CatalogStore::open(path.clone()).unwrap();
        let mut customized = store.keep_ready().unwrap();
        customized.entries[4].pinned = true;
        customized.entries[4].fade_ms = Some(25);
        customized.entries[4].scene = Some("lead".into());
        store.set_keep_ready(customized.clone()).unwrap();
        let mut reordered = selection(500);
        reordered.revisions.swap(0, 4);
        let revised = store.set_keep_ready(reordered).unwrap();
        assert_eq!(customized.entries[4], revised.entries[0]);
        let mut invalid = revised.clone();
        invalid.entries[0].fade_ms = Some(251);
        assert!(store.set_keep_ready(invalid).is_err());
        assert_eq!(store.keep_ready().unwrap().entries, revised.entries);
        store.set_keep_ready(selection(4)).unwrap();
        let fresh = store.set_keep_ready(selection(500)).unwrap();
        assert_ne!(fresh.entries[4].id, customized.entries[4].id);
        assert!(store.set_keep_ready(customized).is_err());
        fs::remove_dir_all(path).unwrap();
    }
}
