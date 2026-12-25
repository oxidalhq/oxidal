// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Collect the files of one release. See docs/development.md.
//!
//! Each build job records its files right after their tests. Collecting
//! accepts only recorded files, so the published files are the tested ones.
use crate::{candidate, image_sources, package, publish_inventory, versions};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeMap,
    fs, io,
    path::{Path, PathBuf},
};

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
pub const SUMS: &str = "SHA256SUMS";
/// Files with their SHA-256, sorted by name.
pub type Sums = BTreeMap<String, String>;

pub fn digest(path: &Path) -> Result<String> {
    let mut hash = Sha256::new();
    let mut file = fs::File::open(path).map_err(|error| format!("{}: {error}", path.display()))?;
    if io::copy(&mut file, &mut hash)? == 0 {
        return Err(format!("{} is empty", path.display()).into());
    }
    Ok(format!("{:x}", hash.finalize()))
}

/// Every file in a folder and the folders below it.
fn walk(folder: &Path, found: &mut Vec<PathBuf>) -> Result<()> {
    for entry in fs::read_dir(folder).map_err(|error| format!("{}: {error}", folder.display()))? {
        let entry = entry?;
        if entry.file_type()?.is_dir() {
            walk(&entry.path(), found)?;
        } else {
            found.push(entry.path());
        }
    }
    Ok(())
}

fn name(path: &Path) -> Result<&str> {
    Ok(path
        .file_name()
        .and_then(|name| name.to_str())
        .ok_or("Invalid file name")?)
}

/// Images that may be published. An image built from Ubuntu may not.
const IMAGES: &[&str] = &["rpi5-arm64", "pc-amd64"];
const LISTS: [&str; 2] = ["packages.tsv", "sources.tsv"];
const IMAGE_FOLDER: &str = ".local/images";

/// Packages, images, and the package and source lists of each image. Everything else stays
/// in the run.
fn is_download(name: &str) -> bool {
    name.starts_with("oxidal")
        && (name.ends_with(".deb")
            || name == "oxidal-os.json"
            || image_sources::is_copy(name)
            || IMAGES.iter().any(|image| {
                name.ends_with(&format!("-{image}.img.xz"))
                    || LISTS
                        .iter()
                        .any(|list| name.ends_with(&format!("-{image}.{list}")))
            }))
}

fn packages(version: &str) -> [String; 2] {
    ["amd64", "arm64"].map(|arch| format!("oxidal_{version}_{arch}.deb"))
}

/// Whether a release of `version` may hold this file.
fn belongs(name: &str, version: &str) -> bool {
    let image = |image: &&str| {
        name == format!("oxidal-os-{version}-{image}.img.xz")
            || LISTS
                .iter()
                .any(|list| name == format!("oxidal-os-{version}-{image}.{list}"))
    };
    let package = |package: &&str| {
        ["all", "amd64", "arm64"]
            .iter()
            .any(|arch| name == format!("{package}_{version}_{arch}.deb"))
    };
    packages(version).iter().any(|package| package == name)
        || name == "oxidal-os.json"
        || image_sources::is_copy(name)
        || ["oxidal-web", "oxidal-appliance"].iter().any(package)
        || IMAGES.iter().any(image)
}

/// Both core packages, and both lists for each image, must be there.
fn check_complete(version: &str, has: impl Fn(&str) -> bool) -> Result<()> {
    let mut needed = packages(version).to_vec();
    for image in IMAGES {
        if has(&format!("oxidal-os-{version}-{image}.img.xz")) {
            needed.extend(LISTS.map(|list| format!("oxidal-os-{version}-{image}.{list}")));
        }
    }
    match needed.iter().find(|file| !has(file)) {
        Some(file) => Err(format!("{file} is missing").into()),
        None => Ok(()),
    }
}

/// The licence files in a bundle must be the ones in this checkout.
fn check_notices(bundle: &Path) -> Result<()> {
    for (source, installed) in [
        ("LICENSE", "LICENSE"),
        ("NOTICE", "NOTICE"),
        ("THIRD_PARTY.md", "THIRD_PARTY.md"),
        (
            "thirdparty/demucs-onnx/onnxruntime/LICENSE",
            "splitter/current/notices/ONNX-Runtime-LICENSE",
        ),
        (
            "thirdparty/demucs-onnx/onnxruntime/ThirdPartyNotices.txt",
            "splitter/current/notices/ONNX-Runtime-ThirdPartyNotices.txt",
        ),
    ] {
        if fs::read(source)? != fs::read(bundle.join(installed))? {
            return Err(format!("The bundle has a different {installed}").into());
        }
    }
    Ok(())
}

