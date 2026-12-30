// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! One actor owns playback and the ALSA permit, independently of HTTP request lifetimes.
use crate::audio_boot::{Choice, Policy, Role};
use crate::audio_change::{
    AudioChangeOwner, AudioChangePhase, Change, OwnerContext, OwnerMessage, OwnerRequest,
};
use crate::playback_recovery::Recovery;
use crate::{Config, Shared, failure};
use axum::{
    Json,
    extract::{State, rejection::JsonRejection},
    http::StatusCode,
    response::{IntoResponse, Response},
};
use oxidal_audio::eq::{BlockEqState, EqEdit, valid_snapshot};
use oxidal_audio::lifecycle::{
    AudioAction, AudioCommand, AudioPhase, AudioState, LiveControl, LiveRequest, ModelAssignment,
    ModelOperation, ModelPhase, ModelRequest, PlaybackEvent, PlaybackStart, RigSnapshot,
    SavePlayback, StartAudio, valid_controls, valid_models, valid_preset_name, valid_slots,
};
use oxidal_audio::lifecycle::{EqRequest, PLAYBACK_FRAME_BYTES, RIG_SNAPSHOT_DIR};
use oxidal_audio::structure::{AuthoringAction, AuthoringRequest};
use std::{path::PathBuf, process::Stdio, sync::Arc, time::Duration};
use tokio::{
    io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader},
    process::{Child, ChildStdin},
    sync::{mpsc, oneshot, watch},
};

type Reply = Result<AudioState, String>;
#[derive(Debug)]
pub(super) struct Playback {
    boot: Arc<Policy>,
    change: Arc<Change>,
    library_access: Arc<tokio::sync::RwLock<()>>,
    forget: mpsc::Sender<crate::library_removal::Forget>,
    protection: mpsc::Sender<crate::protect::Update>,
    pub(super) finished: watch::Receiver<bool>,
    commands: mpsc::Sender<OwnerMessage<AudioCommand, AudioState>>,
    state: watch::Receiver<AudioState>,
    meters: watch::Receiver<Option<(oxidal_audio::meter::Snapshot, std::time::Instant)>>,
}
#[derive(Debug)]
struct Worker {
    child: Child,
    input: Option<ChildStdin>,
    output: Option<BufReader<tokio::process::ChildStdout>>,
    meter_reader: Option<tokio::task::JoinHandle<()>>,
    control_replies: Option<mpsc::Receiver<PlaybackEvent>>,
    _permit: Option<tokio::sync::SemaphorePermit<'static>>,
}
impl Drop for Worker {
    fn drop(&mut self) {
        if let Some(reader) = self.meter_reader.take() {
            reader.abort();
        }
    }
}
/// Everything `Owner::start` needs, kept while waiting for an interface.
type NativeStart = (
    StartAudio,
    Option<Vec<LiveControl>>,
    Vec<ModelAssignment>,
    Option<Vec<BlockEqState>>,
);
struct Owner {
    change: Arc<Change>,
    protect: Arc<crate::protect::Protect>,
    /// Set while the level that belongs to a sound follows it.
    following: bool,
    last_tool_poll: std::time::Instant,
    levels: Arc<crate::levels::Levels>,
    midi_map: Arc<oxidal_presets::MidiMapStore>,
    midi_events: mpsc::Sender<crate::midi_recall::Event>,
    boot: Arc<Policy>,
    worker: Option<Worker>,
    executable: Option<PathBuf>,
    /// Passed to workers so they read renders from the daemon's media store.
    media_dir: Option<PathBuf>,
    preset_dir: PathBuf,
    state: AudioState,
    resume_controls: Option<Vec<LiveControl>>,
    resume_eq: Option<Vec<BlockEqState>>,
    /// Startup or a lost session waiting for its interface (device_wait).
    wait: Option<crate::device_wait::Wait<NativeStart>>,
    recovery_due: Option<std::time::Instant>,
    recovery_error: Option<String>,
    updates: watch::Sender<AudioState>,
    meters: watch::Sender<Option<(oxidal_audio::meter::Snapshot, std::time::Instant)>>,
}
impl Owner {
    async fn set_protect(&mut self, on: bool) -> Result<(), String> {
        if self.worker.is_none() {
            return Ok(());
        }
        if self.state.phase != AudioPhase::Running {
            return Err("Wait for audio preparation before changing Protect".into());
        }
        let result = self
            .midi(oxidal_audio::lifecycle::MidiOperation::Protect { on })
            .await;
        if let Err(error) = &result {
            // A worker that did not acknowledge the lock cannot keep accepting MIDI.
            let _ = self.release().await;
            self.publish(AudioPhase::Failed, Some(error.clone()));
        }
        result
    }

    fn forget(&mut self, entry: &oxidal_presets::LibraryReference) -> Result<(), String> {
        let matching =
            self.state.configured.as_ref().is_some_and(|s| {
                crate::library_removal::native_reference(s).as_ref() == Some(entry)
            });
        if matching {
            if self.worker.is_some() {
                return Err("Preset is still in use".into());
            }
            self.state.configured = None;
            self.resume_controls = None;
            self.resume_eq = None;
            self.recovery_due = None;
            self.recovery_error = None;
            self.state.controls.clear();
            self.state.eq.clear();
            self.state.models.clear();
            self.state.model_change = None;
            self.state.authoring = None;
            self.state.slots.clear();
            self.state.modified = false;
            self.state.preset_name = None;
            self.state.saved_copy = None;
            self.state.copy_on_edit = None;
            self.publish(AudioPhase::Stopped, None);
        } else if entry.kind == oxidal_presets::LibraryKind::Owned
            && self.state.saved_copy.as_deref() == Some(&entry.id)
        {
            self.state.saved_copy = None;
            if self
                .state
                .copy_on_edit
                .as_ref()
                .is_some_and(|copy| copy.copy_id == entry.id)
            {
                self.state.copy_on_edit = None;
            }
            self.publish(self.state.phase, self.state.error.clone());
        }
        Ok(())
    }
    fn publish(&mut self, phase: AudioPhase, error: Option<String>) {
        self.state.revision += 1;
        if let Some(snapshot) = self.state.rig_snapshot.take() {
            self.remove_rig_snapshot(&snapshot.sha256);
        }
        self.state.phase = phase;
        if phase != AudioPhase::Running {
            self.state.midi = Default::default();
            self.state.controls.clear();
            self.state.eq.clear();
            self.state.slots.clear();
            self.state.modified = false;
            self.state.saved_copy = None;
            self.state.model_change = None;
            self.state.authoring = None;
            self.meters.send_replace(None);
        }
        self.state.error = error.or_else(|| self.recovery_error.clone());
        self.state.device_owned = self.worker.is_some();
        self.updates.send_replace(self.state.clone());
    }
    fn schedule_recovery(&mut self) {
        // Coalesce touch updates; continuous adjustment still checkpoints every two seconds.
        self.recovery_due
            .get_or_insert_with(|| std::time::Instant::now() + Duration::from_secs(2));
    }
    fn checkpoint(&mut self) {
        if self.recovery_due.is_none() {
            return;
        }
        let result = self.persist_trial(false);
        match result {
            Ok(()) => {
                self.recovery_due = None;
                if let Some(previous) = self.recovery_error.take()
                    && self.state.error.as_ref() == Some(&previous)
                {
                    self.publish(self.state.phase, None);
                }
            }
            Err(error) => {
                self.recovery_due = Some(std::time::Instant::now() + Duration::from_secs(5));
                let message = format!(
                    "Session recovery could not be saved: {error}. Current session remains in memory."
                );
                if self.recovery_error.as_ref() != Some(&message) {
                    self.recovery_error = Some(message.clone());
                    self.publish(self.state.phase, Some(message));
                }
            }
        }
    }
    fn persist_trial(&self, candidate: bool) -> Result<(), String> {
        let mut settings = self
            .state
            .configured
            .clone()
            .ok_or("No Native audio recovery")?;
        if !candidate {
            self.change
                .previous(AudioChangeOwner::Native, &mut settings.stream);
        }
        let recovery = Recovery::new(
            settings.clone(),
            self.resume_controls.clone(),
            self.state.models.clone(),
            self.resume_eq.clone(),
        );
        recovery.write(&self.preset_dir.join("last-audio-session.json"))?;
        // An original's unsaved edits are not kept for its next recall.
        if !candidate && (settings.owned || settings.draft) {
            recovery.write(&self.rig_session_path(&settings))?;
        }
        Ok(())
    }

    fn keep_previous_stream(&mut self) {
        if let Some(settings) = self.state.configured.as_mut() {
            self.change
                .previous(AudioChangeOwner::Native, &mut settings.stream);
        }
    }

    fn check_trial_admission(&self) -> Result<(), String> {
        if self.model_pending()
            || self.state.copy_on_edit.is_some()
            || self
                .state
                .authoring
                .as_ref()
                .is_some_and(|status| status.gesture.is_some() || status.tools.measuring())
        {
            return Err("Finish the current Native edit before changing audio settings".into());
        }
        Ok(())
    }

