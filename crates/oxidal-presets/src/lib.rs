// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Bounded native inspection, portable declarations and immutable preset storage.
//! This is not an audio backend or a declaration of preset playback compatibility.
//! @see docs/presets/format.md
mod details;
pub use details::{
    CopyCredit, DetailsCatalog, DetailsEntry, DetailsStore, DetailsUpdate, GENRES, PresetDetails,
    RecipeMetadata,
};
mod catalog;
pub use catalog::{
    BankEntry, CatalogStore, EntrySettings, EntryTempo, Joined, KeepReady, LibraryAction,
    LibraryCatalog, LibraryItem, LibraryKind, LibraryOrigin, LibraryUpdate, OccurrenceAction,
    OccurrenceEdit, PresetFamily, PresetVersion, ResolvedOccurrence, SetOccurrence, SetOrder,
    VersionAction, VersionEdit, VersionView, WaitingEntry, WaitingRequest, WaitingSound,
    join_entries,
};
mod bundle;
mod remembered;
mod room;
pub use remembered::{Remembered, Stamp, stamp};
pub use room::admit;
mod graph;
pub mod manifest;
pub use bundle::{Bundle, BundleStore};
pub use graph::{GraphPreset, GraphStore, SavedGraph};
mod midi;
pub use midi::switches;
mod model;
mod nam_info;
pub use nam_info::{CaptureLevels, NamInfo};
mod wav_info;
pub use wav_info::WavInfo;
mod native;
pub use midi::{
    AssignmentKind, BackingTriggers, BankProfile, DeviceAction, Disabled, MidiMap, MidiMapEntry,
    MidiMapStore, MidiMapUpdate, MidiTemplate, MidiTemplateTargets, Navigation, SavedLayout,
    Trigger, backing_level_db,
};
pub use model::{
    FolderCount, FolderEdit, LocalAssetPage, ModelAsset, ModelFolders, ModelStore, Place,
    valid_folder,
};
mod owned;
mod removal;
pub use owned::{OFFLINE_DRAFT_DIR, OwnedPreset, OwnedStore};
pub use removal::{
    FolderRemovalPreview, FolderRemovalRequest, FolderRemovalResult, LibraryReference,
    ModelRemoval, ModelRemovalPreview, ModelRemovalRequest, ModelRemovalResult, PendingRemoval,
    RemovalPreview, RemovalReferences, RemovalRequest, RemovalResult, RemovalStore,
};
mod store;
pub use native::{
    ArtworkSource, Framing, Inspection, MAX_FILE_BYTES, PresetBlock, SNAPSHOT_LANES,
    TONE3000_FACTORY_PRESETS, ToneCredit, artwork, embedded_digests, inspect, layout, tone_credit,
};
pub use store::{Library, Store};

#[derive(Debug)]
pub enum Error {
    Conflict(&'static str),
    Invalid(&'static str),
    Io(std::io::Error),
}
impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Conflict(message) | Self::Invalid(message) => f.write_str(message),
            Self::Io(_) => f.write_str("Preset storage is unavailable"),
        }
    }
}
impl std::error::Error for Error {}
impl From<std::io::Error> for Error {
    fn from(value: std::io::Error) -> Self {
        Self::Io(value)
    }
}
type Result<T> = std::result::Result<T, Error>;
