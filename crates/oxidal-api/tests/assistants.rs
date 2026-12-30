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

fn config(root: &std::path::Path) -> Config {
    Config {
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
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_program_connects_only_with_a_key_while_the_player_allows_it() {
    const SETTINGS: &str = "/api/v1/assistants";
    let root = std::env::temp_dir().join(format!("oxidal-assistants-{}", std::process::id()));
    let config = config(&root);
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

#[tokio::test(flavor = "multi_thread")]
async fn the_device_hands_out_its_skill_while_assistants_are_allowed() {
    let root = std::env::temp_dir().join(format!("oxidal-skill-{}", std::process::id()));
    let app = router(config(&root)).unwrap();
    let get = async |path: &str| {
        let request = Request::get(path).header("host", "127.0.0.1:3210");
        let request = request.body(Body::empty()).unwrap();
        let reply = app.clone().oneshot(request).await.unwrap();
        let status = reply.status();
        let bytes = axum::body::to_bytes(reply.into_body(), 1 << 24).await;
        (status, bytes.unwrap())
    };
    assert_eq!(get("/mcp?skill").await.0, StatusCode::FORBIDDEN);
    let on = json!({"action": "enable", "on": true});
    send(&app, "/api/v1/assistants", None, on).await;
    // Programs look for a message stream at the plain address.
    assert_eq!(get("/mcp").await.0, StatusCode::METHOD_NOT_ALLOWED);
    let (status, archive) = get("/mcp?skill").await;
    assert_eq!(status, StatusCode::OK);
    // Unpack it the way the command on the settings page does.
    let skills = root.join("skills");
    std::fs::create_dir_all(&skills).unwrap();
    std::fs::write(root.join("skill.tar"), &archive).unwrap();
    let done = std::process::Command::new("tar")
        .arg("-xf")
        .arg(root.join("skill.tar"))
        .arg("-C")
        .arg(&skills)
        .output()
        .unwrap();
    assert!(done.status.success() && done.stderr.is_empty(), "{done:?}");
    let source =
        std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../oxidal-mcp/skill/oxidal-presets");
    for page in [
        "SKILL.md",
        "references/songs.md",
        "references/oxidal/echo.md",
    ] {
        assert_eq!(
            std::fs::read(skills.join("oxidal-presets").join(page)).unwrap(),
            std::fs::read(source.join(page)).unwrap(),
            "{page}"
        );
    }
    std::fs::remove_dir_all(root).unwrap();
}

/// Two seconds of a quiet tone as a 16-bit stereo WAV.
fn wav(hz: f32) -> Vec<u8> {
    let sound: Vec<u8> = (0..96_000)
        .flat_map(|n| {
            let y = ((n as f32 * hz * std::f32::consts::TAU / 48_000.0).sin() * 8000.0) as i16;
            [y.to_le_bytes(), y.to_le_bytes()].concat()
        })
        .collect();
    let mut file = b"RIFF".to_vec();
    file.extend((36 + sound.len() as u32).to_le_bytes());
    file.extend(b"WAVEfmt \x10\0\0\0\x01\0\x02\0");
    file.extend(48_000u32.to_le_bytes());
    file.extend(192_000u32.to_le_bytes());
    file.extend(b"\x04\0\x10\0data");
    file.extend((sound.len() as u32).to_le_bytes());
    file.extend(sound);
    file
}

#[tokio::test(flavor = "multi_thread")]
async fn a_program_sends_songs_and_stems_from_the_players_computer() {
    const SETTINGS: &str = "/api/v1/assistants";
    let root = std::env::temp_dir().join(format!("oxidal-send-song-{}", std::process::id()));
    std::fs::create_dir_all(&root).unwrap();
    let app = router(Config {
        media_dir: Some(root.join("media")),
        ..config(&root)
    })
    .unwrap();
    let on = json!({"action": "enable", "on": true});
    send(&app, SETTINGS, None, on.clone()).await;
    let mut keys = Vec::new();
    let mut made = Value::Null;
    for access in ["look", "create"] {
        let add = json!({"action": "add", "name": access, "program": "other", "access": access});
        made = send(&app, SETTINGS, None, add).await.1;
        keys.push(made["key"].as_str().unwrap().to_owned());
    }
    let ask = async |key: &str, tool: &str, args: Value| {
        let call = json!({"jsonrpc": "2.0", "id": 1, "method": "tools/call",
            "params": {"name": tool, "arguments": args}});
        let result = send(&app, "/mcp", Some(key), call).await.1["result"].take();
        let said = result["content"][0]["text"]
            .as_str()
            .unwrap_or("")
            .to_owned();
        if result["isError"] == true {
            return Err(said);
        }
        Ok(serde_json::from_str::<Value>(&said).unwrap())
    };
    let call = async |key: &str, args: Value| ask(key, "send_song", args).await;
    // The real command, against the real server.
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = format!("http://{}/mcp", listener.local_addr().unwrap());
    let served = app.clone();
    tokio::spawn(async move { axum::serve(listener, served).await });
    let run = async |command: &str, file: &std::path::Path| {
        let command = command
            .replace("FILE", file.to_str().unwrap())
            .replace("ADDRESS", &address);
        let done = tokio::process::Command::new("sh")
            .args(["-c", &command])
            .output()
            .await
            .unwrap();
        String::from_utf8(done.stdout).unwrap() + &String::from_utf8_lossy(&done.stderr)
    };
    let settled = async |key: &str, id: &str| {
        for _ in 0..200 {
            let state = call(key, json!({"uploads": [id]})).await.unwrap();
            if state["uploads"][0]["state"] != "preparing" {
                return state["uploads"][0].clone();
            }
            tokio::time::sleep(std::time::Duration::from_millis(50)).await;
        }
        panic!("the song was never ready");
    };
    let (look, create) = (&keys[0], &keys[1]);
    let song = root.join("My \"quiet\" song.wav");
    std::fs::write(&song, wav(220.0)).unwrap();
    let bytes = std::fs::metadata(&song).unwrap().len();
    // The path is typed inside double quotes, as the tool asks.
    let plain = root.join("song.wav");
    std::fs::copy(&song, &plain).unwrap();
    let file = json!({"files": [{"name": "My song.wav", "bytes": bytes}]});
    assert!(call(look, file.clone()).await.is_err());
    for wrong in [
        json!({"files": [{"name": "song.flac", "bytes": 9}]}),
        json!({"files": [{"name": "../song.wav", "bytes": 9}]}),
        json!({"files": [{"name": "song.wav"}]}),
        json!({}),
    ] {
        assert!(call(create, wrong.clone()).await.is_err(), "{wrong}");
    }
    let opened = call(create, file.clone()).await.unwrap();
    let id = opened["uploads"][0]["upload"].as_str().unwrap();
    let command = opened["uploads"][0]["command"].as_str().unwrap();
    assert!(!command.contains(create.as_str()) && !command.contains("My song"));
    // A code fits only its own upload.
    let changed = command.replace(id, "01ARZ3NDEKTSV4RRFFQ69G5FAV");
    assert!(run(&changed, &plain).await.contains("0 of 1 pieces sent"));
    assert!(run(command, &plain).await.contains("1 of 1 pieces sent"));
    let ready = settled(create, id).await;
    assert_eq!(ready["state"], "ready", "{ready}");
    assert_eq!(ready["title"], "My song");
    // The same file again is offered, not doubled.
    let again = call(create, file.clone()).await.unwrap();
    let twice = again["uploads"][0]["upload"].as_str().unwrap();
    run(again["uploads"][0]["command"].as_str().unwrap(), &plain).await;
    let found = settled(create, twice).await;
    assert_eq!(
        (&found["state"], &found["id"]),
        (&json!("already in Oxidal"), &ready["id"])
    );
    call(create, json!({"uploads": [twice], "copy": true}))
        .await
        .unwrap();
    let copy = settled(create, twice).await;
    assert_eq!(copy["state"], "ready");
    assert_ne!(copy["id"], ready["id"]);
    // A title takes the place of one file's name, never of several.
    let named = json!({"files": [{"name": "Mix 3.wav", "bytes": bytes}], "title": "Night/Day"});
    let named = call(create, named).await.unwrap();
    assert_eq!(named["uploads"][0]["title"], "Night-Day");
    let two = json!([{"name": "a.wav", "bytes": 9}, {"name": "b.wav", "bytes": 9}]);
    let two = call(create, json!({"files": two, "title": "Both"})).await;
    assert!(two.unwrap_err().contains("one file"));
    // A song can stay whole and still carry its chord sheet.
    let sheet = json!({"title": "My song", "text": "{start_of_verse}\n[Am]la\n{end_of_verse}"});
    let whole = json!({"song": ready["id"], "without": [], "chord_sheet": sheet});
    let done = ask(create, "prepare_song", whole.clone()).await.unwrap();
    assert_eq!(done["finished"], true, "{done}");
    assert!(
        done.to_string()
            .contains("Joined the chord sheet to the song."),
        "{done}"
    );
    let again = ask(create, "prepare_song", whole).await.unwrap();
    assert!(
        again
            .to_string()
            .contains("The song already shows this chord sheet."),
        "{again}"
    );
    // In a session, adding something new needs no second yes. Other lasting effects do.
    let begin = json!({"action": "begin", "name": "Song"});
    ask(create, "session", begin).await.unwrap();
    let sheet = json!({"title": "Second sheet", "text": "[Dm]la"});
    let added = ask(create, "prepare_song", json!({"chord_sheet": sheet}));
    let added = added.await.unwrap();
    assert!(
        added["after_undo"].as_str().unwrap().contains("remain"),
        "{added}"
    );
    let taste = json!({"note": "Likes dark echoes"});
    let refused = ask(create, "remember_taste", taste.clone()).await;
    assert!(refused.unwrap_err().contains("confirm_consequences"));
    let mut agreed = taste;
    agreed["confirm_consequences"] = json!(true);
    ask(create, "remember_taste", agreed).await.unwrap();
    // The same file as a dry take is another thing, at its own level.
    let mut dry = file.clone();
    dry["files"][0]["dry"] = json!(true);
    let opened = call(create, dry.clone()).await.unwrap();
    run(opened["uploads"][0]["command"].as_str().unwrap(), &plain).await;
    let id = opened["uploads"][0]["upload"].as_str().unwrap();
    let take = settled(create, id).await;
    assert_eq!(take["state"], "ready", "{take}");
    let list = Request::get("/api/v1/media").header("host", "127.0.0.1:3210");
    let list = app.clone().oneshot(list.body(Body::empty()).unwrap());
    let body = axum::body::to_bytes(list.await.unwrap().into_body(), 1 << 24).await;
    let library: Value = serde_json::from_slice(&body.unwrap()).unwrap();
    let mut assets = library["assets"].as_array().unwrap().iter();
    let kept = assets.find(|a| a["id"] == take["id"]).unwrap();
    assert_eq!(
        (&kept["kind"], &kept["title"]),
        (&json!("di"), &json!("My song"))
    );
    assert_eq!(kept["playback"]["trim_db"], 0.0, "{kept}");
    dry["files"][0]["stem"] = json!(true);
    let both = call(create, dry).await.unwrap();
    assert_eq!(both["uploads"][0]["state"], "refused");
    // Parts become one song, already split.
    let mut stems = Vec::new();
    for (part, hz) in [("drums", 110.0), ("guitar", 330.0)] {
        let path = root.join(format!("{part}.wav"));
        std::fs::write(&path, wav(hz)).unwrap();
        let file =
            json!({"files": [{"name": format!("{part}.wav"), "bytes": bytes, "stem": true}]});
        let opened = call(create, file).await.unwrap();
        run(opened["uploads"][0]["command"].as_str().unwrap(), &path).await;
        let id = &opened["uploads"][0]["upload"];
        let state = settled(create, id.as_str().unwrap()).await;
        assert_eq!(state["state"], "received");
        stems.push(json!({"part": part, "upload": id}));
    }
    let joined = call(create, json!({"title": "Two parts", "stems": stems}))
        .await
        .unwrap();
    assert_eq!(joined["title"], "Two parts", "{joined}");
    // A file longer than one piece goes on where it stopped.
    let long = root.join("long.mp3");
    std::fs::write(&long, vec![7u8; 2_500_000]).unwrap();
    let file = json!({"files": [{"name": "long.mp3", "bytes": 2_500_000}]});
    let opened = call(create, file).await.unwrap();
    let id = opened["uploads"][0]["upload"].as_str().unwrap();
    let command = opened["uploads"][0]["command"].as_str().unwrap();
    let first = command.replace("-lt 3 ", "-lt 1 ");
    run(&first, &long).await;
    let half = call(create, json!({"uploads": [id]})).await.unwrap();
    assert_eq!(half["uploads"][0]["received_percent"], 40);
    let rest = half["uploads"][0]["command"].as_str().unwrap();
    assert!(rest.starts_with("n=1;"), "{rest}");
    // Taking the program off the list stops its uploads too.
    let remove = json!({"action": "remove", "id": made["assistants"][1]["id"]});
    let off = json!({"action": "enable", "on": false});
    send(&app, SETTINGS, None, off).await;
    assert!(run(rest, &long).await.contains("1 of 3 pieces sent"));
    send(&app, SETTINGS, None, on).await;
    assert!(run(rest, &long).await.contains("3 of 3 pieces sent"));
    // Bytes that are no music fail with a reason and leave no song.
    let broken = settled(create, id).await;
    assert_eq!(broken["state"], "failed", "{broken}");
    assert!(broken["reason"].is_string());
    let opened = call(
        create,
        json!({"files": [{"name": "b.wav", "bytes": bytes}]}),
    )
    .await
    .unwrap();
    send(&app, SETTINGS, None, remove).await;
    let late = run(opened["uploads"][0]["command"].as_str().unwrap(), &plain).await;
    assert!(late.contains("0 of 1 pieces sent"), "{late}");
    std::fs::remove_dir_all(root).unwrap();
}
