// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Saving the whole library as one file, and loading such a file.
//! @see docs/library.md#library-backup
mod check;
mod contents;
mod join;
mod load;
mod save;
mod tar;

pub(super) use join::recover;
pub(super) use load::{Loads, append, apply, cancel, create, read};
pub use load::{RestoreRequest, RestoreStatus};
pub use save::BackupSizes;
pub(super) use save::{file_name, library, preset, sizes};

const BUSY: &str = "Another backup is already in progress";

#[cfg(test)]
mod tests;
