// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Prepare the exact same dry frames for every candidate, away from the playing rig.
//! @see docs/ai-assistants.md
use crate::{Shared, calibration, listen, media};
use oxidal_engine::measurement::{
    Target,
    listen::{Clip, Listen},
};
use oxidal_presets::{
    BundleStore,
    manifest::{Manifest, Scene},
};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    fs::{self, File},
    io::{Read, Seek, SeekFrom},
    path::Path,
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
};
mod simulator;

const METHOD: &str = "oxidal-listen-stereo-2";
const OFFLINE: &str = "simulator-serial-fir-2";
const NATIVE: &str = "oxidal-rig-worker";

#[derive(Debug)]
pub(super) struct Rendered {
    pub samples: Vec<[f32; 2]>,
    pub rate: u32,
    pub measurements: Value,
}

fn check(cancelled: &AtomicBool) -> Result<(), String> {
    if cancelled.load(Ordering::Acquire) {
        Err("Cancelled".into())
    } else {
        Ok(())
    }
}

struct Input {
    clip: Clip,
    first: u64,
    count: usize,
    digest: String,
    stream: Option<oxidal_audio::StreamConfig>,
    _lease: media::Lease,
}

// Follow the engine's f32 rounding, including the end of a fractional second.
fn range(start: f32, seconds: f32, rate: u32, frames: u64) -> Result<(u64, usize), String> {
    if !(8000..=192000).contains(&rate)
        || !start.is_finite()
        || start < 0.
        || !(2.0..=20.0).contains(&seconds)
    {
        return Err("Select 2 to 20 seconds of a supported recording.".into());
    }
    let first = (start * rate as f32) as u64;
    let count = (seconds * rate as f32) as usize;
    if first
        .checked_add(count as u64)
        .is_none_or(|end| end > frames)
    {
        return Err("This passage runs past the end of the recording.".into());
    }
    Ok((first, count))
}

fn input(shared: &Shared, passage: &Value) -> Result<Input, String> {
    let id = passage["recording"]
        .as_str()
        .ok_or("Choose a DI recording.")?;
    let store = shared
        .media
        .as_ref()
        .map_err(|_| "Media storage is unavailable.")?;
    let lease = store
        .lease(id)
        .map_err(|_| "The dry recording is unavailable.")?;
    let manifest = store
        .manifest(id)
        .map_err(|_| "The dry recording is unavailable.")?;
    if manifest.kind != media::MediaKind::Di {
        return Err("Choose a dry DI recording.".into());
    }
    let stream = if shared.config.rig_worker.is_some() {
        Some(listen::stream(shared)?)
    } else if shared.config.simulator {
        None
    } else {
        return Err("The rig worker is unavailable.".into());
    };
    let rate = stream
        .as_ref()
        .map(|s| s.input.sample_rate)
        .unwrap_or(manifest.renders[0].rate);
    let mut clip = listen::guitar(shared, store, id, rate)?;
    let render = manifest
        .render(rate)
        .ok_or("The recording has a different sample rate.")?;
    let start = passage["start"]
        .as_f64()
        .ok_or("Choose the start of the passage.")? as f32;
    clip.start = Some(start);
    clip.seconds = passage["seconds"]
        .as_f64()
        .ok_or("Choose the length of the passage.")? as f32;
    let (first, count) = range(start, clip.seconds, rate, render.frames)?;
    if !(-40.0..=40.0).contains(&clip.gain_db) {
        return Err("Check the guitar input trim.".into());
    }
    Ok(Input {
        clip,
        first,
        count,
        digest: render.sha256.clone(),
        stream,
        _lease: lease,
    })
}

impl Input {
    fn raw(&self) -> Result<Vec<f32>, String> {
        let width = usize::from(self.clip.channels) * 4;
        let mut file = File::open(&self.clip.file).map_err(|_| "Cannot read the dry recording.")?;
        let offset = self
            .first
            .checked_mul(width as u64)
            .ok_or("Invalid recording range.")?;
        let mut bytes = vec![0; self.count * width];
        file.seek(SeekFrom::Start(offset))
            .and_then(|_| file.read_exact(&mut bytes))
            .map_err(|_| "The dry recording is incomplete.")?;
        Ok(bytes
            .as_chunks::<4>()
            .0
            .iter()
            .map(|b| f32::from_le_bytes(*b))
            .collect())
    }
}

