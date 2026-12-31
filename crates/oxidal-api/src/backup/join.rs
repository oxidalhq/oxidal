// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! The confirmed half of a load. A journal is written first. Then each new
//! item is moved into place with one rename and each settings file is joined.
//! Every step can be repeated, so start-up finishes a load that a power cut
//! interrupted, before any store reads its files.
//! @see docs/library.md#load-a-backup
use super::{
    check::{self, RestoreJoin, RestoreSettings},
    contents::{self, Belongs, Kind, Layout, MAPPINGS},
};
use crate::{
    blends, block_settings, boosts, calibration, guitars, media, morph, sheets, song_links, venues,
};
use oxidal_control::MappingFile;
use oxidal_presets::{
    BundleStore, CatalogStore, DetailsStore, Joined, LibraryReference, MidiMapStore, ModelStore,
};
use serde::{Deserialize, Serialize};
use std::{
    collections::BTreeSet,
    fs, io,
    path::{Path, PathBuf},
};

const SCHEMA: u32 = 1;

/// `journal.json`: a load the player confirmed.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Journal {
    schema: u32,
    /// Items to move into place, in order, by archive name.
    items: Vec<String>,
    /// The presets among them.
    arrived: Vec<LibraryReference>,
    /// Presets that were here before, by the keys their levels are kept under.
    here: BTreeSet<String>,
    /// Settings that could not be read and were left out in the review.
    pub skip: Vec<RestoreSettings>,
}

impl Journal {
    pub(super) fn new(mut items: Vec<(Kind, String)>, here: BTreeSet<String>) -> Self {
        items.sort();
        Self {
            schema: SCHEMA,
            arrived: items
                .iter()
                .filter_map(|(kind, root)| check::reference(*kind, root))
                .collect(),
            items: items.into_iter().map(|(_, root)| root).collect(),
            here,
            skip: Vec::new(),
        }
    }
    fn valid(&self) -> bool {
        self.schema == SCHEMA
            && self.items.iter().all(|root| {
                // An item that is a folder is named by any file inside it.
                [root.clone(), format!("{root}/manifest.json")]
                    .iter()
                    .any(|name| {
                        matches!(contents::belongs(name), Belongs::To { root: own, .. } if own == root)
                    })
            })
    }
}

/// The stores that keep settings in memory while Oxidal runs.
#[derive(Clone, Copy)]
pub(super) struct Unit<'a> {
    pub boosts: &'a boosts::Store,
    pub blends: &'a blends::Store,
    pub morphs: &'a morph::Store,
    pub calibration: &'a calibration::Store,
    pub guitars: &'a guitars::Store,
    pub venues: &'a venues::Venues,
    pub midi: &'a MidiMapStore,
    pub media: Option<&'a media::Store>,
}

/// Settings read from a folder laid out like `presets/`.
pub(super) struct Files {
    boosts: boosts::Store,
    blends: blends::Store,
    morphs: morph::Store,
    calibration: calibration::Store,
    guitars: guitars::Store,
    venues: venues::Venues,
    midi: MidiMapStore,
}

impl Files {
    pub(super) fn read(folder: &Path) -> Self {
        Self {
            boosts: boosts::Store::load(folder.join("boosts.json")),
            blends: blends::Store::load(folder.join("blends.json")),
            morphs: morph::Store::load(folder.join("morph.json")),
            calibration: calibration::Store::load(folder.join("calibration.json")),
            guitars: guitars::Store::load(folder.join("guitars.json")),
            venues: venues::Venues::load(folder.join("venues.json")),
            midi: MidiMapStore::new(folder.to_owned()),
        }
    }
    pub(super) fn unit<'a>(&'a self, media: Option<&'a media::Store>) -> Unit<'a> {
        Unit {
            boosts: &self.boosts,
            blends: &self.blends,
            morphs: &self.morphs,
            calibration: &self.calibration,
            guitars: &self.guitars,
            venues: &self.venues,
            midi: &self.midi,
            media,
        }
    }
}

/// The presets on this unit, by the keys that boosts and loudness use. Their
/// levels never change in a load, so nothing that is playing gets louder.
pub(super) fn settled_presets(layout: &Layout) -> BTreeSet<String> {
    let names = |folder: &Path| -> Vec<String> {
        fs::read_dir(folder)
            .into_iter()
            .flatten()
            .flatten()
            .filter_map(|entry| entry.file_name().into_string().ok())
            .collect()
    };
    let bundles = BundleStore::new(layout.presets.join("bundles"));
    let originals = names(&layout.presets).into_iter().filter_map(|name| {
        let id = name.strip_suffix(".t3kpreset")?;
        Some(boosts::key_tone3000(id, false))
    });
    let owned = names(&layout.presets.join("owned"))
        .into_iter()
        .map(|id| boosts::key_tone3000(&id, true));
    let rigs = names(&layout.presets.join("bundles"))
        .into_iter()
        .filter_map(|revision| Some(format!("scenes:{}", bundles.manifest(&revision).ok()?.id)));
    originals.chain(owned).chain(rigs).collect()
}

