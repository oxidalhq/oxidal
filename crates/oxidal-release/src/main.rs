// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

mod appliance;
mod archives;
mod bundle;
mod linux;
mod package;
mod package_test;
mod start;
mod versions;
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeSet,
    env, fs,
    path::{Component, Path, PathBuf},
    process::{self, Command},
};

fn inventory(
    base: &Path,
    dir: &Path,
    files: &mut BTreeSet<String>,
) -> Result<(), Box<dyn std::error::Error>> {
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        let path = entry.path();
        let kind = entry.file_type()?;
        if kind.is_dir() {
            inventory(base, &path, files)?;
        } else if kind.is_file() {
            let name = path
                .strip_prefix(base)?
                .to_str()
                .ok_or("Invalid filename")?
                .replace('\\', "/");
            if name != "manifest.json" {
                files.insert(name);
            }
        } else {
            return Err(format!("Unsupported bundle entry: {}", path.display()).into());
        }
    }
    Ok(())
}

// Release bundles and their source commit must agree. See docs/architecture.md.
fn verify(
    directory: &Path,
    expected_commit: Option<&str>,
) -> Result<usize, Box<dyn std::error::Error>> {
    let manifest: serde_json::Value =
        serde_json::from_slice(&fs::read(directory.join("manifest.json"))?)?;
    if manifest["format"].as_u64() != Some(2) {
        return Err("Invalid bundle manifest format".into());
    }
    let commit = manifest["source_revision"]
        .as_str()
        .filter(|s| !s.is_empty())
        .ok_or("Missing source revision")?;
    if expected_commit.is_some_and(|expected| expected != commit) {
        return Err("Bundle commit does not match the expected commit".into());
    }
    let files = manifest["files"]
        .as_object()
        .ok_or("Missing bundle file inventory")?;
    for key in [".", "apps/web", "os"] {
        if manifest["versions"][key] != env!("CARGO_PKG_VERSION") {
            return Err(format!("Unexpected release version for {key}").into());
        }
    }
    match (
        manifest["target"].as_str(),
        manifest["engine_available"].as_bool(),
    ) {
        (Some("linux-arm64" | "linux-x64"), Some(true)) => appliance::check(files)?,
        _ => return Err("Unsupported platform or engine configuration".into()),
    }
    for name in ["bin/oxidald", "ui/index.html"] {
        if !files.contains_key(name) {
            return Err(format!("Missing required file: {name}").into());
        }
    }
    let mut present = BTreeSet::new();
    inventory(directory, directory, &mut present)?;
    if present != files.keys().cloned().collect() {
        return Err("Bundle contents differ from the manifest".into());
    }
    let base = fs::canonicalize(directory)?;
    for (name, expected) in files {
        let path = Path::new(name);
        if path
            .components()
            .any(|c| !matches!(c, Component::Normal(_)))
        {
            return Err(format!("Invalid manifest path: {name}").into());
        }
        let file = directory.join(path);
        if !fs::canonicalize(&file)?.starts_with(&base) {
            return Err(format!("File escapes bundle: {name}").into());
        }
        if !fs::symlink_metadata(&file)?.file_type().is_file() {
            return Err(format!("Not a regular file: {name}").into());
        }
        let actual = format!("{:x}", Sha256::digest(fs::read(file)?));
        if expected.as_str() != Some(&actual) {
            return Err(format!("Checksum mismatch: {name}").into());
        }
    }
    Ok(files.len())
}
fn internal_scope(prefix: &str) -> bool {
    let scope = prefix
        .trim_end_matches('!')
        .split_once('(')
        .and_then(|(_, scope)| scope.strip_suffix(')'));
    matches!(scope, Some("ci" | "release" | "storybook" | "test"))
}

