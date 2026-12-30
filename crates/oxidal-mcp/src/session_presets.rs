// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Preset session receipts. The catalog owns the version pointers. A receipt
//! refers to immutable bundles, so no captures or plug-in files are copied
//! into a session. See docs/ai-assistants.md.
use crate::device::{Device, new_id};
use serde_json::{Value, json};

const RIGS: &str = "presets/rigs";
const CATALOG: &str = "presets/catalog";
const DETAILS: &str = "presets/details";

pub(crate) fn handles(path: &str) -> bool {
    matches!(path, RIGS | CATALOG | DETAILS)
}

fn required<'a>(value: &'a Value, key: &str) -> Result<&'a str, String> {
    value[key]
        .as_str()
        .filter(|s| !s.is_empty())
        .ok_or_else(|| format!("Missing preset {key}"))
}

fn revision(value: &str) -> Result<&str, String> {
    if value.len() == 64 && value.bytes().all(|b| b.is_ascii_hexdigit()) {
        Ok(value)
    } else {
        Err("Invalid preset revision".into())
    }
}

fn rows<'a>(v: &'a Value, key: &str) -> Result<&'a [Value], String> {
    v[key]
        .as_array()
        .map(Vec::as_slice)
        .ok_or_else(|| format!("Missing preset {key}"))
}

fn reference(item: &Value, id: &str) -> bool {
    item["kind"] == "rig" && item["id"] == id
}

fn item<'a>(catalog: &'a Value, id: &str) -> Result<&'a Value, String> {
    rows(catalog, "items")?
        .iter()
        .find(|i| reference(i, id))
        .ok_or_else(|| "The preset is no longer in the library.".into())
}

fn scenes(manifest: &Value) -> Vec<&Value> {
    manifest["extensions"]
        .as_object()
        .into_iter()
        .flatten()
        .filter(|(key, _)| key.starts_with("urn:oxidal:scenes:"))
        .filter_map(|(_, v)| v["scenes"].as_array())
        .flatten()
        .map(|s| &s["id"])
        .collect()
}

fn family_view(d: &Device, first: &str) -> Result<Value, String> {
    d.get(&format!("{CATALOG}/rig/{}/versions", revision(first)?))
}

fn default_content(view: &Value) -> Result<&str, String> {
    let family = &view["preset"];
    let selected = required(family, "default_version")?;
    let current = rows(family, "versions")?
        .iter()
        .find(|v| v["id"] == selected)
        .ok_or("Missing default preset version")?;
    revision(required(current, "content")?)
}

// Named versions retain the old assignments. Carry each unchanged media
// choice to the restored revision, using the registry's own revision guard.
const LINKS: [(&str, &str, &str); 2] = [
    ("media/song-links", "mix", "revision"),
    ("media/sheets/links", "sheet", "registry_revision"),
];

fn links(d: &Device, content: &str) -> Result<Value, String> {
    let mut all = Vec::new();
    for (path, field, _) in LINKS {
        let data = match d.get(path) {
            Ok(v) => v,
            Err(why) if why.starts_with("Media storage is unavailable") => continue,
            Err(why) => return Err(why),
        };
        for row in rows(&data, "links")? {
            if reference(&row["target"]["preset"], content) {
                let mut target = row["target"].clone();
                target["preset"]["id"] = Value::Null;
                all.push(json!({"field":field,"target":target,"value":row[field]}));
            }
        }
    }
    Ok(Value::Array(all))
}

