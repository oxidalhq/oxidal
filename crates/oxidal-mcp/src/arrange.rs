// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Prepare a song for one guitar. The existing timeline tool owns the reviewed
//! write, Play access, Protect, revision checks and session recovery.
//! See docs/media.md and docs/ai-assistants.md.
mod grid;
mod sheet;

use crate::device::Device;
use grid::Grid;
use serde_json::{Value, json};

type Result<T> = std::result::Result<T, String>;
const LAST: u64 = u32::MAX as u64;
const LIMIT: usize = 128;

pub(crate) fn schema() -> Value {
    let ms = json!({"type":"integer","minimum":0,"maximum":LAST});
    let name = json!({"type":"string","minLength":1,"maxLength":128});
    let bpm = json!({"type":"number","minimum":20,"maximum":400});
    let bar = json!({"type":"integer","minimum":1,"maximum":100000});
    let flag = json!({"type":"boolean"});
    json!({"type":"object","required":["song"],"additionalProperties":false,"properties":{
        "song":name,"sheet":name,
        "revisions":{"type":"array","maxItems":16,"items":name,"description":"Additional saved preset revisions from find_preset to use in rehearsal."},
        "bpm":bpm,"first_ms":ms,"beats_per_bar":{"type":"integer","minimum":1,"maximum":16},
        "tempo_changes":{"type":"array","maxItems":64,"items":{"type":"object","required":["bar","bpm"],"properties":{"bar":bar,"bpm":bpm}}},
        "count_in":{"type":"integer","minimum":0,"maximum":32,"description":"Preview ticks before beat one. Negative time means pre-roll."},
        "snap":flag,"following":flag,"performance":{"type":"boolean","description":"Require preloaded, matching revisions and scenes for Follow."},
        "replace":{"type":"boolean","description":"Explicitly replace the full timeline. Default preserves untouched cues."},
        "restore":{"type":"object","description":"A prior snapshot returned by arrange for the same song.","required":["source","timeline"],"properties":{"source":name,"timeline":{"type":"object"}}},
        "remove":{"type":"array","maxItems":128,"items":name,"description":"Saved cue IDs to remove."},
        "sections":{"type":"array","maxItems":128,"items":{"type":"object","additionalProperties":false,"properties":{
            "id":{"type":"string","maxLength":64,"description":"Existing cue to edit or unique ID for a new cue."},
            "label":name,"at_ms":ms,"bar":bar,"beat":{"type":"integer","minimum":1,"maximum":16},
            "sheet_line":{"type":"integer","minimum":1,"description":"Use an unambiguous saved sheet marker instead of at_ms."},
            "preset":{"type":"string","description":"Preset ID or revision from the choices."},
            "scene":{"type":["string","null"],"description":"Scene ID or unique name. Null uses the default scene."},
            "morph_to":{"type":["string","null"],"description":"Move continuous controls from the playing scene to this scene ID or unique name over fade_ms. Set null to clear. Requires the exact version and base scene already playing."},
            "rest":flag,"guitar_db":{"type":["number","null"],"minimum":-60,"maximum":0,"description":"Null mutes the guitar stem. Rest plays all available backing parts."},
            "fade_ms":{"type":"integer","minimum":0,"maximum":4000},
            "repeat_of":{"type":"string","description":"Reuse an earlier cue ID in this draft. Resend this plan to propagate changes. Saved cues are independent."}
        }}},
        "copy":{"type":"object","required":["from_ms","to_ms","target_ms"],"description":"Copy cue starts in [from_ms,to_ms) to target_ms.","properties":{"from_ms":ms,"to_ms":ms,"target_ms":ms}},
        "preview_ms":ms,"window_ms":{"type":"integer","minimum":1,"maximum":30000}
    }})
}

