// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Device metronome. The daemon keeps the settings, follows the performance
//! tempo and keeps the running worker's click in step; the worker plays it.
//!
//! The settings are saved; whether the click is on is not, so the metronome
//! never starts by itself after the daemon or the device restarts. It keeps
//! running across worker restarts (for example a preset change) while on.
use crate::{Shared, failure};
use axum::{
    Json,
    extract::{State, rejection::JsonRejection},
    http::{StatusCode, header},
    response::{IntoResponse, Response},
};
use oxidal_audio::metronome::{MetronomeCommand, MetronomeSettings};
use oxidal_audio::tools::HostUtility;
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use std::{
    path::PathBuf,
    sync::{Arc, Weak},
    time::{Duration, Instant},
};
use tokio::sync::{Mutex, watch};

/// Tempo range shared with the performance tempo and the effects' tempo ports.
const MIN_BPM: f32 = 40.0;
const MAX_BPM: f32 = 240.0;
/// Telemetry lags commands by up to one 200 ms worker poll.
const SETTLE: Duration = Duration::from_millis(1000);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum TempoScale {
    Half,
    Double,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum MetronomeRequest {
    /// Save new settings. A different tempo also sets the performance tempo.
    Settings {
        settings: MetronomeSettings,
        expected_revision: u64,
    },
    Start {
        count_in: bool,
    },
    Stop,
    Toggle,
    /// Raise or lower the tempo by whole BPM (−10 to +10).
    Nudge {
        bpm: i8,
    },
    Scale {
        factor: TempoScale,
    },
    /// Count in, then play the cued backing track on the downbeat.
    CountInPlay,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct MetronomeState {
    pub revision: u64,
    /// The player turned the click on. The worker's telemetry reports the beat.
    pub on: bool,
    /// The saved settings, with `bpm_tenths` set to the tempo the click plays.
    pub settings: MetronomeSettings,
    /// The click follows the performance tempo. When that has no tempo, the
    /// metronome plays its own last tempo.
    pub follows_tempo: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
}

#[derive(Debug, Clone, PartialEq)]
struct Applied {
    session: String,
    settings: MetronomeSettings,
}

#[derive(Debug)]
struct Inner {
    saved: MetronomeSettings,
    on: bool,
    applied: Option<Applied>,
    /// Do not start or stop the worker's click before this: a command was just
    /// sent, or a count-in that stops by itself is running.
    settle_until: Option<Instant>,
}

#[derive(Debug)]
pub(super) struct Metronome {
    path: PathBuf,
    inner: Mutex<Inner>,
    status: watch::Sender<MetronomeState>,
}

fn tenths(bpm: f32) -> u16 {
    (bpm * 10.0).round().clamp(300.0, 3000.0) as u16
}

impl Metronome {
    pub(super) fn load(path: PathBuf) -> Self {
        use std::io::Read;
        let mut bytes = Vec::new();
        let saved = std::fs::File::open(&path)
            .ok()
            .and_then(|file| file.take(4097).read_to_end(&mut bytes).ok())
            .filter(|&size| size <= 4096)
            .and_then(|_| serde_json::from_slice::<MetronomeSettings>(&bytes).ok())
            .filter(MetronomeSettings::valid)
            .unwrap_or_default();
        let (status, _) = watch::channel(MetronomeState {
            revision: 0,
            on: false,
            settings: saved,
            follows_tempo: false,
            reason: None,
        });
        Self {
            path,
            inner: Mutex::new(Inner {
                saved,
                on: false,
                applied: None,
                settle_until: None,
            }),
            status,
        }
    }

    pub(super) fn snapshot(&self) -> MetronomeState {
        self.status.borrow().clone()
    }

    async fn persist(&self, saved: MetronomeSettings) -> Result<(), String> {
        let path = self.path.clone();
        tokio::task::spawn_blocking(move || {
            let bytes = serde_json::to_vec(&saved).map_err(|error| error.to_string())?;
            if let Some(parent) = path.parent() {
                std::fs::create_dir_all(parent).map_err(|error| error.to_string())?;
            }
            crate::media::write_atomic(&path, &bytes).map_err(|error| error.to_string())
        })
        .await
        .map_err(|_| "Could not save the metronome settings")?
    }

    /// The tempo the click plays: the performance tempo when it has one.
    fn playing_tempo(shared: &Shared, saved: &MetronomeSettings) -> (u16, bool) {
        match shared.tempo.snapshot().bpm {
            Some(bpm) => (tenths(bpm), true),
            None => (saved.bpm_tenths, false),
        }
    }

    async fn set_tempo(shared: &Shared, bpm: f32) -> Result<(), String> {
        let bpm = (bpm * 10.0).round() / 10.0;
        if !(MIN_BPM..=MAX_BPM).contains(&bpm) {
            return Err("Choose a tempo from 40 to 240 BPM".into());
        }
        shared
            .tempo
            .command(shared, crate::tempo::TempoCommand::Set { bpm })
            .await
            .map(|_| ())
    }

    pub(super) async fn command(
        &self,
        shared: &Shared,
        request: MetronomeRequest,
    ) -> Result<MetronomeState, String> {
        let mut inner = self.inner.lock().await;
        let (current, _) = Self::playing_tempo(shared, &inner.saved);
        let current_bpm = f32::from(current) / 10.0;
        match request {
            MetronomeRequest::Settings {
                settings,
                expected_revision,
            } => {
                if self.status.borrow().revision != expected_revision {
                    return Err("The metronome changed; check it and try again".into());
                }
                if !settings.valid() {
                    return Err("Those metronome settings are out of range".into());
                }
                if settings.bpm_tenths != current {
                    Self::set_tempo(shared, f32::from(settings.bpm_tenths) / 10.0).await?;
                }
                if settings != inner.saved {
                    self.persist(settings).await?;
                    inner.saved = settings;
                }
            }
            MetronomeRequest::Nudge { bpm } => {
                if bpm == 0 || !(-10..=10).contains(&bpm) {
                    return Err("Nudge the tempo by 1 to 10 BPM".into());
                }
                Self::set_tempo(shared, current_bpm.round() + f32::from(bpm)).await?;
            }
            MetronomeRequest::Scale { factor } => {
                let bpm = match factor {
                    TempoScale::Half => current_bpm / 2.0,
                    TempoScale::Double => current_bpm * 2.0,
                };
                Self::set_tempo(shared, bpm).await?;
            }
            MetronomeRequest::Start { count_in } => {
                self.start(shared, &mut inner, count_in).await?;
            }
            MetronomeRequest::Stop => self.stop(shared, &mut inner).await?,
            MetronomeRequest::Toggle => {
                if inner.on {
                    self.stop(shared, &mut inner).await?;
                } else {
                    self.start(shared, &mut inner, false).await?;
                }
            }
            MetronomeRequest::CountInPlay => self.count_in_play(shared, &mut inner).await?,
        }
        self.refresh_locked(shared, &mut inner).await;
        Ok(self.snapshot())
    }

    /// The chosen set list song brings its time signature and count-in.
    pub(super) async fn song_chosen(&self, shared: &Shared, tempo: oxidal_presets::EntryTempo) {
        let mut inner = self.inner.lock().await;
        let settings = MetronomeSettings {
            beats: tempo.beats,
            unit: tempo.unit,
            count_in_bars: tempo.count_in_bars,
            // The player's own accents stay while the bar keeps its shape.
            accents: if (tempo.beats, tempo.unit) == (inner.saved.beats, inner.saved.unit) {
                inner.saved.accents
            } else {
                oxidal_audio::metronome::default_accents(tempo.beats, tempo.unit)
            },
            ..inner.saved
        };
        if settings != inner.saved && settings.valid() {
            if let Err(error) = self.persist(settings).await {
                eprintln!("Could not save the song's time signature: {error}");
            }
            inner.saved = settings;
        }
        self.refresh_locked(shared, &mut inner).await;
    }

    async fn send(shared: &Shared, command: MetronomeCommand) -> Result<(), String> {
        crate::player::send_utility(shared, HostUtility::Metronome { command })
            .await
            .map_err(|(_, reason)| reason)
    }

    /// Sends the current settings when the worker has not had them.
    async fn sync_settings(&self, shared: &Shared, inner: &mut Inner) -> Result<(), String> {
        let Some((session, _)) = crate::player::worker_host(shared) else {
            inner.applied = None;
            return Err("Start audio to hear the metronome".into());
        };
        let (bpm_tenths, _) = Self::playing_tempo(shared, &inner.saved);
        let settings = MetronomeSettings {
            bpm_tenths,
            ..inner.saved
        };
        let wanted = Applied { session, settings };
        if inner.applied.as_ref() != Some(&wanted) {
            Self::send(shared, MetronomeCommand::Settings { settings }).await?;
            inner.applied = Some(wanted);
        }
        Ok(())
    }

    async fn start(
        &self,
        shared: &Shared,
        inner: &mut Inner,
        count_in: bool,
    ) -> Result<(), String> {
        self.sync_settings(shared, inner).await?;
        Self::send(shared, MetronomeCommand::Start { count_in }).await?;
        inner.on = true;
        inner.settle_until = Some(Instant::now() + SETTLE);
        Ok(())
    }

    async fn stop(&self, shared: &Shared, inner: &mut Inner) -> Result<(), String> {
        inner.on = false;
        inner.settle_until = Some(Instant::now() + SETTLE);
        if crate::player::worker_host(shared).is_some() {
            Self::send(shared, MetronomeCommand::Stop).await?;
        }
        Ok(())
    }

    async fn count_in_play(&self, shared: &Shared, inner: &mut Inner) -> Result<(), String> {
        use crate::player::{Origin, PlayerCommand, PlayerRequest};
        static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
        self.sync_settings(shared, inner).await?;
        let request = PlayerRequest {
            request_id: format!(
                "count-in-{}",
                NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed)
            ),
            origin: Origin::Api,
            expected_cue: None,
            command: PlayerCommand::CountInPlay,
        };
        crate::player::apply(shared, request)
            .await
            .map_err(|(_, reason)| reason)?;
        let saved = inner.saved;
        let (bpm_tenths, _) = Self::playing_tempo(shared, &saved);
        let beats = u64::from(saved.count_in_bars) * u64::from(saved.beats);
        let count_in = Duration::from_millis(beats * 600_000 / u64::from(bpm_tenths));
        inner.on = !(saved.stop_after_count_in && saved.count_in_bars > 0);
        inner.settle_until = Some(Instant::now() + count_in + SETTLE);
        Ok(())
    }

    pub(super) async fn refresh(&self, shared: &Shared) {
        let mut inner = self.inner.lock().await;
        self.refresh_locked(shared, &mut inner).await;
    }

    /// Keeps the worker's click in step with the settings, the tempo and the
    /// on switch, and publishes the state.
    async fn refresh_locked(&self, shared: &Shared, inner: &mut Inner) {
        let (bpm_tenths, follows_tempo) = Self::playing_tempo(shared, &inner.saved);
        let mut reason = None;
        match crate::player::worker_host(shared) {
            None => {
                inner.applied = None;
                if inner.on {
                    reason = Some("Start audio to hear the metronome".to_owned());
                }
            }
            Some((_, host)) => {
                if let Err(error) = self.sync_settings(shared, inner).await
                    && inner.on
                {
                    reason = Some(error);
                }
                let running = host
                    .and_then(|host| host.metronome)
                    .is_some_and(|status| status.running);
                let settled = inner
                    .settle_until
                    .is_none_or(|until| Instant::now() >= until);
                if settled && reason.is_none() {
                    // A new worker (after a preset change) starts with the click off.
                    let command = match (inner.on, running) {
                        (true, false) => Some(MetronomeCommand::Start { count_in: false }),
                        (false, true) => Some(MetronomeCommand::Stop),
                        _ => None,
                    };
                    if let Some(command) = command {
                        match Self::send(shared, command).await {
                            Ok(()) => inner.settle_until = Some(Instant::now() + SETTLE),
                            Err(error) => reason = Some(error),
                        }
                    }
                }
            }
        }
        let settings = MetronomeSettings {
            bpm_tenths,
            ..inner.saved
        };
        let on = inner.on;
        self.status.send_if_modified(|state| {
            if state.on == on
                && state.settings == settings
                && state.follows_tempo == follows_tempo
                && state.reason == reason
            {
                return false;
            }
            *state = MetronomeState {
                revision: state.revision.saturating_add(1),
                on,
                settings,
                follows_tempo,
                reason,
            };
            true
        });
    }
}

pub(super) fn follow(shared: Weak<Shared>) {
    tokio::spawn(async move {
        let mut timer = tokio::time::interval(Duration::from_millis(250));
        timer.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        loop {
            timer.tick().await;
            let Some(shared) = shared.upgrade() else {
                break;
            };
            shared.metronome.refresh(&shared).await;
        }
    });
}

pub(super) async fn state(State(shared): State<Arc<Shared>>) -> Response {
    (
        [(header::CACHE_CONTROL, "no-store")],
        Json(shared.metronome.snapshot()),
    )
        .into_response()
}

pub(super) async fn command(
    State(shared): State<Arc<Shared>>,
    body: Result<Json<MetronomeRequest>, JsonRejection>,
) -> Response {
    let Ok(Json(request)) = body else {
        return failure(StatusCode::BAD_REQUEST, "Invalid metronome command");
    };
    match shared.metronome.command(&shared, request).await {
        Ok(state) => Json(state).into_response(),
        Err(error) => failure(StatusCode::CONFLICT, &error),
    }
}