fn move_links(d: &Device, after: &Value, destination: &str, apply: bool) -> Result<bool, String> {
    let from = required(after, "revision")?;
    let mut pending = false;
    if from == destination {
        return Ok(false);
    }
    for saved in rows(after, "links")? {
        let (path, field, version) = LINKS
            .into_iter()
            .find(|(_, f, _)| saved["field"] == *f)
            .ok_or("Unknown saved link.")?;
        let target = |id: &str| {
            let mut target = saved["target"].clone();
            target["preset"]["id"] = json!(id);
            target
        };
        let (source, dest) = (target(from), target(destination));
        let mut data = d.get(path)?;
        let get = |data: &Value, t: &Value| -> Result<Value, String> {
            Ok(rows(data, "links")?
                .iter()
                .find(|row| row["target"] == *t)
                .map_or(Value::Null, |row| row[field].clone()))
        };
        let write = |data: &Value, t: &Value, value: &Value| -> Result<Value, String> {
            let body = json!({"expected":data[version],"target":t,(field):value});
            if field == "mix" {
                d.post(path, &body)
            } else {
                d.put(path, &body)
            }
        };
        let (old, new) = (get(&data, &source)?, get(&data, &dest)?);
        if old.is_null() && new == saved["value"] {
            continue;
        }
        if old != saved["value"] || (!new.is_null() && new != old) {
            return Err(
                "A song link changed while restoring this sound. Review both revisions.".into(),
            );
        }
        pending = true;
        if !apply {
            continue;
        }
        // Always establish the replacement before detaching the old target.
        if new.is_null() {
            data = write(&data, &dest, &old)?;
        }
        if get(&data, &dest)? != old || get(&data, &source)? != old {
            return Err("Check both links before detaching the previous preset.".into());
        }
        let done = write(&data, &source, &Value::Null)?;
        if get(&done, &dest)? != old || !get(&done, &source)?.is_null() {
            return Err("The device did not confirm the restored song link.".into());
        }
    }
    Ok(pending)
}

fn sound(d: &Device, document: &Value) -> Result<Value, String> {
    let content = revision(required(document, "revision")?)?;
    let manifest = &document["manifest"];
    let id = required(manifest, "id")?;
    let catalog = d.get(CATALOG)?;
    let saved = item(&catalog, content)?;
    let view = family_view(d, content)?;
    if default_content(&view)? != content
        || saved["superseded"] != false
        || saved["origin"] != "mine"
    {
        return Err("Reopen the current preset in Mine before changing it.".into());
    }
    let first = revision(
        required(&view["preset"], "logical_id")?
            .strip_prefix("rig:")
            .ok_or("Unknown preset family")?,
    )?;
    let order = d.get("presets/set-list")?;
    let set: Vec<_> = rows(&order, "entries")?
        .iter()
        .filter(|row| reference(&row["entry"]["preset"], first))
        .map(|row| &row["entry"])
        .collect();
    let map = d.get("midi/map")?;
    let midi = rows(&map, "entries")?
        .iter()
        .find(|row| reference(&row["entry"], content))
        .map(|row| {
            let mut row = row.clone();
            row["entry"] = Value::Null;
            row
        });
    let switches = d.get(&format!("presets/switch-layout/rig/{content}"))?;
    Ok(json!({
        "id":id, "revision":content,"first":first,"family":view["preset"],
        "catalog_revision":view["catalog_revision"],"scenes":scenes(manifest),
        "name":saved["name"], "archived":saved["archived"], "set":set,
        "midi":midi,"switches":switches["layout"],"links":links(d,content)?
    }))
}

fn metadata(kind: &str, data: &Value, id: &str) -> Result<Value, String> {
    let value=match kind {
        "details"=>rows(data,"entries")?.iter().find(|i|reference(&i["entry"],id))
            .map_or_else(||json!({"description":"","categories":[]}),|i|
                json!({"description":i["details"]["description"],"categories":i["details"]["categories"]})),
        "visibility"=>item(data,id)?["archived"].clone(),
        "set_list"=>item(data,id)?["in_set_list"].clone(),
        "rename"=>item(data,id)?["name"].clone(),
        _=>return Err("A session cannot undo this Library change. Finish the session first, with keep.".into())
    };
    Ok(json!({"revision":required(data,"revision")?, "value":value}))
}

pub(crate) fn capture(d: &Device, path: &str, body: &Value) -> Result<Value, String> {
    if path == RIGS {
        let manifest: Value =
            serde_json::from_str(required(body, "manifest_json")?).map_err(|e| e.to_string())?;
        let id = required(&manifest, "id")?;
        let mut before = Value::Null;
        if let Some(from) = body["source"]["id"].as_str() {
            let old = d.get(&format!("{RIGS}/{}", revision(from)?))?;
            // Copies of factory and downloaded sounds have a new identity.
            if old["manifest"]["id"] == id {
                before = sound(d, &old)?;
            }
        }
        let mut request = json!({"id":id,"source":body["source"],"scenes":scenes(&manifest),"restore_id":new_id()?});
        if before.is_null() {
            // A retried creation may return an immutable bundle already present
            // before this session. Such a bundle must never be archived here.
            let catalog = d.get(CATALOG)?;
            let known: Vec<_> = rows(&catalog, "items")?
                .iter()
                .filter(|row| row["kind"] == "rig" && row["source_name"] == manifest["name"])
                .map(|row| &row["id"])
                .collect();
            request["existing"] = json!(known);
        }
        return Ok(
            json!({"kind":"preset","path":path,"target":format!("preset:{id}"),"before":before,"request":request}),
        );
    }
    let id = revision(required(body, "id")?)?;
    let kind = if path == DETAILS {
        "details"
    } else {
        required(&body["action"], "kind")?
    };
    let before = metadata(kind, &d.get(path)?, id)?;
    if before["revision"] != body["expected_revision"] {
        return Err("The library changed. Read the preset again.".into());
    }
    Ok(
        json!({"kind":kind,"path":path,"target":format!("{kind}:{id}"),"before":before,"request":body}),
    )
}

