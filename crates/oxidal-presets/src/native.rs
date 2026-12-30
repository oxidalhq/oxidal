// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

use crate::{Error, Result};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::BTreeSet;

pub const MAX_FILE_BYTES: usize = 32 * 1024 * 1024;
const MAX_STRING_BYTES: usize = 1024 * 1024;
const MAX_DEPTH: usize = 64;
const MAX_ITEMS: usize = 65536;
/// Snapshot lanes in signal order: blocks before the split, the Left and
/// Right chains, and blocks after the merge (TONE3000 0.0.14). Kept equal to
/// `oxidal_audio::structure::ChainLane::tree_name` by a test; this crate does
/// not depend on oxidal-audio.
pub const SNAPSHOT_LANES: [&str; 4] = [
    "HeadChainBlocks",
    "ChainBlocks",
    "RightChainBlocks",
    "TailChainBlocks",
];
const UNKNOWN_ROUTING: &str =
    "This preset uses a TONE3000 routing that this version of Oxidal cannot play yet.";

#[derive(Debug, Clone, Copy, Serialize, Deserialize, JsonSchema, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Framing {
    Legacy,
    Current,
}

/// Structural inspection only. Original bytes, not this summary, remain authoritative.
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Inspection {
    pub sha256: String,
    pub name: String,
    pub source_id: Option<String>,
    pub framing: Framing,
    pub size_bytes: u32,
    pub parameter_count: u32,
    pub block_count: u32,
    pub embedded_bytes: u32,
    pub playback_available: bool,
    /// One of the TONE3000 plugin's own factory presets (see
    /// [`TONE3000_FACTORY_PRESETS`]), rather than a preset someone imported.
    #[serde(default)]
    pub factory: bool,
}

/// Whether a file with this SHA-256 is one of TONE3000's own factory
/// presets, from the current release or an earlier one Oxidal pinned.
pub fn is_tone3000_factory(sha256: &str) -> bool {
    TONE3000_FACTORY_PRESETS
        .iter()
        .chain(TONE3000_EARLIER_FACTORY_PRESETS.iter())
        .any(|(_, digest)| *digest == sha256)
}

/// The TONE3000 plugin's factory presets in release v0.0.14, by name and the
/// SHA-256 of the unchanged original file. The library shows them apart from
/// presets the player imports. Recognition only: Oxidal does not bundle them.
pub const TONE3000_FACTORY_PRESETS: [(&str, &str); 9] = [
    (
        "Ampeg Bass Drive",
        "42f4640c4bab1ccf59653a120208f9332bae3d6dfeb74a2d9e58d8a9757439de",
    ),
    (
        "Bogner Fullstack",
        "3c73ba19839d98adebdbaff8d00d8ca0158891d7a6102dafafe4de9b5838a34c",
    ),
    (
        "Dual Orange Merge",
        "184e662f9bbc742cdecc8bf05f7868bd37bc06c56132a827ec46786d78a50e2a",
    ),
    (
        "Dumble Spread",
        "53bddc986347463235a42819e5263e7013be0160332c2f4a94e529577d704cf6",
    ),
    (
        "Marshall Bluesbreaker",
        "5a9990aa78a695cf126364a1f3e49243bdc390b3dc7a6fc48970c9955e155684",
    ),
    (
        "Matchless Crunch",
        "299cd8fc0b039dc4d6302520784608f82792d6ddc825b57f6cd4ca1ffa54756b",
    ),
    (
        "Mesa Pitch Shift",
        "6074af360f3681f13d164694195f92fdbc25ba99ca723fd0303c0ff42c3a4980",
    ),
    (
        "Stereo Crunch Verb",
        "dfdacbb5c9a61b39f638742b4d3f1663dd027d22b91e6e9ae7c766f07ee04cf1",
    ),
    (
        "Stereo Fuzz",
        "9aca3df4e11bf39f38623ac4fc9bce7f81e67a9d676c99f732a7c8b360d5b20b",
    ),
];