fn array<'a>(v: &'a Value, key: &str, max: usize) -> Result<&'a [Value]> {
    let Some(val) = v.get(key) else {
        return Ok(&[]);
    };
    val.as_array()
        .filter(|a| a.len() <= max)
        .map(Vec::as_slice)
        .ok_or_else(|| format!("Use a list of up to {max} for {key}."))
}
fn number(v: &Value, key: &str, default: u64, max: u64) -> Result<u64> {
    let Some(val) = v.get(key) else {
        return Ok(default);
    };
    val.as_u64()
        .filter(|n| *n <= max)
        .ok_or_else(|| format!("Use a whole number from 0 to {max} for {key}."))
}
fn flag(v: &Value, key: &str, default: bool) -> Result<bool> {
    v.get(key).map_or(Ok(default), |v| {
        v.as_bool()
            .ok_or_else(|| format!("Use true or false for {key}."))
    })
}
fn identifier(id: &Value) -> Result<&str> {
    id.as_str()
        .filter(|s| {
            !s.is_empty()
                && s.len() <= 128
                && s.bytes()
                    .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'_' | b'-'))
        })
        .ok_or_else(|| "Use a device ID.".into())
}
fn list<'a>(v: &'a Value, key: &str) -> &'a [Value] {
    v[key].as_array().map(Vec::as_slice).unwrap_or_default()
}

pub(crate) fn run(device: &Device, args: &Value) -> Result<Value> {
    let song = identifier(&args["song"])?;
    let mut view = crate::session::timeline(device, &json!({"source":song}))?;
    let source = identifier(&view["source"])?.to_owned();
    let timing = device.get(&format!("media/assets/{source}/timing"))?;
    let tracks = device.get(&format!("media/songs/{source}"))?;
    let assets = device.get("media")?;
    let asset = list(&assets, "assets")
        .iter()
        .find(|a| a["id"] == source)
        .ok_or("Song missing from Library.")?;
    let render = list(asset, "renders")
        .first()
        .ok_or("Song has no playable audio.")?;
    let duration = sheet::ms(&render["frames"], &render["rate"]).ok_or("Song has no duration.")?;
    let page = if let Some(id) = args.get("sheet") {
        device.get(&format!("media/sheets/{}", identifier(id)?))?
    } else {
        Value::Null
    };
    let choices = view["presets"]
        .as_array_mut()
        .ok_or("Missing timeline choices.")?;
    for rev in array(args, "revisions", 16)? {
        if choices.iter().any(|c| c["preset"]["revision"] == *rev) {
            continue;
        }
        let rig = device.get(&format!("presets/rigs/{}", identifier(rev)?))?;
        let manifest = &rig["manifest"];
        if !manifest["id"].is_string() || !manifest["name"].is_string() {
            return Err("No saved preset for that revision.".into());
        }
        let scenes = manifest["extensions"]
            .as_object()
            .into_iter()
            .flatten()
            .filter(|(k, _)| k.starts_with("urn:oxidal:scenes:"))
            .flat_map(|(_, ext)| list(ext, "scenes"))
            .map(|s| json!({"id":s["id"],"name":s["name"]}))
            .collect::<Vec<_>>();
        choices.push(json!({"preset":{"revision":rev,"id":manifest["id"],"name":manifest["name"]},"loaded":false,"scenes":scenes}));
    }
    let marks = sheet::alignment(&page, &source, song);
    let mut result = plan(args, &view, &timing, &marks, duration)?;
    result["sheet"] = json!({"revision":page["revision"],"sections":marks});
    result["backing"] = sheet::backing(&tracks, song);
    if !marks.is_empty() {
        result["one_guitar"] =
            sheet::suggestions(&marks, &result["backing"], list(&view, "presets"));
    }
    result["detected_bpm"] = timing["bpm"].clone();
    Ok(result)
}

fn at(change: &Value) -> u64 {
    change["atMs"].as_u64().unwrap_or(LAST + 1)
}

