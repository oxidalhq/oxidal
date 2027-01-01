// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

use oxidal_api::{Config, router};
use serde_json::{Value, json};
use std::{
    path::PathBuf,
    sync::atomic::{AtomicUsize, Ordering},
};
static NEXT: AtomicUsize = AtomicUsize::new(0);

/// Removes a test's own folder. The daemon was only told to stop, so it may
/// still write one last file while the folder is being emptied.
fn remove_folder(path: impl AsRef<std::path::Path>) {
    let mut tries = 0;
    while let Err(error) = std::fs::remove_dir_all(&path) {
        tries += 1;
        assert!(tries < 100, "{}: {error}", path.as_ref().display());
        std::thread::sleep(std::time::Duration::from_millis(20));
    }
}

#[tokio::test]
async fn interrupted_library_removal_recovers_before_router_start_and_corruption_blocks_startup() {
    use oxidal_presets::{LibraryKind, RemovalReferences, RemovalRequest, RemovalStore, Store};
    let root = std::env::temp_dir().join(format!(
        "oxidal-startup-removal-{}-{}",
        std::process::id(),
        NEXT.fetch_add(1, Ordering::Relaxed)
    ));
    let bytes = include_bytes!("../../oxidal-presets/tests/fixtures/authored-current.t3kpreset");
    let id = Store::new(root.clone()).import(bytes).unwrap().sha256;
    let removal = RemovalStore::new(root.clone());
    let preview = removal
        .preview(LibraryKind::Original, &id, &RemovalReferences::default())
        .unwrap();
    let pending = removal
        .begin(
            &RemovalRequest {
                entry_kind: LibraryKind::Original,
                id: id.clone(),
                expected_preview: preview.token,
                delete_models: false,
            },
            &RemovalReferences::default(),
        )
        .unwrap();
    std::mem::forget(pending);
    assert!(!root.join(format!("{id}.t3kpreset")).exists());
    let config = Config {
        debug_socket: None,
        device_socket: None,
        graph_worker: None,
        rig_worker: None,
        audio_worker: None,
        native_worker: None,
        shutdown: None,
        simulator: false,
        mapping_path: root.join("mapping.json"),
        preset_dir: root.clone(),
        media_dir: None,
        ui_dir: root.join("ui"),
    };
    assert!(router(config.clone()).is_ok());
    assert_eq!(
        std::fs::read(root.join(format!("{id}.t3kpreset"))).unwrap(),
        bytes
    );
    let corrupt = root.join(".remove-corrupt");
    std::fs::create_dir(&corrupt).unwrap();
    std::fs::write(corrupt.join("intent.json"), b"invalid journal").unwrap();
    let error = router(config).err().unwrap();
    assert!(error.contains("Cannot recover interrupted preset removal"));
    assert!(corrupt.join("intent.json").exists());
    assert!(root.join(format!("{id}.t3kpreset")).exists());
    remove_folder(root);
}

async fn start(simulator: bool) -> (String, tokio::task::JoinHandle<()>, PathBuf) {
    start_with(simulator, false).await
}

/// With `media`, the store lives beside the presets at `<mapping>.media`.
async fn start_with(
    simulator: bool,
    media: bool,
) -> (String, tokio::task::JoinHandle<()>, PathBuf) {
    let path = std::env::temp_dir().join(format!(
        "oxidal-test-{}-{}.json",
        std::process::id(),
        NEXT.fetch_add(1, Ordering::Relaxed)
    ));
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}/api/v1", listener.local_addr().unwrap());
    let app = router(Config {
        debug_socket: None,
        device_socket: None,
        graph_worker: None,
        rig_worker: None,
        audio_worker: None,
        native_worker: None,
        shutdown: None,
        simulator,
        mapping_path: path.clone(),
        preset_dir: path.with_extension("presets"),
        media_dir: media.then(|| path.with_extension("media")),
        ui_dir: PathBuf::from("nonexistent"),
    })
    .unwrap();
    let task = tokio::spawn(async move {
        axum::serve(listener, app).await.unwrap();
    });
    (url, task, path)
}

