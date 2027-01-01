// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! The free space on the card is the only limit to how much a library holds.
//! @see docs/library.md
use crate::{Error, Result};
use std::path::Path;

/// Stays free, so the system can still write while the rig plays. Songs and
/// recordings stop earlier, at 1 GB, so they never keep a preset from saving.
const KEEP_FREE: u64 = 256 * 1024 * 1024;
/// A library file larger than this is damaged, not full: one entry takes about
/// a hundred bytes. It protects the memory, not the card.
pub(crate) const LIBRARY_FILE_BYTES: u64 = 256 * 1024 * 1024;

/// Refuses to write `bytes` into `folder` when the card is almost full.
pub fn admit(folder: &Path, bytes: u64) -> Result<()> {
    // The folder may not exist before its first file.
    let existing = folder.ancestors().find(|path| path.exists());
    let Some((free, total)) = existing.and_then(space) else {
        return Ok(());
    };
    if fits(free, total, bytes) {
        Ok(())
    } else {
        Err(Error::Invalid(
            "The storage is almost full. Delete songs, recordings or presets, then try again",
        ))
    }
}
fn fits(free: u64, total: u64, bytes: u64) -> bool {
    free.saturating_sub(KEEP_FREE.min(total / 20)) >= bytes
}
#[cfg(unix)]
fn space(path: &Path) -> Option<(u64, u64)> {
    let stat = nix::sys::statvfs::statvfs(path).ok()?;
    let block = stat.fragment_size() as u64;
    Some((
        (stat.blocks_available() as u64).saturating_mul(block),
        (stat.blocks() as u64).saturating_mul(block),
    ))
}
#[cfg(not(unix))]
fn space(_: &Path) -> Option<(u64, u64)> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    const GB: u64 = 1024 * 1024 * 1024;

    #[test]
    fn only_the_free_space_decides() {
        assert!(fits(GB, 32 * GB, 100));
        assert!(fits(900 * GB, 1000 * GB, 800 * GB));
        // 256 MB stay free on a large card, and 5% on a small one.
        assert!(!fits(KEEP_FREE, 32 * GB, 1));
        assert!(fits(KEEP_FREE + 1, 32 * GB, 1));
        assert!(fits(GB / 16, GB, 100));
    }
    #[test]
    fn a_folder_that_does_not_exist_yet_is_measured_by_its_parent() {
        let folder = std::env::temp_dir().join("oxidal-no-such-folder/deep/er");
        assert!(admit(&folder, 1).is_ok());
        assert!(admit(&folder, u64::MAX).is_err() || cfg!(not(unix)));
    }
}