fn choice<'a>(choices: &'a [Value], which: &Value) -> Result<&'a Value> {
    let mut found = choices
        .iter()
        .filter(|p| p["preset"]["id"] == *which || p["preset"]["revision"] == *which);
    let hit = found
        .next()
        .ok_or("Choose a preset from choices or add its revision to revisions.")?;
    if found.next().is_some() {
        return Err("Several versions match. Use the exact revision.".into());
    }
    Ok(hit)
}
fn scene(p: &Value, wanted: &Value) -> Result<Value> {
    if wanted.is_null() {
        return Ok(Value::Null);
    }
    let needle = wanted
        .as_str()
        .filter(|s| !s.is_empty())
        .ok_or("Choose a scene ID or name.")?;
    let all = list(p, "scenes");
    if let Some(hit) = all.iter().find(|s| s["id"] == needle) {
        return Ok(hit["id"].clone());
    }
    let mut matching = all.iter().filter(|s| {
        s["name"]
            .as_str()
            .is_some_and(|n| n.eq_ignore_ascii_case(needle))
    });
    let hit = matching
        .next()
        .ok_or("Missing scene. Read the scenes for this preset revision.")?;
    if matching.next().is_some() {
        return Err("Ambiguous scene name. Use its ID.".into());
    }
    Ok(hit["id"].clone())
}
fn free_id(changes: &[Value]) -> String {
    let mut index = changes.len();
    loop {
        let candidate = format!("cue-{}", index + 1);
        if !changes.iter().any(|c| c["id"] == candidate) {
            return candidate;
        }
        index += 1;
    }
}
fn cue(section: &Value, base: &Value, choices: &[Value], id: &str, pos: u64) -> Result<Value> {
    let current = &base["preset"];
    let version = section.get("preset").unwrap_or(&current["revision"]);
    let selected = choice(choices, version)?;
    let preset = &selected["preset"];
    let previous = if current == preset {
        &base["scene"]
    } else {
        &Value::Null
    };
    let base_scene = scene(selected, section.get("scene").unwrap_or(previous))?;
    let rest = flag(section, "rest", base["rest"] == true)?;
    let target = match section.get("morph_to") {
        Some(target) => scene(selected, target)?,
        None if !rest && current == preset && base_scene == *previous => {
            base["morphTarget"].clone()
        }
        None => Value::Null,
    };
    let mut room = list(base, "room").to_vec();
    if let Some(db) = section.get("guitar_db") {
        if rest {
            return Err("Rest plays every part. Remove guitar_db for this change.".into());
        }
        if !db.is_null() && !db.as_f64().is_some_and(|n| (-60.0..=0.0).contains(&n)) {
            return Err("Use -60 to 0 dB, or null to mute the guitar stem.".into());
        }
        room.retain(|part| part["role"] != "guitar");
        room.push(json!({"role":"guitar","db":db}));
    }
    let fade = number(
        section,
        "fade_ms",
        base["fadeMs"].as_u64().unwrap_or(0),
        4000,
    )?;
    let mut row = json!({"id":id,"atMs":pos,"preset":preset,"scene":base_scene,"room":room,"rest":rest,"fadeMs":fade});
    if !target.is_null() {
        row["morphTarget"] = target;
    }
    Ok(row)
}

fn copy_range(changes: &mut Vec<Value>, copy: &Value, duration: u64) -> Result<()> {
    let from = number(copy, "from_ms", LAST + 1, LAST)?;
    let to = number(copy, "to_ms", LAST + 1, LAST)?;
    let target = number(copy, "target_ms", LAST + 1, LAST)?;
    if from >= to || to > duration || target + (to - from) > duration {
        return Err("Choose a source range and destination inside the song.".into());
    }
    let count = changes.len();
    for i in 0..count {
        let time = at(&changes[i]);
        if (from..to).contains(&time) {
            let mut row = changes[i].clone();
            row["id"] = json!(free_id(changes));
            row["atMs"] = json!(target + (time - from));
            changes.push(row);
        }
    }
    if changes.len() == count {
        return Err("No cue starts inside that range.".into());
    }
    Ok(())
}

