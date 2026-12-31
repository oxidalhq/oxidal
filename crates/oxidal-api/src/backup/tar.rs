// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! The tar layer of a library backup: plain files only, uncompressed.
//! The writer produces the GNU form. The reader also takes what GNU tar and
//! bsdtar write, because earlier backups were made with the system's `tar`.
//! Format: POSIX.1-2017 `pax`, "ustar Interchange Format".
use std::{
    collections::BTreeSet,
    fs::File,
    io::{self, Read, Seek, SeekFrom},
};

const BLOCK: u64 = 512;
/// Most files and folders one backup may hold.
pub(super) const MAX_ENTRIES: usize = 200_000;
const MAX_NAME: usize = 1024;
/// Largest extended header that is read.
const MAX_EXTENDED: u64 = 64 * 1024;

pub(super) const CUT_SHORT: &str = "This backup is cut short. Copy or download it again.";
const DAMAGED: &str = "This backup is damaged. Copy or download it again.";
const NOT_TAR: &str = "This is not an Oxidal backup.";
const UNSAFE: &str = "This backup holds a file with an unsafe name, so none of it was used.";
const LINKS: &str = "This backup holds links or devices, so none of it was used.";

/// One file or folder in the archive. `offset` is where its content starts.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct Entry {
    pub name: String,
    pub offset: u64,
    pub size: u64,
    pub folder: bool,
}

/// Bytes that fill the last block of a file.
pub(super) fn padding(size: u64) -> usize {
    ((BLOCK - size % BLOCK) % BLOCK) as usize
}

fn octal(field: &mut [u8], value: u64) {
    let digits = field.len() - 1;
    if value < 1 << (3 * digits) {
        let text = format!("{value:0digits$o}");
        field[..digits].copy_from_slice(text.as_bytes());
    } else {
        // GNU form for sizes of 8 GiB and more: a marker bit, then big-endian.
        let bytes = value.to_be_bytes();
        let start = field.len() - bytes.len();
        field[start..].copy_from_slice(&bytes);
        field[0] = 0x80;
    }
}

fn block(name: &[u8], size: u64, kind: u8) -> [u8; BLOCK as usize] {
    let mut header = [0u8; BLOCK as usize];
    header[..name.len()].copy_from_slice(name);
    octal(&mut header[100..108], 0o600);
    octal(&mut header[108..116], 0);
    octal(&mut header[116..124], 0);
    octal(&mut header[124..136], size);
    octal(&mut header[136..148], 0);
    header[148..156].fill(b' ');
    header[156] = kind;
    header[257..265].copy_from_slice(b"ustar  \0");
    let sum: u32 = header.iter().map(|b| u32::from(*b)).sum();
    header[148..155].copy_from_slice(format!("{sum:06o}\0").as_bytes());
    header
}

/// The header of one file. Its content and `padding` follow.
pub(super) fn header(name: &str, size: u64) -> Vec<u8> {
    let bytes = name.as_bytes();
    if bytes.len() <= 100 {
        return block(bytes, size, b'0').to_vec();
    }
    // A long name goes in front, as a file of its own.
    let length = bytes.len() as u64 + 1;
    let mut out = block(b"././@LongLink", length, b'L').to_vec();
    out.extend_from_slice(bytes);
    out.resize(out.len() + 1 + padding(length), 0);
    out.extend_from_slice(&block(&bytes[..100], size, b'0'));
    out
}

/// The two empty blocks that end an archive.
pub(super) const END: [u8; 2 * BLOCK as usize] = [0; 2 * BLOCK as usize];

/// Bytes one file takes in the archive, header and padding included.
pub(super) fn stored_size(name: &str, size: u64) -> u64 {
    header(name, size).len() as u64 + size + padding(size) as u64
}

fn number(field: &[u8]) -> Option<u64> {
    if field[0] & 0x80 != 0 {
        let start = field.len() - 8;
        let clear = field[0] == 0x80 && field[1..start].iter().all(|b| *b == 0);
        return clear.then(|| u64::from_be_bytes(field[start..].try_into().expect("8 bytes")));
    }
    let text = std::str::from_utf8(field).ok()?;
    let text = text.trim_matches(|c| c == ' ' || c == '\0');
    if text.is_empty() {
        return Some(0);
    }
    u64::from_str_radix(text, 8).ok()
}

fn text(field: &[u8]) -> Result<String, &'static str> {
    let end = field.iter().position(|b| *b == 0).unwrap_or(field.len());
    String::from_utf8(field[..end].to_vec()).map_err(|_| UNSAFE)
}

