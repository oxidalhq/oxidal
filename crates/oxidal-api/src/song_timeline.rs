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
    player::PlayerState,
};
use axum::{
    Json,
    extract::{Path, State, rejection::JsonRejection},
    http::StatusCode,
    response::{IntoResponse, Response},
};
use oxidal_audio::{
    backing::{BackingCommand, MediaId, STEM_NAMES, StemCue},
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
    notice: Mutex<Option<(String, String)>>,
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

    /// The last change at or before `ms`.
    fn at(&self, ms: f64) -> Option<&TimelineChange> {
        self.changes
            .iter()
            .take_while(|change| f64::from(change.at_ms) <= ms)
            .last()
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

    fn tell(&self, source: &str, reason: Option<String>) {
        if let Ok(mut notice) = self.notice.lock() {
            *notice = reason.map(|reason| (source.to_owned(), reason));
        }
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

fn choice(shared: &Shared, revision: &str) -> Option<TimelineChoice> {
    let root = shared.config.preset_dir.join("bundles");
    let manifest = BundleStore::new(root).manifest(revision).ok()?;
    Some(TimelineChoice {
        preset: TimelinePreset {
            id: manifest.id.to_string(),
            name: manifest.name.clone(),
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
    let mut presets: Vec<TimelineChoice> = vec![];
    for revision in ready(shared) {
        if let Some(found) = choice(shared, &revision)
            && !presets.iter().any(|p| p.preset.id == found.preset.id)
        {
            presets.push(found);
        }
    }
    for change in &timeline.changes {
        if !presets.iter().any(|p| p.preset.id == change.preset.id) {
            let scenes = choice(shared, &change.preset.revision).map_or(vec![], |c| c.scenes);
            presets.push(TimelineChoice {
                preset: change.preset.clone(),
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
    let notice = shared.song_timelines.notice.lock().ok().and_then(|n| {
        n.as_ref()
            .filter(|(song, _)| *song == source)
            .map(|(_, reason)| reason.clone())
    });
    TimelineView {
        source,
        timeline: timeline.clone(),
        presets,
        playing,
        notice,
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
        Ok(view) => no_store(StatusCode::OK, view),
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
            "This timeline changed on another screen. Reload it first",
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
    shared.song_timelines.tell(&source, None);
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
    tries: u32,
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

impl Follower {
    async fn step(&mut self, shared: &Shared) {
        let player = shared.player.subscribe().borrow().clone();
        let Some(track) = player
            .track
            .filter(|_| player.state == PlayerState::Playing)
        else {
            // The worker brings the guitar back when the song stops.
            self.made = None;
            self.resting = false;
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
        if !timeline.following || timeline.changes.is_empty() {
            self.made = None;
            if self.resting {
                self.rest(shared, false, 0, None).await;
            }
            return;
        }
        let Some(status) = crate::player::worker_host(shared)
            .and_then(|(_, host)| host)
            .and_then(|host| host.backing)
            .filter(|status| status.playing && !status.missing)
        else {
            return;
        };
        let speed = f64::from(player.speed_percent.unwrap_or(100)) / 100.0;
        let rate = f64::from(track.rate);
        let now = self.clock.read(status.seq, status.frame, rate * speed);
        let ms = |frames: f64| frames * 1000.0 / rate;
        // What should be heard now, after a start, a jump or an edit.
        if let Some(change) = timeline.at(ms(now)) {
            let made = self
                .made
                .as_ref()
                .is_some_and(|(seq, made)| *seq == status.seq && made == change);
            if !made {
                self.make(shared, &source, change, status.seq, None).await;
                return;
            }
        }
        // What comes next, a moment early.
        let Some(next) = timeline
            .changes
            .iter()
            .find(|change| f64::from(change.at_ms) > ms(now))
        else {
            return;
        };
        let at = frame(next.at_ms, track.rate);
        if at as f64 - now > LEAD_SECONDS * rate * speed
            || player.range.is_some_and(|range| at >= range.b)
        {
            return;
        }
        let song = SongTime {
            seq: status.seq,
            frame: at,
        };
        if self
            .make(shared, &source, next, status.seq, Some(song))
            .await
        {
            self.clock.floor = at as f64;
        }
    }

    async fn make(
        &mut self,
        shared: &Shared,
        source: &str,
        change: &TimelineChange,
        seq: u32,
        song: Option<SongTime>,
    ) -> bool {
        match self.sound(shared, change, song).await {
            Ok(()) => shared.song_timelines.tell(source, None),
            Err(reason) if self.tries < TRIES && reason != NOT_LOADED => {
                // Another change is under way, or the player moved the song.
                self.tries += 1;
                return false;
            }
            Err(reason) => {
                let reason = if reason == NOT_LOADED {
                    format!("{} is not loaded", change.preset.name)
                } else {
                    reason
                };
                shared.song_timelines.tell(source, Some(reason));
            }
        }
        self.tries = 0;
        self.made = Some((seq, change.clone()));
        true
    }

    async fn sound(
        &mut self,
        shared: &Shared,
        change: &TimelineChange,
        song: Option<SongTime>,
    ) -> Result<(), String> {
        if change.rest {
            return if self.rest(shared, true, change.fade_ms, song).await {
                Ok(())
            } else {
                Err("Rest could not start".into())
            };
        }
        let revision = shared
            .song_timelines
            .loaded(shared, &change.preset)
            .ok_or(NOT_LOADED)?;
        // After a rest the guitar is still silent, so change the sound early
        // and bring the guitar in on time.
        let silent = self.resting;
        song_sound(
            shared,
            SongSound {
                revision: &revision,
                scene: change.scene.as_deref(),
                fade_ms: if silent { 0 } else { change.fade_ms },
                song: song.filter(|_| !silent),
            },
        )
        .await?;
        if silent && !self.rest(shared, false, change.fade_ms, song).await {
            return Err("The guitar could not come back".into());
        }
        Ok(())
    }

    async fn rest(
        &mut self,
        shared: &Shared,
        on: bool,
        fade_ms: u32,
        song: Option<SongTime>,
    ) -> bool {
        let rig = shared.rig_playback.snapshot();
        let Some(rate) = rig
            .configured
            .as_ref()
            .filter(|_| rig.phase == AudioPhase::Running)
            .map(|c| c.stream.input.sample_rate)
        else {
            self.resting = false;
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
        let done = shared
            .rig_playback
            .dispatch_at(action, None, song)
            .await
            .is_ok();
        if done {
            self.resting = on;
        }
        done
    }
}

const NOT_LOADED: &str = "not loaded";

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
            room: vec![],
            rest: false,
            fade_ms: 0,
        }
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
        assert_eq!(timeline.at(2999.0), None);
        assert_eq!(timeline.at(180_249.0).unwrap().id, "a");
        assert_eq!(timeline.at(180_250.0).unwrap().id, "b");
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