#[derive(Debug, Default)]
pub(super) struct Outcome {
    pub done: Vec<RestoreJoin>,
    pub failed: Vec<(RestoreSettings, String)>,
}

/// Copies a small file this unit does not have. One that differs stays.
fn add_file(from: &Path, to: &Path, entries: usize, apply: bool) -> io::Result<Joined> {
    let theirs = fs::read(from)?;
    match fs::read(to) {
        Ok(own) => Ok(Joined {
            added: 0,
            kept: usize::from(own != theirs),
        }),
        Err(e) if e.kind() == io::ErrorKind::NotFound => {
            if apply && entries > 0 {
                media::write_atomic(to, &theirs)?;
            }
            Ok(Joined {
                added: entries,
                kept: 0,
            })
        }
        Err(e) => Err(e),
    }
}

/// Joins the settings of an unpacked backup to this unit's. With `apply` off
/// it only works out what would happen.
pub(super) fn join_settings(
    layout: &Layout,
    unit: &Unit<'_>,
    journal: &Journal,
    apply: bool,
) -> Outcome {
    let presets = &layout.presets;
    let staged = layout.staged_presets();
    let theirs = Files::read(&staged);
    let text = |e: oxidal_presets::Error| e.to_string();
    let mut outcome = Outcome::default();
    let mut join = |settings, present: bool, work: &dyn Fn() -> Result<Joined, String>| {
        if !present || journal.skip.contains(&settings) {
            return;
        }
        match work() {
            Ok(Joined { added: 0, kept: 0 }) => {}
            Ok(Joined { added, kept }) => outcome.done.push(RestoreJoin {
                settings,
                add: added,
                kept,
            }),
            Err(reason) => outcome.failed.push((settings, reason)),
        }
    };
    let has = |file: &str| staged.join(file).is_file();
    // A preset's own settings go first: the set list shows them when it opens.
    join(
        RestoreSettings::Descriptions,
        has("preset-details.json"),
        &|| {
            DetailsStore::new(presets.clone())
                .join(&DetailsStore::new(staged.clone()), apply)
                .map_err(text)
        },
    );
    join(RestoreSettings::Boosts, has("boosts.json"), &|| {
        unit.boosts.join(&theirs.boosts, &journal.here, apply)
    });
    join(RestoreSettings::Blends, has("blends.json"), &|| {
        unit.blends.join(&theirs.blends, &journal.here, apply)
    });
    join(RestoreSettings::Morph, has("morph.json"), &|| {
        unit.morphs.join(&theirs.morphs, apply)
    });
    join(RestoreSettings::Loudness, has("calibration.json"), &|| {
        unit.calibration
            .join(&theirs.calibration, &journal.here, apply)
    });
    join(RestoreSettings::MidiMap, has("midi-map.json"), &|| {
        unit.midi.join(&theirs.midi, apply).map_err(text)
    });
    join(RestoreSettings::Guitars, has("guitars.json"), &|| {
        unit.guitars.join(&theirs.guitars, apply)
    });
    join(RestoreSettings::VenueEq, has("venues.json"), &|| {
        unit.venues.join(&theirs.venues, apply)
    });
    join(
        RestoreSettings::BlockSettings,
        has("block-settings-v1.json"),
        &|| block_settings::join(presets, &staged, apply).map_err(text),
    );
    join(
        RestoreSettings::Folders,
        has("audition-models-folders.json"),
        &|| {
            ModelStore::new(presets.join("audition-models"))
                .join_folders(&ModelStore::new(staged.join("audition-models")), apply)
                .map_err(text)
        },
    );
    join(
        RestoreSettings::DownloadedCaptures,
        has("voice-captures.json"),
        &|| crate::provider::voice::join(presets, &staged, apply).map_err(str::to_owned),
    );
    join(RestoreSettings::Taste, has("ai-taste.md"), &|| {
        const FILE: &str = "ai-taste.md";
        add_file(&staged.join(FILE), &presets.join(FILE), 1, apply).map_err(|e| e.to_string())
    });
    let file = |name| layout.staged(name).filter(|path: &PathBuf| path.is_file());
    let mappings = file(MAPPINGS);
    join(RestoreSettings::KnobMappings, mappings.is_some(), &|| {
        let from = mappings.as_ref().expect("checked");
        let bytes = fs::read(from).map_err(|e| e.to_string())?;
        let saved: MappingFile = serde_json::from_slice(&bytes)
            .ok()
            .filter(|_| bytes.len() <= 65536)
            .ok_or("The file cannot be read")?;
        add_file(from, &layout.mappings, saved.mappings.len(), apply).map_err(|e| e.to_string())
    });
    const NO_MEDIA: &str = "The media storage cannot be read";
    let chords = file(sheets::FILE_NAME);
    join(RestoreSettings::ChordSheets, chords.is_some(), &|| {
        let bytes = fs::read(chords.as_ref().expect("checked")).map_err(|e| e.to_string())?;
        sheets::join_backup(unit.media.ok_or(NO_MEDIA)?, &bytes, apply)
    });
    let links = file("media/song-links.json");
    join(RestoreSettings::SongLinks, links.is_some(), &|| {
        let from = links.as_ref().expect("checked");
        song_links::join(unit.media.ok_or(NO_MEDIA)?, from, apply)
            .map_err(|_| "The file cannot be read".to_owned())
    });
    join(RestoreSettings::SetList, has("library.json"), &|| {
        let backup = CatalogStore::open(staged.clone()).map_err(text)?;
        let items = crate::presets::catalog_items(presets).map_err(text)?;
        CatalogStore::open(presets.clone())
            .and_then(|mut catalog| catalog.join_backup(&backup, &journal.arrived, items, apply))
            .map_err(text)
    });
    outcome
}