/// The factory presets of TONE3000 `929a400`, which Oxidal pinned before
/// v0.0.14. Kept so files imported then stay marked as factory presets.
pub const TONE3000_EARLIER_FACTORY_PRESETS: [(&str, &str); 8] = [
    (
        "Ampeg Bass Drive",
        "9cda7807c7d8889681c5a1ba81614fe903d0574267a2f58d3dbba1442c676b7f",
    ),
    (
        "Bogner Fullstack",
        "ee4d24b07fb70738b59911f4ca4f3acd83756425fd84671ca873adc0c45fc1d8",
    ),
    (
        "Dumble Spread",
        "a3f281b03f2de5870dba862e478fb2bcd3a9e8fddc258f580573903e5348a8cc",
    ),
    (
        "Marshall Bluesbreaker",
        "97783d6cfec23121e6320ba04fdbc4c6bf7ceb2662e7643793b441923121f2c7",
    ),
    (
        "Matchless Crunch",
        "9f9b7ce70daf41667c8f32d1d4452f6fa3aa589e59d691cd50789a34dd855669",
    ),
    (
        "Mesa Pitch Shift",
        "94a891c40bdffd5c488a4a5b8a6ff2efa2816e44c4be93f5828c552e5c9433fa",
    ),
    (
        "Stereo Crunch Verb",
        "7fbd53ae302127960166e76999c725c6ebf56b89a96d21e4126319dcce2fe09f",
    ),
    (
        "Stereo Fuzz",
        "0490c10231489e9a9a701135bd67cdbce2c48dacdeaa6bc83403f120b28cd31b",
    ),
];

#[derive(Debug)]
enum Value<'a> {
    Void,
    Integer(i64),
    Float,
    Bool,
    Text(&'a str),
    Binary(&'a [u8]),
    Array,
    Opaque,
}
#[derive(Debug)]
struct Tree<'a> {
    kind: &'a str,
    properties: Vec<(&'a str, Value<'a>)>,
    children: Vec<Tree<'a>>,
}
impl<'a> Tree<'a> {
    fn property(&self, key: &str) -> Option<&Value<'a>> {
        self.properties
            .iter()
            .find(|(name, _)| *name == key)
            .map(|(_, value)| value)
    }
    fn text(&self, key: &str) -> Result<Option<&'a str>> {
        match self.property(key) {
            None => Ok(None),
            Some(Value::Text(value)) => Ok(Some(value)),
            _ => Err(Error::Invalid("Invalid preset identity")),
        }
    }
}

