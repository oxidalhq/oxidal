// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Collect the licence texts of everything compiled into a bundle.
//! See THIRD_PARTY.md.
//!
//! The parts come from the same lists as the release's package inventory. A
//! part without a licence text stops the build.
use crate::publish_inventory::{self as inventory, Part};
use serde_json::Value;
use std::{
    collections::{BTreeMap, BTreeSet},
    fs,
    path::{Path, PathBuf},
    process::Command,
};

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
const NATIVE: &str = ".local/tone3000/source";
const MPL: &str = "licenses/symphonia/LICENSE-MPL-2.0";
/// Never compiled on Linux: samples, tests and other systems' audio kits.
const SKIPPED: &[&str] = &[
    "node_modules",
    ".git",
    "examples",
    "extras",
    "bench",
    "AAX",
    "AudioUnitSDK",
    "asio",
    "oboe",
];
const MIT: &str = "Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the \"Software\"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED \"AS IS\", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.";

/// Each licence text, with the parts that use it.
#[derive(Default)]
struct Texts(BTreeMap<String, BTreeSet<String>>);

impl Texts {
    fn add(&mut self, part: &str, text: &str) {
        let text = text.replace("\r\n", "\n").trim().to_owned();
        if !text.is_empty() {
            self.0.entry(text).or_default().insert(part.to_owned());
        }
    }

    /// Add every licence file of a part. Returns whether the part has its own,
    /// not only those of projects inside it.
    fn add_folder(&mut self, part: &str, folder: &Path) -> Result<bool> {
        let mut files = Vec::new();
        find(folder, &mut files)?;
        for file in &files {
            self.add(part, &String::from_utf8_lossy(&fs::read(file)?));
        }
        Ok(files.iter().any(|file| file.parent() == Some(folder)))
    }

    fn apache(&self) -> Result<String> {
        self.0
            .keys()
            .find(|text| {
                text.starts_with("Apache License") && text.contains("END OF TERMS AND CONDITIONS")
            })
            .cloned()
            .ok_or_else(|| "No Apache licence text was found".into())
    }

    /// Some publishers name a licence but leave its text out.
    fn add_named(&mut self, part: &str, licence: &str, author: &str) -> Result<()> {
        let choices: Vec<_> = licence
            .split(" OR ")
            .flat_map(|part| part.split(" AND "))
            .map(str::trim)
            .collect();
        let text = if choices.contains(&"Apache-2.0") {
            self.apache()?
        } else if choices.contains(&"MPL-2.0") {
            fs::read_to_string(MPL)?
        } else if choices.contains(&"MIT") && !author.is_empty() {
            format!("MIT License\n\nCopyright (c) {author}\n\n{MIT}")
        } else {
            return Err(format!("{part} ({licence}) has no licence text").into());
        };
        self.add(part, &text);
        Ok(())
    }

    fn print(&self, title: &str) -> String {
        let mut output = format!("{title}\n");
        for (text, parts) in &self.0 {
            let parts: Vec<_> = parts.iter().map(String::as_str).collect();
            output += &format!("\n{}\n{}\n\n{text}\n", "=".repeat(78), parts.join("\n"));
        }
        output
    }
}

fn is_licence(name: &str) -> bool {
    let name = name.to_ascii_lowercase();
    let code = [".rs", ".js", ".ts", ".h", ".cpp", ".py", ".json", ".html"];
    ["licen", "copying", "notice", "copyright", "unlicense"]
        .iter()
        .any(|start| name.starts_with(start))
        && !code.iter().any(|end| name.ends_with(end))
}

/// Licence files in a folder and below. A part may include other projects.
fn find(folder: &Path, found: &mut Vec<PathBuf>) -> Result<()> {
    let entries = fs::read_dir(folder).map_err(|error| format!("{}: {error}", folder.display()))?;
    for entry in entries {
        let entry = entry?;
        let name = entry.file_name().to_string_lossy().into_owned();
        let kind = entry.file_type()?;
        if kind.is_dir() {
            if !SKIPPED.contains(&name.as_str()) {
                find(&entry.path(), found)?;
            }
        } else if kind.is_file() && is_licence(&name) {
            found.push(entry.path());
        }
    }
    Ok(())
}

/// Where Cargo keeps the source of each crate, by name and version.
fn crate_folders(manifest: &str) -> Result<BTreeMap<(String, String), PathBuf>> {
    let metadata: Value = serde_json::from_str(&inventory::output(Command::new("cargo").args([
        "metadata",
        "--locked",
        "--all-features",
        "--format-version",
        "1",
        "--manifest-path",
        manifest,
    ]))?)?;
    let mut folders = BTreeMap::new();
    for package in metadata["packages"].as_array().ok_or("No crates")? {
        let text = |key: &str| package[key].as_str().unwrap_or_default().to_owned();
        let folder = PathBuf::from(text("manifest_path"));
        let folder = folder.parent().ok_or("No crate folder")?.to_owned();
        folders.insert((text("name"), text("version")), folder);
    }
    Ok(folders)
}

