#!/usr/bin/env rust-script
//! Checks the sound of presets that are saved on a development Pi.
//!
//! `rust-script scripts/sound-check.rs [options] <part of a name or revision>…`
//!
//! Each preset plays in the background, from files. Nothing is saved, loaded or
//! heard on the Pi, and a rig that plays keeps playing. See docs/audio-tests.md.
//!
//! ```cargo
//! [dependencies]
//! serde_json = "1"
//! ```
// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

use serde_json::{Value, json};
use std::{
    error::Error,
    io::Write,
    path::{Path, PathBuf},
    process::{Command, Stdio},
};

type Result<T> = std::result::Result<T, Box<dyn Error>>;
const HELP: &str = "rust-script scripts/sound-check.rs [--recording ID] [--start SECONDS] [--prove] [--no-build] [--out FILE] <part of a name or revision>…

  --recording  A dry guitar recording from the Library. Without it, a made-up string plays.
  --start      Where five seconds with playing start in the recording. Usually 0.
  --prove      Also plants known faults, to prove that the checks find them.
  --no-build   Uses the program that an earlier run left on the Pi.
  --out        Also writes every reading to this file, as JSON.

  OXIDAL_PI sets the SSH target.";
/// Memory, so that no take wears the card.
const WORK: &str = "/tmp/oxidal-sound-check";

fn pi() -> String {
    std::env::var("OXIDAL_PI").unwrap_or_else(|_| "oxidal-admin@oxidal.local".into())
}
fn ssh(command: &str, input: &[u8]) -> Result<Vec<u8>> {
    let mut child = Command::new("ssh")
        .args(["-o", "BatchMode=yes", &pi(), command])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()?;
    child.stdin.take().ok_or("No input")?.write_all(input)?;
    let done = child.wait_with_output()?;
    if !done.status.success() {
        let why = String::from_utf8_lossy(&done.stderr);
        let end: String = why.chars().rev().take(600).collect();
        return Err(end.chars().rev().collect::<String>().into());
    }
    Ok(done.stdout)
}
fn api(path: &str) -> Result<Value> {
    let found = ssh(
        &format!("curl -sf http://127.0.0.1:3210/api/v1/{path}"),
        b"",
    )?;
    Ok(serde_json::from_slice(&found)?)
}
fn build(root: &Path) -> Result<()> {
    let image = "oxidal-pi-build:rust-1.95-bookworm-native-v3";
    let local = root.join(".local/deploy-local");
    let mount = |from: PathBuf, to: &str| format!("{}:{to}", from.display());
    let done = Command::new("docker")
        .args(["run", "--rm", "--platform", "linux/arm64", "-w", "/src"])
        .args(["-v", &mount(root.to_owned(), "/src:ro")])
        .args(["-v", &mount(local.join("target"), "/target")])
        .args(["-v", &mount(local.join("tone3000"), "/tone:ro")])
        .args(["-v", "oxidal-pi-cargo-registry:/usr/local/cargo/registry"])
        .args([
            "-e",
            "OXIDAL_TONE3000_LIB_DIR=/tone",
            "-e",
            "OXIDAL_TONE3000_RELOCATABLE=1",
        ])
        .args([
            "-e",
            "RUSTUP_TOOLCHAIN=1.95.0-aarch64-unknown-linux-gnu",
            "-e",
            "CARGO_BUILD_JOBS=5",
        ])
        .args([
            image,
            "cargo",
            "build",
            "--release",
            "--locked",
            "-p",
            "oxidal-engine",
        ])
        .args([
            "--example",
            "sound_check",
            "--features",
            "native",
            "--target-dir",
            "/target/bins",
        ])
        .status()?;
    if !done.success() {
        return Err(
            "The build failed. Run pnpm deploy:local bins --build-only once, which prepares it."
                .into(),
        );
    }
    let program = std::fs::read(local.join("target/bins/release/examples/sound_check"))?;
    ssh(
        &format!(
            "mkdir -p {WORK} && cat > {WORK}/new && chmod +x {WORK}/new && mv {WORK}/new {WORK}/sound_check"
        ),
        &program,
    )?;
    Ok(())
}
/// The dry sound on the Pi, as one channel of 32-bit samples.
fn guitar(id: &str) -> Result<String> {
    if !id.chars().all(|c| c.is_ascii_alphanumeric()) {
        return Err("A recording's ID holds only letters and numbers".into());
    }
    let folder = format!("/var/lib/oxidal/media/assets/{id}");
    let about: Value =
        serde_json::from_slice(&ssh(&format!("sudo -n cat {folder}/manifest.json"), b"")?)?;
    let sound = ssh(&format!("sudo -n cat {folder}/play-48000.f32"), b"")?;
    let trim = about["provenance"]["input"]["input_trim_db"]
        .as_f64()
        .unwrap_or(0.0);
    let gain = 10f64.powf(trim / 20.0) as f32;
    let channels = about["channels"].as_u64().unwrap_or(1).max(1) as usize;
    let mono: Vec<u8> = sound
        .chunks_exact(4 * channels)
        .take(48_000 * 140)
        .flat_map(|frame| {
            (f32::from_le_bytes([frame[0], frame[1], frame[2], frame[3]]) * gain).to_le_bytes()
        })
        .collect();
    let path = format!("{WORK}/{id}.f32");
    ssh(&format!("cat > {path}"), &mono)?;
    Ok(path)
}
fn number(value: &Value) -> String {
    value
        .as_f64()
        .map_or_else(|| "-".into(), |v| format!("{v:.1}"))
}
fn show(name: &str, report: &Value) -> usize {
    println!("\n{name}");
    println!(
        "  {:<24}{:>9}{:>9}{:>9}{:>9}{:>9}",
        "Scene", "playing", "hiss", "touch", "mono", "phone"
    );
    for scene in report["scenes"].as_array().into_iter().flatten() {
        let cells = [
            "playing_db",
            "pause_db",
            "touch_range_db",
            "mono_loss_db",
            "phone_db",
        ];
        let row: String = cells
            .iter()
            .map(|c| format!("{:>9}", number(&scene[*c])))
            .collect();
        println!("  {:<24}{row}", scene["scene"].as_str().unwrap_or(""));
    }
    let found = report["findings"].as_array().cloned().unwrap_or_default();
    for finding in &found {
        let kind = if finding["fault"] == true {
            "FAULT"
        } else {
            "note"
        };
        let text = |key: &str| finding[key].as_str().unwrap_or("").to_owned();
        println!("  {kind:<6}{}: {}", text("place"), text("text"));
    }
    found.iter().filter(|f| f["fault"] == true).count()
}

