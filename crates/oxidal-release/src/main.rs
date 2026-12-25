// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

mod appliance;
mod bundle;
mod candidate;
mod image;
mod image_lists;
mod image_sources;
mod image_start;
mod licences;
mod linux;
mod package;
mod package_test;
mod publish;
mod publish_files;
mod publish_inventory;
mod publish_workflows;
mod start;
mod versions;
use candidate::{latest_release, plan_since, titles_since};
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeSet,
    env, fs,
    path::{Component, Path, PathBuf},
    process,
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
    // Every change is released. Its title only decides the size of the step.
    let mut bump = u8::from(!titles.is_empty());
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

// The notes list every change since the last release.
fn release_notes(titles: &[String]) -> String {
    let mut sections: [Vec<String>; 6] = Default::default();
    for title in titles {
        let (kind, description) = title.split_once(": ").unwrap_or(("", title));
        let section = match kind.split('(').next().unwrap_or("") {
            _ if internal_scope(kind) => 5,
            _ if kind.ends_with('!') => 0,
            "feat" => 1,
            "fix" => 2,
            "perf" => 3,
            "docs" => 4,
            _ => 5,
        };
        // Keep the whole title when its start is not a known commit type.
        let known = matches!(
            kind.trim_end_matches('!').split('(').next(),
            Some(
                "feat"
                    | "fix"
                    | "perf"
                    | "docs"
                    | "build"
                    | "chore"
                    | "ci"
                    | "refactor"
                    | "revert"
                    | "style"
                    | "test"
            )
        );
        let description = if known { description } else { title };
        // Markdown would swallow an HTML tag named outside of code.
        let description: Vec<_> = description
            .trim()
            .split('`')
            .enumerate()
            .map(|(part, text)| match part % 2 {
                0 => text.replace('<', "\\<"),
                _ => text.to_owned(),
            })
            .collect();
        let description = description.join("`");
        if !description.is_empty() && !sections[section].contains(&description) {
            sections[section].push(description);
        }
    }
    let mut output = String::new();
    for (heading, entries) in [
        "Breaking changes",
        "Features",
        "Fixes",
        "Performance",
        "Documentation",
        "Other changes",
    ]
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

fn main() {
    let args: Vec<_> = env::args().skip(1).collect();
    if let Some((command, rest)) = args.split_first() {
        let result = match command.as_str() {
            "bundle" => Some(bundle::build(rest)),
            "build-linux" => Some(linux::build(rest)),
            "test-packages" => {
                Some(package_test::test(rest).map_err(|error| error.to_string().into()))
            }
            "image" => Some(image::run(rest)),
            "licences" if rest.len() == 1 => Some(licences::write(Path::new(&rest[0]))),
            "package" if rest.is_empty() => Some(package::build()),
            "test-linux" if rest.is_empty() => {
                Some(start::test().map_err(|error| error.to_string().into()))
            }
            "candidate" if rest.len() == 2 && rest[0] == "create" => {
                Some(candidate::create(Path::new(&rest[1])))
            }
            "record" if rest.len() == 1 => Some(publish_files::record(&rest[0])),
            "collect" if rest.len() == 2 => Some(publish_files::collect(
                Path::new(&rest[0]),
                Path::new(&rest[1]),
            )),
            "publish" if rest.len() == 2 && rest[0] == "draft" => {
                Some(publish::draft(Path::new(&rest[1])))
            }
            "publish" if rest.len() == 2 && rest[0] == "finish" => {
                Some(publish::finish(Path::new(&rest[1])))
            }
            "check-workflows" if rest.is_empty() => Some(publish_workflows::check()),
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
        match candidate::preview(Path::new(".")) {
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
            "Usage: rust-script scripts/release.rs build-linux [arm64] [x64] [--allow-modified] | test-linux | bundle [--allow-modified] | record <part> | check-versions | check-workflows | entry | verify <bundle-directory> [expected-commit] | image pi5|pc|ubuntu | image start <name> | image compress <name> | candidate | candidate create <folder> | collect <downloads> <output> | publish draft|finish <files> | plan <version> [commit-title...] | plan --since <release-tag> | plan --latest | notes [commit-title...] | notes --since <release-ref> | notes --latest"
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
            "1.2.4"
        );
        assert_eq!(
            next_version("1.2.3", &["feat(release): automate publishing".into()]).unwrap(),
            "1.2.4"
        );
        assert_eq!(next_version("1.2.3", &[]).unwrap(), "1.2.3");
        assert_eq!(
            next_version("1.2.3", &["fix(deps): update a vulnerable package".into()]).unwrap(),
            "1.2.4"
        );
        assert!(next_version("wrong", &[]).is_err());
        assert!(next_version("01.2.3", &[]).is_err());
        assert!(next_version("1.2.18446744073709551615", &["fix: x".into()]).is_err());
    }

    #[test]
    fn notes_include_every_change() {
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
            "## Breaking changes\n\n- add scenes\n\n## Fixes\n\n- restore playback\n- update a vulnerable package\n\n## Performance\n\n- load presets faster\n\n## Documentation\n\n- update guide\n\n## Other changes\n\n- update runner\n- automate publishing\n- not a conventional commit\n\n"
        );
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
