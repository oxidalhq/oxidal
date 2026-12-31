// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Joining the set list, names and versions of a library backup to this unit's.
//! What this unit has always stays; the backup only adds.
//! @see docs/library.md#load-a-backup
use super::*;
use crate::LibraryReference;

/// What joining one settings file does.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub struct Joined {
    /// Entries that come over from the backup.
    pub added: usize,
    /// Entries both have with different content; this unit's version stays.
    pub kept: usize,
}

/// Adds the entries `ours` lacks. An entry both have stays as it is here.
pub fn join_entries<V: PartialEq + Clone>(
    ours: &mut BTreeMap<String, V>,
    theirs: &BTreeMap<String, V>,
) -> Joined {
    let mut joined = Joined::default();
    for (key, value) in theirs {
        match ours.get(key) {
            None => {
                ours.insert(key.clone(), value.clone());
                joined.added += 1;
            }
            Some(own) if own != value => joined.kept += 1,
            Some(_) => {}
        }
    }
    joined
}

/// Refuses more presets of one kind than its store holds. A store over its
/// limit can no longer be listed, so this is checked before anything moves.
pub fn check_room(kind: LibraryKind, count: usize, bytes: u64) -> Result<()> {
    let (most, most_bytes, message) = match kind {
        LibraryKind::Original => (
            crate::store::MAX_ENTRIES,
            crate::store::MAX_LIBRARY_BYTES,
            "Oxidal holds up to 1,024 TONE3000 presets and 4 GB of them",
        ),
        LibraryKind::Owned => (
            crate::owned::MAX_OWNED,
            crate::owned::MAX_OWNED_BYTES,
            "Oxidal holds up to 512 edited TONE3000 presets and 256 MB of them",
        ),
        LibraryKind::Graph => (
            crate::graph::MAX_GRAPHS,
            u64::MAX,
            "Oxidal holds up to 128 effect presets",
        ),
        LibraryKind::Rig => return Ok(()),
    };
    if count > most || bytes > most_bytes {
        return Err(Error::Invalid(message));
    }
    Ok(())
}

impl CatalogStore {
    /// Whether the player has not yet named, hidden, ordered or versioned
    /// anything on this unit. The plain inventory order does not count.
    pub fn unarranged(&self) -> bool {
        let p = &self.preferences;
        p.labels.is_empty()
            && p.archived.is_empty()
            && p.superseded.is_empty()
            && p.left_out.is_empty()
            && p.added.is_empty()
            && p.working.is_empty()
            && p.families.is_empty()
            && p.waiting.is_empty()
            && p.occurrences.as_ref().is_none_or(Vec::is_empty)
            && p.keep_ready.is_none()
            && !self.root.join("keep-ready.json").exists()
    }

    /// Joins `other`, the catalog of a backup. `arrived` are the presets that
    /// came with it and were not on this unit; `items` is this unit's
    /// inventory. Doing this twice changes nothing the second time. With
    /// `apply` off, only the result is worked out.
    pub fn join_backup(
        &mut self,
        other: &CatalogStore,
        arrived: &[LibraryReference],
        items: Vec<LibraryItem>,
        apply: bool,
    ) -> Result<Joined> {
        let arrived = arrived
            .iter()
            .map(|r| r.kind.key(&r.id))
            .collect::<Result<BTreeSet<_>>>()?;
        let (candidate, joined) = if self.unarranged() {
            self.take_whole(other, &arrived)?
        } else {
            self.append(other, &arrived, items)?
        };
        let size = serde_json::to_vec(&candidate).map_or(usize::MAX, |bytes| bytes.len());
        if size > 1024 * 1024 {
            return Err(Error::Invalid("Library preferences exceed storage limit"));
        }
        if apply {
            self.persist(candidate)?;
        }
        Ok(joined)
    }

    fn on_unit(&self, arrived: &BTreeSet<String>, kind: LibraryKind, id: &str) -> bool {
        let Ok(key) = kind.key(id) else {
            return false;
        };
        arrived.contains(&key) || self.payload(kind, id).exists()
    }

