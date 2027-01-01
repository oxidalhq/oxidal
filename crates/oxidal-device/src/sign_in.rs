// SPDX-FileCopyrightText: 2027 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! The password for signing in to Oxidal in a browser, where the device keeps
//! one that root can read. Older cards hold only a one-way code of it.
//! @see docs/device-service.md
use crate::Secret;
use std::{io::Read, path::Path};

const FILES: [&str; 2] = [
    // Made by the oxidal-web package.
    "/var/lib/oxidal-web/private/password",
    // Written when a card is made with per-device access.
    "/etc/oxidal/access.password",
];
const LIMIT: u64 = 256;

fn read(path: &Path) -> Option<Secret> {
    let file = std::fs::File::open(path).ok()?;
    if !file.metadata().ok()?.is_file() {
        return None;
    }
    let mut text = String::new();
    file.take(LIMIT + 1).read_to_string(&mut text).ok()?;
    let password = text.trim_end_matches(['\r', '\n']);
    let readable = !password.is_empty()
        && text.len() as u64 <= LIMIT
        && !password.chars().any(char::is_control);
    readable.then(|| Secret(password.to_owned()))
}
fn first<'a>(files: impl IntoIterator<Item = &'a str>) -> Option<Secret> {
    files.into_iter().find_map(|path| read(Path::new(path)))
}
pub fn password() -> Result<Secret, &'static str> {
    first(FILES).ok_or("This device keeps its sign-in password only as a one-way code")
}
pub fn kept() -> bool {
    first(FILES).is_some()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn reads_one_kept_password_and_nothing_else() {
        let root = std::env::temp_dir().join(format!("oxidal-sign-in-{}", std::process::id()));
        std::fs::create_dir_all(&root).unwrap();
        let path = |name: &str| root.join(name).to_str().unwrap().to_owned();
        std::fs::write(path("empty"), "\n").unwrap();
        std::fs::write(path("long"), "x".repeat(300)).unwrap();
        std::fs::write(path("lines"), "one\ntwo\n").unwrap();
        std::fs::write(path("kept"), " test-only pass \n").unwrap();
        for name in ["missing", "empty", "long", "lines", "."] {
            assert!(read(Path::new(&path(name))).is_none(), "{name}");
        }
        let files = [path("missing"), path("kept")];
        let found = first(files.iter().map(String::as_str)).unwrap();
        assert_eq!(found.0, " test-only pass ");
        assert!(!format!("{found:?}").contains("test-only"));
        std::fs::remove_dir_all(root).unwrap();
    }
}
