// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Check the GitHub workflows with a pinned actionlint, kept in .tools.
//! https://github.com/rhysd/actionlint
use crate::publish_files::digest;
use std::{env, fs, path::Path, process::Command};

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
const VERSION: &str = "1.7.12";

/// The archive for this computer and its SHA-256.
fn archive(system: &str, processor: &str) -> Result<(String, &'static str)> {
    let (name, sum) = match (system, processor) {
        ("linux", "x86_64") => (
            "linux_amd64",
            "8aca8db96f1b94770f1b0d72b6dddcb1ebb8123cb3712530b08cc387b349a3d8",
        ),
        ("linux", "aarch64") => (
            "linux_arm64",
            "325e971b6ba9bfa504672e29be93c24981eeb1c07576d730e9f7c8805afff0c6",
        ),
        ("macos", "aarch64") => (
            "darwin_arm64",
            "aba9ced2dee8d27fecca3dc7feb1a7f9a52caefa1eb46f3271ea66b6e0e6953f",
        ),
        ("macos", "x86_64") => (
            "darwin_amd64",
            "5b44c3bc2255115c9b69e30efc0fecdf498fdb63c5d58e17084fd5f16324c644",
        ),
        _ => return Err("actionlint is pinned for Linux and macOS only".into()),
    };
    Ok((format!("actionlint_{VERSION}_{name}.tar.gz"), sum))
}

fn run(command: &mut Command) -> Result<()> {
    if !command.status()?.success() {
        return Err(format!("Failed: {command:?}").into());
    }
    Ok(())
}

pub fn check() -> Result<()> {
    let folder = Path::new(".tools").join(format!("actionlint-{VERSION}"));
    let program = folder.join("actionlint");
    if !program.is_file() {
        let (name, sum) = archive(env::consts::OS, env::consts::ARCH)?;
        fs::create_dir_all(&folder)?;
        let download = folder.join(&name);
        run(Command::new("curl")
            .args(["--fail", "--silent", "--show-error", "--location"])
            .args(["--retry", "3", "--output"])
            .arg(&download)
            .arg(format!(
                "https://github.com/rhysd/actionlint/releases/download/v{VERSION}/{name}"
            )))?;
        if digest(&download)? != sum {
            fs::remove_file(&download)?;
            return Err("The actionlint download does not match its pinned checksum".into());
        }
        run(Command::new("tar")
            .arg("-xzf")
            .arg(&download)
            .arg("-C")
            .arg(&folder)
            .arg("actionlint"))?;
        fs::remove_file(&download)?;
    }
    run(&mut Command::new(program))?;
    println!("Checked the GitHub workflows with actionlint {VERSION}");
    Ok(())
}

#[test]
fn names_one_archive_for_each_supported_computer() {
    assert_eq!(
        archive("linux", "aarch64").unwrap().0,
        "actionlint_1.7.12_linux_arm64.tar.gz"
    );
    assert!(archive("windows", "x86_64").is_err());
}