    /// Working copy of one preset's edits, restored when that preset is recalled.
    fn rig_session_path(&self, settings: &StartAudio) -> std::path::PathBuf {
        self.preset_dir.join("rig-sessions").join(format!(
            "{}-{}-{}.json",
            settings.owned, settings.draft, settings.preset_id
        ))
    }
    async fn release(&mut self) -> Result<(), String> {
        self.release_reserved().await.map(drop)
    }
    async fn release_reserved(
        &mut self,
    ) -> Result<Option<tokio::sync::SemaphorePermit<'static>>, String> {
        let Some(worker) = self.worker.as_mut() else {
            return Ok(None);
        };
        worker.input.take(); // EOF asks the owner thread to stop and release both PCM handles.
        match tokio::time::timeout(Duration::from_secs(2), worker.child.wait()).await {
            Ok(Ok(_)) => (),
            _ => {
                worker
                    .child
                    .start_kill()
                    .map_err(|e| format!("Cannot stop audio worker: {e}"))?;
                tokio::time::timeout(Duration::from_secs(2), worker.child.wait())
                    .await
                    .map_err(|_| "Audio stop timed out; ownership not released")?
                    .map_err(|e| e.to_string())?;
            }
        }
        let reserved = worker._permit.take();
        self.worker = None;
        Ok(reserved)
    }
    async fn start(
        &mut self,
        settings: StartAudio,
        controls: Option<Vec<LiveControl>>,
        models: Vec<ModelAssignment>,
        eq: Option<Vec<BlockEqState>>,
    ) -> Result<(), String> {
        self.start_reserved(settings, controls, models, eq, &mut None)
            .await
    }
    async fn start_reserved(
        &mut self,
        mut settings: StartAudio,
        controls: Option<Vec<LiveControl>>,
        models: Vec<ModelAssignment>,
        eq: Option<Vec<BlockEqState>>,
        reserved: &mut Option<tokio::sync::SemaphorePermit<'static>>,
    ) -> Result<(), String> {
        // Unit levels follow the player, not the preset or the recovered session.
        settings.stream.levels = self.levels.for_start();
        settings.stream.venue = self.levels.venue();
        let entry = crate::library_removal::native_reference(&settings);
        self.midi_map
            .adopt(entry.as_ref(), settings.midi.as_ref())
            .map_err(|error| error.to_string())?;
        settings.midi = self
            .midi_map
            .settings(entry.as_ref())
            .map_err(|error| error.to_string())?;
        if !valid_models(&models) || eq.as_ref().is_some_and(|e| !valid_snapshot(e)) {
            return Err("Invalid model assignments".into());
        }
        settings.validate()?;
        let executable = self
            .executable
            .as_ref()
            .ok_or("Experimental audio worker unavailable")?;
        if self.worker.is_some() {
            return Err("Stop audio before changing playback settings".into());
        }
        if reserved.is_none() {
            *reserved = Some(
                crate::audio::PROBE
                    .try_acquire()
                    .map_err(|_| "Audio device operation already in progress")?,
            );
        }
        std::fs::create_dir_all(&self.preset_dir).map_err(|e| e.to_string())?;
        let root = std::fs::canonicalize(&self.preset_dir).map_err(|e| e.to_string())?;
        let data = root.join("audio-runtime");
        std::fs::create_dir_all(&data).map_err(|e| e.to_string())?;
        let mut child = self.change.spawn_worker(AudioChangeOwner::Native, || {
            tokio::process::Command::new(executable)
                .envs(self.media_dir.iter().map(|dir| ("OXIDAL_MEDIA_DIR", dir)))
                .env("OXIDAL_PRESET_DIR", &root)
                .env("OXIDAL_PROTECT", if self.protect.on() { "1" } else { "0" })
                .envs([self.levels.mute_for_start()])
                .env("OXIDAL_QUALIFICATION_DATA", &data)
                .stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .stderr(Stdio::inherit())
                .kill_on_drop(true)
                .spawn()
                .map_err(|e| e.to_string())
        })?;
        let output = child.stdout.take().ok_or("audio worker stdout")?;
        let input = child.stdin.take().ok_or("audio worker stdin")?;
        self.worker = Some(Worker {
            child,
            input: Some(input),
            output: Some(BufReader::new(output)),
            meter_reader: None,
            control_replies: None,
            _permit: reserved.take(),
        });
        let previous_settings = self.state.configured.replace(settings.clone());
        let previous_controls = std::mem::replace(&mut self.resume_controls, controls.clone());
        let previous_eq = std::mem::replace(&mut self.resume_eq, eq.clone());
        let previous_models = std::mem::replace(&mut self.state.models, models.clone());
        self.publish(AudioPhase::Starting, None);
        let change = self.change.clone();
        let startup = async {
            tokio::time::timeout(Duration::from_secs(25), async {
                let mut bytes = serde_json::to_vec(&PlaybackStart {
                    settings,
                    controls,
                    models,
                    eq,
                })
                .map_err(|e| e.to_string())?;
                if bytes.len() >= PLAYBACK_FRAME_BYTES {
                    return Err("Audio settings too large".into());
                }
                bytes.push(b'\n');
                self.worker
                    .as_mut()
                    .unwrap()
                    .input
                    .as_mut()
                    .unwrap()
                    .write_all(&bytes)
                    .await
                    .map_err(|e| e.to_string())?;
                let mut response = vec![];
                self.worker
                    .as_mut()
                    .unwrap()
                    .output
                    .as_mut()
                    .unwrap()
                    .take((PLAYBACK_FRAME_BYTES + 1) as u64)
                    .read_until(b'\n', &mut response)
                    .await
                    .map_err(|e| e.to_string())?;
                if response.len() > PLAYBACK_FRAME_BYTES || response.last() != Some(&b'\n') {
                    return Err(
                    "Audio worker could not start; check device/settings/preset and service log"
                        .into(),
                );
                }
                let event: PlaybackEvent = serde_json::from_slice(&response)
                    .map_err(|_| "Invalid native startup reply")?;
                if let PlaybackEvent::Refused { message } = event {
                    return Err(message.chars().take(300).collect());
                }
                let PlaybackEvent::Ready {
                    preset_name,
                    authoring,
                    controls,
                    slots,
                    eq,
                } = event
                else {
                    return Err("Expected native readiness".into());
                };
                if preset_name.is_empty()
                    || preset_name.len() > 1024
                    || !valid_controls(&controls)
                    || !valid_slots(&slots)
                    || !valid_snapshot(&eq)
                {
                    return Err("Invalid native controls".into());
                }
                if authoring.as_ref().is_some_and(|s| !s.valid()) {
                    return Err("Invalid authoring readback".into());
                }
                self.state.authoring = authoring;
                self.state.preset_name = Some(preset_name);
                self.state.controls = controls;
                self.state.slots = slots;
                self.state.eq = eq;
                self.resume_eq = Some(self.state.eq.clone());
                self.state.modified = self
                    .state
                    .configured
                    .as_ref()
                    .is_some_and(|s| s.draft || s.working.is_some())
                    || self.resume_controls.is_some()
                    || !self.state.models.is_empty();
                Ok(())
            })
            .await
            .map_err(|_| "Audio startup timed out".to_owned())
            .and_then(|r| r)
        };
        let startup = tokio::select! {
            biased;
            error = change.wait_stopping(AudioChangeOwner::Native) => Err(error),
            result = startup => result,
        };
        if let Err(error) = startup {
            self.state.configured = previous_settings;
            self.resume_controls = previous_controls;
            self.resume_eq = previous_eq;
            self.state.models = previous_models;
            *reserved = self.release_reserved().await?;
            return Err(error);
        }
        self.schedule_recovery();
        self.publish(AudioPhase::Running, None);
        let mut output = self.worker.as_mut().unwrap().output.take().unwrap();
        let meters = self.meters.clone();
        let (replies, received) = mpsc::channel(1);
        self.worker.as_mut().unwrap().control_replies = Some(received);
        self.worker.as_mut().unwrap().meter_reader = Some(tokio::spawn(async move {
            loop {
                let mut bytes = Vec::new();
                let read = (&mut output)
                    .take((PLAYBACK_FRAME_BYTES + 1) as u64)
                    .read_until(b'\n', &mut bytes)
                    .await;
                if read.is_err()
                    || bytes.len() > PLAYBACK_FRAME_BYTES
                    || bytes.last() != Some(&b'\n')
                {
                    break;
                }
                let Ok(event) = serde_json::from_slice::<PlaybackEvent>(&bytes) else {
                    break;
                };
                match event {
                    PlaybackEvent::Meter { snapshot } if snapshot.valid() => {
                        meters.send_replace(Some((snapshot, std::time::Instant::now())));
                    }
                    reply @ (PlaybackEvent::HostUtility { .. }
                    | PlaybackEvent::Midi { .. }
                    | PlaybackEvent::Control { .. }
                    | PlaybackEvent::Model { .. }
                    | PlaybackEvent::Eq { .. }
                    | PlaybackEvent::Authored { .. }) => {
                        if replies.try_send(reply).is_err() {
                            break;
                        }
                    }
                    _ => break,
                }
            }
        }));
        Ok(())
    }
    async fn prepare_parameter(&mut self, parameter: String, value: f32) -> Reply {
        if self.state.phase != AudioPhase::Running
            || self.model_pending()
            || self
                .state
                .authoring
                .as_ref()
                .is_some_and(|s| s.tools.measuring())
            || !self.state.authoring.as_ref().is_some_and(|s| {
                s.settings
                    .iter()
                    .any(|p| p.target == parameter && p.accepts(value))
            })
        {
            return Err("Start audio and select a valid prepared setting".into());
        }
        let previous = self
            .state
            .configured
            .clone()
            .ok_or("Missing native session")?;
        let controls = self.state.controls.clone();
        let eq = self.state.eq.clone();
        let models = self.state.models.clone();
        let request = oxidal_audio::structure::PrepareParameter {
            playback: SavePlayback {
                settings: previous.clone(),
                controls: controls.clone(),
                models: models.clone(),
                eq: Some(eq.clone()),
                name: "Working session".into(),
            },
            parameter: parameter.clone(),
            value,
        };
        let bytes = serde_json::to_vec(&request).map_err(|e| e.to_string())?;
        if bytes.len() >= PLAYBACK_FRAME_BYTES {
            return Err("Native preparation exceeds byte budget".into());
        }
        let root = std::fs::canonicalize(&self.preset_dir).map_err(|e| e.to_string())?;
        let mut child = tokio::process::Command::new(
            self.executable
                .as_ref()
                .ok_or("Native worker unavailable")?,
        )
        .arg("--prepare-parameter")
        .env("OXIDAL_PRESET_DIR", &root)
        .env("OXIDAL_QUALIFICATION_DATA", root.join("audio-runtime"))
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::inherit())
        .kill_on_drop(true)
        .spawn()
        .map_err(|e| e.to_string())?;
        let prepared = tokio::time::timeout(Duration::from_secs(25), async {
            let mut input = child.stdin.take().ok_or("Preparation input unavailable")?;
            input.write_all(&bytes).await.map_err(|e| e.to_string())?;
            input.shutdown().await.map_err(|e| e.to_string())?;
            drop(input);
            let mut output = vec![];
            child
                .stdout
                .take()
                .ok_or("Preparation output unavailable")?
                .take(66)
                .read_to_end(&mut output)
                .await
                .map_err(|e| e.to_string())?;
            if !child.wait().await.map_err(|e| e.to_string())?.success() {
                return Err("Native setting preparation failed; playing sound unchanged".to_owned());
            }
            let id = std::str::from_utf8(&output)
                .map_err(|e| e.to_string())?
                .trim();
            if !oxidal_audio::structure::valid_receipt(id) {
                return Err("Invalid prepared setting receipt".into());
            }
            Ok(id.to_owned())
        })
        .await
        .map_err(|_| "Native setting preparation timed out; playing sound unchanged".to_owned())
        .and_then(|r| r);
        if prepared.is_err() {
            let _ = child.start_kill();
            let _ = child.wait().await;
        }
        let receipt = prepared?;
        self.checkpoint();
        self.publish(AudioPhase::Stopping, None);
        self.release().await?;
        let mut proposed = previous.clone();
        proposed.working = Some(receipt);
        match self.start(proposed, None, vec![], None).await {
            Ok(()) => Ok(self.state.clone()),
            Err(error) => {
                let message = match self.start(previous, Some(controls), models, Some(eq)).await {
                    Ok(()) => {
                        let message =
                            format!("Setting not applied: {error}. Previous session restored.");
                        self.publish(AudioPhase::Running, Some(message.clone()));
                        message
                    }
                    Err(rollback) => {
                        let message =
                            format!("Setting failed: {error}; rollback failed: {rollback}");
                        self.publish(AudioPhase::Failed, Some(message.clone()));
                        message
                    }
                };
                Err(message)
            }
        }
    }
    async fn authoring_command(&mut self, action: AuthoringAction) -> Reply {
        self.authoring_request(action, false).await
    }
    async fn flush_trial_history(&mut self) -> Result<(), String> {
        if self.state.phase == AudioPhase::Running && self.state.authoring.is_some() {
            self.authoring_request(AuthoringAction::Inspect, true)
                .await?;
        }
        Ok(())
    }
    async fn authoring_request(&mut self, action: AuthoringAction, settle_history: bool) -> Reply {
        self.send_authoring(action, settle_history, None).await
    }
    async fn send_authoring(
        &mut self,
        action: AuthoringAction,
        settle_history: bool,
        saved_copy: Option<(String, Option<String>)>,
    ) -> Reply {
        if self.state.phase != AudioPhase::Running || self.model_pending() {
            return Err(
                "Start audio and finish model preparation before authoring the chain".into(),
            );
        }
        let mutating = action.changes_tone();
        let utility_poll = matches!(
            action,
            AuthoringAction::Utility {
                command: oxidal_audio::tools::Command::Poll
            }
        );
        let serial = self
            .state
            .revision
            .checked_add(1)
            .ok_or("Audio revision exhausted")?;
        let adopting = saved_copy.is_some();
        let mut bytes = serde_json::to_vec(&AuthoringRequest {
            serial,
            saved_copy: saved_copy.clone(),
            settle_history,
            authoring: action,
        })
        .map_err(|e| e.to_string())?;
        if bytes.len() >= 65536 {
            return Err("Native authoring request exceeds byte budget".into());
        }
        bytes.push(b'\n');
        let worker = self.worker.as_mut().ok_or("Audio is not running")?;
        let result = tokio::time::timeout(Duration::from_secs(25), async {
            worker
                .input
                .as_mut()
                .ok_or("Audio input closed")?
                .write_all(&bytes)
                .await
                .map_err(|e| e.to_string())?;
            let reply = worker
                .control_replies
                .as_mut()
                .ok_or("Audio replies closed")?
                .recv()
                .await
                .ok_or("Authoring reply lost")?;
            let PlaybackEvent::Authored {
                serial: actual,
                authoring,
                controls,
                slots,
                eq,
                error,
            } = reply
            else {
                return Err("Unexpected authoring reply".to_owned());
            };
            if actual != serial
                || !authoring.valid()
                || !valid_controls(&controls)
                || !valid_slots(&slots)
                || !valid_snapshot(&eq)
                || mutating && error.is_none() && authoring.working.is_none()
            {
                return Err("Invalid native authoring readback".into());
            }
            Ok((authoring, controls, slots, eq, error))
        })
        .await
        .map_err(|_| "Native authoring timed out; outcome unknown".to_owned())
        .and_then(|r| r);
        let (authoring, controls, slots, eq, error) = match result {
            Ok(value) => value,
            Err(error) => {
                self.release().await?;
                self.publish(AudioPhase::Failed, Some(error.clone()));
                return Err(error);
            }
        };
        let was_adjusting = self
            .state
            .authoring
            .as_ref()
            .is_some_and(|s| s.gesture.is_some());
        let adjusting = authoring.gesture.is_some();
        // The worker owns live previews. Keep the opening values for recovery
        // until it commits, cancels or expires the gesture.
        if adjusting && !was_adjusting {
            self.resume_controls = Some(self.state.controls.clone());
            self.resume_eq = Some(self.state.eq.clone());
        }
        let (previous_controls, previous_eq) = if was_adjusting {
            (
                self.resume_controls
                    .as_ref()
                    .unwrap_or(&self.state.controls),
                self.resume_eq.as_ref().unwrap_or(&self.state.eq),
            )
        } else {
            (&self.state.controls, &self.state.eq)
        };
        let scalar_changed = !adjusting
            && (serde_json::to_vec(previous_controls).ok() != serde_json::to_vec(&controls).ok()
                || previous_eq != &eq);
        let mutating = mutating
            || authoring.working
                != self
                    .state
                    .configured
                    .as_ref()
                    .and_then(|s| s.working.clone());
        if error.is_none() {
            if mutating || adopting {
                self.state
                    .configured
                    .as_mut()
                    .ok_or("Missing configured native session")?
                    .working = authoring.working.clone();
                self.state.models.clear();
                self.state.model_change = None;
            }
            if mutating || scalar_changed {
                self.state.modified = true;
                self.state.saved_copy = None;
                self.schedule_recovery();
            }
        }
        if !adjusting {
            self.resume_controls = Some(controls.clone());
            self.resume_eq = Some(eq.clone());
        }
        self.state.authoring = Some(authoring);
        self.state.slots = slots;
        self.state.controls = controls;
        self.state.eq = eq;
        if let Some(error) = error {
            self.updates.send_replace(self.state.clone());
            return Err(error);
        }
        if let Some((id, _)) = saved_copy {
            let configured = self
                .state
                .configured
                .as_mut()
                .ok_or("No sounding configuration")?;
            configured.preset_id = id;
            configured.owned = true;
            return Ok(self.state.clone());
        }
        if utility_poll && !mutating {
            self.updates.send_replace(self.state.clone());
        } else {
            self.publish(AudioPhase::Running, None);
        }
        Ok(self.state.clone())
    }
    async fn poll_tools(&mut self) {
        let Some(status) = self.state.authoring.as_ref() else {
            return;
        };
        // The tuner and measurements need fast readings. An open adjustment only
        // needs its 120 s expiry checked, so it polls once a second: every poll
        // runs between audio blocks on the worker's realtime thread.
        let was_adjusting = status.gesture.is_some();
        let fast = status.tools.active();
        if self.state.phase != AudioPhase::Running
            || self.model_pending()
            || !(fast || was_adjusting)
            || (!fast && self.last_tool_poll.elapsed() < Duration::from_secs(1))
        {
            return;
        }
        self.last_tool_poll = std::time::Instant::now();
        if let Err(error) = self
            .authoring_command(AuthoringAction::Utility {
                command: oxidal_audio::tools::Command::Poll,
            })
            .await
            && self.state.phase == AudioPhase::Running
        {
            let _ = self.authoring_command(AuthoringAction::Inspect).await;
            self.state.error = Some(error);
            self.updates.send_replace(self.state.clone());
        } else if was_adjusting
            && self
                .state
                .authoring
                .as_ref()
                .is_some_and(|s| s.gesture.is_none())
            && let Err(error) = self.promote_original_edit().await
        {
            self.publish(self.state.phase, Some(error));
        }
    }
    async fn host_utility(
        &mut self,
        command: oxidal_audio::tools::HostUtility,
    ) -> Result<(), String> {
        if self.state.phase != AudioPhase::Running {
            return Err("Audio is not running".into());
        }
        let serial = self
            .state
            .revision
            .checked_add(1)
            .ok_or("Audio revision exhausted")?;
        let worker = self.worker.as_mut().ok_or("Audio is not running")?;
        let result = tokio::time::timeout(Duration::from_secs(2), async {
            let mut bytes = serde_json::to_vec(&oxidal_audio::lifecycle::HostUtilityRequest {
                serial,
                host_utility: command.clone(),
            })
            .map_err(|e| e.to_string())?;
            bytes.push(b'\n');
            worker
                .input
                .as_mut()
                .ok_or("Audio input closed")?
                .write_all(&bytes)
                .await
                .map_err(|e| e.to_string())?;
            let event = worker
                .control_replies
                .as_mut()
                .ok_or("Audio replies closed")?
                .recv()
                .await
                .ok_or("Audio reply lost")?;
            let PlaybackEvent::HostUtility {
                serial: actual,
                telemetry,
            } = event
            else {
                return Err("Unexpected audio utility readback".to_string());
            };
            if actual != serial || !telemetry.valid() || telemetry.monitoring.is_none() {
                return Err("Invalid audio utility readback".into());
            }
            Ok::<_, String>(telemetry)
        })
        .await
        .map_err(|_| "Audio utility readback timed out".to_string())
        .and_then(|r| r);
        let telemetry = match result {
            Ok(t) => t,
            Err(error) => {
                self.release().await?;
                return Err(error);
            }
        };
        let monitor = telemetry.monitoring.ok_or("Missing input monitor state")?;
        if let Some(settings) = &mut self.state.configured {
            settings.stream.hear_yourself = monitor.hear_yourself;
        }
        self.levels.follow_mute(&monitor);
        if let Some(levels) = self.levels.confirm(&command, monitor.levels)?
            && let Some(configured) = self.state.configured.as_mut()
        {
            configured.stream.levels = levels;
        }
        self.meters
            .send_replace(Some((telemetry, std::time::Instant::now())));
        if matches!(
            command,
            oxidal_audio::tools::HostUtility::HearYourself { .. }
        ) {
            self.schedule_recovery();
        }
        // Publishing a preset change discards the prepared rig snapshot.
        if !command.is_metronome_sync() {
            self.publish(AudioPhase::Running, None);
        }
        Ok(())
    }
    async fn midi(
        &mut self,
        operation: oxidal_audio::lifecycle::MidiOperation,
    ) -> Result<(), String> {
        if self.state.phase != AudioPhase::Running {
            return Err("Audio is not running".into());
        }
        let serial = self.state.revision + 1;
        let worker = self.worker.as_mut().ok_or("Audio is not running")?;
        let result = tokio::time::timeout(Duration::from_secs(2), async {
            let mut bytes = serde_json::to_vec(&oxidal_audio::lifecycle::MidiRequest {
                serial,
                midi: operation,
            })
            .map_err(|e| e.to_string())?;
            bytes.push(b'\n');
            worker
                .input
                .as_mut()
                .ok_or("Audio input closed")?
                .write_all(&bytes)
                .await
                .map_err(|e| e.to_string())?;
            let event = worker
                .control_replies
                .as_mut()
                .ok_or("Audio replies closed")?
                .recv()
                .await
                .ok_or("Audio reply lost")?;
            let PlaybackEvent::Midi {
                serial: actual,
                status,
                controls,
                error,
            } = event
            else {
                return Err("Unexpected MIDI readback".to_string());
            };
            if actual != serial || controls.as_ref().is_some_and(|c| !valid_controls(c)) {
                return Err("Invalid MIDI readback".into());
            }
            Ok((status, controls, error))
        })
        .await
        .map_err(|_| "MIDI control timed out".to_string())
        .and_then(|r| r);
        let (status, controls, error) = match result {
            Ok(reply) => reply,
            Err(error) => {
                self.release().await?;
                return Err(error);
            }
        };
        let changed = match controls.as_ref() {
            Some(controls) => {
                serde_json::to_value(controls).map_err(|e| e.to_string())?
                    != serde_json::to_value(&self.state.controls).map_err(|e| e.to_string())?
            }
            None => false,
        };
        let previous_events = self.state.midi.events;
        let status_changed = self.state.midi != status;
        self.state.midi = status;
        for seen in self.state.midi.unseen(previous_events) {
            let _ = self.midi_events.try_send(crate::midi_recall::Event {
                origin: self.state.configured.as_ref().and_then(|p| {
                    crate::switch_layout::Origin::from_settings(
                        if p.owned {
                            oxidal_presets::LibraryKind::Owned
                        } else {
                            oxidal_presets::LibraryKind::Original
                        },
                        &p.preset_id,
                        &format!("{}:{}", self.state.session, self.state.revision),
                        p.midi.as_ref(),
                        &seen,
                    )
                }),
                message: seen.message,
                local_program: false,
                source: seen.source,
                received_ms: seen.received_ms,
            });
        }
        if changed {
            let controls = controls.ok_or("Missing MIDI control readback")?;
            self.resume_controls = Some(controls.clone());
            self.state.controls = controls;
            self.state.modified = true;
            self.state.saved_copy = None;
            self.schedule_recovery();
        }
        if changed {
            self.publish(AudioPhase::Running, None);
        } else if status_changed {
            self.updates.send_replace(self.state.clone());
        }
        if let Some(error) = error {
            return Err(error);
        }
        Ok(())
    }
    async fn poll_midi(&mut self) {
        if self.state.phase == AudioPhase::Running
            && self
                .state
                .configured
                .as_ref()
                .is_some_and(|s| s.midi.is_some())
        {
            match self
                .midi(oxidal_audio::lifecycle::MidiOperation::Poll)
                .await
            {
                Ok(()) => {
                    if let Err(error) = self.promote_original_edit().await {
                        self.publish(AudioPhase::Running, Some(error));
                    }
                }
                Err(error) => self.publish(
                    if self.worker.is_some() {
                        AudioPhase::Running
                    } else {
                        AudioPhase::Failed
                    },
                    Some(error),
                ),
            }
        }
    }
    async fn set_control(&mut self, target: String, value: f32) -> Result<(), String> {
        let serial = self.state.revision + 1;
        let worker = self.worker.as_mut().ok_or("Audio is not running")?;
        let result = tokio::time::timeout(Duration::from_secs(2), async {
            let mut bytes = serde_json::to_vec(&LiveRequest {
                serial,
                target,
                value,
            })
            .map_err(|e| e.to_string())?;
            bytes.push(b'\n');
            worker
                .input
                .as_mut()
                .ok_or("Audio input closed")?
                .write_all(&bytes)
                .await
                .map_err(|e| e.to_string())?;
            let reply = worker
                .control_replies
                .as_mut()
                .ok_or("Audio replies closed")?
                .recv()
                .await
                .ok_or("Audio reply lost")?;
            let PlaybackEvent::Control {
                serial: actual,
                controls,
                error,
            } = reply
            else {
                return Err("Unexpected audio reply".to_string());
            };
            if actual != serial || !valid_controls(&controls) {
                return Err("Invalid audio control readback".into());
            }
            if let Some(error) = error {
                return Err(error);
            }
            Ok(controls)
        })
        .await
        .map_err(|_| "Audio control timed out".to_string())
        .and_then(|r| r);
        match result {
            Ok(controls) => {
                self.resume_controls = Some(controls.clone());
                self.schedule_recovery();
                self.state.controls = controls;
                self.state.modified = true;
                self.state.saved_copy = None;
                self.publish(AudioPhase::Running, None);
                Ok(())
            }
            Err(error) => {
                self.release().await?;
                Err(error)
            }
        }
    }
    async fn set_eq(&mut self, block_id: String, edit: EqEdit) -> Result<(), String> {
        let mut expected = self.state.eq.clone();
        let row = expected
            .iter_mut()
            .find(|s| s.block_id == block_id)
            .ok_or("Unknown EQ target")?;
        edit.apply(&mut row.eq)?;
        if expected == self.state.eq {
            return Ok(());
        }
        let serial = self.state.revision + 1;
        let worker = self.worker.as_mut().ok_or("Audio is not running")?;
        let result = tokio::time::timeout(Duration::from_secs(2), async {
            let mut bytes = serde_json::to_vec(&EqRequest {
                serial,
                block_id,
                eq: edit,
            })
            .map_err(|e| e.to_string())?;
            bytes.push(b'\n');
            worker
                .input
                .as_mut()
                .ok_or("Audio input closed")?
                .write_all(&bytes)
                .await
                .map_err(|e| e.to_string())?;
            let event = worker
                .control_replies
                .as_mut()
                .ok_or("Audio replies closed")?
                .recv()
                .await
                .ok_or("Audio reply lost")?;
            match event {
                PlaybackEvent::Eq {
                    serial: actual,
                    eq,
                    error: None,
                } if actual == serial && valid_snapshot(&eq) && eq == expected => Ok(eq),
                _ => Err("EQ edit could not be confirmed".to_owned()),
            }
        })
        .await
        .map_err(|_| "EQ edit timed out".to_owned())
        .and_then(|r| r);
        match result {
            Ok(eq) => {
                self.state.eq = eq.clone();
                self.resume_eq = Some(eq);
                self.resume_controls = Some(self.state.controls.clone());
                self.state.modified = true;
                self.state.saved_copy = None;
                self.schedule_recovery();
                self.publish(AudioPhase::Running, None);
                Ok(())
            }
            Err(error) => {
                self.release().await?;
                Err(error)
            }
        }
    }
    fn model_pending(&self) -> bool {
        self.state
            .model_change
            .as_ref()
            .is_some_and(|p| p.phase.pending())
    }
    async fn model_exchange(&mut self, operation: ModelOperation) -> Result<PlaybackEvent, String> {
        let serial = self.state.revision + 1;
        let worker = self.worker.as_mut().ok_or("Audio is not running")?;
        tokio::time::timeout(Duration::from_secs(2), async {
            let mut bytes = serde_json::to_vec(&ModelRequest {
                serial,
                model: operation,
            })
            .map_err(|e| e.to_string())?;
            bytes.push(b'\n');
            worker
                .input
                .as_mut()
                .ok_or("Audio input closed")?
                .write_all(&bytes)
                .await
                .map_err(|e| e.to_string())?;
            let event = worker
                .control_replies
                .as_mut()
                .ok_or("Audio replies closed")?
                .recv()
                .await
                .ok_or("Audio reply lost")?;
            match &event {
                PlaybackEvent::Model {
                    serial: actual,
                    controls,
                    progress,
                    slots,
                    eq,
                    ..
                } if *actual == serial
                    && valid_controls(controls)
                    && valid_slots(slots)
                    && valid_snapshot(eq)
                    && match &event {
                        PlaybackEvent::Model { authoring, .. } => authoring
                            .as_ref()
                            .is_none_or(|s| s.valid() && s.working.is_some()),
                        _ => false,
                    }
                    && progress.as_ref().is_none_or(|p| {
                        p.assignment.valid() && p.error.as_ref().is_none_or(|s| s.len() <= 1024)
                    }) =>
                {
                    Ok(event)
                }
                _ => Err("Invalid model worker reply".into()),
            }
        })
        .await
        .map_err(|_| "Model worker reply timed out".to_owned())?
    }
    async fn model_command(&mut self, operation: ModelOperation) -> Reply {
        if let ModelOperation::Prepare { assignment } = &operation {
            let mut prospective = self.state.models.clone();
            if let Some(previous) = prospective
                .iter_mut()
                .find(|m| m.target == assignment.target)
            {
                *previous = assignment.clone();
            } else {
                prospective.push(assignment.clone());
            }
            if !valid_models(&prospective) {
                return Err("Model assignments exceed the control-state byte budget".into());
            }
        }
        let expected_request = match &operation {
            ModelOperation::Prepare { .. } => Some(self.state.revision + 1),
            _ => self.state.model_change.as_ref().map(|p| p.request),
        };
        let expected = match &operation {
            ModelOperation::Prepare { assignment } => Some(assignment.clone()),
            _ => self
                .state
                .model_change
                .as_ref()
                .map(|p| p.assignment.clone()),
        };
        let event = match self.model_exchange(operation).await {
            Ok(event) => event,
            Err(error) => {
                self.release().await?;
                self.publish(AudioPhase::Failed, Some(error.clone()));
                return Err(error);
            }
        };
        let PlaybackEvent::Model {
            authoring,
            progress,
            controls,
            slots,
            eq,
            error,
            ..
        } = event
        else {
            unreachable!()
        };
        // A rejected candidate is a model error, never a reason to stop healthy PCM.
        if let Some(error) = error {
            return Err(error);
        }
        if progress.as_ref().map(|p| &p.assignment) != expected.as_ref()
            || progress.as_ref().map(|p| p.request) != expected_request
        {
            self.release().await?;
            self.publish(
                AudioPhase::Failed,
                Some("Model assignment reply differs".into()),
            );
            return Err("Model assignment reply differs".into());
        }
        if self.state.model_change != progress {
            let refresh_authoring = authoring.is_none()
                && self.state.authoring.is_some()
                && progress
                    .as_ref()
                    .is_some_and(|p| p.phase == ModelPhase::Applied);
            if let Some(p) = &progress
                && p.phase == ModelPhase::Applied
            {
                // Preserve insertion chronology: later slots depend on earlier fills.
                if let Some(previous) = self
                    .state
                    .models
                    .iter_mut()
                    .find(|m| m.target == p.assignment.target)
                {
                    *previous = p.assignment.clone();
                } else {
                    self.state.models.push(p.assignment.clone());
                }
                self.state.slots = slots;
                if let Some(status) = authoring {
                    self.state
                        .configured
                        .as_mut()
                        .ok_or("Missing native configuration")?
                        .working = status.working.clone();
                    self.state.authoring = Some(status);
                } else {
                    self.state.authoring = None;
                }
                self.state.eq = eq.clone();
                self.resume_eq = Some(eq);
                self.state.controls = controls.clone();
                self.resume_controls = Some(controls);
                self.state.modified = true;
                self.state.saved_copy = None;
                self.schedule_recovery();
            }
            let error = progress.as_ref().and_then(|p| p.error.clone());
            self.state.model_change = progress;
            if refresh_authoring {
                // Publish model completion and its structural catalog together.
                // A client must never see Applied with a cursor about to advance
                // solely for the supervisor's internal metadata readback.
                self.authoring_command(AuthoringAction::Inspect).await?;
            } else {
                self.publish(AudioPhase::Running, error);
            }
        }
        Ok(self.state.clone())
    }
    async fn advance_model(&mut self) {
        if self.state.phase != AudioPhase::Running || !self.model_pending() {
            return;
        }
        let operation = if self
            .state
            .model_change
            .as_ref()
            .is_some_and(|p| p.phase == ModelPhase::Ready)
        {
            ModelOperation::Commit
        } else {
            ModelOperation::Poll
        };
        match self.model_command(operation).await {
            Ok(_) => {
                if let Err(error) = self.promote_original_edit().await {
                    self.publish(AudioPhase::Running, Some(error));
                }
            }
            Err(error) if self.state.phase == AudioPhase::Running => {
                if let Some(p) = &mut self.state.model_change {
                    p.phase = ModelPhase::Failed;
                    p.error = Some(error.clone());
                }
                self.publish(AudioPhase::Running, Some(error));
            }
            Err(_) => {}
        }
    }
    async fn create(&mut self, stream: oxidal_audio::StreamConfig, name: String) -> Reply {
        stream.validate()?;
        if !valid_preset_name(&name) || self.worker.is_some() {
            return Err("Stop audio and enter a valid name before creating a new rig".into());
        }
        let name = name.trim().to_owned();
        let mut bytes = serde_json::to_vec(&name).map_err(|e| e.to_string())?;
        bytes.push(b'\n');
        std::fs::create_dir_all(&self.preset_dir).map_err(|e| e.to_string())?;
        let root = std::fs::canonicalize(&self.preset_dir).map_err(|e| e.to_string())?;
        let data = root.join("create-runtime");
        std::fs::create_dir_all(&data).map_err(|e| e.to_string())?;
        let mut child = tokio::process::Command::new(
            self.executable
                .as_ref()
                .ok_or("Native worker unavailable")?,
        )
        .arg("--create-draft")
        .env("OXIDAL_PRESET_DIR", &root)
        .env("OXIDAL_QUALIFICATION_DATA", &data)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::inherit())
        .kill_on_drop(true)
        .spawn()
        .map_err(|e| e.to_string())?;
        let result = tokio::time::timeout(Duration::from_secs(25), async {
            let mut input = child.stdin.take().ok_or("Creation input unavailable")?;
            input.write_all(&bytes).await.map_err(|e| e.to_string())?;
            drop(input);
            let mut output = vec![];
            child
                .stdout
                .take()
                .ok_or("Creation output unavailable")?
                .take(66)
                .read_to_end(&mut output)
                .await
                .map_err(|e| e.to_string())?;
            if output.len() != 65 || output.last() != Some(&b'\n') {
                return Err("Could not prepare an empty native rig".to_owned());
            }
            if !child.wait().await.map_err(|e| e.to_string())?.success() {
                return Err("Native creation worker failed".into());
            }
            let id =
                String::from_utf8(output[..64].to_vec()).map_err(|_| "Invalid draft identity")?;
            let info = oxidal_presets::OwnedStore::new(root.join("working-native"))
                .read(&id)
                .map_err(|e| e.to_string())?
                .0;
            if info.preset.name != name || info.source_sha256.is_some() {
                return Err("Created draft metadata differs".into());
            }
            Ok(id)
        })
        .await
        .map_err(|_| "New rig preparation timed out".to_owned())
        .and_then(|r| r);
        if result.is_err() {
            let _ = child.start_kill();
            let _ = tokio::time::timeout(Duration::from_secs(2), child.wait()).await;
        }
        let id = result?;
        let started = self
            .start(
                StartAudio {
                    midi: None,
                    stream,
                    preset_id: id,
                    owned: false,
                    draft: true,
                    working: None,
                },
                None,
                vec![],
                None,
            )
            .await;
        if let Err(error) = started {
            self.publish(AudioPhase::Failed, Some(error.clone()));
            return Err(error);
        }
        Ok(self.state.clone())
    }
    /// Reconstruct confirmed native state off the sounding worker.
    /// @see docs/native-tone3000.md#live-working-state-authoring
    async fn export_native(
        &mut self,
        name: String,
        target: Option<oxidal_audio::lifecycle::VersionTarget>,
        snapshot: bool,
    ) -> Result<(oxidal_presets::OwnedPreset, Option<String>), String> {
        if self.model_pending() {
            return Err("Wait for model audition or cancel before saving".into());
        }
        if self.state.phase != AudioPhase::Running || !valid_preset_name(&name) {
            return Err(
                "Start audio and enter a name of 1–100 bytes without control characters".into(),
            );
        }
        let request = SavePlayback {
            settings: self
                .state
                .configured
                .clone()
                .ok_or("No sounding configuration")?,
            controls: self.state.controls.clone(),
            models: self.state.models.clone(),
            eq: Some(self.state.eq.clone()),
            name,
        };
        let name = request.name.clone();
        let input = match target {
            Some(version_target) if request.settings.owned && !request.settings.draft => {
                oxidal_audio::lifecycle::SaveInput::Version {
                    request,
                    version_target,
                }
            }
            Some(_) => return Err("Choose an owned preset version before saving".into()),
            None => oxidal_audio::lifecycle::SaveInput::Copy(request),
        };
        let mut bytes = serde_json::to_vec(&input).map_err(|e| e.to_string())?;
        if bytes.len() >= PLAYBACK_FRAME_BYTES {
            return Err("Save catalog too large".into());
        }
        bytes.push(b'\n');
        let root = std::fs::canonicalize(&self.preset_dir).map_err(|e| e.to_string())?;
        let data = root.join("save-runtime");
        std::fs::create_dir_all(&data).map_err(|e| e.to_string())?;
        let mut child = tokio::process::Command::new(
            self.executable
                .as_ref()
                .ok_or("Native worker unavailable")?,
        )
        .arg(if snapshot {
            "--snapshot-working"
        } else {
            "--save-copy"
        })
        .env("OXIDAL_PRESET_DIR", &root)
        .env("OXIDAL_QUALIFICATION_DATA", &data)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::inherit())
        .kill_on_drop(true)
        .spawn()
        .map_err(|e| e.to_string())?;
        let result = tokio::time::timeout(Duration::from_secs(25), async {
            let mut input = child.stdin.take().ok_or("Save input unavailable")?;
            input.write_all(&bytes).await.map_err(|e| e.to_string())?;
            drop(input);
            let mut output = vec![];
            child
                .stdout
                .take()
                .ok_or("Save output unavailable")?
                .take(131)
                .read_to_end(&mut output)
                .await
                .map_err(|e| e.to_string())?;
            if !matches!(output.len(), 65 | 130) {
                return Err(
                    "Could not save a verified native copy; sounding audio was not changed"
                        .to_owned(),
                );
            }
            if !child.wait().await.map_err(|e| e.to_string())?.success() {
                return Err("Native copy worker failed; sounding audio was not changed".into());
            }
            let mut receipts = output.split_inclusive(|&c| c == b'\n');
            let receipt = |line: Option<&[u8]>| {
                line.and_then(|line| line.strip_suffix(b"\n"))
                    .and_then(|id| std::str::from_utf8(id).ok())
                    .filter(|id| oxidal_audio::structure::valid_receipt(id))
                    .map(str::to_owned)
                    .ok_or("Invalid saved identity")
            };
            let id = receipt(receipts.next())?;
            let history = if output.len() == 130 {
                Some(receipt(receipts.next())?)
            } else {
                None
            };
            let info = oxidal_presets::OwnedStore::new(root.join(if snapshot {
                RIG_SNAPSHOT_DIR
            } else {
                "owned"
            }))
            .read(&id)
            .map_err(|e| e.to_string())?
            .0;
            if info.preset.name != name.trim() {
                return Err("Saved name differs".into());
            }
            Ok((info, history))
        })
        .await
        .map_err(|_| "Save timed out; check Library before retrying".to_owned())
        .and_then(|r| r);
        // Reap only this export process, never release the sounding worker/PCM permit.
        if result.is_err() {
            let _ = child.start_kill();
            let _ = tokio::time::timeout(Duration::from_secs(2), child.wait()).await;
        }
        result
    }
    async fn snapshot_for_rig(&mut self, name: String) -> Reply {
        if let Some(authoring) = &self.state.authoring {
            if authoring.gesture.is_some() {
                return Err("Finish the active adjustment before opening the rig".into());
            }
            if authoring.can_undo || authoring.can_redo {
                self.authoring_request(AuthoringAction::Inspect, true)
                    .await?;
            }
        }
        let (info, history) = self.export_native(name, None, true).await?;
        self.check_exit();
        if self.state.phase != AudioPhase::Running {
            self.remove_rig_snapshot(&info.id);
            return Err("Native audio stopped while preparing the rig".into());
        }
        if let Some(previous) = self.state.rig_snapshot.as_ref()
            && previous.sha256 != info.id
        {
            self.remove_rig_snapshot(&previous.sha256);
        }
        self.state.rig_snapshot = Some(RigSnapshot {
            sha256: info.id,
            size_bytes: info.preset.size_bytes,
            history,
        });
        self.updates.send_replace(self.state.clone());
        Ok(self.state.clone())
    }
    fn remove_rig_snapshot(&self, sha256: &str) {
        // IDs are obtained from the verified snapshot store. A published
        // bundle has its own resource bytes, so the export is only a cache.
        let _ = std::fs::remove_dir_all(self.preset_dir.join(RIG_SNAPSHOT_DIR).join(sha256));
    }
    async fn save_copy(
        &mut self,
        name: String,
        target: Option<oxidal_audio::lifecycle::VersionTarget>,
    ) -> Reply {
        let target_was_copy = target.is_none();
        let (saved, history) = self.export_native(name.clone(), target, false).await?;
        let id = saved.id;
        self.check_exit();
        // Saving an edited original keeps the copy playing: the chain already
        // sounds as the copy, so it becomes the playing preset without a
        // reload, and later edits are the copy's.
        let adopt = target_was_copy
            && self
                .state
                .configured
                .as_ref()
                .is_some_and(|c| !c.owned && !c.draft);
        if adopt {
            self.send_authoring(AuthoringAction::Inspect, true, Some((id.clone(), history)))
                .await?;
            self.state.preset_name = Some(name.trim().to_owned());
            self.state.modified = false;
            // The exported preset already contains these verified values. A
            // redundant control override would mark a clean recall as edited.
            self.resume_controls = None;
            self.recovery_due = Some(std::time::Instant::now());
            self.checkpoint();
        }
        self.state.saved_copy = Some(id);
        self.publish(self.state.phase, self.state.error.clone());
        Ok(self.state.clone())
    }
    async fn load_preset(
        &mut self,
        preset_id: String,
        owned: bool,
        retain_previous: bool,
        restore_target: bool,
    ) -> Reply {
        if self.model_pending() {
            return Err("Finish model audition before loading another rig".into());
        }
        let previous = self
            .state
            .configured
            .clone()
            .ok_or("Choose an audio interface in Settings first")?;
        let mut proposed = previous.clone();
        proposed.preset_id = preset_id;
        proposed.owned = owned;
        proposed.draft = false;
        proposed.working = None;
        proposed.validate()?;
        if self.state.phase == AudioPhase::Running
            && previous.preset_id == proposed.preset_id
            && previous.owned == owned
            && !previous.draft
        {
            return Ok(self.state.clone());
        }
        // Reject missing/corrupt library files before stopping the sounding rig.
        if owned {
            oxidal_presets::OwnedStore::new(self.preset_dir.join("owned"))
                .read(&proposed.preset_id)
                .map_err(|e| e.to_string())?;
        } else {
            oxidal_presets::Store::new(self.preset_dir.clone())
                .original(&proposed.preset_id)
                .map_err(|e| e.to_string())?;
        }
        let path = |s: &StartAudio| self.rig_session_path(s);
        let previous_controls = self.resume_controls.clone();
        let previous_models = self.state.models.clone();
        let previous_eq = self.resume_eq.clone();
        let candidate = if restore_target {
            Recovery::read(&path(&proposed))?
        } else {
            None
        };
        if let Some(saved) = &candidate {
            if saved.settings.preset_id != proposed.preset_id
                || saved.settings.owned != owned
                || saved.settings.draft
            {
                return Err("Saved rig session identity differs".into());
            }
            proposed.working = saved.settings.working.clone();
        }
        // Retain edits without a save/discard dialog or overwriting the original preset.
        if retain_previous {
            Recovery::new(
                previous.clone(),
                previous_controls.clone(),
                previous_models.clone(),
                previous_eq.clone(),
            )
            .write(&path(&previous))?;
        }
        let was_running = self.state.phase == AudioPhase::Running;
        self.publish(AudioPhase::Stopping, None);
        if let Err(error) = self.release().await {
            self.publish(AudioPhase::Failed, Some(error.clone()));
            return Err(error);
        }
        let (controls, models, eq) =
            candidate
                .map(|c| (c.controls, c.models, c.eq))
                .unwrap_or((None, vec![], None));
        let restored_edits = proposed.working.is_some();
        let mut result = self.start(proposed.clone(), controls, models, eq).await;
        if result.is_err() && restored_edits {
            // Edits kept by an older TONE3000 build cannot load into this one
            // (the worker refuses the checkpoint). Play the saved preset rather
            // than leave it unloadable.
            let mut fresh = proposed;
            fresh.working = None;
            if self.start(fresh, None, vec![], None).await.is_ok() {
                self.publish(
                    AudioPhase::Running,
                    Some(
                        "Unsaved edits for this preset could not be restored, so the saved preset is playing."
                            .into(),
                    ),
                );
                result = Ok(());
            }
        }
        match result {
            Ok(()) => {
                if retain_previous {
                    self.state.copy_on_edit = None;
                    self.publish(AudioPhase::Running, self.state.error.clone());
                }
                Ok(self.state.clone())
            }
            Err(error) => {
                if was_running {
                    match self
                        .start(previous, previous_controls, previous_models, previous_eq)
                        .await
                    {
                        Ok(()) => {
                            let message =
                                format!("Could not load rig: {error}. Previous rig restored.");
                            self.publish(AudioPhase::Running, Some(message.clone()));
                            return Err(message);
                        }
                        Err(restore) => {
                            let message = format!(
                                "Could not load rig: {error}. Previous rig could not resume: {restore}"
                            );
                            self.publish(AudioPhase::Failed, Some(message.clone()));
                            return Err(message);
                        }
                    }
                }
                self.publish(AudioPhase::Failed, Some(error.clone()));
                Err(error)
            }
        }
    }
    /// Editing a TONE3000 original stays live on the playing chain, so tone
    /// chasing is heard at once: no copy is made and nothing is reloaded.
    /// The edits are kept only by Save copy, which then plays on as the copy;
    /// until then they never enter the per-preset recovery store, so a later
    /// recall of the original plays it as published.
    async fn promote_original_edit(&mut self) -> Result<(), String> {
        let Some(source) = self.state.configured.clone() else {
            return Ok(());
        };
        if source.owned || source.draft || !self.state.modified {
            return Ok(());
        }
        // A provider preset is immutable. Do not leave its transient edits in
        // the per-preset recovery store where a later recall could revive them.
        match std::fs::remove_file(self.rig_session_path(&source)) {
            Ok(()) => {}
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => return Err(format!("Cannot clear source recovery: {error}")),
        }
        Ok(())
    }
    async fn reconfigure(&mut self, stream: oxidal_audio::StreamConfig, restoring: bool) -> Reply {
        // Validate before releasing audio. Device support is established by worker readiness.
        stream.validate()?;
        let previous = self
            .state
            .configured
            .clone()
            .ok_or("No previous audio configuration")?;
        let mut proposed = previous.clone();
        proposed.stream = stream;
        let controls = self.resume_controls.clone();
        let was_running = self.state.phase == AudioPhase::Running;
        self.checkpoint();
        self.publish(AudioPhase::Stopping, None);
        let mut reserved = match self.release_reserved().await {
            Ok(reserved) => reserved,
            Err(error) => {
                if restoring {
                    self.state.configured = Some(proposed);
                }
                self.publish(AudioPhase::Failed, Some(error.clone()));
                return Err(error);
            }
        };
        if restoring {
            self.state.configured = Some(proposed.clone());
        }
        match self
            .start_reserved(
                proposed,
                controls.clone(),
                self.state.models.clone(),
                self.resume_eq.clone(),
                &mut reserved,
            )
            .await
        {
            Ok(()) => Ok(self.state.clone()),
            Err(error) => {
                // start restores the last confirmed configuration on failure. Roll back
                // only a previously running stream; a stopped session stays stopped.
                let message = if was_running && !restoring {
                    match self
                        .start_reserved(
                            previous,
                            controls,
                            self.state.models.clone(),
                            self.resume_eq.clone(),
                            &mut reserved,
                        )
                        .await
                    {
                        Ok(()) => {
                            let message = format!(
                                "Audio settings were not applied: {error}. Previous session restored."
                            );
                            self.publish(AudioPhase::Running, Some(message.clone()));
                            return Err(message);
                        }
                        Err(restore) => format!(
                            "Audio settings were not applied: {error}. Previous session could not resume: {restore}"
                        ),
                    }
                } else {
                    format!(
                        "Audio settings were not applied: {error}. Previous configuration retained; retry Resume when the device is available."
                    )
                };
                self.publish(AudioPhase::Failed, Some(message.clone()));
                Err(message)
            }
        }
    }
    async fn request(&mut self, request: OwnerRequest<AudioCommand>) -> Reply {
        match request {
            OwnerRequest::Tempo { .. } => Err("Native playback has no linked effects".into()),

            OwnerRequest::Occurrence { .. } | OwnerRequest::Timed { .. } => {
                Err("Only Mixed presets have starting scenes".into())
            }
            OwnerRequest::Follow(command) => {
                let AudioAction::HostUtility {
                    command: utility @ oxidal_audio::tools::HostUtility::Levels { .. },
                } = &command.action
                else {
                    return Err("Only a level can follow a sound".into());
                };
                self.change
                    .admits(AudioChangeOwner::Native, false, Some(utility))?;
                self.following = true;
                let result = self.command(command, false, false).await;
                self.following = false;
                result
            }
            OwnerRequest::Action(command) => {
                let stop = matches!(&command.action, AudioAction::Stop);
                if stop
                    && (self.state.session != command.session
                        || self.state.revision != command.expected_revision)
                {
                    return Err("Audio state conflict; refresh before stopping".into());
                }
                let utility = match &command.action {
                    AudioAction::HostUtility { command } => Some(command),
                    _ => None,
                };
                let safety_stop = self
                    .change
                    .admits(AudioChangeOwner::Native, stop, utility)?;
                if safety_stop {
                    self.keep_previous_stream();
                }
                self.command(command, safety_stop, false).await
            }
            OwnerRequest::Stop { id } => {
                self.change.check_stop(AudioChangeOwner::Native, &id)?;
                self.keep_previous_stream();
                let command = AudioCommand {
                    session: self.state.session.clone(),
                    expected_revision: self.state.revision,
                    action: AudioAction::Stop,
                };
                self.command(command, true, false).await
            }
            OwnerRequest::Apply {
                id,
                action: mut command,
            } => {
                self.change
                    .check(AudioChangeOwner::Native, &id, AudioChangePhase::Restarting)?;
                if let Some(reason) = self.protect.refuse(false) {
                    return Err(reason.into());
                }
                if self.state.phase != AudioPhase::Running
                    || self.state.session != command.session
                    || self.state.revision != command.expected_revision
                {
                    return Err("The audio session changed before settings were applied".into());
                }
                self.check_trial_admission()?;
                self.flush_trial_history().await?;
                command.expected_revision = self.state.revision;
                self.persist_trial(false)?;
                self.change
                    .marker(&self.preset_dir, AudioChangeOwner::Native, &id)?;
                self.command(command, false, false).await
            }
            OwnerRequest::Restore {
                id,
                action: mut command,
            } => {
                self.change
                    .check(AudioChangeOwner::Native, &id, AudioChangePhase::Reverting)?;
                if let Err(error) = self.flush_trial_history().await {
                    self.keep_previous_stream();
                    let release = self.release().await;
                    self.publish(AudioPhase::Failed, Some(error.clone()));
                    release?;
                    return Err(error);
                }
                command.session.clone_from(&self.state.session);
                command.expected_revision = self.state.revision;
                self.command(command, true, true).await
            }
            OwnerRequest::SealRollback { id } => {
                self.persist_trial(false)?;
                self.change
                    .seal_rollback(&self.preset_dir, AudioChangeOwner::Native, &id)?;
                Ok(self.state.clone())
            }
            OwnerRequest::Commit { id } => {
                if let Some(reason) = self.protect.refuse(false) {
                    return Err(reason.into());
                }
                if self.state.phase == AudioPhase::Running
                    && self
                        .state
                        .configured
                        .as_ref()
                        .is_some_and(|settings| settings.midi.is_some())
                {
                    self.midi(oxidal_audio::lifecycle::MidiOperation::Poll)
                        .await?;
                }
                self.flush_trial_history().await?;
                let current = self
                    .state
                    .configured
                    .as_ref()
                    .ok_or("No candidate audio stream")?;
                let worker = self
                    .worker
                    .as_mut()
                    .ok_or("The candidate audio worker is gone")?;
                if self.state.phase != AudioPhase::Running
                    || worker
                        .child
                        .try_wait()
                        .map_err(|error| error.to_string())?
                        .is_some()
                {
                    return Err("The candidate audio worker is no longer running".into());
                }
                self.change
                    .check_keep(AudioChangeOwner::Native, &id, &current.stream)?;
                self.persist_trial(true)?;
                if let Err(error) = self.change.commit(&self.preset_dir, &id) {
                    self.persist_trial(false)?;
                    return Err(error);
                }
                Ok(self.state.clone())
            }
        }
    }

    async fn command(&mut self, command: AudioCommand, safety: bool, restoring: bool) -> Reply {
        if !safety
            && let Some(reason) = if self.following {
                self.protect.refuse_follow()
            } else {
                self.protect
                    .refuse(crate::protect::native(&command.action, self.state.phase))
            }
        {
            return Err(reason.into());
        }
        if command.session != self.state.session || command.expected_revision != self.state.revision
        {
            return Err("audio_state_conflict; refresh status before retrying".into());
        }
        // A player's command takes over from any automatic start.
        self.cancel_wait();
        // Drain current hardware edits before taking a snapshot or replacing its
        // owner. A periodic status sample alone can miss the last controller turn.
        if self.state.phase == AudioPhase::Running
            && self
                .state
                .configured
                .as_ref()
                .is_some_and(|s| s.midi.is_some())
            && matches!(
                &command.action,
                AudioAction::SaveCopy { .. }
                    | AudioAction::SaveVersion { .. }
                    | AudioAction::SnapshotForRig { .. }
                    | AudioAction::ReleaseForRig { .. }
                    | AudioAction::Stop
                    | AudioAction::Restart
                    | AudioAction::Reconfigure { .. }
                    | AudioAction::LoadPreset { .. }
                    | AudioAction::SetBoot { enabled: true }
            )
        {
            self.midi(oxidal_audio::lifecycle::MidiOperation::Poll)
                .await?;
        }
        if let AudioAction::ReleaseForRig { sha256 } = &command.action
            && (self.state.phase != AudioPhase::Running
                || self
                    .state
                    .rig_snapshot
                    .as_ref()
                    .is_none_or(|r| &r.sha256 != sha256)
                || command.expected_revision != self.state.revision)
        {
            return Err("The native sound changed while preparing the Oxidal rig".into());
        }
        if self.executable.is_none()
            && !matches!(command.action, AudioAction::SetBoot { enabled: false })
        {
            return Err("Experimental audio worker unavailable".into());
        }
        if self
            .state
            .authoring
            .as_ref()
            .is_some_and(|s| s.tools.measuring())
            && !matches!(
                &command.action,
                AudioAction::Stop
                    | AudioAction::Authoring {
                        action: AuthoringAction::Utility { .. }
                    }
            )
        {
            return Err("Wait for measurement or cancel it before changing sound".into());
        }
        if self
            .state
            .authoring
            .as_ref()
            .is_some_and(|s| s.gesture.is_some())
            && !matches!(
                &command.action,
                AudioAction::Stop | AudioAction::Authoring { .. }
            )
        {
            return Err("Finish the active adjustment before changing sound".into());
        }
        let recall = matches!(
            command.action,
            AudioAction::Start { .. }
                | AudioAction::LoadPreset { .. }
                | AudioAction::SaveCopy { .. }
                | AudioAction::SaveVersion { .. }
        );
        let result = match command.action {
            AudioAction::HostUtility { command } => self.host_utility(command).await,
            AudioAction::Midi { settings } => {
                if let Some(settings) = &settings {
                    settings.validate_native(&self.state.controls)?;
                }
                let previous = self
                    .state
                    .configured
                    .as_ref()
                    .and_then(|configured| configured.midi.clone());
                self.midi(oxidal_audio::lifecycle::MidiOperation::Configure {
                    settings: settings.clone(),
                })
                .await?;
                let entry = self
                    .state
                    .configured
                    .as_ref()
                    .and_then(crate::library_removal::native_reference)
                    .ok_or("Save this preset before assigning MIDI")?;
                let stored = match settings.clone() {
                    Some(settings) => self.midi_map.configure(entry, settings),
                    None => self.midi_map.disable(),
                };
                if let Err(error) = stored {
                    let _ = self
                        .midi(oxidal_audio::lifecycle::MidiOperation::Configure {
                            settings: previous,
                        })
                        .await;
                    return Err(error.to_string());
                }
                self.state
                    .configured
                    .as_mut()
                    .ok_or("Audio not configured")?
                    .midi = settings;
                self.schedule_recovery();
                self.publish(AudioPhase::Running, None);
                return Ok(self.state.clone());
            }
            AudioAction::MidiTest { message } => {
                self.midi(oxidal_audio::lifecycle::MidiOperation::Test { message })
                    .await?;
                return Ok(self.state.clone());
            }
            AudioAction::MidiLearn { on } => {
                self.midi(oxidal_audio::lifecycle::MidiOperation::Learn { on })
                    .await?;
                return Ok(self.state.clone());
            }
            AudioAction::LoadPreset { preset_id, owned } => {
                return self.load_preset(preset_id, owned, true, true).await;
            }
            AudioAction::Create { stream, name } => return self.create(stream, name).await,
            AudioAction::Authoring {
                action: AuthoringAction::Parameter { parameter, value },
            } => return self.prepare_parameter(parameter, value).await,
            AudioAction::Authoring { action } => {
                self.authoring_command(action).await?;
                self.promote_original_edit().await?;
                return Ok(self.state.clone());
            }
            // A failed export must not mark the independently running audio failed.
            AudioAction::ReplaceModel { mut assignment } => {
                if self.state.phase != AudioPhase::Running
                    || !assignment.valid()
                    || self.model_pending()
                {
                    return Err("Start audio and finish or cancel the pending model first".into());
                }
                let target = format!("block:{}:enabled", assignment.target);
                let insertion = if self.state.controls.iter().any(|c| c.target == target) {
                    self.state
                        .models
                        .iter()
                        .find(|m| m.target == assignment.target)
                        .and_then(|m| m.insertion.clone())
                } else {
                    Some(
                        self.state
                            .slots
                            .iter()
                            .find(|s| s.target == assignment.target)
                            .ok_or("Select an existing sounding block or current insertion slot")?
                            .position
                            .clone(),
                    )
                };
                if assignment.insertion.is_some() && assignment.insertion != insertion {
                    return Err("Insertion position changed; refresh the sounding chain".into());
                }
                assignment.insertion = insertion;
                return self
                    .model_command(ModelOperation::Prepare { assignment })
                    .await;
            }
            AudioAction::CancelModel { request } => {
                if self
                    .state
                    .model_change
                    .as_ref()
                    .is_none_or(|p| p.request != request)
                {
                    return Err("Model selection changed; refresh before cancelling".into());
                }
                return self.model_command(ModelOperation::Cancel).await;
            }
            AudioAction::SaveVersion { name, target } => {
                return self.save_copy(name, Some(target)).await;
            }
            AudioAction::SaveCopy { name } => return self.save_copy(name, None).await,
            AudioAction::SnapshotForRig { name } => return self.snapshot_for_rig(name).await,
            AudioAction::ResolveCopy { keep } => {
                let copy = self
                    .state
                    .copy_on_edit
                    .clone()
                    .ok_or("There is no automatic copy to resolve")?;
                if keep {
                    self.state.copy_on_edit = None;
                    self.publish(self.state.phase, None);
                } else {
                    self.load_preset(copy.source_id, false, false, false)
                        .await?;
                    self.state.copy_on_edit = None;
                    self.publish(AudioPhase::Running, None);
                }
                return Ok(self.state.clone());
            }
            AudioAction::Reconfigure { stream } => {
                return self.reconfigure(stream, restoring).await;
            }
            AudioAction::SetEq { block_id, edit } => {
                if self.state.phase != AudioPhase::Running {
                    return Err("Start audio before adjusting EQ".into());
                }
                let mut candidate = self
                    .state
                    .eq
                    .iter()
                    .find(|s| s.block_id == block_id)
                    .ok_or("Unknown EQ target")?
                    .eq
                    .clone();
                edit.apply(&mut candidate)?;
                if self.model_pending() {
                    return Err("Finish model audition before adjusting EQ".into());
                }
                self.set_eq(block_id, edit).await
            }
            AudioAction::SetControl { target, value } => {
                if self.state.phase != AudioPhase::Running {
                    return Err("Start audio before changing live controls".into());
                }
                if !self
                    .state
                    .controls
                    .iter()
                    .any(|p| p.target == target && p.accepts(value))
                {
                    return Err("Unknown, staged or invalid live control".into());
                }
                if self.model_pending() {
                    self.model_command(ModelOperation::Cancel).await?;
                }
                self.set_control(target, value).await
            }
            AudioAction::Start { settings } => {
                // Reject invalid requests without disturbing a stream already running.
                settings.validate()?;
                if self.worker.is_some() {
                    return Err(
                        "Audio already owns the device; stop before applying changes".into(),
                    );
                }
                self.state.copy_on_edit = None;
                self.start(settings, None, vec![], None).await
            }
            AudioAction::Resume => {
                let settings = self
                    .state
                    .configured
                    .clone()
                    .ok_or("No previous audio configuration")?;
                if self.worker.is_some() {
                    return Err("Audio is already running".into());
                }
                self.start(
                    settings,
                    self.resume_controls.clone(),
                    self.state.models.clone(),
                    self.resume_eq.clone(),
                )
                .await
            }
            AudioAction::Stop | AudioAction::ReleaseForRig { .. } => {
                self.checkpoint();
                self.publish(AudioPhase::Stopping, None);
                match self.release().await {
                    Ok(()) => {
                        self.publish(AudioPhase::Stopped, None);
                        Ok(())
                    }
                    Err(e) => Err(e),
                }
            }
            AudioAction::SetBoot { enabled } => {
                if enabled {
                    if self.state.phase != AudioPhase::Running || self.model_pending() {
                        return Err("Start audio and finish pending model changes before enabling boot playback".into());
                    }
                    self.boot.set(Choice::Native {
                        settings: self
                            .state
                            .configured
                            .clone()
                            .ok_or("No audio configuration")?,
                        controls: self.resume_controls.clone(),
                        models: self.state.models.clone(),
                        eq: self.resume_eq.clone(),
                    })?;
                } else {
                    self.boot.clear(Role::Native)?;
                }
                self.state.start_on_boot = self.boot.enabled(Role::Native);
                self.publish(self.state.phase, self.state.error.clone());
                Ok(())
            }
            AudioAction::Restart => {
                let settings = self
                    .state
                    .configured
                    .clone()
                    .ok_or("No previous audio configuration")?;
                self.publish(AudioPhase::Stopping, None);
                match self.release().await {
                    Ok(()) => {
                        self.start(
                            settings,
                            self.resume_controls.clone(),
                            self.state.models.clone(),
                            self.resume_eq.clone(),
                        )
                        .await
                    }
                    Err(e) => Err(e),
                }
            }
        };
        if let Err(error) = result {
            self.publish(AudioPhase::Failed, Some(error.clone()));
            return Err(error);
        }
        self.promote_original_edit().await?;
        if recall
            && self.state.phase == AudioPhase::Running
            && !self.model_pending()
            && let Some(settings) = self.state.configured.clone()
            && !settings.draft
        {
            // Last played (7.25): an explicit, confirmed recall becomes the startup sound.
            let _ = self.boot.follow(Choice::Native {
                settings,
                controls: self.resume_controls.clone(),
                models: self.state.models.clone(),
                eq: self.resume_eq.clone(),
            });
            self.state.start_on_boot = self.boot.enabled(Role::Native);
        }
        Ok(self.state.clone())
    }
    fn wait_for_device(&mut self, start: NativeStart) {
        let missing = !crate::device_wait::present(&start.0.stream.output.endpoint);
        let stream = start.0.stream.clone();
        self.wait = Some(crate::device_wait::Wait::new(start, &stream, missing));
        self.state.waiting_for_device = missing;
    }
    fn cancel_wait(&mut self) {
        self.wait = None;
        self.state.waiting_for_device = false;
    }
    /// Starts the waiting session once its interface is listed again.
    async fn retry_device(&mut self) {
        if self.worker.is_some() {
            if self.wait.is_some() {
                self.cancel_wait();
            }
            return;
        }
        let Some(wait) = self.wait.as_mut() else {
            return;
        };
        let due = wait.due(std::time::Instant::now(), crate::device_wait::present);
        let missing = wait.missing;
        if missing != self.state.waiting_for_device {
            self.state.waiting_for_device = missing;
            self.publish(self.state.phase, self.state.error.clone());
        }
        let Some((settings, controls, models, eq)) = due else {
            return;
        };
        self.state.waiting_for_device = false;
        if let Err(error) = self.start(settings, controls, models, eq).await {
            self.publish(AudioPhase::Failed, Some(error));
        } else {
            self.cancel_wait();
        }
    }
    fn check_exit(&mut self) {
        if let Some(worker) = self.worker.as_mut() {
            match worker.child.try_wait() {
                Ok(Some(status)) => {
                    self.worker = None;
                    if self.state.phase == AudioPhase::Running
                        && let Some(settings) = self.state.configured.clone()
                    {
                        self.wait_for_device((
                            settings,
                            self.resume_controls.clone(),
                            self.state.models.clone(),
                            self.resume_eq.clone(),
                        ));
                    }
                    self.publish(
                        AudioPhase::Failed,
                        Some(format!(
                            "Audio worker exited ({status}); authoring is still available"
                        )),
                    );
                }
                Err(e) => self.publish(
                    AudioPhase::Failed,
                    Some(format!("Audio worker status unknown: {e}")),
                ),
                Ok(None) => (),
            }
        }
    }
}
impl Playback {
    pub fn new(
        config: &Config,
        policy: Arc<Policy>,
        protect: Arc<crate::protect::Protect>,
        levels: Arc<crate::levels::Levels>,
        context: OwnerContext,
        midi_map: Arc<oxidal_presets::MidiMapStore>,
        midi_events: mpsc::Sender<crate::midi_recall::Event>,
    ) -> Result<Self, String> {
        let OwnerContext {
            library_access,
            change,
            protect: _,
        } = context;

        if let Some(path) = &config.audio_worker
            && (!path.is_absolute() || !path.is_file())
        {
            return Err("Audio worker must be a configured absolute executable".into());
        }
        let boot = policy.snapshot();
        let recovery = Recovery::read(&config.preset_dir.join("last-audio-session.json"));
        let recovery_error = recovery.as_ref().err().cloned();
        let recovery = recovery.ok().flatten();
        let initial = AudioState {
            midi: Default::default(),
            boot_error: policy.error(),
            session: format!(
                "audio-{}-{}",
                std::process::id(),
                std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .map_err(|e| e.to_string())?
                    .as_nanos()
            ),
            revision: 0,
            controls: vec![],
            eq: vec![],
            modified: false,
            preset_name: None,
            saved_copy: None,
            rig_snapshot: None,
            copy_on_edit: None,
            models: recovery
                .as_ref()
                .map(|r| r.models.clone())
                .unwrap_or_default(),
            model_change: None,
            authoring: None,
            slots: vec![],
            phase: if config.audio_worker.is_some() {
                AudioPhase::Stopped
            } else {
                AudioPhase::Unavailable
            },
            configured: recovery.as_ref().map(|r| r.settings.clone()),
            error: recovery_error.clone(),
            device_owned: false,
            experimental: true,
            start_on_boot: policy.enabled(Role::Native),
            waiting_for_device: false,
        };
        let (updates, state) = watch::channel(initial.clone());
        let (meters, meter_state) = watch::channel(None);
        let (commands, mut receiver) = mpsc::channel::<OwnerMessage<AudioCommand, AudioState>>(1);
        let (forget, mut forgotten) = mpsc::channel::<crate::library_removal::Forget>(1);
        let (protection, mut protection_updates) = mpsc::channel::<crate::protect::Update>(1);
        let mut owner = Owner {
            change: change.clone(),
            protect,
            following: false,
            last_tool_poll: std::time::Instant::now(),
            levels,
            midi_map,
            midi_events,
            boot: policy.clone(),
            worker: None,
            executable: config.audio_worker.clone(),
            media_dir: config.media_dir.clone(),
            preset_dir: config.preset_dir.clone(),
            state: initial,
            resume_eq: recovery.as_ref().and_then(|r| r.eq.clone()),
            resume_controls: recovery.and_then(|r| r.controls),
            wait: None,
            recovery_due: None,
            recovery_error,
            updates,
            meters,
        };
        let mut shutdown = config.shutdown.clone();
        let (done, finished) = watch::channel(false);
        let owner_access = library_access.clone();
        let boot_access = owner_access
            .clone()
            .try_read_owned()
            .map_err(|_| "Library operation in progress during startup")?;
        tokio::spawn(async move {
            match boot {
                Ok(Some(Choice::Native {
                    settings,
                    controls,
                    models,
                    eq,
                })) if owner.executable.is_some() => {
                    let start = (
                        settings.clone(),
                        controls.clone(),
                        models.clone(),
                        eq.clone(),
                    );
                    if let Err(error) = owner.start(settings, controls, models, eq).await {
                        owner.wait_for_device(start);
                        if !owner.state.waiting_for_device {
                            owner.publish(AudioPhase::Failed, Some(error));
                        } else {
                            // Not a fault: the interface is not connected yet.
                            owner.publish(AudioPhase::Stopped, None);
                        }
                    }
                }
                // A corrupt preference is reported separately; audio was never started.
                _ => (),
            }
            drop(boot_access);
            let mut interval = tokio::time::interval(Duration::from_millis(100));
            loop {
                tokio::select! {
                    biased;
                    _ = async { match shutdown.as_mut() { Some(s) => { if !*s.borrow() { let _ = s.changed().await; } }, None => std::future::pending::<()>().await } } => break,
                    request = forgotten.recv() => match request { Some((entry, reply)) => { let _ = reply.send(owner.forget(&entry)); }, None => break },
                    update = protection_updates.recv() => match update { Some((on, reply)) => { let _ = reply.send(owner.set_protect(on).await); }, None => break },
                    item = receiver.recv() => match item {
                        Some((command, response, _access)) => { let _ = response.send(owner.request(command).await); },
                        None => break,
                    },
                    _ = interval.tick() => {
                        let Ok(_access) = owner_access.clone().try_read_owned() else { continue; };
                        owner.check_exit();
                        if !owner.change.active() { owner.retry_device().await; }
                        owner.advance_model().await;
                        owner.poll_tools().await;
                        owner.poll_midi().await;
                        if owner.recovery_due.is_some_and(|due| due <= std::time::Instant::now()) {
                            owner.checkpoint();
                        }
                    },
                }
            }
            drop(receiver);
            drop(forgotten);
            let _shutdown_access = owner_access.clone().read_owned().await;
            owner.checkpoint();
            // Retain the permit if the OS has not reaped a failed/stuck worker yet.
            while owner.worker.is_some() {
                if owner.release().await.is_err() {
                    tokio::time::sleep(Duration::from_secs(1)).await;
                }
            }
            done.send_replace(true);
        });
        Ok(Self {
            change,
            boot: policy,
            library_access,
            forget,
            protection,
            commands,
            state,
            finished,
            meters: meter_state,
        })
    }
    pub fn telemetry(&self) -> Option<(oxidal_audio::meter::Snapshot, std::time::Instant)> {
        *self.meters.borrow()
    }
    /// Called under exclusive library access: no concurrent start or control can race the lock.
    pub async fn set_protect(&self, on: bool) -> Result<(), String> {
        let (reply, receipt) = oneshot::channel();
        self.protection
            .send((on, reply))
            .await
            .map_err(|_| "Playback owner stopped")?;
        receipt.await.map_err(|_| "Playback owner stopped")?
    }
    pub async fn forget(&self, entry: oxidal_presets::LibraryReference) -> Result<(), String> {
        let (reply, receipt) = oneshot::channel();
        self.forget
            .send((entry, reply))
            .await
            .map_err(|_| "Playback owner stopped".to_owned())?;
        receipt
            .await
            .map_err(|_| "Playback owner stopped".to_owned())?
    }
    pub(super) fn subscribe(&self) -> watch::Receiver<AudioState> {
        self.state.clone()
    }
    pub fn snapshot(&self) -> AudioState {
        let mut state = self.state.borrow().clone();
        state.boot_error = self.boot.error();
        state.start_on_boot = self.boot.enabled(Role::Native);
        state
    }
    /// The level that belongs to a sound, on either side of its change.
    pub(crate) async fn follow_level(&self, command: AudioCommand) -> Reply {
        let access = self.library_access.clone().read_owned().await;
        self.send(OwnerRequest::Follow(command), Some(access)).await
    }