fn edit(
    args: &Value,
    changes: &mut Vec<Value>,
    grid: &Grid,
    choices: &[Value],
    marks: &[Value],
) -> Result<Vec<Value>> {
    for id in array(args, "remove", LIMIT)? {
        let index = changes
            .iter()
            .position(|c| c["id"] == *id)
            .ok_or("No saved cue has this ID.")?;
        changes.remove(index);
    }
    let snap = flag(args, "snap", false)?;
    let mut markers = Vec::new();
    let mut touched = std::collections::BTreeSet::new();
    for section in array(args, "sections", LIMIT)? {
        let id = match section.get("id") {
            Some(value) => value
                .as_str()
                .filter(|s| !s.is_empty() && s.len() <= 64)
                .ok_or("Use cue IDs of 1 to 64 bytes.")?
                .to_owned(),
            None => free_id(changes),
        };
        if !touched.insert(id.clone()) {
            return Err("Duplicate cue ID in sections.".into());
        }
        let found = changes.iter().position(|c| c["id"] == id);
        let original = found.map_or(&Value::Null, |i| &changes[i]);
        let base = if let Some(other) = section.get("repeat_of") {
            if other == &id {
                return Err("Choose another cue to repeat.".into());
            }
            changes
                .iter()
                .find(|c| c["id"] == *other)
                .ok_or("Define the repeated cue first.")?
        } else {
            original
        };
        let mark = section
            .get("sheet_line")
            .map(|line| {
                marks
                    .iter()
                    .find(|m| m["line"] == *line)
                    .ok_or("Unknown sheet line.")
            })
            .transpose()?;
        let position = if ["at_ms", "bar", "beat"]
            .iter()
            .any(|k| section.get(k).is_some())
        {
            grid.position(section, snap)?
        } else if let Some(m) = mark {
            if m["at_ms"].is_null() {
                return Err("Uncertain section. Supply at_ms or bar to correct it.".into());
            }
            grid.position(m, snap)?
        } else if found.is_some() {
            at(original)
        } else {
            return Err("Specify the cue time.".into());
        };
        let row = cue(section, base, choices, &id, position)?;
        markers.push(json!({"id":id,"label":section.get("label").or_else(||mark.map(|m|&m["label"])),"at_ms":position,"repeat_of":section["repeat_of"]}));
        if let Some(i) = found {
            changes[i] = row
        } else {
            changes.push(row)
        }
    }
    Ok(markers)
}

fn transition(changes: &[Value], pos: u64, width: u64, duration: u64) -> Value {
    let start = pos.saturating_sub(width);
    let end = (pos + width).min(duration);
    let point = |time: u64| changes.iter().rev().find(|c| at(c) <= time);
    let previous = pos.checked_sub(1).and_then(point);
    let next = point(pos);
    let mut out = json!({"from_ms":start,"to_ms":end,"at_ms":pos,"before":previous,"after":next,
        "window_start":point(start),"window_end":point(end),
        "changes_in_window":changes.iter().filter(|c|(start..=end).contains(&at(c))).map(|c|&c["id"]).collect::<Vec<_>>()});
    if let Some(cue) = next.filter(|cue| cue["morphTarget"].is_string()) {
        let ms = cue["fadeMs"].as_u64().unwrap_or_default().max(10);
        out["morph"] = json!({"base":cue["scene"],"target":cue["morphTarget"],"revision":cue["preset"]["revision"],
            "start_ms":at(cue),"end_ms":at(cue)+ms,
            "instruction":"Keep the exact version on the base scene. The worker moves continuous gains and smooth LV2 controls only. It refuses a pair without smooth changes."});
    } else if let (Some(a), Some(b)) = (previous, next)
        && a["preset"] == b["preset"]
        && a["rest"] == false
        && b["rest"] == false
        && a["scene"].is_string()
        && b["scene"].is_string()
        && a["scene"] != b["scene"]
        && let Some(ms) = b["fadeMs"].as_u64().filter(|n| *n >= 10)
    {
        out["morph_check"] = json!({"base":a["scene"],"revision":a["preset"]["revision"],"args":{"target":b["scene"],"rise_ms":ms,"fall_ms":ms},
                "instruction":"With the base scene playing, inspect Morph without moving it. Only the engine can verify smooth controls. Timeline playback uses its own fade."});
    }
    out
}