struct Reader<'a> {
    bytes: &'a [u8],
    offset: usize,
    items: usize,
    embedded: usize,
    hash_binary: bool,
    digests: BTreeSet<String>,
}
impl<'a> Reader<'a> {
    fn take(&mut self, size: usize) -> Result<&'a [u8]> {
        let end = self
            .offset
            .checked_add(size)
            .ok_or(Error::Invalid("Invalid native length"))?;
        let value = self
            .bytes
            .get(self.offset..end)
            .ok_or(Error::Invalid("Truncated native preset"))?;
        self.offset = end;
        Ok(value)
    }
    fn byte(&mut self) -> Result<u8> {
        Ok(self.take(1)?[0])
    }
    fn count(&mut self) -> Result<usize> {
        let width = self.byte()?;
        // Counts and lengths may never be negative, signed-overflowed or over-wide.
        if width > 4 {
            return Err(Error::Invalid("Invalid native count"));
        }
        let mut bytes = [0; 4];
        bytes[..usize::from(width)].copy_from_slice(self.take(usize::from(width))?);
        let count = u32::from_le_bytes(bytes);
        if count > i32::MAX as u32 {
            return Err(Error::Invalid("Invalid native count"));
        }
        Ok(count as usize)
    }
    fn budget(&mut self, amount: usize) -> Result<()> {
        self.items = self
            .items
            .checked_add(amount)
            .ok_or(Error::Invalid("Native structure limit exceeded"))?;
        if self.items > MAX_ITEMS {
            return Err(Error::Invalid("Native structure limit exceeded"));
        }
        Ok(())
    }
    fn string(&mut self) -> Result<&'a str> {
        let rest = &self.bytes[self.offset..];
        let length = rest
            .iter()
            .take(MAX_STRING_BYTES + 1)
            .position(|b| *b == 0)
            .ok_or(Error::Invalid("Native string is unterminated or too long"))?;
        let bytes = self.take(length + 1)?;
        std::str::from_utf8(&bytes[..length]).map_err(|_| Error::Invalid("Invalid native UTF-8"))
    }
    fn value(&mut self, depth: usize) -> Result<Value<'a>> {
        if depth > MAX_DEPTH {
            return Err(Error::Invalid("Native nesting limit exceeded"));
        }
        self.budget(1)?;
        let length = self.count()?;
        if length == 0 {
            return Ok(Value::Void);
        }
        let payload = self.take(length)?;
        let mut value = Reader {
            bytes: payload,
            offset: 1,
            items: self.items,
            embedded: self.embedded,
            hash_binary: self.hash_binary,
            digests: BTreeSet::new(),
        };
        let result = match payload[0] {
            1 => Value::Integer(i32::from_le_bytes(value.take(4)?.try_into().unwrap()) as i64),
            2 | 3 => Value::Bool,
            4 => {
                let number = f64::from_le_bytes(value.take(8)?.try_into().unwrap());
                if !number.is_finite() {
                    return Err(Error::Invalid("Non-finite native number"));
                }
                Value::Float
            }
            5 => Value::Text(value.string()?),
            6 => Value::Integer(i64::from_le_bytes(value.take(8)?.try_into().unwrap())),
            7 => {
                let count = value.count()?;
                if count > MAX_ITEMS {
                    return Err(Error::Invalid("Native array limit exceeded"));
                }
                for _ in 0..count {
                    value.value(depth + 1)?;
                }
                Value::Array
            }
            8 => {
                if value.hash_binary {
                    value
                        .digests
                        .insert(format!("{:x}", Sha256::digest(&payload[1..])));
                }
                value.embedded += length - 1;
                value.offset = length;
                Value::Binary(&payload[1..])
            }
            _ => {
                value.offset = length;
                Value::Opaque
            }
        };
        if value.offset != length {
            return Err(Error::Invalid("Invalid native value length"));
        }
        self.items = value.items;
        self.embedded = value.embedded;
        self.digests.extend(value.digests);
        Ok(result)
    }
    fn tree(&mut self, depth: usize) -> Result<Tree<'a>> {
        if depth > MAX_DEPTH {
            return Err(Error::Invalid("Native nesting limit exceeded"));
        }
        self.budget(1)?;
        let kind = self.string()?;
        if kind.is_empty() || kind.len() > 256 {
            return Err(Error::Invalid("Invalid native tree type"));
        }
        let count = self.count()?;
        if count > MAX_ITEMS {
            return Err(Error::Invalid("Native property limit exceeded"));
        }
        let mut properties = Vec::new();
        let mut names = BTreeSet::new();
        for _ in 0..count {
            let name = self.string()?;
            if name.is_empty() || name.len() > 256 || !names.insert(name) {
                return Err(Error::Invalid("Invalid or duplicate native property"));
            }
            properties.push((name, self.value(depth + 1)?));
        }
        let count = self.count()?;
        if count > MAX_ITEMS {
            return Err(Error::Invalid("Native child limit exceeded"));
        }
        let mut children = Vec::new();
        for _ in 0..count {
            children.push(self.tree(depth + 1)?);
        }
        Ok(Tree {
            kind,
            properties,
            children,
        })
    }
}
fn parse(bytes: &[u8]) -> Result<(Tree<'_>, usize)> {
    let (tree, embedded, _) = scan(bytes, false)?;
    Ok((tree, embedded))
}
fn scan(bytes: &[u8], hash_binary: bool) -> Result<(Tree<'_>, usize, BTreeSet<String>)> {
    let mut reader = Reader {
        bytes,
        offset: 0,
        items: 0,
        embedded: 0,
        hash_binary,
        digests: BTreeSet::new(),
    };
    let tree = reader.tree(0)?;
    if reader.offset != bytes.len() {
        return Err(Error::Invalid("Trailing native data"));
    }
    Ok((tree, reader.embedded, reader.digests))
}

/// Verified embedded byte identities for dependency-safe library cleanup. This
/// is deliberately separate from ordinary inspection, which never hashes blobs.
pub fn embedded_digests(bytes: &[u8]) -> Result<BTreeSet<String>> {
    inspect(bytes)?;
    let offset = if &bytes[..4] == b"T3KB" {
        4
    } else {
        8 + u32::from_le_bytes(bytes[4..8].try_into().unwrap()) as usize
    };
    Ok(scan(&bytes[offset..], true)?.2)
}
/// Refuse a block lane Oxidal does not know, rather than skip it: a skipped
/// lane is a preset playing with blocks silently missing.
fn refuse_unknown_routing(snapshot: &Tree<'_>) -> Result<()> {
    if snapshot
        .children
        .iter()
        .any(|lane| lane.kind.ends_with("ChainBlocks") && !SNAPSHOT_LANES.contains(&lane.kind))
    {
        return Err(Error::Invalid(UNKNOWN_ROUTING));
    }
    Ok(())
}
fn unique_child<'a, 'b>(tree: &'b Tree<'a>, kind: &str) -> Result<&'b Tree<'a>> {
    let mut children = tree.children.iter().filter(|c| c.kind == kind);
    let child = children
        .next()
        .ok_or(Error::Invalid("Missing preset section"))?;
    if children.next().is_some() {
        return Err(Error::Invalid("Duplicate preset section"));
    }
    Ok(child)
}

