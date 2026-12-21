// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Oxidal sounds that sit in the set list before they can play.
//!
//! A starter sound whose TONE3000 tones are not on the unit, or whose effect
//! pack is not installed, cannot be saved yet. The unit still remembers it: the
//! sound's own id, its name and the entry it follows. It is not part of the
//! playable order, so MIDI program changes, Previous/Next, Stage and Rehearsal
//! never reach it and it takes no program number. When the sound is saved on
//! this unit it joins the set list in the place it was waiting in, with no
//! second add.
//! @see docs/library.md
use super::*;

/// A sound the player asked to add that is not saved on this unit yet.
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct WaitingRequest {
    /// Oxidal's own id for the sound, such as `CL-13`.
    pub sound: String,
    /// The name shown in the set list while it waits.
    pub name: String,
    /// The names the saved sound has on a unit. The sound is ready when a
    /// saved Oxidal sound has one of them.
    pub saved_names: Vec<String>,
    /// The saved entry it follows in the list being added. Without one it
    /// follows the last entry the set list had before this request.
    #[serde(default)]
    pub after: Option<crate::LibraryReference>,
}

/// A waiting sound as the unit keeps it.
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct WaitingSound {
    pub sound: String,
    pub name: String,
    pub saved_names: Vec<String>,
    /// The id of the set entry it follows; none means the start of the list.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub after: Option<String>,
}

/// A waiting sound in the set list, with the number of playable entries that
/// come before it. Sounds with the same slot keep the order they were added in.
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct WaitingEntry {
    pub sound: String,
    pub name: String,
    pub slot: u32,
}

const LIMIT: usize = 4096;

fn plain(text: &str) -> bool {
    !text.is_empty()
        && text.len() <= 120
        && text.trim() == text
        && !text.chars().any(char::is_control)
}

impl WaitingSound {
    pub(super) fn valid(&self) -> bool {
        (1..=64).contains(&self.sound.len())
            && self
                .sound
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
            && plain(&self.name)
            && (1..=4).contains(&self.saved_names.len())
            && self.saved_names.iter().all(|n| plain(n))
            && self.after.as_deref().is_none_or(occurrences::safe_id)
    }
}

impl CatalogStore {
    /// Whether any sound is waiting, so a reader can skip the settle step.
    pub fn has_waiting(&self) -> bool {
        !self.preferences.waiting.is_empty()
    }

    /// The waiting sounds, each with the number of playable entries before it.
    /// `ids` are the playable entries' ids in order. A sound whose entry is gone
    /// goes to the end.
    pub(super) fn waiting_entries(&self, ids: &[&str]) -> Vec<WaitingEntry> {
        self.preferences
            .waiting
            .iter()
            .map(|w| {
                let slot = w.after.as_deref().map_or(0, |after| {
                    ids.iter()
                        .position(|id| *id == after)
                        .map_or(ids.len(), |i| i + 1)
                });
                WaitingEntry {
                    sound: w.sound.clone(),
                    name: w.name.clone(),
                    slot: u32::try_from(slot).unwrap_or(u32::MAX),
                }
            })
            .collect()
    }

    /// Record the waiting sounds of a starter or an append. Each follows the
    /// saved entry it names, or the set list's last entry as it stands now.
    pub(super) fn add_waiting(
        &self,
        catalog: &LibraryCatalog,
        candidate: &mut Preferences,
        requests: &[WaitingRequest],
    ) -> Result<()> {
        if requests.is_empty() {
            return Ok(());
        }
        let (rows, members) = self.occurrence_rows(catalog)?;
        let is_member = |row: &SetOccurrence| {
            row.preset
                .kind
                .key(&row.preset.id)
                .is_ok_and(|key| members.contains_key(&key))
        };
        let last = rows
            .iter()
            .rev()
            .find(|r| is_member(r))
            .map(|r| r.id.clone());
        for request in requests {
            let after = match &request.after {
                Some(reference) => {
                    let first = self.logical_source(reference.kind, &reference.id)?;
                    match rows
                        .iter()
                        .find(|r| r.preset.kind == reference.kind && r.preset.id == first)
                    {
                        Some(row) => Some(row.id.clone()),
                        None => Some(reference.kind.key(&first)?),
                    }
                }
                None => last.clone(),
            };
            let waiting = WaitingSound {
                sound: request.sound.clone(),
                name: request.name.clone(),
                saved_names: request.saved_names.clone(),
                after,
            };
            if !waiting.valid() {
                return Err(Error::Invalid(
                    "A waiting sound needs an id, a name and a saved name",
                ));
            }
            // Adding the same sound again changes nothing, and a sound that is
            // already saved here is added with the saved ones.
            if candidate.waiting.iter().any(|w| w.sound == waiting.sound)
                || self.saved_match(catalog, &waiting).is_some()
            {
                continue;
            }
            candidate.waiting.push(waiting);
        }
        if candidate.waiting.len() > LIMIT {
            return Err(Error::Invalid("Library preferences exceed limit"));
        }
        Ok(())
    }

