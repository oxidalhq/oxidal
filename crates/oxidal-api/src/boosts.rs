// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Deliberate loudness offsets: a few dB more for a solo preset or scene.
//! Kept on the unit beside the levels, keyed by what is playing, so originals
//! stay untouched and calibration never changes them. The daemon applies the
//! playing preset's and scene's boost at the host output after every change.
use crate::{Shared, failure};
use axum::{
    Json,
    extract::{State, rejection::JsonRejection},
    http::{StatusCode, header},
    response::{IntoResponse, Response},
};
use oxidal_audio::{lifecycle::AudioPhase, tools::HostLevels};
use oxidal_presets::{Joined, join_entries};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, BTreeSet, HashMap},
    io::Write,
    path::PathBuf,
    sync::{Arc, Mutex},
};

const MAX_BOOSTS: usize = 512;

/// Stored boosts in dB by key: `tone3000:original:<sha256>`,
/// `tone3000:copy:<id>`, `scenes:<preset id>` and `scenes:<preset id>#<scene id>`.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Boosts {
    pub boosts: BTreeMap<String, f32>,
}
/// Sets one boost; 0 dB removes it.
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct BoostUpdate {
    pub key: String,
    pub boost_db: f32,
}
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct BoostState {
    pub boosts: BTreeMap<String, f32>,
    /// Keys of what is playing: the preset, then its scene when it has one.
    pub playing: Vec<String>,
    /// The calibration offset of what is playing (Even out all), in dB.
    #[serde(default)]
    pub calibrated_db: f32,
    /// Calibration plus boosts as applied at the output, clamped to −24…+24 dB.
    pub applied_db: f32,
}

/// Boost and calibration key of a TONE3000 original or saved copy.
pub(crate) fn key_tone3000(id: &str, owned: bool) -> String {
    format!("tone3000:{}:{id}", if owned { "copy" } else { "original" })
}
/// Boost and calibration key of one scene of a preset with scenes.
pub(crate) fn key_scene(preset: &str, scene: &str) -> String {
    format!("scenes:{preset}#{scene}")
}
pub(crate) fn valid_key(key: &str) -> bool {
    let id = |s: &str| {
        (1..=128).contains(&s.len())
            && s.bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"-_.".contains(&b))
    };
    if let Some(rest) = key
        .strip_prefix("tone3000:original:")
        .or_else(|| key.strip_prefix("tone3000:copy:"))
    {
        return id(rest);
    }
    key.strip_prefix("scenes:")
        .is_some_and(|rest| match rest.split_once('#') {
            Some((preset, scene)) => id(preset) && id(scene),
            None => id(rest),
        })
}
fn valid_boost(db: f32) -> bool {
    let (lo, hi) = HostLevels::BOOST_RANGE;
    db.is_finite() && (lo..=hi).contains(&db)
}
impl Boosts {
    pub fn validate(&self) -> Result<(), String> {
        if self.boosts.len() > MAX_BOOSTS
            || !self
                .boosts
                .iter()
                .all(|(k, db)| valid_key(k) && valid_boost(*db) && *db != 0.0)
        {
            return Err("Up to 512 boosts of −12 to +12 dB for known preset or scene keys".into());
        }
        Ok(())
    }
    /// The sum for what is playing, in 0.5 dB steps within the boost range.
    pub fn total(&self, playing: &[String]) -> f32 {
        let (lo, hi) = HostLevels::BOOST_RANGE;
        playing
            .iter()
            .filter_map(|k| self.boosts.get(k))
            // An empty f32 sum is −0.0; add +0.0 so nothing reads as "−0".
            .fold(0.0f32, |sum, db| sum + db)
            .clamp(lo, hi)
    }
}

/// Joins settings kept by preset or by preset and scene. `here` names the
/// presets this unit had before the backup; they keep the settings they have.
pub(crate) fn join_new<V: PartialEq + Clone>(
    ours: &mut BTreeMap<String, V>,
    theirs: &BTreeMap<String, V>,
    here: &BTreeSet<String>,
) -> Joined {
    let (mut arrived, mut kept) = (BTreeMap::new(), 0);
    for (key, value) in theirs {
        let preset = key
            .split_once('#')
            .map_or(key.as_str(), |(preset, _)| preset);
        if !here.contains(preset) {
            arrived.insert(key.clone(), value.clone());
        } else if ours.get(key) != Some(value) {
            kept += 1;
        }
    }
    let mut joined = join_entries(ours, &arrived);
    joined.kept += kept;
    joined
}

