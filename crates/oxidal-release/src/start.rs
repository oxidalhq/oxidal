// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Start finished bundles on every supported Linux system. See os/README.md.
//!
//! Each system runs in a disposable container without a sound card, so this
//! covers libraries, workers, effects and the web interface, not audio.
use serde_json::Value;
use std::{env, fs, path::Path, process::Command, thread};

type Result<T> = std::result::Result<T, Box<dyn std::error::Error + Send + Sync>>;
const OUTPUT: &str = ".local/artifacts";
pub const SYSTEMS: &[&str] = &["debian:12", "debian:13", "ubuntu:24.04", "ubuntu:26.04"];
const EFFECTS: &[&str] = &[
    "bloom",
    "compressor",
    "echo",
    "eq",
    "filter",
    "fuzz",
    "gate",
    "hold",
    "hum",
    "moment",
    "motion",
    "overdrive",
    "pitch",
    "sustain",
    "swell",
    "wah",
];
const START: &str = r#"set -eu
export DEBIAN_FRONTEND=noninteractive
{
  apt-get update
  apt-get install -y --no-install-recommends curl liblilv-0-0 libfontconfig1 libfreetype6
  apt-get install -y --no-install-recommends libasound2t64 ||
    apt-get install -y --no-install-recommends libasound2
} > /tmp/apt.log 2>&1 || { tail -5 /tmp/apt.log >&2; exit 1; }
home=/opt/oxidal
for file in "$home"/bin/* "$home"/lib/*.so "$home"/lv2/*/*.so; do
  if ldd "$file" | grep 'not found'; then
    echo "$file needs a library this system does not have" >&2
    exit 1
  fi
done
export OXIDAL_ADDR=127.0.0.1:3210 OXIDAL_SIMULATOR=0 LV2_PATH="$home/lv2"
export OXIDAL_PRESET_DIR=/tmp/presets OXIDAL_MEDIA_DIR=/tmp/media
export OXIDAL_MAPPING_PATH=/tmp/mappings.json OXIDAL_UI_DIR="$home/ui"
export OXIDAL_NATIVE_WORKER="$home/bin/oxidal-native-worker"
export OXIDAL_AUDIO_WORKER="$home/bin/oxidal-audio-worker"
export OXIDAL_GRAPH_WORKER="$home/bin/oxidal-graph-worker"
export OXIDAL_RIG_WORKER="$home/bin/oxidal-rig-worker"
"$home/bin/oxidald" > /tmp/oxidald.log 2>&1 &
daemon=$!
site=http://127.0.0.1:3210
curl -fsS --retry 60 --retry-delay 1 --retry-connrefused "$site/api/v1/health" 2>/tmp/curl.log ||
  { cat /tmp/oxidald.log >&2; exit 1; }
echo
curl -fsS --max-time 60 "$site/api/v1/plugins/lv2?sample_rate=48000"
echo
curl -fsS "$site/" | grep -q '<html'
kill -TERM "$daemon"
wait "$daemon"
"#;

/// Check what one started bundle reported.
fn check(reported: &str, commit: &str) -> Result<()> {
    let mut lines = reported.lines();
    let mut next = || -> Result<Value> {
        Ok(serde_json::from_str(
            lines.next().ok_or("The bundle reported nothing")?,
        )?)
    };
    let health = next()?;
    if health["native_editor"] != true {
        return Err("The native worker did not start".into());
    }
    if health["build"]["commit"] != commit {
        return Err("The daemon names a different source commit".into());
    }
    let catalog = next()?;
    let plugins = catalog["plugins"].as_array().ok_or("No effect list")?;
    for effect in EFFECTS {
        let uri = format!("urn:oxidal:plugin:{effect}#stereo");
        if !plugins
            .iter()
            .any(|p| p["uri"] == uri.as_str() && p["unsupported"].is_null())
        {
            return Err(format!("The {effect} effect did not load").into());
        }
    }
    Ok(())
}

fn start(system: &str, platform: &str, bundle: &Path, commit: &str) -> Result<()> {
    let output = Command::new("docker")
        .args(["run", "--rm", "--platform", platform, "-v"])
        .arg(format!("{}:/opt/oxidal:ro", bundle.display()))
        .args([system, "sh", "-c", START])
        .output()?;
    if !output.status.success() {
        return Err(format!(
            "{}{}",
            String::from_utf8_lossy(&output.stdout),
            String::from_utf8_lossy(&output.stderr)
        )
        .into());
    }
    check(&String::from_utf8(output.stdout)?, commit)
}

pub fn test() -> Result<()> {
    let mut failed = false;
    let mut found = false;
    for entry in fs::read_dir(env::current_dir()?.join(OUTPUT))? {
        let bundle = entry?.path();
        let Ok(manifest) = fs::read(bundle.join("manifest.json")) else {
            continue;
        };
        found = true;
        let manifest: Value = serde_json::from_slice(&manifest)?;
        let commit = manifest["source_revision"].as_str().ok_or("No commit")?;
        let target = manifest["target"].as_str().ok_or("No target")?;
        let platform = if target == "linux-arm64" {
            "linux/arm64"
        } else {
            "linux/amd64"
        };
        thread::scope(|scope| {
            let runs: Vec<_> = SYSTEMS
                .iter()
                .map(|system| {
                    (
                        system,
                        scope.spawn(|| start(system, platform, &bundle, commit)),
                    )
                })
                .collect();
            for (system, run) in runs {
                match run.join().expect("The start test stopped") {
                    Ok(()) => println!("{target} on {system}: started"),
                    Err(error) => {
                        failed = true;
                        eprintln!("{target} on {system}: {error}");
                    }
                }
            }
        });
    }
    if !found {
        return Err("No bundle to start. Run build-linux first.".into());
    }
    if failed {
        return Err("A bundle did not start on every supported system".into());
    }
    Ok(())
}

#[test]
fn installs_only_libraries_the_package_names() {
    for library in [
        "liblilv-0-0",
        "libfontconfig1",
        "libfreetype6",
        "libasound2t64",
    ] {
        assert!(START.contains(library) && crate::package::NEEDS.contains(library));
    }
}
#[test]
fn checks_reported_commit_and_effects() {
    let plugins: Vec<_> = EFFECTS
        .iter()
        .map(|effect| serde_json::json!({"uri": format!("urn:oxidal:plugin:{effect}#stereo"), "unsupported": null}))
        .collect();
    let health = serde_json::json!({"native_editor": true, "build": {"commit": "abc"}});
    let report = format!("{health}\n{}\n", serde_json::json!({"plugins": plugins}));
    assert!(check(&report, "abc").is_ok());
    assert!(check(&report, "def").is_err());
    let missing = format!("{health}\n{}\n", serde_json::json!({"plugins": []}));
    assert!(check(&missing, "abc").is_err());
}