    /// Take a waiting sound out of the set list.
    pub(super) fn drop_waiting(candidate: &mut Preferences, sound: &str) -> Result<()> {
        let before = candidate.waiting.len();
        candidate.waiting.retain(|w| w.sound != sound);
        if candidate.waiting.len() == before {
            return Err(Error::Invalid("This sound is not waiting in the set list"));
        }
        Ok(())
    }

    /// When a set entry goes, the sounds that followed it follow what it followed.
    pub(super) fn reanchor(candidate: &mut Preferences, removed: &str, to: Option<&str>) {
        for w in &mut candidate.waiting {
            if w.after.as_deref() == Some(removed) {
                w.after = to.map(str::to_owned);
            }
        }
    }

    fn saved_match<'a>(
        &self,
        catalog: &'a LibraryCatalog,
        waiting: &WaitingSound,
    ) -> Option<&'a LibraryItem> {
        catalog.items.iter().find(|i| {
            i.kind == LibraryKind::Rig
                && i.origin == LibraryOrigin::OxidalExample
                && !i.archived
                && !i.superseded
                && i.working_of.is_none()
                && waiting.saved_names.contains(&i.source_name)
        })
    }

    /// Move every waiting sound that is now saved into the set list, in the
    /// place it was waiting in. Resolves to whether anything changed.
    pub(super) fn settle_waiting(
        &self,
        catalog: &LibraryCatalog,
        candidate: &mut Preferences,
    ) -> Result<bool> {
        let ready: Vec<(WaitingSound, LibraryItem)> = candidate
            .waiting
            .iter()
            .filter_map(|w| self.saved_match(catalog, w).map(|i| (w.clone(), i.clone())))
            .collect();
        if ready.is_empty() {
            return Ok(false);
        }
        let (mut rows, members) = self.occurrence_rows(catalog)?;
        // The library key of the saved entry each set row plays.
        let mut keys: BTreeMap<String, String> = rows
            .iter()
            .filter_map(|r| {
                let member = members.get(&r.preset.kind.key(&r.preset.id).ok()?)?;
                Some((r.id.clone(), member.kind.key(&member.id).ok()?))
            })
            .collect();
        let mut order = candidate.order.clone();
        for (waiting, item) in ready {
            let place = candidate
                .waiting
                .iter()
                .position(|w| w.sound == waiting.sound)
                .ok_or(Error::Invalid("Waiting sound is unavailable"))?;
            candidate.waiting.remove(place);
            if item.in_set_list {
                continue;
            }
            let reference = crate::LibraryReference {
                kind: item.kind,
                id: self.logical_source(item.kind, &item.id)?,
            };
            let id = reference.kind.key(&reference.id)?;
            let key = item.kind.key(&item.id)?;
            Self::join(catalog, candidate, &mut order, &item)?;
            // The set row goes right after the entry it was waiting behind.
            rows.retain(|r| r.preset != reference);
            let at = match waiting.after.as_deref() {
                None => 0,
                Some(after) => rows
                    .iter()
                    .position(|r| r.id == after)
                    .map_or(rows.len(), |i| i + 1),
            };
            let previous = at
                .checked_sub(1)
                .and_then(|i| keys.get(&rows[i].id))
                .cloned();
            let next = rows.get(at).and_then(|r| keys.get(&r.id)).cloned();
            rows.insert(
                at,
                SetOccurrence {
                    id: id.clone(),
                    preset: reference,
                    settings: EntrySettings::default(),
                },
            );
            keys.insert(id.clone(), key.clone());
            // The library order follows, for readers that use it.
            order.retain(|k| k != &key);
            let target = previous
                .and_then(|p| order.iter().position(|k| *k == p).map(|i| i + 1))
                .or_else(|| next.and_then(|n| order.iter().position(|k| *k == n)))
                .unwrap_or(order.len());
            order.insert(target, key);
            // Sounds that waited behind the same entry, later in the order they
            // were added, now wait behind this one.
            for w in candidate.waiting.iter_mut().skip(place) {
                if w.after == waiting.after {
                    w.after = Some(id.clone());
                }
            }
        }
        candidate.order = order;
        candidate.occurrences = Some(rows);
        Ok(true)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn item(c: char, origin: LibraryOrigin, name: &str) -> LibraryItem {
        LibraryItem {
            kind: LibraryKind::Rig,
            id: c.to_string().repeat(64),
            name: name.into(),
            source_name: name.into(),
            origin,
            archived: false,
            superseded: false,
            in_set_list: false,
            working_of: None,
        }
    }
    fn reference(c: char) -> crate::LibraryReference {
        crate::LibraryReference {
            kind: LibraryKind::Rig,
            id: c.to_string().repeat(64),
        }
    }
    fn waiting(sound: &str, name: &str, after: Option<char>) -> WaitingRequest {
        WaitingRequest {
            sound: sound.into(),
            name: name.into(),
            saved_names: vec![name.into()],
            after: after.map(reference),
        }
    }
    fn names(order: &SetOrder) -> Vec<String> {
        order.entries.iter().map(|e| e.name.clone()).collect()
    }
    fn waiting_slots(order: &SetOrder) -> Vec<(String, u32)> {
        order
            .waiting
            .iter()
            .map(|w| (w.sound.clone(), w.slot))
            .collect()
    }

    #[test]
    fn waiting_sounds_keep_their_place_and_join_when_saved() {
        let root = std::env::temp_dir().join(format!("oxidal-waiting-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let mut items = vec![
            item('a', LibraryOrigin::Mine, "Mine"),
            item('1', LibraryOrigin::OxidalExample, "One"),
        ];
        let mut store = CatalogStore::open(root.clone()).unwrap();
        let view = store.reconcile(items.clone()).unwrap();
        // Sound W0 comes first in the starter, so it follows the entry the
        // list already had; W2 and W3 follow the saved sound One.
        let added = store
            .update(
                items.clone(),
                LibraryUpdate {
                    expected_revision: view.revision,
                    entry_kind: LibraryKind::default(),
                    id: String::new(),
                    action: LibraryAction::Starter {
                        entries: vec![reference('1')],
                        waiting: vec![
                            waiting("W0", "Zero", None),
                            waiting("W2", "Two", Some('1')),
                            waiting("W3", "Three", Some('1')),
                            waiting("W3", "Three", Some('1')),
                        ],
                    },
                },
            )
            .unwrap();
        assert!(added.starter_offered);
        let order = store.set_order(items.clone()).unwrap();
        // Waiting sounds are not playable entries: no program number.
        assert_eq!(names(&order), ["Mine", "One"]);
        assert_eq!(
            waiting_slots(&order),
            [("W0".into(), 1), ("W2".into(), 2), ("W3".into(), 2)]
        );

        // Saving Three on this unit puts it right after One, with no second add.
        items.push(item('3', LibraryOrigin::OxidalExample, "Three"));
        let mut store = CatalogStore::open(root.clone()).unwrap();
        store.reconcile(items.clone()).unwrap();
        let order = store.set_order(items.clone()).unwrap();
        assert_eq!(names(&order), ["Mine", "One", "Three"]);
        assert_eq!(waiting_slots(&order), [("W0".into(), 1), ("W2".into(), 2)]);
        // Two was waiting before Three, so it lands between One and Three.
        items.push(item('2', LibraryOrigin::OxidalExample, "Two"));
        let mut store = CatalogStore::open(root.clone()).unwrap();
        let view = store.reconcile(items.clone()).unwrap();
        let order = store.set_order(items.clone()).unwrap();
        assert_eq!(names(&order), ["Mine", "One", "Two", "Three"]);
        assert_eq!(waiting_slots(&order), [("W0".into(), 1)]);
        let position = |name: &str| {
            view.items
                .iter()
                .filter(|i| i.in_set_list)
                .position(|i| i.name == name)
        };
        assert_eq!(position("Two"), Some(2));
        assert_eq!(position("Three"), Some(3));

        // A waiting sound can be taken out; asking twice is refused.
        let revision = store.view(items.clone()).unwrap().revision;
        let drop = |revision: String| LibraryUpdate {
            expected_revision: revision,
            entry_kind: LibraryKind::default(),
            id: String::new(),
            action: LibraryAction::DropWaiting { sound: "W0".into() },
        };
        store.update(items.clone(), drop(revision)).unwrap();
        let order = store.set_order(items.clone()).unwrap();
        assert!(order.waiting.is_empty());
        assert!(
            store
                .update(items, drop(order.revision))
                .is_err_and(|e| matches!(e, Error::Invalid(_)))
        );
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn removing_an_entry_hands_its_waiting_sounds_to_the_entry_before_it() {
        let root =
            std::env::temp_dir().join(format!("oxidal-waiting-remove-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let items = vec![
            item('a', LibraryOrigin::Mine, "A"),
            item('b', LibraryOrigin::Mine, "B"),
        ];
        let mut store = CatalogStore::open(root.clone()).unwrap();
        let view = store.reconcile(items.clone()).unwrap();
        store
            .update(
                items.clone(),
                LibraryUpdate {
                    expected_revision: view.revision,
                    entry_kind: LibraryKind::default(),
                    id: String::new(),
                    action: LibraryAction::AppendSet {
                        entries: vec![],
                        waiting: vec![waiting("W", "Wait", Some('b'))],
                    },
                },
            )
            .unwrap();
        let order = store.set_order(items.clone()).unwrap();
        assert_eq!(waiting_slots(&order), [("W".into(), 2)]);
        let last = order.entries[1].entry.id.clone();
        let after = store
            .edit_occurrence(
                items.clone(),
                OccurrenceEdit {
                    expected_revision: order.revision,
                    entry: last,
                    action: OccurrenceAction::Remove,
                },
            )
            .unwrap();
        assert_eq!(names(&after), ["A"]);
        assert_eq!(waiting_slots(&after), [("W".into(), 1)]);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn a_waiting_sound_needs_plain_text_and_the_library_file_stays_readable() {
        let root = std::env::temp_dir().join(format!("oxidal-waiting-bad-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let items = vec![item('a', LibraryOrigin::Mine, "A")];
        let mut store = CatalogStore::open(root.clone()).unwrap();
        let view = store.reconcile(items.clone()).unwrap();
        let ask = |request: WaitingRequest| LibraryUpdate {
            expected_revision: view.revision.clone(),
            entry_kind: LibraryKind::default(),
            id: String::new(),
            action: LibraryAction::AppendSet {
                entries: vec![],
                waiting: vec![request],
            },
        };
        let mut bad = waiting("W 1", "Wait", None);
        assert!(store.update(items.clone(), ask(bad.clone())).is_err());
        bad = waiting("W1", "Wait\n", None);
        assert!(store.update(items.clone(), ask(bad)).is_err());
        let mut none = waiting("W1", "Wait", None);
        none.saved_names.clear();
        assert!(store.update(items.clone(), ask(none)).is_err());
        store
            .update(items.clone(), ask(waiting("W1", "Wait", None)))
            .unwrap();
        // Reopens with the sound still waiting.
        let reopened = CatalogStore::open(root.clone()).unwrap();
        assert!(reopened.has_waiting());
        fs::remove_dir_all(root).unwrap();
    }
}