pub(crate) fn confirm(d: &Device, entry: &Value, reply: &Value) -> Result<Value, String> {
    let kind = required(entry, "kind")?;
    let id = required(&entry["request"], "id")?;
    if kind == "preset" {
        if reply["manifest"]["id"] != id {
            return Err("Oxidal returned a different preset.".into());
        }
        return sound(d, reply);
    }
    metadata(kind, reply, id)
}

/// Combine only adjacent writes to the same object with no intervening changes.
pub(crate) fn combine(older: &Value, newer: &Value) -> Option<Value> {
    if !handles(older["path"].as_str()?)
        || older["kind"] != newer["kind"]
        || older["target"] != newer["target"]
        || !older["after"].is_object()
        || !newer["after"].is_object()
    {
        return None;
    }
    let mut after = older["after"].clone();
    if older["kind"] == "preset" {
        // Unrelated catalog changes and leaving the new preset out of
        // the set list leave the immutable sound and version unchanged.
        after["catalog_revision"] = newer["before"]["catalog_revision"].clone();
        if older["before"].is_null() && newer["before"]["set"] == json!([]) {
            after["set"] = json!([]);
        }
    }
    if after != newer["before"] {
        return None;
    }
    let mut merged = older.clone();
    merged["after"] = newer["after"].clone();
    Some(merged)
}

fn conflict(reason: &str) -> Value {
    json!({"status":"conflict","reason":reason})
}

fn publish_request(
    before: &Value,
    view: &Value,
    manifest: &Value,
    request_id: &str,
) -> Result<Value, String> {
    let content = default_content(view)?;
    let files: serde_json::Map<_, _> = manifest["resources"]
        .as_array()
        .into_iter()
        .flatten()
        .map(|resource| {
            let id = required(resource, "id")?;
            Ok::<_, String>((
                id.to_owned(),
                json!({"kind":"bundle","revision":before["revision"],"resource":id}),
            ))
        })
        .collect::<Result<_, _>>()?;
    Ok(
        json!({"manifest_json":manifest.to_string(),"resources":files,
        "source":{"kind":"rig","id":content},
        "version_target":{"first":before["first"],"version":before["family"]["default_version"],
            "expected_content":content,"expected_revision":required(view,"catalog_revision")?,"request_id":request_id}}),
    )
}

fn restore_metadata(d: &Device, entry: &Value, apply: bool) -> Result<Value, String> {
    let kind = required(entry, "kind")?;
    let id = revision(required(&entry["request"], "id")?)?;
    let path = if kind == "details" { DETAILS } else { CATALOG };
    let data = d.get(path)?;
    let current = metadata(kind, &data, id)?;
    let desired = &entry["before"]["value"];
    if current["value"] == *desired {
        return Ok(json!({"status":"already_restored","revision":current["revision"]}));
    }
    if kind == "set_list" && entry["request"]["action"]["member"] == false {
        return Ok(
            json!({"status":"preserved","reason":"Leaving the new sound out of the set list requires no rollback."}),
        );
    }
    if current["value"] != entry["after"]["value"]
        || (path == CATALOG && item(&data, id)?["superseded"] != false)
    {
        return Ok(conflict("The preset was edited again."));
    }
    if kind == "set_list" {
        return Err("Review set list membership before changing this preset.".into());
    }
    if !apply {
        return Ok(json!({"status":"ready","revision":current["revision"]}));
    }
    let mut body = entry["request"].clone();
    body["expected_revision"] = current["revision"].clone();
    if kind == "details" {
        body["description"] = desired["description"].clone();
        body["categories"] = desired["categories"].clone();
    } else if kind == "rename" {
        body["action"]["name"] = desired.clone();
    } else {
        body["action"]["archived"] = desired.clone();
    }
    let result = metadata(kind, &d.post(path, &body)?, id)?;
    if result["value"] != *desired {
        return Ok(conflict(
            "The library did not confirm the restored details.",
        ));
    }
    Ok(json!({"status":"restored","revision":result["revision"]}))
}

