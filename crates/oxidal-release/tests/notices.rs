// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Licence notices shipped with releases must match the locked dependencies.
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{fs, path::PathBuf};

fn root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../..")
}
fn read(path: &str) -> String {
    fs::read_to_string(root().join(path)).unwrap()
}
fn digest(path: &str) -> String {
    format!("{:x}", Sha256::digest(fs::read(root().join(path)).unwrap()))
}
fn json(path: &str) -> Value {
    serde_json::from_str(&read(path)).unwrap()
}
fn assert_locked(name: &str, version: &str) {
    assert!(
        read("Cargo.lock").contains(&format!("name = \"{name}\"\nversion = \"{version}\"")),
        "{name} notice needs review"
    );
}

#[test]
fn https_notices_match_locked_versions_and_original_files() {
    let manifest = json("licenses/artwork-https/manifest.json");
    for (name, entry) in manifest.as_object().unwrap() {
        let version = entry["version"].as_str().unwrap();
        assert_locked(name, version);
        for (path, expected) in entry["licenses"].as_object().unwrap() {
            let file = format!("licenses/artwork-https/{name}-{version}/{path}");
            assert_eq!(digest(&file), expected.as_str().unwrap(), "{file}");
        }
    }
}

#[test]
fn symphonia_notice_matches_locked_versions_and_mpl_text() {
    let manifest = json("licenses/symphonia/manifest.json");
    let licence = &manifest["license"];
    let file = format!("licenses/symphonia/{}", licence["file"].as_str().unwrap());
    assert_eq!(digest(&file), licence["sha256"].as_str().unwrap());
    let deny = read("deny.toml");
    for (name, version) in manifest["crates"].as_object().unwrap() {
        let version = version.as_str().unwrap();
        assert_locked(name, version);
        assert!(deny.contains(&format!(
            "name = \"{name}\", version = \"={version}\", allow = [\"MPL-2.0\"]"
        )));
    }
}
