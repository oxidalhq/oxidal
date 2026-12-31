// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Unit-wide gain staging: guitar input trim and master output level.
//! Kept apart from presets so every rig, engine and restart uses the same levels.
use crate::{Shared, failure};
use axum::{
    Json,
    extract::{State, rejection::JsonRejection},
    http::{StatusCode, header},
    response::{IntoResponse, Response},
};
use oxidal_audio::tools::{HostLevels, Transpose};
use std::{
    io::Write,
    path::PathBuf,
    sync::{Arc, Mutex, PoisonError, RwLock},
};

#[derive(Debug)]
pub(crate) struct Levels {
    path: PathBuf,
    /// Levels that follow a sound are saved here, after the sound has changed.
    saver: crate::background_save::Saver<HostLevels>,
    value: RwLock<HostLevels>,
    transpose: RwLock<Transpose>,
    change: tokio::sync::Mutex<()>,
    /// Whether the player muted the outputs. Every new worker starts this way.
    muted: Mutex<bool>,
    mute_saver: crate::background_save::Saver<bool>,
    /// The venue EQ the outputs use now (saved profile or live preview),
    /// attached to every stream start. Persisted by the venue store.
    venue: RwLock<Option<oxidal_audio::venue::VenueApplied>>,
}
impl Levels {
    /// A missing or unreadable file starts at unity; it never blocks audio.
    pub(crate) fn load(path: PathBuf) -> Self {
        let value = std::fs::read(&path)
            .ok()
            .filter(|bytes| bytes.len() <= 4096)
            .and_then(|bytes| serde_json::from_slice::<HostLevels>(&bytes).ok())
            .filter(|levels| levels.validate().is_ok())
            .unwrap_or_default();
        let mut setting = std::fs::read(path.with_extension("transpose.json"))
            .ok()
            .and_then(|bytes| serde_json::from_slice::<Transpose>(&bytes).ok())
            .filter(|v| v.valid())
            .unwrap_or_default();
        setting.enabled = false;
        if setting.revision != 0 {
            setting.revision = setting.revision.wrapping_add(1);
        }
        let file = path.clone();
        let mute = path.with_extension("mute");
        Self {
            muted: Mutex::new(mute_kept(&mute, boot().as_deref())),
            mute_saver: crate::background_save::Saver::new(move |muted| keep_mute(&mute, muted)),
            saver: crate::background_save::Saver::new(move |levels| write(&file, &levels)),
            transpose: RwLock::new(setting),
            change: Default::default(),
            path,
            value: RwLock::new(value),
            venue: RwLock::new(None),
        }
    }
    pub(crate) fn venue(&self) -> Option<oxidal_audio::venue::VenueApplied> {
        self.venue.read().map(|v| *v).unwrap_or_default()
    }
    pub(crate) fn set_venue(&self, venue: Option<oxidal_audio::venue::VenueApplied>) {
        if let Ok(mut current) = self.venue.write() {
            *current = venue;
        }
    }
    /// Whether the outputs are muted. While a preset loads there is no worker
    /// to ask, and the player's own setting still holds.
    pub(crate) fn reported_mute(&self, host: Option<&oxidal_audio::tools::HostState>) -> bool {
        host.map_or_else(
            || *self.muted.lock().unwrap_or_else(PoisonError::into_inner),
            |host| host.output_muted,
        )
    }
    /// What a new worker needs to know before it opens the outputs.
    pub(crate) fn mute_for_start(&self) -> (&'static str, &'static str) {
        let muted = self.reported_mute(None);
        (
            oxidal_audio::tools::START_MUTED_ENV,
            if muted { "1" } else { "0" },
        )
    }
    /// Remember Mute as the worker confirmed it. The tuner mutes the outputs
    /// too, but only while it is open, so its mute is not the player's.
    pub(crate) fn follow_mute(&self, host: &oxidal_audio::tools::HostState) {
        if host.tuner_enabled {
            return;
        }
        let mut muted = self.muted.lock().unwrap_or_else(PoisonError::into_inner);
        if *muted != host.output_muted {
            *muted = host.output_muted;
            self.mute_saver.put(host.output_muted);
        }
    }
    pub(crate) fn current(&self) -> HostLevels {
        self.value.read().map(|v| *v).unwrap_or_default()
    }
    /// A new worker has no confirmed preset yet. Keep the unit settings,
    /// but never carry over the previous sound's correction. @see docs/audio.md
    pub(crate) fn for_start(&self) -> HostLevels {
        let setting = self.setting();
        HostLevels {
            transpose: (setting != Transpose::default()).then_some(setting),
            boost_db: 0.0,
            ..self.current()
        }
    }
    /// A MIDI master move persists the worker's confirmed gain fields. Other
    /// level updates retain their existing full-state save behavior.
    pub(crate) fn confirm(
        &self,
        command: &oxidal_audio::tools::HostUtility,
        confirmed: HostLevels,
    ) -> Result<Option<HostLevels>, String> {
        use oxidal_audio::tools::HostUtility;
        let levels = match *command {
            HostUtility::Transpose { setting } => {
                if confirmed.transpose != Some(setting) {
                    return Err("The audio worker did not confirm Transpose".into());
                }
                if let Err(reason) = self.remember(setting) {
                    if let Ok(mut current) = self.transpose.write()
                        && current.revision.wrapping_add(1) == setting.revision
                    {
                        *current = setting;
                    }
                    return Err(format!(
                        "Transpose applied, but could not remember the interval: {reason}"
                    ));
                }
                return Ok(Some(confirmed));
            }
            HostUtility::Levels { levels } => HostLevels {
                transpose: confirmed.transpose,
                ..levels
            },
            HostUtility::OutputLevel { value } => {
                if confirmed.output_level_db != HostLevels::midi_output_db(value) {
                    return Err("The audio worker did not confirm the master level".into());
                }
                confirmed
            }
            _ => return Ok(None),
        };
        self.save_soon(levels)?;
        Ok(Some(levels))
    }

