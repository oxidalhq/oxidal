// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! List the open-source software in a release, in the SPDX 2.3 format.
//! https://spdx.github.io/spdx-spec/v2.3/
//!
//! It covers what the packages contain. Libraries that Debian or Ubuntu
//! installs are named in each package's own dependency list.
use crate::{bundle, start::SYSTEMS};
use serde_json::{Value, json};
use std::{collections::BTreeSet, fs, process::Command};

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
pub const SPLITTER: &str = "thirdparty/demucs-onnx/demucs-onnx/Cargo.toml";
const UNKNOWN: &str = "NOASSERTION";
/// The pinned commit in THIRD_PARTY.md.
const LITTLEFLY: &str = "d1d30aeb97de2134e44101eee89ab3f5697fb74f";

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
pub struct Part {
    pub name: String,
    pub version: String,
    pub licence: String,
    source: String,
    /// A package address: https://github.com/package-url/purl-spec
    address: String,
}

pub fn file_name(version: &str) -> String {
    format!("oxidal-{version}.spdx.json")
}

pub fn output(command: &mut Command) -> Result<String> {
    let output = command.output()?;
    if !output.status.success() {
        return Err(format!(
            "{command:?} failed: {}{}",
            String::from_utf8_lossy(&output.stderr).trim(),
            // pnpm reports its errors here.
            String::from_utf8_lossy(&output.stdout).trim()
        )
        .into());
    }
    Ok(String::from_utf8(output.stdout)?)
}

/// Read `name version (note)|licence|repository` lines from Cargo.
fn rust_parts(tree: &str) -> Result<BTreeSet<Part>> {
    let mut parts = BTreeSet::new();
    for line in tree.lines().filter(|line| !line.is_empty()) {
        let fields: Vec<_> = line.split('|').collect();
        let [package, licence, repository] = fields.as_slice() else {
            return Err(format!("Unexpected Cargo output: {line}").into());
        };
        let mut words = package.split(' ');
        let name = words.next().ok_or("No crate name")?;
        let version = words
            .next()
            .and_then(|word| word.strip_prefix('v'))
            .ok_or("No crate version")?;
        // Oxidal's own crates carry a folder, not a registry address.
        if package.contains(" (/") {
            continue;
        }
        parts.insert(Part {
            name: name.into(),
            version: version.into(),
            // Older crates write "MIT/Apache-2.0", which SPDX does not allow.
            licence: match licence.trim() {
                "" => UNKNOWN.into(),
                text => text.replace(" / ", "/").replace('/', " OR "),
            },
            source: repository.trim_end_matches(" (*)").trim().into(),
            address: format!("pkg:cargo/{name}@{version}"),
        });
    }
    Ok(parts)
}

fn rust(manifest: &str, options: &[&str]) -> Result<BTreeSet<Part>> {
    let mut parts = BTreeSet::new();
    for target in ["x86_64-unknown-linux-gnu", "aarch64-unknown-linux-gnu"] {
        parts.append(&mut rust_parts(&output(
            Command::new("cargo")
                .args(["tree", "--locked", "--edges", "normal", "--prefix", "none"])
                .args(["--format", "{p}|{l}|{r}", "--target", target])
                .args(["--manifest-path", manifest])
                .args(options),
        )?)?);
    }
    Ok(parts)
}

/// Read pnpm's licence report for the web interface.
fn web_parts(report: &str) -> Result<BTreeSet<Part>> {
    let mut parts = BTreeSet::new();
    let report: Value = serde_json::from_str(report)?;
    for (licence, packages) in report.as_object().ok_or("Unexpected pnpm output")? {
        for package in packages.as_array().ok_or("Unexpected pnpm output")? {
            let name = package["name"].as_str().ok_or("No package name")?;
            for version in package["versions"].as_array().ok_or("No versions")? {
                let version = version.as_str().ok_or("No version")?;
                parts.insert(Part {
                    name: name.into(),
                    version: version.into(),
                    licence: if licence == "Unknown" {
                        UNKNOWN.into()
                    } else {
                        licence.clone()
                    },
                    source: package["homepage"].as_str().unwrap_or_default().into(),
                    address: format!("pkg:npm/{}@{version}", name.replace('@', "%40")),
                });
            }
        }
    }
    Ok(parts)
}