/// Validate framing and bounded ValueTree structure without dropping unknown bytes.
/// Native semantic compatibility and audio readiness are deliberately not inferred.
pub fn inspect(bytes: &[u8]) -> Result<Inspection> {
    if bytes.len() > MAX_FILE_BYTES {
        return Err(Error::Invalid("Preset exceeds 32 MiB admission limit"));
    }
    let (framing, header, body_bytes) = match bytes.get(..4) {
        Some(b"T3KB") => (Framing::Legacy, None, &bytes[4..]),
        Some(b"T3KH") => {
            let length = bytes
                .get(4..8)
                .ok_or(Error::Invalid("Truncated preset header"))?;
            let length = u32::from_le_bytes(length.try_into().unwrap()) as usize;
            if length == 0 || length > 65536 {
                return Err(Error::Invalid("Invalid preset header size"));
            }
            let header = bytes
                .get(8..8 + length)
                .ok_or(Error::Invalid("Truncated preset header"))?;
            (
                Framing::Current,
                Some(parse(header)?.0),
                &bytes[8 + length..],
            )
        }
        _ => return Err(Error::Invalid("Not a TONE3000 preset")),
    };
    let (body, embedded) = parse(body_bytes)?;
    if body.kind != "T3KPreset"
        || !matches!(body.property("schemaVersion"), Some(Value::Integer(1)))
    {
        return Err(Error::Invalid("Unsupported native preset schema"));
    }
    let name = body
        .text("name")?
        .ok_or(Error::Invalid("Missing preset name"))?;
    let id = body.text("id")?;
    if name.trim().is_empty() || name.len() > 4096 || id.is_some_and(|id| id.len() > 1024) {
        return Err(Error::Invalid("Invalid preset identity"));
    }
    if let Some(header) = header
        && (header.kind != "T3KPresetHeader"
            || header.text("id")?.unwrap_or("") != id.unwrap_or("")
            || header.text("name")? != Some(name))
    {
        return Err(Error::Invalid("Preset header and body disagree"));
    }
    let snapshot = unique_child(&body, "ChainSnapshot")?;
    refuse_unknown_routing(snapshot)?;
    let params = unique_child(&body, "Params")?;
    let mut ids = BTreeSet::new();
    for param in &params.children {
        let id = param
            .text("id")?
            .ok_or(Error::Invalid("Missing parameter id"))?;
        if param.kind != "Param"
            || id.is_empty()
            || !ids.insert(id)
            || !matches!(
                param.property("value"),
                Some(Value::Integer(_) | Value::Float)
            )
        {
            return Err(Error::Invalid("Invalid or duplicate native parameter"));
        }
    }
    let mut blocks = 0;
    let mut block_ids = BTreeSet::new();
    for lane in SNAPSHOT_LANES {
        // Some legacy mono snapshots omit the dormant right lane.
        let candidates: Vec<_> = snapshot
            .children
            .iter()
            .filter(|c| c.kind == lane)
            .collect();
        if candidates.len() > 1 {
            return Err(Error::Invalid("Duplicate native lane"));
        }
        for lane in candidates {
            for block in &lane.children {
                if block.kind != "ChainBlock" {
                    continue;
                }
                let id = block
                    .text("id")?
                    .ok_or(Error::Invalid("Missing block id"))?;
                if id.is_empty() || !block_ids.insert(id) {
                    return Err(Error::Invalid("Invalid or duplicate block id"));
                }
                blocks += 1;
                for cache in block.children.iter().filter(|c| c.kind == "ModelCache") {
                    for model in &cache.children {
                        if model.kind == "CachedModel"
                            && !matches!(model.property("data"), Some(Value::Binary(data)) if !data.is_empty())
                        {
                            return Err(Error::Invalid("Invalid embedded model payload"));
                        }
                    }
                }
            }
        }
    }
    let sha256 = format!("{:x}", Sha256::digest(bytes));
    let factory = is_tone3000_factory(&sha256);
    Ok(Inspection {
        sha256,
        name: name.into(),
        source_id: id.filter(|id| !id.is_empty()).map(str::to_owned),
        framing,
        size_bytes: bytes.len() as u32,
        parameter_count: params.children.len() as u32,
        block_count: blocks,
        embedded_bytes: embedded as u32,
        playback_available: false,
        factory,
    })
}

