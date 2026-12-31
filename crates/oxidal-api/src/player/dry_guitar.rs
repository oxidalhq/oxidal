// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! A dry guitar recording played into the rig in place of the live guitar. It
//! has its own transport, so the backing track or stems play on beside it.
//! @see docs/media.md
use super::{CONTINUE_WINDOW, Refusal, send_utility, store, worker_host};
use crate::Shared;
use crate::media::{Lease, MediaKind};
use axum::http::StatusCode;
use oxidal_audio::backing::{BackingCommand, BackingStatus, MediaId};
use oxidal_audio::tools::HostUtility;
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use std::time::{Duration, Instant};

/// How long a worker has to report a recording it was sent. The owner polls
/// its worker every 200 ms.
const REPORT_WINDOW: Duration = Duration::from_secs(1);

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DryGuitarState {
    /// The recording chosen last.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub asset: Option<String>,
    pub playing: bool,
    /// Start again at the end. On until turned off: a riff is short, and it
    /// plays while the sound is being changed.
    pub repeat: bool,
    /// Why it stopped by itself.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
}
impl Default for DryGuitarState {
    fn default() -> Self {
        Self {
            asset: None,
            playing: false,
            repeat: true,
            reason: None,
        }
    }
}

#[derive(Debug, Clone, Copy)]
struct Take {
    asset: MediaId,
    rate: u32,
    channels: u16,
    frames: u64,
}

#[derive(Debug, Default)]
pub(super) struct DryGuitar {
    state: DryGuitarState,
    take: Option<Take>,
    seq: u32,
    /// When the worker was last known to have the recording, or was sent it.
    heard: Option<Instant>,
    sent: Option<Instant>,
    lease: Option<Lease>,
}