fn archive_new(d: &Device, entry: &Value, current: &Value, apply: bool) -> Result<Value, String> {
    let content = required(current, "revision")?;
    let after = &entry["after"];
    let known = rows(&entry["request"], "existing")?;
    if known.contains(&after["first"]) || known.contains(&after["revision"]) {
        return Ok(
            json!({"status":"review","reason":"The bundle was already present. Kept it in the library."}),
        );
    }
    if current["archived"] == true {
        return Ok(json!({"status":"already_restored","revision":content}));
    }
    if current["name"] != after["name"]
        || (!current["set"].as_array().is_some_and(Vec::is_empty) && current["set"] != after["set"])
    {
        return Ok(conflict(
            "The player renamed the new preset or changed its set entries.",
        ));
    }
    if d.get("rig-audio")?["configured"]["revision"] == content {
        return Ok(conflict(
            "Load another sound before archiving the playing preset.",
        ));
    }
    if !apply {
        return Ok(
            json!({"status":"ready","revision":content,"action":"Archive the new preset. Its files stay in the library."}),
        );
    }
    let result = d.post(
        CATALOG,
        &json!({"expected_revision":current["catalog_revision"],"id":content,
        "entry_kind":"rig","action":{"kind":"visibility","archived":true}}),
    )?;
    if item(&result, content)?["archived"] != true {
        return Ok(conflict("The library did not confirm the archive."));
    }
    Ok(json!({"status":"restored","archived":content,"catalog_revision":result["revision"]}))
}

fn is_restored(before: &Value, after: &Value, view: &Value, document: &Value, old: &Value) -> bool {
    if document["revision"] == before["revision"] {
        return true;
    }
    // Re-encoding a manifest can produce another digest for the same sound.
    // Accept a lost receipt only for the expected one-generation transition.
    let mut expected = after["family"].clone();
    let Some(next) = expected["generation"]
        .as_u64()
        .and_then(|g| g.checked_add(1))
    else {
        return false;
    };
    expected["generation"] = json!(next);
    let selected = expected["default_version"].clone();
    let Some(versions) = expected["versions"].as_array_mut() else {
        return false;
    };
    for v in versions {
        if v["id"] == selected {
            v["content"] = document["revision"].clone();
        }
    }
    expected == view["preset"] && document["manifest"] == old["manifest"]
}

