// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Saving a library from one unit and loading it on another over HTTP.
use axum::{
    Router,
    body::{Body, to_bytes},
    http::{Request, StatusCode},
    response::Response,
};
use oxidal_api::{Config, router};
use serde_json::{Value, json};
use std::{
    fs,
    path::PathBuf,
    sync::atomic::{AtomicUsize, Ordering},
    time::Duration,
};
use tower::ServiceExt;

const PRESET: &[u8] =
    include_bytes!("../../oxidal-presets/tests/fixtures/authored-current.t3kpreset");
const NAM: &[u8] = br#"{"architecture":"Linear","weights":[1]}"#;
const MOST: usize = 64 * 1024 * 1024;

struct Unit(PathBuf);

impl Unit {
    fn new() -> Self {
        static NEXT: AtomicUsize = AtomicUsize::new(0);
        Self(std::env::temp_dir().join(format!(
            "oxidal-restore-http-{}-{}",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        )))
    }
    fn start(&self) -> Router {
        fs::create_dir_all(self.0.join("presets")).unwrap();
        router(Config {
            debug_socket: None,
            device_socket: None,
            graph_worker: None,
            rig_worker: None,
            audio_worker: None,
            native_worker: None,
            shutdown: None,
            simulator: true,
            mapping_path: self.0.join("mappings.json"),
            preset_dir: self.0.join("presets"),
            media_dir: Some(self.0.join("media")),
            ui_dir: self.0.join("ui"),
        })
        .unwrap()
    }
}
impl Drop for Unit {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

async fn send(app: &Router, method: &str, path: &str, kind: &str, body: Vec<u8>) -> Response {
    let request = Request::builder()
        .method(method)
        .uri(format!("/api/v1{path}"))
        .header("host", "127.0.0.1")
        .header("content-type", kind)
        .body(Body::from(body))
        .unwrap();
    app.clone().oneshot(request).await.unwrap()
}
async fn bytes(response: Response, status: StatusCode) -> Vec<u8> {
    let actual = response.status();
    let body = to_bytes(response.into_body(), MOST).await.unwrap().to_vec();
    assert_eq!(actual, status, "{}", String::from_utf8_lossy(&body));
    body
}
async fn value(response: Response, status: StatusCode) -> Value {
    serde_json::from_slice(&bytes(response, status).await).unwrap()
}
async fn get(app: &Router, path: &str) -> Value {
    let response = send(app, "GET", path, "application/json", vec![]).await;
    value(response, StatusCode::OK).await
}
async fn post(app: &Router, path: &str, body: Value, status: StatusCode) -> Value {
    let body = body.to_string().into_bytes();
    value(
        send(app, "POST", path, "application/json", body).await,
        status,
    )
    .await
}
async fn piece(app: &Router, id: &str, offset: usize, body: &[u8]) -> Response {
    let path = format!("/restore/{id}?offset={offset}");
    send(app, "PUT", &path, "application/octet-stream", body.to_vec()).await
}

async fn fill(app: &Router) {
    let kind = "application/octet-stream";
    let made = send(app, "POST", "/presets", kind, PRESET.to_vec()).await;
    assert!(made.status().is_success());
    let made = send(
        app,
        "POST",
        "/models/local?name=Amp.nam",
        kind,
        NAM.to_vec(),
    )
    .await;
    assert_eq!(made.status(), StatusCode::CREATED);
    let sheet = json!({
        "expected":"", "title":"Harbour", "format":"chordpro", "source":"{title: Harbour}\n[Am]La"
    });
    post(app, "/media/sheets", sheet, StatusCode::CREATED).await;
}

async fn download(app: &Router, recordings: bool) -> Vec<u8> {
    let path = format!("/backup/library?recordings={recordings}");
    let response = send(app, "GET", &path, "application/json", vec![]).await;
    let length: usize = response.headers()["content-length"]
        .to_str()
        .unwrap()
        .parse()
        .unwrap();
    let body = bytes(response, StatusCode::OK).await;
    assert_eq!(body.len(), length);
    body
}

async fn open(app: &Router, size: usize) -> String {
    let request = json!({"name":"oxidal-backup.tar","bytes":size});
    let state = post(app, "/restore", request, StatusCode::CREATED).await;
    state["id"].as_str().unwrap().to_owned()
}

async fn wait(app: &Router, phase: &str) -> Value {
    let mut last = Value::Null;
    for _ in 0..600 {
        last = get(app, "/restore").await["restore"].clone();
        if last["phase"] == phase {
            return last;
        }
        assert_ne!(last["phase"], "refused", "{last}");
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    panic!("the load never became {phase}: {last}");
}

#[tokio::test]
async fn a_library_moves_to_an_empty_unit_in_pieces() {
    let (old, new) = (Unit::new(), Unit::new());
    let (from, to) = (old.start(), new.start());
    fill(&from).await;
    let sizes = get(&from, "/backup/sizes").await;
    assert_eq!(sizes["recordings"], 0);
    let backup = download(&from, true).await;
    let id = open(&to, backup.len()).await;
    let half = backup.len() / 2;
    value(piece(&to, &id, 0, &backup[..half]).await, StatusCode::OK).await;
    // A repeated piece is refused with the place to continue from.
    let again = value(
        piece(&to, &id, 0, &backup[..half]).await,
        StatusCode::CONFLICT,
    )
    .await;
    assert_eq!(again["received"], half);
    // Choosing the same file again continues the same load.
    let request = json!({"name":"oxidal-backup.tar","bytes":backup.len()});
    let same = post(&to, "/restore", request, StatusCode::OK).await;
    assert_eq!(same["id"], id.as_str());
    value(piece(&to, &id, half, &backup[half..]).await, StatusCode::OK).await;
    let ready = wait(&to, "ready").await;
    assert_eq!(ready["review"]["problem_count"], 0);
    assert!(
        get(&to, "/presets").await["presets"]
            .as_array()
            .unwrap()
            .is_empty()
    );
    let apply = format!("/restore/{id}/apply");
    post(&to, &apply, Value::Null, StatusCode::ACCEPTED).await;
    wait(&to, "done").await;
    assert_eq!(get(&from, "/presets").await, get(&to, "/presets").await);
    let sheets = get(&to, "/media/sheets").await;
    assert_eq!(sheets["sheets"][0]["title"], "Harbour");
    let status = get(&to, "/restore").await;
    assert_eq!(status["unfinished"], false);
}

#[tokio::test]
async fn cancelling_or_a_damaged_file_leaves_the_unit_as_it_was() {
    let (old, new) = (Unit::new(), Unit::new());
    let (from, to) = (old.start(), new.start());
    fill(&from).await;
    let mut backup = download(&from, false).await;
    let id = open(&to, backup.len()).await;
    piece(&to, &id, 0, &backup[..1000]).await;
    let other = json!({"name":"other.tar","bytes":5});
    post(&to, "/restore", other, StatusCode::CONFLICT).await;
    let gone = send(&to, "DELETE", "/restore", "application/json", vec![]).await;
    assert_eq!(gone.status(), StatusCode::NO_CONTENT);
    let late = piece(&to, &id, 1000, &backup[1000..]).await;
    assert_eq!(late.status(), StatusCode::NOT_FOUND);
    // One changed byte inside the preset.
    let place = backup
        .windows(PRESET.len())
        .position(|part| part == PRESET)
        .unwrap();
    backup[place + 10] ^= 1;
    let id = open(&to, backup.len()).await;
    piece(&to, &id, 0, &backup).await;
    let mut state = Value::Null;
    for _ in 0..600 {
        state = get(&to, "/restore").await["restore"].clone();
        if state["phase"] == "refused" {
            break;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    assert!(
        state["reason"].as_str().unwrap().contains("damaged"),
        "{state}"
    );
    assert!(
        get(&to, "/presets").await["presets"]
            .as_array()
            .unwrap()
            .is_empty()
    );
    assert!(!new.0.join("presets/.restore").exists());
}

#[tokio::test]
async fn one_capture_downloads_exactly_as_it_was_added() {
    let unit = Unit::new();
    let app = unit.start();
    fill(&app).await;
    let page = get(&app, "/models/local").await;
    let path = format!(
        "/models/local/{}/download",
        page["data"][0]["id"].as_str().unwrap()
    );
    let response = send(&app, "GET", &path, "application/json", vec![]).await;
    assert_eq!(
        response.headers()["content-disposition"],
        "attachment; filename=\"Amp.nam\""
    );
    assert_eq!(bytes(response, StatusCode::OK).await, NAM);
    let missing = format!("/models/local/{}/download", "0".repeat(64));
    let missing = send(&app, "GET", &missing, "application/json", vec![]).await;
    assert_eq!(missing.status(), StatusCode::NOT_FOUND);
    let gone = format!("/backup/preset/{}", "0".repeat(64));
    let gone = send(&app, "GET", &gone, "application/json", vec![]).await;
    assert_eq!(gone.status(), StatusCode::NOT_FOUND);
}

/// Saves a preset through the API whose TONE3000 file comes from the library.
async fn build(app: &Router) -> String {
    let native = get(app, "/presets/rig-sources").await[0].clone();
    let profile = get(app, "/presets/rigs").await["native_profile"].clone();
    let mut edges = Vec::new();
    for port in 0..2 {
        edges.push(json!({"from":{"node":"in","port":port},"to":{"node":"tone","port":port}}));
        edges.push(json!({"from":{"node":"tone","port":port},"to":{"node":"out","port":port}}));
    }
    let manifest = json!({
        "format": "oxidal.preset", "formatVersion": 1,
        "id": "21915afb-b95b-4b74-a88c-537f06d3594a", "name": "Harbour lead",
        "tone3000": {"instances":[{"id":"native","preset":"payload","profile":profile}]},
        "oxidal": {
            "graph": {
                "nodes": [
                    {"id":"in","kind":"input","audioInputs":0,"audioOutputs":2},
                    {"id":"tone","kind":"tone3000","audioInputs":2,"audioOutputs":2,
                        "instance":"native","bypassed":false},
                    {"id":"out","kind":"output","audioInputs":2,"audioOutputs":0}
                ],
                "edges": edges
            },
            "lv2": [], "recall": {"tails":"cut"}
        },
        "resources": [{"id":"payload","path":"native/lead.t3kpreset","kind":"tone3000-preset",
            "sha256":native["preset"]["sha256"],"bytes":PRESET.len()}],
        "extensions": {}, "requiredExtensions": []
    });
    let body = json!({
        "manifest_json": manifest.to_string(), "resources": {"payload": native["source"]}
    });
    let saved = post(app, "/presets/rigs", body, StatusCode::OK).await;
    saved["revision"].as_str().unwrap().to_owned()
}

#[tokio::test]
async fn one_saved_preset_moves_with_its_tones_and_its_name() {
    let (old, new) = (Unit::new(), Unit::new());
    let (from, to) = (old.start(), new.start());
    fill(&from).await;
    let revision = build(&from).await;
    let catalog = get(&from, "/presets/catalog").await;
    let rename = json!({
        "expected_revision": catalog["revision"], "entry_kind": "rig", "id": revision,
        "action": {"kind":"rename","name":"Encore lead"}
    });
    post(&from, "/presets/catalog", rename, StatusCode::OK).await;
    let path = format!("/backup/preset/{revision}");
    let response = send(&from, "GET", &path, "application/json", vec![]).await;
    let name = response.headers()["content-disposition"].to_str().unwrap();
    assert!(name.contains("Encore-lead.tar"), "{name}");
    let file = bytes(response, StatusCode::OK).await;

    let id = open(&to, file.len()).await;
    piece(&to, &id, 0, &file).await;
    let ready = wait(&to, "ready").await;
    assert_eq!(ready["review"]["problem_count"], 0);
    let apply = format!("/restore/{id}/apply");
    post(&to, &apply, Value::Null, StatusCode::ACCEPTED).await;
    wait(&to, "done").await;

    // Only this preset arrived, whole: the imported original it was built
    // from stays behind, and its tones still open.
    assert_eq!(get(&to, "/presets").await["presets"], json!([]));
    assert_eq!(get(&to, "/models/local").await["data"], json!([]));
    for part in ["", "/blocks"] {
        let path = format!("/presets/rigs/{revision}{part}");
        assert_eq!(get(&from, &path).await, get(&to, &path).await);
    }
    let named = get(&to, "/presets/catalog").await;
    let items = named["items"].as_array().unwrap();
    let item = items.iter().find(|item| item["id"] == revision).unwrap();
    assert_eq!(item["name"], "Encore lead");
    // The new unit can save the same file again.
    let again = send(&to, "GET", &path, "application/json", vec![]).await;
    assert_eq!(bytes(again, StatusCode::OK).await.len(), file.len());
}

#[tokio::test]
async fn protect_stops_a_load_but_not_a_download() {
    let unit = Unit::new();
    let app = unit.start();
    post(&app, "/protect", json!({"on":true}), StatusCode::OK).await;
    download(&app, false).await;
    let request = json!({"name":"oxidal-backup.tar","bytes":5});
    post(&app, "/restore", request, StatusCode::LOCKED).await;
}
