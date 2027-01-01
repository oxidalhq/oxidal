// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Listens to a sound in the background: a saved preset with a dry guitar
//! recording played through it, or a song or stem from the media store. It
//! answers with a description in numbers and never touches what is playing.
//! @see docs/ai-assistants.md#let-it-listen
use crate::media::{MediaKind, MediaManifest, Store};
use crate::{
    Shared,
    calibration::{self, INPUT_LEVEL_PEAK_DB},
    failure,
    guitars::Guitar,
};
mod clip;
use axum::{
    Json,
    extract::{State, rejection::JsonRejection},
    http::StatusCode,
    response::{IntoResponse, Response},
};
use oxidal_engine::measurement::{
    Target,
    listen::{Clip, Listen},
};
use serde::Deserialize;
use std::{
    sync::{Arc, atomic::AtomicBool},
    time::Duration,
};

#[derive(Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub(super) enum Request {
    Rig {
        revision: String,
        scene: Option<String>,
        /// A DI recording. None plays the built-in test phrase.
        recording: Option<String>,
        /// Plays this much harder, or softer below 0, in dB.
        #[serde(default)]
        playing_db: f32,
        #[serde(default = "usual")]
        seconds: f32,
        /// Keeps the processed take in the Library under this title.
        keep: Option<String>,
        #[serde(default)]
        send: Extras,
    },
    Song {
        song: String,
        /// Listen to one part of a split song, such as its guitar.
        part: Option<oxidal_splitter::StemRole>,
        start: Option<f32>,
        #[serde(default = "usual")]
        seconds: f32,
        #[serde(default)]
        send: Extras,
    },
}
/// What comes back besides the numbers, as base64.
#[derive(Debug, Clone, Copy, Default, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Extras {
    /// A small mono WAV, always equally loud.
    #[serde(default)]
    audio: bool,
    /// A PNG of the sound over time.
    #[serde(default)]
    picture: bool,
}
fn usual() -> f32 {
    10.0
}

fn stored(store: &Store, id: &str, rate: Option<u32>) -> Result<Clip, String> {
    let gone = || "That audio is no longer on the device".to_owned();
    let manifest = store.manifest(id).map_err(|_| gone())?;
    let render = match rate {
        Some(rate) => manifest
            .render(rate)
            .ok_or("The recording was made at another sample rate. Record a new one.")?,
        None => manifest.renders.first().ok_or_else(gone)?,
    };
    Ok(Clip {
        file: store.file(id, &render.file).map_err(|_| gone())?,
        rate: render.rate,
        channels: render.channels,
        start: None,
        seconds: usual(),
        gain_db: 0.0,
    })
}

/// Softest and hardest playing that can be asked for, in dB.
const PLAYING: std::ops::RangeInclusive<f32> = -24.0..=6.0;

fn recording(store: &Store, id: &str) -> Result<MediaManifest, String> {
    store
        .manifest(id)
        .ok()
        .filter(|m| m.kind == MediaKind::Di)
        .ok_or_else(|| "Choose a DI recording".into())
}

/// The trim of the guitar that was recorded, or else the trim Oxidal used while
/// recording. An imported file has neither, because nobody measured that guitar.
fn known_trim(guitars: &[Guitar], manifest: &MediaManifest) -> Option<f32> {
    let input = &manifest.provenance.as_ref()?["input"];
    let profile = input["guitar_profile"].as_str();
    guitars
        .iter()
        .find(|g| Some(g.name.as_str()) == profile)
        .map(|g| g.trim_db)
        .or_else(|| input["input_trim_db"].as_f64().map(|t| t as f32))
}

/// A DI is stored before the input trim, so it gets the trim of its guitar. An
/// imported one plays as it is.
pub(super) fn guitar(shared: &Shared, store: &Store, id: &str, rate: u32) -> Result<Clip, String> {
    let manifest = recording(store, id)?;
    Ok(Clip {
        gain_db: known_trim(&shared.guitars.current().guitars, &manifest).unwrap_or(0.0),
        ..stored(store, id, Some(rate))?
    })
}