/// Record the files that just passed their tests, as `tested-<part>.json`.
/// The parts `amd64` and `arm64` are packages. Any other part is an image.
pub fn record(part: &str) -> Result<()> {
    if part.is_empty() || !part.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-') {
        return Err("Name the tested part, such as amd64".into());
    }
    let folder = Path::new(match part {
        "amd64" | "arm64" => package::OUTPUT,
        _ => IMAGE_FOLDER,
    });
    let commit = candidate::git(Path::new("."), &["rev-parse", "HEAD"])?;
    let mut modified = !candidate::git(Path::new("."), &["status", "--porcelain"])?.is_empty();
    let mut summary = format!("### Tested files ({part})\n\nCommit `{commit}`\n");
    let mut files = Sums::new();
    for entry in fs::read_dir(folder)? {
        let path = entry?.path();
        if let Ok(manifest) = fs::read(path.join("manifest.json")) {
            let manifest: Value = serde_json::from_slice(&manifest)?;
            if manifest["source_revision"] != commit.as_str() {
                return Err(format!("{} is from another commit", path.display()).into());
            }
            modified |= manifest["working_tree"] != "clean";
            check_notices(&path)?;
            summary += "\n| Build tool | Version |\n| --- | --- |\n";
            for (tool, version) in manifest["toolchains"]
                .as_object()
                .ok_or("No tools listed")?
            {
                summary += &format!("| {tool} | {} |\n", version.as_str().unwrap_or("unknown"));
            }
        } else if path.is_file() && is_download(name(&path)?) {
            // Both build jobs make the packages for any processor. Publish the
            // copy that was tested on x86-64.
            if name(&path)?.ends_with("_all.deb") && part == "arm64" {
                continue;
            }
            files.insert(name(&path)?.to_owned(), digest(&path)?);
        }
    }
    if files.is_empty() {
        return Err("No package or image to record".into());
    }
    summary += "\n| File | Size | SHA-256 |\n| --- | --- | --- |\n";
    for (file, sum) in &files {
        let size = fs::metadata(folder.join(file))?.len().div_ceil(1_000_000);
        summary += &format!("| {file} | {size} MB | `{sum}` |\n");
    }
    let record = json!({
        "commit": commit,
        "version": versions::current()?,
        "working_tree": if modified { "dirty" } else { "clean" },
        "files": files,
    });
    fs::write(
        folder.join(format!("tested-{part}.json")),
        serde_json::to_string_pretty(&record)? + "\n",
    )?;
    candidate::report(&[], &summary)
}

/// The recorded files for this commit, with where each one was downloaded.
fn tested(downloads: &Path, commit: &str, version: &str) -> Result<BTreeMap<String, PathBuf>> {
    let mut found = Vec::new();
    walk(downloads, &mut found)?;
    let mut files = BTreeMap::new();
    for path in &found {
        if !name(path)?.starts_with("tested-") || !name(path)?.ends_with(".json") {
            continue;
        }
        let record: Value = serde_json::from_slice(&fs::read(path)?)?;
        if record["commit"] != commit
            || record["version"] != version
            || record["working_tree"] != "clean"
        {
            return Err(format!("{} is not for {version} at {commit}", name(path)?).into());
        }
        for (file, sum) in record["files"].as_object().ok_or("No files recorded")? {
            if !belongs(file, version) {
                return Err(format!("{file} does not belong in Oxidal {version}").into());
            }
            let mut copy = None;
            for candidate in &found {
                if name(candidate)? == file && *sum == digest(candidate)? {
                    copy = Some(candidate.clone());
                    break;
                }
            }
            let copy = copy.ok_or_else(|| format!("No download matches the tested {file}"))?;
            if let Some(other) = files.insert(file.clone(), copy)
                && *sum != digest(&other)?
            {
                return Err(format!("Two different files are named {file}").into());
            }
        }
    }
    check_complete(version, |file| files.contains_key(file))?;
    for (_, list) in files
        .iter()
        .filter(|(file, _)| file.ends_with(".sources.tsv"))
    {
        image_sources::check(&fs::read_to_string(list)?, version, |file| {
            files.contains_key(file)
        })?;
    }
    Ok(files)
}

pub fn collect(downloads: &Path, output: &Path) -> Result<()> {
    let version = &versions::current()?;
    let repo = Path::new(".");
    let commit = candidate::git(repo, &["rev-parse", "HEAD"])?;
    let files = tested(downloads, &commit, version)?;
    fs::create_dir(output).map_err(|error| format!("{}: {error}", output.display()))?;
    for (file, from) in &files {
        fs::copy(from, output.join(file))?;
    }
    fs::write(
        output.join(publish_inventory::file_name(version)),
        publish_inventory::build(&commit, version)?,
    )?;
    let sums = sums_of(output)?;
    fs::write(output.join(SUMS), print_sums(&sums))?;
    let mut summary = format!("### Files for Oxidal {version}\n\n");
    for file in sums.keys() {
        summary += &format!("- {file}\n");
    }
    candidate::report(&[], &summary)
}

