// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Checking a received backup and unpacking what this unit lacks into a
//! private folder. Nothing the player can see changes here.
//! @see docs/library.md#load-a-backup
use super::{
    contents::{self, Belongs, CHECKSUMS, Kind, Layout, MANIFEST},
    join::{self, Journal, Unit},
    save::{CONTENT, Checksums, FORMAT, Manifest},
    tar::{self, Entry},
};
use crate::{media, songs};
use oxidal_presets::{
    BundleStore, CatalogStore, GraphStore, LibraryKind, LibraryReference, ModelStore, OwnedStore,
    Store,
};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, BTreeSet},
    fs::{self, File},
    io::{self, Read, Seek, SeekFrom, Write},
    path::{Path, PathBuf},
    sync::atomic::{AtomicBool, AtomicU64, Ordering},
};

/// Largest settings file; the preset descriptions are the largest today.
const MAX_SETTINGS: u64 = 16 * 1024 * 1024;
/// Largest list of checksums: 200,000 files with long names.
const MAX_CHECKSUMS: u64 = 64 * 1024 * 1024;
/// Most problems that are named one by one.
const MAX_NAMED: usize = 50;

/// What a line of the review counts.
#[derive(
    Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize, JsonSchema,
)]
#[serde(rename_all = "snake_case")]
pub enum RestoreItem {
    Presets,
    /// Replaced saves of a preset and captures kept inside presets.
    EarlierVersions,
    /// NAM captures and impulse responses in Tones and IRs.
    Captures,
    Recordings,
    Stems,
    Mixes,
    SongPlans,
    Notes,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct RestoreCount {
    pub item: RestoreItem,
    /// Not on this unit yet.
    pub add: usize,
    /// Already on this unit, so skipped.
    pub here: usize,
}

/// A group of settings that is joined entry by entry.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum RestoreSettings {
    SetList,
    Descriptions,
    MidiMap,
    KnobMappings,
    Folders,
    Boosts,
    Blends,
    Morph,
    Loudness,
    Guitars,
    VenueEq,
    BlockSettings,
    ChordSheets,
    SongLinks,
    DownloadedCaptures,
    Taste,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct RestoreJoin {
    pub settings: RestoreSettings,
    pub add: usize,
    /// Both have it and they differ; this unit's version stays.
    pub kept: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct RestoreProblem {
    pub name: String,
    pub reason: String,
}

/// What loading the backup would do, worked out before anything changes.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct RestoreReview {
    /// When the backup was made; unknown for the oldest ones.
    pub created_at: Option<String>,
    /// The Oxidal version that made it.
    pub version: Option<String>,
    /// Whether it holds recordings and stems.
    pub recordings: bool,
    pub items: Vec<RestoreCount>,
    pub settings: Vec<RestoreJoin>,
    /// The set list, names and versions come over as they are, because none
    /// were made on this unit yet.
    pub whole_set_list: bool,
    /// Files that cannot be used. The rest still loads.
    pub problems: Vec<RestoreProblem>,
    pub problem_count: usize,
    pub add_bytes: u64,
}

impl RestoreReview {
    #[cfg(test)]
    pub(super) fn changes(&self) -> bool {
        self.items.iter().any(|i| i.add > 0) || self.settings.iter().any(|s| s.add > 0)
    }
}

/// Lets the player see progress and stop the work.
#[derive(Debug, Default)]
pub(super) struct Watch {
    pub done: AtomicU64,
    pub total: AtomicU64,
    pub stop: AtomicBool,
}

struct Item {
    kind: Kind,
    entries: Vec<usize>,
    bytes: u64,
    here: bool,
}

fn read_small(file: &mut File, entry: &Entry, most: u64) -> Result<Vec<u8>, String> {
    if entry.folder || entry.size > most {
        return Err(format!("{} in this backup is too large", entry.name));
    }
    let mut bytes = vec![0; entry.size as usize];
    file.seek(SeekFrom::Start(entry.offset))
        .and_then(|_| file.read_exact(&mut bytes))
        .map_err(|e| e.to_string())?;
    Ok(bytes)
}

fn read_manifest(file: &mut File, entries: &[Entry]) -> Result<Manifest, String> {
    const OTHER: &str = "This is not an Oxidal backup.";
    let entry = entries
        .iter()
        .find(|e| e.name == MANIFEST && !e.folder)
        .ok_or(OTHER)?;
    let manifest: Manifest =
        serde_json::from_slice(&read_small(file, entry, 65536)?).map_err(|_| OTHER)?;
    if manifest.content != CONTENT || manifest.format == 0 {
        return Err(OTHER.into());
    }
    if manifest.format > FORMAT {
        return Err(
            "This backup was made by a newer Oxidal. Update this Oxidal, then try again.".into(),
        );
    }
    Ok(manifest)
}

/// The expected hash of each file. Format 1 has none.
fn read_checksums(
    file: &mut File,
    entries: &[Entry],
    manifest: &Manifest,
) -> Result<Option<BTreeMap<String, String>>, String> {
    if manifest.format < 2 {
        return Ok(None);
    }
    const DAMAGED: &str = "This backup is damaged: its list of files does not match.";
    let entry = entries
        .iter()
        .find(|e| e.name == CHECKSUMS)
        .ok_or(tar::CUT_SHORT)?;
    let list: Checksums =
        serde_json::from_slice(&read_small(file, entry, MAX_CHECKSUMS)?).map_err(|_| DAMAGED)?;
    let sizes: BTreeMap<&str, u64> = entries
        .iter()
        .filter(|e| !e.folder && e.name != CHECKSUMS)
        .map(|e| (e.name.as_str(), e.size))
        .collect();
    let mut sums = BTreeMap::new();
    for row in list.files {
        if sizes.get(row.path.as_str()) != Some(&row.bytes)
            || sums.insert(row.path, row.sha256).is_some()
        {
            return Err(DAMAGED.into());
        }
    }
    if sums.len() != sizes.len() {
        return Err(DAMAGED.into());
    }
    Ok(Some(sums))
}

/// Hashes one file, and unpacks it when it has a place to go.
fn unpack(
    file: &mut File,
    entry: &Entry,
    expected: Option<&String>,
    to: Option<&Path>,
    watch: &Watch,
) -> Result<(), String> {
    let text = |e: io::Error| match e.kind() {
        io::ErrorKind::StorageFull => "No space left to unpack this backup.".to_owned(),
        _ => format!("Could not unpack this backup: {e}"),
    };
    let mut out = match to {
        Some(path) => {
            fs::create_dir_all(path.parent().expect("files have a folder")).map_err(text)?;
            let mut options = fs::OpenOptions::new();
            options.write(true).create_new(true);
            Some(options.open(path).map_err(text)?)
        }
        None => None,
    };
    file.seek(SeekFrom::Start(entry.offset)).map_err(text)?;
    let mut hash = Sha256::new();
    let mut left = entry.size;
    let mut piece = vec![0; 256 * 1024];
    while left > 0 {
        if watch.stop.load(Ordering::Relaxed) {
            return Err("Cancelled".into());
        }
        let length = piece.len().min(left as usize);
        file.read_exact(&mut piece[..length]).map_err(text)?;
        if expected.is_some() {
            hash.update(&piece[..length]);
        }
        if let Some(out) = &mut out {
            out.write_all(&piece[..length]).map_err(text)?;
        }
        left -= length as u64;
        watch.done.fetch_add(length as u64, Ordering::Relaxed);
    }
    if expected.is_some_and(|sum| *sum != format!("{:x}", hash.finalize())) {
        return Err(format!(
            "This backup is damaged: {} is not what was saved. Copy or download it again.",
            entry.name
        ));
    }
    Ok(())
}

#[cfg(unix)]
fn same_disk(a: &Path, b: &Path) -> bool {
    use std::os::unix::fs::MetadataExt;
    matches!((fs::metadata(a), fs::metadata(b)), (Ok(a), Ok(b)) if a.dev() == b.dev())
}
#[cfg(not(unix))]
fn same_disk(_: &Path, _: &Path) -> bool {
    true
}

/// Refuses a write that would leave less than the usual reserve: the larger of
/// 1 GiB and 5 % of the disk.
pub(super) fn space_for(folder: &Path, bytes: u64) -> Result<(), String> {
    let (available, total) = media::filesystem_space(folder)
        .map_err(|_| "Free space could not be measured".to_owned())?;
    let usable = available.saturating_sub((1 << 30).max(total / 20));
    if bytes > usable {
        return Err(format!(
            "No space: this needs {} MB and {} MB can be used. Delete recordings or presets first.",
            bytes.div_ceil(1_000_000),
            usable / 1_000_000
        ));
    }
    Ok(())
}

fn library_kind(kind: Kind) -> Option<LibraryKind> {
    match kind {
        Kind::Original => Some(LibraryKind::Original),
        Kind::Owned => Some(LibraryKind::Owned),
        Kind::Graph => Some(LibraryKind::Graph),
        Kind::Rig => Some(LibraryKind::Rig),
        _ => None,
    }
}

/// The identifier in an item's name, such as a preset's hash.
fn identity(root: &str) -> &str {
    let name = root.rsplit('/').next().unwrap_or(root);
    name.split('.').next().unwrap_or(name)
}

pub(super) fn reference(kind: Kind, root: &str) -> Option<LibraryReference> {
    Some(LibraryReference {
        kind: library_kind(kind)?,
        id: identity(root).to_owned(),
    })
}

/// Presets of one kind that are on the unit now: how many, and their bytes.
fn usage(layout: &Layout, wanted: Kind) -> Result<(usize, u64), String> {
    let mut roots = BTreeSet::new();
    let mut bytes = 0;
    for (name, _, size) in layout.files(false).map_err(|e| e.to_string())? {
        if let Belongs::To { kind, root } = contents::belongs(&name)
            && kind == wanted
        {
            roots.insert(root.to_owned());
            if name.ends_with(".t3kpreset") {
                bytes += size;
            }
        }
    }
    Ok((roots.len(), bytes))
}

/// Opens an unpacked item with the code the library reads it with.
fn verify(layout: &Layout, kind: Kind, root: &str) -> Result<(), String> {
    let folder = layout.staged_presets();
    let id = identity(root);
    let text = |e: oxidal_presets::Error| e.to_string();
    let path = layout.staged(root).ok_or("Unexpected file")?;
    match kind {
        Kind::Original => {
            let bytes = Store::new(folder).original(id).map_err(text)?;
            let info = oxidal_presets::inspect(&bytes).map_err(text)?;
            if info.sha256 != id {
                return Err("Its content does not match its name".into());
            }
        }
        Kind::Owned => {
            OwnedStore::new(folder.join("owned"))
                .read(id)
                .map_err(text)?;
        }
        Kind::Graph => {
            GraphStore::new(folder.join("graphs"))
                .read(id)
                .map_err(text)?;
        }
        Kind::Rig => {
            BundleStore::new(folder.join("bundles"))
                .read(id)
                .map_err(text)?;
        }
        Kind::Capture => {
            ModelStore::new(folder.join("audition-models"))
                .read(id)
                .map_err(text)?;
        }
        Kind::Recording => {
            media::check_folder(&path, id)?;
        }
        Kind::Stems => {
            songs::check_split_folder(&path, id).map_err(|_| "The stems are incomplete")?;
        }
        Kind::Mix => songs::check_mix_file(&path, id).map_err(|_| "The mix cannot be read")?,
        Kind::Note | Kind::SongPlan => {
            let bytes = fs::read(&path).map_err(|e| e.to_string())?;
            serde_json::from_slice::<serde_json::Value>(&bytes)
                .map_err(|_| "The file cannot be read")?;
        }
        Kind::VersionMark => {
            if fs::metadata(&path).map_err(|e| e.to_string())?.len() != 0 {
                return Err("The file cannot be read".into());
            }
        }
        Kind::Picture => {}
    }
    Ok(())
}

fn remove(path: &Path) {
    let _ = if path.is_dir() {
        fs::remove_dir_all(path)
    } else {
        fs::remove_file(path)
    };
}

/// Puts everything written so far on the disk, before a journal refers to it.
fn settle(folders: &[PathBuf]) -> io::Result<()> {
    #[cfg(any(target_os = "linux", target_os = "android"))]
    if !folders.is_empty() {
        // One request instead of thousands: a backup holds many small files.
        nix::unistd::sync();
    }
    #[cfg(not(any(target_os = "linux", target_os = "android")))]
    for folder in folders.iter().filter(|f| f.is_dir()) {
        let mut waiting = vec![folder.clone()];
        while let Some(folder) = waiting.pop() {
            for entry in fs::read_dir(&folder)? {
                let entry = entry?;
                if entry.file_type()?.is_dir() {
                    waiting.push(entry.path());
                } else {
                    File::open(entry.path())?.sync_all()?;
                }
            }
        }
    }
    Ok(())
}

/// What a check leaves behind: the review for the player and the journal that
/// a confirmed load writes.
#[derive(Debug)]
pub(super) struct Checked {
    pub review: RestoreReview,
    pub journal: Journal,
}

/// Checks the received file and unpacks what is missing here. The caller
/// clears the private folders when this fails.
pub(super) fn check(layout: &Layout, unit: &Unit<'_>, watch: &Watch) -> Result<Checked, String> {
    let received = layout.received();
    let mut file = File::open(&received).map_err(|e| e.to_string())?;
    let entries = tar::entries(&mut file)?;
    let manifest = read_manifest(&mut file, &entries)?;
    let sums = read_checksums(&mut file, &entries, &manifest)?;

    let mut items: BTreeMap<String, Item> = BTreeMap::new();
    let mut settings = Vec::new();
    let mut unread = Vec::new();
    for (n, entry) in entries.iter().enumerate().filter(|(_, e)| !e.folder) {
        match contents::belongs(&entry.name) {
            Belongs::To { root, .. } if layout.staged(root).is_none() => unread.push(n),
            Belongs::To { kind, root } => {
                let item = items.entry(root.to_owned()).or_insert_with(|| Item {
                    kind,
                    entries: Vec::new(),
                    bytes: 0,
                    here: layout.live(root).is_some_and(|path| path.exists()),
                });
                item.entries.push(n);
                item.bytes += entry.size;
            }
            Belongs::Settings if entry.size > MAX_SETTINGS => {
                return Err(format!("{} in this backup is too large", entry.name));
            }
            Belongs::Settings if layout.staged(&entry.name).is_some() => settings.push(n),
            _ => unread.push(n),
        }
    }
    // A mark hides a preset, so it may only come with the preset it is for.
    let arriving: BTreeSet<String> = items
        .iter()
        .filter(|(_, item)| !item.here)
        .filter_map(|(root, item)| {
            let LibraryReference { kind, id } = reference(item.kind, root)?;
            Some(mark_name(kind, &id))
        })
        .collect();
    items.retain(|root, item| {
        item.kind != Kind::VersionMark
            || root
                .rsplit('/')
                .next()
                .is_some_and(|m| arriving.contains(m))
    });

    check_room(layout, &items)?;
    let settings_bytes: u64 = settings.iter().map(|n: &usize| entries[*n].size).sum();
    check_space(layout, &items, settings_bytes)?;

    watch
        .total
        .store(entries.iter().map(|e| e.size).sum(), Ordering::Relaxed);
    let sum = |n: usize| sums.as_ref().and_then(|sums| sums.get(&entries[n].name));
    for item in items.values() {
        for n in &item.entries {
            let to = layout.staged(&entries[*n].name).filter(|_| !item.here);
            unpack(&mut file, &entries[*n], sum(*n), to.as_deref(), watch)?;
        }
    }
    for n in settings {
        let to = layout.staged(&entries[n].name);
        unpack(&mut file, &entries[n], sum(n), to.as_deref(), watch)?;
    }
    if sums.is_some() {
        for n in unread.into_iter().filter(|n| entries[*n].name != CHECKSUMS) {
            unpack(&mut file, &entries[n], sum(n), None, watch)?;
        }
    }
    drop(file);
    // Everything needed is unpacked; give the space back before the review.
    fs::remove_file(&received).map_err(|e| e.to_string())?;

    let mut problems = Vec::new();
    items.retain(|root, item| {
        if item.here {
            return true;
        }
        let Err(reason) = verify(layout, item.kind, root) else {
            return true;
        };
        if let Some(path) = layout.staged(root) {
            remove(&path);
        }
        problems.push(RestoreProblem {
            name: root.clone(),
            reason,
        });
        false
    });
    let mut journal = Journal::new(
        items
            .iter()
            .filter(|(_, item)| !item.here)
            .map(|(root, item)| (item.kind, root.clone()))
            .collect(),
        join::settled_presets(layout),
    );
    let whole_set_list = CatalogStore::open(layout.presets.clone())
        .is_ok_and(|catalog| catalog.unarranged())
        && layout.staged_presets().join("library.json").exists();
    let joined = join::join_settings(layout, unit, &journal, false);
    for (settings, reason) in joined.failed {
        problems.push(RestoreProblem {
            name: settings_name(settings).into(),
            reason,
        });
        journal.skip.push(settings);
    }
    settle(&layout.work_folders())
        .map_err(|_| "Could not write the unpacked backup to the card".to_owned())?;
    let review = RestoreReview {
        created_at: manifest.created_at,
        version: manifest.version,
        recordings: items.values().any(|item| item.kind == Kind::Recording),
        items: count(layout, &items),
        settings: joined.done,
        whole_set_list,
        problem_count: problems.len(),
        problems: problems.into_iter().take(MAX_NAMED).collect(),
        add_bytes: items
            .values()
            .filter(|item| !item.here)
            .map(|item| item.bytes)
            .sum(),
    };
    Ok(Checked { review, journal })
}

fn mark_name(kind: LibraryKind, id: &str) -> String {
    let kind = match kind {
        LibraryKind::Original => "original",
        LibraryKind::Owned => "owned",
        LibraryKind::Graph => "graph",
        LibraryKind::Rig => "rig",
    };
    format!("{kind}:{id}")
}

fn settings_name(settings: RestoreSettings) -> &'static str {
    match settings {
        RestoreSettings::SetList => "Set list and preset names",
        RestoreSettings::Descriptions => "Preset descriptions",
        RestoreSettings::MidiMap => "MIDI map",
        RestoreSettings::KnobMappings => "Knob mappings",
        RestoreSettings::Folders => "Folders in Tones and IRs",
        RestoreSettings::Boosts => "Boosts",
        RestoreSettings::Blends => "Scene blends",
        RestoreSettings::Morph => "Morph",
        RestoreSettings::Loudness => "Loudness measurements",
        RestoreSettings::Guitars => "Guitars",
        RestoreSettings::VenueEq => "Venue EQ profiles",
        RestoreSettings::BlockSettings => "Saved block settings",
        RestoreSettings::ChordSheets => "Chord sheets",
        RestoreSettings::SongLinks => "Backing tracks linked to presets",
        RestoreSettings::DownloadedCaptures => "List of downloaded captures",
        RestoreSettings::Taste => "Notes for your assistant",
    }
}

