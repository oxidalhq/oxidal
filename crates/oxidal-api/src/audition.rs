// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.
//! A single device comparison. Renders are local and blind until explicitly revealed.
//! @see docs/ai-assistants.md
mod audio;
mod cache;
mod experiment;
mod library;
mod preferences;

use crate::{Shared, failure, media};
use axum::{
    Json,
    extract::{Path as Route, State},
    http::{StatusCode, header},
    response::{IntoResponse, Response},
};
use serde_json::{Value, json};
use std::{
    fs,
    path::{Path, PathBuf},
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, Ordering},
    },
};

type Result<T> = std::result::Result<T, String>;
const LABELS: [&str; 3] = ["A", "B", "C"];
const BUSY: &str = "An audition is rendering. Cancel it or wait for it to finish.";
#[derive(Default, Debug)]
pub(super) struct Audition {
    active: Mutex<Option<RenderJob>>,
}
#[derive(Debug)]
struct RenderJob {
    cancel: Arc<AtomicBool>,
    picker: Value,
}
fn io(e: std::io::Error) -> String {
    format!("Could not read or save the local comparison. {e}")
}
fn field<'a>(v: &'a Value, key: &str) -> Result<&'a str> {
    v[key]
        .as_str()
        .map(str::trim)
        .filter(|s| !s.is_empty() && s.len() <= 512 && !s.chars().any(char::is_control))
        .ok_or_else(|| format!("Enter a valid {key}."))
}
fn folder(shared: &Shared) -> PathBuf {
    shared.config.preset_dir.join("audition")
}
fn load(dir: &Path) -> Result<Value> {
    match fs::read(dir.join("comparison.json")) {
        Ok(bytes) => {
            let data: Value =
                serde_json::from_slice(&bytes).map_err(|_| "Unreadable audition state")?;
            if data["format"] != 1
                || !data["phrases"].is_array()
                || (!data["comparison"].is_null()
                    && data["comparison"]["sounds"].as_array().map(Vec::len) != Some(3))
            {
                return Err("Incomplete audition state".into());
            }
            Ok(data)
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            Ok(json!({"format":1,"phrases":[],"comparison":null}))
        }
        Err(e) => Err(io(e)),
    }
}
fn save(dir: &Path, data: &Value) -> Result<()> {
    fs::create_dir_all(dir).map_err(io)?;
    let bytes = serde_json::to_vec(data).map_err(|e| e.to_string())?;
    if bytes.len() > 2 * 1024 * 1024 {
        return Err("The comparison exceeds the storage limit.".into());
    }
    media::write_atomic(&dir.join("comparison.json"), &bytes).map_err(io)
}

fn stale(shared: &Shared, c: &Value, i: usize) -> bool {
    let sound = &c["sounds"][i];
    let take = &c["cache"][i];
    !cache::present(&folder(shared), take)
        || !library::current(shared, sound).unwrap_or(false)
        || !audio::fingerprint(shared, &c["passage"], sound).is_ok_and(|key| take["key"] == key)
}

