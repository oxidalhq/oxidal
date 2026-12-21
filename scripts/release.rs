#!/usr/bin/env rust-script
// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Release entry point shared by local use and GitHub Actions.
//! The release tool uses the repository's Cargo.lock.
use std::{
    env,
    process::{self, Command},
};

fn main() {
    let status = Command::new("cargo")
        .args(["run", "--locked", "--quiet", "-p", "oxidal-release", "--"])
        .args(env::args_os().skip(1))
        .status()
        .expect("Could not start the Oxidal release tool");
    process::exit(status.code().unwrap_or(1));
}