/// C and C++ code compiled into the adapter, the effects and the splitter.
fn native_parts(sources: &str) -> Result<BTreeSet<Part>> {
    let sources: Value = serde_json::from_str(sources)?;
    let mut parts = BTreeSet::new();
    let mut add = |name: &str, version: &str, licence: &str, address: &str| {
        parts.insert(Part {
            name: name.into(),
            version: version.into(),
            licence: licence.into(),
            source: format!("https://github.com/{address}"),
            address: format!("pkg:github/{address}@{version}").to_lowercase(),
        });
    };
    for (key, name, licence) in [
        ("tone3000", "TONE3000 plugin", "MIT"),
        ("juce", "JUCE", "AGPL-3.0-only"),
    ] {
        let url = sources[key]["url"].as_str().ok_or("No source address")?;
        let address = url
            .strip_prefix("https://github.com/")
            .and_then(|rest| rest.strip_suffix(".git"))
            .ok_or("Unexpected source address")?;
        let revision = sources[key]["revision"].as_str().ok_or("No revision")?;
        add(name, revision, licence, address);
    }
    for module in sources["submodules"].as_array().ok_or("No submodules")? {
        let path = module["path"].as_str().ok_or("No path")?;
        let revision = module["revision"].as_str().ok_or("No revision")?;
        let name = path.rsplit('/').next().unwrap_or(path);
        parts.insert(Part {
            name: name.into(),
            version: revision.into(),
            licence: UNKNOWN.into(),
            source: String::new(),
            address: format!("pkg:generic/{}@{revision}", name.to_lowercase()),
        });
    }
    Ok(parts)
}

fn document(commit: &str, version: &str, made: &str, parts: &BTreeSet<Part>) -> Value {
    let or_unknown = |text: &str| {
        if text.starts_with("https://") || text.starts_with("http://") {
            text.to_owned()
        } else {
            UNKNOWN.to_owned()
        }
    };
    let mut packages = vec![json!({
        "SPDXID": "SPDXRef-Oxidal",
        "name": "oxidal",
        "versionInfo": version,
        "downloadLocation": format!("git+https://github.com/oxidalhq/oxidal@{commit}"),
        "filesAnalyzed": false,
        "licenseConcluded": UNKNOWN,
        "licenseDeclared": "AGPL-3.0-only",
        "copyrightText": UNKNOWN,
    })];
    let mut links = vec![json!({
        "spdxElementId": "SPDXRef-DOCUMENT",
        "relationshipType": "DESCRIBES",
        "relatedSpdxElement": "SPDXRef-Oxidal",
    })];
    for (number, part) in parts.iter().enumerate() {
        let id = format!("SPDXRef-Part-{}", number + 1);
        packages.push(json!({
            "SPDXID": id,
            "name": part.name,
            "versionInfo": part.version,
            "downloadLocation": UNKNOWN,
            "homepage": or_unknown(&part.source),
            "filesAnalyzed": false,
            "licenseConcluded": UNKNOWN,
            "licenseDeclared": part.licence,
            "copyrightText": UNKNOWN,
            "externalRefs": [{
                "referenceCategory": "PACKAGE-MANAGER",
                "referenceType": "purl",
                "referenceLocator": part.address,
            }],
        }));
        links.push(json!({
            "spdxElementId": "SPDXRef-Oxidal",
            "relationshipType": "CONTAINS",
            "relatedSpdxElement": id,
        }));
    }
    json!({
        "spdxVersion": "SPDX-2.3",
        "dataLicense": "CC0-1.0",
        "SPDXID": "SPDXRef-DOCUMENT",
        "name": format!("Oxidal {version}"),
        "documentNamespace":
            format!("https://github.com/oxidalhq/oxidal/releases/tag/v{version}/{commit}"),
        "creationInfo": {
            "created": made,
            "creators": [format!("Tool: oxidal-release-{version}")],
            "comment": format!(
                "Software in the Oxidal packages. Libraries installed from {} are not listed.",
                SYSTEMS.join(", ")
            ),
        },
        "packages": packages,
        "relationships": links,
    })
}