fn check_room(layout: &Layout, items: &BTreeMap<String, Item>) -> Result<(), String> {
    for kind in [Kind::Original, Kind::Owned, Kind::Graph] {
        let new = items.values().filter(|i| i.kind == kind && !i.here);
        let (add, add_bytes) = new.fold((0, 0), |(n, b), item| (n + 1, b + item.bytes));
        if add > 0 {
            let (count, bytes) = usage(layout, kind)?;
            let kind = library_kind(kind).expect("a preset kind");
            oxidal_presets::check_room(kind, count + add, bytes + add_bytes)
                .map_err(|e| format!("{e}. Remove some presets, then load the backup again."))?;
        }
    }
    Ok(())
}

fn check_space(
    layout: &Layout,
    items: &BTreeMap<String, Item>,
    settings: u64,
) -> Result<(), String> {
    let (mut presets, mut recordings) = (settings, 0);
    for (root, item) in items.iter().filter(|(_, item)| !item.here) {
        // A small file takes a whole block, and its folder another.
        let bytes = item.bytes + 8192 * item.entries.len() as u64;
        if root.starts_with("media/") {
            recordings += bytes;
        } else {
            presets += bytes;
        }
    }
    match &layout.media {
        Some(media) if same_disk(media, &layout.presets) => {
            space_for(&layout.presets, presets + recordings)
        }
        Some(media) => {
            space_for(media, recordings)?;
            space_for(&layout.presets, presets)
        }
        None => space_for(&layout.presets, presets),
    }
}

