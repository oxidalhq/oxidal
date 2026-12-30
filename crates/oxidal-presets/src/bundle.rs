// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Immutable expanded bundles in the application's private storage root.
//! Integrity/structural inspection is not native/LV2 playback qualification.
use crate::{
    Error, Result, inspect,
    manifest::{MAX_MANIFEST_BYTES, Manifest, Resource, ResourceKind},
};
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, BTreeSet},
    fs,
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::atomic::{AtomicU64, Ordering},
};

/// An exact manifest and its checked payloads. Keeping fields private prevents a
/// previously verified revision from being paired with changed declarations.
#[derive(Debug, Clone)]
pub struct Bundle {
    manifest: Manifest,
    manifest_bytes: Vec<u8>,
    resources: BTreeMap<String, Vec<u8>>,
    revision: String,
}
impl Bundle {
    pub fn from_parts(
        manifest_bytes: Vec<u8>,
        resources: BTreeMap<String, Vec<u8>>,
    ) -> Result<Self> {
        let manifest = Manifest::parse(&manifest_bytes)?;
        if resources.len() != manifest.resources.len() {
            return Err(Error::Invalid("Missing or unlisted bundle resource"));
        }
        for resource in &manifest.resources {
            let bytes = resources
                .get(&resource.id)
                .ok_or(Error::Invalid("Missing bundle resource"))?;
            verify_payload(resource, bytes)?;
        }
        let revision = digest(&manifest_bytes);
        Ok(Self {
            manifest,
            manifest_bytes,
            resources,
            revision,
        })
    }
    pub fn manifest(&self) -> &Manifest {
        &self.manifest
    }
    pub fn manifest_bytes(&self) -> &[u8] {
        &self.manifest_bytes
    }
    pub fn resource(&self, id: &str) -> Option<&[u8]> {
        self.resources.get(id).map(Vec::as_slice)
    }
    /// Binds the exact manifest and its catalog of verified payload digests.
    /// Different metadata/roles/routing always invalidate an earlier revision.
    pub fn revision(&self) -> &str {
        &self.revision
    }
}
fn verify_payload(resource: &Resource, bytes: &[u8]) -> Result<()> {
    if bytes.len() as u64 != resource.bytes || digest(bytes) != resource.sha256 {
        return Err(Error::Invalid("Bundle resource integrity failed"));
    }
    if matches!(
        resource.kind,
        ResourceKind::Tone3000Preset | ResourceKind::Tone3000Source
    ) {
        inspect(bytes)?;
    }
    Ok(())
}
fn digest(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}

