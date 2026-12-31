// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Verified persistent NAM/IR library and audition assets. A file is not a saved rig.
use crate::{Error, MAX_FILE_BYTES, Result};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeMap,
    fs,
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::{Arc, Mutex, OnceLock},
    time::SystemTime,
};

#[derive(Debug)]
struct IndexEntry {
    id: String,
    format: String,
    downloaded: bool,
    search: String,
    sort: String,
    /// The folder the file was imported into.
    folder: String,
    /// The tone's gear type (amp, amp-cab, pedal…), when known.
    gear: String,
}
#[derive(Debug)]
struct CachedIndex {
    modified: SystemTime,
    entries: Arc<Vec<IndexEntry>>,
}
static LIBRARY_INDEX: OnceLock<Mutex<BTreeMap<PathBuf, CachedIndex>>> = OnceLock::new();

#[derive(Debug, Clone, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct ModelAsset {
    pub schema: u32,
    pub tone_id: u64,
    pub model_id: u64,
    pub title: String,
    pub name: String,
    pub format: String,
    pub sha256: String,
    /// Creator, license, artwork sources and one model descriptor, without credentials or signed URLs.
    pub tone: serde_json::Value,
}
impl ModelAsset {
    fn validate(&self) -> Result<()> {
        let local = self.tone["local"].as_bool() == Some(true);
        if self.schema != 1
            || if local {
                self.tone_id != 0
            } else {
                self.tone_id == 0
            }
            || self.model_id == 0
            || !matches!(self.format.as_str(), "nam" | "ir")
            || !hash(&self.sha256)
            || self.title.is_empty()
            || self.title.len() > 512
            || self.name.is_empty()
            || self.name.len() > 512
            || self
                .title
                .chars()
                .chain(self.name.chars())
                .any(char::is_control)
            || !self.tone.is_object()
            || self.tone["id"].as_u64() != Some(self.tone_id)
        {
            return Err(Error::Invalid("Invalid model metadata"));
        }
        if local
            && (self.tone["format"].as_str() != Some(self.format.as_str())
                || self.tone["models"].as_array().is_none_or(|m| {
                    m.is_empty() || !m.iter().any(|m| m["id"].as_u64() == Some(self.model_id))
                }))
        {
            return Err(Error::Invalid("Invalid local model identity"));
        }
        Ok(())
    }
    pub fn filename(&self) -> &'static str {
        if self.format == "nam" {
            "model.nam"
        } else {
            "model.wav"
        }
    }
}
fn hash(id: &str) -> bool {
    id.len() == 64
        && id
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}
fn digest(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}
fn read(path: &Path, max: usize) -> Result<Vec<u8>> {
    let metadata = fs::symlink_metadata(path)?;
    if !metadata.file_type().is_file() || metadata.len() > max as u64 {
        return Err(Error::Invalid("Invalid model cache file"));
    }
    let mut bytes = Vec::new();
    fs::File::open(path)?
        .take(max as u64 + 1)
        .read_to_end(&mut bytes)?;
    if bytes.len() > max {
        return Err(Error::Invalid("Model cache file exceeds limit"));
    }
    Ok(bytes)
}
fn natural_name(a: &str, b: &str) -> std::cmp::Ordering {
    let (a, b) = (a.to_lowercase(), b.to_lowercase());
    let (a, b) = (a.as_bytes(), b.as_bytes());
    let (mut i, mut j) = (0, 0);
    while i < a.len() && j < b.len() {
        if a[i].is_ascii_digit() && b[j].is_ascii_digit() {
            let (start_i, start_j) = (i, j);
            while i < a.len() && a[i].is_ascii_digit() {
                i += 1;
            }
            while j < b.len() && b[j].is_ascii_digit() {
                j += 1;
            }
            let (mut x, mut y) = (start_i, start_j);
            while x < i && a[x] == b'0' {
                x += 1;
            }
            while y < j && b[y] == b'0' {
                y += 1;
            }
            let order = (i - x).cmp(&(j - y)).then_with(|| a[x..i].cmp(&b[y..j]));
            if !order.is_eq() {
                return order;
            }
        } else {
            let order = a[i].cmp(&b[j]);
            if !order.is_eq() {
                return order;
            }
            i += 1;
            j += 1;
        }
    }
    a.len().cmp(&b.len())
}
fn directory(path: &Path) -> Result<()> {
    if !fs::symlink_metadata(path)?.file_type().is_dir() {
        return Err(Error::Invalid("Invalid model cache directory"));
    }
    Ok(())
}
/// A bounded page of local metadata plus its next immutable identity cursor.
pub type LocalAssetPage = (Vec<(String, ModelAsset)>, Option<String>);

/// Which part of the library a page shows: one folder and one gear type.
#[derive(Debug, Clone, Default)]
pub struct Place {
    /// Files directly in this folder; `""` is the top level.
    pub folder: Option<String>,
    pub gear: Option<String>,
}