/// `length key=value\n` records; only the name and size matter here.
fn extended(bytes: &[u8]) -> Result<(Option<String>, Option<u64>), &'static str> {
    let (mut name, mut size) = (None, None);
    let mut rest = bytes;
    while !rest.is_empty() {
        let space = rest.iter().position(|b| *b == b' ').ok_or(DAMAGED)?;
        let length: usize = std::str::from_utf8(&rest[..space])
            .ok()
            .and_then(|n| n.parse().ok())
            .filter(|n| *n > space + 1 && *n <= rest.len())
            .ok_or(DAMAGED)?;
        let record = &rest[space + 1..length - 1];
        rest = &rest[length..];
        // Values such as macOS file attributes are not always text.
        if let Some(value) = record.strip_prefix(b"path=") {
            name = Some(String::from_utf8(value.to_vec()).map_err(|_| UNSAFE)?);
        } else if let Some(value) = record.strip_prefix(b"size=") {
            let value = std::str::from_utf8(value).ok().and_then(|n| n.parse().ok());
            size = Some(value.ok_or(DAMAGED)?);
        } else if record.starts_with(b"GNU.sparse") {
            return Err(LINKS);
        }
    }
    Ok((name, size))
}

fn safe(name: &str) -> bool {
    name.len() <= MAX_NAME
        && !name.contains('\\')
        && !name.chars().any(char::is_control)
        && name
            .split('/')
            .all(|part| !matches!(part, "" | "." | "..") && part.len() <= 255)
}

/// Lists the archive without reading its files. Refuses unsafe names, links,
/// devices, names used twice, and a file that is also a folder.
pub(super) fn entries(file: &mut File) -> Result<Vec<Entry>, String> {
    let total = file.metadata().map_err(|e| e.to_string())?.len();
    let mut found = Vec::new();
    let mut names = BTreeSet::new();
    let (mut long_name, mut long_size) = (None, None);
    let mut at = 0;
    let read = |file: &mut File, at: u64, length: usize| -> Result<Vec<u8>, String> {
        let mut bytes = vec![0; length];
        file.seek(SeekFrom::Start(at)).map_err(|e| e.to_string())?;
        match file.read_exact(&mut bytes) {
            Ok(()) => Ok(bytes),
            Err(e) if e.kind() == io::ErrorKind::UnexpectedEof => Err(CUT_SHORT.into()),
            Err(e) => Err(e.to_string()),
        }
    };
    loop {
        if at + BLOCK > total {
            return Err(if at == 0 { NOT_TAR } else { CUT_SHORT }.into());
        }
        let header = read(file, at, BLOCK as usize)?;
        if header.iter().all(|b| *b == 0) {
            break;
        }
        let sum: u64 = header
            .iter()
            .enumerate()
            .map(|(i, b)| u64::from(if (148..156).contains(&i) { b' ' } else { *b }))
            .sum();
        if number(&header[148..156]) != Some(sum) {
            return Err(if at == 0 { NOT_TAR } else { DAMAGED }.into());
        }
        let kind = header[156];
        let own_size = number(&header[124..136]).ok_or(DAMAGED)?;
        let size = if matches!(kind, b'x' | b'g' | b'L') {
            own_size
        } else {
            long_size.take().unwrap_or(own_size)
        };
        let offset = at + BLOCK;
        let end = offset
            .checked_add(size)
            .and_then(|end| end.checked_add(padding(size) as u64))
            .ok_or(DAMAGED)?;
        if end > total {
            return Err(CUT_SHORT.into());
        }
        at = end;
        if matches!(kind, b'x' | b'g' | b'L') {
            if size > MAX_EXTENDED {
                return Err(DAMAGED.into());
            }
            let bytes = read(file, offset, size as usize)?;
            match kind {
                b'L' => long_name = Some(text(&bytes)?),
                b'x' => {
                    let (name, size) = extended(&bytes)?;
                    long_name = name.or(long_name);
                    long_size = size;
                }
                _ => {}
            }
            continue;
        }
        let folder = kind == b'5';
        if !folder && !matches!(kind, b'0' | b'\0') {
            return Err(LINKS.into());
        }
        let name = match long_name.take() {
            Some(name) => name,
            None => {
                let name = text(&header[..100])?;
                // The GNU form keeps times where POSIX keeps a name prefix.
                let prefix = if &header[257..263] == b"ustar\0" {
                    text(&header[345..500])?
                } else {
                    String::new()
                };
                if prefix.is_empty() {
                    name
                } else {
                    format!("{prefix}/{name}")
                }
            }
        };
        let name = name.trim_end_matches('/');
        if !safe(name) {
            return Err(UNSAFE.into());
        }
        if !names.insert(name.to_owned()) {
            return Err("This backup holds the same file twice, so none of it was used.".into());
        }
        if found.len() >= MAX_ENTRIES {
            return Err("This backup holds more than 200,000 files.".into());
        }
        found.push(Entry {
            name: name.to_owned(),
            offset,
            size: if folder { 0 } else { size },
            folder,
        });
    }
    // A file must not also be the folder of another file.
    let files: BTreeSet<&str> = found
        .iter()
        .filter(|e| !e.folder)
        .map(|e| e.name.as_str())
        .collect();
    let clash = found.iter().any(|entry| {
        entry
            .name
            .match_indices('/')
            .any(|(i, _)| files.contains(&entry.name[..i]))
    });
    if clash {
        return Err(UNSAFE.into());
    }
    Ok(found)
}