fn validate(changes: &[Value], choices: &[Value], duration: u64) -> Result<Vec<String>> {
    if changes.len() > LIMIT {
        return Err("Use up to 128 changes.".into());
    }
    let mut issues = Vec::new();
    let mut ids = std::collections::BTreeSet::new();
    for (i, c) in changes.iter().enumerate() {
        let id = c["id"]
            .as_str()
            .filter(|id| !id.is_empty() && id.len() <= 64)
            .ok_or("Invalid cue ID.")?;
        if !ids.insert(id)
            || at(c) >= duration
            || at(c) > LAST
            || i > 0 && at(c) < at(&changes[i - 1]) + 100
        {
            return Err("Check cue IDs, song length and the minimum 100 ms spacing.".into());
        }
        let preset = &c["preset"];
        if ["id", "name", "revision"]
            .iter()
            .any(|key| preset[key].as_str().is_none_or(str::is_empty))
            || !c["room"].is_array()
            || !c["rest"].is_boolean()
            || !matches!(c["scene"], Value::Null | Value::String(_))
            || c["fadeMs"].as_u64().is_none_or(|n| n > 4000)
        {
            return Err("Invalid cue in snapshot.".into());
        }
        if let Some(target) = c.get("morphTarget").filter(|v| !v.is_null()) {
            if target
                .as_str()
                .is_none_or(|s| s.is_empty() || s.len() > 128)
                || c["scene"].as_str().is_none_or(str::is_empty)
                || *target == c["scene"]
                || c["rest"] == true
            {
                return Err("Morph needs two different scenes and cannot play during Rest.".into());
            }
            if i == 0
                || changes[i - 1]["rest"] == true
                || changes[i - 1]["preset"] != *preset
                || changes[i - 1]["scene"] != c["scene"]
                || !changes[i - 1]["morphTarget"].is_null()
            {
                issues.push(format!(
                    "Select the exact base scene before Morph cue {id}."
                ));
            }
        }
        let mut roles = std::collections::BTreeSet::new();
        for part in list(c, "room") {
            let role = part["role"].as_str().ok_or("Missing stem role.")?;
            if !matches!(
                role,
                "guitar" | "bass" | "vocals" | "other" | "drums" | "piano"
            ) || !roles.insert(role)
                || (!part["db"].is_null()
                    && !part["db"]
                        .as_f64()
                        .is_some_and(|db| (-60.0..=0.0).contains(&db)))
            {
                return Err("Invalid or duplicate stem level.".into());
            }
        }
        if !choices.iter().any(|p| {
            p["loaded"] == true
                && p["preset"]["revision"] == preset["revision"]
                && p["preset"]["id"] == preset["id"]
                && ["scene", "morphTarget"].iter().all(|key| {
                    c[*key].is_null() || list(p, "scenes").iter().any(|s| s["id"] == c[*key])
                })
        }) {
            issues.push(format!(
                "Load the exact preset and check its scene for {id}."
            ));
        }
        let until = changes.get(i + 1).map_or(duration, at);
        if at(c) + c["fadeMs"].as_u64().unwrap_or_default() > until {
            issues.push(format!("The fade for {id} extends beyond this part."));
        }
    }
    Ok(issues)
}