/// Folders the player arranges files in. Kept beside the store, never in a
/// file's own metadata, so moving a file never changes its identity or
/// breaks a rig that uses it. A file not moved stays in the folder it was
/// imported into.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ModelFolders {
    /// Folders made by hand, kept while empty.
    #[serde(default)]
    pub created: std::collections::BTreeSet<String>,
    /// Files moved out of their import folder, by asset identifier.
    #[serde(default)]
    pub moved: BTreeMap<String, String>,
}
impl ModelFolders {
    /// The folder a file is in now.
    pub fn of<'a>(&'a self, id: &str, imported: &'a str) -> &'a str {
        self.moved.get(id).map_or(imported, String::as_str)
    }
}

/// One folder and how many files it holds directly.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct FolderCount {
    pub path: String,
    pub files: u32,
}

/// A change to the player's folders.
#[derive(Debug, Clone, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum FolderEdit {
    Create {
        path: String,
    },
    /// Renames a folder and everything inside it.
    Rename {
        from: String,
        to: String,
    },
    /// Removes a folder; what it held moves up one level.
    Delete {
        path: String,
    },
    /// Moves files into a folder; `""` is the top level.
    Move {
        ids: Vec<String>,
        path: String,
    },
}

/// A display folder: relative, `/`-separated, no empty or dot parts.
pub fn valid_folder(path: &str) -> bool {
    !path.is_empty()
        && path.len() <= 512
        && !path.contains('\\')
        && !path.chars().any(char::is_control)
        && path
            .split('/')
            .all(|part| !part.trim().is_empty() && !matches!(part, "." | ".."))
}
/// Whether `folder` is `path` or a folder inside it.
fn inside(folder: &str, path: &str) -> bool {
    folder == path
        || folder
            .strip_prefix(path)
            .is_some_and(|rest| rest.starts_with('/'))
}
/// `path` with the folder `from` (or anything inside it) replaced by `to`.
fn rebase(path: &str, from: &str, to: &str) -> Option<String> {
    if path == from {
        Some(to.to_owned())
    } else {
        path.strip_prefix(from)
            .and_then(|rest| rest.strip_prefix('/'))
            .map(|rest| {
                if to.is_empty() {
                    rest.to_owned()
                } else {
                    format!("{to}/{rest}")
                }
            })
    }
}

