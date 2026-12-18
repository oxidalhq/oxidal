#!/usr/bin/env rust-script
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