fn view(shared: &Shared, data: &Value, mut index: Value) -> Result<Value> {
    let recordings = shared
        .media
        .as_ref()
        .map_err(ToString::to_string)?
        .list()
        .map_err(|_| "Cannot list the dry recordings.")?;
    index["recordings"] = json!(
        recordings
            .iter()
            .filter(|m| m.kind == media::MediaKind::Di)
            .filter_map(|m| m.renders.first().map(
                |r| json!({"id":m.id,"title":m.title,"seconds":r.frames as f64 / f64::from(r.rate)})
            ))
            .collect::<Vec<_>>()
    );
    preferences::show(&shared.config.preset_dir, &mut index)?;
    index["phrases"] = data["phrases"].clone();
    let c = &data["comparison"];
    index["comparison"] = Value::Null;
    if c.is_null() {
        return Ok(index);
    }
    let mut public = c.clone();
    let fields = public.as_object_mut().ok_or("Unreadable comparison")?;
    for key in ["sounds", "cache", "reuse", "keep_request", "queue"] {
        fields.remove(key);
    }
    if c["queue"].is_object() {
        public["experiment"] = experiment::report(c);
    }
    let mut outdated = Vec::new();
    let mut takes = Vec::new();
    let id = field(c, "id")?;
    if c["status"] == "ready" {
        for (i, label) in LABELS.iter().enumerate() {
            if c["kept"].is_null() && stale(shared, c, i) {
                outdated.push(label);
            }
            let mut take = json!({"label":label,"url":format!("/api/v1/audition/{id}/{label}")});
            if c["revealed"] == true {
                let sound = &c["sounds"][i];
                let details = library::describe(shared, sound).unwrap_or(Value::Null);
                for key in [
                    "name",
                    "revision",
                    "scene",
                    "scene_name",
                    "family",
                    "version",
                    "original",
                ] {
                    take[key] = sound[key].clone();
                }
                for key in [
                    "raw_lufs",
                    "gain_db",
                    "peak_dbfs",
                    "measurements",
                    "measured_at",
                    "method",
                    "reused",
                ] {
                    take[key] = c["cache"][i][key].clone();
                }
                take["scenes"] = details["scenes"].clone();
                take["details"] = details;
            }
            takes.push(take);
        }
    }
    public["stale"] = json!(outdated);
    public["takes"] = json!(takes);
    index["comparison"] = public;
    Ok(index)
}

fn shuffle(sounds: &mut [Value]) -> Result<()> {
    for n in (2..=sounds.len()).rev() {
        let mut byte = [0u8];
        loop {
            getrandom::getrandom(&mut byte).map_err(|_| "Cannot randomise the takes.")?;
            let i = usize::from(byte[0]);
            if i < 256 - 256 % n {
                sounds.swap(n - 1, i % n);
                break;
            }
        }
    }
    Ok(())
}

fn prepare(
    shared: &Shared,
    data: &mut Value,
    args: &Value,
    index: &Value,
    retry: bool,
) -> Result<()> {
    let old = &data["comparison"];
    if !retry && !old.is_null() {
        return Err("Discard the previous comparison first.".into());
    }
    let source = if retry { old } else { args };
    let p = &source["passage"];
    for key in [
        "recording",
        "guitar",
        "pickup",
        "tuning",
        "level",
        "passage",
    ] {
        field(p, key)?;
    }
    if !p["seconds"]
        .as_f64()
        .is_some_and(|n| (2.0..=20.0).contains(&n))
        || !p["start"].as_f64().is_some_and(|n| n >= 0.0)
    {
        return Err("Choose a passage lasting 2 to 20 seconds.".into());
    }
    let mut passage = json!({});
    for key in [
        "recording",
        "guitar",
        "pickup",
        "tuning",
        "level",
        "passage",
        "start",
        "seconds",
    ] {
        passage[key] = p[key].clone();
    }
    let checked = audio::inspect(shared, &passage)?;
    let input = source["sounds"]
        .as_array()
        .filter(|a| a.len() == 3)
        .ok_or("Choose an original and two alternatives.")?;
    let mut sounds = Vec::new();
    for (i, want) in input.iter().enumerate() {
        let mut found = index["sounds"]
            .as_array()
            .ok_or("No saved sounds.")?
            .iter()
            .find(|s| {
                (retry || want["revision"] == s["revision"])
                    && s["scene"] == want["scene"]
                    && (want["family"].is_null() || s["family"] == want["family"])
                    && (want["version"].is_null() || s["version"] == want["version"])
            })
            .ok_or("The chosen sound or scene has changed. Choose it again.")?
            .clone();
        if sounds
            .iter()
            .any(|s: &Value| s["revision"] == found["revision"] && s["scene"] == found["scene"])
        {
            return Err("Choose three distinct sounds.".into());
        }
        found["original"] = json!(if retry {
            want["original"] == true
        } else {
            i == 0
        });
        sounds.push(found);
    }
    shuffle(&mut sounds)?;
    let previous = old["cache"].clone();
    let phrases = data["phrases"]
        .as_array_mut()
        .ok_or("Cannot read passage labels.")?;
    phrases.retain(|v| v != &passage);
    phrases.insert(0, passage.clone());
    phrases.truncate(64);
    data["comparison"] = json!({"id":media::new_id(),"passage":passage,"input":checked,"sounds":sounds,"status":"rendering","progress":0,"cache":[],"reuse":previous,"revealed":false,"created_at":media::now_iso()});
    Ok(())
}