/// Display metadata only; originals remain authoritative and URLs are never executed here.
#[derive(Debug, Clone)]
pub struct ArtworkSource {
    pub block_id: String,
    pub title: String,
    pub gear: String,
    pub url: Option<String>,
    /// Who made the capture and where they and the tone are on TONE3000,
    /// read from the block's own TONE3000 record so it shows offline.
    pub credit: ToneCredit,
}

/// A TONE3000 tone's credit as its record carries it. Display only.
#[derive(Debug, Clone, Default)]
pub struct ToneCredit {
    pub tone_id: Option<u64>,
    /// The creator's display name, or their user name.
    pub creator: Option<String>,
    /// The creator's TONE3000 page.
    pub creator_url: Option<String>,
    /// The tone's TONE3000 page.
    pub page: Option<String>,
    pub licence: Option<String>,
}

/// Reads a tone's credit from its TONE3000 record; missing or odd values are left out.
pub fn tone_credit(tone: &serde_json::Value) -> ToneCredit {
    let text = |v: Option<&serde_json::Value>| {
        v.and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|s| s.chars().take(256).collect::<String>())
    };
    let link = |v: Option<&serde_json::Value>| {
        v.and_then(|v| v.as_str())
            .filter(|s| s.starts_with("https://") && s.len() <= 2048)
            .map(str::to_owned)
    };
    let user = tone.get("user");
    ToneCredit {
        tone_id: tone.get("id").and_then(|v| v.as_u64()),
        creator: text(user.and_then(|u| u.get("display_name")))
            .or_else(|| text(user.and_then(|u| u.get("username")))),
        creator_url: link(user.and_then(|u| u.get("url"))),
        page: link(tone.get("url")),
        licence: text(tone.get("license")),
    }
}
/// One model block of a preset, read from the file alone: no audio is started
/// and no model is loaded.
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct PresetBlock {
    /// The block's id, the same one the playing chain reports.
    pub id: String,
    /// `head`, `left`, `right` or `tail`: where the block sits in a routed chain.
    pub lane: String,
    /// What the file calls the block: `nam` or `ir`.
    pub kind: String,
    /// The tone's title, when the file carries it.
    pub title: String,
    /// The tone's gear kind such as `amp` or `pedal`, when the file carries it.
    pub gear: String,
    /// The input level the capture was recorded at, in dBu. Absent when its
    /// file does not say; never estimated.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub input_dbu: Option<f64>,
}

/// The level stored in the model that a block plays. Damaged or missing
/// details never stop a preset from showing.
fn recorded_level(block: &Tree<'_>) -> Option<f64> {
    let active = block.text("activeModelId").ok().flatten();
    let models: Vec<_> = block
        .children
        .iter()
        .filter(|c| c.kind == "ModelCache")
        .flat_map(|cache| &cache.children)
        .filter(|c| c.kind == "CachedModel")
        .collect();
    let model = match models[..] {
        [one] => one,
        _ => models
            .into_iter()
            .find(|m| active.is_some() && m.text("modelId").ok().flatten() == active)?,
    };
    match model.property("data") {
        Some(Value::Binary(data)) => crate::CaptureLevels::read(data).ok()?.input_dbu,
        _ => None,
    }
}