fn plan(
    args: &Value,
    view: &Value,
    timing: &Value,
    marks: &[Value],
    duration: u64,
) -> Result<Value> {
    let grid = Grid::new(args, timing)?;
    let choices = list(view, "presets");
    let current = &view["timeline"];
    let saved = if let Some(previous) = args.get("restore") {
        if previous["source"] != view["source"]
            || args.get("replace").is_some()
            || !previous["timeline"]["revision"].is_u64()
        {
            return Err("Restore only a snapshot from this song without replace.".into());
        }
        &previous["timeline"]
    } else {
        current
    };
    let mut changes = if flag(args, "replace", false)? {
        Vec::new()
    } else {
        saved["changes"]
            .as_array()
            .ok_or("Missing timeline cues.")?
            .clone()
    };
    let markers = edit(args, &mut changes, &grid, choices, marks)?;
    if let Some(copy) = args.get("copy") {
        copy_range(&mut changes, copy, duration)?;
    }
    changes.sort_by_key(at);
    let following = flag(
        args,
        "following",
        saved["following"]
            .as_bool()
            .ok_or("Missing Follow setting.")?,
    )?;
    let mut warnings = validate(&changes, choices, duration)?;
    if !following {
        warnings.push("Follow is off. The saved cues will not run.".into())
    }
    if changes.is_empty() {
        warnings.push("No automatic changes.".into())
    }
    let pass = warnings.is_empty();
    let save = json!({"expected":current["revision"],"changes":changes,"following":following});
    let different =
        save["changes"] != current["changes"] || save["following"] != current["following"];
    let apply = different && (!flag(args, "performance", false)? || pass);
    let mut result = json!({"snapshot":{"source":view["source"],"timeline":current},"duration_ms":duration,"choices":choices,
        "notice":view["notice"],"playing":view["playing"],"markers":markers,
        "grid":grid.summary(number(args,"count_in",0,32)?)?,"warnings":warnings,"preload_checks_passed":pass,
        "changed":different,"timeline_args":apply.then(||json!({"source":view["source"],"save":save})),
        "note":"Preview only. Review changes before sending timeline_args to timeline with Play and an open session. Save the snapshot to restore this version. Markers, links and count-in remain in the rehearsal plan."});
    if args.get("preview_ms").is_some() {
        let pos = number(args, "preview_ms", 0, LAST)?;
        let width = number(args, "window_ms", 2000, 30000)?;
        if pos >= duration || width == 0 {
            return Err("Choose a transition inside the song and a nonzero preview window.".into());
        }
        result["preview"] = transition(&changes, pos, width, duration);
    }
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn view() -> Value {
        json!({"source":"song","timeline":{"revision":4,"following":false,"changes":[]},
            "presets":[{"preset":{"id":"rig","revision":"r1","name":"Main"},"loaded":true,
                "scenes":[{"id":"a","name":"Clean"},{"id":"b","name":"Dirt"}]}]})
    }
    fn preview(args: &Value, view: &Value) -> Result<Value> {
        plan(args, view, &Value::Null, &[], 300_000)
    }
    fn arrangement() -> Value {
        json!({"following":true,"sections":[
            {"id":"first","at_ms":180000,"preset":"rig","scene":"clean","guitar_db":-12},
            {"id":"next","at_ms":240000,"preset":"r1","scene":"Dirt","guitar_db":null,"fade_ms":200}],
            "preview_ms":240000})
    }

    #[test]
    fn clean_to_dirt_switch_keeps_the_original_for_restore() {
        let mut view = view();
        let output = preview(&arrangement(), &view).unwrap();
        assert_eq!(output["preview"]["window_start"]["scene"], "a");
        assert_eq!(output["preview"]["window_end"]["scene"], "b");
        assert_eq!(output["preview"]["before"]["scene"], "a");
        assert_eq!(output["preview"]["after"]["scene"], "b");
        assert_eq!(output["preview"]["morph_check"]["args"]["target"], "b");
        let save = &output["timeline_args"]["save"];
        assert_eq!(save["expected"], 4);
        assert_eq!(save["changes"][0]["room"][0]["db"], -12);
        assert_eq!(
            save["changes"][1]["room"],
            json!([{"role":"guitar","db":null}])
        );
        view["timeline"] = json!({"revision":5,"changes":save["changes"],"following":true});
        let args = json!({"restore":output["snapshot"]});
        let undo = preview(&args, &view).unwrap();
        assert_eq!(
            undo["timeline_args"]["save"],
            json!({"expected":5,"changes":[],"following":false})
        );
        view["source"] = json!("other");
        assert!(preview(&args, &view).is_err());
    }

    #[test]
    fn morph_preview_edits_and_restore_keep_the_saved_target() {
        let mut view = view();
        let mut args = arrangement();
        args["sections"][1]["scene"] = json!("Clean");
        args["sections"][1]["morph_to"] = json!("Dirt");
        args["performance"] = json!(true);
        let output = preview(&args, &view).unwrap();
        let save = &output["timeline_args"]["save"];
        assert_eq!(output["preview"]["morph"]["end_ms"], 240200);
        assert_eq!(save["changes"][1]["morphTarget"], "b");
        view["timeline"] = json!({"revision":5,"changes":save["changes"],"following":true});
        let edit = preview(&json!({"sections":[{"id":"next","at_ms":230000}]}), &view).unwrap();
        assert_eq!(
            edit["timeline_args"]["save"]["changes"][1]["morphTarget"],
            "b"
        );
        let cleared = preview(&json!({"sections":[{"id":"next","morph_to":null}]}), &view).unwrap();
        let cleared_changes = &cleared["timeline_args"]["save"]["changes"];
        assert!(cleared_changes[1].get("morphTarget").is_none());
        view["timeline"] = json!({"revision":6,"changes":cleared_changes,"following":true});
        let undo = preview(&json!({"restore":cleared["snapshot"]}), &view).unwrap();
        assert_eq!(undo["timeline_args"]["save"]["changes"], save["changes"]);
        assert_eq!(undo["timeline_args"]["save"]["expected"], 6);
    }

    #[test]
    fn morph_refuses_missing_duplicate_and_unprepared_scenes() {
        let mut args = arrangement();
        args["performance"] = json!(true);
        for bad in ["Dirt", "Unknown"] {
            args["sections"][1]["morph_to"] = json!(bad);
            assert!(preview(&args, &view()).is_err());
        }
        args["sections"][1]["morph_to"] = json!("Clean");
        let output = preview(&args, &view()).unwrap();
        assert!(output["timeline_args"].is_null());
        assert_eq!(output["preload_checks_passed"], false);
    }

    #[test]
    fn changes_apply_to_linked_sections_and_copy_once() {
        let mut args = arrangement();
        args["sections"]
            .as_array_mut()
            .unwrap()
            .push(json!({"at_ms":261000,"repeat_of":"first"}));
        args["sections"][0]["guitar_db"] = json!(-8);
        args["copy"] = json!({"from_ms":180000,"to_ms":181000,"target_ms":281000});
        let output = preview(&args, &view()).unwrap();
        let changes = list(&output["timeline_args"]["save"], "changes");
        assert_eq!(changes.len(), 4);
        assert_eq!(changes[2]["room"][0]["db"], -8);
        assert_eq!(changes[3]["room"][0]["db"], -8);
        assert_ne!(changes[2]["id"], changes[3]["id"]);
        args["copy"]["target_ms"] = json!(260901);
        assert!(preview(&args, &view()).is_err());
    }

    #[test]
    fn stops_on_wrong_scene_song_bounds_or_missing_preload() {
        let mut view = view();
        let mut args = arrangement();
        args["performance"] = json!(true);
        view["presets"][0]["loaded"] = json!(false);
        let result = preview(&args, &view).unwrap();
        assert!(result["timeline_args"].is_null());
        assert_eq!(result["preload_checks_passed"], false);
        args["sections"][0]["scene"] = json!("Missing");
        assert!(preview(&args, &view).is_err());
        args["sections"][0]["scene"] = Value::Null;
        args["sections"][0]["at_ms"] = json!(300000);
        assert!(preview(&args, &view).is_err());
        args["sections"][0]["at_ms"] = json!(0);
        args["sections"][0]["guitar_db"] = json!(1);
        assert!(preview(&args, &view).is_err());
    }

    #[test]
    fn reads_real_paths_by_mix_and_never_writes() {
        let device=Device::connect(&crate::device::Setup{
            direct:Some(std::sync::Arc::new(|method,path,body|{
                assert_eq!(method,"GET");
                assert!(body.is_none());
                let v=match path.trim_start_matches('/').trim_start_matches("api/v1/"){
                    "media/songs/mix/timeline"=>view(),
                    "media/assets/song/timing"=>Value::Null,
                    "media/songs/song"=>json!({"splits":[{"id":"s","mode":"six"}],"mixes":[{"asset":"mix","split":"s","recipe":{"guitar":{"muted":false}}}]}),
                    "media"=>json!({"assets":[{"id":"song","renders":[{"frames":14400000,"rate":48000}]}]}),
                    "media/sheets/words"=>json!({"source":"## Verse","format":"markdown","section_cues":[{"asset":"song","name":"Verse","rate":48000,"a":48000}]}),
                    "presets/rigs/r2"=>json!({"manifest":{"id":"second","name":"Other","extensions":{"urn:oxidal:scenes:1":{"scenes":[{"id":"solo","name":"Solo"}]}}}}),
                    _=>return Err(format!("Unexpected request {path}"))
                };
                Ok((200,v.to_string()))
            })),
            ..Default::default()
        }).unwrap();
        let args = json!({"song":"mix","sheet":"words","revisions":["r2"],"sections":[{"sheet_line":1,"preset":"r2","scene":"Solo","rest":true}]});
        let result = run(&device, &args).unwrap();
        assert_eq!(result["timeline_args"]["source"], "song");
        assert_eq!(result["markers"][0]["at_ms"], 1000);
        assert_eq!(result["backing"]["selected_has_unmuted_guitar"], true);
        assert_eq!(result["one_guitar"]["sections"][0]["guitar_db"], -12);
        assert_eq!(result["timeline_args"]["save"]["changes"][0]["rest"], true);
        assert_eq!(
            result["timeline_args"]["save"]["changes"][0]["scene"],
            "solo"
        );
        assert!(run(&device, &json!({"song":"../other"})).is_err());
    }
}
