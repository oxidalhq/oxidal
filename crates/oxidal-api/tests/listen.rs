// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! How hard a dry recording is played into a preset. A stand-in for the rig
//! worker keeps the request it gets, so no audio device or plug-in is needed.
//! @see docs/ai-assistants.md#let-it-listen
#![cfg(unix)]
use axum::{
    Router,
    body::{Body, to_bytes},
    http::Request,
};
use oxidal_api::{
    Config,
    media::{MediaKind, MediaManifest, MediaPlayback, MediaRender, Store},
    router,
};
use serde_json::{Value, json};
use std::{os::unix::fs::PermissionsExt, path::Path, time::Duration};
use tower::ServiceExt;

const RATE: u32 = 48_000;

async fn ask(app: &Router, method: &str, path: &str, body: Value) -> (u16, Value) {
    let request = Request::builder()
        .method(method)
        .uri(format!("/api/v1/{path}"))
        .header("Host", "127.0.0.1")
        .header("Content-Type", "application/json")
        .body(match body {
            Value::Null => Body::empty(),
            body => Body::from(body.to_string()),
        })
        .unwrap();
    let response = app.clone().oneshot(request).await.unwrap();
    let status = response.status().as_u16();
    let bytes = to_bytes(response.into_body(), 1 << 20).await.unwrap();
    (status, serde_json::from_slice(&bytes).unwrap_or_default())
}

/// Three seconds of a generated note. `stored` is the peak in the manifest.
fn take(store: &Store, peak: f32, stored: Option<f64>, provenance: Option<Value>) -> String {
    let staging = store.stage().unwrap();
    let file = format!("play-{RATE}.f32");
    let note: Vec<u8> = (0..3 * RATE)
        .map(|i| (std::f32::consts::TAU * i as f32 / 48.0).sin() * peak)
        .flat_map(f32::to_le_bytes)
        .collect();
    std::fs::write(staging.file(&file).unwrap(), note).unwrap();
    let manifest = MediaManifest {
        schema: 1,
        id: staging.id.clone(),
        kind: MediaKind::Di,
        title: "Generated note".into(),
        created_at: "2027-01-01T00:00:00.000Z".into(),
        source: None,
        renders: vec![MediaRender {
            file,
            rate: RATE,
            channels: 1,
            frames: u64::from(3 * RATE),
            sha256: "0".repeat(64),
            resampler: None,
            peak_dbfs: stored,
            loudness_lufs: None,
        }],
        playback: MediaPlayback { trim_db: 0.0 },
        provenance,
    };
    let id = manifest.id.clone();
    store.finalize(staging, &manifest).unwrap();
    id
}

fn recorded(profile: Option<&str>, trim: f32) -> Option<Value> {
    Some(json!({"kind": "record_di",
        "input": {"guitar_profile": profile, "input_trim_db": trim, "gate_db": null}}))
}

fn preset(root: &Path) -> String {
    let edge = |port| json!({"from":{"node":"in","port":port},"to":{"node":"out","port":port}});
    let manifest = json!({
        "format":"oxidal.preset","formatVersion":1,
        "id":"0b8f8d4e-9a39-4a43-a0f2-3c8f3b6d9a12","name":"Straight through",
        "tone3000":{"instances":[]},"resources":[],"requiredExtensions":[],"extensions":{},
        "oxidal":{"graph":{"nodes":[
            {"id":"in","kind":"input","audioInputs":0,"audioOutputs":2},
            {"id":"out","kind":"output","audioInputs":2,"audioOutputs":0}],
            "edges":[edge(0),edge(1)]},"lv2":[],"recall":{"tails":"cut"}}
    });
    let bundle = oxidal_presets::Bundle::from_parts(
        serde_json::to_vec(&manifest).unwrap(),
        Default::default(),
    )
    .unwrap();
    oxidal_presets::BundleStore::new(root.join("presets/bundles"))
        .save(&bundle)
        .unwrap()
}

