// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.
//! One durable edit session per assistant. See docs/ai-assistants.md.
use crate::{
    device::{Device, Setup, new_id},
    session_media as media, session_presets as presets,
};
use serde_json::{Value, json};
use std::{
    fs::{self, File, OpenOptions},
    io::Write,
    path::{Path, PathBuf},
};

const MAX: usize = 16 * 1024 * 1024;
type Result<T> = std::result::Result<T, String>;

fn io(error: std::io::Error) -> String {
    format!("Cannot store the session reliably. Check the device before retrying. {error}")
}

pub(crate) fn location(setup: &Setup, connection: &str) -> Option<PathBuf> {
    let dir = setup.taste.parent()?;
    Some(
        dir.join("assistant-sessions")
            .join(format!("{connection}.json")),
    )
}

fn endpoint(setup: &Setup) -> String {
    if setup.direct.is_some() {
        "device".into()
    } else {
        std::env::var("OXIDAL_URL")
            .or_else(|_| std::env::var("OXIDAL_SSH"))
            .unwrap_or_default()
    }
}

fn load(path: &Path) -> Result<Value> {
    let bytes = fs::read(path).map_err(io)?;
    let v: Value = serde_json::from_slice(&bytes)
        .map_err(|_| "Cannot read this session. Leave the device unchanged.")?;
    if v["format"] != 1
        || !v["entries"].is_array()
        || !v["checkpoints"].is_array()
        || !v["id"].is_string()
    {
        return Err("Unsupported or incomplete session.".into());
    }
    Ok(v)
}