    fn setting(&self) -> Transpose {
        self.transpose.read().map(|v| *v).unwrap_or_default()
    }
    fn remember(&self, setting: Transpose) -> Result<(), String> {
        let mut current = self
            .transpose
            .write()
            .map_err(|_| "Transpose store unavailable")?;
        if !setting.valid() || setting.revision != current.revision.wrapping_add(1) {
            return Err("Transpose changed on another screen".into());
        }
        let dest = self.path.with_extension("transpose.json");
        let tmp = dest.with_extension("tmp");
        let parent = dest.parent().ok_or("Missing settings directory")?;
        let bytes = serde_json::to_vec(&Transpose {
            enabled: false,
            ..setting
        })
        .map_err(|e| e.to_string())?;
        // If a live worker already applied this change, keep the device and
        // all screens in sync even if storing the next boot preference fails.
        std::fs::create_dir_all(parent)
            .and_then(|_| std::fs::write(&tmp, bytes))
            .and_then(|_| std::fs::rename(tmp, dest))
            .map_err(|e| e.to_string())?;
        *current = setting;
        Ok(())
    }
    pub(crate) fn save(&self, mut levels: HostLevels) -> Result<(), String> {
        levels.transpose = None;
        levels.validate()?;
        // Wait for the card before taking the lock that sound changes need. One
        // may still arrive in between, and two writers must not share the file.
        let earlier = self.saver.settle();
        let mut value = self.value.write().map_err(|_| "Levels store unavailable")?;
        let stored = earlier.and(self.saver.settle());
        if *value == levels && stored.is_ok() {
            return Ok(());
        }
        write(&self.path, &levels)?;
        *value = levels;
        Ok(())
    }
    /// The audio worker already plays these. Use them at once and store them
    /// without waiting, because the next sound change comes through here too.
    fn save_soon(&self, mut levels: HostLevels) -> Result<(), String> {
        levels.transpose = None;
        levels.validate()?;
        let mut value = self.value.write().map_err(|_| "Levels store unavailable")?;
        if *value != levels {
            *value = levels;
            self.saver.put(levels);
        }
        Ok(())
    }
    pub(crate) fn settle(&self) -> Result<(), String> {
        self.saver.settle().and(self.mute_saver.settle())
    }
}