fn running(shared: &Shared, stop: &AtomicBool) -> Result<()> {
    if stop.load(Ordering::Acquire) {
        return Err("Cancelled".into());
    }
    if let Some(why) = shared.protect.refuse(false) {
        return Err(why.into());
    }
    Ok(())
}
fn process(shared: &Arc<Shared>, stop: &Arc<AtomicBool>) -> Result<()> {
    let dir = folder(shared);
    let c = load(&dir)?["comparison"].clone();
    let p = &c["passage"];
    experiment::available(shared, &c["queue"])?;
    shared.calibration.yield_survey.notify_waiters();
    let _slot = shared
        .calibration
        .command
        .try_lock()
        .map_err(|_| "Another measurement is active.")?;
    if shared.calibration.progress().running {
        return Err("Wait for Even out to finish.".into());
    }
    let _read = shared
        .library_access
        .try_read()
        .map_err(|_| "The library is busy.")?;
    let old = c["reuse"].as_array().map(Vec::as_slice).unwrap_or_default();
    let mut keys = Vec::new();
    for i in 0..3 {
        keys.push(audio::fingerprint(shared, p, &c["sounds"][i])?);
    }
    if c["queue"].is_object() && c["queue"]["keys"] != json!(keys) {
        return Err("Experiment sources changed.".into());
    }
    let needed: Vec<_> = old
        .iter()
        .filter(|item| keys.iter().any(|k| item["key"] == *k))
        .cloned()
        .collect();
    cache::prune(&dir, &needed)?;
    let mut takes = Vec::new();
    for (i, key) in keys.iter().enumerate() {
        running(shared, stop)?;
        experiment::available(shared, &c["queue"])?;
        let sound = &c["sounds"][i];
        let mut item = match cache::reused(&dir, &needed, key) {
            Some(mut v) => {
                v["reused"] = json!(true);
                v
            }
            None => {
                let mut render = audio::render(shared, p, sound, stop)?;
                running(shared, stop)?;
                if audio::fingerprint(shared, p, sound)? != *key {
                    return Err("The recording or rig changed during rendering.".into());
                }
                if c["queue"].is_object() {
                    experiment::limit_preview(&mut render, &c["input"])?;
                }
                experiment::available(shared, &c["queue"])?;
                cache::measure(&dir, key, render)?
            }
        };
        if !item["reused"].is_boolean() {
            item["reused"] = json!(false);
        }
        takes.push(item);
        if i == 2 {
            cache::match_levels(&mut takes)?;
        }
        let _guard = shared.audition.active.lock().map_err(|_| BUSY)?;
        running(shared, stop)?;
        let mut data = load(&dir)?;
        if data["comparison"]["id"] != c["id"] {
            return Err("The comparison changed.".into());
        }
        data["comparison"]["cache"] = json!(takes);
        data["comparison"]["progress"] = json!(i + 1);
        save(&dir, &data)?;
    }
    Ok(())
}