#[derive(Debug)]
pub(crate) struct Store {
    path: PathBuf,
    value: Mutex<Boosts>,
    /// Scenes preset revision → its stable preset id, read once per revision.
    ids: Mutex<HashMap<String, String>>,
}
impl Store {
    pub(crate) fn load(path: PathBuf) -> Self {
        let value = std::fs::read(&path)
            .ok()
            .filter(|bytes| bytes.len() <= 65536)
            .and_then(|bytes| serde_json::from_slice::<Boosts>(&bytes).ok())
            .filter(|b| b.validate().is_ok())
            .unwrap_or_default();
        Self {
            path,
            value: Mutex::new(value),
            ids: Mutex::new(HashMap::new()),
        }
    }
    /// Adds a backup's boosts, except for presets that were already here:
    /// a preset without a boost keeps playing without one.
    pub(crate) fn join(
        &self,
        other: &Self,
        here: &BTreeSet<String>,
        apply: bool,
    ) -> Result<Joined, String> {
        let mut boosts = self.current();
        let joined = join_new(&mut boosts.boosts, &other.current().boosts, here);
        boosts.validate()?;
        if apply && joined.added > 0 {
            self.save(boosts)?;
        }
        Ok(joined)
    }
    fn current(&self) -> Boosts {
        self.value.lock().map(|b| b.clone()).unwrap_or_default()
    }
    fn save(&self, boosts: Boosts) -> Result<(), String> {
        let mut value = self.value.lock().map_err(|_| "Boost store unavailable")?;
        let parent = self.path.parent().ok_or("Boost file has no directory")?;
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        let temporary = self.path.with_extension("tmp");
        let bytes = serde_json::to_vec(&boosts).map_err(|e| e.to_string())?;
        let mut file = std::fs::File::create(&temporary).map_err(|e| e.to_string())?;
        file.write_all(&bytes)
            .and_then(|()| file.sync_all())
            .map_err(|e| e.to_string())?;
        std::fs::rename(&temporary, &self.path).map_err(|e| e.to_string())?;
        *value = boosts;
        Ok(())
    }
}

impl Store {
    /// Duplicate (Library) of a saved TONE3000 copy: the new copy starts with
    /// the source copy's boost.
    pub(crate) fn copy_owned(&self, from: &str, to: &str) -> Result<(), String> {
        let mut boosts = self.current();
        let Some(db) = boosts.boosts.get(&key_tone3000(from, true)).copied() else {
            return Ok(());
        };
        boosts.boosts.insert(key_tone3000(to, true), db);
        boosts.validate()?;
        self.save(boosts)
    }
    /// Duplicate (Library): the copy starts with the source's preset and scene
    /// boosts, under its own preset id.
    pub(crate) fn copy_preset(&self, from: &str, to: &str) -> Result<(), String> {
        let mut boosts = self.current();
        let prefix = format!("scenes:{from}");
        let copied = boosts
            .boosts
            .iter()
            .filter_map(|(key, db)| {
                let rest = key.strip_prefix(&prefix)?;
                (rest.is_empty() || rest.starts_with('#'))
                    .then(|| (format!("scenes:{to}{rest}"), *db))
            })
            .collect::<Vec<_>>();
        if copied.is_empty() {
            return Ok(());
        }
        boosts.boosts.extend(copied);
        boosts.validate()?;
        self.save(boosts)
    }
}

/// The stable id of a preset with scenes, from its revision (read once).
pub(crate) async fn preset_id(shared: &Shared, revision: String) -> Option<String> {
    let cached = shared
        .boosts
        .ids
        .lock()
        .ok()
        .and_then(|ids| ids.get(&revision).cloned());
    let id = match cached {
        Some(id) => id,
        None => {
            let root = shared.config.preset_dir.join("bundles");
            let lookup = revision.clone();
            let Ok(Ok(manifest)) = tokio::task::spawn_blocking(move || {
                oxidal_presets::BundleStore::new(root).manifest(&lookup)
            })
            .await
            else {
                return None;
            };
            if let Ok(mut ids) = shared.boosts.ids.lock() {
                ids.insert(revision, manifest.id.clone());
            }
            manifest.id
        }
    };
    Some(id)
}