/// Names this start of the computer. Absent where Linux does not provide it.
fn boot() -> Option<String> {
    std::fs::read_to_string("/proc/sys/kernel/random/boot_id")
        .ok()
        .map(|id| id.trim().to_owned())
        .filter(|id| !id.is_empty())
}
/// Mute lasts until the computer itself restarts. After that the outputs open,
/// so a device without a screen is never silent for a reason nobody can see.
fn mute_kept(path: &std::path::Path, boot: Option<&str>) -> bool {
    boot.is_some_and(|boot| std::fs::read_to_string(path).is_ok_and(|kept| kept == boot))
}
fn keep_mute(path: &std::path::Path, muted: bool) -> Result<(), String> {
    match boot().filter(|_| muted) {
        Some(boot) => {
            let temporary = path.with_extension("mute.tmp");
            std::fs::write(&temporary, boot)
                .and_then(|()| std::fs::rename(&temporary, path))
                .map_err(|e| e.to_string())
        }
        None => match std::fs::remove_file(path) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()),
            _ => Ok(()),
        },
    }
}

fn write(path: &std::path::Path, levels: &HostLevels) -> Result<(), String> {
    let parent = path.parent().ok_or("Levels file has no directory")?;
    std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    let temporary = path.with_extension("tmp");
    let bytes = serde_json::to_vec(levels).map_err(|e| e.to_string())?;
    let mut file = std::fs::File::create(&temporary).map_err(|e| e.to_string())?;
    file.write_all(&bytes)
        .and_then(|()| file.sync_all())
        .map_err(|e| e.to_string())?;
    std::fs::rename(&temporary, path).map_err(|e| e.to_string())
}

/// Apply the controller to the currently sounding master. An unchanged step
/// needs neither a worker command nor a write to the unit's level file.
pub(crate) async fn midi_output(shared: &Shared, value: u8) -> Result<(), String> {
    if let Some(reason) = shared.protect.refuse(false) {
        return Err(reason.to_owned());
    }
    if shared.levels.current().output_level_db == HostLevels::midi_output_db(value) {
        return Ok(());
    }
    crate::player::send_utility(
        shared,
        oxidal_audio::tools::HostUtility::OutputLevel { value },
    )
    .await
    .map_err(|(_, reason)| reason)
}

pub(super) async fn state(State(shared): State<Arc<Shared>>) -> Response {
    (
        [(header::CACHE_CONTROL, "no-store")],
        Json(shared.levels.current()),
    )
        .into_response()
}
/// Sends levels to whichever engine is playing. Each supervisor stores them
/// after its worker confirms; a stopped unit just stores them for the next start.
/// `follow` marks the level that belongs to the playing sound. The daemon sets
/// it after a change that Protect allows, so Protect lets the level through.
pub(crate) async fn apply_running(
    shared: &Shared,
    levels: HostLevels,
    follow: bool,
) -> Result<(), String> {
    let _operation = shared.audio_change.operation().map_err(str::to_owned)?;
    use oxidal_audio::lifecycle::AudioPhase::Running;
    let command = oxidal_audio::tools::HostUtility::Levels { levels };
    let native = shared.playback.snapshot();
    if native.phase == Running {
        let command = oxidal_audio::lifecycle::AudioCommand {
            session: native.session,
            expected_revision: native.revision,
            action: oxidal_audio::lifecycle::AudioAction::HostUtility {
                command: command.clone(),
            },
        };
        if follow {
            shared.playback.follow_level(command).await?;
        } else {
            shared.playback.dispatch(command).await?;
        }
    }
    let mixed = shared.rig_playback.snapshot();
    if mixed.phase == Running {
        let command = oxidal_engine::protocol::RigAudioCommand {
            session: mixed.session,
            expected_revision: mixed.revision,
            action: oxidal_engine::protocol::RigAudioAction::HostUtility {
                command: command.clone(),
            },
        };
        if follow {
            shared.rig_playback.follow_level(command).await?;
        } else {
            shared.rig_playback.dispatch(command).await?;
        }
    }
    let effects = shared.graph_playback.snapshot();
    if effects.phase == Running {
        let command = oxidal_lv2::protocol::GraphAudioCommand {
            session: effects.session,
            expected_revision: effects.revision,
            action: oxidal_lv2::protocol::GraphAudioAction::HostUtility { command },
        };
        if follow {
            shared.graph_playback.follow_level(command).await?;
        } else {
            shared.graph_playback.dispatch(command).await?;
        }
    }
    Ok(())
}