#[tokio::test]
async fn a_recording_is_played_as_hard_as_a_calibrated_guitar() {
    let root = std::env::temp_dir().join(format!("oxidal-playing-{}", std::process::id()));
    std::fs::create_dir_all(root.join("presets")).unwrap();
    let asked = root.join("asked.json");
    let worker = root.join("worker");
    std::fs::write(
        &worker,
        format!(
            "#!/bin/sh\n[ \"$1\" = --listen ] || exit 1\ncat > '{}'\nprintf '{{\"Ok\":{{\"rate\":48000,\"input_peak_dbfs\":-28.0}}}}\\n'\n",
            asked.display()
        ),
    )
    .unwrap();
    std::fs::set_permissions(&worker, std::fs::Permissions::from_mode(0o755)).unwrap();
    let revision = preset(&root);
    let store = Store::open(root.join("media")).unwrap();
    // Half of full scale is -6 dBFS.
    let imported = take(&store, 0.5, Some(-6.0), None);
    let older = take(&store, 0.5, None, None);
    let quiet = take(&store, 0.0001, None, None);
    let silent = take(&store, 0.0, None, None);
    let soft = take(&store, 0.01, None, recorded(None, 3.5));
    let profiled = take(&store, 0.5, None, recorded(Some("Blue"), 3.5));
    let forgotten = take(&store, 0.5, None, recorded(Some("Sold"), 3.5));
    drop(store);
    let app = router(Config {
        debug_socket: None,
        device_socket: None,
        graph_worker: None,
        rig_worker: Some(worker),
        audio_worker: None,
        native_worker: None,
        shutdown: None,
        simulator: false,
        mapping_path: root.join("mapping.json"),
        preset_dir: root.join("presets"),
        media_dir: Some(root.join("media")),
        ui_dir: root.join("ui"),
    })
    .unwrap();
    let (status, answer) = ask(
        &app,
        "POST",
        "guitars",
        json!({"reference": null, "active": null, "guitars": [
            {"id": "blue", "name": "Blue", "trim_db": -7.5, "peak_dbfs": null}]}),
    )
    .await;
    assert_eq!(status, 200, "{answer}");

    // Only the choice of interface is needed. The stand-in cannot play.
    let input = json!({"endpoint":"hw:CARD=Test,DEV=0","direction":"capture","sample_rate":RATE,
        "channels":2,"format":"s16","period_frames":128,"periods":3});
    let mut output = input.clone();
    output["direction"] = json!("playback");
    let (_, rig) = ask(&app, "GET", "rig-audio", Value::Null).await;
    let (status, answer) = ask(
        &app,
        "POST",
        "rig-audio",
        json!({"session": rig["session"], "expected_revision": rig["revision"],
            "action": {"kind": "start", "settings": {"revision": revision, "stream":
                {"input": input, "output": output, "input_map": [0, 1], "output_map": [0, 1], "hear_yourself": false}}}}),
    )
    .await;
    assert_eq!(status, 200, "{answer}");
    tokio::time::timeout(Duration::from_secs(10), async {
        while ask(&app, "GET", "rig-audio", Value::Null).await.1["phase"] != "failed" {
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    })
    .await
    .expect("The stand-in worker should not start");

    // Each trim goes to listening, then to a comparison of three sounds.
    for (name, recording, listening, comparing) in [
        (
            "imported, peak in the manifest",
            &imported,
            -12.0,
            Some(0.0),
        ),
        (
            "no stored peak, read from the file",
            &older,
            -11.98,
            Some(0.0),
        ),
        (
            "almost silent, held at the highest trim",
            &quiet,
            24.0,
            None,
        ),
        ("silent, held at the highest trim", &silent, 24.0, None),
        ("recorded softly without a profile", &soft, 3.5, Some(3.5)),
        ("recorded with a profile", &profiled, -7.5, Some(-7.5)),
        (
            "recorded with a profile that is gone",
            &forgotten,
            3.5,
            Some(3.5),
        ),
    ] {
        for playing in [0.0, -10.0, 6.0] {
            let mut body =
                json!({"kind": "rig", "revision": revision, "recording": recording, "seconds": 2});
            if playing != 0.0 {
                body["playing_db"] = json!(playing);
            }
            let (status, heard) = ask(&app, "POST", "listen", body).await;
            assert_eq!(status, 200, "{name}: {heard}");
            assert_eq!(heard["input_peak_dbfs"], -28.0);
            let sent: Value = serde_json::from_slice(&std::fs::read(&asked).unwrap()).unwrap();
            let gain = sent["guitar"]["gain_db"].as_f64().unwrap();
            assert!(
                (gain - listening - playing).abs() < 0.01,
                "{name} at {playing}: {gain}"
            );
        }
        let (status, checked) = ask(
            &app,
            "POST",
            "audition",
            json!({"action": "inspect", "passage": {"recording": recording, "guitar": "Test",
                "pickup": "Bridge", "tuning": "E", "level": "Hard", "passage": "Note",
                "start": 0, "seconds": 2}}),
        )
        .await;
        // A comparison refuses a silent passage.
        match comparing {
            Some(trim) => assert_eq!(checked["trim_db"], trim, "{name}: {checked}"),
            None => assert_eq!(status, 409, "{name}: {checked}"),
        }
    }

    // Without a recording, the test phrase is played softer or harder.
    for (playing, peak) in [(0.0, -18.0), (-10.0, -28.0), (-24.0, -42.0), (6.0, -12.0)] {
        let body = json!({"kind": "rig", "revision": revision, "playing_db": playing});
        assert_eq!(ask(&app, "POST", "listen", body).await.0, 200);
        let sent: Value = serde_json::from_slice(&std::fs::read(&asked).unwrap()).unwrap();
        assert_eq!(sent["guitar"], Value::Null);
        assert_eq!(sent["phrase_peak_db"], peak);
    }
    std::fs::remove_file(&asked).unwrap();
    for playing in [-24.1, 6.1, 1e30] {
        let body = json!({"kind": "rig", "revision": revision, "playing_db": playing});
        let (status, refused) = ask(&app, "POST", "listen", body).await;
        assert_eq!(status, 422);
        assert!(
            refused["error"].as_str().unwrap().contains("-24 to 6"),
            "{refused}"
        );
    }
    assert!(!asked.exists(), "nothing may be played after a refusal");
    drop(app);
    std::fs::remove_dir_all(root).unwrap();
}
