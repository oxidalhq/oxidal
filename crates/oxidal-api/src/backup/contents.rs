// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! What belongs in a library backup, and where it is kept on the unit.
//! Only names listed here are ever saved or loaded, so a new private file
//! stays out of backups until it is added on purpose.
//! @see docs/library.md#library-backup
use crate::media::valid_id;
use std::path::{Path, PathBuf};

pub(super) const MANIFEST: &str = "manifest.json";
pub(super) const CHECKSUMS: &str = "checksums.json";
pub(super) const MAPPINGS: &str = "mappings.json";
/// The hidden folder an unfinished load is kept in.
pub(super) const WORK: &str = ".restore";

/// Settings files kept directly in `presets/`. The TONE3000 sign-in, the
/// assistants' keys, logs and sessions are deliberately not here.
const SETTINGS: [&str; 22] = [
    "ai-taste.md",
    "audition-models-folders.json",
    "blends.json",
    "block-settings-v1.json",
    "boosts.json",
    "calibration.json",
    "guitars.json",
    "keep-ready.json",
    "library.json",
    "metronome.json",
    "midi-map.json",
    "morph.json",
    "native-defaults.json",
    "player.json",
    "preset-details.json",
    "protect.json",
    "setup.json",
    "tempo.json",
    "unit-levels.json",
    "unit-levels.transpose.json",
    "venues.json",
    "voice-captures.json",
];

/// One thing that is saved and loaded whole.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub(super) enum Kind {
    /// A mark that hides an unfinished preset version.
    VersionMark,
    Original,
    Owned,
    Graph,
    Rig,
    Capture,
    Note,
    Picture,
    /// Stems, mixes and song plans come before recordings: a finished mix
    /// without its record is removed at start-up.
    Stems,
    Mix,
    SongPlan,
    Recording,
}

/// How a file in a backup is treated.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Belongs<'a> {
    /// Part of the item whose own file or folder is `root`.
    To { kind: Kind, root: &'a str },
    /// A settings file that is joined to this unit's.
    Settings,
    /// Private, temporary or unknown: neither saved nor loaded.
    No,
}

fn hash(text: &str) -> bool {
    text.len() == 64
        && text
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

fn plain(text: &str) -> bool {
    (1..=160).contains(&text.len())
        && !text.starts_with('.')
        && text
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"-_.".contains(&b))
}

fn version_mark(text: &str) -> bool {
    text.split_once(':').is_some_and(|(kind, id)| {
        matches!(kind, "original" | "owned" | "graph" | "rig") && hash(id)
    })
}

/// Where a file belongs. `name` is its path in the archive.
pub(super) fn belongs(name: &str) -> Belongs<'_> {
    let parts: Vec<&str> = name.split('/').collect();
    let to = |kind, depth: usize| {
        let length = parts[..depth].iter().map(|p| p.len() + 1).sum::<usize>() - 1;
        Belongs::To {
            kind,
            root: &name[..length],
        }
    };
    let json = |file: &str| file.strip_suffix(".json").is_some_and(valid_id);
    match parts[..] {
        [MAPPINGS | crate::sheets::FILE_NAME] => Belongs::Settings,
        ["presets", file] if SETTINGS.contains(&file) => Belongs::Settings,
        ["presets", file] if file.strip_suffix(".t3kpreset").is_some_and(hash) => {
            to(Kind::Original, 2)
        }
        ["presets", "graphs", file] if file.strip_suffix(".json").is_some_and(hash) => {
            to(Kind::Graph, 3)
        }
        ["presets", "owned", id, _] if hash(id) => to(Kind::Owned, 3),
        ["presets", "bundles", id, _, ..] if hash(id) && parts.len() <= 16 => to(Kind::Rig, 3),
        ["presets", "audition-models", id, _] if hash(id) => to(Kind::Capture, 3),
        ["presets", "canvas-notes", file] if plain(file) && file.ends_with(".json") => {
            to(Kind::Note, 3)
        }
        ["presets", "artwork", file] if plain(file) && file.ends_with(".cache") => {
            to(Kind::Picture, 3)
        }
        ["presets", "tone-images", file]
            if plain(file) && (file.ends_with(".img") || file.ends_with(".type")) =>
        {
            to(Kind::Picture, 3)
        }
        ["presets", "version-staging", key] if version_mark(key) => to(Kind::VersionMark, 3),
        ["media", "assets", id, file] if valid_id(id) && plain(file) => to(Kind::Recording, 3),
        ["media", "assets", id, "stems", file] if valid_id(id) && plain(file) => {
            to(Kind::Recording, 3)
        }
        ["media", "songs", source, "splits", id, file]
            if valid_id(source) && valid_id(id) && plain(file) =>
        {
            to(Kind::Stems, 5)
        }
        ["media", "songs", source, "mixes", file] if valid_id(source) && json(file) => {
            to(Kind::Mix, 5)
        }
        ["media", "timelines", file] if json(file) => to(Kind::SongPlan, 3),
        ["media", "song-links.json"] => Belongs::Settings,
        _ => Belongs::No,
    }
}

