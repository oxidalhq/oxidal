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

fn has_guitar(split: &Value) -> bool {
    split["importedRoles"].as_array().map_or_else(
        || split["mode"] == "six",
        |roles| roles.iter().any(|r| r == "guitar"),
    )
}

fn audible_guitar(song: &Value, mix: &Value) -> bool {
    let recipe = &mix["recipe"];
    let guitar = &recipe["guitar"];
    let solo = recipe
        .as_object()
        .is_some_and(|parts| parts.values().any(|part| part["solo"] == true));
    guitar["muted"] == false
        && (!solo || guitar["solo"] == true)
        && list(song, "splits")
            .iter()
            .any(|s| s["id"] == mix["split"] && has_guitar(s))
}

pub(super) fn backing(song: &Value, track: &str) -> Value {
    let mixes = list(song, "mixes");
    let guitar = list(song, "splits").iter().any(has_guitar);
    let variants = mixes
        .iter()
        .map(|m| json!({"asset":m["asset"],"title":m["title"],"guitar":m["recipe"]["guitar"],"guitar_audible":audible_guitar(song,m)}))
        .collect::<Vec<_>>();
    let adjustable = variants
        .iter()
        .any(|m| m["asset"] == track && m["guitar_audible"] == true);
    json!({"guitar_stem":guitar,"mixes":variants,"selected_has_unmuted_guitar":adjustable,
        "plan":if guitar{"Play one part live. Rehearse over the guitar stem reduced by 12 dB or use a muted guitar mix. For Rest to bring guitar back, start with an audible guitar stem."}else{"Use a stereo backing track or prepare a six-part split before attenuating guitar."},
        "limit":"One guitar stem contains all its layers. A cue cannot restore audio absent from the mix."})
}

/// Suggestions are separate from the proposed write. Only explicit Rest
/// headings invite a break. An uncertain heading must be timed by the player.
pub(super) fn suggestions(marks: &[Value], backing: &Value, presets: &[Value]) -> Value {
    let revision = presets
        .iter()
        .find(|p| p["loaded"] == true)
        .or_else(|| presets.first())
        .map(|p| &p["preset"]["revision"]);
    let adjustable = backing["selected_has_unmuted_guitar"] == true;
    let sections = marks
        .iter()
        .filter(|mark| mark["at_ms"].is_u64())
        .map(|mark| {
            let rest = mark["label"]
                .as_str()
                .is_some_and(|name| name.eq_ignore_ascii_case("rest"));
            let mut cue = json!({"sheet_line":mark["line"],"label":mark["label"],"rest":rest});
            if let Some(revision) = revision {
                cue["preset"] = revision.clone();
            }
            if adjustable && !rest {
                cue["guitar_db"] = json!(-12);
            }
            cue
        })
        .collect::<Vec<_>>();
    json!({"sections":sections,"needs_preset":revision.is_none(),
        "unresolved_lines":marks.iter().filter(|mark| !mark["at_ms"].is_u64()).map(|mark| &mark["line"]).collect::<Vec<_>>(),
        "review":"Check the preset and every section before using sections in arrange. Add unresolved lines with corrected times. Rest mutes the live guitar."})
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn suggestions_only_attenuate_audible_guitar_and_keep_ambiguous_lines_for_review() {
        let mut song = json!({"splits":[{"id":"s","mode":"six"}],"mixes":[{"asset":"mix","split":"s",
            "recipe":{"guitar":{"muted":false,"solo":false},"drums":{"solo":true}}}]});
        let marks = vec![
            json!({"line":1,"at_ms":0,"label":"Verse"}),
            json!({"line":2,"at_ms":5000,"label":"Rest"}),
            json!({"line":3,"at_ms":null,"label":"Verse"}),
        ];
        let choices = vec![json!({"loaded":true,"preset":{"revision":"v1"}})];
        let solo = suggestions(&marks, &backing(&song, "mix"), &choices);
        assert!(solo["sections"][0].get("guitar_db").is_none());
        song["mixes"][0]["recipe"]["drums"]["solo"] = json!(false);
        let proposal = suggestions(&marks, &backing(&song, "mix"), &choices);
        assert_eq!(proposal["sections"][0]["preset"], "v1");
        assert_eq!(proposal["sections"][0]["guitar_db"], -12);
        assert_eq!(proposal["sections"][1]["rest"], true);
        assert!(proposal["sections"][1].get("guitar_db").is_none());
        assert_eq!(proposal["unresolved_lines"], json!([3]));
        song["splits"][0]["importedRoles"] = json!(["drums", "other"]);
        assert_eq!(backing(&song, "mix")["selected_has_unmuted_guitar"], false);
    }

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