/// One entry point for every view: live engines apply the levels at once, and
/// the unit store keeps them for every later start.
pub(super) async fn update(
    State(shared): State<Arc<Shared>>,
    body: Result<Json<HostLevels>, JsonRejection>,
) -> Response {
    if let Some(reason) = shared.protect.refuse(false) {
        return crate::protect::locked(reason).into_response();
    }
    let Ok(Json(levels)) = body else {
        return failure(StatusCode::BAD_REQUEST, "Invalid levels");
    };
    // Trim and gate belong to the guitar, boost to the playing preset.
    let levels = HostLevels {
        transpose: None,
        boost_db: shared.levels.current().boost_db,
        ..shared.guitars.current().own(levels)
    };
    if let Err(e) = levels.validate() {
        return failure(StatusCode::UNPROCESSABLE_ENTITY, &e);
    }
    if let Err(e) = apply_running(&shared, levels, false).await {
        return failure(StatusCode::CONFLICT, &e);
    }
    let store = shared.levels.clone();
    match tokio::task::spawn_blocking(move || store.save(levels).map(|()| store.current())).await {
        Ok(Ok(levels)) => ([(header::CACHE_CONTROL, "no-store")], Json(levels)).into_response(),
        Ok(Err(e)) => failure(StatusCode::CONFLICT, &e),
        Err(_) => failure(StatusCode::INTERNAL_SERVER_ERROR, "Levels task failed"),
    }
}