/// The root is a trusted, application-owned directory, not an arbitrary folder
/// writable by an adversary. Snapshots are immutable after atomic publication.
/// ZIP extraction and plugin state restoration are deliberately separate layers.
#[derive(Debug)]
pub struct BundleStore {
    root: PathBuf,
}
impl BundleStore {
    pub fn new(root: PathBuf) -> Self {
        Self { root }
    }
    fn path(&self, revision: &str) -> Result<PathBuf> {
        if revision.len() != 64
            || !revision
                .bytes()
                .all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c))
        {
            return Err(Error::Invalid("Invalid bundle revision"));
        }
        Ok(self.root.join(revision))
    }
    /// Hash-verified declarations for library browsing. Payload verification still
    /// happens in `read` before preparation; this does not establish playability.
    pub fn manifest(&self, revision: &str) -> Result<Manifest> {
        directory(&self.root)?;
        let root = self.path(revision)?;
        directory(&root)?;
        let bytes = read_bounded(&root.join("manifest.json"), MAX_MANIFEST_BYTES as u64)?;
        if digest(&bytes) != revision {
            return Err(Error::Invalid("Bundle manifest integrity failed"));
        }
        Manifest::parse(&bytes)
    }
    /// Changes only when the saved manifest does, so a list can keep what it
    /// worked out from it. See [`crate::Remembered`].
    pub fn stamp(&self, revision: &str) -> Result<crate::Stamp> {
        let root = self.path(revision)?;
        directory(&root)?;
        crate::stamp(&root.join("manifest.json"))
    }
    pub fn read(&self, revision: &str) -> Result<Bundle> {
        directory(&self.root)?;
        let root = self.path(revision)?;
        directory(&root)?;
        let manifest_bytes = read_bounded(&root.join("manifest.json"), MAX_MANIFEST_BYTES as u64)?;
        if digest(&manifest_bytes) != revision {
            return Err(Error::Invalid("Bundle manifest integrity failed"));
        }
        let manifest = Manifest::parse(&manifest_bytes)?;
        let mut expected = BTreeMap::from([(PathBuf::from("manifest.json"), false)]);
        for resource in &manifest.resources {
            let path = PathBuf::from(&resource.path);
            for parent in path
                .ancestors()
                .skip(1)
                .filter(|p| !p.as_os_str().is_empty())
            {
                expected.insert(parent.to_owned(), true);
            }
            expected.insert(path, false);
        }
        // Enumerate before opening payloads. Reject extra files, symlinks and
        // special entries, including symlinked ancestor directories.
        let mut pending = vec![PathBuf::new()];
        let mut seen = BTreeSet::new();
        while let Some(relative) = pending.pop() {
            for entry in fs::read_dir(root.join(relative))? {
                let entry = entry?;
                let path = entry.path();
                let path = path
                    .strip_prefix(&root)
                    .map_err(|_| Error::Invalid("Invalid bundle path"))?
                    .to_owned();
                let is_directory = *expected
                    .get(&path)
                    .ok_or(Error::Invalid("Unlisted bundle entry"))?;
                let kind = entry.file_type()?;
                if (is_directory && !kind.is_dir()) || (!is_directory && !kind.is_file()) {
                    return Err(Error::Invalid("Bundle contains a symlink or special entry"));
                }
                if !seen.insert(path.clone()) {
                    return Err(Error::Invalid("Duplicate bundle entry"));
                }
                if is_directory {
                    pending.push(path);
                }
            }
        }
        if seen.len() != expected.len() {
            return Err(Error::Invalid("Missing bundle entry"));
        }
        let mut resources = BTreeMap::new();
        for resource in &manifest.resources {
            resources.insert(
                resource.id.clone(),
                read_bounded(&root.join(&resource.path), resource.bytes)?,
            );
        }
        Bundle::from_parts(manifest_bytes, resources)
    }
    /// Identify individual declared files after whole-bundle verification failed.
    /// Recheck the stored manifest before using its relative paths.
    pub fn unavailable_resources(&self, revision: &str) -> Result<Vec<Resource>> {
        let manifest = self.manifest(revision)?;
        let root = self.path(revision)?;
        let mut unavailable = Vec::new();
        for resource in manifest.resources {
            let path = root.join(&resource.path);
            let result = (|| {
                let mut parent = root.clone();
                if let Some(dir) = Path::new(&resource.path).parent() {
                    for component in dir.components() {
                        parent.push(component);
                        directory(&parent)?;
                    }
                }
                let bytes = read_bounded(&path, resource.bytes)?;
                verify_payload(&resource, &bytes)
            })();
            if result.is_err() {
                unavailable.push(resource);
            }
        }
        Ok(unavailable)
    }
    /// Publish a complete new revision without replacing earlier revisions.
    /// The logical preset UUID stays in the manifest; Save As supplies a new UUID.
    pub fn save(&self, bundle: &Bundle) -> Result<String> {
        self.save_with(bundle, || Ok(()))
    }
    fn save_with(
        &self,
        bundle: &Bundle,
        before_publish: impl FnOnce() -> Result<()>,
    ) -> Result<String> {
        static SEQUENCE: AtomicU64 = AtomicU64::new(0);
        let path = self.path(bundle.revision())?;
        fs::create_dir_all(&self.root)?;
        directory(&self.root)?;
        if path.try_exists()? {
            self.read(bundle.revision())?;
            return Ok(bundle.revision.clone());
        }
        let temporary = self.root.join(format!(
            ".save-{}-{}",
            std::process::id(),
            SEQUENCE.fetch_add(1, Ordering::Relaxed)
        ));
        private_directory(&temporary)?;
        let result = (|| {
            write_new(&temporary.join("manifest.json"), bundle.manifest_bytes())?;
            let mut directories = BTreeSet::new();
            for resource in &bundle.manifest.resources {
                let target = temporary.join(&resource.path);
                let parent = target
                    .parent()
                    .ok_or(Error::Invalid("Invalid bundle parent"))?;
                fs::create_dir_all(parent)?;
                for ancestor in parent.ancestors().take_while(|p| p.starts_with(&temporary)) {
                    directories.insert(ancestor.to_path_buf());
                }
                write_new(&target, &bundle.resources[&resource.id])?;
            }
            // Sync files, then their containing directories, then publish and sync
            // the root directory. Empty passthrough rigs still sync the manifest.
            for parent in directories.iter().rev() {
                fs::File::open(parent)?.sync_all()?;
            }
            fs::File::open(&temporary)?.sync_all()?;
            before_publish()?;
            fs::rename(&temporary, &path)?;
            fs::File::open(&self.root)?.sync_all()?;
            Ok(bundle.revision.clone())
        })();
        if result.is_err() {
            let _ = fs::remove_dir_all(&temporary);
        }
        result
    }
    /// Atomically promote a checked bundle staged on this filesystem. The
    /// staged revision directory is consumed, so a receipt cannot resurrect
    /// a revision deleted after successful publication.
    pub fn publish_prepared(&self, staging: &Self, revision: &str) -> Result<Bundle> {
        let target = self.path(revision)?;
        if target.try_exists()? {
            return self.read(revision);
        }
        let bundle = staging.read(revision)?;
        fs::create_dir_all(&self.root)?;
        directory(&self.root)?;
        fs::rename(staging.path(revision)?, &target)?;
        fs::File::open(&self.root)?.sync_all()?;
        fs::File::open(&staging.root)?.sync_all()?;
        Ok(bundle)
    }

    pub fn list(&self) -> Result<Vec<String>> {
        let entries = match fs::read_dir(&self.root) {
            Ok(entries) => entries,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(vec![]),
            Err(e) => return Err(e.into()),
        };
        directory(&self.root)?;
        let mut revisions = Vec::new();
        for entry in entries {
            let entry = entry?;
            let revision = entry
                .file_name()
                .into_string()
                .map_err(|_| Error::Invalid("Invalid bundle entry name"))?;
            if revision.starts_with(".save-") {
                continue;
            }
            self.path(&revision)?;
            if !entry.file_type()?.is_dir() {
                return Err(Error::Invalid("Invalid bundle revision directory"));
            }
            revisions.push(revision);
        }
        revisions.sort();
        Ok(revisions)
    }
}
fn directory(path: &Path) -> Result<()> {
    if !fs::symlink_metadata(path)?.is_dir() {
        return Err(Error::Invalid("Invalid bundle directory"));
    }
    Ok(())
}
fn private_directory(path: &Path) -> Result<()> {
    let mut builder = fs::DirBuilder::new();
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        builder.mode(0o700);
    }
    builder.create(path)?;
    Ok(())
}
fn read_bounded(path: &Path, limit: u64) -> Result<Vec<u8>> {
    let metadata = fs::symlink_metadata(path)?;
    if !metadata.is_file() || metadata.len() > limit {
        return Err(Error::Invalid("Invalid or oversized bundle file"));
    }
    let mut bytes = Vec::new();
    fs::File::open(path)?
        .take(limit + 1)
        .read_to_end(&mut bytes)?;
    if bytes.len() as u64 > limit {
        return Err(Error::Invalid("Bundle file exceeds byte limit"));
    }
    Ok(bytes)
}
fn write_new(path: &Path, bytes: &[u8]) -> Result<()> {
    let mut file = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(path)?;
    file.write_all(bytes)?;
    file.sync_all()?;
    Ok(())
}

#[cfg(test)]
mod tests;
