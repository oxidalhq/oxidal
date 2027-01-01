// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! The skill and its references, readable over MCP, so that every client has them.
use serde_json::{Value, json};
use std::sync::LazyLock;

macro_rules! pages {
    ($($name:literal: $about:literal),* $(,)?) => {
        pub const PAGES: &[(&str, &str, &str)] = &[("start",
            "How to work with Oxidal, from a request to a finished sound. Read it before the first change",
            include_str!("../skill/oxidal-presets/SKILL.md")), $(($name, $about,
            include_str!(concat!("../skill/oxidal-presets/references/", $name, ".md")))),*];
    };
}
pages! {
    "songs": "From a song to a rig that follows it: backing track, chord sheet, timeline and Morph",
    "live": "Playing live: what makes a gap, the bank, set check, soundcheck and Protect",
    "compare": "Sessions and undo, blind comparison, repairs, photos and practice",
    "listening": "How to read what the listen tool reports, turn words into measurements, and match a song's guitar",
    "assess": "How to judge a whole rig: order of checks, level, noise and gates, stereo, tails, parallel paths and cost",
    "nam": "NAM and impulse response files: format, Lite and Full, levels, gate, tone stack and every setting",
    "captures": "Amps, pedals and cabinets chosen for Oxidal's presets, with character, gain and IDs",
    "effects": "Oxidal's own effects: when to use each, modes and starting settings",
    "effects-used": "Every effect in Oxidal's presets, with all controls and the values presets use",
    "lv2-catalogue": "All LV2 effects of the supported packs",
    "presets": "Oxidal's own presets: purpose, gear, scenes and how to play them. Use find",
    "chains": "Chain and scene patterns, simple to complex, with complete recipes",
    "format": "How presets, captures, effects and scenes are stored",
    "oxidal/bloom": "Bloom reverb in detail",
    "oxidal/echo": "Echo delay in detail",
    "oxidal/motion": "Motion modulation in detail",
    "oxidal/moment": "Moment micro-looper in detail",
    "oxidal/hold": "Hold freeze in detail",
    "oxidal/sustain": "Sustain in detail",
    "oxidal/swell": "Swell in detail",
    "oxidal/pitch": "Pitch in detail",
    "oxidal/wah": "Wah in detail",
    "oxidal/fuzz": "Fuzz in detail",
    "oxidal/filter": "Filter in detail",
    "oxidal/gate": "Gate in detail",
    "oxidal/compressor": "Compressor in detail",
    "oxidal/eq": "EQ in detail",
    "oxidal/overdrive": "Overdrive in detail",
    "oxidal/hum": "Hum in detail",
    "oxidal/scenes": "Mixed rigs, scenes, tails, stomp groups and sleeping paths",
    "oxidal/morph": "Morph between scenes",
    "oxidal/preset-format": "The full preset format",
    "oxidal/lv2-host": "What the LV2 host supports",
    "oxidal/lv2-packs": "Effect packs, makers and licences",
    "oxidal/capacity": "CPU, buffer size and how many captures fit",
    "oxidal/performance": "Lite, Full, oversampling and buffer choices, with timings",
    "oxidal/library": "Library, set lists, gapless bank and TONE3000",
    "oxidal/midi": "MIDI and foot controllers",
    "oxidal/audio": "Audio setup, guitars, levels and Even out",
    "oxidal/nam-engine": "The NAM engine and TONE3000 compatibility",
    "oxidal/factory-collection": "How Oxidal's preset collection is organised",
}

const LONGEST: usize = 24_000;

pub fn read(topic: &str, find: &str) -> Result<Value, String> {
    let list = || -> Vec<Value> {
        PAGES
            .iter()
            .map(|(name, about, _)| json!({"topic": name, "about": about}))
            .chain([json!({"topic": "taste", "about": "What this player told earlier sessions they like and dislike. Read it first."})])
            .collect()
    };
    if topic.is_empty() {
        return Ok(json!({"topics": list()}));
    }
    let (_, _, text) = PAGES
        .iter()
        .find(|(name, _, _)| *name == topic || name.strip_prefix("oxidal/") == Some(topic))
        .ok_or_else(|| {
            let names: Vec<_> = PAGES.iter().map(|(name, _, _)| *name).collect();
            format!("No topic \"{topic}\". Choose from {}", names.join(", "))
        })?;
    // The first lines of the skill tell a program when to load it. A reader has it already.
    let text = text
        .strip_prefix("---\n")
        .and_then(|rest| rest.split_once("\n---\n"))
        .map_or(*text, |(_, body)| body.trim_start());
    if find.trim().is_empty() {
        if text.len() <= LONGEST {
            return Ok(json!({"topic": topic, "text": text}));
        }
        let headings: Vec<_> = text.lines().filter_map(|l| l.strip_prefix("## ")).collect();
        return Ok(json!({"topic": topic, "sections": headings,
            "note": "This page is long. Call again with find: a section name, or words to look for."}));
    }
    let words: Vec<String> = find
        .to_lowercase()
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| w.len() > 1)
        .map(str::to_owned)
        .collect();
    let score = |s: &str| {
        let s = s.to_lowercase();
        words.iter().filter(|w| s.contains(w.as_str())).count()
    };
    let mut parts: Vec<(usize, String)> = Vec::new();
    for (n, section) in text.split("\n## ").enumerate() {
        let section = if n == 0 {
            section.to_owned()
        } else {
            format!("## {section}")
        };
        let heading = section.lines().next().unwrap_or("").to_owned();
        if section.len() < 5_000 {
            // A match in the heading says the most.
            parts.push((score(&section) + score(&heading), section));
            continue;
        }
        let top: Vec<_> = section
            .lines()
            .filter(|l| l.starts_with('|'))
            .take(2)
            .collect();
        for line in section.lines().skip(1).filter(|l| !top.contains(l)) {
            let columns = if line.starts_with('|') {
                format!("{}\n{}\n", top[0], top[1])
            } else {
                String::new()
            };
            parts.push((score(line), format!("{heading}\n{columns}{line}")));
        }
    }
    parts.retain(|(points, _)| *points > 0);
    parts.sort_by_key(|(points, _)| std::cmp::Reverse(*points));
    let total = parts.len();
    let mut size = 0;
    let shown: Vec<_> = parts
        .into_iter()
        .map(|(_, part)| part)
        .take_while(|part| {
            size += part.len();
            size <= LONGEST
        })
        .collect();
    Ok(json!({"topic": topic, "matches": total, "shown": shown.len(), "text": shown.join("\n\n")}))
}