fn db(power: f64) -> f64 {
    (100. * power.max(1e-14).log10()).round() / 10.
}

fn quality(samples: &[f32], rate: u32, channels: u16) -> Result<Value, String> {
    let mut peak = 0.0f64;
    let mut energy = 0.0;
    let mut quiet = f64::INFINITY;
    let mut active = 0;
    let mut windows = 0;
    let mut sum = [0.; 2];
    let width = usize::from(channels);
    let size = rate as usize / 10 * width;
    for block in samples.chunks(size) {
        let mut power = 0.;
        for (i, x) in block.iter().enumerate() {
            let x = f64::from(*x);
            if !x.is_finite() {
                return Err("The recording contains invalid samples.".into());
            }
            peak = peak.max(x.abs());
            power += x * x;
            sum[i % width] += x;
        }
        energy += power;
        if block.len() == size {
            let rms = power / size as f64;
            quiet = quiet.min(rms);
            active += usize::from(rms > 1e-8);
            windows += 1;
        }
    }
    if peak >= 1.0 {
        return Err("The DI clips. Lower the input level and record again.".into());
    }
    let power = energy / samples.len().max(1) as f64;
    let dc = sum.iter().map(|x| x * x).sum::<f64>() * width as f64
        / (samples.len().max(1) as f64).powi(2);
    if active < 2 || power - dc < 1e-9 {
        return Err("This passage is silent or too quiet. Choose a passage with playing.".into());
    }
    Ok(json!({"peak_dbfs":db(peak*peak),"rms_dbfs":db(power),
        "quietest_100ms_dbfs":db(quiet),"noise_dbfs":if quiet<power*1e-3 && quiet>0. {Some(db(quiet))}else{None},
        "active_percent":100*active/windows}))
}

pub(super) fn inspect(shared: &Shared, passage: &Value) -> Result<Value, String> {
    for field in ["guitar", "pickup", "tuning", "level", "passage"] {
        if passage[field].as_str().is_none_or(|s| s.trim().is_empty()) {
            return Err(format!("Enter a label for {field}."));
        }
    }
    let plan = input(shared, passage)?;
    let mut out = quality(&plan.raw()?, plan.clip.rate, plan.clip.channels)?;
    for field in [
        "recording",
        "guitar",
        "pickup",
        "tuning",
        "level",
        "passage",
        "start",
        "seconds",
    ] {
        out[field] = passage[field].clone();
    }
    out["start_frame"] = plan.first.into();
    out["frames"] = plan.count.into();
    out["rate"] = plan.clip.rate.into();
    out["channels"] = plan.clip.channels.into();
    out["trim_db"] = plan.clip.gain_db.into();
    out["sha256"] = plan.digest.into();
    Ok(out)
}

fn scene(manifest: &Manifest, sound: &Value) -> Result<Option<Scene>, String> {
    let scenes = manifest.playback_scenes().map_err(|e| e.to_string())?;
    let id = if sound["scene"].is_null() {
        scenes.as_ref().and_then(|s| s.initial_scene.as_deref())
    } else {
        Some(sound["scene"].as_str().ok_or("Choose a saved scene.")?)
    };
    let Some(id) = id else { return Ok(None) };
    scenes
        .as_ref()
        .and_then(|s| s.scenes.iter().find(|sc| sc.id == id))
        .cloned()
        .map(Some)
        .ok_or_else(|| "The selected scene is unavailable.".to_owned())
}

fn file_version(path: &Path) -> Result<Value, String> {
    let info = fs::metadata(path).map_err(|_| "A required audio file is unavailable.")?;
    let modified = info
        .modified()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .ok_or("Cannot verify when an audio file changed.")?;
    Ok(json!([
        info.len(),
        modified.as_secs(),
        modified.subsec_nanos()
    ]))
}

fn revision(sound: &Value) -> Result<&str, String> {
    sound["revision"]
        .as_str()
        .ok_or_else(|| "Choose a saved preset revision.".to_owned())
}