fn launch(shared: Arc<Shared>, stop: Arc<AtomicBool>, queue: Value) {
    tokio::spawn(async move {
        let owner = shared.clone();
        let halt = stop.clone();
        let mut job = tokio::task::spawn_blocking(move || process(&owner, &halt));
        let mut suspended = None;
        while !queue.is_null() && !job.is_finished() && !stop.load(Ordering::Acquire) {
            if let Err(reason) = experiment::available(&shared, &queue) {
                if !stop.swap(true, Ordering::AcqRel) {
                    suspended = Some(reason);
                }
                break;
            }
            tokio::time::sleep(std::time::Duration::from_millis(50)).await;
        }
        let outcome = (&mut job)
            .await
            .unwrap_or_else(|_| Err("The rendering worker stopped.".into()));
        // A short render can finish between polls as playback starts or time runs out.
        if outcome.is_ok() && !stop.load(Ordering::Acquire) {
            suspended = experiment::available(&shared, &queue).err();
        }
        let Ok(mut active) = shared.audition.active.lock() else {
            return;
        };
        let dir = folder(&shared);
        if let Ok(mut data) = load(&dir) {
            let c = &mut data["comparison"];
            c.as_object_mut().unwrap().remove("reuse");
            if let Some(reason) = suspended {
                c["status"] = "failed".into();
                c["error"] = reason.into();
            } else if stop.load(Ordering::Acquire) {
                c["status"] = json!("cancelled");
                c["cache"] = json!([]);
                c["progress"] = json!(0);
                let _ = cache::prune(&dir, &[]);
            } else if let Err(why) = outcome {
                c["status"] = json!("failed");
                c["error"] = json!(why);
            } else {
                c["status"] = json!("ready");
            }
            let _ = save(&dir, &data);
        }
        *active = None;
    });
}

// Keep disk changes and transport decisions in one order. Never hold this mutex while rendering.
fn command(shared: Arc<Shared>, args: Value) -> Result<Value> {
    let action = field(&args, "action")?;
    let dir = folder(&shared);
    let mut active = shared.audition.active.lock().map_err(|_| BUSY)?;
    let mut data = load(&dir)?;
    if active.is_none() && data["comparison"]["status"] == "rendering" {
        let c = &mut data["comparison"];
        c["status"] = json!("failed");
        c["error"] = json!("Interrupted. Prepare again to use completed takes.");
        c.as_object_mut().unwrap().remove("reuse");
        save(&dir, &data)?;
    }
    let c = &data["comparison"];
    if !matches!(
        action,
        "status" | "start" | "coach" | "experiment" | "correct" | "forget" | "reset" | "inspect"
    ) && (c.is_null() || c["id"] != args["id"])
    {
        return Err("The comparison changed. Refresh before continuing.".into());
    }
    if action == "coach" {
        if active.is_some() {
            return Err(BUSY.into());
        }
        return audio::coach(&shared, &args);
    }
    if action == "cancel" {
        active
            .as_ref()
            .ok_or("There is no render to cancel.")?
            .cancel
            .store(true, Ordering::Release);
    } else if action != "status" && action != "inspect" {
        if active.is_some() {
            return Err(BUSY.into());
        }
        if let Some(why) = shared.protect.refuse(false) {
            return Err(why.into());
        }
    }
    if action == "inspect" {
        if active.is_some() {
            return Err(BUSY.into());
        }
        return audio::inspect(&shared, &args["passage"]);
    }
    let index = if let Some(job) = active.as_ref() {
        job.picker.clone()
    } else {
        library::catalogue(&shared)?
    };
    match action {
        "status" | "cancel" => {}
        "start" | "retry" | "experiment" | "resume" | "next" => {
            if action == "retry" && !c["queue"].is_null() {
                return Err("Resume the experiment or discard it first.".into());
            }
            if action == "retry" && !c["kept"].is_null() {
                return Err("Discard the kept comparison first.".into());
            }
            if matches!(action, "start" | "retry") {
                prepare(&shared, &mut data, &args, &index, action == "retry")?;
            } else {
                experiment::begin(&shared, &mut data, &args, &index, action)?;
            }
            // While rendering, polls must not launch a second plug-in discovery.
            let picker = json!({"sounds":index["sounds"],"gear":[]});
            save(&dir, &data)?;
            let stop = Arc::new(AtomicBool::new(false));
            *active = Some(RenderJob {
                cancel: stop.clone(),
                picker,
            });
            launch(shared.clone(), stop, data["comparison"]["queue"].clone());
        }
        "discard" => {
            data["comparison"] = Value::Null;
            save(&dir, &data)?;
            cache::prune(&dir, &[])?;
        }
        "correct" | "forget" | "reset" | "save_preference" => {
            preferences::update(&shared.config.preset_dir, action, &args, c)?;
        }
        "vote" | "reveal" | "keep" => {
            if c["status"] != "ready"
                || !c["kept"].is_null()
                || (0..3).any(|i| stale(&shared, c, i))
            {
                return Err("Prepare the current sounds again before continuing.".into());
            }
            let c = &mut data["comparison"];
            if action == "vote" {
                let label = field(&args, "label")?;
                if c["revealed"] == true
                    || (!LABELS.contains(&label) && !matches!(label, "Tie" | "None"))
                {
                    return Err("Choose A, B, C, Tie or None before revealing.".into());
                }
                c["vote"] = json!(label);
            } else if action == "reveal" {
                c["revealed"] = json!(true);
            } else {
                if c["revealed"] != true {
                    return Err("Reveal the sounds before saving.".into());
                }
                let i = LABELS
                    .iter()
                    .position(|label| args["label"] == *label)
                    .ok_or("Choose a take.")?;
                let name = field(&args, "name")?;
                let scenes: Vec<String> =
                    serde_json::from_value(args.get("scenes").cloned().unwrap_or(json!([])))
                        .map_err(|_| "Choose saved scene IDs.")?;
                if name.len() > 120 {
                    return Err("Choose a name with up to 120 bytes.".into());
                }
                if !scenes.is_empty() {
                    let source = library::describe(&shared, &c["sounds"][i])?;
                    let valid = source["scenes"]
                        .as_array()
                        .ok_or("No scenes in this sound.")?;
                    for (n, scene) in scenes.iter().enumerate() {
                        if scenes[..n].contains(scene)
                            || !valid.iter().any(|s| s["id"] == scene.as_str())
                        {
                            return Err("Choose distinct scenes from this sound.".into());
                        }
                    }
                }
                let request = json!({"label":args["label"],"name":name,"scenes":scenes});
                if !c["keep_request"].is_null() && c["keep_request"] != request {
                    return Err("Retry the same Mine copy or discard this comparison.".into());
                }
                c["keep_request"] = request;
                save(&dir, &data)?;
                let c = &mut data["comparison"];
                c["kept"] =
                    library::keep(&shared, &c["sounds"][i], name, &scenes, field(c, "id")?)?;
            }
            save(&dir, &data)?;
            if action == "keep" {
                cache::prune(&dir, &[])?;
            }
        }
        _ => return Err("Unknown audition action.".into()),
    }
    view(&shared, &data, index)
}