fn main() -> Result<()> {
    let (mut wanted, mut recording, mut start, mut out) = (Vec::new(), None, 0.0, None);
    let (mut prove, mut fresh) = (false, true);
    let mut args = std::env::args().skip(1);
    while let Some(arg) = args.next() {
        let mut value = || args.next().ok_or(HELP);
        match arg.as_str() {
            "--recording" => recording = Some(value()?),
            "--start" => start = value()?.parse::<f64>()?,
            "--out" => out = Some(PathBuf::from(value()?)),
            "--prove" => prove = true,
            "--no-build" => fresh = false,
            "--help" | "-h" => {
                println!("{HELP}");
                return Ok(());
            }
            unknown if unknown.starts_with('-') => return Err(HELP.into()),
            name => wanted.push(name.to_lowercase()),
        }
    }
    if wanted.is_empty() {
        return Err(HELP.into());
    }
    let catalog = api("presets/catalog")?;
    let presets: Vec<(String, String)> = catalog["items"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|i| i["kind"] == "rig" && i["archived"] != true && i["superseded"] != true)
        .filter_map(|i| Some((i["id"].as_str()?.to_owned(), i["name"].as_str()?.to_owned())))
        .filter(|(id, name)| {
            let name = name.to_lowercase();
            wanted
                .iter()
                .any(|w| name.contains(w.as_str()) || (w.len() >= 8 && id.starts_with(w.as_str())))
        })
        .collect();
    if presets.is_empty() {
        return Err("No saved preset has that name".into());
    }
    let rig = api("rig-audio")?;
    let stream = &rig["configured"]["stream"];
    if stream.is_null() {
        return Err("Start any rig once, so that the Pi knows its audio settings".into());
    }
    // Takes that start together can make a playing rig late.
    let at_once = if rig["phase"] == "running" { 3 } else { 6 };
    let root = std::env::current_dir()?;
    if !root.join("crates/oxidal-engine").is_dir() {
        return Err("Run this at the root of the repository".into());
    }
    if fresh {
        build(&root)?;
    }
    let guitar = recording.as_deref().map(guitar).transpose()?;
    println!("Presets: {}. Takes at once: {at_once}.", presets.len());
    let (mut faults, mut all) = (0, Vec::new());
    for (id, name) in &presets {
        let folder = format!("{WORK}/{id}");
        let request = json!({
            "root": "/var/lib/oxidal/presets", "out": folder, "stream": stream, "revision": id,
            "guitar": guitar, "start_seconds": start, "at_once": at_once, "prove": prove,
        });
        // The program sees the card as read-only and may only write to its own folder.
        let command = format!(
            "mkdir -p {folder} && cat > {folder}/request.json && sudo -n systemd-run --quiet --pipe --wait --collect \
             -p ReadOnlyPaths=/ -p ReadWritePaths={WORK} -p Nice=10 -p MemoryMax=3G \
             -E LD_LIBRARY_PATH=/opt/oxidal/lib -E OXIDAL_QUALIFICATION_DATA={WORK} \
             -E LV2_PATH=/usr/lib/lv2:/usr/local/lib/lv2 {WORK}/sound_check {folder}/request.json >/dev/null 2>{folder}/log; \
             if [ -f {folder}/{id}.json ]; then cat {folder}/{id}.json; else tail -c 400 {folder}/log >&2; rm -rf {folder}; exit 1; fi; rm -rf {folder}"
        );
        match ssh(&command, &serde_json::to_vec(&request)?) {
            Ok(report) => {
                let report: Value = serde_json::from_slice(&report)?;
                faults += show(name, &report);
                all.push(json!({"name": name, "report": report}));
            }
            Err(why) => {
                faults += 1;
                println!("\n{name}\n  FAULT could not be played: {why}");
            }
        }
    }
    if let Some(out) = out {
        std::fs::write(out, serde_json::to_vec_pretty(&all)?)?;
    }
    println!("\nPresets: {}. Faults: {faults}.", presets.len());
    if faults > 0 {
        std::process::exit(1);
    }
    Ok(())
}