fn exists(path: &Path) -> bool {
    fs::symlink_metadata(path).is_ok()
}

fn move_items(layout: &Layout, items: &[String]) -> io::Result<()> {
    let mut folders = BTreeSet::new();
    for root in items {
        let (Some(from), Some(to)) = (layout.staged(root), layout.live(root)) else {
            continue;
        };
        // Moved before an interruption, or saved here since the review.
        if !exists(&from) || exists(&to) {
            continue;
        }
        let parent = to.parent().expect("items have a folder");
        fs::create_dir_all(parent)?;
        fs::rename(&from, &to)?;
        // `media/songs/<song>/splits` can be new down from `songs`.
        folders.extend(parent.ancestors().take(4).map(Path::to_owned));
    }
    folders
        .iter()
        .rev()
        .filter(|folder| folder.starts_with(&layout.presets) || in_media(layout, folder))
        .try_for_each(|folder| media::sync_dir(folder))
}

fn in_media(layout: &Layout, folder: &Path) -> bool {
    layout
        .media
        .as_ref()
        .is_some_and(|media| folder.starts_with(media))
}

/// Writes the journal. From here on the load finishes, now or at start-up.
pub(super) fn commit(layout: &Layout, journal: &Journal) -> io::Result<()> {
    let bytes = serde_json::to_vec(journal).expect("journal serializes");
    media::write_atomic(&layout.journal(), &bytes)
}

/// Moves and joins everything, then clears the private folders. An error
/// leaves the journal, so the next start tries again.
pub(super) fn finish(
    layout: &Layout,
    unit: &Unit<'_>,
    journal: &Journal,
) -> Result<Vec<RestoreJoin>, String> {
    move_items(layout, &journal.items).map_err(|e| e.to_string())?;
    let outcome = join_settings(layout, unit, journal, true);
    if let Some((_, reason)) = outcome.failed.into_iter().next() {
        return Err(reason);
    }
    clear(layout).map_err(|e| e.to_string())?;
    Ok(outcome.done)
}

/// Stops after some items, as a power cut would.
#[cfg(test)]
pub(super) fn move_first(layout: &Layout, journal: &Journal, items: usize) {
    move_items(layout, &journal.items[..items.min(journal.items.len())]).unwrap();
}

/// Removes everything an unfinished load wrote. The journal goes first: after
/// that, nothing refers to the rest.
pub(super) fn clear(layout: &Layout) -> io::Result<()> {
    match fs::remove_file(layout.journal()) {
        Ok(()) => media::sync_dir(layout.journal().parent().expect("journal has a folder"))?,
        Err(e) if e.kind() == io::ErrorKind::NotFound => {}
        Err(e) => return Err(e),
    }
    for folder in layout.work_folders() {
        match fs::remove_dir_all(folder) {
            Err(e) if e.kind() != io::ErrorKind::NotFound => return Err(e),
            _ => {}
        }
    }
    Ok(())
}

/// Start-up: finish a confirmed load, or remove an unconfirmed one. Runs
/// before the stores read their files.
pub(crate) fn recover(config: &crate::Config) -> Result<(), String> {
    let Ok(layout) = Layout::new(config, config.media_dir.is_some()) else {
        return Ok(()); // Nothing was ever kept here.
    };
    super::save::clear_leftovers(&layout);
    let bytes = match fs::read(layout.journal()) {
        Ok(bytes) => bytes,
        Err(e) if e.kind() == io::ErrorKind::NotFound => {
            return clear(&layout).map_err(|e| e.to_string());
        }
        Err(e) => return Err(e.to_string()),
    };
    let journal: Journal = serde_json::from_slice(&bytes)
        .ok()
        .filter(Journal::valid)
        .ok_or("the record of the load cannot be read")?;
    // Move first: opening the media store clears mixes without a record.
    move_items(&layout, &journal.items).map_err(|e| e.to_string())?;
    let store = match &layout.media {
        Some(root) => Some(media::Store::open(root).map_err(|e| format!("{e:?}"))?),
        None => None,
    };
    let files = Files::read(&layout.presets);
    finish(&layout, &files.unit(store.as_ref()), &journal).map(drop)
}
