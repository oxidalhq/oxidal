// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Capture only the note or link that changed. A restore reads the current
//! collection and writes against its revision, leaving other entries alone.
//! @see docs/media.md
use crate::device::Device;
use serde_json::{Value, json};

const SONG_LINKS: &str = "media/song-links";
const SHEET_LINKS: &str = "media/sheets/links";
const SHEETS: &str = "media/sheets";
const INVALID: &str = "Could not verify the saved song or note. Review it in Oxidal.";

fn valid_id(value: &str) -> bool {
    !value.is_empty()
        && value
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
}

fn kind(path: &str) -> Option<&'static str> {
    match path {
        SONG_LINKS => Some("song_link"),
        SHEET_LINKS => Some("sheet_link"),
        SHEETS => Some("sheet"),
        _ => {
            let mut parts = path.split('/');
            let (root, collection, id, action) =
                (parts.next()?, parts.next()?, parts.next()?, parts.next()?);
            if parts.next().is_some() || !valid_id(id) {
                return None;
            }
            match (root, collection, action) {
                ("presets", "rigs", "notes") => Some("map_note"),
                ("presets", "rigs", "scene-notes") => Some("scene_note"),
                ("media", "songs", "timeline") => Some("timeline"),
                ("media", "songs", "mixes") => Some("mix"),
                ("media", "songs", "split-job") => Some("split"),
                _ => None,
            }
        }
    }
}

pub(crate) fn handles(path: &str) -> bool {
    kind(path).is_some()
}

fn id(v: &Value) -> Result<&str, String> {
    v.as_str()
        .filter(|s| !s.is_empty())
        .ok_or_else(|| INVALID.into())
}

fn cards(document: &Value) -> Result<&[Value], String> {
    document["notes"]
        .as_array()
        .map(Vec::as_slice)
        .ok_or_else(|| INVALID.into())
}

// Revisions on registries and notes are opaque strings, including the empty
// string for the initial state. Only a timeline has a numeric revision.
fn snapshot(entry: &Value, document: &Value) -> Result<Value, String> {
    let key = &entry["key"];
    let (revision, value) = match id(&entry["kind"])? {
        "map_note" => {
            let note = cards(document)?.iter().find(|n| n["id"] == *key);
            (&document["revision"], json!(note))
        }
        "scene_note" => {
            let notes = document["notes"].as_object().ok_or(INVALID)?;
            (&document["revision"], json!(notes.get(id(key)?)))
        }
        "song_link" | "sheet_link" => {
            let (version, field) = if entry["kind"] == "song_link" {
                ("revision", "mix")
            } else {
                ("registry_revision", "sheet")
            };
            let held = document["links"]
                .as_array()
                .ok_or(INVALID)?
                .iter()
                .find(|link| link["target"] == *key);
            let value = match held {
                Some(link) => link
                    .get(field)
                    .filter(|v| !v.is_null())
                    .ok_or(INVALID)?
                    .clone(),
                None => Value::Null,
            };
            (&document[version], value)
        }
        "timeline" => {
            let timeline = &document["timeline"];
            if document["source"] != *key
                || !timeline["revision"].is_u64()
                || !timeline["following"].is_boolean()
                || !timeline["changes"].is_array()
            {
                return Err(INVALID.into());
            }
            return Ok(json!({
                "revision":timeline["revision"],
                "value":{"following":timeline["following"],"changes":timeline["changes"]}
            }));
        }
        _ => return Err(INVALID.into()),
    };
    if !revision.is_string() {
        return Err(INVALID.into());
    }
    Ok(json!({"revision":revision,"value":value}))
}

// A saved sound may move its links to another immutable revision. Follow
// only the same named version of the same logical preset.
fn preset_version(d: &Device, revision: &str) -> Result<Value, String> {
    if !valid_id(revision) {
        return Err(INVALID.into());
    }
    let view = d.get(&format!("presets/catalog/rig/{revision}/versions"))?;
    let preset = &view["preset"];
    let first = id(&preset["logical_id"])?
        .strip_prefix("rig:")
        .filter(|id| valid_id(id))
        .ok_or(INVALID)?;
    let version = id(&preset["default_version"])?;
    let current = preset["versions"]
        .as_array()
        .ok_or(INVALID)?
        .iter()
        .find(|v| v["id"] == version)
        .ok_or(INVALID)?;
    Ok(json!({"first":first,"version":version,"content":id(&current["content"])?}))
}