fn rust() -> Result<Texts> {
    let mut texts = Texts::default();
    let mut without: Vec<Part> = Vec::new();
    for (manifest, parts) in [
        ("Cargo.toml", inventory::rust_crates()?),
        (inventory::SPLITTER, inventory::splitter_crates()?),
    ] {
        let folders = crate_folders(manifest)?;
        for part in parts {
            let folder = folders
                .get(&(part.name.clone(), part.version.clone()))
                .ok_or_else(|| format!("No source for {} {}", part.name, part.version))?;
            if !texts.add_folder(&format!("{} {}", part.name, part.version), folder)? {
                without.push(part);
            }
        }
    }
    for part in without {
        texts.add_named(
            &format!("{} {}", part.name, part.version),
            &part.licence,
            "",
        )?;
    }
    texts.add_named("Rust standard library", "MIT OR Apache-2.0", "")?;
    Ok(texts)
}

fn web(report: &str) -> Result<Texts> {
    let mut texts = Texts::default();
    let report: Value = serde_json::from_str(report)?;
    for (licence, packages) in report.as_object().ok_or("Unexpected pnpm output")? {
        for package in packages.as_array().ok_or("Unexpected pnpm output")? {
            let name = package["name"].as_str().ok_or("No package name")?;
            let author = package["author"].as_str().unwrap_or_default();
            for folder in package["paths"].as_array().ok_or("No package folders")? {
                let folder = Path::new(folder.as_str().ok_or("No package folder")?);
                let settings: Value =
                    serde_json::from_slice(&fs::read(folder.join("package.json"))?)?;
                let part = format!("{name} {}", settings["version"].as_str().unwrap_or("?"));
                if !texts.add_folder(&part, folder)? {
                    texts.add_named(&part, licence, author)?;
                }
            }
        }
    }
    Ok(texts)
}

/// C and C++ source of the TONE3000 adapter and Oxidal Pitch, by folder.
fn native(source: &Path) -> Result<Texts> {
    let mut files = Vec::new();
    find(source, &mut files)?;
    let mut texts = Texts::default();
    for file in files {
        let folder = file.parent().ok_or("No folder")?.strip_prefix(source)?;
        let name = match folder.to_string_lossy() {
            name if name.is_empty() => "TONE3000 plugin".to_owned(),
            name => name.into_owned(),
        };
        texts.add(&name, &String::from_utf8_lossy(&fs::read(&file)?));
    }
    if texts.0.is_empty() {
        return Err(format!("No licence files in {}", source.display()).into());
    }
    Ok(texts)
}

pub fn write(folder: &Path) -> Result<()> {
    fs::create_dir_all(folder)?;
    for (file, title, texts) in [
        ("rust.txt", "Rust crates in Oxidal's programs", rust()?),
        (
            "web.txt",
            "JavaScript packages in Oxidal's interface",
            web(&inventory::web_report()?)?,
        ),
        (
            "native.txt",
            "C and C++ source used by the TONE3000 adapter and Oxidal Pitch",
            native(Path::new(NATIVE))?,
        ),
    ] {
        fs::write(folder.join(file), texts.print(title))?;
        println!("{file}: {} licence texts", texts.0.len());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn groups_parts_that_share_a_text() {
        let mut texts = Texts::default();
        texts.add("one 1.0.0", "Same text\r\n");
        texts.add("two 2.0.0", "Same text");
        assert_eq!(texts.0.len(), 1);
        let printed = texts.print("Title");
        assert!(printed.contains("one 1.0.0\ntwo 2.0.0\n\nSame text\n"));
    }

    #[test]
    fn stops_for_a_part_without_terms() {
        let mut texts = Texts::default();
        assert!(texts.add_named("a 1", "MIT OR Apache-2.0", "").is_err());
        texts.add("b 1", "Apache License\nEND OF TERMS AND CONDITIONS");
        texts.add_named("a 1", "MIT OR Apache-2.0", "").unwrap();
        assert_eq!(texts.0.len(), 1);
        assert!(texts.add_named("c 1", "ISC", "Someone").is_err());
        assert!(texts.add_named("d 1", "MIT", "").is_err());
        texts.add_named("d 1", "MIT", "Someone").unwrap();
        assert!(texts.print("").contains("Copyright (c) Someone"));
    }

    #[test]
    fn knows_licence_files_from_code() {
        for name in [
            "LICENSE",
            "LICENCE.md",
            "COPYING.MPL2",
            "NOTICE",
            "UNLICENSE",
        ] {
            assert!(is_licence(name), "{name}");
        }
        for name in ["license.rs", "README.md", "notice.js"] {
            assert!(!is_licence(name), "{name}");
        }
    }
}