/// The folders on this unit that a backup is read from and loaded into.
#[derive(Debug, Clone)]
pub(super) struct Layout {
    pub presets: PathBuf,
    /// None while the media folder is not set up or cannot be read.
    pub media: Option<PathBuf>,
    pub mappings: PathBuf,
}

impl Layout {
    pub(super) fn new(config: &crate::Config, media: bool) -> Result<Self, &'static str> {
        const ODD: &str = "Library backup needs the presets folder to be a plain folder";
        // systemd shows a private state folder through a link, so the parent is
        // resolved. The presets folder itself must not be one.
        let parent = config.preset_dir.parent().ok_or(ODD)?;
        let name = config.preset_dir.file_name().ok_or(ODD)?;
        let presets = std::fs::canonicalize(parent).map_err(|_| ODD)?.join(name);
        if !std::fs::symlink_metadata(&presets).is_ok_and(|m| m.is_dir()) {
            return Err(ODD);
        }
        Ok(Self {
            presets,
            media: config.media_dir.clone().filter(|_| media),
            mappings: config.mapping_path.clone(),
        })
    }

    /// Where a file of the archive lives on the unit.
    pub(super) fn live(&self, name: &str) -> Option<PathBuf> {
        if name == MAPPINGS {
            return Some(self.mappings.clone());
        }
        match name.split_once('/')? {
            ("presets", rest) => Some(self.presets.join(rest)),
            ("media", rest) => Some(self.media.as_ref()?.join(rest)),
            _ => None,
        }
    }

    fn presets_work(&self) -> PathBuf {
        self.presets.join(WORK)
    }
    fn media_work(&self) -> Option<PathBuf> {
        self.media.as_ref().map(|media| media.join(WORK))
    }

    /// Where a file waits until the load is confirmed: on the same disk as its
    /// place in the library, so that moving it is one rename.
    pub(super) fn staged(&self, name: &str) -> Option<PathBuf> {
        match name.split_once('/') {
            Some(("presets", rest)) => Some(self.staged_presets().join(rest)),
            Some(("media", rest)) => Some(self.media_work()?.join("files").join(rest)),
            Some(_) => None,
            None => Some(self.presets_work().join("files").join(name)),
        }
    }
    /// Laid out like `presets/`, so the library's own stores can open it.
    pub(super) fn staged_presets(&self) -> PathBuf {
        self.presets_work().join("files/presets")
    }
    pub(super) fn journal(&self) -> PathBuf {
        self.presets_work().join("journal.json")
    }
    /// The received file. Recordings make it large, so it goes on their disk.
    pub(super) fn received(&self) -> PathBuf {
        self.media_work()
            .unwrap_or_else(|| self.presets_work())
            .join("received.tar")
    }
    pub(super) fn work_folders(&self) -> Vec<PathBuf> {
        // The journal's folder goes last: it says whether a load must finish.
        self.media_work()
            .into_iter()
            .chain([self.presets_work()])
            .collect()
    }

    /// Every file of the library that belongs in a backup, by archive name.
    pub(super) fn files(&self, recordings: bool) -> std::io::Result<Vec<(String, PathBuf, u64)>> {
        let mut found = Vec::new();
        const PRESETS: [&str; 8] = [
            "owned",
            "graphs",
            "bundles",
            "audition-models",
            "canvas-notes",
            "artwork",
            "tone-images",
            "version-staging",
        ];
        walk(&self.presets, "presets", &mut found, |name| {
            PRESETS.contains(&name)
        })?;
        if self.mappings.is_file() {
            let size = self.mappings.metadata()?.len();
            found.push((MAPPINGS.into(), self.mappings.clone(), size));
        }
        if let Some(media) = self.media.as_ref().filter(|_| recordings) {
            // Mix records first: a mix finished meanwhile then brings a
            // recording without a record, which start-up already clears.
            for folder in ["songs", "timelines", "assets"] {
                walk(media, "media", &mut found, |name| name == folder)?;
            }
        }
        let mut seen = std::collections::BTreeSet::new();
        found.retain(|(name, ..)| belongs(name) != Belongs::No && seen.insert(name.clone()));
        Ok(found)
    }
}