fn next_version(version: &str, titles: &[String]) -> Result<String, Box<dyn std::error::Error>> {
    let parts: Vec<u64> = version
        .split('.')
        .map(|part| {
            if part.is_empty()
                || (part.len() > 1 && part.starts_with('0'))
                || !part.bytes().all(|byte| byte.is_ascii_digit())
            {
                return Err("Invalid version component");
            }
            part.parse().map_err(|_| "Version component is too large")
        })
        .collect::<Result<_, _>>()?;
    let [major, minor, patch] = parts.as_slice() else {
        return Err("Version must be major.minor.patch".into());
    };
    let mut bump = 0;
    for title in titles {
        let Some((kind, _)) = title.split_once(": ") else {
            continue;
        };
        if internal_scope(kind) {
            continue;
        }
        let breaking = kind.ends_with('!');
        let kind = kind.trim_end_matches('!').split('(').next().unwrap_or("");
        if breaking {
            bump = bump.max(if *major == 0 { 2 } else { 3 });
        } else if kind == "feat" {
            bump = bump.max(2);
        } else if matches!(kind, "fix" | "perf") {
            bump = bump.max(1);
        }
    }
    Ok(match bump {
        3 => format!(
            "{}.0.0",
            major.checked_add(1).ok_or("Major version overflow")?
        ),
        2 => format!(
            "{}.{}.0",
            major,
            minor.checked_add(1).ok_or("Minor version overflow")?
        ),
        1 => format!(
            "{}.{}.{}",
            major,
            minor,
            patch.checked_add(1).ok_or("Patch version overflow")?
        ),
        _ => version.to_owned(),
    })
}

// Only player-facing changes belong in generated notes. The first 1.0.0
// release is written separately by the owner, so this is a preview only.
fn release_notes(titles: &[String]) -> String {
    let mut sections: [Vec<&str>; 3] = [Vec::new(), Vec::new(), Vec::new()];
    for title in titles {
        let Some((kind, description)) = title.split_once(": ") else {
            continue;
        };
        if internal_scope(kind) {
            continue;
        }
        let kind = kind.trim_end_matches('!').split('(').next().unwrap_or("");
        let section = match kind {
            "feat" => 0,
            "fix" => 1,
            "perf" => 2,
            _ => continue,
        };
        let description = description.trim();
        if !description.is_empty() && !sections[section].contains(&description) {
            sections[section].push(description);
        }
    }
    let mut output = String::new();
    for (heading, entries) in ["Features", "Fixes", "Performance"]
        .into_iter()
        .zip(sections)
    {
        if entries.is_empty() {
            continue;
        }
        output.push_str(&format!("## {heading}\n\n"));
        for entry in entries {
            output.push_str(&format!("- {entry}\n"));
        }
        output.push('\n');
    }
    output
}

fn titles_since(repo: &Path, since: &str) -> Result<Vec<String>, Box<dyn std::error::Error>> {
    let revision = Command::new("git")
        .arg("-C")
        .arg(repo)
        .args(["rev-parse", "--verify", "--quiet", "--end-of-options"])
        .arg(format!("{since}^{{commit}}"))
        .output()?;
    if !revision.status.success() {
        return Err(format!("Release reference not found: {since}").into());
    }
    let revision = String::from_utf8(revision.stdout)?.trim().to_owned();
    let ancestor = Command::new("git")
        .arg("-C")
        .arg(repo)
        .args(["merge-base", "--is-ancestor", &revision, "HEAD"])
        .status()?;
    if !ancestor.success() {
        return Err(format!("Release reference is not an ancestor of HEAD: {since}").into());
    }
    let history = Command::new("git")
        .arg("-C")
        .arg(repo)
        .args(["log", "--format=%s"])
        .arg(format!("{revision}..HEAD"))
        .arg("--")
        .output()?;
    if !history.status.success() {
        return Err("Could not read release history".into());
    }
    Ok(String::from_utf8(history.stdout)?
        .lines()
        .map(str::to_owned)
        .collect())
}

fn plan_since(repo: &Path, release: &str) -> Result<String, Box<dyn std::error::Error>> {
    let version = release
        .strip_prefix('v')
        .ok_or("Release tag must start with v")?;
    next_version(
        version,
        &titles_since(repo, &format!("refs/tags/{release}"))?,
    )
}

