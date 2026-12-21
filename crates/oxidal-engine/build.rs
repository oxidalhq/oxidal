// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

// Cargo does not propagate a dependency's binary rpath to this crate's examples
// or future worker. Reuse the adapter's checked local/relocatable link policy.
include!("../oxidal-tone3000/build.rs");