/// The whole skill as a tar file with one folder, `oxidal-presets`, to unpack
/// where a program keeps its skills.
pub fn skill_archive() -> Vec<u8> {
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_secs());
    let mut tar = Vec::new();
    for (name, _, text) in PAGES {
        let path = if *name == "start" {
            "oxidal-presets/SKILL.md".to_owned()
        } else {
            format!("oxidal-presets/references/{name}.md")
        };
        let mut head = [0u8; 512];
        let mut put = |at: usize, field: &str| {
            head[at..at + field.len()].copy_from_slice(field.as_bytes());
        };
        put(0, &path);
        put(100, "0000644\0");
        put(108, "0000000\0");
        put(116, "0000000\0");
        put(124, &format!("{:011o}\0", text.len()));
        put(136, &format!("{now:011o}\0"));
        // The sum counts its own field as spaces.
        put(148, "        ");
        put(156, "0");
        put(257, "ustar\x0000");
        let sum: u32 = head.iter().map(|b| u32::from(*b)).sum();
        head[148..156].copy_from_slice(format!("{sum:06o}\0 ").as_bytes());
        tar.extend_from_slice(&head);
        tar.extend_from_slice(text.as_bytes());
        tar.resize(tar.len().next_multiple_of(512), 0);
    }
    tar.resize(tar.len() + 1024, 0);
    tar
}

/// What Oxidal's own presets say about a capture or effect, by its ID.
pub static CAPTURES: LazyLock<Value> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../data/captures.json")).unwrap_or_default()
});
pub static EFFECTS: LazyLock<Value> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../data/effects.json")).unwrap_or_default()
});

/// The short name of one of Oxidal's own effects, such as `echo`.
pub fn own(uri: &str) -> Option<&str> {
    uri.strip_prefix("urn:oxidal:plugin:")?.split('#').next()
}

/// Where each of Oxidal's own effects belongs and how it behaves, by its short
/// name. Taken from the pages in docs/ and checked against the plugin files.
pub static PEDALS: LazyLock<Value> =
    LazyLock::new(|| serde_json::from_str(include_str!("../data/pedals.json")).unwrap_or_default());

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn pedal_facts_match_the_plugin_files() {
        let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
        let pedals = PEDALS.as_object().unwrap();
        for (name, facts) in pedals {
            let file = [
                format!("crates/oxidal-{name}/lv2/{name}.ttl"),
                format!("native/{name}/{name}.ttl"),
            ]
            .iter()
            .find_map(|path| std::fs::read_to_string(root.join(path)).ok())
            .unwrap_or_else(|| panic!("{name} has no plugin file"));
            assert!(file.contains(&format!("urn:oxidal:plugin:{name}#stereo")));
            for key in ["kind", "place", "latency", "tail", "stereo", "watch"] {
                assert!(
                    facts[key].as_str().is_some_and(|v| !v.is_empty()),
                    "{name} {key}"
                );
            }
            let reports = file.contains("lv2:latency") || file.contains("reportsLatency");
            assert_eq!(facts["latency"] != "none", reports, "{name} latency");
            for control in facts["first_controls"].as_array().unwrap() {
                let symbol = format!("lv2:symbol \"{}\"", control.as_str().unwrap());
                assert!(file.contains(&symbol), "{name} {symbol}");
            }
        }
        // Every effect with a page of its own has facts.
        for (page, _, _) in PAGES {
            let Some(name) = page.strip_prefix("oxidal/") else {
                continue;
            };
            if root.join(format!("docs/native-{name}.md")).exists() {
                assert!(pedals.contains_key(name), "{name} has no facts");
            }
        }
    }
    #[test]
    fn every_topic_opens_and_long_ones_can_be_searched() {
        for (name, _, _) in PAGES {
            assert!(read(name, "").is_ok(), "{name}");
            // A name in the archive has room for 100 bytes.
            assert!(name.len() < 70, "{name}");
        }
        let start = read("start", "").unwrap()["text"].to_string();
        assert!(start.contains("Which job is it?") && !start.contains("description:"));
        for page in ["songs", "live", "compare"] {
            assert!(
                read(page, "").unwrap()["text"].is_string(),
                "{page} fits one answer"
            );
        }
        let found = read("captures", "Centaur").unwrap()["text"].to_string();
        assert!(found.contains("79454:688261") && found.len() < LONGEST * 2);
        assert!(CAPTURES["86314:733130"]["character"].is_string());
        assert!(EFFECTS["urn:oxidal:plugin:echo#stereo"]["typical"]["mix"].is_array());
    }
}