#[derive(Debug)]
pub struct ModelStore {
    root: PathBuf,
}
impl ModelStore {
    pub fn new(root: PathBuf) -> Self {
        Self { root }
    }
    /// Bounded informational header inspection for an existing IR. Invalid or
    /// unsupported WAV headers have no information; playback still verifies bytes.
    pub fn wav_info(&self, id: &str) -> Result<Option<crate::WavInfo>> {
        let asset = self.metadata(id)?;
        if asset.format != "ir" {
            return Ok(None);
        }
        let path = self.root.join(id).join(asset.filename());
        let metadata = fs::symlink_metadata(&path)?;
        if !metadata.file_type().is_file() || metadata.len() > MAX_FILE_BYTES as u64 {
            return Ok(None);
        }
        let mut file = fs::File::open(path)?;
        Ok(crate::WavInfo::read(&mut file, metadata.len()))
    }
    /// Browser uploads are inert content-addressed assets, not provider identities.
    /// Native preparation remains the authority for model/IR compatibility.
    pub fn stage_local(&self, name: &str, bytes: &[u8]) -> Result<(String, ModelAsset)> {
        self.stage_local_in_folder(name, None, bytes)
    }
    /// A display-only relative folder preserves the organization of bulk imports.
    /// It is never resolved as a filesystem path.
    pub fn stage_local_in_folder(
        &self,
        name: &str,
        folder: Option<&str>,
        bytes: &[u8],
    ) -> Result<(String, ModelAsset)> {
        if folder.is_some_and(|f| {
            f.len() > 1024
                || f.contains('\\')
                || f.chars().any(char::is_control)
                || f.split('/')
                    .any(|p| p.is_empty() || matches!(p, "." | ".."))
        }) {
            return Err(Error::Invalid("Choose a relative display folder"));
        }
        if name.is_empty()
            || name.len() > 200
            || name.contains(['/', '\\'])
            || name.chars().any(char::is_control)
        {
            return Err(Error::Invalid("Choose a file name without a path"));
        }
        let path = Path::new(name);
        let extension = path
            .extension()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        let format = match extension.as_str() {
            "nam" => "nam",
            "wav" => "ir",
            _ => return Err(Error::Invalid("Choose a .nam or .wav file")),
        };
        if bytes.is_empty() || bytes.len() > MAX_FILE_BYTES {
            return Err(Error::Invalid("Model file must contain 1 byte to 32 MiB"));
        }
        let nam_info = if format == "nam" {
            let model: serde_json::Value = serde_json::from_slice(bytes)
                .map_err(|_| Error::Invalid("NAM file is not valid JSON"))?;
            if !model.is_object() || !model["architecture"].is_string() {
                return Err(Error::Invalid("NAM file has no architecture"));
            }
            Some(crate::NamInfo::from_model(&model))
        } else {
            None
        };
        if format == "ir"
            && (bytes.len() < 12
                || !matches!(&bytes[..4], b"RIFF" | b"RF64")
                || &bytes[8..12] != b"WAVE")
        {
            return Err(Error::Invalid("IR file is not a WAV file"));
        }
        let sha256 = digest(bytes);
        // Like the reference local loader, a positive content-stable model key
        // is scoped to its block. Tone id zero + local=true is never a catalog id.
        let model_id = u64::from(
            u32::from_str_radix(&sha256[..8], 16)
                .map_err(|_| Error::Invalid("Invalid content hash"))?
                % 0x7ffffffe
                + 1,
        );
        let title = path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or(name)
            .to_owned();
        let mut tone = serde_json::json!({"id":0,"local":true,"title":title,"format":format,"models":[{"id":model_id,"name":title,"model_url":format!("oxidal-model://{sha256}/{}",if format=="nam"{"model.nam"}else{"model.wav"})}]});
        if let Some(folder) = folder {
            tone["oxidal_folder"] = folder.into();
        }
        if let Some(info) = nam_info {
            tone["oxidal_nam"] =
                serde_json::to_value(info).map_err(|_| Error::Invalid("Invalid NAM metadata"))?;
        }
        let asset = ModelAsset {
            schema: 1,
            tone_id: 0,
            model_id,
            title,
            name: name.into(),
            format: format.into(),
            sha256,
            tone,
        };
        let id = self.stage(&asset, bytes)?;
        Ok((id, asset))
    }
    /// One local block with naturally ordered variants. All bytes are verified
    /// before publication; member ids address immutable individual assets only.
    pub fn collection(&self, ids: &[String]) -> Result<(String, ModelAsset)> {
        if ids.is_empty() || ids.len() > 1024 {
            return Err(Error::Invalid("Choose local model files"));
        }
        let mut members = Vec::new();
        let mut total = 0usize;
        for id in ids {
            let (asset, path) = self.read(id)?;
            if asset.tone_id != 0 || asset.tone["oxidal_collection"].is_array() {
                return Err(Error::Invalid("Collections require individual local files"));
            }
            if members
                .iter()
                .any(|(_, a, _): &(String, ModelAsset, PathBuf)| a.sha256 == asset.sha256)
            {
                continue;
            }
            if members.iter().any(|(_, a, _)| a.model_id == asset.model_id) {
                return Err(Error::Invalid(
                    "Local model identities collide; choose another collection",
                ));
            }
            total = total
                .checked_add(fs::metadata(&path)?.len() as usize)
                .ok_or(Error::Invalid("Collection size overflow"))?;
            if total > MAX_FILE_BYTES {
                return Err(Error::Invalid(
                    "Collection exceeds the 32 MiB embedded-state budget",
                ));
            }
            members.push((id.clone(), asset, path));
        }
        members.sort_by(|a, b| natural_name(&a.1.name, &b.1.name).then_with(|| a.0.cmp(&b.0)));
        let (_, first, path) = &members[0];
        if members.iter().any(|(_, a, _)| a.format != first.format) {
            return Err(Error::Invalid(
                "Choose only NAM files or only IR files for one collection",
            ));
        }
        let mut asset = first.clone();
        let mut models = Vec::new();
        for (_, member, _) in &members {
            models.push(member.tone["models"][0].clone());
        }
        asset.title = if members.len() == 1 {
            first.title.clone()
        } else {
            format!("{} files", members.len())
        };
        asset.tone["title"] = asset.title.clone().into();
        asset.tone["models"] = models.into();
        asset.tone["oxidal_collection"] = members
            .iter()
            .map(|(id, _, _)| id.clone())
            .collect::<Vec<_>>()
            .into();
        let bytes = read(path, MAX_FILE_BYTES)?;
        let id = self.stage(&asset, &bytes)?;
        Ok((id, asset))
    }
    /// Verify every collection member off the PCM owner. No caller-supplied paths.
    pub fn preparation(&self, id: &str) -> Result<(ModelAsset, Vec<(u64, PathBuf)>)> {
        let (asset, path) = self.read(id)?;
        let Some(ids) = asset.tone["oxidal_collection"].as_array() else {
            return Ok((asset.clone(), vec![(asset.model_id, path)]));
        };
        let models = asset.tone["models"]
            .as_array()
            .ok_or(Error::Invalid("Missing collection models"))?;
        if ids.is_empty() || ids.len() > 1024 || ids.len() != models.len() {
            return Err(Error::Invalid("Invalid collection members"));
        }
        let mut files = Vec::new();
        let mut total = 0u64;
        for (id, model) in ids.iter().zip(models) {
            let (member, path) = self.read(
                id.as_str()
                    .ok_or(Error::Invalid("Invalid collection identity"))?,
            )?;
            if member.tone_id != 0
                || member.format != asset.format
                || member.tone["oxidal_collection"].is_array()
                || model != &member.tone["models"][0]
                || files.iter().any(|(id, _)| *id == member.model_id)
            {
                return Err(Error::Invalid(
                    "Collection member differs from verified metadata",
                ));
            }
            total = total
                .checked_add(fs::metadata(&path)?.len())
                .ok_or(Error::Invalid("Collection size overflow"))?;
            if total > MAX_FILE_BYTES as u64 {
                return Err(Error::Invalid("Collection exceeds embedded-state budget"));
            }
            files.push((member.model_id, path));
        }
        Ok((asset, files))
    }
    /// Metadata listing is bounded per page; payload bytes are verified on use.
    pub fn local_page(&self, after: Option<&str>) -> Result<LocalAssetPage> {
        self.page(after, false)
    }
    /// Every model kept on this unit: local files and, with `downloads`,
    /// models fetched from TONE3000 too.
    pub fn page(&self, after: Option<&str>, downloads: bool) -> Result<LocalAssetPage> {
        self.legacy_page(after, downloads, None, "")
    }
    /// Filter before pagination so a match beyond the first page is reachable
    /// without loading every model payload or accumulating the library in a UI.
    pub fn filtered_page(
        &self,
        after: Option<&str>,
        downloads: bool,
        format: Option<&str>,
        query: &str,
    ) -> Result<LocalAssetPage> {
        self.filtered_page_in(after, downloads, format, query, &Place::default())
    }
    /// Like `filtered_page`, also limited to one folder (as the player has
    /// arranged it) and one gear type.
    pub fn filtered_page_in(
        &self,
        after: Option<&str>,
        downloads: bool,
        format: Option<&str>,
        query: &str,
        place: &Place,
    ) -> Result<LocalAssetPage> {
        if format.is_none() && query.is_empty() && place.folder.is_none() && place.gear.is_none() {
            return self.page(after, downloads);
        }
        if place
            .folder
            .as_deref()
            .is_some_and(|f| !f.is_empty() && !valid_folder(f))
            || place.gear.as_deref().is_some_and(|g| g.len() > 64)
        {
            return Err(Error::Invalid("Invalid model folder or gear"));
        }
        let folders = if place.folder.is_some() {
            self.folders()?
        } else {
            ModelFolders::default()
        };
        if format.is_some_and(|f| !matches!(f, "nam" | "ir"))
            || query.chars().count() > 256
            || after.is_some_and(|id| !hash(id))
        {
            return Err(Error::Invalid("Invalid model format, search or cursor"));
        }
        let index = self.browse_index()?;
        let start = match after {
            Some(id) => {
                index
                    .iter()
                    .position(|e| e.id == id)
                    .ok_or(Error::Conflict(
                        "File library changed; return to the first page",
                    ))?
                    + 1
            }
            None => 0,
        };
        let query = query.trim().to_lowercase();
        let matched = index
            .iter()
            .skip(start)
            .filter(|e| {
                (downloads || !e.downloaded)
                    && format.is_none_or(|f| e.format == f)
                    && e.search.contains(&query)
                    && place.gear.as_deref().is_none_or(|g| e.gear == g)
                    && place
                        .folder
                        .as_deref()
                        .is_none_or(|f| folders.of(&e.id, &e.folder) == f)
            })
            .take(65)
            .collect::<Vec<_>>();
        let next = (matched.len() > 64).then(|| matched[63].id.clone());
        let rows = matched
            .into_iter()
            .take(64)
            .map(|e| Ok((e.id.clone(), self.metadata(&e.id)?)))
            .collect::<Result<Vec<_>>>()?;
        Ok((rows, next))
    }
    /// Immutable metadata is indexed once per directory generation. New asset
    /// publication/removal changes the root mtime; payloads are never cached.
    fn browse_index(&self) -> Result<Arc<Vec<IndexEntry>>> {
        let modified = match fs::symlink_metadata(&self.root) {
            Ok(m) if m.file_type().is_dir() => m.modified()?,
            Ok(_) => return Err(Error::Invalid("Invalid model directory")),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Arc::new(Vec::new())),
            Err(e) => return Err(e.into()),
        };
        let mut cache = LIBRARY_INDEX
            .get_or_init(Default::default)
            .lock()
            .map_err(|_| Error::Invalid("Model index unavailable"))?;
        if let Some(cached) = cache.get(&self.root).filter(|c| c.modified == modified) {
            return Ok(cached.entries.clone());
        }
        let mut entries = Vec::new();
        let mut bytes = 0usize;
        for entry in fs::read_dir(&self.root)? {
            let id = entry?.file_name().to_string_lossy().into_owned();
            if !hash(&id) {
                continue;
            }
            if entries.len() >= 131072 {
                return Err(Error::Invalid(
                    "Model library exceeds the bounded index capacity",
                ));
            }
            let asset = self.metadata(&id)?;
            let folder = asset.tone["oxidal_folder"].as_str().unwrap_or("");
            let info = &asset.tone["oxidal_nam"];
            let search = format!(
                "{}\n{}\n{folder}\n{}\n{}\n{}",
                asset.title,
                asset.name,
                info["name"].as_str().unwrap_or(""),
                info["author"].as_str().unwrap_or(""),
                info["gear"].as_str().unwrap_or("")
            )
            .to_lowercase();
            let sort = if folder.is_empty() {
                asset.name.clone()
            } else {
                format!("{folder}/{}", asset.name)
            };
            bytes += id.len() + search.len() + sort.len() + asset.format.len();
            if bytes > 32 * 1024 * 1024 {
                return Err(Error::Invalid(
                    "Model library exceeds the bounded index capacity",
                ));
            }
            let gear = asset.tone["gear"].as_str().unwrap_or("").to_owned();
            entries.push(IndexEntry {
                id,
                format: asset.format,
                downloaded: asset.tone_id != 0,
                search,
                sort,
                folder: folder.to_owned(),
                gear,
            });
        }
        entries.sort_by(|a, b| natural_name(&a.sort, &b.sort).then(a.id.cmp(&b.id)));
        let entries = Arc::new(entries);
        // At most two roots (e.g. a production root and a disposable qualifier).
        // Eviction only loses a derived acceleration; disk remains authoritative.
        if !cache.contains_key(&self.root) && cache.len() >= 2 {
            cache.pop_first();
        }
        cache.insert(
            self.root.clone(),
            CachedIndex {
                modified,
                entries: entries.clone(),
            },
        );
        Ok(entries)
    }
    fn legacy_page(
        &self,
        after: Option<&str>,
        downloads: bool,
        format: Option<&str>,
        query: &str,
    ) -> Result<LocalAssetPage> {
        if format.is_some_and(|f| !matches!(f, "nam" | "ir")) || query.chars().count() > 256 {
            return Err(Error::Invalid("Invalid model format or search"));
        }
        let query = query.trim().to_lowercase();
        if after.is_some_and(|s| !hash(s)) {
            return Err(Error::Invalid("Invalid local model cursor"));
        }
        let entries = match fs::read_dir(&self.root) {
            Ok(e) => e,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok((vec![], None)),
            Err(e) => return Err(e.into()),
        };
        let mut ids = Vec::new();
        for entry in entries {
            let entry = entry?;
            let id = entry.file_name().to_string_lossy().into_owned();
            if hash(&id) && after.is_none_or(|a| id.as_str() > a) {
                ids.push(id);
            }
        }
        ids.sort();
        let mut rows = Vec::new();
        let mut next = None;
        for id in ids {
            directory(&self.root.join(&id))?;
            let bytes = read(&self.root.join(&id).join("metadata.json"), 32768)?;
            if digest(&bytes) != id {
                return Err(Error::Invalid("Model metadata integrity failed"));
            }
            let asset: ModelAsset = serde_json::from_slice(&bytes)
                .map_err(|_| Error::Invalid("Invalid model metadata"))?;
            asset.validate()?;
            if asset.tone_id != 0 && !downloads {
                continue;
            }
            if format.is_some_and(|f| f != asset.format)
                || (!query.is_empty()
                    && !asset.title.to_lowercase().contains(&query)
                    && !asset.name.to_lowercase().contains(&query)
                    && !asset.tone["oxidal_folder"]
                        .as_str()
                        .unwrap_or("")
                        .to_lowercase()
                        .contains(&query))
            {
                continue;
            }
            if rows.len() == 64 {
                next = rows.last().map(|(id, _): &(String, ModelAsset)| id.clone());
                break;
            }
            rows.push((id, asset));
        }
        Ok((rows, next))
    }
    /// Verified display metadata only. This does not establish model-byte integrity
    /// or authorize playback; audio consumers must continue using `read`.
    fn folders_path(&self) -> PathBuf {
        let name = self
            .root
            .file_name()
            .map_or_else(|| "models".into(), |n| n.to_string_lossy().into_owned());
        self.root.with_file_name(format!("{name}-folders.json"))
    }
    /// The player's folders; none yet is an empty arrangement.
    pub fn folders(&self) -> Result<ModelFolders> {
        match fs::read(self.folders_path()) {
            Ok(bytes) if bytes.len() <= 16 * 1024 * 1024 => serde_json::from_slice(&bytes)
                .map_err(|_| Error::Invalid("Model folders are unreadable")),
            Ok(_) => Err(Error::Invalid("Model folders exceed their limit")),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(ModelFolders::default()),
            Err(e) => Err(e.into()),
        }
    }
    fn save_folders(&self, folders: &ModelFolders) -> Result<()> {
        if folders.created.len() > 4096 || folders.moved.len() > 131072 {
            return Err(Error::Invalid("Too many folders"));
        }
        let bytes = serde_json::to_vec(folders)
            .map_err(|_| Error::Invalid("Model folders cannot be saved"))?;
        let path = self.folders_path();
        let temporary = path.with_extension(format!("json.{}.tmp", std::process::id()));
        fs::write(&temporary, bytes)?;
        if let Err(error) = fs::rename(&temporary, &path) {
            let _ = fs::remove_file(&temporary);
            return Err(error.into());
        }
        Ok(())
    }
    /// Adds the folders of a backup. A file moved here stays where it is.
    pub fn join_folders(&self, other: &Self, apply: bool) -> Result<crate::Joined> {
        let theirs = other.folders()?;
        if !theirs.created.iter().all(|path| valid_folder(path))
            || !theirs
                .moved
                .iter()
                .all(|(id, path)| hash(id) && (path.is_empty() || valid_folder(path)))
        {
            return Err(Error::Invalid("Model folders are unreadable"));
        }
        let mut folders = self.folders()?;
        let mut joined = crate::join_entries(&mut folders.moved, &theirs.moved);
        let before = folders.created.len();
        folders.created.extend(theirs.created);
        joined.added += folders.created.len() - before;
        if apply && joined.added > 0 {
            self.save_folders(&folders)?;
        }
        Ok(joined)
    }
    /// Every folder that holds files of this kind or was made by hand, with
    /// how many files it holds directly.
    pub fn folder_counts(&self, format: Option<&str>, downloads: bool) -> Result<Vec<FolderCount>> {
        let index = self.browse_index()?;
        let folders = self.folders()?;
        let mut counts: BTreeMap<String, u32> = BTreeMap::new();
        for e in index.iter() {
            if (downloads || !e.downloaded) && format.is_none_or(|f| e.format == f) {
                *counts
                    .entry(folders.of(&e.id, &e.folder).to_owned())
                    .or_default() += 1;
            }
        }
        for path in &folders.created {
            counts.entry(path.clone()).or_default();
        }
        counts.remove("");
        Ok(counts
            .into_iter()
            .map(|(path, files)| FolderCount { path, files })
            .collect())
    }
    /// Applies a folder change. Files keep their identity; only where the
    /// library shows them changes.
    pub fn edit_folders(&self, edit: &FolderEdit) -> Result<()> {
        let index = self.browse_index()?;
        let mut folders = self.folders()?;
        let imported: BTreeMap<&str, &str> = index
            .iter()
            .map(|e| (e.id.as_str(), e.folder.as_str()))
            .collect();
        let mut place = |folders: &mut ModelFolders, id: &str, path: String| {
            if imported.get(id).copied() == Some(path.as_str()) {
                folders.moved.remove(id);
            } else {
                folders.moved.insert(id.to_owned(), path);
            }
        };
        match edit {
            FolderEdit::Create { path } => {
                if !valid_folder(path) {
                    return Err(Error::Invalid("Choose a folder name"));
                }
                folders.created.insert(path.clone());
            }
            FolderEdit::Rename { from, to } => {
                // A folder cannot move inside itself.
                if !valid_folder(from) || !valid_folder(to) || rebase(to, from, "").is_some() {
                    return Err(Error::Invalid("Choose another folder name"));
                }
                move_tree(&mut folders, &imported, from, to, &mut place);
            }
            FolderEdit::Delete { path } => {
                if !valid_folder(path) {
                    return Err(Error::Invalid("Choose a folder"));
                }
                let parent = path
                    .rsplit_once('/')
                    .map_or(String::new(), |(parent, _)| parent.to_owned());
                move_tree(&mut folders, &imported, path, &parent, &mut place);
            }
            FolderEdit::Move { ids, path } => {
                if !path.is_empty() && !valid_folder(path) || ids.is_empty() || ids.len() > 4096 {
                    return Err(Error::Invalid("Choose files and a folder"));
                }
                for id in ids {
                    if !imported.contains_key(id.as_str()) {
                        return Err(Error::Conflict("A file is no longer in the library"));
                    }
                    place(&mut folders, id, path.clone());
                }
                if !path.is_empty() {
                    folders.created.insert(path.clone());
                }
            }
        }
        // Forget files that are gone.
        folders
            .moved
            .retain(|id, _| imported.contains_key(id.as_str()));
        self.save_folders(&folders)
    }
    /// Every file in this folder or a folder inside it, by asset identifier.
    pub fn ids_in_folder(&self, path: &str) -> Result<Vec<String>> {
        if !valid_folder(path) {
            return Err(Error::Invalid("Choose a folder"));
        }
        let index = self.browse_index()?;
        let folders = self.folders()?;
        Ok(index
            .iter()
            .filter(|e| inside(folders.of(&e.id, &e.folder), path))
            .map(|e| e.id.clone())
            .collect())
    }
    /// After a folder's files are deleted: forgets them, and once nothing is
    /// left in the folder, the hand-made folders inside it as well.
    pub fn forget_deleted(&self, path: &str) -> Result<()> {
        let index = self.browse_index()?;
        let mut folders = self.folders()?;
        let present: std::collections::BTreeSet<&str> =
            index.iter().map(|e| e.id.as_str()).collect();
        folders.moved.retain(|id, _| present.contains(id.as_str()));
        if !index
            .iter()
            .any(|e| inside(folders.of(&e.id, &e.folder), path))
        {
            folders.created.retain(|f| !inside(f, path));
        }
        self.save_folders(&folders)
    }
    pub fn metadata(&self, id: &str) -> Result<ModelAsset> {
        if !hash(id) {
            return Err(Error::Invalid("Invalid model asset identifier"));
        }
        directory(&self.root)?;
        let path = self.root.join(id);
        directory(&path)?;
        let metadata = read(&path.join("metadata.json"), 32768)?;
        if digest(&metadata) != id {
            return Err(Error::Invalid("Model metadata integrity failed"));
        }
        let asset: ModelAsset = serde_json::from_slice(&metadata)
            .map_err(|_| Error::Invalid("Invalid model metadata"))?;
        asset.validate()?;
        Ok(asset)
    }
    fn verified_file(&self, id: &str) -> Result<(ModelAsset, PathBuf, Vec<u8>)> {
        let asset = self.metadata(id)?;
        let model = self.root.join(id).join(asset.filename());
        let bytes = read(&model, MAX_FILE_BYTES)?;
        if bytes.is_empty() || digest(&bytes) != asset.sha256 {
            return Err(Error::Invalid("Model content integrity failed"));
        }
        Ok((asset, fs::canonicalize(model)?, bytes))
    }
    pub fn read(&self, id: &str) -> Result<(ModelAsset, PathBuf)> {
        let (asset, path, _) = self.verified_file(id)?;
        Ok((asset, path))
    }
    /// Read capture references from verified bytes, including older local and downloaded files.
    pub fn capture_levels(&self, id: &str) -> Result<crate::CaptureLevels> {
        let (asset, _, bytes) = self.verified_file(id)?;
        if asset.format != "nam" {
            return Err(Error::Invalid("Choose a NAM capture"));
        }
        crate::CaptureLevels::read(&bytes)
    }
    pub fn stage(&self, asset: &ModelAsset, bytes: &[u8]) -> Result<String> {
        asset.validate()?;
        if bytes.is_empty() || bytes.len() > MAX_FILE_BYTES || digest(bytes) != asset.sha256 {
            return Err(Error::Invalid("Invalid model content"));
        }
        let metadata =
            serde_json::to_vec(asset).map_err(|_| Error::Invalid("Invalid model metadata"))?;
        if metadata.len() > 32768 {
            return Err(Error::Invalid("Model metadata exceeds limit"));
        }
        let id = digest(&metadata);
        fs::create_dir_all(&self.root)?;
        directory(&self.root)?;
        let destination = self.root.join(&id);
        if destination.try_exists()? {
            self.read(&id)?;
            return Ok(id);
        }
        let temporary = self.root.join(format!(
            ".stage-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap_or_default()
                .as_nanos()
        ));
        fs::create_dir(&temporary)?;
        let result = (|| {
            for (name, data) in [
                (asset.filename(), bytes),
                ("metadata.json", metadata.as_slice()),
            ] {
                let mut options = fs::OpenOptions::new();
                options.create_new(true).write(true);
                #[cfg(unix)]
                {
                    use std::os::unix::fs::OpenOptionsExt;
                    options.mode(0o600);
                }
                let mut file = options.open(temporary.join(name))?;
                file.write_all(data)?;
                file.sync_all()?;
            }
            fs::File::open(&temporary)?.sync_all()?;
            if let Err(error) = fs::rename(&temporary, &destination) {
                if destination.exists() {
                    self.read(&id)?;
                } else {
                    return Err(error.into());
                }
            }
            fs::File::open(&self.root)?.sync_all()?;
            Ok(id)
        })();
        let _ = fs::remove_dir_all(temporary);
        result
    }
}
/// Moves the folder `from`, its files and the folders inside it, to `to`.
fn move_tree(
    folders: &mut ModelFolders,
    imported: &BTreeMap<&str, &str>,
    from: &str,
    to: &str,
    place: &mut impl FnMut(&mut ModelFolders, &str, String),
) {
    let moving: Vec<(String, String)> = imported
        .iter()
        .filter_map(|(id, folder)| {
            rebase(folders.of(id, folder), from, to).map(|next| ((*id).to_owned(), next))
        })
        .collect();
    for (id, next) in moving {
        place(folders, &id, next);
    }
    folders.created = folders
        .created
        .iter()
        .filter_map(|c| match rebase(c, from, to) {
            Some(next) if next.is_empty() => None,
            Some(next) => Some(next),
            None => Some(c.clone()),
        })
        .collect();
    if !to.is_empty() {
        folders.created.insert(to.to_owned());
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn collections_sort_deduplicate_verify_members_and_reject_mixed_formats() {
        let root = std::env::temp_dir().join(format!("oxidal-collection-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let store = ModelStore::new(root.clone());
        let a = store
            .stage_local("Gain 10.nam", br#"{"architecture":"Linear","weights":[1]}"#)
            .unwrap();
        let b = store
            .stage_local(
                "Gain 2.nam",
                br#"{"architecture":"Linear","weights":[0.5]}"#,
            )
            .unwrap();
        let (id, collection) = store
            .collection(&[a.0.clone(), b.0.clone(), a.0.clone()])
            .unwrap();
        assert_eq!(collection.model_id, b.1.model_id);
        assert_eq!(collection.tone["models"].as_array().unwrap().len(), 2);
        assert_eq!(collection.tone["models"][0]["name"], "Gain 2");
        let (_, files) = store.preparation(&id).unwrap();
        assert_eq!(
            files.iter().map(|(id, _)| *id).collect::<Vec<_>>(),
            vec![b.1.model_id, a.1.model_id]
        );
        assert!(
            store.collection(std::slice::from_ref(&id)).is_err(),
            "No recursively nested asset references"
        );
        let wav = store.stage_local("Cab.wav", b"RIFF0000WAVE").unwrap();
        assert!(store.collection(&[a.0.clone(), wav.0]).is_err());
        fs::write(store.read(&a.0).unwrap().1, b"tampered").unwrap();
        assert!(
            store.preparation(&id).is_err(),
            "Every member is checked, including unheard variants"
        );
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn local_files_keep_native_local_identity_and_page_without_provider_data() {
        let root = std::env::temp_dir().join(format!(
            "oxidal-local-files-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let store = ModelStore::new(root.clone());
        let bytes = br#"{"architecture":"Linear","weights":[1]}"#;
        let (first, asset) = store.stage_local("Stage lead.NAM", bytes).unwrap();
        assert_eq!(asset.tone_id, 0);
        assert_eq!(asset.tone["local"], true);
        assert!(asset.model_id > 0 && asset.model_id <= i32::MAX as u64);
        assert_eq!(store.stage_local("Stage lead.NAM", bytes).unwrap().0, first);
        assert_eq!(std::fs::read(store.read(&first).unwrap().1).unwrap(), bytes);
        for name in ["../unsafe.nam", "unsafe\\path.nam", "empty.nam", "no.txt"] {
            assert!(
                store
                    .stage_local(name, if name == "empty.nam" { &[] } else { bytes })
                    .is_err()
            );
        }
        assert!(store.stage_local("invalid.nam", b"broken").is_err());
        assert!(store.stage_local("invalid.wav", bytes).is_err());
        for i in 0..70 {
            store.stage_local(&format!("Local {i}.nam"), bytes).unwrap();
        }
        let (page, next) = store.local_page(None).unwrap();
        assert_eq!(page.len(), 64);
        assert!(page.iter().all(|(_, a)| a.tone_id == 0));
        let (last, done) = store.local_page(next.as_deref()).unwrap();
        assert_eq!(last.len(), 7);
        assert!(done.is_none());
        assert!(
            page.iter()
                .all(|(id, _)| last.iter().all(|(other, _)| id != other))
        );
        assert!(store.local_page(Some("../bad")).is_err());
        std::fs::write(root.join(&page[0].0).join("metadata.json"), b"{}").unwrap();
        assert!(store.local_page(None).is_err());
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn staged_model_survives_restart_and_rejects_tampering_and_traversal() {
        let root = std::env::temp_dir().join(format!("oxidal-model-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let bytes = br#"{"architecture":"Linear","weights":[1]}"#;
        let asset = ModelAsset {
            schema: 1,
            tone_id: 7,
            model_id: 9,
            title: "Amp".into(),
            name: "Crunch".into(),
            format: "nam".into(),
            sha256: digest(bytes),
            tone: serde_json::json!({"id":7,"title":"Amp","license":"test"}),
        };
        let id = ModelStore::new(root.clone()).stage(&asset, bytes).unwrap();
        let store = ModelStore::new(root.clone());
        let (loaded, path) = store.read(&id).unwrap();
        assert_eq!(loaded.model_id, 9);
        assert_eq!(fs::read(&path).unwrap(), bytes);
        assert_eq!(store.stage(&asset, bytes).unwrap(), id);
        assert!(store.read("../outside").is_err());
        fs::write(&path, b"corrupt").unwrap();
        assert!(store.read(&id).is_err());
        assert!(store.stage(&asset, bytes).is_err());
        fs::write(&path, bytes).unwrap();
        fs::write(root.join(&id).join("metadata.json"), b"{}").unwrap();
        assert!(store.read(&id).is_err());
        fs::remove_dir_all(root).unwrap();
    }
}
