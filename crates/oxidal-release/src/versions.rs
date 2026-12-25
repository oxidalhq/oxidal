// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Read and change the one product version. See docs/development.md.
use std::{collections::BTreeMap, fs, path::Path};

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
type Changes = BTreeMap<String, String>;

fn replace(text: &str, old: &str, new: &str) -> Result<String> {
    if text.matches(old).count() != 1 {
        return Err(format!("Expected one occurrence of {old}").into());
    }
    Ok(text.replacen(old, new, 1))
}

/// The version of the checkout this runs in.
pub fn current() -> Result<String> {
    Ok(fs::read_to_string("os/VERSION")?.trim_end().to_owned())
}

/// Every file that names the version, with its text for `next`.
pub fn changes(next: &str) -> Result<Changes> {
    let current = current()?;
    let mut edits = Changes::new();
    let mut update = |file: &str, old: &str, new: &str| -> Result<()> {
        let text = fs::read_to_string(file)?;
        edits.insert(file.to_owned(), replace(&text, old, new)?);
        Ok(())
    };
    for file in [
        "package.json",
        "apps/web/package.json",
        "apps/storybook/package.json",
        "packages/ui/package.json",
        "os/manifests/base.json",
    ] {
        update(
            file,
            &format!("\"version\": \"{current}\""),
            &format!("\"version\": \"{next}\""),
        )?;
    }
    for effect in ["hold", "pitch", "swell"] {
        update(
            &format!("native/{effect}/CMakeLists.txt"),
            &format!(" VERSION {current} "),
            &format!(" VERSION {next} "),
        )?;
    }
    update("os/VERSION", &format!("{current}\n"), &format!("{next}\n"))?;
    let mut lock = fs::read_to_string("Cargo.lock")?;
    let mut paths = vec!["Cargo.toml".to_string()];
    for entry in fs::read_dir("crates")? {
        let entry = entry?;
        if !entry.path().join("Cargo.toml").is_file() {
            continue;
        }
        let name = entry
            .file_name()
            .into_string()
            .map_err(|_| "Invalid crate path")?;
        let file = format!("crates/{name}/Cargo.toml");
        let contents = fs::read_to_string(&file)?;
        if !contents.lines().any(|l| l == "version.workspace = true") {
            return Err(format!("Version must be inherited in {file}").into());
        }
        let pair = |v: &str| format!("name = \"{name}\"\nversion = \"{v}\"");
        lock = replace(&lock, &pair(&current), &pair(next))?;
        paths.push(file);
    }
    edits.insert("Cargo.lock".into(), lock);
    for file in paths {
        let original = fs::read_to_string(&file)?;
        let from = format!("version = \"{current}\"");
        let to = format!("version = \"{next}\"");
        let mut changed = String::new();
        for line in original.split_inclusive('\n') {
            if (file == "Cargo.toml" && line.starts_with("version = "))
                || (line.starts_with("oxidal-") && line.contains("version = "))
            {
                changed += &replace(line, &from, &to)?;
            } else {
                changed += line;
            }
        }
        if changed != original {
            edits.insert(file, changed);
        }
    }
    Ok(edits)
}

pub fn entry(log: &str, version: &str) -> Result<String> {
    let header = format!("# Oxidal {version}\n");
    if !log.starts_with(&header) || log.matches(&header).count() != 1 {
        return Err("Missing or duplicate changelog heading".into());
    }
    let first = log
        .split_once("\n# Oxidal ")
        .map_or(log, |(first, _)| first);
    if first
        .strip_prefix(&header)
        .unwrap_or_default()
        .trim()
        .is_empty()
    {
        return Err("Empty release entry".into());
    }
    Ok(format!("{}\n", first.trim_end()))
}

pub fn check() -> Result<()> {
    let current = current()?;
    if current != env!("CARGO_PKG_VERSION") {
        return Err("os/VERSION and Cargo.toml name different versions".into());
    }
    changes(&current)?;
    if Path::new("CHANGELOG.md").exists() {
        entry(&fs::read_to_string("CHANGELOG.md")?, &current)?;
    }
    println!("Verified Oxidal {current} package versions");
    Ok(())
}

#[test]
fn exact_entry() {
    let first = "# Oxidal 1.0.1\n\n## Fixed\n\n- Fix.\n";
    assert_eq!(
        entry(&format!("{first}\n# Oxidal 1.0.0\n\nInitial.\n"), "1.0.1").unwrap(),
        first
    );
    assert!(entry(first, "2.0.0").is_err());
    assert!(entry("# Oxidal 1.0.0\n", "1.0.0").is_err());
    assert!(entry(&first.repeat(2), "1.0.1").is_err());
}
