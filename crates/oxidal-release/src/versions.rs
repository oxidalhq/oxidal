// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Prepare the version commit before building the release archives.
use std::{collections::BTreeMap, fs, path::Path, process::Command};

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
const CURRENT: &str = env!("CARGO_PKG_VERSION");
type Changes = BTreeMap<String, String>;

fn replace(text: &str, old: &str, new: &str) -> Result<String> {
    if text.matches(old).count() != 1 {
        return Err(format!("Expected one occurrence of {old}").into());
    }
    Ok(text.replacen(old, new, 1))
}

fn versions(next: &str) -> Result<Changes> {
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
            &format!("\"version\": \"{CURRENT}\""),
            &format!("\"version\": \"{next}\""),
        )?;
    }
    for effect in ["hold", "pitch", "swell"] {
        update(
            &format!("native/{effect}/CMakeLists.txt"),
            &format!(" VERSION {CURRENT} "),
            &format!(" VERSION {next} "),
        )?;
    }
    update("os/VERSION", &format!("{CURRENT}\n"), &format!("{next}\n"))?;
    let manifest = ".release-please-manifest.json";
    let mut text = fs::read_to_string(manifest)?;
    for key in [".", "apps/web", "os"] {
        text = replace(
            &text,
            &format!("\"{key}\": \"{CURRENT}\""),
            &format!("\"{key}\": \"{next}\""),
        )?;
    }
    edits.insert(manifest.into(), text);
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
        lock = replace(&lock, &pair(CURRENT), &pair(next))?;
        paths.push(file);
    }
    edits.insert("Cargo.lock".into(), lock);
    for file in paths {
        let original = fs::read_to_string(&file)?;
        let from = format!("version = \"{CURRENT}\"");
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
    versions(CURRENT)?;
    if Path::new("CHANGELOG.md").exists() {
        entry(&fs::read_to_string("CHANGELOG.md")?, CURRENT)?;
    }
    println!("Verified Oxidal {CURRENT} package versions");
    Ok(())
}

pub fn prepare(args: &[String]) -> Result<()> {
    let apply = args.last().is_some_and(|v| v == "--apply");
    let args = if apply { &args[..args.len() - 1] } else { args };
    let git = |args: &[&str]| -> Result<String> {
        let output = Command::new("git").args(args).output()?;
        if !output.status.success() {
            return Err("Cannot inspect release history".into());
        }
        Ok(String::from_utf8(output.stdout)?.trim().to_owned())
    };
    if git(&["rev-parse", "--is-shallow-repository"])? != "false" {
        return Err("Fetch full release history".into());
    }
    let (next, log) = match args {
        [first, version, file] if first == "--first" && version == "1.0.0" => {
            if !git(&["tag", "--list", "v[0-9]*"])?.is_empty()
                || Path::new("CHANGELOG.md").exists()
                || !CURRENT.starts_with("0.")
            {
                return Err("First release already exists".into());
            }
            let body = fs::read_to_string(file)?;
            if entry(&body, version)? != body {
                return Err("Expected a single formatted changelog entry".into());
            }
            (version.clone(), body)
        }
        [] => {
            let plan = super::candidate(Path::new("."))?;
            if plan["previous_tag"] != format!("v{CURRENT}") {
                return Err("Latest tag and package version differ".into());
            }
            if plan["release_required"] != true {
                return Err("No release required".into());
            }
            let next = plan["version"]
                .as_str()
                .ok_or("Missing version")?
                .to_string();
            let notes = plan["notes"].as_str().ok_or("Missing notes")?;
            let previous = fs::read_to_string("CHANGELOG.md")?;
            entry(&previous, CURRENT)?;
            let log = format!("# Oxidal {next}\n\n{}\n\n{previous}", notes.trim());
            entry(&log, &next)?;
            (next, log)
        }
        _ => return Err("Usage: prepare [--first 1.0.0 <reviewed-markdown>] [--apply]".into()),
    };
    if !git(&["tag", "--list", &format!("v{next}")])?.is_empty() {
        return Err("Release tag already exists".into());
    }
    let mut edits = versions(&next)?;
    edits.insert("CHANGELOG.md".into(), log);
    println!("Oxidal {CURRENT} -> {next} ({} files)", edits.len());
    if apply
        && (git(&["branch", "--show-current"])? != "main"
            || !git(&["status", "--porcelain"])?.is_empty())
    {
        return Err("Apply only on clean main".into());
    }
    for (path, content) in edits {
        println!("{path}");
        if apply {
            fs::write(path, content)?;
        }
    }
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