fn store(path: &Path, data: &Value) -> Result<()> {
    let bytes = serde_json::to_vec(data).map_err(|e| e.to_string())?;
    if bytes.len() > MAX {
        return Err(
            "The session is too large. Review the last operation before continuing.".into(),
        );
    }
    let temp = path.with_extension("writing");
    let mut options = OpenOptions::new();
    options.create(true).truncate(true).write(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut output = options.open(&temp).map_err(io)?;
    output.write_all(&bytes).map_err(io)?;
    output.sync_all().map_err(io)?;
    drop(output);
    fs::rename(temp, path).map_err(io)?;
    #[cfg(unix)]
    File::open(path.parent().ok_or("Missing directory")?)
        .and_then(|dir| dir.sync_all())
        .map_err(io)?;
    Ok(())
}

pub(crate) struct Session {
    path: PathBuf,
    _lock: File,
    data: Value,
}
impl Session {
    pub(crate) fn open(setup: &Setup, connection: &str, begin: bool) -> Result<Option<Self>> {
        let Some(path) = location(setup, connection) else {
            return Ok(None);
        };
        if !begin && !path.try_exists().map_err(io)? {
            return Ok(None);
        }
        fs::create_dir_all(path.parent().ok_or("No session directory")?).map_err(io)?;
        let lock = OpenOptions::new()
            .create(true)
            .truncate(false)
            .write(true)
            .open(path.with_extension("lock"))
            .map_err(io)?;
        lock.try_lock()
            .map_err(|_| "Another request is using this session. Try again when it finishes.")?;
        let mut data = if path.try_exists().map_err(io)? {
            load(&path)?
        } else {
            Value::Null
        };
        if begin {
            if !data.is_null() && !matches!(data["state"].as_str(), Some("kept" | "discarded")) {
                return Err("Finish the current session first. Use session status.".into());
            }
            data = json!({"format":1,"id":new_id()?,"device":endpoint(setup),"state":"open","entries":[],"checkpoints":[]});
            store(&path, &data)?;
        }
        if data["device"] != endpoint(setup) {
            return Err("The session belongs to a different device.".into());
        }
        Ok(Some(Self {
            path,
            _lock: lock,
            data,
        }))
    }

    pub(crate) fn recording(&self) -> Result<Option<PathBuf>> {
        match self.data["state"].as_str(){
            Some("open")=>Ok(Some(self.path.clone())),
            Some("kept"|"discarded")=>Ok(None),
            _=>Err("Restore is unfinished. Use session preview and resume, or keep the remaining changes.".into())
        }
    }

    fn summary(&self) -> Value {
        let d = &self.data;
        json!({"session":d["id"],"state":d["state"],"checkpoints":d["checkpoints"],
        "operation":d["operation"],"entries":d["entries"].as_array().map_or(0,Vec::len),
        "completed":d["entries"].as_array().map(|entries|entries.iter().filter(|e|e["done"]==true).count())})
    }

    pub(crate) fn run(&mut self, setup: &Setup, args: &Value) -> Result<Value> {
        let action = args["action"].as_str().ok_or("Name the session action.")?;
        if matches!(action, "status" | "begin") {
            return Ok(self.summary());
        }
        if matches!(self.data["state"].as_str(), Some("kept" | "discarded")) {
            return Err("This session is finished. Start a new one.".into());
        }
        if action == "checkpoint" {
            self.recording()?;
            let at = self.data["entries"].as_array().unwrap().len();
            let marks = self.data["checkpoints"].as_array_mut().unwrap();
            if marks.len() >= 128 {
                return Err("Finish this session before creating more checkpoints.".into());
            }
            let mark = json!({"id":new_id()?,"at":at,"name":args["name"].as_str().unwrap_or("").chars().take(80).collect::<String>()});
            marks.push(mark.clone());
            self.data["preview"] = Value::Null;
            store(&self.path, &self.data)?;
            return Ok(json!({"session":self.data["id"],"checkpoint":mark}));
        }
        let resuming = self.data["operation"].is_object();
        if action == "preview" {
            let checkpoint = if resuming {
                self.data["operation"]["checkpoint"].clone()
            } else {
                args["checkpoint"].clone()
            };
            let start = if checkpoint.is_null() {
                0
            } else {
                self.data["checkpoints"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .find(|m| m["id"] == checkpoint)
                    .and_then(|m| m["at"].as_u64())
                    .ok_or("Unknown checkpoint.")?
            };
            let changes = self.restore(setup, start as usize, false)?;
            let preview = json!({"id":new_id()?,"start":start,"checkpoint":checkpoint});
            self.data["preview"] = preview.clone();
            store(&self.path, &self.data)?;
            let mut out = self.summary();
            out["review"] = preview["id"].clone();
            out["checkpoint"] = checkpoint;
            out["changes"] = changes;
            return Ok(out);
        }
        let preview = self.data["preview"].clone();
        if !args["review"].is_string() || args["review"] != preview["id"] {
            return Err(
                "Preview the current changes first and pass its review ID after confirmation."
                    .into(),
            );
        }
        if action == "keep" {
            if !preview["checkpoint"].is_null() && !resuming {
                return Err("Preview the whole session before keeping it.".into());
            }
            self.finish("kept")?;
            return Ok(self.summary());
        }
        if !matches!(
            (resuming, action),
            (true, "resume") | (false, "discard" | "undo")
        ) {
            return Err("Use resume for a pending restore, discard for the whole session or undo for a checkpoint.".into());
        }
        if Device::connect(setup)?.get("protect")?["on"] != false {
            return Err("Check Protect and turn it off before restoring a session.".into());
        }
        if !resuming {
            if (action == "undo") != preview["checkpoint"].is_string() {
                return Err(
                    "Undo needs a checkpoint preview. Discard needs a whole session preview."
                        .into(),
                );
            }
            self.data["operation"] = json!({"action":action,"checkpoint":preview["checkpoint"]});
        }
        self.data["state"] = json!("restoring");
        self.data["preview"] = Value::Null;
        store(&self.path, &self.data)?;
        let start = preview["start"]
            .as_u64()
            .ok_or("Missing checkpoint position.")? as usize;
        let changes = self.restore(setup, start, true)?;
        let pending = changes.as_array().unwrap().iter().any(|c| {
            c["unconfirmed"] == true
                || !matches!(
                    c["status"].as_str(),
                    Some("restored" | "already_restored" | "preserved" | "review")
                )
        });
        if pending {
            self.data["state"] = json!("blocked");
            store(&self.path, &self.data)?;
        } else if self.data["operation"]["action"] == "discard" {
            self.finish("discarded")?;
        } else {
            let id = self.data["operation"]["checkpoint"].clone();
            let marks = self.data["checkpoints"].as_array_mut().unwrap();
            if let Some(i) = marks.iter().position(|m| m["id"] == id) {
                marks.truncate(i + 1)
            }
            self.data["state"] = json!("open");
            self.data["operation"] = Value::Null;
            store(&self.path, &self.data)?;
        }
        let mut out = self.summary();
        out["changes"] = changes;
        Ok(out)
    }

    fn finish(&mut self, state: &str) -> Result<()> {
        self.data = json!({"format":1,"device":self.data["device"],"id":self.data["id"],"state":state,"entries":[],"checkpoints":[]});
        store(&self.path, &self.data)
    }

    fn restore(&mut self, setup: &Setup, start: usize, apply: bool) -> Result<Value> {
        let entries = self.data["entries"]
            .as_array()
            .ok_or("Missing session entries.")?;
        if start > entries.len() {
            return Err("Unknown starting point.".into());
        }
        let mut groups: Vec<(Value, Vec<usize>)> = Vec::new();
        for (i, e) in entries.iter().enumerate().skip(start) {
            if e["done"] == true {
                continue;
            }
            if let Some((previous, indices)) = groups
                .iter_mut()
                .rev()
                .find(|(p, _)| p["target"] == e["target"])
                && previous["after"].is_object()
                && e["after"].is_object()
                && let Some(combined) =
                    media::combine(previous, e).or_else(|| presets::combine(previous, e))
            {
                *previous = combined;
                indices.push(i);
                continue;
            }
            groups.push((e.clone(), vec![i]));
        }
        let mut results = Vec::new();
        let mut pending_links = std::collections::HashSet::new();
        let mut pending_titles = std::collections::HashMap::new();
        let mut d = None;
        for (mut entry, indices) in groups.into_iter().rev() {
            let last = *indices.last().ok_or("Missing entry.")?;
            // A previous checkpoint undo published a new revision of this very timeline.
            if entry["kind"] == "timeline" || entry["kind"] == "preset" {
                let mut expected = entry["after"].clone();
                for newer in self.data["entries"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .skip(last + 1)
                    .filter(|e| e["done"] == true)
                {
                    if newer["target"] != entry["target"]
                        || (newer["before"] != expected
                            && !(entry["kind"] == "preset"
                                && presets::combine(&entry, newer).is_some()))
                    {
                        continue;
                    }
                    if entry["kind"] == "timeline" && newer["result"]["revision"].is_u64() {
                        let next = newer["result"]["revision"].clone();
                        if newer["result"]["status"] == "restored"
                            || newer["after"]["revision"]
                                .as_u64()
                                .and_then(|n| n.checked_add(1))
                                == next.as_u64()
                        {
                            expected["revision"] = next.clone();
                            entry["resume_revision"] = next;
                        }
                    } else if entry["kind"] == "preset" {
                        entry["resume_result"] = newer["result"].clone();
                    }
                }
            }
            if apply {
                for i in &indices {
                    self.data["entries"][*i]["restoring"] = json!(true);
                }
                store(&self.path, &self.data)?;
            }
            let path = entry["path"].as_str().unwrap_or_default();
            let mut outcome = if entry["after"].is_null() {
                json!({"status":"review","unconfirmed":true,"reason":"No confirmed receipt. Inspect the device before repeating the original request."})
            } else if entry["kind"] == "effect" {
                json!({"status":"review","reason":entry["consequence"],"receipt":entry["after"]})
            } else if entry["kind"] == "reuse" {
                json!({"status":"preserved","receipt":entry["after"]})
            } else {
                let device = match &d {
                    Some(d) => d,
                    None => d.insert(Device::connect(setup)?),
                };
                let r = if media::handles(path) {
                    media::restore(device, &entry, apply)
                } else if presets::handles(path) {
                    if !apply
                        && entry["after"]["first"]
                            .as_str()
                            .is_some_and(|first| pending_links.contains(first))
                    {
                        entry["pending_links"] = json!(true);
                    }
                    if let Some(title) = entry["after"]["revision"]
                        .as_str()
                        .and_then(|saved| pending_titles.get(saved))
                    {
                        entry["pending_title"] = Value::clone(title);
                    }
                    presets::restore(device, &entry, apply)
                } else {
                    Err("Unknown session object.".into())
                };
                r.unwrap_or_else(|why| json!({"status":"error","reason":why}))
            };
            if apply {
                for i in &indices {
                    let e = &mut self.data["entries"][*i];
                    e["done"] = json!(
                        outcome["unconfirmed"] != true
                            && matches!(
                                outcome["status"].as_str(),
                                Some("restored" | "already_restored" | "review" | "preserved")
                            )
                    );
                    e["result"] = outcome.clone();
                }
                store(&self.path, &self.data)?;
            }
            if !apply
                && outcome["status"] == "ready"
                && let Some(first) = entry["link_preset"]["first"].as_str()
            {
                pending_links.insert(first.to_owned());
            }
            if !apply
                && outcome["status"] == "ready"
                && entry["kind"] == "rename"
                && let Some(id) = entry["request"]["id"].as_str()
            {
                pending_titles.insert(id.to_owned(), entry["before"]["value"].clone());
            }
            outcome["kind"] = entry["kind"].clone();
            outcome["target"] = entry["target"].clone();
            outcome["before"] = summary(&entry["before"]);
            outcome["after"] = summary(&entry["after"]);
            outcome["steps"] = json!(indices);
            results.push(outcome);
        }
        Ok(Value::Array(results))
    }
}

fn summary(input: &Value) -> Value {
    let mut out = json!({});
    for key in [
        "revision",
        "content",
        "version",
        "registry_revision",
        "id",
        "name",
        "scene",
        "scenes",
        "target",
        "asset",
        "mix",
        "sheet",
        "created",
        "source",
        "logical_id",
        "catalog_revision",
        "value",
    ] {
        if let Some(v) = input.get(key) {
            out[key] = v.clone()
        }
    }
    out
}

pub(crate) fn intent(path: &Path, mut entry: Value) -> Result<usize> {
    let mut state = load(path)?;
    if state["state"] != "open" {
        return Err("The session is no longer open.".into());
    }
    state["preview"] = Value::Null;
    let entries = state["entries"].as_array_mut().ok_or("Missing entries.")?;
    let index = entries.len();
    if index >= 512
        || serde_json::to_vec(entries)
            .map_err(|e| e.to_string())?
            .len()
            + entry.to_string().len()
            > MAX / 2
    {
        return Err("Finish this session before adding more changes.".into());
    }
    entry["index"] = json!(index);
    entries.push(entry);
    store(path, &state)?;
    Ok(index)
}

pub(crate) fn complete_export(path: &Path, index: usize, entry: Value, after: Value) -> Result<()> {
    let mut state = load(path)?;
    let saved = &mut state["entries"][index];
    if saved["index"] != index || saved["kind"] != "preset" {
        return Err("Unexpected export receipt.".into());
    }
    saved["request"] = entry["request"].clone();
    saved["target"] = entry["target"].clone();
    saved["after"] = after;
    store(path, &state)
}

pub(crate) fn receipt(path: &Path, index: usize, after: Value) -> Result<()> {
    let mut state = load(path)?;
    if state["entries"][index]["index"] != index {
        return Err("Unexpected session entry.".into());
    }
    state["entries"][index]["after"] = after;
    store(path, &state)
}

pub(crate) fn write(
    d: &Device,
    path: &str,
    body: &Value,
    send: impl FnOnce() -> Result<Value>,
) -> Result<Value> {
    let Some(file) = d.recording.as_ref() else {
        return send();
    };
    let entry = if media::handles(path) {
        media::capture(d, path, body)?
    } else if presets::handles(path) {
        presets::capture(d, path, body)?
    } else {
        return send();
    };

    let index = intent(file, entry.clone())?;
    let reply = send()?;
    let after=if media::handles(path){media::confirm(d,&entry,&reply)}else{presets::confirm(d,&entry,&reply)}
        .map_err(|why|format!("The device accepted this change but its receipt is unclear. Review the session before retrying. {why}"))?;
    receipt(file, index, after)?;
    Ok(reply)
}

pub(crate) fn reused(d: &Device, asset: &str, id: &str) -> Result<()> {
    if let Some(file) = &d.recording {
        let index = intent(
            file,
            json!({"kind":"reuse","target":format!("{asset}:{id}")}),
        )?;
        receipt(file, index, json!({"id":id,"created":false}))?;
    }
    Ok(())
}

pub(crate) fn timeline(d: &Device, args: &Value) -> Result<Value> {
    let source = args["source"]
        .as_str()
        .ok_or("Supply the song ID from find_song.")?;
    if source.is_empty()
        || !source
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    {
        return Err("Invalid song ID.".into());
    }
    let path = format!("media/songs/{source}/timeline");
    let Some(save) = args.get("save") else {
        return d.get(&path);
    };
    if d.recording.is_none() {
        return Err("Start a session before changing a timeline.".into());
    }
    if !save["expected"].is_u64() || !save["changes"].is_array() || !save["following"].is_boolean()
    {
        return Err("Send expected, changes and following from the reviewed timeline.".into());
    }
    d.put(&path, save)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Access, Tools};
    use std::sync::{Arc, Mutex};

    fn fixture(test: impl FnOnce(Setup, Arc<Mutex<Value>>)) {
        let dir = std::env::temp_dir().join(new_id().unwrap());
        let timeline = Arc::new(Mutex::new(
            json!({"revision":1,"following":true,"changes":[]}),
        ));
        let held = timeline.clone();
        let setup = Setup {
            direct: Some(Arc::new(move |method, path, body| {
                if path == "/api/v1/protect" {
                    return Ok((200, r#"{"on":false}"#.into()));
                }
                assert_eq!(path, "/api/v1/media/songs/song/timeline");
                let mut t = held.lock().unwrap();
                if method == "PUT" {
                    let b: Value = serde_json::from_str(&body.unwrap()).unwrap();
                    assert_eq!(b["expected"], t["revision"]);
                    *t = json!({"revision":t["revision"].as_u64().unwrap()+1,"following":b["following"],"changes":b["changes"]});
                }
                Ok((200, json!({"timeline":*t,"source":"song"}).to_string()))
            })),
            taste: dir.join("taste.md"),
            models: None,
        };
        test(setup, timeline);
        fs::remove_dir_all(dir).unwrap()
    }

    fn save(tools: &mut Tools, expected: u64, on: bool) -> Result<Value> {
        tools.call(
            "timeline",
            &json!({"source":"song","save":{"expected":expected,"changes":[],"following":on}}),
        )
    }

    #[test]
    fn changes_invalidate_reviews_and_checkpoint_undo_survives_reopening() {
        fixture(|setup, timeline| {
            let mut tools = Tools::for_assistant(Access::Play, setup.clone(), 1);
            tools.call("session", &json!({"action":"begin"})).unwrap();
            let first = tools.call("session", &json!({"action":"preview"})).unwrap();
            save(&mut tools, 1, false).unwrap();
            assert!(
                tools
                    .call(
                        "session",
                        &json!({"action":"discard","review":first["review"]})
                    )
                    .is_err()
            );
            let checkpoint = tools
                .call("session", &json!({"action":"checkpoint"}))
                .unwrap();
            drop(tools);
            let mut reopened = Tools::for_assistant(Access::Play, setup, 1);
            for rev in [2, 4] {
                save(&mut reopened, rev, true).unwrap();
                let preview = reopened
                    .call(
                        "session",
                        &json!({"action":"preview","checkpoint":checkpoint["checkpoint"]["id"]}),
                    )
                    .unwrap();
                let undo = reopened
                    .call(
                        "session",
                        &json!({"action":"undo","review":preview["review"]}),
                    )
                    .unwrap();
                assert_eq!(undo["state"], "open");
                assert_eq!(timeline.lock().unwrap()["following"], false);
            }
            let preview = reopened
                .call("session", &json!({"action":"preview"}))
                .unwrap();
            let done = reopened
                .call(
                    "session",
                    &json!({"action":"discard","review":preview["review"]}),
                )
                .unwrap();
            assert_eq!(done["state"], "discarded");
            assert_eq!(
                *timeline.lock().unwrap(),
                json!({"revision":7,"following":true,"changes":[]})
            );
        })
    }

    #[test]
    fn concurrent_edit_is_preserved_on_restart_and_keep_closes_the_conflict() {
        fixture(|setup, timeline| {
            let mut tools = Tools::for_assistant(Access::Play, setup.clone(), 2);
            tools.call("session", &json!({"action":"begin"})).unwrap();
            save(&mut tools, 1, false).unwrap();
            let review = tools.call("session", &json!({"action":"preview"})).unwrap();
            timeline.lock().unwrap()["revision"] = json!(3);
            let result = tools
                .call(
                    "session",
                    &json!({"action":"discard","review":review["review"]}),
                )
                .unwrap();
            assert_eq!(result["state"], "blocked");
            drop(tools);
            let mut tools = Tools::for_assistant(Access::Play, setup, 2);
            assert!(save(&mut tools, 3, true).is_err());
            let next = tools.call("session", &json!({"action":"preview"})).unwrap();
            assert_eq!(next["changes"][0]["status"], "conflict");
            tools
                .call("session", &json!({"action":"keep","review":next["review"]}))
                .unwrap();
            assert_eq!(timeline.lock().unwrap()["revision"], 3);
        })
    }

    #[test]
    fn permissions_lock_and_incomplete_entries_fail_safely() {
        fixture(|setup, _| {
            let mut create = Tools::for_assistant(Access::Create, setup.clone(), 3);
            let mut look = Tools::for_assistant(Access::Look, setup.clone(), 4);
            assert!(look.call("session", &json!({"action":"begin"})).is_err());
            create.call("session", &json!({"action":"begin"})).unwrap();
            assert!(save(&mut create, 1, false).is_err());
            assert!(
                create
                    .call("remember_taste", &json!({"note":"dry"}))
                    .is_err()
            );
            assert!(!setup.taste.exists());
            let file = location(&setup, "assistant-0000000000000003").unwrap();
            let lock = Session::open(&setup, "assistant-0000000000000003", false)
                .unwrap()
                .unwrap();
            assert!(create.call("session", &json!({"action":"begin"})).is_err());
            intent(&file, json!({"target":"unconfirmed","kind":"preset"})).unwrap();
            drop(lock);
            let review = create
                .call("session", &json!({"action":"preview"}))
                .unwrap();
            assert_eq!(review["changes"][0]["status"], "review");
            fs::write(&file, "{").unwrap();
            assert!(create.call("session", &json!({"action":"begin"})).is_err());
            assert_eq!(fs::read_to_string(file).unwrap(), "{");
        })
    }
}