pub(super) fn fingerprint(
    shared: &Shared,
    passage: &Value,
    sound: &Value,
) -> Result<String, String> {
    let plan = input(shared, passage)?;
    let revision = revision(sound)?;
    let root = shared.config.preset_dir.join("bundles");
    // Bundle revisions already bind exact settings and cabinet/model SHA-256s.
    // Check file stamps here. The worker verifies the payloads before processing.
    let manifest = BundleStore::new(root.clone())
        .manifest(revision)
        .map_err(|e| e.to_string())?;
    let selected = scene(&manifest, sound)?;
    let resources = manifest
        .resources
        .iter()
        .map(|r| file_version(&root.join(revision).join(&r.path)))
        .collect::<Result<Vec<_>, _>>()?;
    let renderer = match &shared.config.rig_worker {
        Some(worker) => json!([NATIVE, file_version(worker)?, effects(&manifest)?]),
        None => json!(OFFLINE),
    };
    let key = json!({
        "recording":passage["recording"],"sha256":plan.digest,"file":file_version(&plan.clip.file)?,
        "start":plan.first,"frames":plan.count,"rate":plan.clip.rate,"channels":plan.clip.channels,
        "trim_db":plan.clip.gain_db,"revision":revision,"scene":selected.map(|s|s.id),
        "renderer":renderer,"method":METHOD,"resources":resources,"stream":plan.stream,
        "build":option_env!("OXIDAL_BUILD_COMMIT"),"version":env!("CARGO_PKG_VERSION")
    });
    Ok(format!("{:x}", Sha256::digest(key.to_string().as_bytes())))
}

// The service installs LV2 effects in independent bundles. Updating a different
// pedal must not expire a comparison. Only inspect declarations and file stamps.
fn effects(manifest: &Manifest) -> Result<Value, String> {
    let Some(host) = &manifest.oxidal else {
        return Ok(json!([]));
    };
    if host.lv2.is_empty() {
        return Ok(json!([]));
    }
    let uris: std::collections::BTreeSet<_> = host
        .lv2
        .iter()
        .map(|fx| format!("<{}>", fx.plugin_uri))
        .collect();
    let mut found = std::collections::BTreeMap::new();
    let paths = std::env::var_os("LV2_PATH")
        .unwrap_or_else(|| "/opt/oxidal/lv2:/usr/lib/lv2:/usr/local/lib/lv2".into());
    for root in std::env::split_paths(&paths) {
        let Ok(bundles) = fs::read_dir(root) else {
            continue;
        };
        for bundle in bundles.flatten() {
            let path = bundle.path();
            if path.extension().is_none_or(|ext| ext != "lv2") {
                continue;
            }
            let Ok(ttl) = File::open(path.join("manifest.ttl")) else {
                continue;
            };
            let mut text = String::new();
            if ttl.take(1024 * 1024).read_to_string(&mut text).is_err() {
                continue;
            }
            for uri in &uris {
                if !text.contains(uri) {
                    continue;
                }
                let mut files = std::collections::BTreeMap::new();
                for file in fs::read_dir(&path)
                    .map_err(|_| "Cannot check installed effect files.")?
                    .flatten()
                {
                    files.insert(
                        file.file_name().to_string_lossy().into_owned(),
                        file_version(&file.path())?,
                    );
                }
                found.insert((uri, path.clone()), files);
            }
        }
    }
    if uris
        .iter()
        .any(|uri| !found.keys().any(|(id, _)| *id == uri))
    {
        return Err("An effect is missing or its installed version cannot be verified.".into());
    }
    Ok(json!(
        found
            .into_iter()
            .map(|((uri, _), files)| json!([uri, files]))
            .collect::<Vec<_>>()
    ))
}

