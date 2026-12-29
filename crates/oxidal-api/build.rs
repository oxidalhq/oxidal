// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

fn main() {
    // The daemon can use the native renderer directly. Cargo does not
    // propagate the adapter crate's runtime search path to its consumers.
    println!("cargo:rerun-if-env-changed=OXIDAL_TONE3000_RELOCATABLE");
    if std::env::var_os("OXIDAL_TONE3000_RELOCATABLE").is_some()
        && std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("linux")
    {
        println!("cargo:rustc-link-arg-bin=oxidald=-Wl,-rpath,$ORIGIN/../lib");
    }
}