/// The crates in Oxidal's own programs.
pub fn rust_crates() -> Result<BTreeSet<Part>> {
    rust(
        "Cargo.toml",
        &[
            "--workspace",
            "--exclude",
            "oxidal-release",
            "--features",
            bundle::FEATURES,
        ],
    )
}
pub fn splitter_crates() -> Result<BTreeSet<Part>> {
    rust(SPLITTER, &[])
}
/// pnpm's licence report for the packages in the web interface.
pub fn web_report() -> Result<String> {
    output(
        Command::new("pnpm")
            .args([
                "--filter",
                "@oxidal/ui",
                "--filter",
                "@oxidal/design-system",
            ])
            .args(["licenses", "list", "--prod", "--json"]),
    )
}

pub fn build(commit: &str, version: &str) -> Result<String> {
    let mut parts = rust_crates()?;
    parts.append(&mut splitter_crates()?);
    parts.append(&mut web_parts(&web_report()?)?);
    parts.append(&mut native_parts(&fs::read_to_string(
        "native/tone3000/sources.json",
    )?)?);
    for (name, version, licence, address) in [
        (
            "ONNX Runtime",
            "1.23.2",
            "MIT",
            "pkg:github/microsoft/onnxruntime@v1.23.2",
        ),
        (
            "LittleFly.lv2",
            LITTLEFLY,
            "0BSD",
            "pkg:github/brummer10/littlefly.lv2",
        ),
        (
            "demucs-onnx",
            "1.0.0",
            "MIT",
            "pkg:github/hsadeghi/demucs-onnx",
        ),
    ] {
        parts.insert(Part {
            name: name.into(),
            version: version.into(),
            licence: licence.into(),
            source: String::new(),
            address: address.into(),
        });
    }
    let made = output(
        Command::new("git")
            .env("TZ", "UTC")
            .args(["show", "-s", "--date=format-local:%Y-%m-%dT%H:%M:%SZ"])
            .args(["--format=%cd", commit]),
    )?;
    let document = document(commit, version, made.trim(), &parts);
    Ok(serde_json::to_string_pretty(&document)? + "\n")
}

#[test]
fn reads_crates_and_web_packages() {
    let crates = rust_parts(
        "serde v1.0.1|MIT OR Apache-2.0|https://github.com/serde-rs/serde\n\
         old v0.1.0 (proc-macro)|MIT/Apache-2.0| (*)\n\
         oxidal-api v1.0.0 (/build/crates/oxidal-api)|AGPL-3.0-only|\n\
         serde v1.0.1|MIT OR Apache-2.0|https://github.com/serde-rs/serde (*)\n",
    )
    .unwrap();
    let crates: Vec<_> = crates.iter().collect();
    assert_eq!(crates.len(), 2);
    assert_eq!(crates[0].licence, "MIT OR Apache-2.0");
    assert_eq!(crates[1].address, "pkg:cargo/serde@1.0.1");
    let web = r#"{"MIT": [{"name": "@scope/part", "versions": ["1.0.0", "2.0.0"]}]}"#;
    let web = web_parts(web).unwrap();
    assert_eq!(web.len(), 2);
    assert_eq!(web.first().unwrap().address, "pkg:npm/%40scope/part@1.0.0");
}

#[test]
fn names_the_pinned_native_sources() {
    let root = concat!(env!("CARGO_MANIFEST_DIR"), "/../..");
    let read = |file: &str| fs::read_to_string(format!("{root}/{file}")).unwrap();
    let parts = native_parts(&read("native/tone3000/sources.json")).unwrap();
    assert!(parts.iter().any(|part| part.name == "JUCE"));
    let notices = read("THIRD_PARTY.md");
    assert!(notices.contains(LITTLEFLY) && notices.contains("ONNX Runtime 1.23.2"));
    assert!(read(SPLITTER).contains("name = \"demucs-onnx\"\nversion = \"1.0.0\""));
    let document = document("abc", "1.2.3", "2026-12-23T00:00:00Z", &parts);
    assert_eq!(
        document["packages"].as_array().unwrap().len(),
        document["relationships"].as_array().unwrap().len()
    );
}