    /// Nothing was arranged here, so the backup's arrangement comes over as it
    /// is and this unit's own presets follow it.
    fn take_whole(
        &self,
        other: &CatalogStore,
        arrived: &BTreeSet<String>,
    ) -> Result<(Preferences, Joined)> {
        let mut candidate = other.preferences.clone();
        candidate.version_receipts.clear();
        candidate.starter_offered |= self.preferences.starter_offered;
        let theirs: BTreeSet<_> = candidate.order.iter().cloned().collect();
        let own = self
            .preferences
            .order
            .iter()
            .filter(|key| !theirs.contains(*key));
        candidate.order.extend(own.cloned());
        if let Some(dates) = &self.preferences.added_at {
            let all = candidate.added_at.get_or_insert_with(BTreeMap::new);
            for (key, date) in dates {
                all.entry(key.clone()).or_insert(*date);
            }
        }
        // A preset the backup could not deliver must not hold a loading place.
        let mut ready = other.keep_ready()?;
        ready
            .entries
            .retain(|e| self.on_unit(arrived, LibraryKind::Rig, &e.revision));
        ready.revisions = ready.entries.iter().map(|e| e.revision.clone()).collect();
        candidate.keep_ready = (!ready.entries.is_empty()).then_some(ready);
        let added = candidate.labels.len()
            + candidate.families.len()
            + candidate.waiting.len()
            + candidate.occurrences.as_ref().map_or(0, Vec::len)
            + theirs.len();
        Ok((candidate, Joined { added, kept: 0 }))
    }

    /// This unit is arranged already: only what belongs to the presets that
    /// arrived is added, after everything that is here.
    fn append(
        &self,
        other: &CatalogStore,
        arrived: &BTreeSet<String>,
        items: Vec<LibraryItem>,
    ) -> Result<(Preferences, Joined)> {
        let theirs = &other.preferences;
        let mut candidate = self.preferences.clone();
        let mut joined = Joined::default();
        for key in arrived {
            if let Some(label) = theirs.labels.get(key) {
                candidate
                    .labels
                    .entry(key.clone())
                    .or_insert_with(|| label.clone());
            }
            if let Some(source) = theirs.working.get(key) {
                candidate
                    .working
                    .entry(key.clone())
                    .or_insert_with(|| source.clone());
            }
            if let Some(date) = theirs.added_at.as_ref().and_then(|dates| dates.get(key)) {
                candidate
                    .added_at
                    .get_or_insert_with(BTreeMap::new)
                    .entry(key.clone())
                    .or_insert(*date);
            }
        }
        joined.kept += theirs
            .labels
            .iter()
            .filter(|(key, label)| {
                !arrived.contains(*key)
                    && self
                        .preferences
                        .labels
                        .get(*key)
                        .is_some_and(|own| own != *label)
            })
            .count();
        for (ours, theirs) in [
            (&mut candidate.archived, &theirs.archived),
            (&mut candidate.superseded, &theirs.superseded),
            (&mut candidate.left_out, &theirs.left_out),
            (&mut candidate.added, &theirs.added),
        ] {
            ours.extend(theirs.intersection(arrived).cloned());
        }
        self.append_versions(theirs, arrived, &mut candidate)?;
        self.append_set_entries(theirs, arrived, items, &mut candidate, &mut joined)?;
        for waiting in &theirs.waiting {
            if !candidate.waiting.iter().any(|w| w.sound == waiting.sound) {
                candidate.waiting.push(waiting.clone());
                joined.added += 1;
            }
        }
        let known: BTreeSet<_> = candidate.order.iter().cloned().collect();
        let new: Vec<_> = theirs
            .order
            .iter()
            .filter(|key| arrived.contains(*key) && !known.contains(*key))
            .cloned()
            .collect();
        joined.added += new.len();
        candidate.order.extend(new);
        if candidate.order.len() > 4096
            || candidate.labels.len() > 4096
            || candidate.families.len() > 4096
            || candidate.waiting.len() > 4096
            || candidate.occurrences.as_ref().map_or(0, Vec::len) > 4096
        {
            return Err(Error::Invalid("Library preferences exceed limit"));
        }
        Ok((candidate, joined))
    }

