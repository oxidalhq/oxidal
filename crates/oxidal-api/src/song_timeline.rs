// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! A song's timeline: which preset and scene plays, and how much room each
//! part of the track makes, from one moment to the next.
//!
//! Every change holds the whole state, so any point in the song has one
//! answer. The audio worker gets the stem levels in advance and applies them
//! while it reads the song. This follower sends each preset change a moment
//! early and the worker makes it when the song gets there.
//! @see docs/media.md
use crate::{
    Shared, failure,
    media::{Store, valid_id, write_atomic},
    media_api::{blocking, no_store, store},
    midi_recall::bank::{SongSound, song_sound},
    player::{Player, PlayerSnapshot, PlayerState},
    presets::RigNames,
};
use axum::{
    Json,
    extract::{Path, State, rejection::JsonRejection},
    http::StatusCode,
    response::{IntoResponse, Response},
};
use oxidal_audio::{
    backing::{BackingCommand, BackingStatus, MediaId, STEM_NAMES, StemCue},
    lifecycle::AudioPhase,
    tools::HostUtility,
};
use oxidal_engine::protocol::{RigAudioAction, RigAudioCommand, SongTime};
use oxidal_presets::BundleStore;
use oxidal_splitter::StemRole;
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    sync::{Arc, Mutex, Weak},
    time::{Duration, Instant},
};

const MOST_CHANGES: usize = 128;
/// The shortest part, as in the editor.
const APART_MS: u32 = 100;
const LONGEST_FADE_MS: u32 = oxidal_engine::protocol::LONGEST_FADE_SECONDS * 1000;
/// Send a change this long before it is due. The player's buttons wait behind
/// it, so it is no longer than the device needs.
const LEAD_SECONDS: f64 = 0.3;
const TICK: Duration = Duration::from_millis(25);
/// Then say why instead of trying the same change for ever.
const TRIES: u32 = 40;

/// A preset by its identity, which stays the same when it gets a new version.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TimelinePreset {
    pub id: String,
    pub name: String,
    /// The version chosen in the editor.
    pub revision: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TimelineRoom {
    pub role: StemRole,
    /// How much this part of the track is turned down. None mutes it.
    pub db: Option<f32>,
}

