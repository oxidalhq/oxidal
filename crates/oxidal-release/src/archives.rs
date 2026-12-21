// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Assemble the two platform workflow downloads for the current source commit.
use sha2::{Digest, Sha256};
use std::{fs, path::Path, process::Command};
type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;

fn checksum(archive: &Path, record: &str) -> Result<String> {
    let name = archive
        .file_name()
        .and_then(|s| s.to_str())
        .ok_or("Invalid archive name")?;
    let mut hash = Sha256::new();
    std::io::copy(&mut fs::File::open(archive)?, &mut hash)?;
    let expected = format!("{:x}  {name}\n", hash.finalize());
    if expected != record {
        return Err(format!("Invalid checksum for {name}").into());
    }
    Ok(expected)
}

pub fn assemble(input: &Path, dest: &Path) -> Result<()> {
    super::versions::check()?;
    let git = |args: &[&str]| -> Result<String> {
        let output = Command::new("git").args(args).output()?;
        if !output.status.success() {
            return Err("Cannot read Git revision".into());
        }
        Ok(String::from_utf8(output.stdout)?.trim().to_owned())
    };
    if !git(&["status", "--porcelain"])?.is_empty() {
        return Err("Checkout must be clean".into());
    }
    let commit = git(&["rev-parse", "HEAD"])?;
    let mut sums = String::new();
    fs::create_dir(dest)?;
    for (runner, target, bundle) in [
        (
            "ubuntu-24.04-arm",
            "linux-arm64",
            "oxidal-linux-arm64-appliance",
        ),
        ("ubuntu-24.04", "linux-x64", "oxidal-linux-x64"),
    ] {
        let dir = input.join(format!("platform-{runner}"));
        let file = format!("{bundle}.tar.gz");
        let archive = dest.join(&file);
        fs::copy(dir.join(&file), &archive)?;
        sums += &checksum(&archive, &fs::read_to_string(dir.join("SHA256SUMS"))?)?;
        let unpack = dest.join(format!("check-{target}"));
        fs::create_dir(&unpack)?;
        if !Command::new("tar")
            .arg("-xzf")
            .arg(&archive)
            .arg("-C")
            .arg(&unpack)
            .status()?
            .success()
        {
            return Err("Failed to extract platform archive".into());
        }
        let root = unpack.join(bundle);
        let count = super::verify(&root, Some(&commit))?;
        let manifest = fs::read(root.join("manifest.json"))?;
        let data: serde_json::Value = serde_json::from_slice(&manifest)?;
        if data["target"] != target
            || data["working_tree"] != "clean"
            || manifest != fs::read(dir.join(bundle).join("manifest.json"))?
        {
            return Err(format!("Unexpected build details in {file}").into());
        }
        for name in ["LICENSE", "NOTICE", "THIRD_PARTY.md"] {
            if fs::read(root.join(name))? != fs::read(name)? {
                return Err(format!("Unexpected {name}").into());
            }
        }
        if target == "linux-arm64" {
            for (source, installed) in [
                ("LICENSE", "ONNX-Runtime-LICENSE"),
                (
                    "ThirdPartyNotices.txt",
                    "ONNX-Runtime-ThirdPartyNotices.txt",
                ),
            ] {
                if fs::read(root.join("splitter/current/notices").join(installed))?
                    != fs::read(Path::new("thirdparty/demucs-onnx/onnxruntime").join(source))?
                {
                    return Err(format!("Unexpected {installed}").into());
                }
            }
        }
        println!("Verified {file} ({count} files) from {commit}");
        fs::remove_dir_all(unpack)?;
    }
    fs::write(dest.join("SHA256SUMS"), sums)?;
    Ok(())
}
#[test]
fn checksum_rejects_wrong_filename_or_digest() {
    let path = Path::new("Cargo.toml");
    let hash = format!("{:x}", Sha256::digest(fs::read(path).unwrap()));
    let record = format!("{hash}  Cargo.toml\n");
    assert_eq!(checksum(path, &record).unwrap(), record);
    assert!(checksum(path, &format!("{hash}  other\n")).is_err());
    assert!(checksum(path, "wrong  Cargo.toml\n").is_err());
}