/// Counts what the player knows by name. A replaced save and a capture kept
/// inside a preset are counted apart, so the number of presets is the one the
/// Library showed.
fn count(layout: &Layout, items: &BTreeMap<String, Item>) -> Vec<RestoreCount> {
    let staged = layout.staged_presets();
    let theirs = CatalogStore::open(staged.clone()).ok();
    let inside = crate::provider::voice::capture_ids(&staged);
    let hidden = |kind: Kind, root: &str| {
        let Some(LibraryReference { kind, id }) = reference(kind, root) else {
            return false;
        };
        (kind == LibraryKind::Owned && inside.contains(&id))
            || theirs
                .as_ref()
                .is_some_and(|catalog| !catalog.visible(kind, &id).unwrap_or(true))
    };
    let mut counts: BTreeMap<RestoreItem, (usize, usize)> = BTreeMap::new();
    for (root, item) in items {
        let line = match item.kind {
            Kind::Original | Kind::Owned | Kind::Graph | Kind::Rig => {
                if hidden(item.kind, root) {
                    RestoreItem::EarlierVersions
                } else {
                    RestoreItem::Presets
                }
            }
            Kind::Capture => RestoreItem::Captures,
            Kind::Recording => RestoreItem::Recordings,
            Kind::Stems => RestoreItem::Stems,
            Kind::Mix => RestoreItem::Mixes,
            Kind::SongPlan => RestoreItem::SongPlans,
            Kind::Note => RestoreItem::Notes,
            Kind::Picture | Kind::VersionMark => continue,
        };
        let (add, here) = counts.entry(line).or_default();
        *if item.here { here } else { add } += 1;
    }
    counts
        .into_iter()
        .map(|(item, (add, here))| RestoreCount { item, add, here })
        .collect()
}