/// Lists plain files below `root`, entering only the wanted top folders.
fn walk(
    root: &Path,
    prefix: &str,
    found: &mut Vec<(String, PathBuf, u64)>,
    wanted: impl Fn(&str) -> bool,
) -> std::io::Result<()> {
    let mut waiting = vec![(root.to_owned(), prefix.to_owned(), 0)];
    while let Some((folder, prefix, depth)) = waiting.pop() {
        let entries = match std::fs::read_dir(&folder) {
            Ok(entries) => entries,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => continue,
            Err(e) => return Err(e),
        };
        for entry in entries {
            let entry = entry?;
            let Ok(name) = entry.file_name().into_string() else {
                continue;
            };
            let kind = entry.file_type()?;
            let path = format!("{prefix}/{name}");
            if kind.is_dir() {
                if depth < 16 && (depth > 0 || wanted(&name)) {
                    waiting.push((entry.path(), path, depth + 1));
                }
            } else if kind.is_file() {
                match entry.metadata() {
                    Ok(meta) => found.push((path, entry.path(), meta.len())),
                    Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
                    Err(e) => return Err(e),
                }
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Settings a load leaves alone: they describe this unit, or what is sounding.
    const UNIT_ONLY: [&str; 8] = [
        "metronome.json",
        "native-defaults.json",
        "player.json",
        "protect.json",
        "setup.json",
        "tempo.json",
        "unit-levels.json",
        "unit-levels.transpose.json",
    ];

    #[test]
    fn private_and_unknown_files_never_belong() {
        for name in [
            "presets/accounts/tone3000-account.json",
            "presets/assistants.json",
            "presets/control-audit/1.json",
            "presets/monitor-history/1.json",
            "presets/boot-audio.json",
            "presets/last-rig-session.json",
            "presets/rig-sessions/a.json",
            "presets/.library.lock",
            "presets/something-new.json",
            "media/chord-sheets.json",
            "media/store.json",
            "media/incoming/01J00000000000000000000000.part",
            "media/quarantine/a/REASON",
            "etc/passwd",
        ] {
            assert_eq!(belongs(name), Belongs::No, "{name}");
        }
    }

    #[test]
    fn a_file_leads_to_the_item_that_is_moved_as_a_whole() {
        let hash = "a".repeat(64);
        let id = "01J00000000000000000000000";
        for (name, kind, root) in [
            (
                format!("presets/{hash}.t3kpreset"),
                Kind::Original,
                format!("presets/{hash}.t3kpreset"),
            ),
            (
                format!("presets/bundles/{hash}/assets/cab.wav"),
                Kind::Rig,
                format!("presets/bundles/{hash}"),
            ),
            (
                format!("media/assets/{id}/stems/drums.f32"),
                Kind::Recording,
                format!("media/assets/{id}"),
            ),
            (
                format!("media/songs/{id}/splits/{id}/drums.f32"),
                Kind::Stems,
                format!("media/songs/{id}/splits/{id}"),
            ),
            (
                format!("media/songs/{id}/mixes/{id}.json"),
                Kind::Mix,
                format!("media/songs/{id}/mixes/{id}.json"),
            ),
        ] {
            assert_eq!(belongs(&name), Belongs::To { kind, root: &root }, "{name}");
        }
    }

    #[test]
    fn every_setting_kept_by_the_unit_is_also_saved() {
        assert!(UNIT_ONLY.iter().all(|name| SETTINGS.contains(name)));
    }
}