/// A DI as the preset would get it from a calibrated guitar. A take with a known
/// trim keeps it, because how softly it was played is information. Any other
/// recording is set like Measure strum does, with its peak at the same level.
fn calibrated(guitars: &[Guitar], store: &Store, id: &str, rate: u32) -> Result<Clip, String> {
    let manifest = recording(store, id)?;
    let clip = stored(store, id, Some(rate))?;
    let trim = match known_trim(guitars, &manifest) {
        Some(trim) => trim,
        None => {
            let measured = manifest.render(rate).and_then(|r| r.peak_dbfs);
            let peak = match measured {
                Some(peak) => peak as f32,
                None => file_peak_dbfs(&clip.file).map_err(|_| "Could not read the recording")?,
            };
            // No guitar trim goes higher, so silence and hiss stay quiet.
            (INPUT_LEVEL_PEAK_DB - peak).min(oxidal_audio::tools::HostLevels::INPUT_RANGE.1)
        }
    };
    Ok(Clip {
        gain_db: trim,
        ..clip
    })
}

/// Reads the whole file once. Negative infinity is silence.
fn file_peak_dbfs(file: &std::path::Path) -> std::io::Result<f32> {
    use std::io::Read;
    let mut file = std::fs::File::open(file)?;
    let mut bytes = Vec::with_capacity(1 << 16);
    let mut peak = 0.0f32;
    while file.by_ref().take(1 << 16).read_to_end(&mut bytes)? > 0 {
        for sample in bytes.as_chunks::<4>().0 {
            peak = peak.max(f32::from_le_bytes(*sample).abs());
        }
        bytes.clear();
    }
    Ok(20.0 * peak.log10())
}

pub(super) fn stream(shared: &Shared) -> Result<oxidal_audio::StreamConfig, String> {
    let mut stream = shared
        .rig_playback
        .snapshot()
        .configured
        .map(|c| c.stream)
        .or_else(|| shared.playback.snapshot().configured.map(|c| c.stream))
        .ok_or("Choose the input, output and buffer in Settings → Audio first")?;
    stream.levels = shared.levels.current();
    Ok(stream)
}

pub(super) fn worker_audio(
    reply: &[u8],
) -> Result<oxidal_engine::measurement::listen::Heard, String> {
    clip::parse(reply)
}

fn plan(shared: &Shared, request: Request) -> Result<(Listen, Vec<crate::media::Lease>), String> {
    let store = || {
        shared
            .media
            .as_ref()
            .map_err(|why| format!("Media storage is unavailable: {why}"))
    };
    let lease = |id: &str| {
        store()?
            .lease(id)
            .map_err(|_| "That audio is in use".to_owned())
    };
    Ok(match request {
        Request::Rig {
            revision,
            scene,
            recording,
            playing_db,
            seconds,
            ..
        } => {
            let stream = stream(shared)?;
            let (mut held, mut played) = (Vec::new(), None);
            if let Some(id) = recording {
                held.push(lease(&id)?);
                let guitars = shared.guitars.current().guitars;
                let clip = calibrated(&guitars, store()?, &id, stream.input.sample_rate)?;
                played = Some(Clip {
                    seconds,
                    gain_db: clip.gain_db + playing_db,
                    ..clip
                });
            }
            let target = Target::Scene { revision, scene };
            (
                Listen::Rig {
                    target,
                    stream: Box::new(stream),
                    guitar: played,
                    phrase_peak_db: INPUT_LEVEL_PEAK_DB + playing_db,
                },
                held,
            )
        }
        Request::Song {
            song,
            part,
            start,
            seconds,
            ..
        } => {
            let held = vec![lease(&song)?];
            if shared.config.simulator
                && shared.config.rig_worker.is_none()
                && !store()?
                    .manifest(&song)
                    .is_ok_and(|m| m.kind == MediaKind::Backing)
            {
                return Err("Choose a backing track from the Library.".into());
            }
            let clip = match part {
                None => stored(store()?, &song, None)?,
                Some(role) => {
                    let songs = crate::songs::view(store()?, &song)
                        .map_err(|_| "This song is not split into parts yet")?;
                    let (split, file) = songs
                        .splits
                        .iter()
                        .find_map(|s| {
                            crate::songs::stem_file(store().ok()?, &song, &s.id, role).ok()
                        })
                        .ok_or("This song has no such part. Split it into six parts first.")?;
                    Clip {
                        file,
                        rate: split.rate,
                        channels: 2,
                        start: None,
                        seconds,
                        gain_db: 0.0,
                    }
                }
            };
            let clip = Clip {
                start,
                seconds,
                ..clip
            };
            (Listen::Audio { clip }, held)
        }
    })
}