/// Keys of what is sounding now: one engine plays at a time.
async fn playing(shared: &Shared) -> (Vec<String>, Option<String>) {
    let native = shared.playback.snapshot();
    if native.phase == AudioPhase::Running
        && let Some(c) = native.configured.filter(|c| !c.draft)
    {
        return (vec![key_tone3000(&c.preset_id, c.owned)], None);
    }
    let rig = shared.rig_playback.snapshot();
    let (Some(configured), AudioPhase::Running) = (rig.configured, rig.phase) else {
        return (Vec::new(), None);
    };
    let Some(id) = preset_id(shared, configured.revision.clone()).await else {
        return (Vec::new(), None);
    };
    let preset = format!("scenes:{id}");
    let keys = match rig.control.and_then(|c| c.scene) {
        Some(scene) => vec![preset, key_scene(&id, &scene)],
        None => vec![preset],
    };
    (keys, Some(configured.revision))
}

/// Before a scene change: when the coming scene needs a lower output offset
/// than the one playing, lower it first. The scene and its level arrive as two
/// commands, and the short moment between them is then never louder than
/// either scene. `follow` settles the level after the change either way.
/// @see docs/audio.md
pub(crate) async fn lead(shared: &Shared, scene: &str) -> Option<HostLevels> {
    let (playing, revision) = playing(shared).await;
    let id = playing.first()?.strip_prefix("scenes:")?;
    lower_for(shared, id, revision.as_deref(), Some(scene))
}

pub(crate) async fn lead_bank(
    shared: &Shared,
    revision: &str,
    scene: Option<&str>,
) -> Option<HostLevels> {
    let id = preset_id(shared, revision.to_owned()).await?;
    lower_for(shared, &id, Some(revision), scene)
}

fn lower_for(
    shared: &Shared,
    id: &str,
    revision: Option<&str>,
    scene: Option<&str>,
) -> Option<HostLevels> {
    let mut coming = vec![format!("scenes:{id}")];
    if let Some(scene) = scene {
        coming.push(key_scene(id, scene));
    }
    let current = shared.levels.current();
    let (lo, hi) = HostLevels::OFFSET_RANGE;
    let desired_db = (shared.boosts.current().total(&coming)
        + shared
            .calibration
            .for_playback()
            .for_output(current.mono)
            .total(&coming, revision))
    .clamp(lo, hi);
    (desired_db < current.boost_db).then_some(HostLevels {
        boost_db: desired_db,
        ..current
    })
}

/// Startup replies can arrive while the worker is still preparing. Listen
/// for confirmed playback, including unattended boot and hardware scene changes.
/// @see docs/audio.md
pub(super) fn watch_playback(shared: std::sync::Weak<Shared>) {
    let Some(owner) = shared.upgrade() else {
        return;
    };
    let mut monitor = owner.monitor.clone();
    drop(owner);
    tokio::spawn(async move {
        let mut last = None;
        while monitor.changed().await.is_ok() {
            let key = {
                let m = monitor.borrow_and_update();
                m.owner_session.as_ref().map(|session| {
                    (
                        session.clone(),
                        m.preset.as_ref().map(|p| p.id.clone()),
                        m.scene_id.clone(),
                        m.stream.as_ref().map(|s| s.levels.mono),
                    )
                })
            };
            if key == last {
                continue;
            }
            let Some(owner) = shared.upgrade() else {
                break;
            };
            if key.is_some() {
                let result = follow(&owner).await;
                // A concurrent action can refuse the worker command. Retry
                // on the next reading, without a polling loop on the audio thread.
                if running_offset(&owner) != Some(result.applied_db) {
                    last = None;
                    continue;
                }
            }
            last = key;
        }
    });
}

fn running_offset(shared: &Shared) -> Option<f32> {
    let native = shared.playback.snapshot();
    if native.phase == AudioPhase::Running {
        return native.configured.map(|s| s.stream.levels.boost_db);
    }
    let mixed = shared.rig_playback.snapshot();
    if mixed.phase == AudioPhase::Running {
        return mixed.configured.map(|s| s.stream.levels.boost_db);
    }
    let graph = shared.graph_playback.snapshot();
    if graph.phase == AudioPhase::Running {
        return graph.configured.map(|s| s.stream.levels.boost_db);
    }
    None
}