fn latest_release(repo: &Path) -> Result<String, Box<dyn std::error::Error>> {
    let result = Command::new("git")
        .arg("-C")
        .arg(repo)
        .args([
            "describe",
            "--tags",
            "--first-parent",
            "--match",
            "v[0-9]*",
            "--abbrev=0",
        ])
        .output()?;
    if !result.status.success() {
        return Err("No release tag found on the first-parent history".into());
    }
    let tag = String::from_utf8(result.stdout)?.trim().to_owned();
    let version = tag.strip_prefix('v').ok_or("Invalid release tag")?;
    // Refuse prerelease or malformed tags rather than planning from one silently.
    next_version(version, &[])?;
    Ok(tag)
}

fn candidate(repo: &Path) -> Result<serde_json::Value, Box<dyn std::error::Error>> {
    let tag = latest_release(repo)?;
    let status = Command::new("git")
        .arg("-C")
        .arg(repo)
        .args(["status", "--porcelain", "--untracked-files=normal"])
        .output()?;
    if !status.status.success() {
        return Err("Could not inspect the working tree".into());
    }
    if !status.stdout.is_empty() {
        return Err("Release candidate requires a clean working tree".into());
    }
    let head = Command::new("git")
        .arg("-C")
        .arg(repo)
        .args(["rev-parse", "--verify", "HEAD"])
        .output()?;
    if !head.status.success() {
        return Err("Could not identify the current commit".into());
    }
    let revision = String::from_utf8(head.stdout)?.trim().to_owned();
    let titles = titles_since(repo, &tag)?;
    let previous = tag.strip_prefix('v').ok_or("Invalid release tag")?;
    let version = next_version(previous, &titles)?;
    Ok(serde_json::json!({
        "previous_tag": tag,
        "source_revision": revision,
        "release_required": version != previous,
        "version": version,
        "notes": release_notes(&titles),
    }))
}
fn main() {
    let args: Vec<_> = env::args().skip(1).collect();
    if let Some((command, rest)) = args.split_first() {
        let result = match command.as_str() {
            "assemble" if rest.len() == 2 => {
                Some(archives::assemble(Path::new(&rest[0]), Path::new(&rest[1])))
            }
            "bundle" => Some(bundle::build(rest)),
            "build-linux" => Some(linux::build(rest)),
            "test-packages" => {
                Some(package_test::test(rest).map_err(|error| error.to_string().into()))
            }
            "package" if rest.is_empty() => Some(package::build()),
            "test-linux" if rest.is_empty() => {
                Some(start::test().map_err(|error| error.to_string().into()))
            }
            "prepare" => Some(versions::prepare(rest)),
            "check-versions" if rest.is_empty() => Some(versions::check()),
            "entry" if rest.is_empty() => Some((|| {
                let text = fs::read_to_string("CHANGELOG.md")?;
                print!("{}", versions::entry(&text, env!("CARGO_PKG_VERSION"))?);
                Ok(())
            })()),
            _ => None,
        };
        if let Some(result) = result {
            if let Err(e) = result {
                eprintln!("{e}");
                process::exit(1);
            }
            return;
        }
    }
    if args.first().map(String::as_str) == Some("candidate") && args.len() == 1 {
        match candidate(Path::new(".")) {
            Ok(plan) => println!("{}", serde_json::to_string_pretty(&plan).unwrap()),
            Err(error) => {
                eprintln!("Candidate preview failed: {error}");
                process::exit(1);
            }
        }
        return;
    }
    if args.first().map(String::as_str) == Some("notes") {
        if args.get(1).map(String::as_str) == Some("--latest") {
            if args.len() != 2 {
                eprintln!("Usage: rust-script scripts/release.rs notes --latest");
                process::exit(2);
            }
            match latest_release(Path::new(".")).and_then(|tag| titles_since(Path::new("."), &tag))
            {
                Ok(titles) => print!("{}", release_notes(&titles)),
                Err(error) => {
                    eprintln!("Release notes failed: {error}");
                    process::exit(1);
                }
            }
            return;
        }
        if args.get(1).map(String::as_str) == Some("--since") {
            if args.len() != 3 {
                eprintln!("Usage: rust-script scripts/release.rs notes --since <release-ref>");
                process::exit(2);
            }
            match titles_since(Path::new("."), &args[2]) {
                Ok(titles) => print!("{}", release_notes(&titles)),
                Err(error) => {
                    eprintln!("Release notes failed: {error}");
                    process::exit(1);
                }
            }
            return;
        }
        print!("{}", release_notes(&args[1..]));
        return;
    }
    if args.first().map(String::as_str) == Some("plan")
        && args.get(1).map(String::as_str) == Some("--latest")
        && args.len() == 2
    {
        match latest_release(Path::new(".")).and_then(|tag| plan_since(Path::new("."), &tag)) {
            Ok(version) => println!("{version}"),
            Err(error) => {
                eprintln!("Version planning failed: {error}");
                process::exit(1);
            }
        }
        return;
    }
    if args.first().map(String::as_str) == Some("plan")
        && args.get(1).map(String::as_str) == Some("--since")
    {
        if args.len() != 3 {
            eprintln!("Usage: rust-script scripts/release.rs plan --since <release-tag>");
            process::exit(2);
        }
        match plan_since(Path::new("."), &args[2]) {
            Ok(version) => println!("{version}"),
            Err(error) => {
                eprintln!("Version planning failed: {error}");
                process::exit(1);
            }
        }
        return;
    }
    if args.first().map(String::as_str) == Some("plan") && args.len() >= 2 {
        match next_version(&args[1], &args[2..]) {
            Ok(version) => println!("{version}"),
            Err(error) => {
                eprintln!("Version planning failed: {error}");
                process::exit(1);
            }
        }
        return;
    }
    if args.first().map(String::as_str) != Some("verify") || !(2..=3).contains(&args.len()) {
        eprintln!(
            "Usage: rust-script scripts/release.rs build-linux [arm64] [x64] [--allow-modified] | test-linux | bundle [--allow-modified] | prepare [--first 1.0.0 <file>] [--apply] | check-versions | entry | assemble <downloads> <output> | verify <bundle-directory> [expected-commit] | candidate | plan <version> [commit-title...] | plan --since <release-tag> | plan --latest | notes [commit-title...] | notes --since <release-ref> | notes --latest"
        );
        process::exit(2);
    }
    match verify(&PathBuf::from(&args[1]), args.get(2).map(String::as_str)) {
        Ok(count) => println!("Verified {count} bundle files."),
        Err(error) => {
            eprintln!("Bundle verification failed: {error}");
            process::exit(1);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn plans_stable_and_pre_release_versions() {
        assert_eq!(
            next_version("0.1.0", &["feat(ui): add control".into()]).unwrap(),
            "0.2.0"
        );
        assert_eq!(
            next_version("1.2.3", &["fix!: change contract".into()]).unwrap(),
            "2.0.0"
        );
        assert_eq!(
            next_version("1.2.3", &["docs: improve guide".into()]).unwrap(),
            "1.2.3"
        );
        assert_eq!(
            next_version("1.2.3", &["feat(release): automate publishing".into()]).unwrap(),
            "1.2.3"
        );
        assert_eq!(
            next_version("1.2.3", &["fix(deps): update a vulnerable package".into()]).unwrap(),
            "1.2.4"
        );
        assert!(next_version("wrong", &[]).is_err());
        assert!(next_version("01.2.3", &[]).is_err());
        assert!(next_version("1.2.18446744073709551615", &["fix: x".into()]).is_err());
    }

    #[test]
    fn notes_include_player_changes_and_omit_internal_work() {
        let titles = [
            "fix(audio): restore playback",
            "ci: update runner",
            "feat!: add scenes",
            "perf: load presets faster",
            "feat(release): automate publishing",
            "fix(deps): update a vulnerable package",
            "docs: update guide",
            "not a conventional commit",
        ]
        .map(str::to_owned);
        assert_eq!(
            release_notes(&titles),
            "## Features\n\n- add scenes\n\n## Fixes\n\n- restore playback\n- update a vulnerable package\n\n## Performance\n\n- load presets faster\n\n"
        );
        assert!(release_notes(&["ci: update runner".into()]).is_empty());
    }

    #[test]
    fn reads_changes_after_a_release_reference() {
        let dir = env::temp_dir().join(format!(
            "oxidal-release-history-{}-{}",
            process::id(),
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(&dir).unwrap();
        let git = |args: &[&str]| {
            assert!(
                Command::new("git")
                    .arg("-C")
                    .arg(&dir)
                    .args(args)
                    .status()
                    .unwrap()
                    .success()
            );
        };
        git(&["init", "-q", "-b", "main"]);
        assert!(latest_release(&dir).is_err());
        let commit = |title| {
            git(&[
                "-c",
                "user.name=Release test",
                "-c",
                "user.email=release-test@example.invalid",
                "commit",
                "--allow-empty",
                "-qm",
                title,
            ]);
        };
        commit("feat: before release");
        git(&["tag", "v1.0.0"]);
        commit("fix: after release");
        assert_eq!(
            titles_since(&dir, "v1.0.0").unwrap(),
            ["fix: after release"]
        );
        assert_eq!(plan_since(&dir, "v1.0.0").unwrap(), "1.0.1");
        assert_eq!(latest_release(&dir).unwrap(), "v1.0.0");
        let plan = candidate(&dir).unwrap();
        assert_eq!(plan["previous_tag"], "v1.0.0");
        assert_eq!(plan["version"], "1.0.1");
        assert_eq!(plan["release_required"], true);
        assert_eq!(plan["notes"], "## Fixes\n\n- after release\n\n");
        git(&["checkout", "-qb", "feature"]);
        commit("feat: add feature");
        git(&["checkout", "-q", "main"]);
        git(&[
            "-c",
            "user.name=Release test",
            "-c",
            "user.email=release-test@example.invalid",
            "merge",
            "--no-ff",
            "-qm",
            "feat: add feature",
            "feature",
        ]);
        let notes = release_notes(&titles_since(&dir, "v1.0.0").unwrap());
        assert_eq!(notes.matches("- add feature").count(), 1);
        assert_eq!(plan_since(&dir, "v1.0.0").unwrap(), "1.1.0");
        fs::write(dir.join("untracked"), b"not committed").unwrap();
        assert!(candidate(&dir).is_err());
        assert!(plan_since(&dir, "1.0.0").is_err());
        assert!(titles_since(&dir, "missing").is_err());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn verifies_files_and_rejects_tampering_and_wrong_commit() {
        let dir = env::temp_dir().join(format!(
            "oxidal-release-test-{}-{}",
            process::id(),
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let mut files = serde_json::Map::new();
        for name in appliance::required() {
            let file = dir.join(&name);
            fs::create_dir_all(file.parent().unwrap()).unwrap();
            fs::write(&file, &name).unwrap();
            let digest = format!("{:x}", Sha256::digest(&name));
            files.insert(name, digest.into());
        }
        let count = files.len();
        let version = env!("CARGO_PKG_VERSION");
        let mut manifest = serde_json::json!({
            "format": 2,
            "target": "linux-x64",
            "engine_available": false,
            "versions": {".": version, "apps/web": version, "os": version},
            "source_revision": "abc",
            "files": files,
        });
        fs::write(dir.join("manifest.json"), manifest.to_string()).unwrap();
        assert!(verify(&dir, Some("abc")).is_err(), "preview without audio");
        manifest["engine_available"] = true.into();
        fs::write(dir.join("manifest.json"), manifest.to_string()).unwrap();
        assert_eq!(verify(&dir, Some("abc")).unwrap(), count);
        assert!(verify(&dir, Some("wrong")).is_err());
        fs::write(dir.join("extra"), b"unlisted").unwrap();
        assert!(verify(&dir, Some("abc")).is_err());
        fs::remove_file(dir.join("extra")).unwrap();
        fs::write(dir.join("bin/oxidald"), b"changed").unwrap();
        assert!(verify(&dir, Some("abc")).is_err());
        fs::remove_dir_all(dir).unwrap();
    }
}
