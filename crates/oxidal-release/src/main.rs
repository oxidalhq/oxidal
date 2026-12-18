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
    let mut required = vec!["bin/oxidald", "ui/index.html"];
    if manifest["engine_available"] == true {
        required.extend(["bin/oxidal-native-worker", "lib/liboxidal_tone3000.so"]);
    }
    for name in required {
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
fn next_version(version: &str, titles: &[String]) -> Result<String, Box<dyn std::error::Error>> {
    let parts: Vec<u64> = version
        .split('.')
        .map(str::parse)
        .collect::<Result<_, _>>()?;
    let [major, minor, patch] = parts.as_slice() else {
        return Err("Version must be major.minor.patch".into());
    };
    let mut bump = 0;
    for title in titles {
        let Some((kind, _)) = title.split_once(": ") else {
            continue;
        };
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
        3 => format!("{}.0.0", major + 1),
        2 => format!("{}.{}.0", major, minor + 1),
        1 => format!("{}.{}.{}", major, minor, patch + 1),
        _ => version.to_owned(),
    })
}
fn main() {
    let args: Vec<_> = env::args().skip(1).collect();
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
            "Usage: rust-script scripts/release.rs verify <bundle-directory> [expected-commit] | plan <version> [commit-title...]"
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
        assert!(next_version("wrong", &[]).is_err());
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
        fs::create_dir_all(dir.join("bin")).unwrap();
        fs::create_dir_all(dir.join("ui")).unwrap();
        fs::write(dir.join("bin/oxidald"), b"daemon").unwrap();
        fs::write(dir.join("ui/index.html"), b"ui").unwrap();
        let manifest = serde_json::json!({"format":2,"source_revision":"abc","files":{
            "bin/oxidald":format!("{:x}", Sha256::digest(b"daemon")),
            "ui/index.html":format!("{:x}", Sha256::digest(b"ui"))
        }});
        fs::write(dir.join("manifest.json"), manifest.to_string()).unwrap();
        assert_eq!(verify(&dir, Some("abc")).unwrap(), 2);
        assert!(verify(&dir, Some("wrong")).is_err());
        fs::write(dir.join("extra"), b"unlisted").unwrap();
        assert!(verify(&dir, Some("abc")).is_err());
        fs::remove_file(dir.join("extra")).unwrap();
        fs::write(dir.join("bin/oxidald"), b"changed").unwrap();
        assert!(verify(&dir, Some("abc")).is_err());
        fs::remove_dir_all(dir).unwrap();
    }
}