pub(crate) fn restore(d: &Device, entry: &Value, apply: bool) -> Result<Value, String> {
    if !entry["after"].is_object() {
        return Err("Unconfirmed preset change.".into());
    }
    if entry["kind"] != "preset" {
        return restore_metadata(d, entry, apply);
    }
    let before = &entry["before"];
    let mut resumed = entry["after"].clone();
    if entry["resume_result"]["family"].is_object() {
        resumed["revision"] = entry["resume_result"]["revision"].clone();
        resumed["family"] = entry["resume_result"]["family"].clone();
    }
    let after = &resumed;
    let first = required(after, "first")?;
    let view = family_view(d, first)?;
    let content = default_content(&view)?;
    let document = d.get(&format!("{RIGS}/{content}"))?;
    let old = if before.is_null() {
        Value::Null
    } else {
        let from = revision(required(before, "revision")?)?;
        let saved = d.get(&format!("{RIGS}/{from}"))?;
        if saved["revision"] != from
            || saved["manifest"]["id"] != after["id"]
            || before["first"] != after["first"]
        {
            return Ok(conflict("The original preset cannot be identified."));
        }
        saved
    };
    if document["revision"] != content || document["manifest"]["id"] != after["id"] {
        return Ok(conflict(
            "The current version belongs to a different preset.",
        ));
    }
    if !before.is_null() && is_restored(before, after, &view, &document, &old) {
        let pending = entry["restoring"] == true && move_links(d, after, content, apply)?;
        let status = match (pending, apply) {
            (true, true) => "restored",
            (true, false) => "ready",
            _ => "already_restored",
        };
        return Ok(json!({"status":status,"revision":content,"family":view["preset"]}));
    }
    if after["revision"] != content || after["family"] != view["preset"] {
        return Ok(conflict(
            "The selected version or another named version changed.",
        ));
    }
    let mut current = sound(d, &document)?;
    // In a preview, a later rename of this preset is not taken back yet.
    if !apply && entry["pending_title"].is_string() {
        current["name"] = entry["pending_title"].clone();
    }
    if current["family"] != after["family"]
        || current["midi"] != after["midi"]
        || current["switches"] != after["switches"]
    {
        return Ok(conflict(
            "The sound, a song link or its switch assignments changed.",
        ));
    }
    if current["links"] != after["links"] {
        if !apply && entry["pending_links"] == true {
            return Ok(
                json!({"status":"conditional","reason":"Recheck this preset after restoring its links. Other link changes will prevent restore."}),
            );
        }
        return Ok(conflict("A song or sheet link changed."));
    }
    if before.is_null() {
        return archive_new(d, entry, &current, apply);
    }
    if current["set"] != after["set"]
        || current["archived"] != after["archived"]
        || current["name"] != after["name"]
    {
        return Ok(conflict(
            "The preset was renamed, archived or changed in the set list.",
        ));
    }
    if before["midi"] != after["midi"] || before["switches"] != after["switches"] {
        return Ok(
            json!({"status":"review","reason":"Switch assignments changed with the edited scene. Review the earlier sound and its assignments together."}),
        );
    }
    if !apply {
        return Ok(
            json!({"status":"ready","version":view["preset"]["default_version"],"from":content,"to":before["revision"],"scenes":before["scenes"]}),
        );
    }
    let request = publish_request(
        before,
        &view,
        &old["manifest"],
        required(&entry["request"], "restore_id")?,
    )?;
    let saved = d.post(RIGS, &request)?;
    let checked = family_view(d, first)?;
    if saved["revision"] != default_content(&checked)? || saved["manifest"] != old["manifest"] {
        return Ok(conflict(
            "The library did not confirm the restored version. Review the latest saved sound.",
        ));
    }
    move_links(d, after, default_content(&checked)?, true)?;
    Ok(
        json!({"status":"restored","revision":saved["revision"],"family":checked["preset"],"version":checked["preset"]["default_version"]}),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::device::Setup;
    use std::sync::{Arc, Mutex};

    fn view(content: &str, generation: u64) -> Value {
        json!({"catalog_revision":"catalog-4","preset":{"logical_id":format!("rig:{}","a".repeat(64)),
            "generation":generation,"default_version":"main","versions":[
                {"id":"main","name":"Main","content":content},
                {"id":"alternate","name":"Keep","content":"d".repeat(64)}]}})
    }

    #[test]
    fn restored_manifest_binds_resources_to_the_previous_bundle_and_writes_to_the_reviewed_version()
    {
        let (a, b) = ("a".repeat(64), "b".repeat(64));
        let before = json!({"first":a,"revision":a,"family":view(&a,0)["preset"]});
        let manifest = json!({"id":"preset","resources":[{"id":"amp"}],
            "extensions":{"urn:oxidal:scenes:3":{"scenes":[{"id":"clean"},{"id":"drive"}]}}});
        let edit = publish_request(&before, &view(&b, 0), &manifest, "request-1").unwrap();
        assert_eq!(edit["source"]["id"], b);
        assert_eq!(
            edit["resources"]["amp"],
            json!({"kind":"bundle","resource":"amp","revision":a})
        );
        assert_eq!(
            edit["version_target"],
            json!({"first":a,"version":"main","expected_content":b,
            "expected_revision":"catalog-4","request_id":"request-1"})
        );
        assert_eq!(
            serde_json::from_str::<Value>(edit["manifest_json"].as_str().unwrap()).unwrap(),
            manifest
        );
        assert_eq!(json!(scenes(&manifest)), json!(["clean", "drive"]));
    }

    #[test]
    fn a_lost_acknowledgement_requires_the_expected_family_and_sound() {
        let (a, b, c) = ("a".repeat(64), "b".repeat(64), "c".repeat(64));
        let before = json!({"revision":a});
        let after = json!({"revision":b,"family":view(&b,5)["preset"]});
        let earlier = json!({"revision":a,"manifest":{"id":"mine","name":"Original"}});
        let now = json!({"revision":c,"manifest":earlier["manifest"]});
        assert!(is_restored(&before, &after, &view(&c, 6), &now, &earlier));
        assert!(!is_restored(&before, &after, &view(&c, 7), &now, &earlier));
        let mut changed = view(&c, 6);
        changed["preset"]["versions"][1]["name"] = json!("Someone else's edit");
        assert!(!is_restored(&before, &after, &changed, &now, &earlier));
        let mut changed = now;
        changed["manifest"]["name"] = json!("Different");
        assert!(!is_restored(
            &before,
            &after,
            &view(&c, 6),
            &changed,
            &earlier
        ));
    }

    #[test]
    fn coalescing_preserves_the_first_version_but_stops_at_intervening_edits() {
        let old = json!({"path":RIGS,"kind":"preset","target":"preset:one","before":{"revision":"first"},
            "after":{"revision":"second","catalog_revision":"A","family":{"generation":3}}});
        let mut next = json!({"path":RIGS,"kind":"preset","target":"preset:one","before":old["after"],
            "after":{"revision":"third"}});
        next["before"]["catalog_revision"] = json!("B");
        let entry = combine(&old, &next).unwrap();
        assert_eq!(entry["before"], old["before"]);
        assert_eq!(entry["after"], next["after"]);
        next["before"]["family"]["generation"] = json!(4);
        assert!(combine(&old, &next).is_none());
    }

    #[test]
    fn a_link_move_resumes_after_insert_without_writing_twice() {
        let old = "b".repeat(64);
        let new = "c".repeat(64);
        let source = json!({"kind":"preset","preset":{"kind":"rig","id":old}});
        let dest = json!({"kind":"preset","preset":{"kind":"rig","id":new}});
        let after = json!({"revision":old,"links":[{"field":"sheet","value":"intro",
            "target":{"kind":"preset","preset":{"kind":"rig","id":null}}}]});
        let state = Arc::new(Mutex::new(json!({"registry_revision":"3","links":[
            {"target":source,"sheet":"intro"},{"target":dest,"sheet":"intro"}]})));
        let data = Arc::clone(&state);
        let d = Device::connect(&Setup {
            direct: Some(Arc::new(move |method, path, body| {
                assert_eq!(path, "/api/v1/media/sheets/links");
                let mut data = data.lock().unwrap();
                if method == "PUT" {
                    let args: Value = serde_json::from_str(&body.unwrap()).unwrap();
                    assert_eq!(args, json!({"expected":"3","target":source,"sheet":null}));
                    data["links"].as_array_mut().unwrap().remove(0);
                    data["registry_revision"] = json!("4");
                }
                Ok((200, data.to_string()))
            })),
            ..Setup::default()
        })
        .unwrap();
        assert!(move_links(&d, &after, &new, false).unwrap());
        assert_eq!(state.lock().unwrap()["registry_revision"], "3");
        assert!(move_links(&d, &after, &new, true).unwrap());
        assert!(!move_links(&d, &after, &new, true).unwrap());
        let mut state = state.lock().unwrap();
        assert_eq!(state["links"], json!([{"target":dest,"sheet":"intro"}]));
        state["links"][0]["sheet"] = json!("another");
        drop(state);
        assert!(move_links(&d, &after, &new, true).is_err());
    }

    #[test]
    fn scene_recovery_rechecks_the_default_and_does_not_repeat_a_lost_save() {
        let (a, b, c) = ("a".repeat(64), "b".repeat(64), "c".repeat(64));
        let make = |revision: &str, scene: &str| {
            json!({"revision":revision,"manifest":{"id":"one","name":"Clean",
            "extensions":{"urn:oxidal:scenes:3":{"scenes":[{"id":scene}]}}}})
        };
        let first = make(&a, "original");
        let second = make(&b, "changed");
        let restored = make(&c, "original");
        let state = Arc::new(Mutex::new((first.clone(), 0u64)));
        let data = Arc::clone(&state);
        let earlier = first.clone();
        let d=Device::connect(&Setup{
            direct:Some(Arc::new(move |method,path,body|{
                let mut state=data.lock().unwrap();
                let (held,generation)=&mut *state;
                let id=held["revision"].as_str().unwrap();
                let result=match (method,path) {
                    ("GET","/api/v1/presets/catalog")=>json!({"revision":"catalog-4","items":[
                        {"kind":"rig","id":id,"name":"Clean","archived":false,"superseded":false,"origin":"mine"}]}),
                    ("GET","/api/v1/presets/set-list" | "/api/v1/midi/map")=>json!({"entries":[]}),
                    ("GET","/api/v1/media/song-links" | "/api/v1/media/sheets/links")=>json!({"links":[]}),
                    ("GET",_) if path.ends_with("/versions")=>view(id,*generation),
                    ("GET",_) if path.contains("/switch-layout/")=>json!({"layout":{"switches":[]}}),
                    ("GET",_) if path.ends_with(id)=>held.clone(),
                    ("GET",_) if path.ends_with(earlier["revision"].as_str().unwrap())=>earlier.clone(),
                    ("POST","/api/v1/presets/rigs")=>{
                        let request:Value=serde_json::from_str(&body.unwrap()).unwrap();
                        assert_eq!(request["version_target"]["expected_content"],id);
                        assert_eq!(request["version_target"]["expected_revision"],"catalog-4");
                        assert_eq!(*generation,0);
                        *held=restored.clone();
                        *generation+=1;
                        return Err("Lost reply".into());
                    }
                    _=>panic!("Unexpected request {method} {path}"),
                };
                Ok((200,result.to_string()))
            })),
            ..Setup::default()
        }).unwrap();
        let body =
            json!({"source":{"kind":"rig","id":a},"manifest_json":second["manifest"].to_string()});
        let mut entry = capture(&d, RIGS, &body).unwrap();
        state.lock().unwrap().0 = second.clone();
        entry["after"] = confirm(&d, &entry, &second).unwrap();
        assert_eq!(restore(&d, &entry, false).unwrap()["status"], "ready");
        state.lock().unwrap().1 = 2;
        assert_eq!(restore(&d, &entry, true).unwrap()["status"], "conflict");
        state.lock().unwrap().1 = 0;
        assert_eq!(restore(&d, &entry, true).unwrap_err(), "Lost reply");
        entry["restoring"] = json!(true);
        assert_eq!(
            restore(&d, &entry, true).unwrap()["status"],
            "already_restored"
        );
        assert_eq!(state.lock().unwrap().1, 1);
    }

    #[test]
    fn a_new_title_is_put_back_unless_it_changed_again() {
        let id = "a".repeat(64);
        let title = Arc::new(Mutex::new(String::from("Glass")));
        let (held, rig) = (Arc::clone(&title), id.clone());
        let d = Device::connect(&Setup {
            direct: Some(Arc::new(move |method, path, body| {
                assert_eq!(path, "/api/v1/presets/catalog");
                let mut held = held.lock().unwrap();
                if method == "POST" {
                    let request: Value = serde_json::from_str(&body.unwrap()).unwrap();
                    assert_eq!(request["action"]["kind"], "rename");
                    *held = request["action"]["name"].as_str().unwrap().into();
                }
                Ok((200, json!({"revision":"1","items":[{"kind":"rig","id":rig,"name":*held,"superseded":false}]}).to_string()))
            })),
            ..Setup::default()
        })
        .unwrap();
        let body = json!({"id":id,"entry_kind":"rig","expected_revision":"1","action":{"kind":"rename","name":"CDX - Glass"}});
        let mut entry = capture(&d, CATALOG, &body).unwrap();
        let reply = d.post(CATALOG, &body).unwrap();
        entry["after"] = confirm(&d, &entry, &reply).unwrap();
        assert_eq!(restore(&d, &entry, false).unwrap()["status"], "ready");
        assert_eq!(restore(&d, &entry, true).unwrap()["status"], "restored");
        assert_eq!(*title.lock().unwrap(), "Glass");
        *title.lock().unwrap() = "My own title".into();
        assert_eq!(restore(&d, &entry, true).unwrap()["status"], "conflict");
        assert_eq!(*title.lock().unwrap(), "My own title");
    }

    #[test]
    fn a_stale_archive_receipt_never_touches_a_replaced_sound() {
        let id = "a".repeat(64);
        let entry = json!({"kind":"visibility","request":{"id":id,"action":{"kind":"visibility","archived":true}},
            "before":{"revision":"1","value":false},"after":{"revision":"2","value":true}});
        let d=Device::connect(&Setup{
            direct:Some(Arc::new(move |method,path,_|{
                assert_eq!((method,path),("GET","/api/v1/presets/catalog"));
                Ok((200,json!({"revision":"3","items":[{"kind":"rig","id":id,"superseded":true,"archived":true}]}).to_string()))
            })),
            ..Setup::default()
        }).unwrap();
        assert_eq!(restore(&d, &entry, true).unwrap()["status"], "conflict");
    }
}
