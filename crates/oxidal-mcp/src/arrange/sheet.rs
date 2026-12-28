// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

use super::list;
use serde_json::{Value, json};
use std::collections::BTreeMap;

pub(super) fn ms(frame: &Value, rate: &Value) -> Option<u64> {
    let hz = rate.as_u64().filter(|hz| *hz > 0)?;
    Some((frame.as_u64()? as f64 * 1000.0 / hz as f64).round() as u64)
}
fn heading(line: &str, format: &Value) -> Option<String> {
    let line = line.trim();
    let name = if format == "chordpro" {
        let content = line.strip_prefix('{')?.strip_suffix('}')?;
        let (key, label) = content.split_once(':').unwrap_or((content, ""));
        let section = match key.trim() {
            "soc" | "chorus" => "chorus",
            "sov" => "verse",
            "sob" => "bridge",
            name => name.strip_prefix("start_of_")?,
        };
        if label.trim().is_empty() {
            section
        } else {
            label
        }
    } else if format == "markdown" {
        line.trim_start_matches('#').strip_prefix(' ')?
    } else {
        line.strip_prefix('[')?.strip_suffix(']')?
    }
    .trim();
    (!name.is_empty() && name.len() <= 128).then(|| name.to_owned())
}

pub(super) fn alignment(page: &Value, source: &str, song: &str) -> Vec<Value> {
    let mut by_name = BTreeMap::<String, Vec<_>>::new();
    for cue in list(page, "section_cues")
        .iter()
        .filter(|v| v["asset"] == source || v["asset"] == song)
    {
        if let (Some(pos), Some(name)) = (ms(&cue["a"], &cue["rate"]), cue["name"].as_str()) {
            by_name
                .entry(name.trim().to_lowercase())
                .or_default()
                .push(pos);
        }
    }
    let headings = page["source"]
        .as_str()
        .unwrap_or("")
        .lines()
        .enumerate()
        .filter_map(|(i, line)| heading(line, &page["format"]).map(|name| (i + 1, name)))
        .take(128)
        .collect::<Vec<_>>();
    let mut counts = BTreeMap::new();
    for (_, name) in &headings {
        *counts.entry(name.to_lowercase()).or_insert(0) += 1;
    }
    headings.iter().map(|(line,name)|{
        let key=name.to_lowercase();
        let candidates=by_name.get(&key).map(Vec::as_slice).unwrap_or_default();
        let at=if counts[&key]==1&&candidates.len()==1 {Some(candidates[0])}else{None};
        json!({"line":line,"label":name,"at_ms":at,"needs_correction":at.is_none(),"candidates_ms":candidates.iter().take(16).collect::<Vec<_>>()})
    }).collect()
}

pub(super) fn backing(song: &Value, track: &str) -> Value {
    let mixes = list(song, "mixes");
    let guitar = list(song, "splits").iter().any(|s| {
        s["importedRoles"].as_array().map_or_else(
            || s["mode"] == "six",
            |roles| roles.iter().any(|r| r == "guitar"),
        )
    });
    let variants = mixes
        .iter()
        .map(|m| json!({"asset":m["asset"],"title":m["title"],"guitar":m["recipe"]["guitar"]}))
        .collect::<Vec<_>>();
    let selected = mixes.iter().find(|m| m["asset"] == track);
    let adjustable = selected.is_some_and(|m| {
        m["recipe"]["guitar"].is_object() && m["recipe"]["guitar"]["muted"] == false
    });
    json!({"guitar_stem":guitar,"mixes":variants,"selected_has_unmuted_guitar":adjustable,
        "plan":if guitar{"Play one part live. Rehearse over the guitar stem reduced by 12 dB or use a muted guitar mix. For Rest to bring guitar back, start with an audible guitar stem."}else{"Use a stereo backing track or prepare a six-part split before attenuating guitar."},
        "limit":"One guitar stem contains all its layers. A cue cannot restore audio absent from the mix."})
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn ambiguous_choruses_and_other_songs_need_correction() {
        let doc = json!({"format":"chordpro","source":"{start_of_verse: Intro}\n{soc}\n{soc}\n{start_of_verse: Solo}",
            "section_cues":[{"asset":"a","name":"intro","rate":48000,"a":24000},{"asset":"a","name":"Chorus","rate":48000,"a":96000},{"asset":"b","name":"Solo","rate":48000,"a":48000}]});
        let result = alignment(&doc, "a", "mix");
        assert_eq!(result[0]["at_ms"], 500);
        assert_eq!(result[1]["candidates_ms"], json!([2000]));
        assert!(result[1..].iter().all(|s| s["needs_correction"] == true));
    }
}