fn print_sums(sums: &Sums) -> String {
    sums.iter()
        .map(|(file, sum)| format!("{sum}  {file}\n"))
        .collect()
}

/// Checksums of everything in a folder except the checksum file.
pub fn sums_of(folder: &Path) -> Result<Sums> {
    let mut sums = Sums::new();
    for entry in fs::read_dir(folder)? {
        let path = entry?.path();
        if !path.is_file() {
            return Err(format!("{} is not a file", path.display()).into());
        }
        if name(&path)? != SUMS {
            sums.insert(name(&path)?.to_owned(), digest(&path)?);
        }
    }
    Ok(sums)
}

/// Read a collected release and check it against its own checksum file.
pub fn read(folder: &Path, version: &str) -> Result<Sums> {
    let mut sums = sums_of(folder)?;
    if print_sums(&sums) != fs::read_to_string(folder.join(SUMS))? {
        return Err(format!("The files do not match {SUMS}").into());
    }
    let inventory = publish_inventory::file_name(version);
    if !sums.contains_key(&inventory) {
        return Err(format!("{inventory} is missing").into());
    }
    check_complete(version, |file| sums.contains_key(file))?;
    if let Some(file) = sums
        .keys()
        .find(|file| **file != inventory && !belongs(file, version))
    {
        return Err(format!("{file} does not belong in Oxidal {version}").into());
    }
    sums.insert(SUMS.into(), digest(&folder.join(SUMS))?);
    Ok(sums)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_only_files_of_this_version() {
        for file in [
            "oxidal_1.2.3_amd64.deb",
            "oxidal_1.2.3_arm64.deb",
            "oxidal-web_1.2.3_all.deb",
            "oxidal-appliance_1.2.3_arm64.deb",
            "oxidal-os-1.2.3-rpi5-arm64.img.xz",
            "oxidal-os-1.2.3-pc-amd64.packages.tsv",
            "oxidal-os-1.2.3-pc-amd64.sources.tsv",
            "oxidal-os-rpi5-sources-0123456789ab.tar",
            "oxidal-os.json",
        ] {
            assert!(is_download(file) && belongs(file, "1.2.3"), "{file}");
        }
        for file in [
            "oxidal_1.2.4_amd64.deb",
            "oxidal_1.2.3+dev202612230130.01234567_amd64.deb",
            "oxidal-os-1.2.3-.img.xz",
            "oxidal-os-1.2.3-pc-own-build.img.xz",
            "oxidal-linux-x64.tar.gz",
        ] {
            assert!(!belongs(file, "1.2.3"), "{file}");
        }
        assert!(!is_download("oxidal-os-1.2.3-pc-own-build.img.xz"));
        let files = [
            "oxidal_1.2.3_amd64.deb",
            "oxidal_1.2.3_arm64.deb",
            "oxidal-os-1.2.3-pc-amd64.img.xz",
        ];
        assert!(check_complete("1.2.3", |file| files[..2].contains(&file)).is_ok());
        assert!(check_complete("1.2.3", |file| files.contains(&file)).is_err());
    }

    #[test]
    fn collects_only_complete_tested_files() {
        let folder = std::env::temp_dir().join(format!("oxidal-tested-{}", std::process::id()));
        let _ = fs::remove_dir_all(&folder);
        let write = |arch: &str, commit: &str, content: &str| {
            let part = folder.join(arch);
            fs::create_dir_all(&part).unwrap();
            let file = format!("oxidal_1.2.3_{arch}.deb");
            fs::write(part.join(&file), content).unwrap();
            let sum = format!("{:x}", Sha256::digest("tested"));
            let record = json!({"commit": commit, "version": "1.2.3",
                "working_tree": "clean", "files": {file: sum}});
            fs::write(part.join(format!("tested-{arch}.json")), record.to_string()).unwrap();
        };
        write("amd64", "abc", "tested");
        assert!(tested(&folder, "abc", "1.2.3").is_err(), "one processor");
        write("arm64", "abc", "tested");
        assert_eq!(tested(&folder, "abc", "1.2.3").unwrap().len(), 2);
        assert!(tested(&folder, "def", "1.2.3").is_err(), "another commit");
        write("arm64", "abc", "changed after its tests");
        assert!(tested(&folder, "abc", "1.2.3").is_err(), "changed file");
        fs::remove_dir_all(folder).unwrap();
    }
}