// Called from a blocking task while the coordinator holds the measurement slot.
pub(super) fn render(
    shared: &Arc<Shared>,
    passage: &Value,
    sound: &Value,
    cancelled: &Arc<AtomicBool>,
) -> Result<Rendered, String> {
    check(cancelled)?;
    let plan = input(shared, passage)?;
    let revision = revision(sound)?;
    let root = &shared.config.preset_dir;
    let manifest = BundleStore::new(root.join("bundles"))
        .manifest(revision)
        .map_err(|e| e.to_string())?;
    let selected = scene(&manifest, sound)?;
    let id = selected.as_ref().map(|s| s.id.clone());
    let rate = plan.clip.rate;
    let raw = plan.raw()?;
    let dry = quality(&raw, rate, plan.clip.channels)?;
    check(cancelled)?;
    let (mut measurements, samples, renderer) = if let (Some(worker), Some(stream)) =
        (&shared.config.rig_worker, plan.stream)
    {
        let request = Listen::Rig {
            target: Target::Scene {
                revision: revision.into(),
                scene: id.clone(),
            },
            stream: Box::new(stream),
            guitar: Some(plan.clip.clone()),
            phrase_peak_db: calibration::INPUT_LEVEL_PEAK_DB,
        };
        let bytes = serde_json::to_vec(&request).map_err(|err| err.to_string())?;
        let runtime = tokio::runtime::Handle::try_current()
            .map_err(|_| "The renderer needs the background runtime.")?;
        let reply = runtime.block_on(calibration::run_worker(
            worker, root, bytes, cancelled, "--listen",
        ))?;
        check(cancelled)?;
        let (heard, samples) = listen::worker_audio(&reply)?;
        if heard["rate"] != rate
            || samples.len() < plan.count
            || samples.iter().flatten().any(|v| !v.is_finite())
        {
            return Err("The worker returned incomplete or invalid audio.".into());
        }
        (heard, samples, NATIVE)
    } else {
        if !shared.config.simulator {
            return Err("The rig worker is unavailable.".into());
        }
        let samples = simulator::process(
            &manifest,
            selected.as_ref(),
            raw,
            plan.clip.channels,
            plan.clip.gain_db,
            cancelled,
        )?;
        check(cancelled)?;
        let heard = oxidal_engine::measurement::listen::describe(&samples, rate, samples.len())?;
        (heard, samples, OFFLINE)
    };
    check(cancelled)?;
    let (peak, energy) = samples
        .iter()
        .flatten()
        .fold((0.0f64, 0.0), |(peak, energy), sample| {
            let x = f64::from(*sample);
            (peak.max(x.abs()), energy + x * x)
        });
    measurements["peak_dbfs"] = json!(db(peak * peak));
    measurements["rms_dbfs"] = json!(db(energy / (2 * samples.len()) as f64));
    measurements["renderer"] = renderer.into();
    measurements["method"] = METHOD.into();
    measurements["revision"] = revision.into();
    measurements["scene"] = json!(id);
    measurements["rate"] = rate.into();
    measurements["di"] = json!({"recording":passage["recording"],"sha256":plan.digest,"start_frame":plan.first,"frames":plan.count,"trim_db":plan.clip.gain_db,"signal":dry});
    Ok(Rendered {
        samples,
        rate,
        measurements,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exact_passage_without_truncating_or_wrapping() {
        assert_eq!(range(0.125, 2., 48000, 102000).unwrap(), (6000, 96000));
        assert!(range(0.125, 2., 48000, 101999).is_err());
        assert!(range(-0.5, 2., 48000, 120000).is_err());
        assert!(range(f32::MAX, 3., 48000, u64::MAX).is_err());
        assert!(range(0., 21., 48000, 2000000).is_err());
    }

    #[test]
    fn signal_checks_reject_clipping_dc_invalid_and_silence() {
        for v in [0.0, 0.1, 1.0, f32::NAN] {
            assert!(quality(&vec![v; 16000], 8000, 1).is_err());
        }
        let mut samples: Vec<_> = (0..16000)
            .map(|i| {
                if i < 4000 {
                    0.
                } else if i % 2 == 0 {
                    0.25
                } else {
                    -0.25
                }
            })
            .collect();
        let stats = quality(&samples, 8000, 1).unwrap();
        assert_eq!(stats["peak_dbfs"], -12.);
        assert_eq!(stats["active_percent"], 75);
        assert!(stats["noise_dbfs"].is_null());
        samples[7000] = 1.;
        assert!(quality(&samples, 8000, 1).unwrap_err().contains("clips"));
    }
}

mod coaching;
pub(super) use coaching::coach;