pub(super) async fn listen(
    State(shared): State<Arc<Shared>>,
    body: Result<Json<Request>, JsonRejection>,
) -> Response {
    let Ok(Json(request)) = body else {
        return failure(StatusCode::BAD_REQUEST, "Choose a preset or a song");
    };
    if let Request::Rig { playing_db, .. } = &request
        && !PLAYING.contains(playing_db)
    {
        return failure(
            StatusCode::UNPROCESSABLE_ENTITY,
            "playing_db is -24 to 6. 0 is a hard strum, and -10 is soft playing.",
        );
    }
    if let Some(reason) = shared.protect.refuse(false) {
        return crate::protect::locked(reason).into_response();
    }
    let worker = shared.config.rig_worker.clone();
    // An imported backing is already PCM. A workerless simulator can analyse
    // that recording without any native plugin or live audio access.
    let local_song =
        worker.is_none() && shared.config.simulator && matches!(&request, Request::Song { .. });
    if worker.is_none() && !local_song {
        return failure(
            StatusCode::SERVICE_UNAVAILABLE,
            "This Oxidal cannot listen in the background",
        );
    }
    // One background job at a time, so that playing is never short of power.
    shared.calibration.yield_survey.notify_waiters();
    let Ok(_command) = tokio::time::timeout(
        Duration::from_millis(500),
        shared.calibration.command.lock(),
    )
    .await
    else {
        return failure(StatusCode::CONFLICT, "Another measurement is active");
    };
    if shared.calibration.progress().running {
        return failure(StatusCode::CONFLICT, "Wait for Even out to finish");
    }
    let (send, mut kept) = match &request {
        Request::Rig {
            keep,
            send,
            recording,
            revision,
            scene,
            ..
        } => (
            *send,
            keep.clone().map(|title| {
                let about = serde_json::json!({"kind": "listen", "source": recording,
                    "sound": {"owner": "mixed", "rig_revision": revision, "scene": scene}});
                (title, about)
            }),
        ),
        Request::Song { send, .. } => (*send, None),
    };
    let owner = shared.clone();
    let planned = tokio::task::spawn_blocking(move || {
        let (listen, held) = plan(&owner, request)?;
        let bytes = if local_song {
            Vec::new()
        } else {
            serde_json::to_vec(&listen).map_err(|e| e.to_string())?
        };
        Ok::<_, String>((listen, bytes, held))
    })
    .await
    .unwrap_or_else(|_| Err("Could not read the audio".into()));
    let (listen, bytes, held) = match planned {
        Ok(planned) => planned,
        Err(why) => return failure(StatusCode::UNPROCESSABLE_ENTITY, &why),
    };
    let _library = shared.library_access.read().await;
    let reply = if let Some(worker) = worker {
        Some(
            calibration::run_worker(
                &worker,
                &shared.config.preset_dir,
                bytes,
                &AtomicBool::new(false),
                "--listen",
            )
            .await,
        )
    } else {
        None
    };
    let owner = shared.clone();
    let finished = tokio::task::spawn_blocking(move || {
        let _held = held;
        let (mut heard, samples) = match reply {
            Some(result) => worker_audio(&result?)?,
            None => oxidal_engine::measurement::listen::listen(&owner.config.preset_dir, listen)?,
        };
        let rate = heard["rate"].as_u64().unwrap_or(48000) as u32;
        if send.audio {
            heard["wav"] = clip::base64(&clip::wav(&samples, rate)).into();
        }
        if send.picture {
            heard["picture"] = clip::base64(&clip::picture(&samples, rate)?).into();
        }
        if let Some((title, about)) = kept.take() {
            let store = owner.media.as_ref().map_err(ToString::to_string)?;
            heard["kept"] = clip::keep(store, &title, &samples, rate, about)?.into();
        }
        Ok::<_, String>(heard)
    })
    .await
    .unwrap_or_else(|_| Err("Could not finish listening".into()));
    match finished {
        Ok(heard) => Json(heard).into_response(),
        Err(why) => failure(StatusCode::UNPROCESSABLE_ENTITY, &why),
    }
}