    pub(crate) async fn dispatch(&self, command: AudioCommand) -> Reply {
        let access = if matches!(command.action, AudioAction::Stop)
            && self.change.allows_stop(AudioChangeOwner::Native)
        {
            None
        } else {
            Some(self.library_access.clone().read_owned().await)
        };
        self.send(OwnerRequest::Action(command), access).await
    }

    pub(super) async fn dispatch_change(&self, request: OwnerRequest<AudioCommand>) -> Reply {
        // A timed rollback never waits behind an unrelated Library download.
        let access = match request {
            OwnerRequest::Restore { .. }
            | OwnerRequest::SealRollback { .. }
            | OwnerRequest::Stop { .. } => None,
            _ => Some(
                self.library_access
                    .clone()
                    .try_read_owned()
                    .map_err(|_| "A Library operation is in progress")?,
            ),
        };
        self.send(request, access).await
    }

    async fn send(
        &self,
        request: OwnerRequest<AudioCommand>,
        access: Option<tokio::sync::OwnedRwLockReadGuard<()>>,
    ) -> Reply {
        let (response, received) = oneshot::channel();
        let message = (request, response, access);
        crate::audio_change::enqueue(&self.commands, message).await?;
        let mut state = received.await.map_err(|_| "Audio owner stopped")??;
        state.start_on_boot = self.boot.enabled(Role::Native);
        Ok(state)
    }
}
pub(super) async fn state(State(shared): State<Arc<Shared>>) -> Json<AudioState> {
    Json(shared.playback.snapshot())
}