    /// Named versions come over when all their contents are on the unit and no
    /// preset here already uses one of them.
    fn append_versions(
        &self,
        theirs: &Preferences,
        arrived: &BTreeSet<String>,
        candidate: &mut Preferences,
    ) -> Result<()> {
        for (key, family) in &theirs.families {
            let taken = candidate.families.contains_key(key)
                || candidate.families.values().any(|own| {
                    own.kind == family.kind
                        && own
                            .versions
                            .iter()
                            .any(|v| family.versions.iter().any(|t| t.content == v.content))
                });
            let complete = family
                .versions
                .iter()
                .all(|v| self.on_unit(arrived, family.kind, &v.content));
            let arrives = family.versions.iter().any(|v| {
                family
                    .kind
                    .key(&v.content)
                    .is_ok_and(|content| arrived.contains(&content))
            });
            if !taken && complete && arrives {
                candidate.families.insert(key.clone(), family.clone());
            }
        }
        Ok(())
    }

    fn append_set_entries(
        &self,
        theirs: &Preferences,
        arrived: &BTreeSet<String>,
        items: Vec<LibraryItem>,
        candidate: &mut Preferences,
        joined: &mut Joined,
    ) -> Result<()> {
        let Some(rows) = theirs.occurrences.as_ref().filter(|rows| !rows.is_empty()) else {
            return Ok(());
        };
        let plays = |row: &SetOccurrence| -> bool {
            let Ok(key) = row.preset.kind.key(&row.preset.id) else {
                return false;
            };
            // The entry names the preset's first content. Its current content
            // may be a later save.
            let current = theirs
                .families
                .get(&key)
                .and_then(|family| {
                    family
                        .versions
                        .iter()
                        .find(|v| v.id == family.default_version)
                        .and_then(|v| family.kind.key(&v.content).ok())
                })
                .unwrap_or_else(|| key.clone());
            arrived.contains(&current)
        };
        let new: Vec<_> = rows.iter().filter(|row| plays(row)).collect();
        if new.is_empty() {
            return Ok(());
        }
        // Write this unit's own entries down first, so they stay in front.
        let own: Vec<_> = items
            .into_iter()
            .filter(|i| i.kind.key(&i.id).is_ok_and(|key| !arrived.contains(&key)))
            .collect();
        let (mut all, _) = self.occurrence_rows(&self.view(own)?)?;
        let ids: BTreeSet<_> = all.iter().map(|row| row.id.clone()).collect();
        for row in new {
            if !ids.contains(&row.id) {
                all.push(row.clone());
                joined.added += 1;
            }
        }
        candidate.occurrences = Some(all);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn id(n: u8) -> String {
        format!("{n:064x}")
    }
    fn item(n: u8) -> LibraryItem {
        LibraryItem {
            kind: LibraryKind::Owned,
            id: id(n),
            name: format!("Preset {n}"),
            source_name: format!("Preset {n}"),
            origin: LibraryOrigin::Mine,
            archived: false,
            superseded: false,
            in_set_list: false,
            working_of: None,
        }
    }
    fn reference(n: u8) -> LibraryReference {
        LibraryReference {
            kind: LibraryKind::Owned,
            id: id(n),
        }
    }
    struct Folder(PathBuf);
    impl Folder {
        fn new(name: &str) -> Self {
            let root = std::env::temp_dir()
                .join(format!("oxidal-catalog-join-{name}-{}", std::process::id()));
            let _ = fs::remove_dir_all(&root);
            fs::create_dir_all(&root).unwrap();
            Self(root)
        }
        fn open(&self) -> CatalogStore {
            CatalogStore::open(self.0.clone()).unwrap()
        }
    }
    impl Drop for Folder {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }
    fn rename(store: &mut CatalogStore, items: Vec<LibraryItem>, n: u8, name: &str) {
        let expected_revision = store.revision.clone();
        store
            .update(
                items,
                LibraryUpdate {
                    expected_revision,
                    entry_kind: LibraryKind::Owned,
                    id: id(n),
                    action: LibraryAction::Rename { name: name.into() },
                },
            )
            .unwrap();
    }
    fn names(store: &CatalogStore, items: Vec<LibraryItem>) -> Vec<String> {
        let view = store.view(items).unwrap();
        view.items.into_iter().map(|i| i.name).collect()
    }

    #[test]
    fn an_unarranged_unit_takes_the_backup_as_it_is() {
        let (here, there) = (Folder::new("whole-here"), Folder::new("whole-there"));
        let mut backup = there.open();
        backup.reconcile(vec![item(2), item(3)]).unwrap();
        rename(&mut backup, vec![item(2), item(3)], 3, "Encore");
        let mut unit = here.open();
        unit.reconcile(vec![item(1)]).unwrap();
        assert!(unit.unarranged());
        let arrived = [reference(2), reference(3)];
        unit.join_backup(&backup, &arrived, vec![item(1)], true)
            .unwrap();
        let all = vec![item(1), item(2), item(3)];
        assert_eq!(names(&here.open(), all), ["Preset 2", "Encore", "Preset 1"]);
    }

    #[test]
    fn an_arranged_unit_keeps_its_names_and_order_and_adds_only_what_arrived() {
        let (here, there) = (Folder::new("append-here"), Folder::new("append-there"));
        let shared = vec![item(1), item(2)];
        let mut backup = there.open();
        backup.reconcile(vec![item(1), item(2), item(3)]).unwrap();
        for (n, name) in [(1, "Their name"), (3, "Encore")] {
            rename(&mut backup, vec![item(1), item(2), item(3)], n, name);
        }
        let mut unit = here.open();
        unit.reconcile(shared.clone()).unwrap();
        rename(&mut unit, shared.clone(), 1, "My name");
        assert!(!unit.unarranged());

        let before = unit.revision.clone();
        let planned = unit
            .join_backup(&backup, &[reference(3)], shared.clone(), false)
            .unwrap();
        assert_eq!((planned.added, planned.kept), (1, 1));
        assert_eq!(here.open().revision, before, "a plan changes nothing");

        unit.join_backup(&backup, &[reference(3)], shared, true)
            .unwrap();
        let all = vec![item(1), item(2), item(3)];
        assert_eq!(
            names(&here.open(), all.clone()),
            ["My name", "Preset 2", "Encore"]
        );
        // An interrupted load repeats the join at start-up.
        let after = here.open().revision;
        here.open()
            .join_backup(&backup, &[reference(3)], all, true)
            .unwrap();
        assert_eq!(here.open().revision, after);
    }

    #[test]
    fn set_entries_follow_the_ones_already_here() {
        let (here, there) = (Folder::new("set-here"), Folder::new("set-there"));
        let entry = |name: &str, n: u8, scene: &str| SetOccurrence {
            id: name.into(),
            preset: reference(n),
            settings: EntrySettings {
                scene: Some(scene.into()),
                ..Default::default()
            },
        };
        let mut backup = there.open();
        backup
            .persist(Preferences {
                occurrences: Some(vec![entry("one", 1, "a"), entry("two", 2, "b")]),
                order: [reference(1), reference(2)]
                    .iter()
                    .map(|r| r.kind.key(&r.id).unwrap())
                    .collect(),
                ..Default::default()
            })
            .unwrap();
        let mut unit = here.open();
        unit.reconcile(vec![item(1), item(4)]).unwrap();
        rename(&mut unit, vec![item(1), item(4)], 4, "Mine");
        let own = vec![item(1), item(4)];
        unit.join_backup(&backup, &[reference(2)], own, true)
            .unwrap();
        let rows: Vec<_> = here
            .open()
            .saved_occurrences()
            .map(|row| (row.preset.id.clone(), row.settings.scene.clone()))
            .collect();
        assert_eq!(
            rows,
            [(id(1), None), (id(4), None), (id(2), Some("b".into()))]
        );
    }
}