#[tokio::test]
async fn startup_rejects_stale_capture_and_protect_without_replacing_the_choice() {
    let (url, task, mapping) = start(true).await;
    let client = reqwest::Client::new();
    let initial: Value = client
        .get(format!("{url}/startup"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(initial["policy"], "off");
    let audio: Value = client
        .get(format!("{url}/audio"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    // Even a matching cursor cannot capture a stopped (unreviewed) sound.
    let response = client.post(format!("{url}/startup")).json(&json!({"follow":false,"expected":initial,"capture":{"owner":"native","session":audio["session"],"revision":audio["revision"]}})).send().await.unwrap();
    assert_eq!(response.status(), 409);
    let stale = json!({"policy":"pinned","target":{"kind":"rig","id":"a".repeat(64)},"error":null});
    assert_eq!(
        client
            .post(format!("{url}/startup"))
            .json(&json!({"follow":false,"expected":stale}))
            .send()
            .await
            .unwrap()
            .status(),
        409
    );
    assert_eq!(
        client
            .post(format!("{url}/protect"))
            .json(&json!({"on":true}))
            .send()
            .await
            .unwrap()
            .status(),
        200
    );
    assert_eq!(
        client
            .post(format!("{url}/startup"))
            .json(&json!({"follow":true,"expected":initial}))
            .send()
            .await
            .unwrap()
            .status(),
        423
    );
    let after: Value = client
        .get(format!("{url}/startup"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(after, initial);
    task.abort();
    let _ = std::fs::remove_dir_all(mapping.with_extension("presets"));
}

#[tokio::test]
async fn scene_draft_is_shared_by_every_client_until_cleared() {
    let (url, task, mapping) = start(true).await;
    let client = reqwest::Client::new();
    let empty: Value = client
        .get(format!("{url}/scene-draft"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(empty, json!({"revision": 0, "draft": null}));
    let draft = json!({"session": "s1", "gains": {"a": [{"node": "m", "port": 1, "value": 0.5}]},
        "added": [{"id": "new", "name": "Lead", "gains": []}]});
    let put = client
        .put(format!("{url}/scene-draft"))
        .json(&json!({"draft": draft}))
        .send()
        .await
        .unwrap();
    assert!(put.status().is_success());
    // Another client reads the same draft.
    let seen: Value = reqwest::get(format!("{url}/scene-draft"))
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(seen["revision"], 1);
    assert_eq!(seen["draft"], draft);
    let bad = client.put(format!("{url}/scene-draft"))
        .json(&json!({"draft": {"session": "s1", "gains": {"a": [{"node": "m", "port": 1, "value": 99.0}]}}}))
        .send().await.unwrap();
    assert_eq!(bad.status(), 422);
    let cleared: Value = client
        .put(format!("{url}/scene-draft"))
        .json(&json!({"draft": null}))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(cleared, json!({"revision": 2, "draft": null}));
    task.abort();
    let _ = std::fs::remove_file(&mapping);
    let _ = std::fs::remove_dir_all(mapping.with_extension("presets"));
}

#[tokio::test]
async fn scene_bypass_draft_requires_the_current_revision_and_rejects_duplicates() {
    let (url, task, mapping) = start(true).await;
    let client = reqwest::Client::new();
    let endpoint = format!("{url}/scene-draft");
    let draft = json!({
        "session": "s1",
        "gains": {},
        "bypass": { "a": [{"node": "capture", "value": true}] },
        "added": [{"id": "new", "name": "Lead", "gains": [],
                   "bypass": [{"node": "capture", "value": false}]}]
    });
    assert_eq!(
        client
            .put(&endpoint)
            .json(&json!({"draft": draft}))
            .send()
            .await
            .unwrap()
            .status(),
        409
    );
    let stored = client
        .put(&endpoint)
        .json(&json!({"expected_revision": 0, "draft": draft}))
        .send()
        .await
        .unwrap();
    assert_eq!(stored.status(), 200);
    assert_eq!(
        stored.json::<Value>().await.unwrap(),
        json!({"revision": 1, "draft": draft})
    );
    let mut duplicates = draft.clone();
    duplicates["bypass"]["a"] = json!([
        {"node": "capture", "value": true},
        {"node": "capture", "value": false}
    ]);
    assert_eq!(
        client
            .put(&endpoint)
            .json(&json!({"expected_revision": 1, "draft": duplicates}))
            .send()
            .await
            .unwrap()
            .status(),
        422
    );
    for stale_clear in [
        json!({"draft": null}),
        json!({"expected_revision": 0, "draft": null}),
    ] {
        assert_eq!(
            client
                .put(&endpoint)
                .json(&stale_clear)
                .send()
                .await
                .unwrap()
                .status(),
            409
        );
    }
    let seen: Value = client
        .get(&endpoint)
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(seen, json!({"revision": 1, "draft": draft}));
    let cleared = client
        .put(&endpoint)
        .json(&json!({"expected_revision": 1, "draft": null}))
        .send()
        .await
        .unwrap();
    assert_eq!(cleared.status(), 200);
    assert_eq!(
        cleared.json::<Value>().await.unwrap(),
        json!({"revision": 2, "draft": null})
    );
    task.abort();
    let _ = std::fs::remove_dir_all(mapping.with_extension("presets"));
}

#[tokio::test]
async fn midi_map_starts_disabled_and_is_never_cached() {
    let (url, task, mapping) = start(true).await;
    let response = reqwest::get(format!("{url}/midi/map")).await.unwrap();
    assert!(response.status().is_success());
    assert_eq!(
        response
            .headers()
            .get("cache-control")
            .and_then(|value| value.to_str().ok()),
        Some("no-store")
    );
    let map: Value = response.json().await.unwrap();
    assert_eq!(map["input"], Value::Null);
    assert_eq!(map["channel"], 1);
    assert_eq!(map["entries"], json!([]));
    assert_eq!(map["revision"].as_str().unwrap().len(), 64);
    task.abort();
    let _ = std::fs::remove_file(&mapping);
    let _ = std::fs::remove_dir_all(mapping.with_extension("presets"));
}

#[tokio::test]
async fn midi_map_import_is_revision_bound_and_strictly_validated() {
    let (url, task, mapping) = start(true).await;
    let client = reqwest::Client::new();
    let initial: Value = client
        .get(format!("{url}/midi/map"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let entry = "a".repeat(64);
    let update = json!({
        "expected_revision": initial["revision"],
        "input": "hw:Controller,0,0",
        "channel": 2,
        "entries": [{
            "entry": {"kind": "rig", "id": entry},
            "bindings": [{"scene": "lead", "program": 4, "controller": null}],
            "branch_bindings": [],
            "parameter_bindings": []
        }]
    });
    let response = client
        .post(format!("{url}/midi/map"))
        .json(&update)
        .send()
        .await
        .unwrap();
    assert_eq!(response.status(), 200);
    let imported: Value = response.json().await.unwrap();
    assert_eq!(imported["input"], "hw:Controller,0,0");
    assert_eq!(imported["entries"][0]["bindings"][0]["program"], 4);

    let stale = client
        .post(format!("{url}/midi/map"))
        .json(&update)
        .send()
        .await
        .unwrap();
    assert_eq!(stale.status(), 409);
    let invalid = client
        .post(format!("{url}/midi/map"))
        .json(&json!({
            "expected_revision": imported["revision"],
            "input": "not-an-alsa-device",
            "channel": 2,
            "entries": []
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(invalid.status(), 422);
    let invalid_template = client
        .post(format!("{url}/midi/map"))
        .json(&json!({
            "expected_revision": imported["revision"],
            "input": null,
            "channel": 1,
            "template": {"scene_buttons": 8, "first_controller": 28},
            "entries": []
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(invalid_template.status(), 422);
    let wrong_template_target = client
        .post(format!("{url}/midi/template"))
        .json(&json!({
            "expected_revision": imported["revision"],
            "entry": {"kind": "owned", "id": entry}
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(wrong_template_target.status(), 422);
    task.abort();
    let _ = std::fs::remove_file(&mapping);
    let _ = std::fs::remove_dir_all(mapping.with_extension("presets"));
}

#[tokio::test]
async fn midi_navigation_round_trips_is_validated_and_reports_no_action_yet() {
    let (url, task, mapping) = start(true).await;
    let client = reqwest::Client::new();
    let map: Value = reqwest::get(format!("{url}/midi/map"))
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(map["navigation"]["boost"]["controller"], 28);
    let nav = json!({
        "previous": {"program": 2, "controller": null},
        "next": {"program": null, "controller": 21}
    });
    let saved = client
        .post(format!("{url}/midi/map"))
        .json(&json!({
            "expected_revision": map["revision"],
            "input": "hw:Controller,0,0",
            "channel": 1,
            "navigation": nav,
            "entries": []
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(saved.status(), 200);
    let saved: Value = saved.json().await.unwrap();
    assert_eq!(saved["navigation"], nav);
    let bank_select = client
        .post(format!("{url}/midi/map"))
        .json(&json!({
            "expected_revision": saved["revision"],
            "input": "hw:Controller,0,0",
            "channel": 1,
            "navigation": {"previous": {"program": null, "controller": 32}},
            "entries": []
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(bank_select.status(), 422);
    let action: Value = reqwest::get(format!("{url}/midi/action"))
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(action["seq"], 0);
    task.abort();
    let _ = std::fs::remove_file(&mapping);
    let _ = std::fs::remove_dir_all(mapping.with_extension("presets"));
}

#[tokio::test]
async fn idle_position_and_mute_explain_themselves_instead_of_guessing() {
    let (url, task, mapping) = start(true).await;
    let position: Value = reqwest::get(format!("{url}/midi/position"))
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(position["index"], Value::Null);
    assert_eq!(position["length"], 0);
    assert!(position.get("next").is_none() || position["next"].is_null());
    let client = reqwest::Client::new();
    let mute = client
        .post(format!("{url}/midi/mute"))
        .send()
        .await
        .unwrap();
    assert_eq!(mute.status(), 409);
    let body: Value = mute.json().await.unwrap();
    assert!(body.to_string().contains("Play a preset before using Mute"));
    let boost = client
        .post(format!("{url}/midi/boost"))
        .send()
        .await
        .unwrap();
    assert_eq!(boost.status(), 409);
    assert!(
        boost
            .text()
            .await
            .unwrap()
            .contains("Play a preset before using Boost")
    );
    let navigate = client
        .post(format!("{url}/midi/navigate"))
        .json(&json!({"direction": "next"}))
        .send()
        .await
        .unwrap();
    assert_eq!(navigate.status(), 409);
    // The refusal is recorded so the screen can show why nothing happened.
    let action: Value = reqwest::get(format!("{url}/midi/action"))
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(action["ok"], false);
    assert!(action["seq"].as_u64().unwrap() >= 2);
    task.abort();
    let _ = std::fs::remove_file(&mapping);
    let _ = std::fs::remove_dir_all(mapping.with_extension("presets"));
}

#[tokio::test]
async fn extra_midi_controllers_round_trip_and_duplicates_are_refused() {
    let (url, task, mapping) = start(true).await;
    let client = reqwest::Client::new();
    let map: Value = reqwest::get(format!("{url}/midi/map"))
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let body = |extras: Value, revision: &Value| {
        json!({
            "expected_revision": revision,
            "input": "hw:Controller,0,0",
            "channel": 1,
            "extra_inputs": extras,
            "entries": []
        })
    };
    let saved = client
        .post(format!("{url}/midi/map"))
        .json(&body(
            json!([{"input": "hw:Second,0,0", "channel": 3}]),
            &map["revision"],
        ))
        .send()
        .await
        .unwrap();
    assert_eq!(saved.status(), 200);
    let saved: Value = saved.json().await.unwrap();
    assert_eq!(saved["extra_inputs"][0]["channel"], 3);
    let duplicate = client
        .post(format!("{url}/midi/map"))
        .json(&body(
            json!([{"input": "hw:Controller,0,0", "channel": 1}]),
            &saved["revision"],
        ))
        .send()
        .await
        .unwrap();
    assert_eq!(duplicate.status(), 422);
    task.abort();
    let _ = std::fs::remove_file(&mapping);
    let _ = std::fs::remove_dir_all(mapping.with_extension("presets"));
}

#[tokio::test]
async fn new_scene_rigs_inherit_the_unit_midi_template() {
    let (url, task, mapping) = start(true).await;
    let client = reqwest::Client::new();
    let initial: Value = client
        .get(format!("{url}/midi/map"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let configured: Value = client
        .post(format!("{url}/midi/map"))
        .json(&json!({
            "expected_revision": initial["revision"],
            "input": null,
            "channel": 1,
            "template": {"scene_buttons": 4, "first_controller": 40},
            "entries": []
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let manifest = json!({
        "format": "oxidal.preset",
        "formatVersion": 1,
        "id": "21915afb-b95b-4b74-a88c-537f06d3594a",
        "name": "Template rig",
        "tone3000": {"instances": []},
        "oxidal": {
            "graph": {
                "nodes": [
                    {"id":"in","kind":"input","audioInputs":0,"audioOutputs":1},
                    {"id":"scene-gain","kind":"gain","audioInputs":1,"audioOutputs":1,"inputGains":[1.0]},
                    {"id":"echo","kind":"lv2","audioInputs":1,"audioOutputs":1,"instance":"echo","bypassed":false},
                    {"id":"out","kind":"output","audioInputs":1,"audioOutputs":0}
                ],
                "edges": [
                    {"from":{"node":"in","port":0},"to":{"node":"scene-gain","port":0}},
                    {"from":{"node":"scene-gain","port":0},"to":{"node":"echo","port":0}},
                    {"from":{"node":"echo","port":0},"to":{"node":"out","port":0}}
                ]
            },
            "lv2": [{"id":"echo","pluginUri":"urn:test:echo","controls":{},"assets":[],"requiredFeatures":[]}],
            "recall": {"tails":"cut"}
        },
        "resources": [],
        "extensions": {
            "urn:oxidal:gain:1": {},
            "urn:oxidal:scenes:1": {
                "fade_ms": 10,
                "branches":[{"id":"wet","name":"Wet","gains":[{"node":"scene-gain","port":0,"value":1.0}]}],
                "scenes": [
                    {"id":"clean","name":"Clean","gains":[{"node":"scene-gain","port":0,"value":1.0}]},
                    {"id":"lead","name":"Lead","gains":[{"node":"scene-gain","port":0,"value":0.0}]}
                ]
            }
        },
        "requiredExtensions": ["urn:oxidal:gain:1", "urn:oxidal:scenes:1"]
    });
    let published = client
        .post(format!("{url}/presets/rigs"))
        .json(&json!({"manifest_json":manifest.to_string(),"resources":{}}))
        .send()
        .await
        .unwrap();
    let status = published.status();
    let body = published.text().await.unwrap();
    assert_eq!(status, 200, "{body}");
    let published: Value = serde_json::from_str(&body).unwrap();
    let inherited: Value = client
        .get(format!("{url}/midi/map"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(
        inherited["entries"][0]["entry"]["id"],
        published["revision"]
    );
    assert_eq!(inherited["entries"][0]["bindings"][0]["scene"], "clean");
    assert_eq!(inherited["entries"][0]["bindings"][0]["controller"], 40);
    assert_eq!(inherited["entries"][0]["bindings"][1]["scene"], "lead");
    let reapplied = client
        .post(format!("{url}/midi/template"))
        .json(&json!({
            "expected_revision": inherited["revision"],
            "entry": {"kind":"rig","id":published["revision"]}
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(reapplied.status(), 200);
    assert_ne!(configured["revision"], inherited["revision"]);
    assert_eq!(inherited["entries"][0]["branch_bindings"], json!([]));
    assert_eq!(inherited["entries"][0]["parameter_bindings"], json!([]));
    let reset: Value = client.post(format!("{url}/midi/map")).json(&json!({
        "expected_revision":inherited["revision"],"input":null,"channel":1,
        "template":initial["template"],"navigation":initial["navigation"],"entries":inherited["entries"]
    })).send().await.unwrap().error_for_status().unwrap().json().await.unwrap();
    assert_eq!(reset["entries"], inherited["entries"]);
    let mapped: Value = client
        .post(format!("{url}/midi/template"))
        .json(&json!({
            "expected_revision":reset["revision"],"entry":inherited["entries"][0]["entry"]
        }))
        .send()
        .await
        .unwrap()
        .error_for_status()
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(
        mapped["entries"][0]["parameter_bindings"],
        json!([{"target":{"kind":"bypass","node":"echo"},"controller":48,"mode":"toggle"}])
    );
    assert_eq!(
        mapped["entries"][0]["branch_bindings"],
        json!([{"branch":"wet","controller":56,"mode":"toggle"}])
    );
    let mut fresh = manifest;
    fresh["id"] = json!("21915afb-b95b-4b74-a88c-537f06d3594b");
    fresh["name"] = json!("New default rig");
    let published: Value = client
        .post(format!("{url}/presets/rigs"))
        .json(&json!({
            "manifest_json":fresh.to_string(),"resources":{}
        }))
        .send()
        .await
        .unwrap()
        .error_for_status()
        .unwrap()
        .json()
        .await
        .unwrap();
    let updated: Value = client
        .get(format!("{url}/midi/map"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let entry = updated["entries"]
        .as_array()
        .unwrap()
        .iter()
        .find(|row| row["entry"]["id"] == published["revision"])
        .unwrap();
    assert_eq!(
        entry["parameter_bindings"],
        mapped["entries"][0]["parameter_bindings"]
    );
    assert_eq!(
        entry["branch_bindings"],
        mapped["entries"][0]["branch_bindings"]
    );
    task.abort();
    let _ = std::fs::remove_file(&mapping);
    let _ = std::fs::remove_dir_all(mapping.with_extension("presets"));
}

#[tokio::test]
async fn duplicate_copies_scenes_and_midi_outside_the_set_list_and_midi_follows_saves() {
    let (url, task, mapping) = start(true).await;
    let client = reqwest::Client::new();
    let get = |path: &str| {
        let (client, url) = (client.clone(), format!("{url}{path}"));
        async move {
            client
                .get(url)
                .send()
                .await
                .unwrap()
                .json::<Value>()
                .await
                .unwrap()
        }
    };
    let initial = get("/midi/map").await;
    client
        .post(format!("{url}/midi/map"))
        .json(&json!({
            "expected_revision": initial["revision"],
            "input": null,
            "channel": 1,
            "template": {"scene_buttons": 4, "first_controller": 40},
            "entries": []
        }))
        .send()
        .await
        .unwrap();
    let manifest = |scenes: Value| {
        json!({
            "format": "oxidal.preset",
            "formatVersion": 1,
            "id": "4b6c6a52-0d4e-4c55-9d5a-7f0e3f1a2b3c",
            "name": "Lead",
            "tone3000": {"instances": []},
            "oxidal": {
                "graph": {
                    "nodes": [
                        {"id":"in","kind":"input","audioInputs":0,"audioOutputs":1},
                        {"id":"scene-gain","kind":"gain","audioInputs":1,"audioOutputs":1,"inputGains":[1.0]},
                        {"id":"out","kind":"output","audioInputs":1,"audioOutputs":0}
                    ],
                    "edges": [
                        {"from":{"node":"in","port":0},"to":{"node":"scene-gain","port":0}},
                        {"from":{"node":"scene-gain","port":0},"to":{"node":"out","port":0}}
                    ]
                },
                "lv2": [],
                "recall": {"tails":"cut"}
            },
            "resources": [],
            "extensions": {
                "urn:oxidal:gain:1": {},
                "urn:oxidal:scenes:1": {"fade_ms": 10, "scenes": scenes}
            },
            "requiredExtensions": ["urn:oxidal:gain:1", "urn:oxidal:scenes:1"]
        })
    };
    let scene = |id: &str, name: &str, value: f64| json!({"id": id, "name": name, "gains": [{"node":"scene-gain","port":0,"value":value}]});
    let publish = |body: Value| {
        let (client, url) = (client.clone(), format!("{url}/presets/rigs"));
        async move {
            let response = client.post(url).json(&body).send().await.unwrap();
            let status = response.status();
            let text = response.text().await.unwrap();
            assert_eq!(status, 200, "{text}");
            serde_json::from_str::<Value>(&text).unwrap()
        }
    };
    let first = publish(json!({
        "manifest_json": manifest(json!([scene("clean","Clean",1.0), scene("lead","Lead",0.5)])).to_string(),
        "resources": {}
    }))
    .await;
    let source = first["revision"].as_str().unwrap().to_owned();
    let catalog = get("/presets/catalog").await;
    let duplicated = client
        .post(format!("{url}/presets/catalog"))
        .json(&json!({
            "expected_revision": catalog["revision"],
            "entry_kind": "rig",
            "id": source,
            "action": {"kind": "duplicate"}
        }))
        .send()
        .await
        .unwrap();
    let status = duplicated.status();
    let body = duplicated.text().await.unwrap();
    assert_eq!(status, 200, "{body}");
    let duplicated: Value = serde_json::from_str(&body).unwrap();
    let copy = duplicated["created"]["id"].as_str().unwrap().to_owned();
    assert_ne!(copy, source);
    let row = |catalog: &Value, id: &str| {
        catalog["items"]
            .as_array()
            .unwrap()
            .iter()
            .find(|i| i["id"] == id)
            .cloned()
            .unwrap()
    };
    assert_eq!(row(&duplicated, &copy)["name"], "Lead copy");
    assert_eq!(row(&duplicated, &copy)["origin"], "mine");
    assert_eq!(row(&duplicated, &copy)["in_set_list"], false);
    assert_eq!(row(&duplicated, &source)["in_set_list"], true);
    let document = get(&format!("/presets/rigs/{copy}")).await;
    assert_eq!(
        document["manifest"]["extensions"]["urn:oxidal:scenes:1"]["scenes"][1]["name"],
        "Lead"
    );
    assert_ne!(document["manifest"]["id"], first["manifest"]["id"]);
    let map = get("/midi/map").await;
    let entry = |map: &Value, id: &str| {
        map["entries"]
            .as_array()
            .unwrap()
            .iter()
            .find(|e| e["entry"]["id"] == id)
            .cloned()
    };
    assert_eq!(
        entry(&map, &copy).unwrap()["bindings"],
        entry(&map, &source).unwrap()["bindings"]
    );
    // A second duplicate takes the next free name.
    let again: Value = client
        .post(format!("{url}/presets/catalog"))
        .json(&json!({
            "expected_revision": duplicated["revision"],
            "entry_kind": "rig",
            "id": source,
            "action": {"kind": "duplicate"}
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(
        row(&again, again["created"]["id"].as_str().unwrap())["name"],
        "Lead copy 2"
    );
    // Reordering scenes and saving again: bindings follow the scene, not the pad.
    let reordered = publish(json!({
        "manifest_json": manifest(json!([scene("lead","Lead",0.5), scene("clean","Clean",1.0)])).to_string(),
        "resources": {},
        "source": {"kind": "rig", "id": source}
    }))
    .await;
    let reordered = reordered["revision"].as_str().unwrap().to_owned();
    let map = get("/midi/map").await;
    let bindings = entry(&map, &reordered).unwrap()["bindings"].clone();
    let controller = |scene: &str| {
        bindings
            .as_array()
            .unwrap()
            .iter()
            .find(|b| b["scene"] == scene)
            .unwrap()["controller"]
            .clone()
    };
    assert_eq!(controller("clean"), 40);
    assert_eq!(controller("lead"), 41);
    // Deleting a scene drops only its binding.
    let trimmed = publish(json!({
        "manifest_json": manifest(json!([scene("clean","Clean",1.0)])).to_string(),
        "resources": {},
        "source": {"kind": "rig", "id": reordered}
    }))
    .await;
    let map = get("/midi/map").await;
    let bindings = entry(&map, trimmed["revision"].as_str().unwrap()).unwrap()["bindings"].clone();
    assert_eq!(bindings.as_array().unwrap().len(), 1);
    assert_eq!(bindings[0]["scene"], "clean");
    task.abort();
    let _ = std::fs::remove_file(&mapping);
    let _ = std::fs::remove_dir_all(mapping.with_extension("presets"));
}

#[tokio::test]
async fn ui_page_revalidates_while_hashed_assets_stay_immutable() {
    let root = std::env::temp_dir().join(format!(
        "oxidal-ui-cache-{}-{}",
        std::process::id(),
        NEXT.fetch_add(1, Ordering::Relaxed)
    ));
    std::fs::create_dir_all(root.join("ui/assets")).unwrap();
    std::fs::write(root.join("ui/index.html"), "<!doctype html>").unwrap();
    std::fs::write(root.join("ui/assets/index-abc123.js"), "export {}").unwrap();
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    let app = router(Config {
        debug_socket: None,
        device_socket: None,
        graph_worker: None,
        rig_worker: None,
        audio_worker: None,
        native_worker: None,
        shutdown: None,
        simulator: true,
        mapping_path: root.join("mappings.json"),
        preset_dir: root.join("presets"),
        media_dir: None,
        ui_dir: root.join("ui"),
    })
    .unwrap();
    let task = tokio::spawn(async move {
        axum::serve(listener, app).await.unwrap();
    });
    let cache = |path: &'static str| {
        let url = url.clone();
        async move {
            let response = reqwest::get(format!("{url}{path}")).await.unwrap();
            // Client routes keep ServeDir's existing 404-with-page fallback.
            assert!(
                response.status().is_success() || path == "/rig",
                "{path}: {}",
                response.status()
            );
            response
                .headers()
                .get("cache-control")
                .map(|v| v.to_str().unwrap().to_owned())
        }
    };
    assert_eq!(cache("/").await.as_deref(), Some("no-cache"));
    assert_eq!(cache("/index.html").await.as_deref(), Some("no-cache"));
    // Client routes fall back to the page and must revalidate too.
    assert_eq!(cache("/rig").await.as_deref(), Some("no-cache"));
    assert_eq!(
        cache("/assets/index-abc123.js").await.as_deref(),
        Some("public, max-age=31536000, immutable")
    );
    task.abort();
    let _ = std::fs::remove_dir_all(root);
}
#[tokio::test]
async fn real_service_rejects_bad_input_and_syncs_midi_web() {
    let (url, task, _) = start(true).await;
    let client = reqwest::Client::new();
    let state: Value = client
        .get(format!("{url}/state"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(state["revision"], 0);
    let request = json!({"session":state["session"],"protocol":1,"request_id":"midi","expected_revision":0,"action":{"type":"midi","input":{"device":"simulator","channel":1,"cc":21,"value":127}}});
    let response = client
        .post(format!("{url}/commands"))
        .json(&request)
        .send()
        .await
        .unwrap();
    assert!(response.status().is_success());
    let state: Value = response.json().await.unwrap();
    assert_eq!(state["parameters"][0]["value"], 1.0);
    assert_eq!(state["origin"], "midi");
    assert_eq!(
        client
            .post(format!("{url}/commands"))
            .json(&request)
            .send()
            .await
            .unwrap()
            .status(),
        409
    );
    let mut unsupported = request.clone();
    unsupported["protocol"] = json!(2);
    unsupported["expected_revision"] = json!(1);
    assert_eq!(
        client
            .post(format!("{url}/commands"))
            .json(&unsupported)
            .send()
            .await
            .unwrap()
            .status(),
        422
    );
    let bad = client
        .post(format!("{url}/commands"))
        .header("content-type", "application/json")
        .body("{")
        .send()
        .await
        .unwrap();
    assert_eq!(bad.status(), 400);
    assert_eq!(bad.json::<Value>().await.unwrap()["error"], "invalid_json");
    assert_eq!(
        client
            .post(format!("{url}/commands"))
            .header("origin", "https://evil.example")
            .json(&request)
            .send()
            .await
            .unwrap()
            .status(),
        403
    );
    let mut rig = oxidal_graph::Rig::example(true);
    rig.edges[0].from = "missing".into();
    let result: Value = client
        .post(format!("{url}/rig/validate"))
        .json(&rig)
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(result["valid"], false);
    assert_eq!(
        client
            .post(format!("{url}/commands"))
            .header("content-type", "application/json")
            .body(" ".repeat(70000))
            .send()
            .await
            .unwrap()
            .status(),
        413
    );
    task.abort();
}
#[tokio::test]
async fn persistence_is_validated_and_simulator_can_be_disabled() {
    let (url, task, path) = start(false).await;
    let client = reqwest::Client::new();
    let state: Value = client
        .get(format!("{url}/state"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let request = json!({"session":state["session"],"protocol":1,"request_id":"save","expected_revision":0,"action":{"type":"mappings","file":state["mappings"]}});
    assert!(
        client
            .post(format!("{url}/commands"))
            .json(&request)
            .send()
            .await
            .unwrap()
            .status()
            .is_success()
    );
    assert!(path.is_file());
    let app = router(Config {
        debug_socket: None,
        device_socket: None,
        graph_worker: None,
        rig_worker: None,
        audio_worker: None,
        native_worker: None,
        shutdown: None,
        simulator: false,
        mapping_path: path.clone(),
        preset_dir: path.with_extension("presets"),
        media_dir: None,
        ui_dir: "none".into(),
    });
    assert!(app.is_ok());
    let request = json!({"session":state["session"],"protocol":1,"request_id":"midi","expected_revision":1,"action":{"type":"midi","input":{"device":"simulator","channel":1,"cc":21,"value":1}}});
    let error: Value = client
        .post(format!("{url}/commands"))
        .json(&request)
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(error["error"], "simulator_disabled");
    std::fs::write(&path, b"bad data").unwrap();
    assert!(
        router(Config {
            debug_socket: None,
            device_socket: None,
            graph_worker: None,
            rig_worker: None,
            audio_worker: None,
            native_worker: None,
            shutdown: None,
            simulator: false,
            mapping_path: path.clone(),
            preset_dir: path.with_extension("presets"),
            media_dir: None,
            ui_dir: "none".into()
        })
        .is_err()
    );
    std::fs::remove_file(path).unwrap();
    task.abort();
}
#[test]
fn refuses_lan_listener() {
    assert!(oxidal_api::validate_address("0.0.0.0:3210".parse().unwrap()).is_err());
}

#[cfg(unix)]
#[tokio::test]
async fn native_binary_stops_with_an_open_event_subscription() {
    use std::io::{BufRead, BufReader};
    use std::process::{Command, Stdio};
    use std::time::{Duration, Instant};
    let mut child = Command::new(env!("CARGO_BIN_EXE_oxidald"))
        .env("OXIDAL_ADDR", "127.0.0.1:0")
        .env(
            "OXIDAL_PRESET_DIR",
            std::env::temp_dir().join(format!("oxidal-shutdown-presets-{}", std::process::id())),
        )
        .env(
            "OXIDAL_MAPPING_PATH",
            std::env::temp_dir().join(format!("oxidal-shutdown-{}.json", std::process::id())),
        )
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let mut line = String::new();
    BufReader::new(child.stdout.take().unwrap())
        .read_line(&mut line)
        .unwrap();
    let url = line
        .split("http://")
        .nth(1)
        .unwrap()
        .split_whitespace()
        .next()
        .unwrap();
    let response = reqwest::get(format!("http://{url}/api/v1/events"))
        .await
        .unwrap();
    assert!(response.status().is_success());
    assert!(
        Command::new("kill")
            .args(["-TERM", &child.id().to_string()])
            .status()
            .unwrap()
            .success()
    );
    let until = Instant::now() + Duration::from_secs(3);
    loop {
        if let Some(status) = child.try_wait().unwrap() {
            assert!(status.success());
            break;
        }
        if Instant::now() >= until {
            child.kill().unwrap();
            let _ = child.wait();
            panic!("daemon did not shut down with SSE open");
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    drop(response);
}

#[tokio::test]
async fn concurrent_relative_commands_do_not_lose_updates() {
    let (url, task, _) = start(true).await;
    let client = reqwest::Client::new();
    let initial: Value = client
        .get(format!("{url}/state"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let mut edits = Vec::new();
    for index in 0..20 {
        let client = client.clone();
        let endpoint = format!("{url}/commands");
        let session = initial["session"].clone();
        edits.push(tokio::spawn(async move {
            client.post(endpoint).json(&json!({"protocol":1,"session":session,"request_id":format!("edit-{index}"),"expected_revision":null,"action":{"type":"adjust","target":"nam-a.level","delta":0.01}})).send().await.unwrap().error_for_status().unwrap().json::<Value>().await.unwrap()
        }));
    }
    let mut highest = initial;
    for edit in edits {
        let state = edit.await.unwrap();
        if state["revision"].as_u64() > highest["revision"].as_u64() {
            highest = state;
        }
    }
    let final_state: Value = client
        .get(format!("{url}/state"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(final_state["revision"], 20);
    assert!((final_state["parameters"][0]["value"].as_f64().unwrap() - 0.7).abs() < 1e-9);
    assert_eq!(final_state["request_id"], highest["request_id"]);
    task.abort();
}

const CURRENT_PRESET: &[u8] =
    include_bytes!("../../oxidal-presets/tests/fixtures/authored-current.t3kpreset");
const LEGACY_PRESET: &[u8] =
    include_bytes!("../../oxidal-presets/tests/fixtures/authored-legacy.t3kpreset");

#[tokio::test]
async fn native_library_import_preserves_originals_and_never_mutates_the_rig() {
    let (url, task, path) = start(true).await;
    let client = reqwest::Client::new();
    let before: Value = client
        .get(format!("{url}/state"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let mut ids = Vec::new();
    for bytes in [CURRENT_PRESET, LEGACY_PRESET, CURRENT_PRESET] {
        let response = client
            .post(format!("{url}/presets"))
            .header("content-type", "application/octet-stream")
            .body(bytes)
            .send()
            .await
            .unwrap();
        assert_eq!(response.status(), 201);
        let info: Value = response.json().await.unwrap();
        assert_eq!(info["playback_available"], false);
        let id = info["sha256"].as_str().unwrap();
        let download = client
            .get(format!("{url}/presets/{id}/original"))
            .send()
            .await
            .unwrap();
        assert!(
            download.headers()["content-disposition"]
                .to_str()
                .unwrap()
                .starts_with("attachment;")
        );
        assert_eq!(download.bytes().await.unwrap().as_ref(), bytes);
        ids.push(id.to_owned());
    }
    assert_eq!(ids[0], ids[2]);
    let library: Value = client
        .get(format!("{url}/presets"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(library["presets"].as_array().unwrap().len(), 2);
    let endpoint = format!("{url}/presets/catalog");
    let mut catalog: Value = client
        .get(&endpoint)
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let initial = catalog["revision"].clone();
    for (id, action) in [
        (
            json!(ids[0]),
            json!({"kind":"rename","name":"My library label"}),
        ),
        (json!(ids[0]), json!({"kind":"visibility","archived":true})),
    ] {
        let response=client.post(&endpoint).json(&json!({"expected_revision":catalog["revision"],"entry_kind":"original","id":id,"action":action})).send().await.unwrap();
        let status = response.status();
        let body = response.text().await.unwrap();
        assert_eq!(status, 200, "{body}");
        catalog = serde_json::from_str(&body).unwrap();
    }
    let hidden: Value = client
        .get(format!("{url}/presets"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(hidden["presets"].as_array().unwrap().len(), 1);
    // Removed library entries remain available to existing rigs and exact download.
    let original = client
        .get(format!("{url}/presets/{}/original", ids[0]))
        .send()
        .await
        .unwrap()
        .bytes()
        .await
        .unwrap();
    assert_eq!(original.as_ref(), CURRENT_PRESET);
    assert_eq!(client.post(&endpoint).json(&json!({"expected_revision":initial,"entry_kind":"original","id":ids[0],"action":{"kind":"rename","name":"Stale"}})).send().await.unwrap().status(),409);
    assert_eq!(client.post(&endpoint).json(&json!({"expected_revision":catalog["revision"],"entry_kind":"original","id":"../../escape","action":{"kind":"visibility","archived":false}})).send().await.unwrap().status(),422);
    let response=client.post(&endpoint).json(&json!({"expected_revision":catalog["revision"],"entry_kind":"original","id":ids[0],"action":{"kind":"visibility","archived":false}})).send().await.unwrap();
    assert_eq!(response.status(), 200);
    let visible: Value = client
        .get(format!("{url}/presets"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(visible["presets"].as_array().unwrap().len(), 2);
    assert!(
        visible["presets"]
            .as_array()
            .unwrap()
            .iter()
            .any(|p| p["name"] == "My library label")
    );
    for bytes in [
        b"not a preset".to_vec(),
        CURRENT_PRESET[..CURRENT_PRESET.len() - 1].to_vec(),
        [CURRENT_PRESET, b"extra"].concat(),
    ] {
        assert_eq!(
            client
                .post(format!("{url}/presets"))
                .body(bytes)
                .send()
                .await
                .unwrap()
                .status(),
            422
        );
    }
    assert_eq!(
        client
            .post(format!("{url}/presets"))
            .header("origin", "https://evil.example")
            .body(CURRENT_PRESET)
            .send()
            .await
            .unwrap()
            .status(),
        403
    );
    assert_eq!(
        client
            .post(format!("{url}/presets"))
            .body(vec![0u8; oxidal_presets::MAX_FILE_BYTES + 1])
            .send()
            .await
            .unwrap()
            .status(),
        413
    );
    assert_eq!(
        client
            .get(format!("{url}/presets/invalid/original"))
            .send()
            .await
            .unwrap()
            .status(),
        422
    );
    let after: Value = client
        .get(format!("{url}/state"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(before, after);
    let after_library: Value = client
        .get(format!("{url}/presets"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(visible, after_library);
    task.abort();
    remove_folder(path.with_extension("presets"));
}

#[tokio::test]
async fn preset_disk_failure_leaves_control_and_import_status_honest() {
    let (url, task, path) = start(false).await;
    let root = path.with_extension("presets");
    std::fs::write(&root, b"not a directory").unwrap();
    let client = reqwest::Client::new();
    let before: Value = client
        .get(format!("{url}/state"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(
        client
            .post(format!("{url}/presets"))
            .body(CURRENT_PRESET)
            .send()
            .await
            .unwrap()
            .status(),
        500
    );
    let after: Value = client
        .get(format!("{url}/state"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(before, after);
    assert_eq!(std::fs::read(&root).unwrap(), b"not a directory");
    task.abort();
    std::fs::remove_file(root).unwrap();
}

#[tokio::test]
async fn native_binary_recovers_the_same_original_after_restart() {
    use std::io::{BufRead, BufReader};
    use std::process::{Child, Command, Stdio};
    struct Daemon(Child);
    impl Drop for Daemon {
        fn drop(&mut self) {
            let _ = self.0.kill();
            let _ = self.0.wait();
        }
    }
    let root = std::env::temp_dir().join(format!(
        "oxidal-preset-restart-{}-{}",
        std::process::id(),
        NEXT.fetch_add(1, Ordering::Relaxed)
    ));
    let launch = || {
        let mut child = Daemon(
            Command::new(env!("CARGO_BIN_EXE_oxidald"))
                .env("OXIDAL_ADDR", "127.0.0.1:0")
                .env("OXIDAL_MAPPING_PATH", root.join("mappings.json"))
                .env("OXIDAL_PRESET_DIR", root.join("presets"))
                .stdout(Stdio::piped())
                .spawn()
                .unwrap(),
        );
        let mut line = String::new();
        BufReader::new(child.0.stdout.take().unwrap())
            .read_line(&mut line)
            .unwrap();
        let address = line
            .split("http://")
            .nth(1)
            .unwrap()
            .split_whitespace()
            .next()
            .unwrap();
        (child, format!("http://{address}/api/v1"))
    };
    let client = reqwest::Client::new();
    let (first, url) = launch();
    let info: Value = client
        .post(format!("{url}/presets"))
        .body(CURRENT_PRESET)
        .send()
        .await
        .unwrap()
        .error_for_status()
        .unwrap()
        .json()
        .await
        .unwrap();
    drop(first); // A real process termination, not a second in-memory store object.
    let (second, url) = launch();
    let library: Value = client
        .get(format!("{url}/presets"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(library["presets"][0], info);
    let id = info["sha256"].as_str().unwrap();
    let bytes = client
        .get(format!("{url}/presets/{id}/original"))
        .send()
        .await
        .unwrap()
        .bytes()
        .await
        .unwrap();
    assert_eq!(bytes.as_ref(), CURRENT_PRESET);
    drop(second);
    remove_folder(root);
}

#[tokio::test]
async fn owned_edit_commands_reject_competitors_and_retain_terminal_receipts() {
    let (url, task, _) = start(true).await;
    let client = reqwest::Client::new();
    let initial: Value = client
        .get(format!("{url}/state"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let post = |action: Value, revision: Option<u64>| {
        client.post(format!("{url}/commands")).json(&serde_json::json!({
            "protocol":1,"session":initial["session"],"request_id":"edit-test","expected_revision":revision,"action":action
        })).send()
    };
    let begin = serde_json::json!({"type":"edit","edit":{"phase":"begin","owner":"one","token":"first","target":"nam-a.level"}});
    assert_eq!(
        post(begin, initial["revision"].as_u64())
            .await
            .unwrap()
            .status(),
        200
    );
    let preview = serde_json::json!({"type":"edit","edit":{"phase":"preview","owner":"one","token":"first","sequence":1,"value":0.8}});
    assert_eq!(post(preview.clone(), None).await.unwrap().status(), 200);
    assert_eq!(post(preview, None).await.unwrap().status(), 409);
    let cancel =
        serde_json::json!({"type":"edit","edit":{"phase":"cancel","owner":"two","token":"first"}});
    assert_eq!(post(cancel, None).await.unwrap().status(), 409);
    assert_eq!(
        post(
            serde_json::json!({"type":"set","target":"nam-a.level","value":0.2}),
            None
        )
        .await
        .unwrap()
        .status(),
        409
    );
    let commit = serde_json::json!({"type":"edit","edit":{"phase":"commit","owner":"one","token":"first","sequence":2,"value":0.73}});
    let committed: Value = post(commit.clone(), None)
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(committed["parameters"][0]["value"], 0.73);
    assert!(committed["edit"].is_null());
    let duplicate: Value = post(commit, None).await.unwrap().json().await.unwrap();
    assert_eq!(duplicate, committed);
    let late_cancel: Value = post(
        serde_json::json!({"type":"edit","edit":{"phase":"cancel","owner":"one","token":"first"}}),
        None,
    )
    .await
    .unwrap()
    .json()
    .await
    .unwrap();
    assert_eq!(late_cancel, committed);
    task.abort();
}

#[tokio::test]
async fn audio_inspection_preserves_authoring_and_rejects_arbitrary_pcm() {
    let (url, task, _) = start(false).await;
    let client = reqwest::Client::new();
    let before: Value = client
        .get(format!("{url}/state"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let inventory = client
        .get(format!("{url}/audio/devices"))
        .send()
        .await
        .unwrap();
    assert!(inventory.status().is_success());
    let inventory: Value = inventory.json().await.unwrap();
    assert_eq!(inventory["streaming_available"], false);
    assert!(inventory["endpoints"].is_array());
    let request = json!({"endpoint":"file:/tmp/oxidal-must-not-create", "direction":"capture", "sample_rate":48000,
        "channels":2, "format":"s16", "period_frames":128, "periods":3});
    let rejected = client
        .post(format!("{url}/audio/probe"))
        .json(&request)
        .send()
        .await
        .unwrap();
    assert_eq!(rejected.status(), 422);
    let mut invalid = request.clone();
    invalid["channels"] = json!(0);
    assert_eq!(
        client
            .post(format!("{url}/audio/probe"))
            .json(&invalid)
            .send()
            .await
            .unwrap()
            .status(),
        422
    );
    assert_eq!(
        client
            .post(format!("{url}/audio/probe"))
            .header("Origin", "https://elsewhere.example")
            .json(&request)
            .send()
            .await
            .unwrap()
            .status(),
        403
    );
    let after: Value = client
        .get(format!("{url}/state"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(before, after);
    assert!(
        client
            .get(format!("{url}/presets"))
            .send()
            .await
            .unwrap()
            .status()
            .is_success()
    );
    task.abort();
}

#[tokio::test]
async fn playback_unavailable_rejects_stale_and_foreign_control_without_stopping_ui() {
    let (url, task, _) = start(true).await;
    let client = reqwest::Client::new();
    let state: Value = client
        .get(format!("{url}/audio"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(state["phase"], "unavailable");
    assert_eq!(state["device_owned"], false);
    let command = json!({"session":state["session"],"expected_revision":state["revision"],"action":{"kind":"stop"}});
    assert_eq!(
        client
            .post(format!("{url}/audio"))
            .json(&command)
            .header("origin", "https://untrusted.example")
            .send()
            .await
            .unwrap()
            .status(),
        403
    );
    assert_eq!(
        client
            .post(format!("{url}/audio"))
            .json(&command)
            .send()
            .await
            .unwrap()
            .status(),
        409
    );
    let mut stale = command;
    stale["session"] = json!("previous-boot");
    assert_eq!(
        client
            .post(format!("{url}/audio"))
            .json(&stale)
            .send()
            .await
            .unwrap()
            .status(),
        409
    );
    assert_eq!(
        client
            .post(format!("{url}/audio"))
            .header("content-type", "application/json")
            .body("{")
            .send()
            .await
            .unwrap()
            .status(),
        400
    );
    let unchanged: Value = client
        .get(format!("{url}/audio"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(unchanged, state);
    for path in ["health", "state", "presets"] {
        assert!(
            client
                .get(format!("{url}/{path}"))
                .send()
                .await
                .unwrap()
                .status()
                .is_success()
        );
    }
    task.abort();
}

#[tokio::test]
async fn graph_playback_is_explicitly_unavailable_without_a_configured_worker() {
    let (url, task, _) = start(false).await;
    let client = reqwest::Client::new();
    let state: Value = client
        .get(format!("{url}/graph-audio"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(state["phase"], "unavailable");
    assert_eq!(state["device_owned"], false);
    assert!(state["control"].is_null());
    let response=client.post(format!("{url}/graph-audio")).json(&json!({"session":state["session"],"expected_revision":state["revision"],"action":{"kind":"stop"}})).send().await.unwrap();
    assert_eq!(response.status(), 409);
    assert_eq!(
        response.json::<Value>().await.unwrap()["error"],
        "Graph worker unavailable"
    );
    let after: Value = client
        .get(format!("{url}/graph-audio"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(after, state);
    task.abort();
}

#[tokio::test]
async fn network_boundary_is_optional_strict_and_redacts_invalid_credentials() {
    let (url, task, _) = start(false).await;
    let client = reqwest::Client::new();
    let state: Value = client
        .get(format!("{url}/device/network"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(state["available"], false);
    for (body, status) in [
        (json!({"type":"status","shell":"reboot"}), 400),
        (
            json!({"type":"join","interface":"../bad","ssid":"Test","password":"do-not-echo-this"}),
            422,
        ),
        (
            json!({"type":"join","interface":"wlan0","ssid":"Test","password":"do-not-echo-this"}),
            503,
        ),
        (
            json!({"type":"connect","interface":"wlan0","uuid":"11111111-1111-1111-1111-111111111111"}),
            503,
        ),
        (
            json!({"type":"connect","interface":"wlan0","uuid":"--show-secrets"}),
            422,
        ),
        (
            json!({"type":"connect","interface":"wlan0","uuid":"11111111-1111-1111-1111-111111111111","password":"do-not-echo-this"}),
            400,
        ),
    ] {
        let response = client
            .post(format!("{url}/device/network"))
            .json(&body)
            .send()
            .await
            .unwrap();
        assert_eq!(response.status().as_u16(), status);
        assert!(!response.text().await.unwrap().contains("do-not-echo-this"));
    }
    // Saved passwords have their own request, which needs the device service.
    const ID: &str = "11111111-1111-1111-1111-111111111111";
    for (route, body, status) in [
        ("network", json!({"type":"wifi_password","uuid":ID}), 400),
        ("network", json!({"type":"sign_in_password"}), 400),
        (
            "password",
            json!({"type":"wifi","uuid":"--show-secrets"}),
            422,
        ),
        (
            "password",
            json!({"type":"wifi","uuid":ID,"path":"/etc/shadow"}),
            400,
        ),
        ("password", json!({"type":"wifi","uuid":ID}), 503),
        ("password", json!({"type":"sign_in"}), 503),
    ] {
        let response = client
            .post(format!("{url}/device/{route}"))
            .json(&body)
            .send()
            .await
            .unwrap();
        assert_eq!(response.status().as_u16(), status, "{route} {body}");
    }
    let read = client
        .get(format!("{url}/device/password"))
        .send()
        .await
        .unwrap();
    assert_eq!(read.status(), 405);
    task.abort();
}

#[tokio::test]
async fn effect_pack_catalog_is_curated_even_without_a_privileged_helper() {
    let (url, task, _) = start(false).await;
    let client = reqwest::Client::new();
    let response = client.get(format!("{url}/packs")).send().await.unwrap();
    assert_eq!(response.status(), 200);
    assert_eq!(response.headers()["cache-control"], "no-store");
    let state: Value = response.json().await.unwrap();
    assert_eq!(state["available"], false);
    assert_eq!(state["audio_running"], false);
    assert_eq!(state["storage_writable"], false);
    assert_eq!(state["packs"].as_array().unwrap().len(), 10);
    assert!(
        state["packs"]
            .as_array()
            .unwrap()
            .iter()
            .all(|pack| pack["usable_plugins"].as_u64().unwrap() > 0)
    );
    assert!(
        !state["packs"]
            .as_array()
            .unwrap()
            .iter()
            .any(|pack| pack["id"] == "lsp")
    );
    assert_eq!(
        client
            .post(format!("{url}/packs/swh/install"))
            .send()
            .await
            .unwrap()
            .status(),
        503
    );
    assert_eq!(
        client
            .post(format!("{url}/packs/swh/reboot"))
            .send()
            .await
            .unwrap()
            .status(),
        404
    );
    task.abort();
}

#[tokio::test]
async fn pack_copyright_rejects_unknown_and_path_like_ids() {
    let (url, task, _) = start(false).await;
    let client = reqwest::Client::new();
    for id in ["not-a-pack", "swh%2F..%2Ffomp", "..%2F..%2Fpasswd"] {
        let response = client
            .get(format!("{url}/packs/{id}/copyright"))
            .send()
            .await
            .unwrap();
        assert_eq!(response.status(), 404, "{id}");
        assert_eq!(response.headers()["cache-control"], "no-store");
        assert!(response.bytes().await.unwrap().is_empty());
    }
    task.abort();
}

#[cfg(target_os = "linux")]
#[tokio::test]
#[ignore = "requires the Debian swh-lv2 package"]
async fn installed_pack_copyright_is_exact_uncached_plain_text() {
    let (url, task, _) = start(false).await;
    let response = reqwest::get(format!("{url}/packs/swh/copyright"))
        .await
        .unwrap();
    assert_eq!(response.status(), 200);
    assert_eq!(
        response.headers()["content-type"],
        "text/plain; charset=utf-8"
    );
    assert_eq!(response.headers()["x-content-type-options"], "nosniff");
    assert_eq!(response.headers()["cache-control"], "no-store");
    let packaged = std::fs::read("/usr/share/doc/swh-lv2/copyright").unwrap();
    assert_eq!(&response.bytes().await.unwrap()[..], &packaged);
    task.abort();
}

#[tokio::test]
async fn storage_lock_is_next_boot_only_and_optional_without_the_root_helper() {
    let (url, task, _) = start(false).await;
    let client = reqwest::Client::new();
    let response = client
        .get(format!("{url}/device/storage"))
        .send()
        .await
        .unwrap();
    assert_eq!(response.status(), 200);
    assert_eq!(response.headers()["cache-control"], "no-store");
    let state: Value = response.json().await.unwrap();
    assert_eq!(state["available"], false);
    assert!(state["current"].is_null());
    assert!(state["next_boot"].is_null());
    assert_eq!(state["reboot_required"], false);
    assert_eq!(
        client
            .post(format!("{url}/device/storage"))
            .json(&json!({"mode":"locked"}))
            .send()
            .await
            .unwrap()
            .status(),
        503
    );
    assert_eq!(
        client
            .post(format!("{url}/device/storage"))
            .json(&json!({"mode":"later"}))
            .send()
            .await
            .unwrap()
            .status(),
        400
    );
    task.abort();
}

#[tokio::test]
async fn monitor_reports_real_availability_without_inventing_audio() {
    let (url, task, _) = start(false).await;
    let client = reqwest::Client::new();
    tokio::time::sleep(std::time::Duration::from_millis(40)).await;
    let response = client.get(format!("{url}/monitor")).send().await.unwrap();
    assert_eq!(response.headers()["cache-control"], "no-store");
    let value: Value = response.json().await.unwrap();
    assert!(value["audio"].is_null());
    assert!(value["xruns"].is_null());
    assert_eq!(value["audio_phase"], "unavailable");
    assert_eq!(value["graph_phase"], "unavailable");
    let foreign = client
        .get(format!("{url}/monitor"))
        .header("origin", "https://foreign.invalid")
        .send()
        .await
        .unwrap();
    assert_eq!(foreign.status(), 403);
    task.abort();
}

#[tokio::test]
async fn debug_is_disabled_optional_and_rejects_foreign_origins_and_unknown_fields() {
    let (url, task, _) = start(false).await;
    let client = reqwest::Client::new();
    let state: Value = client
        .get(format!("{url}/debug"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(state["available"], false);
    assert_eq!(state["enabled"], false);
    for command in [
        json!({"type":"run","command":"never-echo-this"}),
        json!({"type":"enable"}),
    ] {
        let response = client
            .post(format!("{url}/debug"))
            .json(&command)
            .send()
            .await
            .unwrap();
        assert_eq!(response.status(), 409);
        assert!(!response.text().await.unwrap().contains("never-echo-this"));
    }
    assert_eq!(
        client
            .post(format!("{url}/debug"))
            .json(&json!({"type":"enable","root":true}))
            .send()
            .await
            .unwrap()
            .status(),
        400
    );
    assert_eq!(
        client
            .post(format!("{url}/debug"))
            .header("origin", "https://foreign.invalid")
            .json(&json!({"type":"enable"}))
            .send()
            .await
            .unwrap()
            .status(),
        403
    );
    task.abort();
}

/// Opt-in source-download check; ordinary CI is entirely offline/deterministic.
#[tokio::test]
#[ignore = "requires OXIDAL_ARTWORK_PRESET pointing to an owned preset with public artwork and internet access"]
async fn source_artwork_download_is_persisted_without_changing_audio_or_original() {
    let file =
        std::env::var_os("OXIDAL_ARTWORK_PRESET").expect("Set OXIDAL_ARTWORK_PRESET explicitly");
    let bytes = std::fs::read(file).unwrap();
    let (url, task, path) = start(false).await;
    let client = reqwest::Client::new();
    let state: Value = client
        .get(format!("{url}/audio"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let info: Value = client
        .post(format!("{url}/presets"))
        .body(bytes.clone())
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let id = info["sha256"].as_str().unwrap();
    let base = format!("{url}/presets/{id}/artwork");
    let rows: Value = client
        .get(&base)
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let item = rows
        .as_array()
        .unwrap()
        .iter()
        .find(|a| a["key"].is_string())
        .expect("Preset must supply an image");
    let key = item["key"].as_str().unwrap();
    let response = client.post(format!("{base}/{key}")).send().await.unwrap();
    assert_eq!(response.status(), 204, "{}", response.text().await.unwrap());
    let image = client.get(format!("{base}/{key}")).send().await.unwrap();
    assert_eq!(image.status(), 200);
    assert_eq!(image.headers()["content-type"], "image/png");
    let png = image.bytes().await.unwrap();
    assert!(image::load_from_memory(&png).is_ok());
    let saved: Value = client
        .get(&base)
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert!(
        saved
            .as_array()
            .unwrap()
            .iter()
            .any(|a| a["key"] == key && a["cached"] == true)
    );
    assert_eq!(
        client
            .get(format!("{url}/audio"))
            .send()
            .await
            .unwrap()
            .json::<Value>()
            .await
            .unwrap(),
        state
    );
    assert_eq!(
        &client
            .get(format!("{url}/presets/{id}/original"))
            .send()
            .await
            .unwrap()
            .bytes()
            .await
            .unwrap()[..],
        bytes
    );
    task.abort();
    let _ = task.await;
    remove_folder(path.with_extension("presets"));
}

#[tokio::test]
async fn terminal_is_optional_and_rejects_foreign_origin() {
    let (url, task, _) = start(false).await;
    let client = reqwest::Client::new();
    let payload = serde_json::json!({"type":"start","id":"a".repeat(32),"cols":80,"rows":24});
    for mode in ["unprivileged", "admin"] {
        assert_eq!(
            client
                .post(format!("{url}/terminal/{mode}"))
                .json(&payload)
                .send()
                .await
                .unwrap()
                .status(),
            reqwest::StatusCode::SERVICE_UNAVAILABLE
        );
        assert_eq!(
            client
                .post(format!("{url}/terminal/{mode}"))
                .header("Origin", "https://foreign.invalid")
                .json(&payload)
                .send()
                .await
                .unwrap()
                .status(),
            reqwest::StatusCode::FORBIDDEN
        );
    }
    task.abort();
}

#[tokio::test]
async fn account_api_is_available_without_audio_and_rejects_secret_keys_and_stale_commands() {
    let (url, task, root) = start(false).await;
    let client = reqwest::Client::new();
    let state: Value = client
        .get(format!("{url}/account/tone3000"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(state["phase"], "disconnected");
    let request = json!({"session":state["session"],"expected_revision":state["revision"],"action":{"kind":"connect","client_id":"t3k_cs_do-not-accept"}});
    let response = client
        .post(format!("{url}/account/tone3000"))
        .json(&request)
        .send()
        .await
        .unwrap();
    assert_eq!(response.status(), 409);
    let body = response.text().await.unwrap();
    assert!(!body.contains("t3k_cs_do-not-accept"));
    let response = client
        .post(format!("{url}/account/tone3000"))
        .json(&json!({"session":"stale","expected_revision":0,"action":{"kind":"disconnect"}}))
        .send()
        .await
        .unwrap();
    assert_eq!(response.status(), 409);
    task.abort();
    let _ = std::fs::remove_dir_all(root.with_extension("presets"));
}

#[tokio::test]
async fn portable_library_publishes_verified_revisions_without_changing_audio() {
    let (url, task, path) = start(false).await;
    let c = reqwest::Client::new();
    async fn get(c: &reqwest::Client, url: &str, route: &str) -> Value {
        let r = c.get(format!("{url}/{route}")).send().await.unwrap();
        assert!(r.status().is_success());
        r.json().await.unwrap()
    }
    async fn publish(
        c: &reqwest::Client,
        url: &str,
        m: &Value,
        sources: Value,
    ) -> reqwest::Response {
        c.post(format!("{url}/presets/rigs"))
            .json(&json!({"manifest_json":m.to_string(),"resources":sources}))
            .send()
            .await
            .unwrap()
    }
    let page = get(&c, &url, "presets/rigs").await;
    assert_eq!(page["presets"], json!([]));
    assert!(
        page["native_profile"]
            .as_str()
            .unwrap()
            .starts_with("tone3000-plugin:")
    );
    let before = get(&c, &url, "rig-audio").await;
    let mut m = json!({"format":"oxidal.preset","formatVersion":1,"id":"21915afb-b95b-4b74-a88c-537f06d3594a","name":"New rig","tone3000":{"instances":[]},"oxidal":{"graph":{"nodes":[{"id":"in","kind":"input","audioInputs":0,"audioOutputs":2},{"id":"out","kind":"output","audioInputs":2,"audioOutputs":0}],"edges":[{"from":{"node":"in","port":0},"to":{"node":"out","port":0}},{"from":{"node":"in","port":1},"to":{"node":"out","port":1}}]},"lv2":[],"recall":{"tails":"cut"}},"resources":[],"extensions":{"urn:example:annotation":{"value":"retain me"}},"requiredExtensions":[]});
    let r = publish(&c, &url, &m, json!({})).await;
    assert!(
        r.status().is_success(),
        "{}",
        r.text().await.unwrap_or_default()
    );
    let first: Value = r.json().await.unwrap();
    let repeated: Value = publish(&c, &url, &m, json!({})).await.json().await.unwrap();
    assert_eq!(first, repeated);
    let revision = first["revision"].as_str().unwrap();
    assert_eq!(
        get(&c, &url, &format!("presets/rigs/{revision}")).await,
        first
    );
    let listed = get(&c, &url, "presets/rigs").await;
    // The rest of a long list comes in one answer.
    assert_eq!(get(&c, &url, "presets/rigs?limit=500").await, listed);
    let rest = get(&c, &url, &format!("presets/rigs?after={revision}&limit=1")).await;
    assert_eq!(
        (&rest["presets"], &rest["next"]),
        (&json!([]), &Value::Null)
    );
    for size in ["0", "501"] {
        let refused = c.get(format!("{url}/presets/rigs?limit={size}"));
        assert_eq!(refused.send().await.unwrap().status(), 422);
    }
    assert_eq!(listed["presets"][0]["topology"], "serial");
    assert_eq!(listed["presets"][0]["native_instances"], 0);
    assert_eq!(listed["presets"][0]["lv2_instances"], 0);
    assert_eq!(listed["presets"][0]["lv2_plugins"], json!([]));
    assert_eq!(listed["presets"][0]["blocks"], json!([]));
    let bad = m.to_string().replace(
        "\"formatVersion\":1",
        "\"formatVersion\":1,\"formatVersion\":1",
    );
    assert_eq!(
        c.post(format!("{url}/presets/rigs"))
            .json(&json!({"manifest_json":bad,"resources":{}}))
            .send()
            .await
            .unwrap()
            .status(),
        422
    );
    let bytes = include_bytes!("../../oxidal-presets/tests/fixtures/authored-current.t3kpreset");
    let imported: Value = c
        .post(format!("{url}/presets"))
        .body(bytes.to_vec())
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let id = imported["sha256"].as_str().unwrap();
    // Source browsing is available without starting a native editor or audio worker.
    let sources = get(&c, &url, "presets/rig-sources").await;
    assert_eq!(
        sources,
        json!([{"preset": imported, "source":{"kind":"original","preset":id}}])
    );
    m["tone3000"]["instances"] =
        json!([{"id":"native","preset":"payload","profile":page["native_profile"]}]);
    m["resources"] = json!([{"id":"payload","path":"native/current.t3kpreset","kind":"tone3000-preset","sha256":id,"bytes":bytes.len()}]);
    m["oxidal"]["graph"]["nodes"].as_array_mut().unwrap().push(json!({"id":"tone","kind":"tone3000","audioInputs":2,"audioOutputs":2,"instance":"native","bypassed":false}));
    m["oxidal"]["graph"]["edges"] = json!(
        (0..2)
            .flat_map(|p| vec![
                json!({"from":{"node":"in","port":p},"to":{"node":"tone","port":p}}),
                json!({"from":{"node":"tone","port":p},"to":{"node":"out","port":p}})
            ])
            .collect::<Vec<_>>()
    );
    let binding = json!({"payload":{"kind":"original","preset":id}});
    let mut forged = m.clone();
    forged["resources"][0]["bytes"] = json!(1);
    assert_eq!(
        publish(&c, &url, &forged, binding.clone()).await.status(),
        422
    );
    assert_eq!(publish(&c, &url, &m, json!({})).await.status(), 422);
    let r = publish(&c, &url, &m, binding).await;
    assert!(
        r.status().is_success(),
        "{}",
        r.text().await.unwrap_or_default()
    );
    let native: Value = r.json().await.unwrap();
    // A saved rig's TONE3000 file can be copied into the library for offline
    // settings edits (7.3); the same bytes resolve to the same original.
    let rev = native["revision"].as_str().unwrap();
    // The rig lists the blocks of its own copy, by the file's SHA-256.
    let blocks = get(&c, &url, &format!("presets/rigs/{rev}/blocks")).await;
    assert_eq!(blocks.as_object().unwrap().len(), 1);
    assert_eq!(
        blocks[id],
        serde_json::to_value(oxidal_presets::layout(bytes).unwrap()).unwrap()
    );
    for (unknown, status) in [("0".repeat(64), 404), ("not-a-rig".to_string(), 422)] {
        let response = c
            .get(format!("{url}/presets/rigs/{unknown}/blocks"))
            .send()
            .await
            .unwrap();
        assert_eq!(response.status(), status);
    }
    let copied = c
        .post(format!("{url}/presets/rigs/{rev}/resources/payload/import"))
        .send()
        .await
        .unwrap();
    assert!(copied.status().is_success());
    let copied: Value = copied.json().await.unwrap();
    assert_eq!(copied["sha256"], id);
    assert_eq!(
        c.post(format!("{url}/presets/rigs/{rev}/resources/missing/import"))
            .send()
            .await
            .unwrap()
            .status(),
        422
    );
    let from_native =
        json!({"payload":{"kind":"bundle","revision":native["revision"],"resource":"payload"}});
    let details = get(&c, &url, "presets/details").await;
    let described = c
        .post(format!("{url}/presets/details"))
        .json(&json!({
            "expected_revision": details["revision"],
            "entry_kind": "rig",
            "id": native["revision"],
            "description": "Reference sound",
            "categories": ["Rock"]
        }))
        .send()
        .await
        .unwrap();
    assert!(described.status().is_success());
    m["name"] = json!("Renamed copy");
    let changed: Value = c
        .post(format!("{url}/presets/rigs"))
        .json(&json!({
            "manifest_json": m.to_string(),
            "resources": from_native.clone(),
            "source": {"kind":"rig", "id":native["revision"]}
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_ne!(changed["revision"], native["revision"]);
    // The same save sent again after a lost reply is answered with the same
    // revision instead of a false conflict, and nothing moves in the list.
    let catalog_before = get(&c, &url, "presets/catalog").await;
    let repeated: Value = c
        .post(format!("{url}/presets/rigs"))
        .json(&json!({
            "manifest_json": m.to_string(),
            "resources": from_native.clone(),
            "source": {"kind":"rig", "id":native["revision"]}
        }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(repeated["revision"], changed["revision"]);
    assert_eq!(get(&c, &url, "presets/catalog").await, catalog_before);
    // A second screen still holding the replaced revision cannot overwrite
    // the newer save: 409, and nothing is written (C1).
    let mut stale = m.clone();
    stale["name"] = json!("Stale edit");
    let refused = c
        .post(format!("{url}/presets/rigs"))
        .json(&json!({
            "manifest_json": stale.to_string(),
            "resources": from_native.clone(),
            "source": {"kind":"rig", "id":native["revision"]}
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(refused.status(), 409);
    let message: Value = refused.json().await.unwrap();
    assert!(
        message
            .to_string()
            .contains("saved again from another screen")
    );
    assert_eq!(message["code"], "conflict");
    assert!(
        get(&c, &url, "presets/rigs").await["presets"]
            .as_array()
            .unwrap()
            .iter()
            .all(|p| p["name"] != "Stale edit")
    );
    assert_eq!(
        changed["manifest"]["extensions"],
        first["manifest"]["extensions"]
    );
    let store = oxidal_presets::BundleStore::new(path.with_extension("presets").join("bundles"));
    let b = store.read(changed["revision"].as_str().unwrap()).unwrap();
    assert_eq!(b.resource("payload").unwrap(), bytes);
    assert!(store.read(native["revision"].as_str().unwrap()).is_ok());
    let inherited = get(&c, &url, "presets/details").await;
    let inherited = inherited["entries"]
        .as_array()
        .unwrap()
        .iter()
        .find(|entry| entry["entry"]["id"] == changed["revision"])
        .unwrap();
    assert_eq!(inherited["details"]["description"], "Reference sound");
    assert_eq!(
        inherited["details"]["copied_from"]["source"]["id"],
        native["revision"]
    );
    m["resources"][0]["sha256"] = json!("a".repeat(64));
    assert_eq!(publish(&c, &url, &m, from_native).await.status(), 422);
    assert_eq!(get(&c, &url, "rig-audio").await, before);
    // Working auditions stay addressable but never appear as user-saved presets.
    let mut working = first["manifest"].clone();
    working["extensions"]["urn:oxidal:authoring"] = json!({"draft":true,"labels":{}});
    let draft: Value = publish(&c, &url, &working, json!({}))
        .await
        .json()
        .await
        .unwrap();
    assert_eq!(
        get(
            &c,
            &url,
            &format!("presets/rigs/{}", draft["revision"].as_str().unwrap())
        )
        .await,
        draft
    );
    let listed = get(&c, &url, "presets/rigs").await;
    assert!(
        listed["presets"]
            .as_array()
            .unwrap()
            .iter()
            .all(|p| p["revision"] != draft["revision"])
    );
    // Metadata pagination is bounded, independent of immutable payload size.
    let mut empty = first["manifest"].clone();
    for n in 0..20 {
        empty["name"] = json!(format!("Page {n}"));
        assert!(
            publish(&c, &url, &empty, json!({}))
                .await
                .status()
                .is_success()
        );
    }
    let page = get(&c, &url, "presets/rigs").await;
    assert_eq!(page["presets"].as_array().unwrap().len(), 20);
    let next = page["next"].as_str().unwrap();
    let page2 = get(&c, &url, &format!("presets/rigs?after={next}")).await;
    // The earlier native revision was superseded above: only its replacement
    // and the initial empty preset join the twenty pagination fixtures.
    assert_eq!(page2["presets"].as_array().unwrap().len(), 2);
    let all = page["presets"]
        .as_array()
        .unwrap()
        .iter()
        .chain(page2["presets"].as_array().unwrap());
    let revisions: Vec<_> = all.map(|p| p["revision"].clone()).collect();
    assert!(!revisions.contains(&native["revision"]));
    assert!(revisions.contains(&changed["revision"]));
    assert!(page2["next"].is_null());
    task.abort();
    remove_folder(path.with_extension("presets"));
}

#[tokio::test]
async fn transpose_is_shared_revision_checked_and_independent_of_levels() {
    let (url, task, path) = start(false).await;
    let client = reqwest::Client::new();
    let endpoint = format!("{url}/transpose");
    let post = |value| client.post(&endpoint).json(&value).send();
    let get = || async {
        client
            .get(&endpoint)
            .send()
            .await
            .unwrap()
            .json::<Value>()
            .await
            .unwrap()
    };
    let initial = get().await;
    assert_eq!(initial, json!({"semitones":0,"enabled":false,"revision":0}));
    for invalid in [0, 13, -13] {
        assert_eq!(
            post(json!({"semitones":invalid,"enabled":true,"revision":0}))
                .await
                .unwrap()
                .status(),
            422
        );
    }
    let request = json!({"semitones":-1,"enabled":true,"revision":0});
    let (a, b) = tokio::join!(post(request.clone()), post(request));
    let mut statuses = [a.unwrap().status().as_u16(), b.unwrap().status().as_u16()];
    statuses.sort();
    assert_eq!(statuses, [200, 409]);
    assert_eq!(
        get().await,
        json!({"semitones":-1,"enabled":true,"revision":1})
    );
    assert_eq!(post(initial).await.unwrap().status(), 409);
    assert_eq!(
        post(json!({"semitones":0,"enabled":false,"revision":1}))
            .await
            .unwrap()
            .status(),
        200
    );
    // The two sound choices are kept with the interval, and can be left out.
    let chosen =
        json!({"semitones":-2,"enabled":true,"revision":2,"smooth_chords":true,"keep_tone":true});
    let saved = post(chosen.clone()).await.unwrap();
    assert_eq!(saved.status(), 200);
    let mut chosen = chosen;
    chosen["revision"] = json!(3);
    assert_eq!(saved.json::<Value>().await.unwrap(), chosen);
    assert_eq!(get().await, chosen);
    let root = path.with_extension("presets");
    assert!(!root.join("unit-levels.json").exists());
    task.abort();
    remove_folder(root);
}

#[tokio::test]
async fn unit_levels_are_validated_durable_and_outside_presets() {
    let (url, task, path) = start(false).await;
    let client = reqwest::Client::new();
    let endpoint = format!("{url}/levels");
    let get_levels = || async {
        client
            .get(&endpoint)
            .send()
            .await
            .unwrap()
            .json::<Value>()
            .await
            .unwrap()
    };
    assert_eq!(
        get_levels().await,
        json!({"input_trim_db": 0.0, "output_level_db": 0.0, "mono": false})
    );
    for invalid in [
        json!({"input_trim_db": 30.0, "output_level_db": 0.0}),
        json!({"input_trim_db": 0.0, "output_level_db": 13.0}),
    ] {
        let response = client.post(&endpoint).json(&invalid).send().await.unwrap();
        assert_eq!(response.status(), 422);
    }
    let unknown = json!({"input_trim_db": 0.0, "output_level_db": 0.0, "eq": 1});
    let response = client.post(&endpoint).json(&unknown).send().await.unwrap();
    assert_eq!(response.status(), 400);
    let wanted = json!({"input_trim_db": -4.5, "output_level_db": -12.0, "mono": true});
    let response = client.post(&endpoint).json(&wanted).send().await.unwrap();
    assert_eq!(response.status(), 200);
    assert_eq!(get_levels().await, wanted);
    let root = path.with_extension("presets");
    assert_eq!(
        serde_json::from_slice::<Value>(&std::fs::read(root.join("unit-levels.json")).unwrap())
            .unwrap(),
        wanted
    );
    task.abort();
    remove_folder(root);
}

#[tokio::test]
async fn boosts_are_stored_per_preset_and_scene_and_validated() {
    let (url, task, path) = start(false).await;
    let client = reqwest::Client::new();
    let boosts = format!("{url}/boosts");
    let empty: Value = client
        .get(&boosts)
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(
        empty,
        json!({"boosts": {}, "playing": [], "calibrated_db": 0.0, "applied_db": 0.0})
    );
    let set = |key: &str, db: f64| {
        client
            .post(&boosts)
            .json(&json!({"key": key, "boost_db": db}))
            .send()
    };
    let saved: Value = set("scenes:clean-to-heavy#solo", 3.2)
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    // Stored in 0.5 dB steps; nothing plays, so nothing is applied.
    assert_eq!(saved["boosts"], json!({"scenes:clean-to-heavy#solo": 3.0}));
    assert_eq!(saved["applied_db"], 0.0);
    for (key, db) in [("scenes:a", 12.5), ("other:a", 1.0), ("scenes:", 1.0)] {
        assert_eq!(set(key, db).await.unwrap().status(), 422);
    }
    let cleared: Value = set("scenes:clean-to-heavy#solo", 0.0)
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(cleared["boosts"], json!({}));
    let root = path.with_extension("presets");
    assert!(root.join("boosts.json").is_file());
    task.abort();
    remove_folder(root);
}

#[tokio::test]
async fn calibration_reports_progress_and_refuses_without_audio_setup() {
    let (url, task, path) = start(false).await;
    let client = reqwest::Client::new();
    let endpoint = format!("{url}/calibration");
    let idle: Value = client
        .get(&endpoint)
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(idle["target_lufs"], Value::Null);
    assert_eq!(idle["entries"], json!([]));
    assert_eq!(idle["progress"]["running"], false);
    let coverage: Value = client
        .get(format!("{endpoint}/coverage"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(coverage["measured"], 0);
    assert_eq!(coverage["stale"], 0);
    assert_eq!(coverage["total"], coverage["unmeasured"]);
    // Nothing has ever played, so there is no audio setup to calibrate with.
    let mut state: Value = client
        .post(&endpoint)
        .json(&json!({"action": "run"}))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    for _ in 0..50 {
        if state["progress"]["running"] == false {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
        state = client
            .get(&endpoint)
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
    }
    assert_eq!(state["progress"]["running"], false);
    assert!(
        state["progress"]["error"]
            .as_str()
            .unwrap()
            .contains("Settings → Audio")
    );
    let bad = client
        .post(&endpoint)
        .json(&json!({"action": "everything"}))
        .send()
        .await
        .unwrap();
    assert_eq!(bad.status(), 400);
    let reset: Value = client
        .post(&endpoint)
        .json(&json!({"action": "reset"}))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(reset["entries"], json!([]));
    task.abort();
    remove_folder(path.with_extension("presets"));
}

#[tokio::test]
async fn guitar_profiles_set_the_unit_input_trim() {
    let (url, task, path) = start(false).await;
    let client = reqwest::Client::new();
    let guitars = format!("{url}/guitars");
    let empty: Value = client
        .get(&guitars)
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(empty["guitars"], json!([]));
    let profiles = json!({
        "guitars": [
            {"id": "jiva", "name": "Ibanez Jiva", "peak_dbfs": -8.0},
            {"id": "steinberger", "name": "Steinberger", "trim_db": 6.0,
             "peak_dbfs": -14.0, "noise_dbfs": -70.0, "gate": true}
        ],
        "reference": "jiva",
        "active": "steinberger"
    });
    let response = client.post(&guitars).json(&profiles).send().await.unwrap();
    assert_eq!(response.status(), 200);
    let levels: Value = client
        .get(format!("{url}/levels"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(levels["input_trim_db"], 6.0);
    assert_eq!(levels["gate_db"], -58.0);
    // A view holding older levels changes the master level, not the guitar's.
    let stale = json!({"input_trim_db": 0.0, "output_level_db": -6.0, "mono": false});
    let levels: Value = client
        .post(format!("{url}/levels"))
        .json(&stale)
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(
        levels,
        json!({"input_trim_db": 6.0, "output_level_db": -6.0, "mono": false, "gate_db": -58.0})
    );
    let mut unknown = profiles.clone();
    unknown["active"] = json!("strat");
    let response = client.post(&guitars).json(&unknown).send().await.unwrap();
    assert_eq!(response.status(), 422);
    let root = path.with_extension("presets");
    assert!(root.join("guitars.json").is_file());
    task.abort();
    remove_folder(root);
}

#[tokio::test]
async fn native_device_defaults_are_durable_validated_and_revision_checked() {
    let (url, task, path) = start(false).await;
    let client = reqwest::Client::new();
    let endpoint = format!("{url}/native/defaults");
    let initial: Value = client
        .get(&endpoint)
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(initial["settings"]["nam_size"], 1.0);
    assert_eq!(initial["settings"]["multi_core"], true);
    assert_eq!(initial["settings"]["parameters"]["osEnabled"], 1.0);
    assert_eq!(initial["settings"]["parameters"]["osFactor"], 1.0);
    // A full device map exceeds the normal 64 KiB request limit.
    let overrides: std::collections::BTreeMap<_, _> = (0..1024)
        .map(|i| (format!("{i:064x}"), i % 2 == 1))
        .collect();
    let request = json!({"expected_revision":initial["revision"],"settings":{
        "nam_size":0.75, "multi_core":true, "cortex_a76_full":true,
        "rig_multi_core":overrides, "compact_worker_stacks":true, "render_cpus":[3,2,0,1],
        "parameters":{"osFactor":0.5,"inputCalibrationLevel":0.6}
    }});
    let response = client.post(&endpoint).json(&request).send().await.unwrap();
    assert_eq!(response.status(), 200);
    let saved: Value = response.json().await.unwrap();
    assert_eq!(saved["settings"]["rig_multi_core"], json!(overrides));
    assert_eq!(saved["settings"]["multi_core"], true);
    assert_eq!(saved["settings"]["cortex_a76_full"], true);
    assert_eq!(saved["settings"]["compact_worker_stacks"], true);
    assert_eq!(saved["settings"]["render_cpus"], json!([3, 2, 0, 1]));
    assert_ne!(saved["revision"], initial["revision"]);
    assert_eq!(
        client
            .post(&endpoint)
            .json(&request)
            .send()
            .await
            .unwrap()
            .status(),
        409
    );
    let mut invalid = request.clone();
    invalid["expected_revision"] = saved["revision"].clone();
    invalid["settings"]["parameters"]["outputLevel"] = json!(0.5);
    assert_eq!(
        client
            .post(&endpoint)
            .json(&invalid)
            .send()
            .await
            .unwrap()
            .status(),
        422
    );
    assert_eq!(
        client
            .get(&endpoint)
            .send()
            .await
            .unwrap()
            .json::<Value>()
            .await
            .unwrap(),
        saved
    );
    let root = path.with_extension("presets");
    assert_eq!(
        serde_json::from_slice::<Value>(&std::fs::read(root.join("native-defaults.json")).unwrap())
            .unwrap(),
        saved["settings"]
    );
    task.abort();
    let _ = std::fs::remove_dir_all(root);
}

#[tokio::test]
async fn uploaded_nam_descriptions_and_cached_tone_images_need_no_account() {
    let (url, task, path) = start(false).await;
    let client = reqwest::Client::new();
    let model = json!({"architecture":"Linear","metadata":{"name":"Independent amp","modeled_by":"Maker","trainer":"TONE3000","model_id":123}});
    let uploaded: Value = client
        .post(format!("{url}/models/local?name=Amp.nam"))
        .body(serde_json::to_vec(&model).unwrap())
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(uploaded["nam"]["name"], "Independent amp");
    assert_eq!(uploaded["nam"]["author"], "Maker");
    assert!(uploaded["nam"]["source_tone_id"].is_null());
    assert!(uploaded.get("provider_tone").is_none());
    let images = path.with_extension("presets").join("tone-images");
    std::fs::create_dir_all(&images).unwrap();
    std::fs::write(images.join("42.img"), b"cached-picture").unwrap();
    std::fs::write(images.join("42.type"), "image/png").unwrap();
    let image = client
        .get(format!("{url}/tone3000/tones/42/image"))
        .send()
        .await
        .unwrap();
    assert_eq!(image.status(), 200);
    assert_eq!(image.bytes().await.unwrap().as_ref(), b"cached-picture");
    std::fs::write(images.join("42-2.img"), b"third-picture").unwrap();
    std::fs::write(images.join("42-2.type"), "image/jpeg").unwrap();
    let third = client
        .get(format!("{url}/tone3000/tones/42/image?n=2"))
        .send()
        .await
        .unwrap();
    assert_eq!(third.status(), 200);
    assert_eq!(third.bytes().await.unwrap().as_ref(), b"third-picture");
    let beyond = client
        .get(format!("{url}/tone3000/tones/42/image?n=99"))
        .send()
        .await
        .unwrap();
    assert_eq!(beyond.status(), 400);
    task.abort();
    let _ = std::fs::remove_dir_all(path.with_extension("presets"));
}

#[tokio::test]
async fn ir_listing_reads_actual_wav_header_without_changing_audio() {
    let (url, task, path) = start(false).await;
    let client = reqwest::Client::new();
    let endpoint = format!("{url}/models/local");
    let before: Value = client
        .get(format!("{url}/audio"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let mut wav = b"RIFF".to_vec();
    wav.extend(324u32.to_le_bytes());
    wav.extend(b"WAVEfmt ");
    wav.extend(16u32.to_le_bytes());
    wav.extend(1u16.to_le_bytes());
    wav.extend(1u16.to_le_bytes());
    wav.extend(48000u32.to_le_bytes());
    wav.extend(144000u32.to_le_bytes());
    wav.extend(3u16.to_le_bytes());
    wav.extend(24u16.to_le_bytes());
    wav.extend(b"data");
    wav.extend(288u32.to_le_bytes());
    wav.resize(332, 0);
    assert_eq!(
        client
            .post(&endpoint)
            .query(&[("name", "Cab.wav"), ("folder", "Cabinet/44.1 kHz")])
            .body(wav)
            .send()
            .await
            .unwrap()
            .status(),
        201
    );
    let page: Value = client
        .get(&endpoint)
        .query(&[("format", "ir")])
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let audio = &page["data"][0]["audio"];
    assert_eq!(audio["sample_rate"], 48000);
    assert_eq!(audio["bits_per_sample"], 24);
    assert_eq!(audio["channels"], 1);
    assert_eq!(audio["frames"], 96);
    assert_eq!(audio["duration_ms"], 2.0);
    assert_eq!(
        client
            .get(format!("{url}/audio"))
            .send()
            .await
            .unwrap()
            .json::<Value>()
            .await
            .unwrap(),
        before
    );
    task.abort();
    let _ = std::fs::remove_dir_all(path.with_extension("presets"));
}

#[tokio::test]
async fn local_file_upload_needs_no_provider_account_and_does_not_change_audio() {
    let (url, task, path) = start(false).await;
    let client = reqwest::Client::new();
    let endpoint = format!("{url}/models/local");
    let audio: Value = client
        .get(format!("{url}/audio"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let bytes = br#"{"architecture":"Linear","weights":[1]}"#;
    let response = client
        .post(&endpoint)
        .query(&[("name", "My local amp.nam")])
        .header("Content-Type", "application/octet-stream")
        .body(bytes.to_vec())
        .send()
        .await
        .unwrap();
    assert_eq!(response.status(), 201);
    let uploaded: Value = response.json().await.unwrap();
    let page: Value = client
        .get(&endpoint)
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(page["data"][0], uploaded);
    assert_eq!(uploaded["format"], "nam");
    assert!(uploaded.get("tone_id").is_none());
    let folder: Value = client
        .post(&endpoint)
        .query(&[("name", "Folder amp.nam"), ("folder", "My models/Clean")])
        .body(bytes.to_vec())
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(folder["folder"], "My models/Clean");
    for (format, query, count) in [
        ("nam", "LOCAL AMP", 1),
        ("ir", "", 0),
        ("nam", "missing", 0),
    ] {
        let filtered: Value = client
            .get(&endpoint)
            .query(&[("all", "true"), ("format", format), ("query", query)])
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(filtered["data"].as_array().unwrap().len(), count);
    }
    assert_eq!(
        client
            .get(&endpoint)
            .query(&[("format", "wrong")])
            .send()
            .await
            .unwrap()
            .status(),
        422
    );
    let larger = serde_json::to_vec(
        &json!({"architecture":"Linear","weights":[1],"metadata":{"padding":"x".repeat(128*1024)}}),
    )
    .unwrap();
    assert_eq!(
        client
            .post(&endpoint)
            .query(&[("name", "Large local.nam")])
            .body(larger)
            .send()
            .await
            .unwrap()
            .status(),
        201,
        "binary model upload uses its 32 MiB route budget, not the 64 KiB command budget"
    );
    for (name, data) in [
        ("../escape.nam", bytes.as_slice()),
        ("wrong.txt", bytes.as_slice()),
        ("broken.nam", b"bad".as_slice()),
        ("empty.wav", b"".as_slice()),
    ] {
        assert_eq!(
            client
                .post(&endpoint)
                .query(&[("name", name)])
                .body(data.to_vec())
                .send()
                .await
                .unwrap()
                .status(),
            422
        );
    }
    assert_eq!(
        client
            .get(&endpoint)
            .query(&[("after", "../escape")])
            .send()
            .await
            .unwrap()
            .status(),
        422
    );
    assert_eq!(
        client
            .get(format!("{url}/audio"))
            .send()
            .await
            .unwrap()
            .json::<Value>()
            .await
            .unwrap(),
        audio
    );
    let root = path.with_extension("presets");
    let model_store = oxidal_presets::ModelStore::new(root.join("audition-models"));
    let second = model_store
        .stage_local(
            "Gain 2.nam",
            br#"{"architecture":"Linear","weights":[0.5]}"#,
        )
        .unwrap();
    let result = client
        .post(format!("{endpoint}/collection"))
        .json(&json!({"assets":[uploaded["id"],second.0]}))
        .send()
        .await
        .unwrap();
    assert_eq!(result.status(), 201);
    let collection: Value = result.json().await.unwrap();
    let (_, files) = model_store
        .preparation(collection["id"].as_str().unwrap())
        .unwrap();
    assert_eq!(files.len(), 2);
    assert_eq!(
        client
            .post(format!("{endpoint}/collection"))
            .json(&json!({"assets":["../bad"]}))
            .send()
            .await
            .unwrap()
            .status(),
        422
    );
    assert_eq!(
        client
            .get(format!("{url}/audio"))
            .send()
            .await
            .unwrap()
            .json::<Value>()
            .await
            .unwrap(),
        audio
    );
    let (asset, file) = model_store.read(uploaded["id"].as_str().unwrap()).unwrap();
    assert_eq!(asset.tone_id, 0);
    assert_eq!(asset.tone["local"], true);
    assert_eq!(std::fs::read(file).unwrap(), bytes);
    task.abort();
    remove_folder(root);
}

#[tokio::test]
async fn native_log_export_is_bounded_read_only_and_does_not_follow_symlinks() {
    let (url, task, path) = start(false).await;
    let client = reqwest::Client::new();
    let root = path.with_extension("presets");
    let empty = client
        .get(format!("{url}/debug/logs"))
        .send()
        .await
        .unwrap();
    assert_eq!(empty.status(), 200);
    assert!(
        empty
            .text()
            .await
            .unwrap()
            .contains("No native engine logs")
    );
    for (folder, tail) in [
        ("native-runtime", "recent editor event"),
        ("audio-runtime", "recent playback event"),
    ] {
        let folder = root.join(folder).join("user/.config/TONE3000");
        std::fs::create_dir_all(&folder).unwrap();
        std::fs::write(
            folder.join("TONE3000.log"),
            format!("{}\n{tail}", "x".repeat(150000)),
        )
        .unwrap();
    }
    #[cfg(unix)]
    {
        let folder = root.join("rig-runtime/playback/user/.config/TONE3000");
        std::fs::create_dir_all(&folder).unwrap();
        let private = root.join("must-not-export.txt");
        std::fs::write(&private, "not an allowed native log").unwrap();
        std::os::unix::fs::symlink(&private, folder.join("TONE3000.log")).unwrap();
    }
    let response = client
        .get(format!("{url}/debug/logs?path=/etc/passwd"))
        .send()
        .await
        .unwrap();
    assert_eq!(response.status(), 200);
    assert_eq!(response.headers()["cache-control"], "no-store");
    assert!(
        response.headers()["content-type"]
            .to_str()
            .unwrap()
            .starts_with("text/plain")
    );
    let text = response.text().await.unwrap();
    assert!(text.len() < 200000);
    assert!(text.contains("TONE3000 source pin:"));
    assert!(text.contains("recent editor event") && text.contains("recent playback event"));
    assert!(!text.contains("not an allowed native log"));
    let audio: Value = client
        .get(format!("{url}/audio"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(audio["phase"], "unavailable");
    task.abort();
    remove_folder(root);
}

#[tokio::test]
async fn owned_download_preserves_bytes_and_can_be_reimported() {
    let (url, task, path) = start(true).await;
    let store = oxidal_presets::OwnedStore::new(path.with_extension("presets").join("owned"));
    let saved = store.save_created(CURRENT_PRESET).unwrap();
    let client = reqwest::Client::new();
    let response = client
        .get(format!("{url}/presets/owned/{}/download", saved.id))
        .send()
        .await
        .unwrap();
    assert_eq!(response.status(), 200);
    assert!(
        response.headers()["content-disposition"]
            .to_str()
            .unwrap()
            .starts_with("attachment; filename=\"saved-")
    );
    let bytes = response.bytes().await.unwrap();
    assert_eq!(bytes.as_ref(), CURRENT_PRESET);
    let restored = client
        .post(format!("{url}/presets"))
        .header("content-type", "application/octet-stream")
        .body(bytes)
        .send()
        .await
        .unwrap();
    assert_eq!(restored.status(), 201);
    let info: Value = restored.json().await.unwrap();
    assert_eq!(info["sha256"], saved.id);
    assert_eq!(
        client
            .get(format!("{url}/presets/owned/invalid/download"))
            .send()
            .await
            .unwrap()
            .status(),
        422
    );
    std::fs::write(
        path.with_extension("presets")
            .join("owned")
            .join(&saved.id)
            .join("metadata.json"),
        b"{}",
    )
    .unwrap();
    assert_eq!(
        client
            .get(format!("{url}/presets/owned/{}/download", saved.id))
            .send()
            .await
            .unwrap()
            .status(),
        422
    );
    task.abort();
    let _ = std::fs::remove_dir_all(path.with_extension("presets"));
}

#[tokio::test]
async fn library_backup_streams_order_details_mappings_and_assets_without_accounts() {
    let root = std::env::temp_dir().join(format!(
        "oxidal-backup-{}-{}",
        std::process::id(),
        NEXT.fetch_add(1, Ordering::Relaxed)
    ));
    let presets = root.join("presets");
    let capture = format!("audition-models/{}/model.wav", "a".repeat(64));
    std::fs::create_dir_all(presets.join(&capture).parent().unwrap()).unwrap();
    std::fs::create_dir_all(presets.join("accounts")).unwrap();
    std::fs::write(
        presets.join("library.json"),
        br#"{"labels":{},"archived":[],"order":[]}"#,
    )
    .unwrap();
    std::fs::write(presets.join("preset-details.json"), br#"{"entries":{}}"#).unwrap();
    std::fs::write(presets.join(&capture), b"asset bytes").unwrap();
    std::fs::write(presets.join("accounts/token.json"), b"private token").unwrap();
    std::fs::write(presets.join("assistants.json"), b"private key").unwrap();
    std::fs::write(
        root.join("mappings.json"),
        br#"{"version":1,"mappings":[]}"#,
    )
    .unwrap();
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}/api/v1", listener.local_addr().unwrap());
    let app = router(Config {
        debug_socket: None,
        device_socket: None,
        graph_worker: None,
        rig_worker: None,
        audio_worker: None,
        native_worker: None,
        shutdown: None,
        simulator: true,
        mapping_path: root.join("mappings.json"),
        preset_dir: presets.clone(),
        media_dir: None,
        ui_dir: root.join("ui"),
    })
    .unwrap();
    let task = tokio::spawn(async move {
        axum::serve(listener, app).await.unwrap();
    });
    let response = reqwest::get(format!("{url}/backup/library")).await.unwrap();
    assert_eq!(response.status(), 200);
    assert_eq!(response.headers()["content-type"], "application/x-tar");
    assert_eq!(response.headers()["cache-control"], "no-store");
    let archive = root.join("backup.tar");
    std::fs::write(&archive, response.bytes().await.unwrap()).unwrap();
    let listing = std::process::Command::new("/usr/bin/tar")
        .args(["-tf", archive.to_str().unwrap()])
        .output()
        .unwrap();
    assert!(listing.status.success());
    let listing = String::from_utf8(listing.stdout).unwrap();
    for entry in [
        "manifest.json",
        "presets/library.json",
        "presets/preset-details.json",
        &format!("presets/{capture}"),
        "mappings.json",
        "checksums.json",
    ] {
        assert!(listing.lines().any(|line| line == entry), "missing {entry}");
    }
    assert!(!listing.contains("presets/accounts"));
    assert!(!listing.contains("assistants.json"));
    task.abort();
    remove_folder(root);
}

#[tokio::test]
async fn monitoring_history_records_without_a_browser_and_exports_validated_samples() {
    let (url, task, path) = start(false).await;
    let client = reqwest::Client::new();
    let history = tokio::time::timeout(std::time::Duration::from_secs(8), async {
        loop {
            let response = client
                .get(format!("{url}/monitor/history"))
                .send()
                .await
                .unwrap();
            assert_eq!(response.status(), 200);
            assert_eq!(response.headers()["cache-control"], "no-store");
            let body: Value = response.json().await.unwrap();
            if !body["records"].as_array().unwrap().is_empty() {
                break body;
            }
            tokio::time::sleep(std::time::Duration::from_millis(100)).await;
        }
    })
    .await
    .unwrap();
    assert_eq!(history["interval_seconds"], 5);
    assert_eq!(history["storage_limit_bytes"], 500_000_000);
    assert!(history["records"][0]["recorded_at_ms"].as_u64().unwrap() > 0);
    assert!(history["records"][0]["readings"]["error"].is_null());
    let download = client
        .get(format!("{url}/monitor/history/export"))
        .send()
        .await
        .unwrap();
    assert_eq!(download.status(), 200);
    assert!(
        download.headers()["content-disposition"]
            .to_str()
            .unwrap()
            .contains("monitor-history.json")
    );
    let body: Value = download.json().await.unwrap();
    assert_eq!(body["records"][0], history["records"][0]);
    task.abort();
    drop(client);
    let _ = std::fs::remove_dir_all(path.with_extension("presets"));
}

#[tokio::test]
async fn control_audit_records_outcomes_without_request_secrets() {
    let (url, task, path) = start(true).await;
    let client = reqwest::Client::new();
    let state: Value = client
        .get(format!("{url}/state"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let action = json!({"protocol":1,"request_id":"audit","session":state["session"],"expected_revision":0,"action":{"type":"midi","input":{"device":"simulator","channel":1,"cc":21,"value":127}}});
    assert!(
        client
            .post(format!("{url}/commands"))
            .json(&action)
            .send()
            .await
            .unwrap()
            .status()
            .is_success()
    );
    client
        .post(format!("{url}/device/network?password=PRIVATE_QUERY"))
        .json(&json!({"password":"PRIVATE_BODY","ssid":"PRIVATE_NETWORK"}))
        .send()
        .await
        .unwrap();
    client
        .post(format!("{url}/audio"))
        .header("Origin", "https://untrusted.invalid")
        .body("PRIVATE_ORIGIN")
        .send()
        .await
        .unwrap();
    let mut history = json!(null);
    for _ in 0..100 {
        history = client
            .get(format!("{url}/audit"))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        if history["records"].as_array().unwrap().len() == 3 {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(20)).await;
    }
    let records = history["records"].as_array().unwrap();
    assert_eq!(records.len(), 3, "{history}");
    assert_eq!(records[0]["outcome"], "rejected");
    assert_eq!(records[0]["http_status"], 403);
    assert_eq!(records[1]["operation"], "network");
    assert_eq!(records[2]["outcome"], "accepted");
    let response = client
        .get(format!("{url}/audit/export"))
        .send()
        .await
        .unwrap();
    assert!(
        response.headers()["content-disposition"]
            .to_str()
            .unwrap()
            .contains("control-audit.json")
    );
    let exported = response.text().await.unwrap();
    assert!(!exported.contains("PRIVATE"));
    assert!(!exported.contains("password"));
    assert!(!exported.contains("request_id"));
    assert_eq!(serde_json::from_str::<Value>(&exported).unwrap(), history);
    task.abort();
    let _ = std::fs::remove_dir_all(path.with_extension("presets"));
}

#[tokio::test]
async fn preset_layout_lists_model_blocks_from_the_file_and_refuses_unknown_ids() {
    let (url, task, path) = start(false).await;
    let root = path.with_extension("presets");
    let bytes = include_bytes!("../../oxidal-presets/tests/fixtures/authored-current.t3kpreset");
    let id = oxidal_presets::Store::new(root)
        .import(bytes)
        .unwrap()
        .sha256;
    let client = reqwest::Client::new();
    let response = client
        .get(format!("{url}/presets/{id}/layout"))
        .send()
        .await
        .unwrap();
    assert_eq!(response.status(), 200);
    let rows: Value = response.json().await.unwrap();
    let expected = oxidal_presets::layout(bytes).unwrap();
    assert_eq!(rows.as_array().unwrap().len(), expected.len());
    for (row, block) in rows.as_array().unwrap().iter().zip(&expected) {
        assert_eq!(row["id"], block.id.as_str());
        assert_eq!(row["lane"], block.lane.as_str());
        // Insertion slots are never listed.
        assert_ne!(row["kind"], "insert");
    }
    for unknown in ["0".repeat(64), "not-a-preset".to_string()] {
        let response = client
            .get(format!("{url}/presets/{unknown}/layout"))
            .send()
            .await
            .unwrap();
        assert_eq!(response.status(), 404);
    }
    task.abort();
}

#[tokio::test]
async fn model_artwork_is_source_bound_and_metadata_only() {
    use oxidal_presets::{ModelAsset, ModelStore};
    use sha2::{Digest, Sha256};
    let (url, task, path) = start(false).await;
    let root = path.with_extension("presets");
    let store = ModelStore::new(root.join("audition-models"));
    let bytes = b"inert-test-model";
    let asset = ModelAsset {
        schema: 1,
        tone_id: 10,
        model_id: 20,
        title: "Replacement cab".into(),
        name: "Cab".into(),
        format: "nam".into(),
        sha256: format!("{:x}", Sha256::digest(bytes)),
        tone: json!({"id":10,"gear":"cab","images":["https://example.com/cab.png"]}),
    };
    let id = store.stage(&asset, bytes).unwrap();
    // Artwork need not read large inference weights, and is not a playback admission.
    std::fs::remove_file(root.join("audition-models").join(&id).join("model.nam")).unwrap();
    assert!(store.read(&id).is_err());
    let client = reqwest::Client::new();
    let base = format!("{url}/models/{id}/artwork");
    let response = client.get(&base).send().await.unwrap();
    assert_eq!(response.status(), 200);
    let rows: Value = response.json().await.unwrap();
    assert_eq!(rows[0]["title"], "Replacement cab");
    assert_eq!(rows[0]["gear"], "cab");
    assert_eq!(rows[0]["cached"], false);
    assert!(!rows.to_string().contains("example.com"));
    let image_key = rows[0]["key"].as_str().unwrap();
    let mut png = std::io::Cursor::new(Vec::new());
    image::DynamicImage::new_rgb8(2, 2)
        .write_to(&mut png, image::ImageFormat::Png)
        .unwrap();
    let png = png.into_inner();
    let mut cache = Sha256::digest(&png).to_vec();
    cache.extend_from_slice(&png);
    std::fs::create_dir_all(root.join("artwork")).unwrap();
    std::fs::write(
        root.join("artwork").join(format!("{image_key}.cache")),
        cache,
    )
    .unwrap();
    let image = client
        .get(format!("{base}/{image_key}"))
        .send()
        .await
        .unwrap();
    assert_eq!(image.status(), 200);
    assert_eq!(image.bytes().await.unwrap().as_ref(), png);
    // Already cached artwork is usable without an internet request.
    assert_eq!(
        client
            .post(format!("{base}/{image_key}"))
            .send()
            .await
            .unwrap()
            .status(),
        204
    );
    let wrong = "f".repeat(64);
    assert_eq!(
        client
            .post(format!("{base}/{wrong}"))
            .send()
            .await
            .unwrap()
            .status(),
        404
    );
    assert_eq!(
        client
            .get(format!("{base}/{wrong}"))
            .send()
            .await
            .unwrap()
            .status(),
        404
    );
    std::fs::write(
        root.join("audition-models").join(&id).join("metadata.json"),
        b"{}",
    )
    .unwrap();
    assert_eq!(client.get(&base).send().await.unwrap().status(), 404);
    task.abort();
    remove_folder(root);
}

#[tokio::test]
async fn permanent_removal_rechecks_preview_and_preserves_shared_models_and_other_entries() {
    use oxidal_presets::{ModelAsset, ModelStore};
    use sha2::{Digest, Sha256};
    let (url, task, path) = start(false).await;
    let root = path.with_extension("presets");
    let client = reqwest::Client::new();
    let mut ids = Vec::new();
    for bytes in [CURRENT_PRESET, LEGACY_PRESET] {
        let response = client
            .post(format!("{url}/presets"))
            .body(bytes.to_vec())
            .send()
            .await
            .unwrap();
        assert_eq!(response.status(), 201);
        let body: Value = response.json().await.unwrap();
        ids.push(body["sha256"].as_str().unwrap().to_owned());
    }
    let midi = oxidal_presets::MidiMapStore::new(root.clone());
    midi.configure(
        oxidal_presets::LibraryReference {
            kind: oxidal_presets::LibraryKind::Original,
            id: ids[0].clone(),
        },
        oxidal_audio::midi::Settings {
            extra_inputs: vec![],
            input: "hw:Controller,0,0".into(),
            channel: 2,
            bindings: vec![oxidal_audio::midi::Binding {
                scene: "clean".into(),
                program: Some(7),
                controller: None,
            }],
            branch_bindings: vec![],
            parameter_bindings: vec![],
        },
    )
    .unwrap();
    let payload = [0, 1, 127, 128, 255];
    let model = ModelStore::new(root.join("audition-models"))
        .stage(
            &ModelAsset {
                schema: 1,
                tone_id: 1,
                model_id: 1,
                title: "Shared fixture".into(),
                name: "Shared fixture".into(),
                format: "nam".into(),
                sha256: format!("{:x}", Sha256::digest(payload)),
                tone: json!({"id":1}),
            },
            &payload,
        )
        .unwrap();
    let preview_url = format!("{url}/presets/removal?kind=original&id={}", ids[0]);
    let preview: Value = client
        .get(&preview_url)
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(preview["models"].as_array().unwrap().len(), 1);
    assert_eq!(
        preview["models"][0]["protected_by"]
            .as_array()
            .unwrap()
            .len(),
        1
    );
    let request = json!({"entry_kind":"original","id":ids[0],"expected_preview":preview["token"],"delete_models":true});
    assert_eq!(
        client
            .post(format!("{url}/presets/removal"))
            .json(&request)
            .send()
            .await
            .unwrap()
            .status(),
        409
    );
    let mut request = request;
    request["delete_models"] = false.into();
    // Any intervening catalog mutation requires a new confirmation.
    let catalog: Value = client
        .get(format!("{url}/presets/catalog"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(client.post(format!("{url}/presets/catalog")).json(&json!({"expected_revision":catalog["revision"],"entry_kind":"original","id":ids[0],"action":{"kind":"rename","name":"Renamed fixture"}})).send().await.unwrap().status(),200);
    assert_eq!(
        client
            .post(format!("{url}/presets/removal"))
            .json(&request)
            .send()
            .await
            .unwrap()
            .status(),
        409
    );
    assert!(root.join(format!("{}.t3kpreset", ids[0])).exists());
    let preview: Value = client
        .get(&preview_url)
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    request["expected_preview"] = preview["token"].clone();
    let deleted = client
        .post(format!("{url}/presets/removal"))
        .json(&request)
        .send()
        .await
        .unwrap();
    assert_eq!(deleted.status(), 200);
    let deleted: Value = deleted.json().await.unwrap();
    assert_eq!(deleted["model_files_deleted"], 0);
    assert_eq!(deleted["cleanup_pending"], false);
    assert!(!root.join(format!("{}.t3kpreset", ids[0])).exists());
    assert_eq!(
        std::fs::read(root.join(format!("{}.t3kpreset", ids[1]))).unwrap(),
        LEGACY_PRESET
    );
    assert!(root.join("audition-models").join(model).exists());
    assert!(midi.snapshot().unwrap().entries.is_empty());
    task.abort();
    remove_folder(root);
}

#[tokio::test]
async fn permanent_removal_waits_for_startup_then_clears_resume_without_recreating_recovery() {
    let root = std::env::temp_dir().join(format!(
        "oxidal-delete-resume-{}-{}",
        std::process::id(),
        NEXT.fetch_add(1, Ordering::Relaxed)
    ));
    let id = oxidal_presets::Store::new(root.clone())
        .import(CURRENT_PRESET)
        .unwrap()
        .sha256;
    let input = json!({"endpoint":"hw:CARD=Test,DEV=0","direction":"capture","sample_rate":48000,"channels":2,"format":"s16","period_frames":128,"periods":3});
    let mut output = input.clone();
    output["direction"] = "playback".into();
    let settings = json!({"preset_id":id,"owned":false,"draft":false,"stream":{"input":input,"output":output,"input_map":[0,1],"output_map":[0,1]}});
    let recovery = json!({"schema":1,"settings":settings,"controls":null,"models":[],"eq":null});
    std::fs::write(
        root.join("last-audio-session.json"),
        serde_json::to_vec(&recovery).unwrap(),
    )
    .unwrap();
    std::fs::write(root.join("boot-audio.json"),serde_json::to_vec(&json!({"schema":2,"choice":{"kind":"native","settings":settings,"controls":null,"models":[],"eq":null}})).unwrap()).unwrap();
    let (shutdown, signal) = tokio::sync::watch::channel(false);
    let (app, stopped) = oxidal_api::router_with_shutdown(Config {
        debug_socket: None,
        device_socket: None,
        graph_worker: None,
        rig_worker: None,
        audio_worker: None,
        native_worker: None,
        shutdown: Some(signal),
        simulator: false,
        mapping_path: root.join("mapping.json"),
        preset_dir: root.clone(),
        media_dir: None,
        ui_dir: root.join("ui"),
    })
    .unwrap();
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}/api/v1", listener.local_addr().unwrap());
    let server = tokio::spawn(async move {
        axum::serve(listener, app).await.unwrap();
    });
    let client = reqwest::Client::new();
    let before: Value = client
        .get(format!("{url}/audio"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(before["configured"]["preset_id"], id);
    assert_eq!(before["start_on_boot"], true);
    let preview_url = format!("{url}/presets/removal?kind=original&id={id}");
    let preview: Value = client
        .get(&preview_url)
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    // The startup sound blocks its own deletion until startup changes (7.25).
    assert!(
        preview["blocked"]
            .as_str()
            .is_some_and(|reason| reason.contains("at startup"))
    );
    let off = client
        .post(format!("{url}/audio"))
        .json(&json!({"session":before["session"],"expected_revision":before["revision"],"action":{"kind":"set_boot","enabled":false}}))
        .send()
        .await
        .unwrap();
    assert_eq!(off.status(), 200);
    let preview: Value = client
        .get(&preview_url)
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(preview["blocked"], Value::Null);
    assert_eq!(preview["remembered_files"], 1);
    let result = client.post(format!("{url}/presets/removal")).json(&json!({"entry_kind":"original","id":id,"expected_preview":preview["token"],"delete_models":false})).send().await.unwrap();
    assert_eq!(result.status(), 200);
    let result: Value = result.json().await.unwrap();
    assert_eq!(result["cleanup_pending"], false);
    let after: Value = client
        .get(format!("{url}/audio"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(after["configured"], Value::Null);
    assert_eq!(after["start_on_boot"], false);
    shutdown.send_replace(true);
    tokio::time::timeout(std::time::Duration::from_secs(3), stopped.wait())
        .await
        .unwrap()
        .unwrap();
    assert!(!root.join("last-audio-session.json").exists());
    assert!(!root.join("boot-audio.json").exists());
    server.abort();
    remove_folder(root);
}

#[tokio::test]
async fn set_list_rejects_originals_appends_new_files_and_keeps_payloads_unchanged() {
    let (url, task, path) = start(false).await;
    let root = path.with_extension("presets");
    let client = reqwest::Client::new();
    let imported: Value = client
        .post(format!("{url}/presets"))
        .body(LEGACY_PRESET.to_vec())
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let owned = oxidal_presets::OwnedStore::new(root.join("owned"))
        .save_created(CURRENT_PRESET)
        .unwrap();
    let endpoint = format!("{url}/presets/catalog");
    let catalog: Value = client
        .get(&endpoint)
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(catalog["items"][0]["kind"], "owned");
    let moved=client.post(&endpoint).json(&json!({"expected_revision":catalog["revision"],"entry_kind":"original","id":imported["sha256"],"action":{"kind":"place","before":{"kind":"owned","id":owned.id}}})).send().await.unwrap();
    let status = moved.status();
    let body = moved.text().await.unwrap();
    assert_eq!(status, 422, "{body}");
    assert!(body.contains("Only presets in Mine belong to the set list"));
    let mut bytes = LEGACY_PRESET.to_vec();
    let index = bytes.windows(7).position(|w| w == b"Fixture").unwrap();
    bytes[index..index + 7].copy_from_slice(b"AAA new");
    let added: Value = client
        .post(format!("{url}/presets"))
        .body(bytes.clone())
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let after: Value = client
        .get(&endpoint)
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(
        after["items"].as_array().unwrap().last().unwrap()["id"],
        added["sha256"]
    );
    let hidden:Value=client.post(&endpoint).json(&json!({"expected_revision":after["revision"],"entry_kind":"original","id":imported["sha256"],"action":{"kind":"visibility","archived":true}})).send().await.unwrap().json().await.unwrap();
    assert!(
        hidden["items"]
            .as_array()
            .unwrap()
            .iter()
            .any(|item| item["id"] == imported["sha256"] && item["archived"] == true)
    );
    let restored:Value=client.post(&endpoint).json(&json!({"expected_revision":hidden["revision"],"entry_kind":"original","id":imported["sha256"],"action":{"kind":"visibility","archived":false}})).send().await.unwrap().json().await.unwrap();
    assert!(
        restored["items"]
            .as_array()
            .unwrap()
            .iter()
            .any(|item| item["id"] == imported["sha256"] && item["archived"] == false)
    );
    assert_eq!(
        std::fs::read(root.join(format!(
            "{}.t3kpreset",
            imported["sha256"].as_str().unwrap()
        )))
        .unwrap(),
        LEGACY_PRESET
    );
    assert_eq!(
        oxidal_presets::OwnedStore::new(root.join("owned"))
            .read(&owned.id)
            .unwrap()
            .1,
        CURRENT_PRESET
    );
    let file: Value =
        serde_json::from_slice(&std::fs::read(root.join("library.json")).unwrap()).unwrap();
    assert_eq!(file["order"].as_array().unwrap().len(), 3);
    assert_eq!(file["order"][0], format!("owned:{}", owned.id));
    task.abort();
    remove_folder(root);
}

#[tokio::test]
async fn details_are_revision_bound_plain_metadata_and_invalidate_deletion_preview() {
    let (url, task, path) = start(false).await;
    let client = reqwest::Client::new();
    let bytes = include_bytes!("../../oxidal-presets/tests/fixtures/authored-current.t3kpreset");
    let imported: Value = client
        .post(format!("{url}/presets"))
        .body(bytes.to_vec())
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let id = imported["sha256"].as_str().unwrap();
    let endpoint = format!("{url}/presets/details");
    let initial: Value = client
        .get(&endpoint)
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let preview: Value = client
        .get(format!("{url}/presets/removal?kind=original&id={id}"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let edit = json!({"expected_revision":initial["revision"],"entry_kind":"original","id":id,"description":"Warm clean\nUse the neck pickup.","categories":[" Clean ","clean","Ambient"]});
    let saved = client.post(&endpoint).json(&edit).send().await.unwrap();
    assert!(saved.status().is_success());
    let saved: Value = saved.json().await.unwrap();
    assert_eq!(
        saved["entries"][0]["details"]["categories"],
        json!(["Clean", "Ambient"])
    );
    assert_eq!(
        client
            .post(&endpoint)
            .json(&edit)
            .send()
            .await
            .unwrap()
            .status(),
        409
    );
    let stale_delete = client.post(format!("{url}/presets/removal")).json(&json!({"entry_kind":"original","id":id,"expected_preview":preview["token"],"delete_models":false})).send().await.unwrap();
    assert_eq!(stale_delete.status(), 409);
    let root = path.with_extension("presets");
    assert_eq!(
        std::fs::read(root.join(format!("{id}.t3kpreset"))).unwrap(),
        bytes
    );
    let invalid = client.post(&endpoint).json(&json!({"expected_revision":saved["revision"],"entry_kind":"owned","id":"f".repeat(64),"description":"orphan","categories":[]})).send().await.unwrap();
    assert_eq!(invalid.status(), 422);
    let preview: Value = client
        .get(format!("{url}/presets/removal?kind=original&id={id}"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert!(client.post(format!("{url}/presets/removal")).json(&json!({"entry_kind":"original","id":id,"expected_preview":preview["token"],"delete_models":false})).send().await.unwrap().status().is_success());
    let remaining: Value = client
        .get(&endpoint)
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(remaining["entries"], json!([]));
    task.abort();
    let _ = std::fs::remove_dir_all(root);
    let _ = std::fs::remove_file(path);
}

#[tokio::test]
async fn media_uploads_resume_at_the_confirmed_offset_within_chunk_and_file_limits() {
    let (url, task, mapping) = start_with(true, true).await;
    let media = mapping.with_extension("media");
    let client = reqwest::Client::new();
    let library: Value = reqwest::get(format!("{url}/media"))
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(library["assets"], json!([]));
    assert_eq!(library["usedBytes"], 0);
    assert!(library["space"]["reserveBytes"].as_u64().unwrap() >= 1 << 30);

    let create = |name: &str, size: u64| {
        client
            .post(format!("{url}/media/uploads"))
            .json(&json!({ "name": name, "size": size }))
            .send()
    };
    assert_eq!(create("song.flac", 10).await.unwrap().status(), 415);
    assert_eq!(create("song.wav", 3 << 30).await.unwrap().status(), 413);
    assert_eq!(create("song.wav", 0).await.unwrap().status(), 413);
    let created = create("Rehearsal 01.mp3", 21).await.unwrap();
    assert_eq!(created.status(), 201);
    let upload: Value = created.json().await.unwrap();
    let id = upload["id"].as_str().unwrap().to_owned();
    assert_eq!(upload["title"], "Rehearsal 01");
    assert_eq!(upload["format"], "mp3");
    assert_eq!(upload["offset"], 0);

    let put = |offset: u64, body: Vec<u8>| {
        client
            .put(format!("{url}/media/uploads/{id}?offset={offset}"))
            .body(body)
            .send()
    };
    let first: Value = put(0, vec![1; 12]).await.unwrap().json().await.unwrap();
    assert_eq!(
        (first["offset"].clone(), first["complete"].clone()),
        (json!(12), json!(false))
    );
    // A retried chunk after a dropped response learns where to resume.
    let stale = put(0, vec![1; 12]).await.unwrap();
    assert_eq!(stale.status(), 409);
    assert_eq!(stale.json::<Value>().await.unwrap()["offset"], 12);
    assert_eq!(put(12, vec![2; 10]).await.unwrap().status(), 422);
    assert_eq!(put(12, vec![2; 9 << 20]).await.unwrap().status(), 413);
    let partial: Value = put(12, vec![2; 8]).await.unwrap().json().await.unwrap();
    assert_eq!(partial["complete"], false);
    assert_eq!(partial["offset"], 20);
    let part = media.join("incoming").join(format!("{id}.part"));
    let mut expected = vec![1u8; 12];
    expected.extend([2u8; 8]);
    assert_eq!(std::fs::read(&part).unwrap(), expected);
    // Completion transfers the part to the importer; inspect its bytes before that handoff.
    let done: Value = put(20, vec![3; 1]).await.unwrap().json().await.unwrap();
    assert_eq!(done["complete"], true);
    assert_eq!(done["offset"], 21);
    let state: Value = reqwest::get(format!("{url}/media/uploads/{id}"))
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(state["offset"], 21);

    let cancel = client
        .delete(format!("{url}/media/uploads/{id}"))
        .send()
        .await
        .unwrap();
    assert_eq!(cancel.status(), 204);
    assert!(!part.exists());
    assert_eq!(
        reqwest::get(format!("{url}/media/uploads/{id}"))
            .await
            .unwrap()
            .status(),
        404
    );
    let missing = client
        .delete(format!("{url}/media/assets/01JD2W8T3N8M4K6V0P7Q9R1S2T"))
        .send()
        .await
        .unwrap();
    assert_eq!(missing.status(), 404);
    let escape = client
        .delete(format!("{url}/media/assets/..%2Fpresets"))
        .send()
        .await
        .unwrap();
    assert_eq!(escape.status(), 404);
    task.abort();
    let _ = std::fs::remove_file(&mapping);
    let _ = std::fs::remove_dir_all(media);
    let _ = std::fs::remove_dir_all(mapping.with_extension("presets"));
}

#[tokio::test]
async fn media_without_a_directory_is_unavailable_and_creates_nothing() {
    let (url, task, mapping) = start(true).await;
    let response = reqwest::get(format!("{url}/media")).await.unwrap();
    assert_eq!(response.status(), 503);
    let error: Value = response.json().await.unwrap();
    assert_eq!(error["code"], "unavailable");
    assert!(!mapping.with_extension("presets").join("media").exists());
    task.abort();
    let _ = std::fs::remove_file(&mapping);
    let _ = std::fs::remove_dir_all(mapping.with_extension("presets"));
}

#[tokio::test]
async fn an_uploaded_mp3_imports_detects_duplicates_and_round_trips_its_original() {
    let (url, task, mapping) = start_with(true, true).await;
    let media = mapping.with_extension("media");
    let client = reqwest::Client::new();
    let bytes = include_bytes!("fixtures/media/tone-44k-mono-vbr.mp3").to_vec();
    let upload = |name: &'static str| {
        let client = client.clone();
        let url = url.clone();
        let bytes = bytes.clone();
        async move {
            let created: Value = client
                .post(format!("{url}/media/uploads"))
                .json(&json!({ "name": name, "size": bytes.len() }))
                .send()
                .await
                .unwrap()
                .json()
                .await
                .unwrap();
            let id = created["id"].as_str().unwrap().to_owned();
            let mut offset = 0;
            for chunk in bytes.chunks(2000) {
                let state: Value = client
                    .put(format!("{url}/media/uploads/{id}?offset={offset}"))
                    .body(chunk.to_vec())
                    .send()
                    .await
                    .unwrap()
                    .json()
                    .await
                    .unwrap();
                offset += chunk.len();
                assert_eq!(state["offset"], offset);
            }
            id
        }
    };
    let first = wait_for_import(&client, &url, &upload("Rehearsal 01.mp3").await).await;
    assert_eq!(first["state"], "ready", "{first}");
    let asset = first["asset"].as_str().unwrap().to_owned();
    let library: Value = reqwest::get(format!("{url}/media"))
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let listed = &library["assets"][0];
    assert_eq!(listed["id"], asset.as_str());
    assert_eq!(listed["title"], "Rehearsal 01");
    assert_eq!(listed["renders"][0]["rate"], 48000);
    assert_eq!(listed["source"]["channels"], 1);

    // The same bytes again wait for a choice, then import as a copy.
    let again = upload("Rehearsal 01 (phone).mp3").await;
    let duplicate = wait_for_import(&client, &url, &again).await;
    assert_eq!(duplicate["state"], "duplicate");
    assert_eq!(duplicate["existing"], asset.as_str());
    let copied = client
        .post(format!("{url}/media/uploads/{again}/import"))
        .json(&json!({ "copy": true }))
        .send()
        .await
        .unwrap();
    assert_eq!(copied.status(), 202);
    let copy = wait_for_import(&client, &url, &again).await;
    assert_eq!(copy["state"], "ready");
    assert_ne!(copy["asset"], asset.as_str());

    let renamed: Value = client
        .patch(format!("{url}/media/assets/{asset}"))
        .json(&json!({ "title": "Song A", "trimDb": -4.25 }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(renamed["title"], "Song A");
    assert_eq!(renamed["playback"]["trim_db"], -4.3);
    let bad = client
        .patch(format!("{url}/media/assets/{asset}"))
        .json(&json!({ "trimDb": 12.0 }))
        .send()
        .await
        .unwrap();
    assert_eq!(bad.status(), 422);

    let download = reqwest::get(format!("{url}/media/assets/{asset}/original"))
        .await
        .unwrap();
    assert_eq!(download.status(), 200);
    assert_eq!(
        download.headers()["content-disposition"],
        "attachment; filename=\"Song A.mp3\""
    );
    assert_eq!(download.bytes().await.unwrap().to_vec(), bytes);
    assert_eq!(
        client
            .delete(format!("{url}/media/assets/{asset}"))
            .send()
            .await
            .unwrap()
            .status(),
        204
    );
    task.abort();
    let _ = std::fs::remove_file(&mapping);
    let _ = std::fs::remove_dir_all(media);
    let _ = std::fs::remove_dir_all(mapping.with_extension("presets"));
}

/// Uploads bytes as `name` in small chunks and waits for the import to finish.
async fn import_track(url: &str, name: &str, bytes: &[u8]) -> Value {
    let client = reqwest::Client::new();
    let created: Value = client
        .post(format!("{url}/media/uploads"))
        .json(&json!({ "name": name, "size": bytes.len() }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let id = created["id"].as_str().unwrap().to_owned();
    client
        .put(format!("{url}/media/uploads/{id}?offset=0"))
        .body(bytes.to_vec())
        .send()
        .await
        .unwrap();
    wait_for_import(&client, url, &id).await
}

async fn wait_for_import(client: &reqwest::Client, url: &str, id: &str) -> Value {
    use std::time::Duration;
    let mut last = Value::Null;
    tokio::time::timeout(Duration::from_secs(30), async {
        loop {
            let state: Value = client
                .get(format!("{url}/media/uploads/{id}"))
                .send()
                .await
                .unwrap()
                .error_for_status()
                .unwrap()
                .json()
                .await
                .unwrap();
            last = state["import"].clone();
            let phase = last["state"].as_str().unwrap();
            if !["receiving", "queued", "preparing"].contains(&phase) {
                return last.clone();
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
    })
    .await
    .unwrap_or_else(|_| panic!("import {id} did not finish in 30s, last status {last}"))
}

#[tokio::test]
async fn the_backing_player_cues_navigates_dedupes_and_restores_stopped() {
    let (url, task, mapping) = start_with(true, true).await;
    let client = reqwest::Client::new();
    let player = || async {
        reqwest::get(format!("{url}/player"))
            .await
            .unwrap()
            .json::<Value>()
            .await
            .unwrap()
    };
    let empty = player().await;
    assert_eq!(
        (empty["state"].clone(), empty["levelDb"].clone()),
        (json!("empty"), json!(-6.0))
    );
    let mono = include_bytes!("fixtures/media/tone-44k-mono-vbr.mp3");
    let stereo = include_bytes!("fixtures/media/tone-44k-stereo-cbr128.mp3");
    let a = import_track(&url, "Song A.mp3", mono).await["asset"]
        .as_str()
        .unwrap()
        .to_owned();
    let b = import_track(&url, "Song B.mp3", stereo).await["asset"]
        .as_str()
        .unwrap()
        .to_owned();
    let mut next_id = 0;
    let mut send = |command: Value, expected: Option<&str>| {
        next_id += 1;
        let body = json!({
            "requestId": format!("r{next_id}"),
            "origin": "ui",
            "expectedCue": expected,
            "command": command,
        });
        let client = client.clone();
        let url = url.clone();
        async move {
            let response = client
                .post(format!("{url}/player/commands"))
                .json(&body)
                .send()
                .await
                .unwrap();
            (
                response.status().as_u16(),
                response.json::<Value>().await.unwrap(),
            )
        }
    };
    // Play needs a track; then it needs running audio, and says so.
    assert_eq!(send(json!({ "kind": "play" }), None).await.0, 409);
    let (status, cued) = send(json!({ "kind": "cue", "asset": a }), None).await;
    assert_eq!(status, 200);
    assert_eq!(cued["state"], "ready");
    assert_eq!(cued["track"]["title"], "Song A");
    assert_eq!(cued["order"], json!([a, b]));
    let (status, refused) = send(json!({ "kind": "toggle_play" }), None).await;
    assert_eq!(status, 409);
    assert!(
        refused["error"]
            .as_str()
            .unwrap()
            .contains("Start the audio")
    );
    assert_eq!(
        player().await["state"],
        "ready",
        "a refused Play changes nothing"
    );

    // Skip and seek move the stopped position, clamped to the track.
    let (_, skipped) = send(json!({ "kind": "skip_by", "seconds": 10 }), None).await;
    let frames = skipped["track"]["frames"].as_u64().unwrap();
    assert_eq!(skipped["frame"], frames - 1);
    assert_eq!(skipped["state"], "paused");
    let (_, seeked) = send(json!({ "kind": "seek_to", "frame": 4800 }), None).await;
    assert_eq!(seeked["frame"], 4800);
    let (_, back) = send(json!({ "kind": "skip_by", "seconds": -10 }), None).await;
    assert_eq!(back["frame"], 0);
    let (_, stopped) = send(json!({ "kind": "stop" }), None).await;
    assert_eq!(
        (stopped["state"].clone(), stopped["frame"].clone()),
        (json!("ready"), json!(0))
    );

    // Level and repeat; a retried request acts once.
    send(json!({ "kind": "set_level", "db": 3.0 }), None).await;
    let (_, louder) = send(json!({ "kind": "adjust_level", "delta_db": 10.0 }), None).await;
    assert_eq!(louder["levelDb"], 6.0);
    let retry = json!({ "requestId": "same", "origin": "midi", "command": { "kind": "adjust_level", "delta_db": -1.0 } });
    for _ in 0..3 {
        client
            .post(format!("{url}/player/commands"))
            .json(&retry)
            .send()
            .await
            .unwrap();
    }
    assert_eq!(player().await["levelDb"], 5.0);
    send(json!({ "kind": "set_repeat", "repeat": true }), None).await;

    // A command for a track the sender no longer sees is refused.
    assert_eq!(send(json!({ "kind": "next" }), Some(&b)).await.0, 409);
    let (_, next) = send(json!({ "kind": "next" }), Some(&a)).await;
    assert_eq!(
        (next["track"]["id"].clone(), next["state"].clone()),
        (json!(b), json!("ready"))
    );
    assert_eq!(
        send(json!({ "kind": "next" }), None).await.0,
        409,
        "no wrap past the end"
    );
    let (_, previous) = send(json!({ "kind": "previous" }), None).await;
    assert_eq!(previous["track"]["id"], a.as_str());

    // Reorder the Backing list; a stale list is refused.
    let reordered = client
        .put(format!("{url}/player/order"))
        .json(&json!({ "order": [b, a] }))
        .send()
        .await
        .unwrap();
    assert_eq!(reordered.status(), 200);
    let stale = client
        .put(format!("{url}/player/order"))
        .json(&json!({ "order": [a] }))
        .send()
        .await
        .unwrap();
    assert_eq!(stale.status(), 409);

    // The first SSE event already carries the full player state.
    let mut events = reqwest::get(format!("{url}/player/events")).await.unwrap();
    let chunk = String::from_utf8(events.chunk().await.unwrap().unwrap().to_vec()).unwrap();
    assert!(chunk.starts_with("event: player"), "{chunk}");
    assert!(chunk.contains("\"title\":\"Song A\""));
    drop(events);
    // The device stream carries the same snapshots, so a browser tab needs
    // only one stream to the device.
    let mut device = reqwest::get(format!("{url}/events")).await.unwrap();
    let mut seen = String::new();
    while !seen.contains("event: bank") {
        let chunk = tokio::time::timeout(std::time::Duration::from_secs(2), device.chunk())
            .await
            .unwrap()
            .unwrap()
            .unwrap();
        seen.push_str(std::str::from_utf8(&chunk).unwrap());
    }
    assert!(seen.starts_with("event: state"), "{seen}");
    assert!(seen.contains("\"title\":\"Song A\""), "{seen}");
    assert!(seen.contains("event: player"), "{seen}");
    assert!(seen.contains("event: midi-action"), "{seen}");
    assert!(seen.contains("\"seq\":0"), "{seen}");
    drop(device);
    let bank: Value = reqwest::get(format!("{url}/rig-audio/bank"))
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(
        bank,
        json!({"state":"idle","ready":0,"total":0,"presets":[],"elapsed_ms":0})
    );
    task.abort();

    // Reboot: same track cued, stopped at the start; level, repeat and order kept.
    let (url, task, mapping) = restart(mapping).await;
    let restored: Value = reqwest::get(format!("{url}/player"))
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(restored["state"], "ready");
    assert_eq!(restored["track"]["id"], a.as_str());
    assert_eq!(
        (
            restored["frame"].clone(),
            restored["levelDb"].clone(),
            restored["repeat"].clone()
        ),
        (json!(0), json!(5.0), json!(true))
    );
    assert_eq!(restored["order"], json!([b, a]));

    // Deleting the cued track empties the player.
    let deleted = reqwest::Client::new()
        .delete(format!("{url}/media/assets/{a}"))
        .send()
        .await
        .unwrap();
    assert_eq!(deleted.status(), 204);
    let after: Value = reqwest::get(format!("{url}/player"))
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(
        (after["state"].clone(), after["order"].clone()),
        (json!("empty"), json!([b]))
    );
    task.abort();
    let _ = std::fs::remove_file(&mapping);
    let _ = std::fs::remove_dir_all(mapping.with_extension("media"));
    let _ = std::fs::remove_dir_all(mapping.with_extension("presets"));
}

/// Starts a new daemon on the same mapping, presets and media as before.
async fn restart(mapping: PathBuf) -> (String, tokio::task::JoinHandle<()>, PathBuf) {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}/api/v1", listener.local_addr().unwrap());
    let app = router(Config {
        debug_socket: None,
        device_socket: None,
        graph_worker: None,
        rig_worker: None,
        audio_worker: None,
        native_worker: None,
        shutdown: None,
        simulator: true,
        mapping_path: mapping.clone(),
        preset_dir: mapping.with_extension("presets"),
        media_dir: Some(mapping.with_extension("media")),
        ui_dir: PathBuf::from("nonexistent"),
    })
    .unwrap();
    let task = tokio::spawn(async move {
        axum::serve(listener, app).await.unwrap();
    });
    (url, task, mapping)
}

#[tokio::test]
async fn venue_profiles_preview_save_conflict_persist_and_obey_protect() {
    let (url, task, mapping) = start(true).await;
    let client = reqwest::Client::new();
    let state: Value = reqwest::get(format!("{url}/venues"))
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(state["active"], "builtin-flat");
    assert_eq!(state["destination"], "main");
    assert_eq!(state["profiles"].as_array().unwrap().len(), 5);
    let revision = state["revision"].as_u64().unwrap();
    let send = |revision: u64, command: Value| {
        let client = client.clone();
        let url = url.clone();
        async move {
            let r = client
                .post(format!("{url}/venues/commands"))
                .json(&json!({ "expectedRevision": revision, "command": command }))
                .send()
                .await
                .unwrap();
            (r.status().as_u16(), r.json::<Value>().await.unwrap())
        }
    };
    // An edit is audible as a preview and bumps the revision.
    let mut eq = state["profiles"][0]["eq"].clone();
    eq["bands"][3]["gainDb"] = json!(-4.0);
    let (status, edited) = send(revision, json!({ "kind": "preview", "eq": eq })).await;
    assert_eq!(status, 200, "{edited}");
    assert_eq!(edited["preview"]["eq"]["bands"][3]["gainDb"], -4.0);
    // A second client that has not seen the edit is refused and shown it.
    let (status, current) = send(revision, json!({ "kind": "set_bypass", "bypass": true })).await;
    assert_eq!(status, 409);
    assert_eq!(current["preview"]["base"], "builtin-flat");
    let mut revision = edited["revision"].as_u64().unwrap();
    let (_, saved) = send(
        revision,
        json!({ "kind": "save_as", "name": "Rehearsal room", "notes": "Boomy corner" }),
    )
    .await;
    let id = saved["active"].as_str().unwrap().to_owned();
    assert!(id.starts_with("user-"));
    assert!(saved["preview"].is_null());
    revision = saved["revision"].as_u64().unwrap();
    let (_, bypassed) = send(revision, json!({ "kind": "set_bypass", "bypass": true })).await;
    revision = bypassed["revision"].as_u64().unwrap();
    // An unsaved edit never survives a reboot; the saved profile and bypass do.
    let mut louder = eq.clone();
    louder["trimDb"] = json!(-6.0);
    send(revision, json!({ "kind": "preview", "eq": louder })).await;
    task.abort();
    let (url, task, mapping) = restart(mapping).await;
    let rebooted: Value = reqwest::get(format!("{url}/venues"))
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(rebooted["active"], id.as_str());
    assert_eq!(rebooted["bypass"], true);
    assert!(rebooted["preview"].is_null());
    let profile = rebooted["profiles"]
        .as_array()
        .unwrap()
        .iter()
        .find(|p| p["id"] == id.as_str())
        .unwrap()
        .clone();
    assert_eq!(profile["name"], "Rehearsal room");
    assert_eq!(profile["eq"]["bands"][3]["gainDb"], -4.0);
    assert_eq!(profile["eq"]["trimDb"], 0.0);
    // Protect refuses switching, bypass and edits.
    let client = reqwest::Client::new();
    client
        .post(format!("{url}/protect"))
        .json(&json!({ "on": true }))
        .send()
        .await
        .unwrap();
    let locked = client
        .post(format!("{url}/venues/commands"))
        .json(&json!({ "expectedRevision": rebooted["revision"], "command": { "kind": "set_bypass", "bypass": false } }))
        .send()
        .await
        .unwrap();
    assert_eq!(locked.status(), 423);
    task.abort();
    let _ = std::fs::remove_file(&mapping);
    let _ = std::fs::remove_dir_all(mapping.with_extension("media"));
    let _ = std::fs::remove_dir_all(mapping.with_extension("presets"));
}

#[tokio::test]
async fn record_di_and_reamp_need_running_audio_and_say_so() {
    let (url, task, mapping) = start_with(true, true).await;
    let client = reqwest::Client::new();
    let state: Value = reqwest::get(format!("{url}/capture"))
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert!(state["job"].is_null());
    let record = client
        .post(format!("{url}/capture/record-di"))
        .send()
        .await
        .unwrap();
    assert_eq!(record.status(), 409);
    assert!(
        record.json::<Value>().await.unwrap()["error"]
            .as_str()
            .unwrap()
            .contains("Start the audio")
    );
    let reamp = client
        .post(format!("{url}/capture/reamp"))
        .json(&json!({ "source": "01JD2W8T3N8M4K6V0P7Q9R1S2T", "processing": "none" }))
        .send()
        .await
        .unwrap();
    assert_eq!(reamp.status(), 409);
    // Input processing has no default: leaving it out is refused.
    let unchosen = client
        .post(format!("{url}/capture/reamp"))
        .json(&json!({ "source": "01JD2W8T3N8M4K6V0P7Q9R1S2T" }))
        .send()
        .await
        .unwrap();
    assert_eq!(unchosen.status(), 400);
    let stop = client
        .post(format!("{url}/capture/stop"))
        .json(&json!({ "keep": true }))
        .send()
        .await
        .unwrap();
    assert_eq!(stop.status(), 409);
    task.abort();
    let _ = std::fs::remove_file(&mapping);
    let _ = std::fs::remove_dir_all(mapping.with_extension("media"));
    let _ = std::fs::remove_dir_all(mapping.with_extension("presets"));
}

#[cfg(unix)]
#[tokio::test]
async fn power_without_a_verified_capability_never_contacts_the_helper() {
    let root = std::env::temp_dir().join(format!(
        "gp-{}-{}",
        std::process::id(),
        NEXT.fetch_add(1, Ordering::Relaxed)
    ));
    std::fs::create_dir_all(&root).unwrap();
    let socket = root.join("control.sock");
    let helper = tokio::net::UnixListener::bind(&socket).unwrap();
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!(
        "http://{}/api/v1/device/network",
        listener.local_addr().unwrap()
    );
    let app = router(Config {
        debug_socket: None,
        device_socket: Some(socket),
        graph_worker: None,
        rig_worker: None,
        audio_worker: None,
        native_worker: None,
        shutdown: None,
        simulator: false,
        mapping_path: root.join("mappings.json"),
        preset_dir: root.join("presets"),
        media_dir: None,
        ui_dir: root.join("nonexistent"),
    })
    .unwrap();
    let task = tokio::spawn(async move {
        axum::serve(listener, app).await.unwrap();
    });
    let client = reqwest::Client::new();
    for body in [
        json!({"type":"power","action":"reboot"}),
        json!({"type":"power","action":"shutdown"}),
        json!({"type":"restart_storage","expected_mode":"locked"}),
    ] {
        let response = client.post(&url).json(&body).send().await.unwrap();
        assert_eq!(response.status(), 503);
        assert!(
            response.json::<Value>().await.unwrap()["error"]
                .as_str()
                .unwrap()
                .contains("Read device status")
        );
    }
    assert!(
        tokio::time::timeout(std::time::Duration::from_millis(50), helper.accept())
            .await
            .is_err(),
        "A write must not probe or command an unverified helper"
    );
    task.abort();
}

#[tokio::test]
async fn metronome_settings_follow_the_tempo_and_never_start_by_themselves() {
    let (url, task, path) = start(false).await;
    let c = reqwest::Client::new();
    let get = |p: &'static str| {
        let c = c.clone();
        let url = url.clone();
        async move {
            c.get(format!("{url}/{p}"))
                .send()
                .await
                .unwrap()
                .json::<Value>()
                .await
                .unwrap()
        }
    };
    let post = |body: Value| {
        let c = c.clone();
        let url = url.clone();
        async move {
            let response = c
                .post(format!("{url}/metronome"))
                .json(&body)
                .send()
                .await
                .unwrap();
            (
                response.status().as_u16(),
                response.json::<Value>().await.unwrap(),
            )
        }
    };
    let state = get("metronome").await;
    assert_eq!(state["on"], false);
    assert_eq!(state["settings"]["beats"], 4);

    // A new time signature and sound are saved; a new tempo becomes the Tap tempo.
    let mut settings = state["settings"].clone();
    settings["beats"] = json!(7);
    settings["unit"] = json!(8);
    settings["sound"] = json!("rim");
    settings["bpm_tenths"] = json!(1000);
    let (status, saved) = post(json!({
        "kind": "settings",
        "settings": settings,
        "expected_revision": state["revision"],
    }))
    .await;
    assert_eq!(status, 200, "{saved}");
    assert_eq!(saved["settings"]["beats"], 7);
    assert_eq!(saved["settings"]["bpm_tenths"], 1000);
    assert_eq!(saved["follows_tempo"], true);
    let tempo = get("tempo").await;
    assert_eq!(
        (tempo["source"].clone(), tempo["bpm"].clone()),
        (json!("tap"), json!(100.0))
    );

    // A stale revision is refused.
    let (status, _) = post(json!({
        "kind": "settings",
        "settings": settings,
        "expected_revision": state["revision"],
    }))
    .await;
    assert_eq!(status, 409);

    let (status, nudged) = post(json!({"kind": "nudge", "bpm": 1})).await;
    assert_eq!(status, 200, "{nudged}");
    assert_eq!(nudged["settings"]["bpm_tenths"], 1010);
    let (_, doubled) = post(json!({"kind": "scale", "factor": "double"})).await;
    assert_eq!(doubled["settings"]["bpm_tenths"], 2020);
    let (status, refused) = post(json!({"kind": "scale", "factor": "double"})).await;
    assert_eq!(status, 409);
    assert!(
        refused["error"].as_str().unwrap().contains("40 to 240"),
        "{refused}"
    );

    // Without running audio the click cannot start, and says why.
    let (status, refused) = post(json!({"kind": "start", "count_in": false})).await;
    assert_eq!(status, 409);
    assert!(
        refused["error"].as_str().unwrap().contains("Start audio"),
        "{refused}"
    );
    assert_eq!(get("metronome").await["on"], false);

    // After a restart the settings are kept and the click is off.
    task.abort();
    let _ = task.await;
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}/api/v1", listener.local_addr().unwrap());
    let app = router(Config {
        debug_socket: None,
        device_socket: None,
        graph_worker: None,
        rig_worker: None,
        audio_worker: None,
        native_worker: None,
        shutdown: None,
        simulator: false,
        mapping_path: path.clone(),
        preset_dir: path.with_extension("presets"),
        media_dir: None,
        ui_dir: PathBuf::from("nonexistent"),
    })
    .unwrap();
    let task = tokio::spawn(async move {
        axum::serve(listener, app).await.unwrap();
    });
    let reopened = reqwest::get(format!("{url}/metronome"))
        .await
        .unwrap()
        .json::<Value>()
        .await
        .unwrap();
    assert_eq!(reopened["on"], false);
    assert_eq!(reopened["settings"]["beats"], 7);
    assert_eq!(reopened["settings"]["sound"], "rim");
    task.abort();
}