pub(super) async fn command(
    State(shared): State<Arc<Shared>>,
    body: Result<Json<AudioCommand>, JsonRejection>,
) -> Response {
    let Ok(Json(command)) = body else {
        return failure(StatusCode::BAD_REQUEST, "invalid_audio_command");
    };
    if matches!(command.action, AudioAction::ReleaseForRig { .. }) {
        return failure(StatusCode::BAD_REQUEST, "Use the working rig handoff");
    }
    let snapshot = matches!(command.action, AudioAction::SnapshotForRig { .. });
    let safety_stop = matches!(command.action, AudioAction::Stop)
        && shared.audio_change.allows_stop(AudioChangeOwner::Native);
    if !safety_stop
        && let Some(reason) = shared.protect.refuse(crate::protect::native(
            &command.action,
            shared.playback.snapshot().phase,
        ))
    {
        return crate::protect::locked(reason);
    }
    let result = shared.playback.dispatch(command).await;
    if snapshot {
        return match result {
            Ok(state) => Json(state).into_response(),
            Err(error) => failure(StatusCode::CONFLICT, &error),
        };
    }
    if result.is_ok() {
        // A preset or scene change brings its own boost.
        crate::boosts::follow(&shared).await;
    }
    match result {
        // Applying a boost advances the revision: answer with the state after it.
        Ok(_) => Json(shared.playback.snapshot()).into_response(),
        Err(error) => failure(StatusCode::CONFLICT, &error),
    }
}