pub(crate) fn capture(d: &Device, path: &str, body: &Value) -> Result<Value, String> {
    let kind = kind(path).ok_or(INVALID)?;
    let mut entry = json!({"kind":kind,"path":path});
    match kind {
        "mix" | "split" => {
            // prepare_song always makes a separate mix. Replacing an existing
            // render retires an asset and cannot be undone by restoring a link.
            if !body["replace"].is_null() {
                return Err("Save a separate backing track to keep the original recording.".into());
            }
            let source = path.split('/').nth(2).ok_or(INVALID)?;
            let key = if kind == "split" {
                id(&body["requestId"])?
            } else {
                id(&body["split"])?
            };
            return Ok(json!({
                "kind":kind,"path":path,"target":format!("{kind}:{source}:{key}"),
                "source":source,"before":null,"request":body,
                "consequence":"New audio and stems stay in Library for the player to review."
            }));
        }
        "sheet" => {
            let revision = d.get(path)?["registry_revision"].clone();
            if !revision.is_string() || body["expected"] != revision {
                return Err("The sheet list changed. Check it before saving.".into());
            }
            // Never copy the entire chord sheet into the change log.
            return Ok(json!({
                "kind":kind,"path":path,"target":format!("sheet:{revision}"),
                "before":{"registry_revision":revision,"value":null},
                "request":{"title":body["title"],"format":body["format"],"expected":revision},
                "consequence":"The new chord sheet stays in Library for the player to review."
            }));
        }
        _ => {}
    }
    let held = d.get(path)?;
    let (key, request) = match kind {
        "map_note" | "scene_note" => {
            let (preset, _) = path.rsplit_once('/').ok_or(INVALID)?;
            let saved = d.get(preset)?;
            entry["preset"] = json!(id(&saved["manifest"]["id"])?);
            if kind == "map_note" {
                // add_note only appends. Refuse a bulk replacement here,
                // because this record is responsible for exactly one card.
                let (added, previous) = cards(body)?.split_last().ok_or(INVALID)?;
                let note_id = id(&added["id"])?;
                if cards(&held)? != previous || previous.iter().any(|n| n["id"] == note_id) {
                    return Err(
                        "The map changed. Read its notes again before adding a card.".into(),
                    );
                }
                (
                    json!(note_id),
                    json!({"expected":body["expected"],"note":added}),
                )
            } else {
                (json!(id(&body["scene"])?), body.clone())
            }
        }
        "timeline" => {
            // The caller might have opened a rendered mix. Subsequent reads
            // and restores must address the same original song.
            let source = id(&held["source"])?;
            entry["path"] = json!(format!("media/songs/{source}/timeline"));
            (json!(source), body.clone())
        }
        "song_link" | "sheet_link" if body["target"].is_object() => {
            let target = &body["target"];
            if target["preset"]["kind"] == "rig" {
                let preset = preset_version(d, id(&target["preset"]["id"])?)?;
                if preset["content"] != target["preset"]["id"] {
                    return Err("Reopen the current version before linking this preset.".into());
                }
                entry["link_preset"] = preset;
            }
            (target.clone(), body.clone())
        }
        _ => return Err(INVALID.into()),
    };
    let stable_key = if entry["link_preset"].is_object() {
        let mut target = key.clone();
        target["preset"]["id"] = entry["link_preset"]["first"].clone();
        json!([target, entry["link_preset"]["version"]])
    } else if entry["preset"].is_string() {
        json!([entry["preset"], key])
    } else {
        key.clone()
    };
    entry["target"] = json!(format!("{kind}:{stable_key}"));
    entry["key"] = key;
    entry["request"] = request;
    let before = snapshot(&entry, &held)?;
    if body["expected"] != before["revision"] {
        return Err(
            "This item changed. Read the current revision and compare before saving.".into(),
        );
    }
    entry["before"] = before;
    Ok(entry)
}