pub(super) async fn transpose(State(shared): State<Arc<Shared>>) -> Response {
    (
        [(header::CACHE_CONTROL, "no-store")],
        Json(shared.levels.setting()),
    )
        .into_response()
}
pub(super) async fn set_transpose(
    State(shared): State<Arc<Shared>>,
    body: Result<Json<Transpose>, JsonRejection>,
) -> Response {
    if let Some(reason) = shared.protect.refuse(false) {
        return crate::protect::locked(reason).into_response();
    }
    let Ok(Json(mut setting)) = body else {
        return failure(StatusCode::BAD_REQUEST, "Invalid Transpose setting");
    };
    if !setting.valid() {
        return failure(
            StatusCode::UNPROCESSABLE_ENTITY,
            "Choose −12 to +12 semitones. Zero is off.",
        );
    }
    let _change = shared.levels.change.lock().await;
    if shared.levels.setting().revision != setting.revision {
        return failure(StatusCode::CONFLICT, "Transpose changed on another screen");
    }
    let Ok(_operation) = shared.audio_change.operation() else {
        return failure(StatusCode::CONFLICT, "Audio settings are changing");
    };
    setting.revision = setting.revision.wrapping_add(1);
    use oxidal_audio::{lifecycle::AudioPhase, tools::HostUtility};
    let phases = [
        shared.playback.snapshot().phase,
        shared.rig_playback.snapshot().phase,
        shared.graph_playback.snapshot().phase,
    ];
    if phases
        .iter()
        .any(|p| matches!(p, AudioPhase::Starting | AudioPhase::Stopping))
    {
        return failure(StatusCode::CONFLICT, "Audio is restarting. Try again.");
    }
    if phases.contains(&AudioPhase::Running) {
        if let Err((status, e)) =
            crate::player::send_utility(&shared, HostUtility::Transpose { setting }).await
        {
            return failure(status, &e);
        }
    } else {
        let store = shared.levels.clone();
        if !matches!(
            tokio::task::spawn_blocking(move || store.remember(setting)).await,
            Ok(Ok(()))
        ) {
            return failure(StatusCode::CONFLICT, "Could not save Transpose");
        }
    }
    transpose(State(shared.clone())).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use oxidal_audio::tools::HostUtility;

    #[test]
    fn transpose_is_confirmed_by_the_worker_and_boot_remembers_everything_but_on() {
        let root = std::env::temp_dir().join(format!("oxidal-shift-{}", std::process::id()));
        let path = root.join("levels.json");
        let store = Levels::load(path.clone());
        let setting = Transpose {
            enabled: true,
            semitones: -2,
            revision: 1,
            smooth_chords: true,
            keep_tone: true,
        };
        let command = HostUtility::Transpose { setting };
        assert!(store.confirm(&command, HostLevels::default()).is_err());
        assert_eq!(store.setting(), Transpose::default());
        let confirmed = HostLevels {
            transpose: Some(setting),
            ..Default::default()
        };
        store.confirm(&command, confirmed).unwrap();
        assert_eq!(store.for_start().transpose, Some(setting));
        store.save(confirmed).unwrap();
        let next = Levels::load(path);
        assert_eq!(
            next.setting(),
            Transpose {
                enabled: false,
                revision: 2,
                ..setting
            }
        );
        assert!(!next.current().mono);
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn a_new_worker_starts_muted_only_when_the_player_muted_the_outputs() {
        let root = std::env::temp_dir().join(format!("oxidal-mute-{}", std::process::id()));
        std::fs::create_dir_all(&root).unwrap();
        let store = Levels::load(root.join("levels.json"));
        let host = |tuner_enabled, output_muted| {
            let mut host =
                oxidal_audio::tools::HostSignal::new(48_000, true, HostLevels::default());
            host.command(HostUtility::Tuner {
                enabled: tuner_enabled,
            });
            host.command(HostUtility::OutputMute {
                enabled: output_muted,
            });
            host.state()
        };
        assert_eq!(store.mute_for_start().1, "0");
        store.follow_mute(&host(true, true));
        assert_eq!(store.mute_for_start().1, "0", "the tuner's mute is its own");
        store.follow_mute(&host(false, true));
        assert_eq!(store.mute_for_start().1, "1");
        assert!(store.reported_mute(None), "nothing plays while a rig loads");
        assert!(!store.reported_mute(Some(&host(false, false))));
        store.follow_mute(&host(true, false));
        assert_eq!(store.mute_for_start().1, "1");
        store.follow_mute(&host(false, false));
        assert_eq!(store.mute_for_start().1, "0");
        store.settle().unwrap();
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn mute_outlives_oxidal_but_not_a_restart_of_the_computer() {
        let root = std::env::temp_dir().join(format!("oxidal-kept-mute-{}", std::process::id()));
        std::fs::create_dir_all(&root).unwrap();
        let path = root.join("levels.mute");
        assert!(!mute_kept(&path, Some("first")));
        std::fs::write(&path, "first").unwrap();
        assert!(mute_kept(&path, Some("first")));
        assert!(!mute_kept(&path, Some("second")));
        assert!(!mute_kept(&path, None));
        keep_mute(&path, false).unwrap();
        assert!(!path.exists());
        keep_mute(&path, false).unwrap();
        if let Some(boot) = boot() {
            keep_mute(&path, true).unwrap();
            assert!(mute_kept(&path, Some(&boot)));
        }
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn new_worker_keeps_master_but_drops_previous_tone_offset() {
        let store = Levels::load(PathBuf::new());
        *store.value.write().unwrap() = HostLevels {
            boost_db: 8.0,
            output_level_db: 9.0,
            mono: true,
            ..Default::default()
        };
        let startup = store.for_start();
        assert_eq!(startup.boost_db, 0.0);
        assert_eq!(startup.output_level_db, 9.0);
        assert!(startup.mono);
        assert_eq!(store.current().boost_db, 8.0);
    }
    #[test]
    fn repeated_midi_master_readback_keeps_the_same_level_file() {
        use std::os::unix::fs::MetadataExt;
        let root = std::env::temp_dir().join(format!("oxidal-midi-level-{}", std::process::id()));
        let path = root.join("levels.json");
        let store = Levels::load(path.clone());
        let command = HostUtility::OutputLevel { value: 0 };
        let confirmed = HostLevels {
            output_level_db: -60.0,
            input_trim_db: 4.0,
            mono: true,
            ..Default::default()
        };
        assert!(store.confirm(&command, HostLevels::default()).is_err());
        assert!(!path.exists());
        assert_eq!(store.confirm(&command, confirmed).unwrap(), Some(confirmed));
        assert_eq!(store.current(), confirmed);
        store.settle().unwrap();
        let saved = std::fs::metadata(&path).unwrap();
        store.confirm(&command, confirmed).unwrap();
        store.settle().unwrap();
        assert_eq!(saved.ino(), std::fs::metadata(&path).unwrap().ino());
        assert_eq!(Levels::load(path).current(), confirmed);
        std::fs::remove_dir_all(root).unwrap();
    }
}
