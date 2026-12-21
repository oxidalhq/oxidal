// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Native process main thread owns JUCE. A bounded reader queue leaves the owner free to pump/expire.
use oxidal_tone3000::{
    editor::Editor,
    protocol::{WorkerReply, WorkerRequest},
};
use std::{
    io::{BufRead, Write},
    sync::mpsc,
    time::Duration,
};
/// One-shot, non-PCM creation of a preset from a staged model.
fn create_from_model(render_only: bool) -> Result<(), Box<dyn std::error::Error>> {
    #[derive(serde::Deserialize)]
    #[serde(deny_unknown_fields)]
    struct Request {
        name: String,
        asset: String,
    }
    let mut bytes = vec![];
    std::io::Read::take(std::io::stdin().lock(), 4097).read_until(b'\n', &mut bytes)?;
    if bytes.len() > 4096 || bytes.last() != Some(&b'\n') {
        return Err("Invalid model preset request".into());
    }
    let request: Request = serde_json::from_slice(&bytes)?;
    let root = std::path::PathBuf::from(std::env::var("OXIDAL_PRESET_DIR")?);
    if render_only {
        let preset = oxidal_tone3000::factory_voice::render(&root, &request.name, &request.asset)?;
        std::io::stdout().lock().write_all(&preset)?;
    } else {
        let id = oxidal_tone3000::factory_voice::create(&root, &request.name, &request.asset)?;
        println!("{id}");
    }
    std::io::stdout().flush()?;
    Ok(())
}
/// List, or fill in, the captures a library preset only names (one request line on stdin).
fn named_captures(complete: bool) -> Result<(), Box<dyn std::error::Error>> {
    #[derive(serde::Deserialize)]
    #[serde(deny_unknown_fields)]
    struct Request {
        kind: String,
        id: String,
        #[serde(default)]
        name: String,
        #[serde(default)]
        assignments: Vec<oxidal_audio::lifecycle::ModelAssignment>,
        #[serde(default)]
        remove: Vec<String>,
    }
    let mut bytes = vec![];
    std::io::Read::take(std::io::stdin().lock(), 65537).read_until(b'\n', &mut bytes)?;
    if bytes.len() > 65536 || bytes.last() != Some(&b'\n') {
        return Err("Invalid named-capture request".into());
    }
    let request: Request = serde_json::from_slice(&bytes)?;
    let root = std::path::PathBuf::from(std::env::var("OXIDAL_PRESET_DIR")?);
    let (preset, source) = match request.kind.as_str() {
        "original" => (
            oxidal_presets::Store::new(root.clone()).original(&request.id)?,
            Some(request.id.as_str()),
        ),
        "owned" => (
            oxidal_presets::OwnedStore::new(root.join("owned"))
                .read(&request.id)?
                .1,
            None,
        ),
        _ => return Err("Unknown preset kind".into()),
    };
    let mut out = std::io::stdout().lock();
    if complete {
        let id = oxidal_tone3000::linked_captures::complete(
            &root,
            &preset,
            &request.name,
            source,
            &request.assignments,
            &request.remove,
        )?;
        writeln!(out, "{id}")?;
    } else {
        let named = oxidal_tone3000::linked_captures::named(&preset)?;
        writeln!(out, "{}", serde_json::to_string(&named)?)?;
    }
    out.flush()?;
    Ok(())
}
fn main() -> Result<(), Box<dyn std::error::Error>> {
    match std::env::args().nth(1).as_deref() {
        Some("--engine-info") => {
            // Read-only: which engine runs A2 captures. Loads no model.
            let report = oxidal_tone3000::engine_info()?;
            let engine = oxidal_tone3000::protocol::CaptureEngine::from_native(&report)
                .ok_or("Invalid native engine report")?;
            println!("{}", serde_json::to_string(&engine)?);
            return Ok(());
        }
        Some("--create-from-model") => return create_from_model(false),
        Some(mode @ ("--named-captures" | "--complete-captures")) => {
            // One plain line the daemon can show the player.
            if let Err(error) = named_captures(mode == "--complete-captures") {
                eprintln!("Error: {error}");
                std::process::exit(1);
            }
            return Ok(());
        }
        Some("--render-model") => {
            oxidal_audio::realtime::background_owner();
            return create_from_model(true);
        }
        _ => {}
    }
    let root = std::path::PathBuf::from(std::env::var("OXIDAL_PRESET_DIR")?);
    let mut editor = Editor::new(root)?;
    let (tx, rx) = mpsc::sync_channel(1);
    std::thread::spawn(move || {
        let mut input = std::io::stdin().lock();
        loop {
            let mut bytes = vec![];
            // Take limits line allocation even if the sender does not terminate a malformed frame.
            let mut limited = std::io::Read::take(&mut input, 65537);
            match limited.read_until(b'\n', &mut bytes) {
                Ok(0) | Err(_) => break,
                Ok(_) if bytes.len() > 65536 || bytes.last() != Some(&b'\n') => break,
                Ok(_) => {
                    if tx
                        .send(serde_json::from_slice::<WorkerRequest>(&bytes))
                        .is_err()
                    {
                        break;
                    }
                }
            }
        }
    });
    let mut output = std::io::stdout().lock();
    loop {
        editor.tick()?;
        let request = match rx.recv_timeout(Duration::from_millis(20)) {
            Ok(r) => r,
            Err(mpsc::RecvTimeoutError::Timeout) => continue,
            Err(mpsc::RecvTimeoutError::Disconnected) => break,
        };
        let result = match request {
            Ok(WorkerRequest::State) => editor.snapshot(),
            Ok(WorkerRequest::Command { command }) => editor.command(command),
            Err(_) => Err("Invalid native request".into()),
        };
        let reply = match result {
            Ok(s) => WorkerReply::State(Box::new(s)),
            Err(error) => WorkerReply::Error { error },
        };
        serde_json::to_writer(&mut output, &reply)?;
        output.write_all(b"\n")?;
        output.flush()?;
    }
    Ok(())
}