/// Use the write receipt itself. Another editor may have saved again by
/// the time a second read would arrive.
pub(crate) fn confirm(_d: &Device, entry: &Value, reply: &Value) -> Result<Value, String> {
    let request = &entry["request"];
    let kind = id(&entry["kind"])?;
    match kind {
        "sheet" => {
            let sheet = &reply["sheet"];
            id(&sheet["id"])?;
            id(&sheet["revision"])?;
            id(&reply["registry_revision"])?;
            return Ok(
                json!({"created":true,"id":sheet["id"],"revision":sheet["revision"],
                "registry_revision":reply["registry_revision"],"title":sheet["title"],
                "durability_warning":reply["durability_warning"]}),
            );
        }
        "mix" => {
            id(&reply["id"])?;
            id(&reply["revision"])?;
            id(&reply["asset"])?;
            if reply["split"] != request["split"] {
                return Err(INVALID.into());
            }
            return Ok(
                json!({"created":true,"source":entry["source"],"id":reply["id"],
                "revision":reply["revision"],"asset":reply["asset"],"split":reply["split"]}),
            );
        }
        "split" => {
            id(&reply["id"])?;
            if reply["requestId"] != request["requestId"] {
                return Err(INVALID.into());
            }
            return Ok(json!({"source":entry["source"],"id":reply["id"],
                "requestId":reply["requestId"],"phase":reply["phase"]}));
        }
        _ => {}
    }
    let after = snapshot(entry, reply)?;
    let matches = match kind {
        "map_note" => after["value"] == request["note"],
        "scene_note" => after["value"] == request["text"],
        "song_link" => after["value"] == request["mix"],
        "sheet_link" => after["value"] == request["sheet"],
        "timeline" => {
            next_revision(&entry["before"], &after)
                && timeline_value(request) == timeline_value(&after["value"])
        }
        _ => false,
    };
    if !matches {
        return Err(INVALID.into());
    }
    Ok(after)
}

// Oxidal writes out omitted optional fields as null and stores track levels
// at audio precision. Reject receipts for any other cue or level.
fn timeline_value(timeline: &Value) -> Value {
    let mut changes = timeline["changes"].clone();
    if let Some(rows) = changes.as_array_mut() {
        for cue in rows.iter_mut().filter(|v| v.is_object()) {
            if cue["scene"].is_null() {
                cue["scene"] = Value::Null;
            }
            if cue.get("morphTarget").is_some_and(Value::is_null)
                && let Some(object) = cue.as_object_mut()
            {
                object.remove("morphTarget");
            }
            if let Some(parts) = cue["room"].as_array_mut() {
                for part in parts.iter_mut().filter(|v| v.is_object()) {
                    part["db"] = json!(part["db"].as_f64().map(|db| db as f32));
                }
            }
        }
    }
    json!({"following":timeline["following"],"changes":changes})
}

fn next_revision(before: &Value, after: &Value) -> bool {
    before["revision"]
        .as_u64()
        .and_then(|n| u32::try_from(n).ok())
        .is_some_and(|rev| after["revision"] == rev.wrapping_add(1))
}

/// Combine only adjacent versions. A player's edit between two assistant
/// saves is a boundary, even if the resulting timeline looks identical.
pub(crate) fn combine(older: &Value, newer: &Value) -> Option<Value> {
    if older["kind"] != newer["kind"]
        || older["target"] != newer["target"]
        || older["after"] != newer["before"]
        || !older["after"].is_object()
        || !newer["after"].is_object()
        || !matches!(
            older["kind"].as_str()?,
            "map_note" | "scene_note" | "timeline" | "song_link" | "sheet_link"
        )
    {
        return None;
    }
    let mut combined = older.clone();
    combined["request"] = newer["request"].clone();
    combined["after"] = newer["after"].clone();
    Some(combined)
}

fn inverse(entry: &Value, held: &Value, revision: &Value) -> Result<Value, String> {
    let value = &entry["before"]["value"];
    let key = &entry["key"];
    Ok(match id(&entry["kind"])? {
        "map_note" => {
            let mut notes = cards(held)?.to_vec();
            notes.retain(|n| n["id"] != *key);
            json!({"expected":revision,"notes":notes})
        }
        "scene_note" => json!({"expected":revision,"scene":key,"text":value}),
        "sheet_link" => json!({"expected":revision,"target":key,"sheet":value}),
        "song_link" => json!({"expected":revision,"target":key,"mix":value}),
        "timeline" => {
            json!({"expected":revision,"following":value["following"],"changes":value["changes"]})
        }
        _ => return Err(INVALID.into()),
    })
}