async fn answer(shared: Arc<Shared>, args: Value) -> Response {
    match tokio::task::spawn_blocking(move || command(shared, args)).await {
        Ok(Ok(value)) => Json(value).into_response(),
        Ok(Err(why)) => failure(StatusCode::CONFLICT, &why),
        Err(_) => failure(
            StatusCode::INTERNAL_SERVER_ERROR,
            "The audition could not finish.",
        ),
    }
}
pub(super) async fn get(State(shared): State<Arc<Shared>>) -> Response {
    answer(shared, json!({"action":"status"})).await
}
pub(super) async fn post(State(shared): State<Arc<Shared>>, Json(args): Json<Value>) -> Response {
    answer(shared, args).await
}
pub(super) async fn preview(
    State(shared): State<Arc<Shared>>,
    Route((id, label)): Route<(String, String)>,
) -> Response {
    let reply = tokio::task::spawn_blocking(move || -> Result<Vec<u8>> {
        let _guard = shared.audition.active.lock().map_err(|_| BUSY)?;
        let dir = folder(&shared);
        let data = load(&dir)?;
        let c = &data["comparison"];
        let i = LABELS
            .iter()
            .position(|l| *l == label)
            .ok_or("Unknown take.")?;
        if c["id"] != id || c["status"] != "ready" || !c["kept"].is_null() || stale(&shared, c, i) {
            return Err("Preview unavailable. Prepare the sounds again.".into());
        }
        cache::wav(&dir, &c["cache"][i])
    })
    .await;
    match reply {
        Ok(Ok(wav)) => (
            [
                (header::CONTENT_TYPE, "audio/wav"),
                (header::CACHE_CONTROL, "no-store"),
            ],
            wav,
        )
            .into_response(),
        _ => failure(
            StatusCode::NOT_FOUND,
            "This preview is unavailable. Prepare the sounds again.",
        ),
    }
}