#[cfg(test)]
pub(super) mod tests {
    use super::*;
    use std::{io::Write, path::PathBuf};

    pub(crate) struct Temporary(pub PathBuf);
    impl Temporary {
        pub(crate) fn new(name: &str) -> Self {
            let id = crate::media::new_id();
            let path = std::env::temp_dir().join(format!("oxidal-{name}-{id}"));
            std::fs::create_dir_all(&path).unwrap();
            Self(path)
        }
    }
    impl Drop for Temporary {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }
    fn archive(files: &[(&str, &[u8])]) -> Vec<u8> {
        let mut out = Vec::new();
        for (name, bytes) in files {
            out.extend(header(name, bytes.len() as u64));
            out.extend_from_slice(bytes);
            out.resize(out.len() + padding(bytes.len() as u64), 0);
        }
        out.extend(END);
        out
    }
    fn list(bytes: &[u8]) -> Result<Vec<Entry>, String> {
        let root = Temporary::new("tar");
        let path = root.0.join("a.tar");
        File::create(&path).unwrap().write_all(bytes).unwrap();
        entries(&mut File::open(&path).unwrap())
    }

    #[test]
    fn written_archives_read_back_with_long_names_and_exact_sizes() {
        let long = format!("presets/bundles/{}/{}.wav", "a".repeat(64), "b".repeat(80));
        let files: [(&str, &[u8]); 3] =
            [("manifest.json", b"{}"), (&long, &[7; 513]), ("empty", b"")];
        let bytes = archive(&files);
        let sizes: u64 = files
            .iter()
            .map(|(name, data)| stored_size(name, data.len() as u64))
            .sum();
        assert_eq!(bytes.len() as u64, sizes + END.len() as u64);
        let found = list(&bytes).unwrap();
        for (entry, (name, data)) in found.iter().zip(files) {
            assert_eq!(entry.name, name);
            let start = entry.offset as usize;
            assert_eq!(&bytes[start..start + entry.size as usize], data);
        }
        assert_eq!(found.len(), 3);
    }

    #[test]
    fn sizes_of_8_gib_and_more_survive_the_header() {
        for size in [0, 0o77777777777, 1 << 33, 1 << 40] {
            assert_eq!(number(&block(b"a", size, b'0')[124..136]), Some(size));
        }
    }

    #[cfg(unix)]
    #[test]
    fn archives_from_the_system_tar_are_read() {
        let root = Temporary::new("system-tar");
        let deep = format!("presets/bundles/{}/{}", "a".repeat(64), "b".repeat(80));
        std::fs::create_dir_all(root.0.join(&deep)).unwrap();
        std::fs::write(root.0.join(&deep).join("cab.wav"), b"sound").unwrap();
        let path = root.0.join("a.tar");
        let done = std::process::Command::new("/usr/bin/tar")
            .arg("-cf")
            .arg(&path)
            .arg("-C")
            .arg(&root.0)
            .arg("presets")
            .status()
            .unwrap();
        assert!(done.success());
        let found = entries(&mut File::open(&path).unwrap()).unwrap();
        let wav = format!("{deep}/cab.wav");
        assert!(found.iter().any(|e| e.name == wav && e.size == 5));
        assert!(found.iter().any(|e| e.name == deep && e.folder));
    }

    #[test]
    fn every_cut_is_noticed() {
        let bytes = archive(&[("a", &[1; 600]), ("b", b"2")]);
        for length in [1, 511, 512, 700, 1536, 1537, 2048, 2560] {
            assert!(list(&bytes[..length]).is_err(), "cut at {length}");
        }
        // One of the two closing blocks is enough.
        assert!(list(&bytes[..bytes.len() - 512]).is_ok());
    }

    #[test]
    fn unsafe_names_links_and_repeats_are_refused() {
        for name in ["../a", "a/../b", "/a", "a//b", "./a", "a\\b", "a\nb"] {
            assert!(list(&archive(&[(name, b"x")])).is_err(), "{name:?}");
        }
        assert!(list(&archive(&[("a", b"1"), ("a", b"2")])).is_err());
        assert!(list(&archive(&[("a", b"1"), ("a/b", b"2")])).is_err());
        for kind in *b"123467KSV" {
            let mut bytes = block(b"link", 0, kind).to_vec();
            bytes.extend(END);
            assert!(list(&bytes).is_err(), "type {}", char::from(kind));
        }
    }

    #[test]
    fn a_changed_header_or_another_kind_of_file_is_refused() {
        let mut bytes = archive(&[("a", b"1"), ("b", b"2")]);
        bytes[1024] = b'c';
        assert_eq!(list(&bytes).unwrap_err(), DAMAGED);
        assert_eq!(list(&[0x50; 4096]).unwrap_err(), NOT_TAR);
        assert_eq!(list(b"").unwrap_err(), NOT_TAR);
    }
}