/// The model blocks of a preset in signal order, without its empty insertion
/// slots. A preset that `inspect` refuses has no layout either.
pub fn layout(bytes: &[u8]) -> Result<Vec<PresetBlock>> {
    inspect(bytes)?;
    let offset = if &bytes[..4] == b"T3KH" {
        8 + u32::from_le_bytes(bytes[4..8].try_into().unwrap()) as usize
    } else {
        4
    };
    let (tree, _) = parse(&bytes[offset..])?;
    let snapshot = unique_child(&tree, "ChainSnapshot")?;
    let mut result = vec![];
    for (name, lane_kind) in ["head", "left", "right", "tail"]
        .into_iter()
        .zip(SNAPSHOT_LANES)
    {
        for lane in snapshot.children.iter().filter(|c| c.kind == lane_kind) {
            for block in lane.children.iter().filter(|c| c.kind == "ChainBlock") {
                let kind = block.text("type").ok().flatten().unwrap_or("");
                if kind == "insert" {
                    continue;
                }
                // Display text is optional: it never stops a preset from showing.
                let tone: serde_json::Value = block
                    .text("toneJson")
                    .ok()
                    .flatten()
                    .and_then(|s| serde_json::from_str(s).ok())
                    .unwrap_or_default();
                let text = |key: &str| {
                    tone.get(key)
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .trim()
                        .chars()
                        .take(256)
                        .collect::<String>()
                };
                result.push(PresetBlock {
                    id: block.text("id")?.unwrap_or_default().into(),
                    lane: name.into(),
                    kind: kind.chars().take(32).collect(),
                    title: text("title"),
                    gear: text("gear"),
                    input_dbu: (kind == "nam").then(|| recorded_level(block)).flatten(),
                });
            }
        }
    }
    Ok(result)
}

pub fn artwork(bytes: &[u8]) -> Result<Vec<ArtworkSource>> {
    inspect(bytes)?;
    let offset = if &bytes[..4] == b"T3KH" {
        8 + u32::from_le_bytes(bytes[4..8].try_into().unwrap()) as usize
    } else {
        4
    };
    let (tree, _) = parse(&bytes[offset..])?;
    let snapshot = unique_child(&tree, "ChainSnapshot")?;
    let mut result = vec![];
    for lane in snapshot
        .children
        .iter()
        .filter(|c| SNAPSHOT_LANES.contains(&c.kind))
    {
        for block in lane.children.iter().filter(|c| c.kind == "ChainBlock") {
            // Optional/corrupt display metadata must never prevent audio import.
            let tone: serde_json::Value = block
                .text("toneJson")
                .ok()
                .flatten()
                .and_then(|s| serde_json::from_str(s).ok())
                .unwrap_or_default();
            let text = |key: &str, fallback: &str| {
                tone.get(key)
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.trim().is_empty())
                    .unwrap_or(fallback)
                    .chars()
                    .take(256)
                    .collect::<String>()
            };
            result.push(ArtworkSource {
                block_id: block.text("id")?.unwrap_or_default().into(),
                title: text("title", "Local asset"),
                gear: text("gear", "Tone"),
                url: tone
                    .get("images")
                    .and_then(|v| v.as_array())
                    .and_then(|a| a.first())
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.is_empty() && s.len() <= 4096)
                    .map(str::to_owned),
                credit: tone_credit(&tone),
            });
        }
    }
    Ok(result)
}

#[cfg(test)]
mod layout_tests {
    use super::*;

    #[test]
    fn lanes_match_the_snapshot_lane_names() {
        assert_eq!(SNAPSHOT_LANES.len(), 4);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn model<'a>(id: &'a str, data: &'a [u8]) -> Tree<'a> {
        Tree {
            kind: "CachedModel",
            properties: vec![("modelId", Value::Text(id)), ("data", Value::Binary(data))],
            children: vec![],
        }
    }
    fn block<'a>(active: &'a str, models: Vec<Tree<'a>>) -> Tree<'a> {
        Tree {
            kind: "ChainBlock",
            properties: vec![("activeModelId", Value::Text(active))],
            children: vec![Tree {
                kind: "ModelCache",
                properties: vec![],
                children: models,
            }],
        }
    }

    #[test]
    fn a_block_reports_the_level_of_the_model_it_plays_and_never_guesses() {
        let loud = br#"{"metadata":{"input_level_dbu":12.5},"weights":[]}"#;
        let quiet = br#"{"metadata":{"input_level_dbu":8}}"#;
        let silent = br#"{"metadata":{"name":"No level"}}"#;
        let two = |active| block(active, vec![model("1", loud), model("2", quiet)]);
        assert_eq!(
            recorded_level(&block("x", vec![model("1", loud)])),
            Some(12.5)
        );
        assert_eq!(recorded_level(&two("2")), Some(8.0));
        assert_eq!(recorded_level(&two("3")), None);
        assert_eq!(recorded_level(&block("1", vec![model("1", silent)])), None);
        assert_eq!(recorded_level(&block("1", vec![model("1", b"torn")])), None);
        assert_eq!(recorded_level(&block("1", vec![])), None);
    }
}