/// What the worker's report asks of a recording that should be playing.
#[derive(Debug, PartialEq, Eq)]
enum Next {
    Wait,
    /// A preset was loaded with a new worker, which has not got it.
    SendAgain,
    Ended,
    Stop(&'static str),
}

impl DryGuitar {
    pub(super) fn state(&self) -> DryGuitarState {
        self.state.clone()
    }
    fn command(&mut self) -> Option<BackingCommand> {
        let take = self.take?;
        self.seq = self.seq.wrapping_add(1);
        self.sent = Some(Instant::now());
        Some(BackingCommand::Play {
            asset: take.asset,
            channels: take.channels,
            frames: take.frames,
            from: 0,
            seq: self.seq,
            repeat: self.state.repeat,
            range: None,
            click: None,
            speed: None,
            stems: None,
            // The level into an amp sets its drive: play what was recorded.
            gain_db: 0.0,
        })
    }
    fn stopped(&mut self, reason: Option<&str>) {
        self.state.playing = false;
        self.state.reason = reason.map(str::to_owned);
        self.lease = None;
    }
    fn next(&mut self, running: bool, status: Option<BackingStatus>, now: Instant) -> Next {
        if let Some(status) = status.filter(|s| running && s.seq == self.seq) {
            self.heard = Some(now);
            return if status.missing {
                Next::Stop("The recording is missing or damaged")
            } else if status.ended {
                Next::Ended
            } else {
                Next::Wait
            };
        }
        let since = |at: Option<Instant>| at.map_or(Duration::ZERO, |at| now.duration_since(at));
        if since(self.heard) > CONTINUE_WINDOW {
            Next::Stop("The audio stopped. Play it again when the sound is back.")
        } else if running && since(self.sent) > REPORT_WINDOW {
            Next::SendAgain
        } else {
            Next::Wait
        }
    }
}

async fn send(shared: &Shared, command: BackingCommand) -> Result<(), Refusal> {
    send_utility(shared, HostUtility::DryGuitar { command }).await
}

pub(super) async fn play(
    shared: &Shared,
    guitar: &mut DryGuitar,
    asset: MediaId,
) -> Result<(), Refusal> {
    if shared.captures.reamping() {
        return Err((StatusCode::CONFLICT, crate::capture::REAMP_LOCKED.into()));
    }
    let store = store(shared)?;
    let gone = |_| {
        (
            StatusCode::NOT_FOUND,
            "That recording is no longer in Library".to_owned(),
        )
    };
    let manifest = store.manifest(asset.as_str()).map_err(gone)?;
    if manifest.kind != MediaKind::Di {
        return Err((
            StatusCode::UNPROCESSABLE_ENTITY,
            "Choose a dry guitar recording".into(),
        ));
    }
    let rate = super::running_rate(shared);
    let render = manifest
        .renders
        .iter()
        .find(|render| rate.is_none_or(|rate| render.rate == rate))
        .ok_or((
            StatusCode::CONFLICT,
            "This recording is not prepared for the running audio".to_owned(),
        ))?;
    let lease = store.lease(asset.as_str()).map_err(|_| {
        (
            StatusCode::NOT_FOUND,
            "That recording is no longer in Library".to_owned(),
        )
    })?;
    let before = guitar.take.replace(Take {
        asset,
        rate: render.rate,
        channels: render.channels,
        frames: render.frames,
    });
    let command = guitar.command().expect("a take was just chosen");
    if let Err(refusal) = send(shared, command).await {
        guitar.take = before;
        return Err(refusal);
    }
    guitar.heard = Some(Instant::now());
    guitar.lease = Some(lease);
    guitar.state.asset = Some(asset.as_str().to_owned());
    guitar.state.playing = true;
    guitar.state.reason = None;
    Ok(())
}

pub(super) async fn stop(shared: &Shared, guitar: &mut DryGuitar) -> Result<(), Refusal> {
    if guitar.state.playing {
        guitar.seq = guitar.seq.wrapping_add(1);
        let seq = guitar.seq;
        // With the audio already gone there is nothing left to stop.
        if worker_host(shared).is_some() {
            send(shared, BackingCommand::Stop { seq }).await?;
        }
    }
    guitar.stopped(None);
    Ok(())
}

pub(super) async fn repeat(
    shared: &Shared,
    guitar: &mut DryGuitar,
    repeat: bool,
) -> Result<(), Refusal> {
    if guitar.state.playing {
        send(shared, BackingCommand::Repeat { repeat }).await?;
    }
    guitar.state.repeat = repeat;
    Ok(())
}

/// Follows the worker. A preset loaded with a new worker starts the recording
/// again, so it keeps playing while presets are compared.
pub(super) async fn observe(shared: &Shared, guitar: &mut DryGuitar) -> bool {
    if !guitar.state.playing {
        return false;
    }
    let host = worker_host(shared);
    let running = host.is_some();
    let status = host.and_then(|(_, host)| host).and_then(|h| h.dry_guitar);
    match guitar.next(running, status, Instant::now()) {
        Next::Wait => false,
        Next::Ended => {
            guitar.stopped(None);
            true
        }
        Next::Stop(reason) => {
            guitar.stopped(Some(reason));
            true
        }
        Next::SendAgain => {
            if super::running_rate(shared) != guitar.take.map(|take| take.rate) {
                guitar.stopped(Some("This recording is not prepared for the running audio"));
                return true;
            }
            if let Some(command) = guitar.command() {
                // A refusal is tried again until the wait runs out.
                let _ = send(shared, command).await;
            }
            false
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn playing() -> DryGuitar {
        let mut guitar = DryGuitar {
            take: Some(Take {
                asset: MediaId::parse("01JD2W8T3N8M4K6V0P7Q9R1S2T").unwrap(),
                rate: 48_000,
                channels: 1,
                frames: 48_000,
            }),
            ..DryGuitar::default()
        };
        let Some(BackingCommand::Play {
            gain_db,
            repeat,
            seq,
            ..
        }) = guitar.command()
        else {
            panic!("no play command");
        };
        assert_eq!((gain_db, repeat, seq), (0.0, true, 1));
        guitar.state.playing = true;
        guitar.heard = guitar.sent;
        guitar
    }

    #[test]
    fn a_recording_follows_a_new_worker_and_gives_up_when_the_audio_stays_away() {
        let mut guitar = playing();
        let start = guitar.sent.unwrap();
        let at = |ms| start + Duration::from_millis(ms);
        let reports = |seq, ended, missing| {
            Some(BackingStatus {
                seq,
                ended,
                missing,
                ..BackingStatus::default()
            })
        };
        // The first report can be older than the command.
        assert_eq!(
            guitar.next(true, reports(0, false, false), at(200)),
            Next::Wait
        );
        assert_eq!(
            guitar.next(true, reports(1, false, false), at(400)),
            Next::Wait
        );
        // A preset loads: no worker, then one that has never heard of it.
        assert_eq!(guitar.next(false, None, at(3000)), Next::Wait);
        assert_eq!(
            guitar.next(true, reports(0, false, false), at(5000)),
            Next::SendAgain
        );
        assert_eq!(
            guitar.next(true, reports(1, true, false), at(6000)),
            Next::Ended
        );
        assert!(matches!(
            guitar.next(true, reports(1, false, true), at(6000)),
            Next::Stop(_)
        ));
        assert_eq!(guitar.next(false, None, at(20_000)), Next::Wait);
        assert!(matches!(
            guitar.next(false, None, at(22_000)),
            Next::Stop(_)
        ));
    }
}
