// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! AI assistants: the switch, keys, access and the connection itself.
use axum::{
    Router,
    body::Body,
    http::{Request, StatusCode},
};
use oxidal_api::{Config, router};
use serde_json::{Value, json};
use tower::ServiceExt;

async fn send(app: &Router, path: &str, key: Option<&str>, body: Value) -> (StatusCode, Value) {
    let mut request = Request::post(path)
        .header("host", "127.0.0.1:3210")
        .header("content-type", "application/json");
    if let Some(key) = key {
        request = request.header("authorization", format!("Bearer {key}"));
    }
    let request = request.body(Body::from(body.to_string())).unwrap();
    let reply = app.clone().oneshot(request).await.unwrap();
    let status = reply.status();
    let bytes = axum::body::to_bytes(reply.into_body(), 1 << 24)
        .await
        .unwrap();
    (
        status,
        serde_json::from_slice(&bytes).unwrap_or(Value::Null),
    )
}

#[tokio::test(flavor = "multi_thread")]
async fn a_program_connects_only_with_a_key_while_the_player_allows_it() {
    const SETTINGS: &str = "/api/v1/assistants";
    let root = std::env::temp_dir().join(format!("oxidal-assistants-{}", std::process::id()));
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
        preset_dir: root.join("presets"),
        media_dir: None,
        ui_dir: root.join("ui"),
    };
    let app = router(config.clone()).unwrap();
    let list = json!({"jsonrpc": "2.0", "id": 1, "method": "tools/list"});
    let (_, made) = send(
        &app,
        SETTINGS,
        None,
        json!({"action": "add", "name": " Studio ", "program": "claude", "access": "look"}),
    )
    .await;
    let key = made["key"].as_str().unwrap();
    assert_eq!(made["assistants"][0]["name"], "Studio");
    // Off until the player turns it on, even with a key.
    assert_eq!(made["enabled"], false);
    let refused = StatusCode::UNAUTHORIZED;
    assert_eq!(send(&app, "/mcp", Some(key), list.clone()).await.0, refused);
    send(
        &app,
        SETTINGS,
        None,
        json!({"action": "enable", "on": true}),
    )
    .await;
    for wrong in [None, Some("oxidal_wrong"), Some("")] {
        assert_eq!(send(&app, "/mcp", wrong, list.clone()).await.0, refused);
    }
    // The key works after a restart, reaches the device's own data, and sees
    // only what its access allows.
    let app = router(config).unwrap();
    let (status, tools) = send(&app, "/mcp", Some(key), list.clone()).await;
    assert_eq!(status, StatusCode::OK);
    let tools = tools["result"]["tools"].as_array().unwrap().clone();
    let lists = |name: &str| tools.iter().any(|tool| tool["name"] == name);
    assert!(lists("find_preset") && !lists("build_preset"));
    let call = json!({"jsonrpc": "2.0", "id": 2, "method": "tools/call",
        "params": {"name": "find_preset", "arguments": {"query": "clean"}}});
    let (_, found) = send(&app, "/mcp", Some(key), call).await;
    assert_ne!(found["result"]["isError"], true, "{found}");
    assert_eq!(
        send(&app, "/mcp", Some(key), json!([])).await.0,
        StatusCode::BAD_REQUEST
    );
    // The key is shown once and never stored.
    let kept = std::fs::read_to_string(root.join("presets/assistants.json")).unwrap();
    assert!(!kept.contains(key));
    let id = &made["assistants"][0]["id"];
    let (_, left) = send(&app, SETTINGS, None, json!({"action": "remove", "id": id})).await;
    assert_eq!(left["assistants"], json!([]));
    assert_eq!(left["key"], Value::Null);
    assert_eq!(send(&app, "/mcp", Some(key), list).await.0, refused);
    std::fs::remove_dir_all(root).unwrap();
}