/// What plays from `atMs` until the next change.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TimelineChange {
    pub id: String,
    pub at_ms: u32,
    pub preset: TimelinePreset,
    /// A scene ID of the preset. None keeps the scene it starts on.
    pub scene: Option<String>,
    /// Move only continuous controls from the playing scene to this scene.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub morph_target: Option<String>,
    pub room: Vec<TimelineRoom>,
    /// Nothing to play: the guitar is silent and the track plays every part.
    pub rest: bool,
    /// How long it blends with the part before. 0 is the quickest blend.
    pub fade_ms: u32,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SongTimeline {
    pub revision: u32,
    /// Off keeps the changes but plays the song without them.
    pub following: bool,
    pub changes: Vec<TimelineChange>,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TimelineView {
    pub source: String,
    pub timeline: SongTimeline,
    /// The loaded presets in their order, then those a change still names.
    pub presets: Vec<TimelineChoice>,
    /// The preset and scene in the rig now.
    pub playing: Option<TimelineSound>,
    /// Why the last change was not made.
    pub notice: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TimelineChoice {
    pub preset: TimelinePreset,
    pub scenes: Vec<TimelineScene>,
    /// Only a loaded preset can start without a gap.
    pub loaded: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TimelineScene {
    pub id: String,
    pub name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TimelineSound {
    pub preset: String,
    pub scene: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SaveTimeline {
    /// The revision being edited.
    pub expected: u32,
    pub following: bool,
    pub changes: Vec<TimelineChange>,
}

#[derive(Debug, Default)]
pub struct Timelines {
    read: Mutex<HashMap<String, Arc<SongTimeline>>>,
    /// Preset version to preset identity. A version never changes.
    identities: Mutex<HashMap<String, String>>,
}

impl SongTimeline {
    fn validate(&self) -> Result<(), &'static str> {
        if self.changes.len() > MOST_CHANGES {
            return Err("Use up to 128 changes in one song");
        }
        for (i, change) in self.changes.iter().enumerate() {
            let text = |value: &str, most| !value.is_empty() && value.len() <= most;
            if !text(&change.id, 64)
                || !text(&change.preset.id, 128)
                || !text(&change.preset.name, 512)
                || !text(&change.preset.revision, 128)
                || change.scene.as_ref().is_some_and(|id| !text(id, 128))
                || self.changes[..i].iter().any(|c| c.id == change.id)
            {
                return Err("Choose a preset for every change");
            }
            if let Some(target) = &change.morph_target
                && (change.rest
                    || !text(target, 128)
                    || change.scene.as_ref().is_none_or(|base| base == target))
            {
                return Err("Morph needs two different scenes and cannot play during Rest");
            }
            if change.fade_ms > LONGEST_FADE_MS {
                return Err("Choose a fade of up to 4 seconds");
            }
            if change.room.iter().enumerate().any(|(n, room)| {
                room.db.is_some_and(|db| !(-60.0..=0.0).contains(&db))
                    || change.room[..n].iter().any(|r| r.role == room.role)
            }) {
                return Err("Turn a part of the track down by 0 to 60 dB");
            }
        }
        if self
            .changes
            .windows(2)
            .any(|pair| pair[1].at_ms < pair[0].at_ms.saturating_add(APART_MS))
        {
            return Err("Keep changes at least 0.1 seconds apart");
        }
        Ok(())
    }

    /// Compare at the same whole frames the worker uses for stem cues. Converting
    /// a frame back to milliseconds can put it just before the cue at 44.1 kHz.
    fn begun(&self, rate: u32, position: u64) -> usize {
        self.changes
            .partition_point(|c| frame(c.at_ms, rate) <= position)
    }

    fn cues(&self, rate: u32) -> Vec<StemCue> {
        if !self.following {
            return vec![];
        }
        self.changes
            .iter()
            .map(|change| {
                let mut gains = [1.0; 6];
                for room in change.room.iter().filter(|_| !change.rest) {
                    if let Some(i) = STEM_NAMES.iter().position(|n| *n == room.role.name()) {
                        gains[i] = room.db.map_or(0.0, |db| 10f32.powf(db / 20.0));
                    }
                }
                StemCue {
                    at: frame(change.at_ms, rate),
                    gains,
                    fade: frame(change.fade_ms, rate) as u32,
                }
            })
            .collect()
    }
}

fn frame(ms: u32, rate: u32) -> u64 {
    u64::from(ms) * u64::from(rate) / 1000
}

impl Timelines {
    /// Read the saved timelines again after files arrived from a backup.
    pub(crate) fn reload(&self) {
        self.read.lock().unwrap_or_else(|e| e.into_inner()).clear();
    }
    fn load(&self, store: &Store, source: &str) -> Arc<SongTimeline> {
        let mut read = self.read.lock().unwrap_or_else(|e| e.into_inner());
        read.entry(source.to_owned())
            .or_insert_with(|| {
                let saved = std::fs::read(path(store, source))
                    .ok()
                    .and_then(|bytes| serde_json::from_slice::<SongTimeline>(&bytes).ok())
                    .filter(|timeline| timeline.validate().is_ok());
                Arc::new(saved.unwrap_or_default())
            })
            .clone()
    }

    /// Which preset a version belongs to.
    fn identity(&self, shared: &Shared, revision: &str) -> Option<String> {
        let mut known = self.identities.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(id) = known.get(revision) {
            return Some(id.clone());
        }
        let root = shared.config.preset_dir.join("bundles");
        let id = BundleStore::new(root)
            .manifest(revision)
            .ok()?
            .id
            .to_string();
        known.insert(revision.to_owned(), id.clone());
        Some(id)
    }

    /// The loaded version of a preset: the one chosen, or another version of
    /// the same preset that the player has loaded since.
    fn loaded(&self, shared: &Shared, preset: &TimelinePreset) -> Option<String> {
        let ready = ready(shared);
        if ready.contains(&preset.revision) {
            return Some(preset.revision.clone());
        }
        ready
            .into_iter()
            .find(|r| self.identity(shared, r).as_ref() == Some(&preset.id))
    }
}

/// Every preset that can start without a gap, the playing one included.
fn ready(shared: &Shared) -> Vec<String> {
    let rig = shared.rig_playback.snapshot();
    let (AudioPhase::Running, Some(playing), Some(control)) =
        (rig.phase, rig.configured, rig.control)
    else {
        return vec![];
    };
    let mut ready: Vec<String> = control
        .prepared
        .into_iter()
        .filter(|p| p.error.is_none())
        .map(|p| p.revision)
        .collect();
    if !ready.contains(&playing.revision) {
        ready.insert(0, playing.revision);
    }
    ready
}

fn choice(shared: &Shared, names: &RigNames, revision: &str) -> Option<TimelineChoice> {
    let root = shared.config.preset_dir.join("bundles");
    let manifest = BundleStore::new(root).manifest(revision).ok()?;
    Some(TimelineChoice {
        preset: TimelinePreset {
            id: manifest.id.to_string(),
            name: names.of(revision, &manifest.name),
            revision: revision.to_owned(),
        },
        scenes: manifest
            .scenes()
            .ok()
            .flatten()
            .map_or_else(Vec::new, |set| set.scenes)
            .into_iter()
            .map(|scene| TimelineScene {
                id: scene.id,
                name: scene.name,
            })
            .collect(),
        loaded: true,
    })
}

fn path(store: &Store, source: &str) -> std::path::PathBuf {
    store
        .root()
        .join("timelines")
        .join(format!("{source}.json"))
}

/// The song a cued track belongs to: a saved mix plays its source's timeline.
fn song_of(store: &Store, track: &str) -> String {
    store
        .manifest(track)
        .ok()
        .and_then(|m| crate::songs::generated_mix(&m).map(|(source, _)| source.to_owned()))
        .unwrap_or_else(|| track.to_owned())
}

/// The planned stem levels to send with a play. None while audio is stopped.
pub(crate) async fn cues(shared: &Shared, source: MediaId) -> Option<BackingCommand> {
    let store = shared.media.as_ref().ok()?.clone();
    let rate = shared.player.subscribe().borrow().track.as_ref()?.rate;
    let timeline = shared.song_timelines.load(&store, source.as_str());
    Some(BackingCommand::StemCues {
        source,
        cues: timeline.cues(rate),
    })
}

fn show(shared: &Shared, source: String, timeline: &SongTimeline) -> TimelineView {
    let names = RigNames::read(&shared.config.preset_dir);
    let mut presets: Vec<TimelineChoice> = vec![];
    for revision in ready(shared) {
        if let Some(found) = choice(shared, &names, &revision)
            && !presets.iter().any(|p| p.preset.id == found.preset.id)
        {
            presets.push(found);
        }
    }
    for change in &timeline.changes {
        if !presets.iter().any(|p| p.preset.id == change.preset.id) {
            let known = choice(shared, &names, &change.preset.revision);
            let (preset, scenes) = known.map_or_else(
                || (change.preset.clone(), vec![]),
                |known| (known.preset, known.scenes),
            );
            presets.push(TimelineChoice {
                preset,
                scenes,
                loaded: false,
            });
        }
    }
    let rig = shared.rig_playback.snapshot();
    let playing = rig.configured.as_ref().and_then(|configured| {
        Some(TimelineSound {
            preset: shared
                .song_timelines
                .identity(shared, &configured.revision)?,
            scene: rig.control.as_ref().and_then(|c| c.scene.clone()),
        })
    });
    TimelineView {
        source,
        timeline: timeline.clone(),
        presets,
        playing,
        notice: None,
    }
}

pub(crate) async fn view(
    State(shared): State<Arc<Shared>>,
    Path(source): Path<String>,
) -> Response {
    let store = match store(&shared) {
        Ok(store) => store,
        Err(response) => return *response,
    };
    let seen = shared.clone();
    match blocking(move || {
        let _ = store.manifest(&source)?;
        let source = song_of(&store, &source);
        let timeline = seen.song_timelines.load(&store, &source);
        Ok(show(&seen, source, &timeline))
    })
    .await
    {
        Ok(mut view) => {
            view.notice = shared.player.timeline_warning(&view.source).await;
            no_store(StatusCode::OK, view)
        }
        Err(response) => *response,
    }
}

pub(crate) async fn save(
    State(shared): State<Arc<Shared>>,
    Path(source): Path<String>,
    body: Result<Json<SaveTimeline>, JsonRejection>,
) -> Response {
    let Ok(Json(request)) = body else {
        return failure(StatusCode::BAD_REQUEST, "Send the song's changes");
    };
    let store = match store(&shared) {
        Ok(store) => store,
        Err(response) => return *response,
    };
    if !valid_id(&source) || store.manifest(&source).is_err() {
        return failure(StatusCode::NOT_FOUND, "That track is no longer in Library");
    }
    let Ok(_permit) = shared.song_write.clone().try_acquire_owned() else {
        return failure(StatusCode::CONFLICT, "A song edit is already in progress");
    };
    let source = song_of(&store, &source);
    let before = shared.song_timelines.load(&store, &source);
    // Protect stops edits. Turning Follow on or off is part of playing.
    if before.changes != request.changes
        && let Some(reason) = shared.protect.refuse(false)
    {
        return crate::protect::locked(reason).into_response();
    }
    if before.revision != request.expected {
        return failure(
            StatusCode::CONFLICT,
            "This timeline changed on another screen. Compare your draft with the device before choosing which copy to keep",
        );
    }
    let next = SongTimeline {
        revision: before.revision.wrapping_add(1),
        following: request.following,
        changes: request.changes,
    };
    if let Err(reason) = next.validate() {
        return failure(StatusCode::BAD_REQUEST, reason);
    }
    let file = path(&store, &source);
    let written = serde_json::to_vec(&next)
        .map_err(std::io::Error::other)
        .and_then(|bytes| {
            std::fs::create_dir_all(store.root().join("timelines"))?;
            write_atomic(&file, &bytes)
        });
    if let Err(error) = written {
        return failure(
            StatusCode::INTERNAL_SERVER_ERROR,
            &format!("Could not save the timeline: {error}"),
        );
    }
    let next = Arc::new(next);
    if let Ok(mut read) = shared.song_timelines.read.lock() {
        read.insert(source.clone(), next.clone());
    }
    // Heard at once when this song's stems are playing.
    let playing = shared
        .player
        .subscribe()
        .borrow()
        .stems
        .as_ref()
        .is_some_and(|stems| stems.source == source);
    if playing
        && let Some(id) = MediaId::parse(&source)
        && let Some(command) = cues(&shared, id).await
    {
        // Refused while audio is stopped; the next Play sends it again.
        let _ = crate::player::send_utility(&shared, HostUtility::Backing { command }).await;
    }
    no_store(StatusCode::OK, show(&shared, source, &next))
}

/// Where the song is between two reports from the audio worker.
#[derive(Debug, Default)]
struct Clock {
    seq: u32,
    frame: u64,
    seen: Option<Instant>,
    /// A change made here means the song is at least this far.
    floor: f64,
}
impl Clock {
    fn read(&mut self, seq: u32, frame: u64, per_second: f64) -> f64 {
        if self.seq != seq || frame < self.frame {
            self.floor = 0.0;
        }
        if self.seen.is_none() || self.seq != seq || self.frame != frame {
            (self.seq, self.frame, self.seen) = (seq, frame, Some(Instant::now()));
        }
        let since = self.seen.map_or(0.0, |at| at.elapsed().as_secs_f64());
        // Reports come five times a second. Never run far ahead of a late one.
        (frame as f64 + since.min(0.5) * per_second).max(self.floor)
    }
}

#[derive(Debug, Default)]
struct Follower {
    clock: Clock,
    /// The song and the change that was made last.
    made: Option<(u32, TimelineChange)>,
    /// Failed attempts belong only to this playback and this exact cue.
    retry: Option<(u32, TimelineChange, u32)>,
    resting: bool,
    track: Option<(String, String)>,
}

pub(crate) fn follow(shared: Weak<Shared>) {
    tokio::spawn(async move {
        let mut timer = tokio::time::interval(TICK);
        timer.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        let mut follower = Follower::default();
        loop {
            timer.tick().await;
            let Some(shared) = shared.upgrade() else {
                break;
            };
            follower.step(&shared).await;
        }
    });
}

// Morph runs in wall time. Match the track speed and shorten a late entry
// to reach the target at the original end of the fade.
fn morph_duration(change: &TimelineChange, rate: u32, now: f64, per_second: f64) -> Option<u32> {
    change.morph_target.as_ref()?;
    let end = frame(change.at_ms.saturating_add(change.fade_ms), rate);
    Some(
        ((end as f64 - now) * 1000.0 / per_second)
            .round()
            .clamp(10.0, 10000.0) as u32,
    )
}

impl Follower {
    fn retry(&mut self, seq: u32, change: &TimelineChange) -> bool {
        if let Some((play, cue, attempts)) = &mut self.retry
            && *play == seq
            && *cue == *change
        {
            if *attempts >= TRIES {
                return false;
            }
            *attempts += 1;
        } else {
            self.retry = Some((seq, change.clone(), 1));
        }
        true
    }

    /// Follow was turned off, or the player jumped before the first clip.
    async fn leave_cue(&mut self, rig: &impl TimelineRig) {
        self.made = None;
        self.retry = None;
        if self.resting && rig.set_rest(false, 0, None).await {
            self.resting = false;
        }
    }

    async fn step(&mut self, shared: &Shared) {
        let snapshot = shared.player.subscribe().borrow().clone();
        let Some(track) = snapshot
            .track
            .as_ref()
            .filter(|_| snapshot.state == PlayerState::Playing)
        else {
            shared.history.observe_cue("", 0, None);
            self.stopped();
            return;
        };
        let Ok(store) = &shared.media else { return };
        if self.track.as_ref().is_none_or(|(id, _)| *id != track.id) {
            self.track = Some((track.id.clone(), song_of(store, &track.id)));
        }
        let Some((_, source)) = self.track.clone() else {
            return;
        };
        let timeline = shared.song_timelines.load(store, &source);
        let begun = timeline.begun(track.rate, snapshot.frame);
        shared.history.observe_cue(
            &track.id,
            timeline.revision,
            timeline
                .changes
                .get(..begun)
                .and_then(|past| past.last())
                .filter(|_| timeline.following),
        );
        let status = (timeline.following && !timeline.changes.is_empty())
            .then(|| crate::player::worker_host(shared))
            .flatten()
            .and_then(|(_, host)| host)
            .and_then(|host| host.backing);
        self.advance(
            shared,
            &shared.player,
            &source,
            &timeline,
            &snapshot,
            status,
        )
        .await;
    }

    fn stopped(&mut self) {
        // The worker brings the guitar back when the song stops.
        self.made = None;
        self.retry = None;
        self.resting = false;
        self.clock = Clock::default();
    }

    /// Reconcile one report with a saved timeline. No editor needs to be open.
    async fn advance(
        &mut self,
        rig: &impl TimelineRig,
        player: &Player,
        source: &str,
        timeline: &SongTimeline,
        snapshot: &PlayerSnapshot,
        status: Option<BackingStatus>,
    ) {
        let Some(track) = &snapshot.track else { return };
        if !timeline.following || timeline.changes.is_empty() {
            if (self.made.is_some() || self.resting || self.retry.is_some())
                && let Some(seq) = player.playing_sequence(&track.id).await
            {
                self.leave_cue(rig).await;
                self.clock = Clock::default();
                player
                    .timeline_notice(seq, source, self.resting.then(|| RELEASE_FAILED.to_owned()))
                    .await;
            }
            return;
        }
        let Some(status) = status.filter(|status| status.playing && !status.missing) else {
            return;
        };
        if player.playing_sequence(&track.id).await != Some(status.seq) {
            return;
        }
        let per_second =
            f64::from(track.rate) * f64::from(snapshot.speed_percent.unwrap_or(100)) / 100.0;
        // Even if the next report is late, never extrapolate through a loop boundary.
        let end = snapshot.range.map_or(track.frames, |range| range.b);
        let now = self
            .clock
            .read(status.seq, status.frame, per_second)
            .min(end.saturating_sub(1) as f64);
        let begun = timeline.begun(track.rate, now as u64);
        let (past, future) = timeline.changes.split_at(begun);
        if let Some(change) = past.last() {
            // Leave a manual selection alone until the next cue.
            if !self
                .made
                .as_ref()
                .is_some_and(|(seq, made)| *seq == status.seq && made == change)
            {
                let morph_ms = morph_duration(change, track.rate, now, per_second);
                if let Some(result) = self.apply(rig, change, status.seq, None, morph_ms).await {
                    player
                        .timeline_notice(status.seq, source, result.err())
                        .await;
                }
                return;
            }
        } else if self.made.is_some() || self.resting {
            self.leave_cue(rig).await;
            player
                .timeline_notice(
                    status.seq,
                    source,
                    self.resting.then(|| RELEASE_FAILED.to_owned()),
                )
                .await;
        }
        let Some(next) = future.first() else { return };
        let at = frame(next.at_ms, track.rate);
        if at >= end || at as f64 - now > LEAD_SECONDS * per_second {
            return;
        }
        let song = SongTime {
            seq: status.seq,
            frame: at,
        };
        let morph_ms = morph_duration(next, track.rate, at as f64, per_second);
        if let Some(result) = self
            .apply(rig, next, status.seq, Some(song), morph_ms)
            .await
        {
            self.clock.floor = at as f64;
            player
                .timeline_notice(status.seq, source, result.err())
                .await;
        }
    }

    /// None leaves this cue pending. Only advance the clock after a final result.
    async fn apply(
        &mut self,
        rig: &impl TimelineRig,
        change: &TimelineChange,
        seq: u32,
        song: Option<SongTime>,
        morph_ms: Option<u32>,
    ) -> Option<Result<(), String>> {
        let mut result = if change.rest {
            if rig.set_rest(true, change.fade_ms, song).await {
                self.resting = true;
                Ok(())
            } else {
                Err("Rest could not start".into())
            }
        } else if let Some(fade_ms) = morph_ms {
            let timed = TimelineChange {
                fade_ms,
                ..change.clone()
            };
            rig.select(&timed, self.resting, song).await
        } else {
            // While muted we can switch early, then fade the guitar in on the beat.
            rig.select(change, self.resting, song).await
        };
        if let Err(reason) = &result {
            if reason == NOT_LOADED {
                result = Err(format!("{} is not loaded", change.preset.name));
            } else if change.morph_target.is_none()
                && (!self.resting || change.rest)
                && self.retry(seq, change)
            {
                return None;
            }
        }
        // A refused scene change must not delay unmuting for a second of retries.
        // A missing preset leaves the old sound in place. It must still come
        // out of Rest at the original deadline, just as a loaded preset would.
        if self.resting && !change.rest {
            if rig.set_rest(false, change.fade_ms, song).await {
                self.resting = false;
            } else if self.retry(seq, change) {
                return None;
            } else {
                result = Err(RELEASE_FAILED.into());
            }
        }
        self.retry = None;
        self.made = Some((seq, change.clone()));
        Some(result)
    }
}

/// The two commands a timeline sends to the playing rig.
trait TimelineRig {
    async fn select(
        &self,
        change: &TimelineChange,
        silent: bool,
        song: Option<SongTime>,
    ) -> Result<(), String>;
    async fn set_rest(&self, on: bool, fade_ms: u32, song: Option<SongTime>) -> bool;
}

impl TimelineRig for Shared {
    async fn select(
        &self,
        change: &TimelineChange,
        silent: bool,
        song: Option<SongTime>,
    ) -> Result<(), String> {
        let revision = self
            .song_timelines
            .loaded(self, &change.preset)
            .ok_or(NOT_LOADED)?;
        if change.morph_target.is_some() && (silent || revision != change.preset.revision) {
            return Err("Morph needs the saved preset version playing on its base scene".into());
        }
        song_sound(
            self,
            SongSound {
                revision: &revision,
                scene: change.scene.as_deref(),
                morph_target: change.morph_target.as_deref(),
                fade_ms: if silent { 0 } else { change.fade_ms },
                song: song.filter(|_| !silent),
            },
        )
        .await
    }

    async fn set_rest(&self, on: bool, fade_ms: u32, song: Option<SongTime>) -> bool {
        let rig = self.rig_playback.snapshot();
        let Some(rate) = rig
            .configured
            .as_ref()
            .filter(|_| rig.phase == AudioPhase::Running)
            .map(|c| c.stream.input.sample_rate)
        else {
            return false;
        };
        let action = RigAudioCommand {
            session: rig.session,
            expected_revision: rig.revision,
            action: RigAudioAction::HostUtility {
                command: HostUtility::Rest {
                    on,
                    fade_frames: frame(fade_ms, rate) as u32,
                },
            },
        };
        self.rig_playback
            .dispatch_at(action, None, song)
            .await
            .is_ok()
    }
}

const NOT_LOADED: &str = "not loaded";
const RELEASE_FAILED: &str = "The guitar could not come back after Rest";

#[cfg(test)]
mod tests {
    use super::*;

    fn change(id: &str, at_ms: u32) -> TimelineChange {
        TimelineChange {
            id: id.into(),
            at_ms,
            preset: TimelinePreset {
                id: "preset".into(),
                name: "Glass Clean".into(),
                revision: "abc".into(),
            },
            scene: None,
            morph_target: None,
            room: vec![],
            rest: false,
            fade_ms: 0,
        }
    }

    #[derive(Default)]
    struct TestRig {
        muted: std::cell::Cell<bool>,
        reject_release: std::cell::Cell<bool>,
        release: std::cell::Cell<Option<(u32, Option<SongTime>)>>,
    }

    impl TimelineRig for TestRig {
        async fn select(
            &self,
            change: &TimelineChange,
            silent: bool,
            _: Option<SongTime>,
        ) -> Result<(), String> {
            assert_eq!(silent, self.muted.get());
            match change.id.as_str() {
                "lead" => Err(NOT_LOADED.into()),
                "clean" => Ok(()),
                "scene" => Err("Scene unavailable".into()),
                _ => panic!("unexpected sound"),
            }
        }

        async fn set_rest(&self, on: bool, fade_ms: u32, when: Option<SongTime>) -> bool {
            if !on {
                if self.reject_release.get() {
                    return false;
                }
                self.release.set(Some((fade_ms, when)));
            }
            self.muted.set(on);
            true
        }
    }

    const RATE: u32 = 48_000;
    const LOOP_END: u64 = 4 * RATE as u64;
    const SONG: &str = "01JD2W8T3N8M4K6V0P7Q9R1S2T";
    const CLEAN: f32 = 0.25;
    const MANUAL: f32 = 0.5;

    /// A real backing reader and host output, with a constant input identifying
    /// the selected sound. Only preset selection and worker dispatch are simulated.
    struct OfflineRig {
        host: std::cell::RefCell<oxidal_audio::tools::HostSignal>,
        level: std::cell::Cell<f32>,
        player: Player,
    }

    impl OfflineRig {
        async fn transport(&self, from: Option<u64>) {
            let track = crate::player::CuedTrack {
                id: SONG.into(),
                title: "Test backing".into(),
                frames: LOOP_END + u64::from(RATE),
                rate: RATE,
                channels: 1,
                trim_db: 0.0,
            };
            let range = oxidal_audio::backing::LoopRange { a: 0, b: LOOP_END };
            let command = self.player.test_transport(track, from, Some(range)).await;
            self.host
                .borrow_mut()
                .command(HostUtility::Backing { command });
        }

        fn block(&self, size: usize) -> f32 {
            let mut left = [self.level.get(); 128];
            let mut right = left;
            self.host
                .borrow_mut()
                .output(&mut left[..size], &mut right[..size]);
            assert_eq!(left, right);
            left[size - 1]
        }

        /// Stop precisely at the requested frame. The reader may still be filling
        /// its ring, so never use the wall clock to decide where a cue landed.
        fn render_to(&self, target: u64) -> f32 {
            let started = Instant::now();
            let mut sample = 0.0;
            loop {
                let status = self.host.borrow().song();
                assert!(
                    status.playing && !status.missing && started.elapsed() < Duration::from_secs(5),
                    "{status:?}"
                );
                if status.frame == target {
                    return sample;
                }
                let end = if target == 0 { LOOP_END } else { target };
                assert!(status.frame < end);
                sample = self.block((end - status.frame).min(128) as usize);
                if self.host.borrow().song().frame == status.frame {
                    std::thread::sleep(Duration::from_millis(1));
                }
            }
        }

        async fn report(&self, follower: &mut Follower, timeline: &SongTimeline) {
            let snapshot = self.player.subscribe().borrow().clone();
            let status = self.host.borrow().song();
            follower
                .advance(self, &self.player, SONG, timeline, &snapshot, Some(status))
                .await;
        }

        fn wait_for(&self, when: Option<SongTime>) {
            if let Some(at) = when {
                assert_eq!(at.seq, self.host.borrow().song().seq);
                assert!(at.frame < LOOP_END);
                self.render_to(at.frame);
            }
        }
    }

    impl TimelineRig for OfflineRig {
        async fn select(
            &self,
            change: &TimelineChange,
            silent: bool,
            when: Option<SongTime>,
        ) -> Result<(), String> {
            if change.preset.id == "missing" {
                return Err(NOT_LOADED.into());
            }
            if change.scene.as_deref() == Some("removed") {
                return Err("Scene unavailable".into());
            }
            if !silent {
                self.wait_for(when);
            }
            self.level.set(CLEAN);
            Ok(())
        }
        async fn set_rest(&self, on: bool, fade_ms: u32, when: Option<SongTime>) -> bool {
            self.wait_for(when);
            self.host.borrow_mut().command(HostUtility::Rest {
                on,
                fade_frames: frame(fade_ms, RATE) as u32,
            });
            true
        }
    }

    #[tokio::test]
    async fn offline_timeline_recovers_sound_and_warns_through_transport_changes() {
        use oxidal_audio::{backing, tools::HostSignal};
        struct Render(std::path::PathBuf);
        impl Drop for Render {
            fn drop(&mut self) {
                let _ = std::fs::remove_dir_all(&self.0);
            }
        }
        let dir = std::env::temp_dir().join(format!("oxidal-timeline-{}", std::process::id()));
        std::fs::create_dir(&dir).unwrap();
        let root = Render(dir);
        let asset = root.0.join("assets").join(SONG);
        std::fs::create_dir_all(&asset).unwrap();
        std::fs::write(
            asset.join("play-48000.f32"),
            vec![0u8; 5 * RATE as usize * 4],
        )
        .unwrap();
        let mut host = HostSignal::new(RATE, true, Default::default());
        host.attach_backing(backing::start(RATE, root.0.clone()));
        let rig = OfflineRig {
            host: std::cell::RefCell::new(host),
            level: std::cell::Cell::new(0.0),
            player: Player::load(root.0.join("player.json"), None),
        };
        let events = rig.player.subscribe();
        let mut follower = Follower::default();
        let mut timeline = SongTimeline {
            revision: 1,
            following: true,
            changes: vec![
                change("clean", 0),
                change("rest", 1000),
                change("lead", 2000),
                change("return", 3000),
                change("outside", 4000),
            ],
        };
        timeline.changes[1].rest = true;
        timeline.changes[2].preset.id = "missing".into();
        timeline.changes[2].preset.name = "Lead".into();
        timeline.changes[4].rest = true;
        timeline.validate().unwrap();
        rig.transport(Some(0)).await;
        for expected in ["Lead is not loaded", "Scene unavailable"] {
            rig.report(&mut follower, &timeline).await;
            assert_eq!(rig.render_to(36_000), CLEAN);
            rig.report(&mut follower, &timeline).await;
            assert_eq!(rig.host.borrow().song().frame, 48_000);
            assert_eq!(rig.render_to(84_000), 0.0);
            rig.report(&mut follower, &timeline).await;
            assert_eq!(rig.host.borrow().song().frame, 96_000);
            assert_eq!(events.borrow().notice.as_deref(), Some(expected));
            assert_eq!(
                rig.player.timeline_warning(SONG).await.as_deref(),
                Some(expected)
            );
            assert!(rig.block(1) > 0.0);
            assert_eq!(rig.render_to(97_024), CLEAN);
            // A switch by the player lasts until the next scheduled clip.
            rig.level.set(MANUAL);
            rig.report(&mut follower, &timeline).await;
            assert_eq!(rig.render_to(132_000), MANUAL);
            rig.report(&mut follower, &timeline).await;
            assert_eq!(events.borrow().notice, None);
            assert_eq!(rig.render_to(189_000), CLEAN);
            // Hold the same report past the loop boundary. A late worker
            // report must not activate the Rest at the excluded end frame.
            rig.report(&mut follower, &timeline).await;
            follower.clock.seen = Some(Instant::now() - Duration::from_millis(250));
            rig.report(&mut follower, &timeline).await;
            assert_eq!(rig.render_to(0), CLEAN);
            timeline.changes[2] = change("scene", 2000);
            timeline.changes[2].scene = Some("removed".into());
        }
        rig.transport(Some(60_000)).await;
        rig.report(&mut follower, &timeline).await;
        assert_eq!(rig.render_to(62_000), 0.0);
        timeline.following = false;
        rig.report(&mut follower, &timeline).await;
        assert_eq!(rig.render_to(64_000), CLEAN);
        rig.level.set(MANUAL);
        rig.report(&mut follower, &timeline).await;
        assert_eq!(rig.render_to(66_000), MANUAL);
        timeline.following = true;
        rig.report(&mut follower, &timeline).await;
        assert_eq!(rig.render_to(68_000), 0.0);
        rig.transport(None).await;
        follower.stopped();
        for _ in 0..8 {
            rig.block(128);
        }
        assert_eq!(rig.block(1), MANUAL);
        rig.transport(Some(70_000)).await;
        rig.report(&mut follower, &timeline).await;
        assert_eq!(rig.render_to(72_000), 0.0);
        // A seek directly into a refused scene restores the last live selection.
        rig.transport(Some(104_000)).await;
        rig.report(&mut follower, &timeline).await;
        assert_eq!(rig.render_to(106_000), MANUAL);
        assert_eq!(events.borrow().notice.as_deref(), Some("Scene unavailable"));
        rig.transport(None).await;
        assert_eq!(events.borrow().notice, None);
        assert_eq!(rig.player.timeline_warning(SONG).await, None);
    }

    #[test]
    fn morph_roundtrips_and_requires_an_explicit_base_and_distinct_target() {
        let mut timeline = SongTimeline {
            changes: vec![change("clean", 0)],
            ..Default::default()
        };
        let legacy = serde_json::to_value(&timeline).unwrap();
        assert!(legacy["changes"][0].get("morphTarget").is_none());
        assert_eq!(
            serde_json::from_value::<SongTimeline>(legacy).unwrap(),
            timeline
        );
        timeline.changes[0].morph_target = Some("lead".into());
        assert!(timeline.validate().is_err());
        timeline.changes[0].scene = Some("lead".into());
        assert!(timeline.validate().is_err());
        timeline.changes[0].scene = Some("clean".into());
        timeline.validate().unwrap();
        let stored = serde_json::to_value(&timeline).unwrap();
        assert_eq!(stored["changes"][0]["morphTarget"], "lead");
        assert_eq!(
            serde_json::from_value::<SongTimeline>(stored).unwrap(),
            timeline
        );
        timeline.changes[0].rest = true;
        assert!(timeline.validate().is_err());
    }

    #[tokio::test]
    async fn morph_follows_speed_and_seek_without_replaying_a_refused_target() {
        let mut cue = change("scene", 1000);
        cue.fade_ms = 800;
        cue.scene = Some("clean".into());
        cue.morph_target = Some("lead".into());
        let half_speed = 24_000.0;
        assert_eq!(morph_duration(&cue, RATE, 48_000.0, half_speed), Some(1600));
        assert_eq!(morph_duration(&cue, RATE, 72_000.0, half_speed), Some(600));
        assert_eq!(morph_duration(&cue, RATE, 98_000.0, half_speed), Some(10));
        let rig = TestRig::default();
        let mut follower = Follower::default();
        let result = follower.apply(&rig, &cue, 3, None, Some(600)).await;
        assert_eq!(result, Some(Err("Scene unavailable".into())));
        assert!(follower.retry.is_none());
        // Compare future reports with the saved cue, never the adjusted duration.
        assert_eq!(follower.made, Some((3, cue)));
    }

    #[test]
    fn fractional_millisecond_cues_use_the_same_frame_as_the_backing_track() {
        let timeline = SongTimeline {
            revision: 1,
            following: true,
            changes: vec![change("lead", 1001)],
        };
        let at = timeline.cues(44_100)[0].at;
        assert_eq!(at, 44_144);
        assert_eq!(timeline.begun(44_100, at - 1), 0);
        assert_eq!(timeline.begun(44_100, at), 1);
    }

    #[tokio::test]
    async fn missing_lead_after_rest_releases_the_previous_sound_on_time() {
        let mut follower = Follower::default();
        let rig = TestRig::default();
        let mut rest = change("rest", 2000);
        rest.rest = true;
        let mut lead = change("lead", 3000);
        lead.preset.name = "Lead".into();
        lead.fade_ms = 150;
        let clean = change("clean", 0);
        let deadline = SongTime {
            seq: 7,
            frame: 144000,
        };
        // Scheduled playback, then a jump straight into the same passage.
        for when in [Some(deadline), None] {
            rig.release.set(None);
            assert_eq!(
                follower.apply(&rig, &clean, 7, None, None).await,
                Some(Ok(()))
            );
            assert_eq!(
                follower.apply(&rig, &rest, 7, None, None).await,
                Some(Ok(()))
            );
            assert!(rig.muted.get());
            let warning = Some(Err("Lead is not loaded".to_owned()));
            assert_eq!(follower.apply(&rig, &lead, 7, when, None).await, warning);
            assert_eq!(rig.release.get(), Some((150, when)));
            assert!(!rig.muted.get());
            assert_eq!(
                follower.apply(&rig, &clean, 7, None, None).await,
                Some(Ok(()))
            );
            rig.release.set(None);
            assert_eq!(follower.apply(&rig, &lead, 8, None, None).await, warning);
            assert_eq!(rig.release.get(), None);
            assert!(!rig.muted.get());
        }
    }

    #[tokio::test]
    async fn refused_scene_ends_rest_on_each_loop_and_reports_a_stuck_mute() {
        let mut follower = Follower::default();
        let rig = TestRig::default();
        let mut rest = change("rest", 1000);
        rest.rest = true;
        let mut scene = change("scene", 2000);
        scene.scene = Some("removed".into());
        let when = Some(SongTime {
            seq: 1,
            frame: 96_000,
        });
        for _ in 0..2 {
            assert_eq!(
                follower.apply(&rig, &rest, 1, None, None).await,
                Some(Ok(()))
            );
            rig.release.set(None);
            assert_eq!(
                follower.apply(&rig, &scene, 1, when, None).await,
                Some(Err("Scene unavailable".into()))
            );
            assert_eq!(rig.release.get(), Some((0, when)));
            assert!(!rig.muted.get());
        }
        assert_eq!(
            follower.apply(&rig, &rest, 1, None, None).await,
            Some(Ok(()))
        );
        rig.reject_release.set(true);
        for _ in 0..TRIES {
            assert_eq!(follower.apply(&rig, &scene, 1, None, None).await, None);
        }
        assert_eq!(
            follower.apply(&rig, &scene, 1, None, None).await,
            Some(Err(RELEASE_FAILED.into()))
        );
        assert!(follower.resting);
        rig.reject_release.set(false);
        assert_eq!(
            follower
                .apply(&rig, &change("clean", 3000), 1, None, None)
                .await,
            Some(Ok(()))
        );
        assert!(!rig.muted.get());
    }

    #[tokio::test]
    async fn failed_release_does_not_mark_the_cue_done_while_retrying() {
        let mut follower = Follower::default();
        let rig = TestRig::default();
        let mut rest = change("rest", 2000);
        rest.rest = true;
        let lead = change("lead", 3000);
        assert_eq!(
            follower.apply(&rig, &rest, 1, None, None).await,
            Some(Ok(()))
        );
        rig.reject_release.set(true);
        assert_eq!(follower.apply(&rig, &lead, 1, None, None).await, None);
        assert_eq!(follower.made, Some((1, rest)));
        assert!(rig.muted.get());
        rig.reject_release.set(false);
        assert!(matches!(
            follower.apply(&rig, &lead, 1, None, None).await,
            Some(Err(_))
        ));
        assert!(!rig.muted.get());
        assert_eq!(follower.made, Some((1, lead)));
    }

    #[tokio::test]
    async fn retries_are_local_to_one_cue_and_leave_rest_before_the_first_clip() {
        let mut follower = Follower::default();
        let rig = TestRig::default();
        let mut rest = change("rest", 2000);
        rest.rest = true;
        assert_eq!(
            follower.apply(&rig, &rest, 1, None, None).await,
            Some(Ok(()))
        );
        let lead = change("lead", 3000);
        rig.reject_release.set(true);
        for _ in 0..TRIES {
            assert_eq!(follower.apply(&rig, &lead, 1, None, None).await, None);
        }
        // A seek starts another play. Its first refusal must not use the old budget.
        assert_eq!(follower.apply(&rig, &lead, 2, None, None).await, None);
        follower.leave_cue(&rig).await;
        assert!(follower.resting);
        assert!(follower.made.is_none());
        assert!(follower.retry.is_none());
        rig.reject_release.set(false);
        follower.leave_cue(&rig).await;
        assert!(!rig.muted.get());
        assert!(!follower.resting);
        assert_eq!(rig.release.get(), Some((0, None)));
    }

    #[test]
    fn a_timeline_becomes_stem_levels_at_exact_frames() {
        let mut quiet = change("a", 3000);
        quiet.fade_ms = 2000;
        quiet.room = vec![
            TimelineRoom {
                role: StemRole::Guitar,
                db: None,
            },
            TimelineRoom {
                role: StemRole::Bass,
                db: Some(-20.0),
            },
        ];
        let mut rest = change("b", 180_250);
        rest.rest = true;
        rest.room = quiet.room.clone();
        let mut timeline = SongTimeline {
            revision: 1,
            following: true,
            changes: vec![quiet, rest],
        };
        timeline.validate().unwrap();
        let cues = timeline.cues(48_000);
        assert_eq!((cues[0].at, cues[0].fade), (144_000, 96_000));
        assert_eq!(cues[1].at, 8_652_000);
        let guitar = STEM_NAMES.iter().position(|n| *n == "guitar").unwrap();
        let bass = STEM_NAMES.iter().position(|n| *n == "bass").unwrap();
        assert_eq!(cues[0].gains[guitar], 0.0);
        assert!((cues[0].gains[bass] - 0.1).abs() < 1e-6);
        // While resting the track plays every part.
        assert_eq!(cues[1].gains, [1.0; 6]);
        assert_eq!(timeline.begun(48_000, 143_999), 0);
        assert_eq!(timeline.begun(48_000, 8_651_999), 1);
        assert_eq!(timeline.begun(48_000, 8_652_000), 2);
        timeline.following = false;
        assert!(timeline.cues(48_000).is_empty());
    }

    #[test]
    fn impossible_timelines_are_refused() {
        let refused = |edit: fn(&mut Vec<TimelineChange>)| {
            let mut changes = vec![change("a", 0), change("b", 1000)];
            edit(&mut changes);
            SongTimeline {
                revision: 0,
                following: true,
                changes,
            }
            .validate()
            .is_err()
        };
        assert!(!refused(|_| {}));
        assert!(refused(|c| c[1].at_ms = 99));
        assert!(refused(|c| c[1].id = "a".into()));
        assert!(refused(|c| c[0].fade_ms = 4001));
        assert!(refused(|c| c[0].preset.id.clear()));
        assert!(refused(|c| {
            c[0].room = vec![TimelineRoom {
                role: StemRole::Guitar,
                db: Some(3.0),
            }];
        }));
    }

    // Drive the same follower as live playback without an editor or MCP connection.
    #[tokio::test]
    async fn forty_five_minutes_of_repeated_set_entries_follow_transport_sequences() {
        #[derive(Default)]
        struct SetRig {
            selections: std::cell::Cell<u32>,
            muted: std::cell::Cell<bool>,
        }
        impl TimelineRig for SetRig {
            async fn select(
                &self,
                cue: &TimelineChange,
                silent: bool,
                _: Option<SongTime>,
            ) -> Result<(), String> {
                assert_eq!(silent, self.muted.get());
                self.selections.set(self.selections.get() + 1);
                if cue.id == "missing" {
                    Err(NOT_LOADED.into())
                } else {
                    Ok(())
                }
            }

            async fn set_rest(&self, on: bool, _: u32, _: Option<SongTime>) -> bool {
                assert_ne!(self.muted.replace(on), on);
                true
            }
        }
        let player = Player::load(std::path::PathBuf::new(), None);
        let rig = SetRig::default();
        let mut follower = Follower::default();
        let mut rest = change("rest", 120_000);
        rest.rest = true;
        let timeline = SongTimeline {
            revision: 1,
            following: true,
            changes: vec![
                change("intro", 0),
                rest,
                change("missing", 135_000),
                change("return", 240_000),
            ],
        };
        for entry in 0..9 {
            let track = crate::player::CuedTrack {
                id: SONG.into(),
                title: "Reprise".into(),
                frames: 300 * u64::from(RATE),
                rate: RATE,
                channels: 1,
                trim_db: 0.0,
            };
            player.test_transport(track, Some(0), None).await;
            let seq = player.playing_sequence(SONG).await.unwrap();
            let snapshot = player.subscribe().borrow().clone();
            for second in 0..300 {
                let status = BackingStatus {
                    seq,
                    frame: second * u64::from(RATE),
                    playing: true,
                    ended: false,
                    underruns: 0,
                    missing: false,
                };
                follower
                    .advance(&rig, &player, SONG, &timeline, &snapshot, Some(status))
                    .await;
                assert_eq!(rig.muted.get(), (120..135).contains(&second));
                // No repeated selection can overwrite a manual override between cues.
                let expected = 1 + u32::from(second >= 135) + u32::from(second >= 240);
                assert_eq!(rig.selections.get(), entry * 3 + expected);
            }
        }
    }

    #[test]
    fn the_clock_runs_on_between_reports_and_follows_a_jump_back() {
        let mut clock = Clock::default();
        assert!(clock.read(1, 48_000, 48_000.0) >= 48_000.0);
        std::thread::sleep(Duration::from_millis(20));
        let later = clock.read(1, 48_000, 48_000.0);
        assert!((48_900.0..60_000.0).contains(&later), "{later}");
        clock.floor = 70_000.0;
        assert_eq!(clock.read(1, 50_000, 48_000.0), 70_000.0);
        assert!(clock.read(1, 10_000, 48_000.0) < 20_000.0);
    }
}