pub(crate) fn restore(d: &Device, entry: &Value, apply: bool) -> Result<Value, String> {
    let path = id(&entry["path"])?;
    let item = kind(path).ok_or(INVALID)?;
    if entry["kind"] != item || !entry["after"].is_object() {
        return Err(INVALID.into());
    }
    if matches!(item, "sheet" | "mix" | "split") {
        return Ok(json!({"status":"review","reason":entry["consequence"],"item":entry["after"]}));
    }
    let before = &entry["before"];
    let after = &entry["after"];
    if before.get("value").is_none() || after.get("value").is_none() || entry["key"].is_null() {
        return Err(INVALID.into());
    }
    let held = d.get(path)?;
    let mut moved;
    let entry = if let Some(previous) = entry.get("link_preset") {
        let current = preset_version(d, id(&previous["first"])?)?;
        if previous["first"] != current["first"] || previous["version"] != current["version"] {
            return Ok(
                json!({"status":"conflict","reason":"The preset now uses a different version."}),
            );
        }
        if previous["content"] != current["content"] && !snapshot(entry, &held)?["value"].is_null()
        {
            return Ok(
                json!({"status":"conflict","reason":"The previous version still has a link. Review both versions."}),
            );
        }
        moved = entry.clone();
        moved["key"]["preset"]["id"] = current["content"].clone();
        &moved
    } else {
        entry
    };
    let current = snapshot(entry, &held)?;
    let revision = &current["revision"];
    if current["value"] == before["value"] {
        return Ok(json!({"status":"already_restored","revision":revision}));
    }
    let expected = entry.get("resume_revision").unwrap_or(&after["revision"]);
    if current["value"] != after["value"] || (item == "timeline" && expected != revision) {
        return Ok(json!({"status":"conflict","revision":revision,
            "reason":"This item changed on another screen. The current version was preserved."}));
    }
    if !apply {
        return Ok(json!({"status":"ready","revision":revision}));
    }
    let request = inverse(entry, &held, revision)?;
    let reply = if item == "song_link" {
        d.post(path, &request)?
    } else {
        d.put(path, &request)?
    };
    let saved = snapshot(entry, &reply)?;
    if saved["value"] != before["value"] || (item == "timeline" && !next_revision(&current, &saved))
    {
        return Err(INVALID.into());
    }
    Ok(json!({"status":"restored","revision":saved["revision"],
        "durability_warning":reply["durability_warning"]}))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::device::Setup;
    use std::sync::{Arc, Mutex};

    // Every expected call is explicit. A write during preview, or replaying
    // an already completed restore, fails the test.
    type Call = (&'static str, &'static str, Value, Value);

    fn fixture(calls: Vec<Call>, exercise: impl FnOnce(&Device)) {
        let shared = Arc::new(Mutex::new(calls.into_iter()));
        let remaining = shared.clone();
        let d = Device::connect(&Setup {
            direct: Some(Arc::new(move |method, path, body| {
                let (verb, route, expected, reply) =
                    shared.lock().unwrap().next().expect("unexpected request");
                assert_eq!(verb, method);
                assert_eq!(format!("/api/v1/{route}"), path);
                let body = body
                    .map(|s| serde_json::from_str::<Value>(&s).unwrap())
                    .unwrap_or_default();
                assert_eq!(body, expected);
                Ok((200, reply.to_string()))
            })),
            ..Setup::default()
        })
        .unwrap();
        exercise(&d);
        assert_eq!(remaining.lock().unwrap().len(), 0);
    }

    fn get(path: &'static str, reply: &Value) -> Call {
        ("GET", path, Value::Null, reply.clone())
    }

    fn record(d: &Device, path: &str, body: &Value, receipt: &Value) -> Value {
        let mut entry = capture(d, path, body).unwrap();
        entry["after"] = confirm(d, &entry, receipt).unwrap();
        entry
    }

    #[test]
    fn map_undo_preserves_a_neighbors_edit_and_never_removes_a_moved_card() {
        let path = "presets/rigs/version/notes";
        let card = json!({"id":"new","text":"Practice","x":0.0});
        let first = json!({"id":"old","text":"Owner"});
        let edited = json!({"id":"old","text":"Other screen"});
        let original = json!({"revision":"a","notes":[first]});
        let added = json!({"revision":"b","notes":[first,card]});
        let later = json!({"revision":"c","notes":[edited,card]});
        let mut moved = later.clone();
        moved["notes"][1]["x"] = json!(7.0);
        let restored = json!({"revision":"d","notes":[edited]});
        fixture(
            vec![
                get(path, &original),
                get("presets/rigs/version", &json!({"manifest":{"id":"stable"}})),
                get(path, &moved),
                get(path, &later),
                get(path, &later),
                (
                    "PUT",
                    path,
                    json!({"expected":"c","notes":[edited]}),
                    restored.clone(),
                ),
                get(path, &restored),
            ],
            |d| {
                let mut change = record(
                    d,
                    path,
                    &json!({"expected":"a","notes":[first,card]}),
                    &added,
                );
                assert_eq!(change["preset"], "stable");
                assert!(!change.to_string().contains("Owner"));
                assert_eq!(restore(d, &change, true).unwrap()["status"], "conflict");
                assert_eq!(restore(d, &change, false).unwrap()["status"], "ready");
                assert_eq!(restore(d, &change, true).unwrap()["status"], "restored");
                change["restoring"] = json!(true);
                assert_eq!(
                    restore(d, &change, true).unwrap()["status"],
                    "already_restored"
                );
            },
        );
    }

    #[test]
    fn scene_restore_only_changes_the_target_cue() {
        let path = "presets/rigs/version/scene-notes";
        let before = json!({"revision":"r1","notes":{"lead":"Go"}});
        let reply = json!({"revision":"r2","notes":{"lead":"Solo"}});
        let current = json!({"revision":"r3","notes":{"lead":"Solo","verse":"Clean"}});
        fixture(
            vec![
                get(path, &before),
                get("presets/rigs/version", &json!({"manifest":{"id":"stable"}})),
                get(path, &current),
                (
                    "PUT",
                    path,
                    json!({"expected":"r3","scene":"lead","text":"Go"}),
                    json!({"revision":"r4","notes":{"lead":"Go","verse":"Clean"}}),
                ),
            ],
            |d| {
                let entry = record(
                    d,
                    path,
                    &json!({"expected":"r1","scene":"lead","text":"Solo"}),
                    &reply,
                );
                assert_eq!(restore(d, &entry, true).unwrap()["status"], "restored");
            },
        );
    }

    #[test]
    fn timeline_receipt_accepts_an_omitted_null_but_requires_the_morph_target() {
        let mut request =
            json!({"following":true,"changes":[{"id":"lead","scene":"base","morphTarget":null}]});
        let receipt = json!({"following":true,"changes":[{"id":"lead","scene":"base"}]});
        assert_eq!(timeline_value(&request), timeline_value(&receipt));
        request["changes"][0]["morphTarget"] = json!("lead");
        assert_ne!(timeline_value(&request), timeline_value(&receipt));
        assert_eq!(
            timeline_value(&request)["changes"][0]["morphTarget"],
            "lead"
        );
    }

    #[test]
    fn timeline_receipt_checks_the_saved_cues_at_audio_precision() {
        let request =
            json!({"following":true,"changes":[{"id":"intro","room":[{"role":"guitar","db":-6}]}]});
        let receipt = json!({"following":true,"changes":[{"id":"intro","scene":null,"room":[{"role":"guitar","db":-6.0}]}]});
        assert_eq!(timeline_value(&request), timeline_value(&receipt));
        let mut different = receipt;
        different["changes"][0]["id"] = json!("verse");
        assert_ne!(timeline_value(&request), timeline_value(&different));
    }

    #[test]
    fn timeline_uses_the_original_song_and_requires_a_continuous_revision() {
        let mix = "media/songs/render/timeline";
        let song = "media/songs/source/timeline";
        let view = |revision: u32, following: bool, changes: Value| json!({"source":"source","timeline":{"revision":revision,"following":following,"changes":changes}});
        let initial = view(3, true, json!([]));
        let first = view(4, false, json!([]));
        let second = view(5, false, json!([{"id":"solo"}]));
        let later = view(7, false, json!([{"id":"solo"}]));
        let saved = view(8, true, json!([]));
        fixture(
            vec![
                get(mix, &initial),
                get(song, &first),
                get(song, &later),
                get(song, &later),
                (
                    "PUT",
                    song,
                    json!({"expected":7,"following":true,"changes":[]}),
                    saved.clone(),
                ),
                get(song, &saved),
            ],
            |d| {
                let a = record(
                    d,
                    mix,
                    &json!({"expected":3,"following":false,"changes":[]}),
                    &first,
                );
                let mut b = record(
                    d,
                    song,
                    &json!({"expected":4,"following":false,"changes":[{"id":"solo"}]}),
                    &second,
                );
                let mut both = combine(&a, &b).unwrap();
                b["before"]["revision"] = json!(6);
                assert!(combine(&a, &b).is_none());
                assert_eq!(both["path"], song);
                assert_eq!(restore(d, &both, true).unwrap()["status"], "conflict");
                both["resume_revision"] = json!(7);
                assert_eq!(restore(d, &both, true).unwrap()["revision"], 8);
                assert_eq!(
                    restore(d, &both, true).unwrap()["status"],
                    "already_restored"
                );
            },
        );
    }

    #[test]
    fn link_restore_checks_the_same_target_and_preserves_the_rest_of_the_registry() {
        for (path, method, field, version, linked) in [
            (
                SHEET_LINKS,
                "PUT",
                "sheet",
                "registry_revision",
                json!("document"),
            ),
            (
                SONG_LINKS,
                "POST",
                "mix",
                "revision",
                json!({"source":"song","mix":"backing"}),
            ),
        ] {
            let target = if path == SHEET_LINKS {
                json!({"kind":"track","asset":"a"})
            } else {
                json!({"scope":"rig","preset":{"kind":"owned","id":"a"}})
            };
            let row = json!({"target":target,(field):linked});
            let other = json!({"target":{"kind":"track","asset":"other"},"sheet":"keep"});
            let initial = json!({(version):"a","links":[]});
            let reply = json!({(version):"b","links":[row]});
            let later = json!({(version):"c","links":[other,row]});
            let changed = json!({(version):"d","links":[{"target":target,(field):"new"}]});
            fixture(
                vec![
                    get(path, &initial),
                    get(path, &changed),
                    get(path, &later),
                    (
                        method,
                        path,
                        json!({"expected":"c","target":target,(field):null}),
                        json!({(version):"e","links":[other]}),
                    ),
                ],
                |d| {
                    let entry = record(
                        d,
                        path,
                        &json!({"expected":"a","target":target,(field):linked}),
                        &reply,
                    );
                    assert_eq!(restore(d, &entry, true).unwrap()["status"], "conflict");
                    assert_eq!(restore(d, &entry, true).unwrap()["status"], "restored");
                },
            );
        }
    }

    #[test]
    fn link_follows_the_same_logical_preset_only_after_a_complete_move() {
        let version = |content: &str| json!({"preset":{"logical_id":"rig:original","default_version":"main","versions":[{"id":"main","content":content}]}});
        let target = |content: &str| json!({"scope":"rig","preset":{"kind":"rig","id":content}});
        let mix = json!({"source":"song","mix":"backing"});
        let row = |content: &str| json!({"target":target(content),"mix":mix});
        let before = json!({"revision":"a","links":[]});
        let after = json!({"revision":"b","links":[row("first")]});
        let both = json!({"revision":"c","links":[row("first"),row("second")]});
        let moved = json!({"revision":"d","links":[row("second")]});
        fixture(
            vec![
                get(SONG_LINKS, &before),
                get("presets/catalog/rig/first/versions", &version("first")),
                get(SONG_LINKS, &both),
                get("presets/catalog/rig/original/versions", &version("second")),
                get(SONG_LINKS, &moved),
                get("presets/catalog/rig/original/versions", &version("second")),
                (
                    "POST",
                    SONG_LINKS,
                    json!({"expected":"d","target":target("second"),"mix":null}),
                    json!({"revision":"e","links":[]}),
                ),
            ],
            |d| {
                let entry = record(
                    d,
                    SONG_LINKS,
                    &json!({"expected":"a","target":target("first"),"mix":mix}),
                    &after,
                );
                assert_eq!(restore(d, &entry, true).unwrap()["status"], "conflict");
                assert_eq!(restore(d, &entry, true).unwrap()["status"], "restored");
            },
        );
    }

    #[test]
    fn new_files_are_left_for_review_without_copying_the_sheet_into_the_log() {
        fixture(vec![get(SHEETS, &json!({"registry_revision":"x"}))], |d| {
            let sheet = record(
                d,
                SHEETS,
                &json!({"expected":"x","title":"New","source":"private words"}),
                &json!({"registry_revision":"next","sheet":{"id":"a","revision":"r","source":"private words"}}),
            );
            assert!(!sheet.to_string().contains("private words"));
            let mix = record(
                d,
                "media/songs/source/mixes",
                &json!({"split":"s"}),
                &json!({"id":"m","split":"s","asset":"a","revision":"v"}),
            );
            for item in [sheet, mix] {
                assert_eq!(restore(d, &item, true).unwrap()["status"], "review");
                assert!(combine(&item, &item).is_none());
            }
        });
    }
}
