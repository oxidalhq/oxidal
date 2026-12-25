// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! What an Oxidal OS image may hold and start. See os/images/README.md.
use std::fs;

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
pub const PACKAGES: &str = "os/images/packages.txt";
pub const SERVICES: &str = "os/images/services.txt";

/// One listed package or service, for the system being built.
#[derive(Debug)]
pub struct Entry {
    pub section: String,
    pub name: String,
}

impl Entry {
    /// A name ending in * covers a version number inside a package name.
    pub fn covers(&self, name: &str) -> bool {
        self.name
            .strip_suffix('*')
            .map_or(self.name == name, |start| name.starts_with(start))
    }
}

fn parse(text: &str, system: &str, systems: &[&str]) -> Result<Vec<Entry>> {
    let mut section = "";
    let mut entries: Vec<Entry> = Vec::new();
    for (number, line) in text.lines().enumerate() {
        let line = line.trim();
        let fail = |problem: &str| format!("Line {}: {problem}: {line}", number + 1);
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        if let Some(name) = line
            .strip_prefix('[')
            .and_then(|name| name.strip_suffix(']'))
        {
            section = name;
            continue;
        }
        let mut words = line.splitn(3, ' ');
        let (Some(name), Some(used_by), Some(reason)) = (words.next(), words.next(), words.next())
        else {
            return Err(fail("Give a name, the systems and a reason").into());
        };
        if section.is_empty() || reason.trim().is_empty() {
            return Err(fail("Give a section and a reason").into());
        }
        if used_by != "all" && used_by.split(',').any(|name| !systems.contains(&name)) {
            return Err(fail("Unknown system").into());
        }
        if used_by != "all" && !used_by.split(',').any(|name| name == system) {
            continue;
        }
        if entries.iter().any(|entry| entry.name == name) {
            return Err(fail("Listed twice").into());
        }
        entries.push(Entry {
            section: section.into(),
            name: name.into(),
        });
    }
    Ok(entries)
}

pub fn read(path: &str, system: &str, systems: &[&str]) -> Result<Vec<Entry>> {
    let text = fs::read_to_string(path)?;
    parse(&text, system, systems).map_err(|error| format!("{path}: {error}").into())
}

pub fn names<'a>(entries: &'a [Entry], section: &str) -> Vec<&'a str> {
    entries
        .iter()
        .filter(|entry| entry.section == section)
        .map(|entry| entry.name.as_str())
        .collect()
}

/// Everything found that no entry covers.
pub fn unlisted<'a>(entries: &[Entry], found: impl Iterator<Item = &'a str>) -> Vec<&'a str> {
    found
        .filter(|name| !entries.iter().any(|entry| entry.covers(name)))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    const SYSTEMS: &[&str] = &["pi5", "pc"];
    const LIST: &str = "# Start-up\n[chosen]\nkernel pi5 Kernel\nssh all Recovery sign-in\n\
                        [needed]\nkernel-6* pi5 The kernel itself\ngrub pc Start-up\n";

    #[test]
    fn keeps_the_entries_of_one_system() {
        let entries = parse(LIST, "pi5", SYSTEMS).unwrap();
        assert_eq!(names(&entries, "chosen"), ["kernel", "ssh"]);
        assert_eq!(names(&entries, "needed"), ["kernel-6*"]);
        let found = ["kernel", "kernel-6.1", "ssh", "grub", "ssh-server"];
        assert_eq!(
            unlisted(&entries, found.into_iter()),
            ["grub", "ssh-server"]
        );
    }

    #[test]
    fn needs_a_reason_and_a_known_system() {
        for wrong in ["ssh all Early\n", "[a]\nssh all\n", "[a]\nssh mac Reason\n"] {
            assert!(parse(wrong, "pc", SYSTEMS).is_err(), "{wrong}");
        }
        assert!(parse("[a]\nssh all One\nssh pc Two\n", "pc", SYSTEMS).is_err());
    }
}