/// Applies the playing preset's and scene's boost when it differs from the
/// output's. Called after every confirmed playback command and boost change.
pub(crate) async fn follow(shared: &Shared) -> BoostState {
    let (playing, revision) = playing(shared).await;
    crate::guitars::follow_preset(shared, &playing).await;
    let boosts = shared.boosts.current();
    let current = shared.levels.current();
    let calibrated_db = shared
        .calibration
        .for_playback()
        .for_output(current.mono)
        .total(&playing, revision.as_deref());
    let (lo, hi) = HostLevels::OFFSET_RANGE;
    let desired_db = (boosts.total(&playing) + calibrated_db).clamp(lo, hi);
    let applied_db = desired_db;
    if current.boost_db != desired_db || running_offset(shared).is_some_and(|db| db != desired_db) {
        let levels = HostLevels {
            boost_db: desired_db,
            ..current
        };
        // A stopped unit has nothing to change, and a refused change is
        // retried by the next command; neither may fail the caller.
        let _ = crate::levels::apply_running(shared, levels, true).await;
    }
    BoostState {
        boosts: boosts.boosts,
        playing,
        calibrated_db,
        applied_db,
    }
}

pub(super) async fn state(State(shared): State<Arc<Shared>>) -> Response {
    let state = follow(&shared).await;
    ([(header::CACHE_CONTROL, "no-store")], Json(state)).into_response()
}
pub(super) async fn update(
    State(shared): State<Arc<Shared>>,
    body: Result<Json<BoostUpdate>, JsonRejection>,
) -> Response {
    let Ok(Json(update)) = body else {
        return failure(StatusCode::BAD_REQUEST, "Invalid boost");
    };
    if !valid_key(&update.key) || !valid_boost(update.boost_db) {
        return failure(
            StatusCode::UNPROCESSABLE_ENTITY,
            "Boost must be −12 to +12 dB for a preset or scene key",
        );
    }
    let mut next = shared.boosts.current();
    let db = (update.boost_db * 2.0).round() / 2.0;
    if db == 0.0 {
        next.boosts.remove(&update.key);
    } else {
        next.boosts.insert(update.key, db);
    }
    if let Err(e) = next.validate() {
        return failure(StatusCode::UNPROCESSABLE_ENTITY, &e);
    }
    let store = shared.boosts.clone();
    match tokio::task::spawn_blocking(move || store.save(next)).await {
        Ok(Ok(())) => {}
        Ok(Err(e)) => return failure(StatusCode::CONFLICT, &e),
        Err(_) => return failure(StatusCode::INTERNAL_SERVER_ERROR, "Boost task failed"),
    }
    let state = follow(&shared).await;
    ([(header::CACHE_CONTROL, "no-store")], Json(state)).into_response()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn keys_name_presets_and_scenes_only() {
        for key in [
            "tone3000:original:03a70cd3f5a52caf",
            "tone3000:copy:abc-123",
            "scenes:f9a3d633-fa4c-40fc-ad66-8591a9508baf",
            "scenes:f9a3d633#native-7bad0a5e",
        ] {
            assert!(valid_key(key), "{key}");
        }
        for key in [
            "",
            "tone3000:x",
            "scenes:",
            "scenes:a#",
            "scenes:a b",
            "other:a",
        ] {
            assert!(!valid_key(key), "{key}");
        }
    }

    #[test]
    fn the_playing_preset_and_scene_add_up_within_range() {
        let boosts = Boosts {
            boosts: BTreeMap::from([
                ("scenes:p".into(), 2.0),
                ("scenes:p#solo".into(), 3.0),
                ("scenes:q".into(), 12.0),
                ("scenes:q#solo".into(), 6.0),
            ]),
        };
        assert!(boosts.validate().is_ok());
        assert_eq!(
            boosts.total(&["scenes:p".into(), "scenes:p#solo".into()]),
            5.0
        );
        assert_eq!(
            boosts.total(&["scenes:p".into(), "scenes:p#clean".into()]),
            2.0
        );
        assert_eq!(
            boosts.total(&["scenes:q".into(), "scenes:q#solo".into()]),
            12.0
        );
        assert!(boosts.total(&[]).is_sign_positive());
        let mut bad = boosts.clone();
        bad.boosts.insert("scenes:r".into(), 13.0);
        assert!(bad.validate().is_err());
    }
}
