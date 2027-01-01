// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Actor-owned mixed worker. Accepted operations outlive the requesting HTTP connection.
use crate::audio_boot::{Choice, Policy, Role};
use crate::audio_change::{
    AudioChangeOwner, AudioChangePhase, Change, OwnerContext, OwnerMessage, OwnerRequest,
};
use crate::{Config, Shared, background_save::Saver, failure, rig_recovery::Recovery};
use axum::{
    Json,
    extract::{State, rejection::JsonRejection},
    http::StatusCode,
    response::{IntoResponse, Response},
};
use oxidal_audio::lifecycle::AudioPhase;
use oxidal_engine::protocol::*;
use std::{
    path::PathBuf,
    process::Stdio,
    sync::Arc,
    time::{Duration, Instant},
};
use tokio::{
    io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader},
    process::{Child, ChildStdin, ChildStdout},
    sync::{mpsc, oneshot, watch},
};
type Reply = Result<RigAudioState, String>;
#[derive(Debug)]
pub(super) struct RigPlayback {
    pub(super) morphs: Arc<crate::morph::Store>,
    recovery_saver: Arc<Saver<Recovery>>,
    boot: Arc<Policy>,
    change: Arc<Change>,
    library_access: Arc<tokio::sync::RwLock<()>>,
    forget: mpsc::Sender<crate::library_removal::Forget>,
    protection: mpsc::Sender<crate::protect::Update>,
    pub(super) finished: watch::Receiver<bool>,
    commands: mpsc::Sender<OwnerMessage<RigAudioCommand, RigAudioState>>,
    state: watch::Receiver<RigAudioState>,
    loading: watch::Receiver<crate::bank_loading::BankLoading>,
    executable: Option<PathBuf>,
    preset_dir: PathBuf,
}
pub(super) struct MidiOutputs {
    pub events: mpsc::Sender<crate::midi_recall::Event>,
    pub action: watch::Sender<crate::midi_recall::MidiAction>,
}
struct Worker {
    arm_scenes: bool,
    child: Child,
    input: Option<ChildStdin>,
    output: Option<BufReader<ChildStdout>>,
    preparing: Option<Preparing>,
    _permit: tokio::sync::SemaphorePermit<'static>,
}
type ReadyPipes = (ChildStdin, BufReader<ChildStdout>, WorkerReply);
struct Preparing {
    task: tokio::task::JoinHandle<Result<ReadyPipes, WorkerFailure>>,
    starting_scene: Option<String>,
    load: Load,
}
/// What a start means for the loading progress that players see.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Load {
    New,
    /// The previous rig again, after a change that did not load.
    Restore,
    /// The active rig of a bank that failed: the bank still counts as failed.
    Alone,
}
impl Worker {
    async fn read(&mut self) -> Result<WorkerReply, String> {
        read_reply(self.output.as_mut().ok_or("Mixed worker is preparing")?).await
    }
    async fn write<T: serde::Serialize>(&mut self, value: &T) -> Result<(), String> {
        self.input
            .as_mut()
            .ok_or("Mixed worker stopped")?
            .write_all(&encode(value)?)
            .await
            .map_err(|e| e.to_string())
    }
    async fn fade_output_to_silence(&mut self) -> Result<(), String> {
        self.write(&WorkerRequest::HostUtility {
            command: oxidal_audio::tools::HostUtility::OutputMute { enabled: true },
        })
        .await?;
        let reply = tokio::time::timeout(Duration::from_millis(250), self.read())
            .await
            .map_err(|_| "Mixed output fade timed out".to_owned())??;
        if let Some(error) = reply.error {
            return Err(error);
        }
        // HostSignal's 10 ms one-pole glide is below -69 dB after 80 ms.
        // Leave the device playing during that interval so its final held
        // sample is effectively zero before EOF closes ALSA.
        tokio::time::sleep(Duration::from_millis(80)).await;
        Ok(())
    }
}
async fn read_frame(
    output: &mut (impl tokio::io::AsyncBufRead + Unpin),
) -> Result<Vec<u8>, String> {
    let mut bytes = Vec::new();
    output
        .take((REPLY_LIMIT + 1) as u64)
        .read_until(b'\n', &mut bytes)
        .await
        .map_err(|e| e.to_string())?;
    if bytes.len() > REPLY_LIMIT || bytes.last() != Some(&b'\n') {
        return Err("Invalid mixed worker reply".into());
    }
    Ok(bytes)
}
/// While `playing` stands in for a bank that did not load, its latest settings
/// belong in that bank. Any other configuration is already whole.
fn with_failed_bank(bank: Option<&StartRig>, playing: StartRig) -> StartRig {
    match bank {
        Some(bank) if playing.prepared.is_empty() && playing.revision == bank.revision => {
            StartRig {
                active_position: bank.active_position,
                prepared: bank.prepared.clone(),
                ..playing
            }
        }
        _ => playing,
    }
}
async fn read_reply(output: &mut BufReader<ChildStdout>) -> Result<WorkerReply, String> {
    decode_worker_reply(&read_frame(output).await?)
}

// A full bank can take longer than one minute on the Pi. Only a completed
// resident earns more time. Neither partial lines nor repeated counts do.
const STARTUP_STALL: Duration = Duration::from_secs(60);
const BANK_LIMIT: Duration = Duration::from_secs(120);
const STARTING_ALONE: &str = "Starting only the active preset.";
async fn start_worker(
    input: &mut (impl tokio::io::AsyncWrite + Unpin),
    output: &mut (impl tokio::io::AsyncBufRead + Unpin),
    bytes: &[u8],
    residents: usize,
    prepared: impl Fn(usize),
) -> Result<WorkerReply, WorkerFailure> {
    use tokio::time::{Instant, timeout_at};
    let failed = |failure: String| WorkerFailure {
        failure,
        preset: None,
    };
    let start = Instant::now();
    let mut deadline = start + STARTUP_STALL;
    let timeout = |_| failed("Mixed startup timed out".into());
    timeout_at(deadline, input.write_all(bytes))
        .await
        .map_err(timeout)?
        .map_err(|e| failed(e.to_string()))?;
    for count in 1..=residents {
        let frame = timeout_at(deadline, read_frame(output))
            .await
            .map_err(timeout)?
            .map_err(failed)?;
        if residents == 1 || frame != bank_progress(count).as_bytes() {
            return decode_worker_start(&frame);
        }
        prepared(count);
        deadline = (Instant::now() + STARTUP_STALL).min(start + BANK_LIMIT);
    }
    decode_worker_start(
        &timeout_at(deadline, read_frame(output))
            .await
            .map_err(timeout)?
            .map_err(failed)?,
    )
}
/// Bank order, with the active rig in its own place.
/// Why a save was refused, in the save worker's own words where it gave them.
async fn refused_save(output: Option<impl tokio::io::AsyncRead + Unpin>) -> String {
    let mut said = Vec::new();
    if let Some(output) = output {
        let mut output = output.take(4096);
        let read = output.read_to_end(&mut said);
        let _ = tokio::time::timeout(Duration::from_secs(2), read).await;
    }
    let reason = serde_json::from_slice::<serde_json::Value>(&said)
        .ok()
        .and_then(|said| Some(said["error"].as_str()?.trim_end_matches('.').to_owned()))
        .filter(|reason| !reason.trim().is_empty());
    reason.map_or_else(
        || "The preset was not saved. What you hear has not changed.".into(),
        |reason| format!("The preset was not saved: {reason}. What you hear has not changed."),
    )
}
fn load_order(settings: &StartRig) -> Vec<String> {
    let mut order: Vec<_> = settings
        .prepared
        .iter()
        .map(|rig| rig.revision.clone())
        .collect();
    order.insert(
        settings.active_position.min(order.len()),
        settings.revision.clone(),
    );
    order
}
fn encode<T: serde::Serialize>(value: &T) -> Result<Vec<u8>, String> {
    let mut bytes = serde_json::to_vec(value).map_err(|e| e.to_string())?;
    if bytes.len() >= REQUEST_LIMIT {
        return Err("Mixed command exceeds byte limit".into());
    }
    bytes.push(b'\n');
    Ok(bytes)
}
struct Export {
    child: Child,
    started: Instant,
    name: String,
    source: String,
    /// Mark the saved copy as an unsaved working copy of `source`.
    working: bool,
}
struct Owner {
    /// The next sound change waits for this moment in the song.
    timed: Option<oxidal_engine::protocol::SongTime>,
    morphs: Arc<crate::morph::Store>,
    morph_sent: Option<(String, u64, u64)>,
    change: Arc<Change>,
    protect: Arc<crate::protect::Protect>,
    /// Set while the level that belongs to a sound follows it.
    following: bool,
    levels: Arc<crate::levels::Levels>,
    midi_map: Arc<oxidal_presets::MidiMapStore>,
    midi: MidiOutputs,
    boot: Arc<Policy>,
    executable: Option<PathBuf>,
    /// Passed to workers so they read renders from the daemon's media store.
    media_dir: Option<PathBuf>,
    root: PathBuf,
    runtime: PathBuf,
    worker: Option<Worker>,
    export: Option<Export>,
    /// What the last save kept, to tell when newer changes are not in it.
    saved: Option<oxidal_engine::protocol::Recall>,
    rollback: Option<StartRig>,
    restored_error: Option<String>,
    /// The whole bank, kept while its active rig plays alone because the bank
    /// did not load. Recovery, startup and Restart still use all of it.
    failed_bank: Option<StartRig>,
    recovery_path: PathBuf,
    confirmed: Option<StartRig>,
    follow_preparation: Option<String>,
    recovery_due: Option<Instant>,
    recovery_saver: Arc<Saver<Recovery>>,
    recovery_saving: bool,
    resume: Option<crate::device_wait::Wait<(StartRig, Option<String>)>>,
    state: RigAudioState,
    updates: watch::Sender<RigAudioState>,
    loading: crate::bank_loading::Progress,
}
impl Owner {
    async fn set_protect(&mut self, on: bool) -> Result<(), String> {
        if self.worker.is_none() {
            return Ok(());
        }
        if self.state.phase != AudioPhase::Running {
            return Err("Wait for audio preparation before changing Protect".into());
        }
        let reply = match self.exchange(&WorkerRequest::Protect { on }).await {
            Ok(reply) => reply,
            Err(error) => return Err(self.fault(error).await),
        };
        let error = reply.error.clone();
        if let Err(error) = self.readback(reply) {
            return Err(self.fault(error).await);
        }
        if let Some(error) = error {
            return Err(self.fault(error).await);
        }
        Ok(())
    }

    fn forward_midi(&self, previous_events: u64) {
        let Some(control) = &self.state.control else {
            return;
        };
        for seen in control.midi.unseen(previous_events) {
            let message = seen.message;
            let local_program = matches!(message, oxidal_audio::midi::Message::Program { .. })
                && self
                    .state
                    .configured
                    .as_ref()
                    .and_then(|configured| configured.midi.as_ref())
                    .is_some_and(|settings| {
                        settings.for_source(seen.source).scene(message).is_some()
                    });
            let _ = self.midi.events.try_send(crate::midi_recall::Event {
                origin: self.state.configured.as_ref().and_then(|p| {
                    crate::switch_layout::Origin::from_settings(
                        oxidal_presets::LibraryKind::Rig,
                        &control.source_revision,
                        &control.session,
                        p.midi.as_ref(),
                        &seen,
                    )
                }),
                message,
                local_program,
                source: seen.source,
                received_ms: seen.received_ms,
            });
        }
    }

    fn forget(&mut self, entry: &oxidal_presets::LibraryReference) -> Result<(), String> {
        if entry.kind != oxidal_presets::LibraryKind::Rig {
            return Ok(());
        }
        if self
            .state
            .configured
            .as_ref()
            .is_some_and(|s| s.revision == entry.id)
        {
            if self.worker.is_some() || self.export.is_some() {
                return Err("Preset is still in use".into());
            }
            self.state.configured = None;
            self.state.control = None;
            self.state.telemetry = None;
            self.state.save = None;
            self.state.recovery_error = None;
            self.confirmed = None;
            self.rollback = None;
            self.restored_error = None;
            self.failed_bank = None;
            self.recovery_due = None;
            self.phase(AudioPhase::Stopped, None);
        } else if self
            .state
            .save
            .as_ref()
            .and_then(|s| s.saved_revision.as_deref())
            == Some(&entry.id)
        {
            self.state.save = None;
            self.state.revision += 1;
            self.publish();
        }
        Ok(())
    }
    fn model_pending(&self) -> bool {
        self.state
            .control
            .as_ref()
            .and_then(|c| c.model_change.as_ref())
            .is_some_and(|m| m.progress.phase.pending())
    }
    fn schedule_recovery(&mut self) {
        // Continuous touch gestures still checkpoint every two seconds.
        self.recovery_due
            .get_or_insert_with(|| Instant::now() + Duration::from_secs(2));
    }
    fn checkpoint(&mut self) {
        if self.recovery_due.is_none() {
            return;
        }
        if self.confirmed.is_none() {
            return;
        }
        // A checkpoint must not hold up the next sound change.
        match self.recovery(false) {
            Ok(recovery) => {
                self.recovery_saver.put(recovery);
                self.recovery_due = None;
                self.recovery_saving = true;
            }
            Err(error) => self.recovery_result(Err(error)),
        }
    }
    fn recovery_result(&mut self, result: Result<(), String>) {
        match result {
            Ok(()) => {
                if self.state.recovery_error.take().is_some() {
                    self.publish();
                }
            }
            Err(error) => {
                self.recovery_due = Some(Instant::now() + Duration::from_secs(5));
                self.state.recovery_error = Some(format!(
                    "Mixed session recovery could not be saved: {error}. Current session remains in memory."
                ));
                // Persistence does not change command authority or stop PCM.
                self.publish();
            }
        }
    }
    /// A stop is normally confirmed with the session already on the card, but a
    /// slow card must not hold up the next preset for longer than this.
    async fn finish_recovery(&mut self) {
        let end = Instant::now() + Duration::from_secs(1);
        while self.recovery_saving {
            if let Some(result) = self.recovery_saver.finished() {
                self.recovery_saving = false;
                self.recovery_result(result);
            } else if Instant::now() >= end {
                return;
            } else {
                tokio::time::sleep(Duration::from_millis(5)).await;
            }
        }
    }
    fn recovery(&self, candidate: bool) -> Result<Recovery, String> {
        let mut settings = self.confirmed.clone().ok_or("No Mixed audio recovery")?;
        if !candidate {
            self.change
                .previous(AudioChangeOwner::Mixed, &mut settings.stream);
        }
        Ok(Recovery::new(settings))
    }
    /// An audio settings trial goes on only once its way back is on the card.
    fn persist_trial(&self, candidate: bool) -> Result<(), String> {
        let recovery = self.recovery(candidate)?;
        let _ = self.recovery_saver.settle();
        recovery.write(&self.recovery_path)
    }

    fn keep_previous_stream(&mut self) {
        for settings in [&mut self.state.configured, &mut self.confirmed]
            .into_iter()
            .flatten()
        {
            self.change
                .previous(AudioChangeOwner::Mixed, &mut settings.stream);
        }
    }

    async fn flush_trial_history(&mut self) -> Result<(), String> {
        if self.state.phase == AudioPhase::Running
            && self
                .state
                .control
                .as_ref()
                .is_some_and(|state| !state.authoring.is_empty())
        {
            let reply = self.exchange(&WorkerRequest::SettleAuthoring).await?;
            if let Some(error) = reply.error.clone() {
                return Err(error);
            }
            self.readback(reply)?;
        }
        Ok(())
    }

    fn check_trial_admission(&self) -> Result<(), String> {
        if self.model_pending()
            || self.export.is_some()
            || self.state.control.as_ref().is_some_and(|control| {
                control
                    .authoring
                    .iter()
                    .any(|part| part.status.gesture.is_some() || part.status.tools.measuring())
            })
        {
            return Err(
                "Finish the current Mixed edit or Save before changing audio settings".into(),
            );
        }
        Ok(())
    }

    fn publish(&mut self) {
        self.state.device_owned = self.worker.is_some();
        if let Some(save) = &mut self.state.save {
            save.holds_playing = save.saved_revision.is_some()
                && !save.working
                && save.copy_id.is_none()
                && self
                    .state
                    .control
                    .as_ref()
                    .zip(self.saved.as_ref())
                    .is_some_and(|(now, saved)| {
                        now.session == save.source_session && now.saved_in(saved)
                    });
        }
        self.updates.send_replace(self.state.clone());
    }
    fn changed(&mut self) {
        self.state.revision += 1;
        self.publish();
    }
    fn phase(&mut self, phase: AudioPhase, error: Option<String>) {
        self.state.phase = phase;
        self.state.error = error;
        self.changed();
    }
    fn readback(&mut self, reply: WorkerReply) -> Result<(), String> {
        let settings = self
            .state
            .configured
            .as_mut()
            .ok_or("Missing mixed configuration")?;
        if !reply.control.valid_model_state()
            || !reply.control.valid_branch_sleep_state()
            || !reply.control.valid_stomp_state()
            || reply.control.source_revision != settings.revision
            || reply.processed_frames < self.state.processed_frames
            || self.state.control.as_ref().is_some_and(|old| {
                old.session != reply.control.session || old.revision > reply.control.revision
            })
            || reply.control.controls.iter().any(|c| !c.accepts(c.value))
            || reply
                .control
                .eq
                .iter()
                .any(|e| !oxidal_audio::eq::valid_snapshot(&e.blocks))
        {
            return Err("Mixed worker returned inconsistent readback".into());
        }
        let changed = self
            .state
            .control
            .as_ref()
            .is_none_or(|old| old.revision != reply.control.revision);
        // A scene can finish on a later status poll, including a MIDI recall
        // handled inside the worker. Ignore intermediate fades and first readback.
        let scene_changed = self.state.phase == AudioPhase::Running
            && !reply.control.scene_transitioning
            && reply.control.scene.is_some()
            && reply.error.is_none()
            && self.state.control.as_ref().is_some_and(|previous| {
                previous.scene_transitioning || previous.scene != reply.control.scene
            });
        settings.recall = Some(reply.control.recall());
        let playing = settings.clone();
        if changed {
            self.state.revision += 1;
            // Only a successful worker readback may replace durable recovery.
            // A starting/cancelled/failed candidate is never checkpointed.
            self.confirmed = Some(with_failed_bank(self.failed_bank.as_ref(), playing));
            self.schedule_recovery();
        }
        self.state.control = Some(reply.control);
        self.state.telemetry = Some(reply.telemetry);
        self.state.processed_frames = reply.processed_frames;
        if scene_changed {
            self.follow_confirmed(true);
        }
        self.publish();
        Ok(())
    }
    async fn release(&mut self) -> Result<(), String> {
        drop(self.release_reserved().await?);
        Ok(())
    }
    async fn release_reserved(
        &mut self,
    ) -> Result<Option<tokio::sync::SemaphorePermit<'static>>, String> {
        self.follow_preparation = None;
        let Some(worker) = self.worker.as_mut() else {
            return Ok(None);
        };
        if let Some(preparing) = worker.preparing.take() {
            // Drop startup pipes and prevent a late reply from reviving a stopped
            // session. The device permit stays with the child until it is reaped.
            preparing.task.abort();
            let _ = preparing.task.await;
        } else {
            // A full preset/configuration replacement closes and reopens ALSA.
            // Fade the old worker before EOF; the new stream independently
            // fades in. Failure remains best-effort because a broken worker
            // must still be reaped so the audio device can be recovered.
            let _ = worker.fade_output_to_silence().await;
        }
        worker.input.take();
        if !matches!(
            tokio::time::timeout(Duration::from_secs(2), worker.child.wait()).await,
            Ok(Ok(_))
        ) {
            worker.child.start_kill().map_err(|e| e.to_string())?;
            tokio::time::timeout(Duration::from_secs(2), worker.child.wait())
                .await
                .map_err(|_| "Mixed worker not reaped; device remains owned")?
                .map_err(|e| e.to_string())?;
        }
        Ok(self.worker.take().map(|worker| worker._permit))
    }
    async fn fault(&mut self, error: String) -> String {
        self.release_after_fault(error, true).await
    }
    async fn release_after_fault(&mut self, error: String, watch_reconnect: bool) -> String {
        if self.state.phase == AudioPhase::Running {
            // It had loaded and then stopped working, which is not a failed load.
            self.loading.idle();
        } else {
            self.loading.failed_if_preparing(&error);
        }
        if watch_reconnect
            && self.state.phase == AudioPhase::Running
            && self.confirmed.is_some()
            && self.resume.is_none()
        {
            // A device that returns (for example a replugged USB interface)
            // restarts the last confirmed session without a manual Start. A
            // worker/DSP failure while the interface is still present stays
            // stopped; retrying it here would loop through Start and Failed.
            if let Some(confirmed) = self.confirmed.clone() {
                let missing = !crate::device_wait::present(&confirmed.stream.output.endpoint);
                let stream = confirmed.stream.clone();
                self.resume = Some(crate::device_wait::Wait::after_fault(
                    (confirmed, None),
                    &stream,
                    missing,
                ));
                self.state.waiting_for_device = missing;
            }
        }
        let error = match self.release().await {
            Ok(()) => error,
            Err(e) => format!("{error}; {e}"),
        };
        if let Some(confirmed) = &self.confirmed {
            self.state.configured = Some(confirmed.clone());
        }
        self.phase(AudioPhase::Failed, Some(error.clone()));
        error
    }
    async fn exchange(&mut self, request: &WorkerRequest) -> Result<WorkerReply, String> {
        let timed = matches!(
            request,
            WorkerRequest::Switch { .. }
                | WorkerRequest::RecallSwitch { .. }
                | WorkerRequest::Scene { .. }
                | WorkerRequest::Morph { .. }
                | WorkerRequest::HostUtility { .. }
        )
        .then(|| self.timed.take())
        .flatten()
        .map(|song| WorkerRequest::At {
            song,
            request: Box::new(request.clone()),
        });
        let request = timed.as_ref().unwrap_or(request);
        let worker = self.worker.as_mut().ok_or("Mixed audio is not running")?;
        tokio::time::timeout(
            Duration::from_secs(if matches!(request, WorkerRequest::Authoring { .. }) {
                25
            } else {
                3
            }),
            async {
                worker.write(request).await?;
                worker.read().await
            },
        )
        .await
        .map_err(|_| "Mixed worker response timed out".to_owned())?
    }
    async fn start_reserved(
        &mut self,
        settings: StartRig,
        reserved: Option<tokio::sync::SemaphorePermit<'static>>,
    ) -> Result<(), String> {
        self.start_with_scene(settings, reserved, None).await
    }

    async fn start_with_scene(
        &mut self,
        settings: StartRig,
        reserved: Option<tokio::sync::SemaphorePermit<'static>>,
        starting_scene: Option<String>,
    ) -> Result<(), String> {
        self.start_load(settings, reserved, starting_scene, Load::New)
            .await
    }

    async fn start_load(
        &mut self,
        mut settings: StartRig,
        reserved: Option<tokio::sync::SemaphorePermit<'static>>,
        starting_scene: Option<String>,
        load: Load,
    ) -> Result<(), String> {
        self.follow_preparation = None;
        // Unit levels follow the player, not the preset or the recovered session.
        settings.stream.levels = self.levels.for_start();
        settings.stream.venue = self.levels.venue();
        let entry = oxidal_presets::LibraryReference {
            kind: oxidal_presets::LibraryKind::Rig,
            id: settings.revision.clone(),
        };
        self.midi_map
            .adopt(Some(&entry), settings.midi.as_ref())
            .map_err(|error| error.to_string())?;
        settings.midi = self
            .midi_map
            .settings(Some(&entry))
            .map_err(|error| error.to_string())?;
        settings.validate()?;
        let bytes = if let Some(scene) = &starting_scene {
            encode(&OccurrenceStart {
                settings: settings.clone(),
                scene: scene.clone(),
            })?
        } else {
            encode(&settings)?
        };
        if self.worker.is_some() {
            return Err("Stop mixed audio before changing its configuration".into());
        }
        let executable = self.executable.as_ref().ok_or("Mixed worker unavailable")?;
        let permit = match reserved {
            Some(permit) => permit,
            None => crate::audio::PROBE
                .try_acquire()
                .map_err(|_| "Audio device operation already in progress")?,
        };
        std::fs::create_dir_all(&self.root).map_err(|e| e.to_string())?;
        let root = std::fs::canonicalize(&self.root).map_err(|e| e.to_string())?;
        let runtime = self.runtime.join("playback");
        std::fs::create_dir_all(&runtime).map_err(|e| e.to_string())?;
        let residents = settings.prepared.len() + 1;
        let mut child = self.change.spawn_worker(AudioChangeOwner::Mixed, || {
            tokio::process::Command::new(executable)
                .env(BANK_PROGRESS_ENV, "1")
                .envs(self.media_dir.iter().map(|dir| ("OXIDAL_MEDIA_DIR", dir)))
                .env("OXIDAL_PROTECT", if self.protect.on() { "1" } else { "0" })
                .envs([self.levels.mute_for_start()])
                .env("OXIDAL_BUNDLE_STORE", &root)
                .env(
                    "OXIDAL_PRESET_DIR",
                    root.parent().ok_or("Missing model store parent")?,
                )
                .env("OXIDAL_QUALIFICATION_DATA", runtime)
                .stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .stderr(Stdio::inherit())
                .kill_on_drop(true)
                .spawn()
                .map_err(|e| e.to_string())
        })?;
        let mut input = child.stdin.take().ok_or("Mixed stdin unavailable")?;
        let mut output = BufReader::new(child.stdout.take().ok_or("Mixed stdout unavailable")?);
        // The worker prepares its rigs in this order.
        let order = load_order(&settings);
        if load != Load::Alone {
            self.loading.begin(&order, load == Load::Restore);
            self.read_names();
        }
        let loading = self.loading.clone();
        let task = tokio::spawn(async move {
            let reached = std::sync::atomic::AtomicUsize::new(0);
            let reply = start_worker(&mut input, &mut output, &bytes, residents, |count| {
                reached.store(count, std::sync::atomic::Ordering::Relaxed);
                loading.prepared(count);
            })
            .await
            .map_err(|failure| WorkerFailure {
                // A worker that dies says nothing. Once one rig is ready, the
                // next in order is the one it was preparing.
                preset: failure.preset.or_else(|| {
                    let reached = reached.load(std::sync::atomic::Ordering::Relaxed);
                    (reached > 0).then(|| order.get(reached).cloned()).flatten()
                }),
                failure: failure.failure,
            })?;
            Ok((input, output, reply))
        });
        self.worker = Some(Worker {
            arm_scenes: false,
            child,
            input: None,
            output: None,
            preparing: Some(Preparing {
                task,
                starting_scene,
                load,
            }),
            _permit: permit,
        });
        self.state.configured = Some(settings);
        self.state.control = None;
        self.state.telemetry = None;
        self.state.processed_frames = 0;
        self.phase(AudioPhase::Starting, None);
        Ok(())
    }
    /// Names come from the saved presets, away from the owner and the worker.
    fn read_names(&self) {
        let wanted = self.loading.to_name();
        if wanted.is_empty() {
            return;
        }
        let root = self.root.clone();
        let store = oxidal_presets::BundleStore::new(root.clone());
        let loading = self.loading.clone();
        tokio::task::spawn_blocking(move || {
            let names = root.parent().map(crate::presets::RigNames::read);
            loading.named(wanted.into_iter().filter_map(|revision| {
                let saved = store.manifest(&revision).ok()?.name;
                let name = names
                    .as_ref()
                    .map_or(saved.clone(), |n| n.of(&revision, &saved));
                Some((revision, name))
            }));
        });
    }
    async fn prepare_native_edit(
        &mut self,
        node: String,
        session: &str,
        revision: u64,
        operation: PreparedNativeEdit,
    ) -> Result<(), String> {
        let control = self
            .state
            .control
            .as_ref()
            .ok_or("Mixed audio is not running")?;
        if self.state.phase != AudioPhase::Running
            || self.model_pending()
            || control.scene_transitioning
            || self.export.is_some()
            || session != control.session
            || revision != control.revision
            || matches!(&operation, PreparedNativeEdit::Authoring { action:
                oxidal_audio::structure::AuthoringAction::Parameter { parameter, value } }
                if !control.authoring.iter().any(|entry| entry.node == node &&
                    entry.status.settings.iter().any(|p| p.target == *parameter && p.accepts(*value))))
        {
            return Err("Prepared native edit state conflict".into());
        }
        self.flush_trial_history().await?;
        let baseline = self
            .state
            .control
            .as_ref()
            .ok_or("Mixed audio is not running")?
            .revision;
        let previous = self
            .state
            .configured
            .clone()
            .ok_or("Missing mixed configuration")?;
        let request = PrepareNativeEdit {
            settings: previous.clone(),
            node,
            operation,
        };
        let bytes = encode(&request)?;
        let root = std::fs::canonicalize(&self.root).map_err(|e| e.to_string())?;
        std::fs::create_dir_all(self.runtime.join("prepare-native")).map_err(|e| e.to_string())?;
        let mut child = tokio::process::Command::new(
            self.executable.as_ref().ok_or("Mixed worker unavailable")?,
        )
        .arg("--prepare-native-edit")
        .env("OXIDAL_BUNDLE_STORE", &root)
        .env(
            "OXIDAL_PRESET_DIR",
            root.parent().ok_or("Missing model store")?,
        )
        .env(
            "OXIDAL_QUALIFICATION_DATA",
            self.runtime.join("prepare-native"),
        )
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::inherit())
        .kill_on_drop(true)
        .spawn()
        .map_err(|e| e.to_string())?;
        let result = tokio::time::timeout(Duration::from_secs(25), async {
            let mut input = child.stdin.take().ok_or("Missing preparation input")?;
            input.write_all(&bytes).await.map_err(|e| e.to_string())?;
            input.shutdown().await.map_err(|e| e.to_string())?;
            drop(input);
            let mut output = vec![];
            child
                .stdout
                .take()
                .ok_or("Missing preparation output")?
                .take((REPLY_LIMIT + 1) as u64)
                .read_to_end(&mut output)
                .await
                .map_err(|e| e.to_string())?;
            if output.len() > REPLY_LIMIT
                || !child.wait().await.map_err(|e| e.to_string())?.success()
            {
                return Err("Native preparation failed; playing rig unchanged".to_owned());
            }
            serde_json::from_slice::<Recall>(&output)
                .map_err(|_| "Invalid prepared rig recall".to_owned())
        })
        .await
        .map_err(|_| "Native preparation timed out; playing rig unchanged".to_owned())
        .and_then(|r| r);
        if result.is_err() {
            let _ = child.start_kill();
            let _ = child.wait().await;
        }
        let recall = result?;
        let current = self.exchange(&WorkerRequest::Status).await?;
        self.readback(current)?;
        if self
            .state
            .control
            .as_ref()
            .is_none_or(|control| control.revision != baseline)
            || self.state.phase != AudioPhase::Running
        {
            return Err("Playing rig changed during native preparation".into());
        }
        if let Some(reason) = self.protect.refuse(false) {
            return Err(reason.into());
        }
        let mut next = previous.clone();
        next.recall = Some(recall);
        next.validate()?;
        self.phase(AudioPhase::Stopping, None);
        let reserved = self.release_reserved().await?;
        self.rollback = Some(previous);
        self.restored_error = None;
        if let Err(error) = self.start_reserved(next, reserved).await {
            self.preparation_failed(error).await;
        }
        Ok(())
    }
    async fn reconfigure(
        &mut self,
        stream: oxidal_audio::StreamConfig,
        restoring: bool,
    ) -> Result<(), String> {
        if self.model_pending() {
            return Err("Finish model preparation before applying Audio settings".into());
        }
        if !restoring
            && !matches!(
                self.state.phase,
                AudioPhase::Running | AudioPhase::Stopped | AudioPhase::Failed
            )
        {
            return Err("Wait for mixed audio to finish preparing before changing settings".into());
        }
        let previous = self
            .state
            .configured
            .clone()
            .ok_or("No mixed configuration")?;
        let mut next = previous.clone();
        next.stream = stream;
        // Invalid declarations cannot interrupt the current stream.
        next.validate()?;
        if restoring {
            self.keep_previous_stream();
        }
        self.replace_configuration(next, (!restoring).then_some(previous))
            .await
    }
    // The device owns the stream and rollback even if the browser disconnects.
    // @see docs/library.md#gapless-preset-switching
    async fn prepare_bank(
        &mut self,
        mut revisions: Vec<String>,
        active_position: usize,
        library: Option<String>,
    ) -> Result<(), String> {
        let control = self.state.control.as_ref();
        if self.state.phase != AudioPhase::Running
            || control
                .is_none_or(|c| c.scene_transitioning || c.prepared.iter().any(|p| p.rendering))
        {
            return Err(bank_wait(control));
        }
        self.check_trial_admission()?;
        if self
            .state
            .telemetry
            .as_ref()
            .and_then(|s| s.monitoring)
            .is_some_and(|host| {
                host.capture.is_some_and(|job| job.running || !job.finished)
                    || host.backing.is_some_and(|backing| backing.playing)
            })
        {
            return Err("Stop recording or backing playback before preparing the bank".into());
        }
        let root = self
            .root
            .parent()
            .ok_or("Missing preset directory")?
            .to_owned();
        let bank = tokio::task::spawn_blocking(move || {
            oxidal_presets::CatalogStore::open(root)?.keep_ready()
        })
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())?;
        if revisions.is_empty() || revisions.iter().any(|id| !bank.revisions.contains(id)) {
            return Err("Review the current Gapless Bank before preparing".into());
        }
        let previous = self.state.configured.clone().ok_or("Missing playing rig")?;
        // Unsaved edits of a bank that did not load are still in the kept copy.
        let known = self.whole_configuration().ok_or("Missing playing rig")?;
        if let Some(outside) = library {
            if !bank.revisions.contains(&previous.revision)
                || bank.revisions.contains(&outside)
                || active_position > revisions.len()
                || revisions.len() + 1 != bank.revisions.len()
            {
                return Err("Prepare the complete bank before adding a Library rig".into());
            }
            // Check the bundle before releasing the playing worker.
            let bundles = self.root.clone();
            let id = outside.clone();
            tokio::task::spawn_blocking(move || {
                oxidal_presets::BundleStore::new(bundles)
                    .read(&id)
                    .map(|_| ())
            })
            .await
            .map_err(|e| e.to_string())?
            .map_err(|e| e.to_string())?;
            revisions.push(outside);
        }
        if control.is_some_and(|c| {
            c.prepared
                .iter()
                .any(|p| p.modified && !revisions.contains(&p.revision))
        }) {
            return Err("Save the edited preset before removing it from the prepared group".into());
        }
        self.flush_trial_history().await?;
        let mut next = previous.clone();
        next.active_position = active_position;
        next.prepared = revisions
            .into_iter()
            .map(|revision| {
                let recall = known
                    .prepared
                    .iter()
                    .find(|p| p.revision == revision)
                    .and_then(|p| p.recall.clone());
                PreparedRecall { revision, recall }
            })
            .collect();
        next.validate()?;
        let playing = next.revision.clone();
        self.replace_configuration(next, Some(previous)).await?;
        if self.rollback.is_some() {
            self.follow_preparation = Some(playing);
        }
        Ok(())
    }
    async fn replace_configuration(
        &mut self,
        next: StartRig,
        rollback: Option<StartRig>,
    ) -> Result<(), String> {
        self.phase(AudioPhase::Stopping, None);
        let reserved = match self.release_reserved().await {
            Ok(permit) => permit,
            Err(error) => {
                self.phase(AudioPhase::Failed, Some(error.clone()));
                return Err(error);
            }
        };
        self.rollback = rollback;
        self.restored_error = None;
        if let Err(error) = self.start_reserved(next, reserved).await {
            self.preparation_failed(error).await;
        }
        Ok(())
    }
    async fn preparation_failed(&mut self, error: String) {
        let Some(previous) = self.rollback.take() else {
            // Keep the whole bank for the next Start or Restart.
            self.state.configured = self.whole_configuration();
            let bank_failed = self.failed_bank.take().is_some();
            let reason = match self.restored_error.take() {
                Some(bank) if bank_failed => {
                    format!("{bank} It then failed alone: {error}")
                }
                Some(original) => format!("{original}; previous settings also failed: {error}"),
                None => error,
            };
            self.loading.failed(&reason, None);
            self.fault(reason).await;
            return;
        };
        // Players see why while the previous rig loads again.
        self.loading.failed(&error, None);
        let reserved = match self.release_reserved().await {
            Ok(permit) => permit,
            Err(reap) => {
                self.state.configured = Some(previous);
                self.phase(AudioPhase::Failed, Some(format!("{error}; {reap}")));
                return;
            }
        };
        // Recreate the last confirmed scalar state; do not retry the rejected settings.
        self.state.configured = Some(previous.clone());
        match self
            .start_load(previous, reserved, None, Load::Restore)
            .await
        {
            Ok(()) => {
                self.restored_error = Some(format!(
                    "Audio settings rejected ({error}); previous settings restored"
                ));
                self.state.error = Some(format!(
                    "Audio settings rejected ({error}); restoring previous settings"
                ));
                self.publish();
            }
            Err(restore) => {
                self.fault(format!("{error}; previous settings also failed: {restore}"))
                    .await;
            }
        }
    }
    fn whole_configuration(&self) -> Option<StartRig> {
        self.state
            .configured
            .clone()
            .map(|playing| with_failed_bank(self.failed_bank.as_ref(), playing))
    }
    /// A bank that fails must not leave the player without sound. With nothing
    /// confirmed to go back to, start its active rig alone, once.
    /// @see docs/gapless-audio.md
    async fn candidate_failed(&mut self, failure: WorkerFailure, scene: Option<String>) {
        let error = failure.failure;
        self.loading.failed(&error, failure.preset.as_deref());
        let bank = match &self.state.configured {
            Some(bank) if self.rollback.is_none() && !bank.prepared.is_empty() => bank.clone(),
            _ => return self.preparation_failed(error).await,
        };
        let error = match self.restored_error.take() {
            Some(earlier) => format!("{earlier}; {error}"),
            None => error,
        };
        let reserved = match self.release_reserved().await {
            Ok(permit) => permit,
            Err(reap) => {
                self.phase(AudioPhase::Failed, Some(format!("{error}; {reap}")));
                return;
            }
        };
        let alone = StartRig {
            active_position: 0,
            prepared: Vec::new(),
            ..bank.clone()
        };
        self.failed_bank = Some(bank);
        match self.start_load(alone, reserved, scene, Load::Alone).await {
            Ok(()) => {
                let message = format!("The Gapless Bank did not load ({error}). {STARTING_ALONE}");
                self.state.error = Some(message.clone());
                self.restored_error = Some(message);
                self.publish();
            }
            Err(alone) => {
                self.failed_bank = None;
                self.fault(format!(
                    "{error}; the active preset also failed alone: {alone}"
                ))
                .await;
            }
        }
    }
    async fn poll_preparing(&mut self) {
        let Some(worker) = self.worker.as_mut() else {
            return;
        };
        let Some(preparing) = worker.preparing.as_ref() else {
            return;
        };
        if !preparing.task.is_finished() {
            return;
        }
        let preparing = worker.preparing.take().unwrap();
        let starting_scene = preparing.starting_scene;
        let load = preparing.load;
        let failed = |failure: String| WorkerFailure {
            failure,
            preset: None,
        };
        let result = preparing
            .task
            .await
            .map_err(|_| failed("Mixed preparation task failed".into()))
            .and_then(|r| r);
        match result {
            Ok((input, output, reply)) => {
                worker.input = Some(input);
                worker.output = Some(output);
                if reply.error.is_some()
                    || reply.processed_frames == 0
                    || starting_scene.as_ref().is_some_and(|scene| {
                        reply.control.scene.as_ref() != Some(scene)
                            || reply.control.scene_transitioning
                    })
                {
                    self.candidate_failed(
                        failed(
                            reply
                                .error
                                .unwrap_or_else(|| "Mixed worker rejected startup".into()),
                        ),
                        starting_scene,
                    )
                    .await;
                } else if let Err(e) = self.readback(reply) {
                    self.candidate_failed(failed(e), starting_scene).await;
                } else {
                    if load != Load::Alone {
                        self.loading.ready();
                    }
                    self.rollback = None;
                    // Keep a failed bank only while its active rig plays alone.
                    let playing = self.state.configured.as_ref();
                    self.failed_bank.take_if(|bank| {
                        playing.is_none_or(|playing| {
                            !playing.prepared.is_empty() || playing.revision != bank.revision
                        })
                    });
                    let mut error = self.restored_error.take();
                    if let Some(message) = error.as_mut().filter(|_| self.failed_bank.is_some()) {
                        *message =
                            message.replace(STARTING_ALONE, "Only the active preset is ready.");
                    }
                    self.phase(AudioPhase::Running, error);
                    if self.follow_preparation.take().as_deref()
                        == self.state.configured.as_ref().map(|s| s.revision.as_str())
                    {
                        self.follow_confirmed(false);
                    }
                }
            }
            Err(e) => {
                self.candidate_failed(e, starting_scene).await;
            }
        }
    }
    async fn save(
        &mut self,
        name: String,
        target: Option<oxidal_audio::lifecycle::VersionTarget>,
        copy_id: Option<String>,
        working: bool,
    ) -> Result<(), String> {
        if copy_id
            .as_deref()
            .is_some_and(|id| !oxidal_engine::protocol::valid_copy_id(id))
        {
            return Err("Invalid new preset copy ID".into());
        }
        if self.model_pending() {
            return Err("Finish model preparation before saving".into());
        }
        if self.export.is_some() {
            return Err("A mixed revision is already saving".into());
        }
        if self.state.phase != AudioPhase::Running
            || !oxidal_audio::lifecycle::valid_preset_name(&name)
        {
            return Err("Start mixed audio and enter a valid preset name".into());
        }
        let control = self.state.control.as_ref().ok_or("No confirmed controls")?;
        let request = SaveRequest {
            settings: self
                .state
                .configured
                .clone()
                .ok_or("Missing mixed configuration")?,
            recall: control.recall(),
            name: name.clone(),
        };
        let source = request.settings.revision.clone();
        let recall = request.recall.clone();
        let replaces = target.as_ref().map(|t| t.expected_content.clone());
        // Only the version that plays, or the one this session saved from it.
        if replaces.as_ref().is_some_and(|content| {
            *content != source
                && !self.state.save.as_ref().is_some_and(|save| {
                    save.replaces.is_some()
                        && save.source_session == control.session
                        && save.saved_revision.as_ref() == Some(content)
                })
        }) {
            return Err("This preset was saved again somewhere else. Load it to continue from the latest version, or save a copy.".into());
        }
        let input = match target {
            Some(version_target) => oxidal_audio::lifecycle::SaveInput::Version {
                request,
                version_target,
            },
            None => oxidal_audio::lifecycle::SaveInput::Copy(request),
        };
        let bytes = encode(&input)?;
        let runtime = self.runtime.join("export");
        std::fs::create_dir_all(&runtime).map_err(|e| e.to_string())?;
        let mut exporter = tokio::process::Command::new(
            self.executable.as_ref().ok_or("Mixed worker unavailable")?,
        );
        if let Some(id) = &copy_id {
            exporter.arg("--copy-playing").arg(id);
        } else {
            exporter.arg("--save-revision");
        }
        let mut child = exporter
            .env("OXIDAL_BUNDLE_STORE", &self.root)
            .env(
                "OXIDAL_PRESET_DIR",
                std::fs::canonicalize(&self.root)
                    .map_err(|e| e.to_string())?
                    .parent()
                    .ok_or("Missing model store parent")?,
            )
            .env("OXIDAL_QUALIFICATION_DATA", runtime)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::inherit())
            .kill_on_drop(true)
            .spawn()
            .map_err(|e| e.to_string())?;
        let mut input = child.stdin.take().ok_or("Export stdin unavailable")?;
        self.export = Some(Export {
            child,
            started: Instant::now(),
            name,
            source,
            working,
        });
        self.state.save = Some(SaveState {
            copy_id,
            working,
            replaces,
            source_session: control.session.clone(),
            source_control_revision: control.revision,
            running: true,
            saved_revision: None,
            error: None,
            holds_playing: false,
        });
        self.saved = Some(recall);
        self.changed();
        let result = tokio::time::timeout(Duration::from_secs(3), input.write_all(&bytes))
            .await
            .map_err(|_| "Export input timed out".to_owned())
            .and_then(|r| r.map_err(|e| e.to_string()));
        drop(input);
        if let Err(e) = result {
            self.export_error(e.clone()).await;
            return Err(e);
        }
        Ok(())
    }
    async fn cancel_export(&mut self) -> Result<(), String> {
        if let Some(export) = self.export.as_mut() {
            export.child.start_kill().map_err(|e| e.to_string())?;
            tokio::time::timeout(Duration::from_secs(2), export.child.wait())
                .await
                .map_err(|_| "Export child not reaped")?
                .map_err(|e| e.to_string())?;
            self.export = None;
        }
        Ok(())
    }
    async fn export_error(&mut self, error: String) {
        let error = match self.cancel_export().await {
            Ok(()) => error,
            Err(e) => format!("{error}; {e}"),
        };
        if let Some(save) = &mut self.state.save {
            save.running = self.export.is_some();
            save.error = Some(error);
        }
        // Export progress does not change audio command authority.
        self.publish();
    }
    async fn poll_export(&mut self) {
        let Some(export) = self.export.as_mut() else {
            return;
        };
        if export.started.elapsed() > Duration::from_secs(60) {
            self.export_error("Save timed out; check stored revisions before retrying".into())
                .await;
            return;
        }
        let status = match export.child.try_wait() {
            Ok(Some(status)) => status,
            Ok(None) => return,
            Err(e) => {
                self.export_error(e.to_string()).await;
                return;
            }
        };
        if !status.success() {
            let stdout = export.child.stdout.take();
            self.export_error(refused_save(stdout).await).await;
            return;
        }
        // Child is already reaped; bound protocol read separately from PCM ownership.
        let result = async {
            let mut output = Vec::new();
            let mut stdout = export.child.stdout.take().ok_or("Missing export output")?;
            tokio::time::timeout(
                Duration::from_secs(2),
                (&mut stdout).take(1024).read_to_end(&mut output),
            )
            .await
            .map_err(|_| "Export output timed out")?
            .map_err(|e| e.to_string())?;
            let id: String =
                serde_json::from_slice(&output).map_err(|_| "Invalid saved revision")?;
            if !valid_revision(&id) {
                return Err("Invalid saved revision".into());
            }
            let root = self.root.clone();
            let expected = export.name.clone();
            let source = export.source.clone();
            let working = export.working;
            let revision = id.clone();
            tokio::task::spawn_blocking(move || {
                let details_root = root
                    .parent()
                    .ok_or("Missing preset store parent")?
                    .to_path_buf();
                let bundle = oxidal_presets::BundleStore::new(root)
                    .read(&revision)
                    .map_err(|e| e.to_string())?;
                if bundle.manifest().name != expected {
                    return Err("Saved name differs".to_owned());
                }
                oxidal_presets::DetailsStore::new(details_root.clone())
                    .inherit(
                        oxidal_presets::LibraryReference {
                            kind: oxidal_presets::LibraryKind::Rig,
                            id: revision.clone(),
                        },
                        oxidal_presets::LibraryReference {
                            kind: oxidal_presets::LibraryKind::Rig,
                            id: source.clone(),
                        },
                    )
                    .map_err(|e| e.to_string())?;
                if working && revision != source {
                    oxidal_presets::CatalogStore::open(details_root)
                        .and_then(|mut catalog| {
                            let original = catalog
                                .working_source(oxidal_presets::LibraryKind::Rig, &source)?
                                .unwrap_or(&source)
                                .to_owned();
                            catalog.mark_working(
                                oxidal_presets::LibraryKind::Rig,
                                &revision,
                                &original,
                            )
                        })
                        .map_err(|e| e.to_string())?;
                }
                Ok(())
            })
            .await
            .map_err(|_| "Saved revision check failed")??;
            Ok::<_, String>(id)
        }
        .await;
        self.export = None;
        if let Some(save) = &mut self.state.save {
            save.running = false;
            match result {
                Ok(id) => save.saved_revision = Some(id),
                Err(e) => save.error = Some(e),
            }
        }
        // Export progress does not change audio command authority.
        self.publish();
    }
    async fn request(&mut self, request: OwnerRequest<RigAudioCommand>) -> Reply {
        match request {
            OwnerRequest::Tempo {
                worker_session,
                bpm,
                tap_note,
            } => {
                self.change.admits(AudioChangeOwner::Mixed, false, None)?;
                if self.state.phase != AudioPhase::Running
                    || self
                        .state
                        .control
                        .as_ref()
                        .is_none_or(|state| state.session != worker_session)
                {
                    return Err("The playing effects changed before tempo could be applied".into());
                }
                let reply = match self.exchange(&WorkerRequest::Tempo { bpm, tap_note }).await {
                    Ok(reply) => reply,
                    Err(error) => return Err(self.fault(error).await),
                };
                let error = reply.error.clone();
                self.readback(reply)?;
                match error {
                    Some(error) => Err(error),
                    None => Ok(self.state.clone()),
                }
            }

            OwnerRequest::Occurrence { action, scene } => {
                self.change.admits(AudioChangeOwner::Mixed, false, None)?;
                self.command_with_scene(action, false, false, Some(scene))
                    .await
            }

            OwnerRequest::Timed {
                action,
                scene,
                song,
            } => {
                self.change.admits(AudioChangeOwner::Mixed, false, None)?;
                self.timed = Some(song);
                let result = self.command_with_scene(action, false, false, scene).await;
                self.timed = None;
                result
            }

            OwnerRequest::Follow(command) => {
                let RigAudioAction::HostUtility {
                    command: utility @ oxidal_audio::tools::HostUtility::Levels { .. },
                } = &command.action
                else {
                    return Err("Only a level can follow a sound".into());
                };
                self.change
                    .admits(AudioChangeOwner::Mixed, false, Some(utility))?;
                self.following = true;
                let result = self.command(command, false, false).await;
                self.following = false;
                result
            }
            OwnerRequest::Action(command) => {
                let stop = matches!(&command.action, RigAudioAction::Stop);
                if stop
                    && (self.state.session != command.session
                        || self.state.revision != command.expected_revision)
                {
                    return Err("Audio state conflict; refresh before stopping".into());
                }
                let utility = match &command.action {
                    RigAudioAction::HostUtility { command } => Some(command),
                    _ => None,
                };
                let safety_stop = self.change.admits(AudioChangeOwner::Mixed, stop, utility)?;
                if safety_stop {
                    self.keep_previous_stream();
                }
                let selected = matches!(command.action, RigAudioAction::Start { .. });
                let state = self.command(command, safety_stop, false).await?;
                if selected
                    && state.phase == AudioPhase::Starting
                    && let Some(worker) = &mut self.worker
                {
                    worker.arm_scenes = true;
                }
                Ok(state)
            }
            OwnerRequest::Stop { id } => {
                self.change.check_stop(AudioChangeOwner::Mixed, &id)?;
                self.keep_previous_stream();
                let command = RigAudioCommand {
                    session: self.state.session.clone(),
                    expected_revision: self.state.revision,
                    action: RigAudioAction::Stop,
                };
                self.command(command, true, false).await
            }
            OwnerRequest::Apply {
                id,
                action: mut command,
            } => {
                self.change
                    .check(AudioChangeOwner::Mixed, &id, AudioChangePhase::Restarting)?;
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
                self.follow_preparation = None;
                self.flush_trial_history().await?;
                command.expected_revision = self.state.revision;
                self.persist_trial(false)?;
                self.change.marker(
                    self.recovery_path
                        .parent()
                        .ok_or("Missing mixed recovery directory")?,
                    AudioChangeOwner::Mixed,
                    &id,
                )?;
                self.command(command, false, false).await
            }
            OwnerRequest::Restore {
                id,
                action: mut command,
            } => {
                self.change
                    .check(AudioChangeOwner::Mixed, &id, AudioChangePhase::Reverting)?;
                if self.state.phase == AudioPhase::Running {
                    self.poll().await;
                }
                if let Err(error) = self.flush_trial_history().await {
                    self.keep_previous_stream();
                    let release = self.release().await;
                    self.phase(AudioPhase::Failed, Some(error.clone()));
                    release?;
                    return Err(error);
                }
                command.session.clone_from(&self.state.session);
                command.expected_revision = self.state.revision;
                self.command(command, true, true).await
            }
            OwnerRequest::SealRollback { id } => {
                self.persist_trial(false)?;
                self.change.seal_rollback(
                    self.recovery_path
                        .parent()
                        .ok_or("Missing mixed recovery directory")?,
                    AudioChangeOwner::Mixed,
                    &id,
                )?;
                Ok(self.state.clone())
            }
            OwnerRequest::Commit { id } => {
                if let Some(reason) = self.protect.refuse(false) {
                    return Err(reason.into());
                }
                if self.state.phase == AudioPhase::Running {
                    self.poll().await;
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
                    .check_keep(AudioChangeOwner::Mixed, &id, &current.stream)?;
                self.persist_trial(true)?;
                if let Err(error) = self.change.commit(
                    self.recovery_path
                        .parent()
                        .ok_or("Missing mixed recovery directory")?,
                    &id,
                ) {
                    self.persist_trial(false)?;
                    return Err(error);
                }
                Ok(self.state.clone())
            }
        }
    }

    async fn command(&mut self, command: RigAudioCommand, safety: bool, restoring: bool) -> Reply {
        self.command_with_scene(command, safety, restoring, None)
            .await
    }

    async fn command_with_scene(
        &mut self,
        command: RigAudioCommand,
        safety: bool,
        restoring: bool,
        scene: Option<String>,
    ) -> Reply {
        if !safety
            && let Some(reason) = if self.following {
                self.protect.refuse_follow()
            } else {
                self.protect
                    .refuse(crate::protect::rig(&command.action, self.state.phase))
            }
        {
            return Err(reason.into());
        }
        if command.session != self.state.session || command.expected_revision != self.state.revision
        {
            return Err("rig_audio_state_conflict; refresh status".into());
        }
        if self.executable.is_none()
            && !matches!(command.action, RigAudioAction::SetBoot { enabled: false })
        {
            return Err("Mixed worker unavailable".into());
        }
        if self
            .state
            .control
            .as_ref()
            .is_some_and(|s| s.authoring.iter().any(|r| r.status.tools.measuring()))
            && !matches!(
                &command.action,
                RigAudioAction::Stop
                    | RigAudioAction::Authoring {
                        command: AuthoringCommand {
                            action: oxidal_audio::structure::AuthoringAction::Utility { .. },
                            ..
                        }
                    }
            )
        {
            return Err("Wait for measurement or cancel it before changing sound".into());
        }
        if self
            .state
            .control
            .as_ref()
            .is_some_and(|s| s.authoring.iter().any(|r| r.status.gesture.is_some()))
            && !matches!(
                &command.action,
                RigAudioAction::Stop | RigAudioAction::Authoring { .. }
            )
        {
            return Err("Finish the active adjustment before changing sound".into());
        }
        // Any owner command supersedes automatic resume.
        self.cancel_wait();
        let recall = matches!(command.action, RigAudioAction::Switch { .. });
        self.run_action(command.action, restoring, scene).await?;
        if recall && self.state.phase == AudioPhase::Running {
            self.follow_confirmed(true);
        }
        Ok(self.state.clone())
    }
    fn follow_confirmed(&mut self, recall: bool) {
        if !self.boot.follows() {
            return;
        }
        if let Some(settings) = self.confirmed.clone() {
            let settings = crate::audio_boot::saved_mixed(settings);
            let scene = self.state.control.as_ref().and_then(|control| {
                let id = control.scene.as_ref()?;
                let scenes = &control.scenes.as_ref()?.scenes;
                (!control.scene_transitioning && scenes.iter().any(|s| &s.id == id))
                    .then(|| id.clone())
            });
            let choice = Choice::Mixed { settings, scene };
            let result = if recall {
                self.boot.follow_soon(choice)
            } else {
                self.boot.follow(choice)
            };
            if let Err(error) = result {
                self.state.error = Some(format!(
                    "Audio is playing, but startup could not be saved: {error}"
                ));
            }
            self.state.start_on_boot = self.boot.enabled(Role::Mixed);
            self.publish();
        }
    }
    async fn run_action(
        &mut self,
        action: RigAudioAction,
        restoring: bool,
        scene: Option<String>,
    ) -> Result<(), String> {
        match action {
            RigAudioAction::Start { settings } => {
                let revision = settings.revision.clone();
                if scene.is_some() && self.state.phase == AudioPhase::Running {
                    self.flush_trial_history().await?;
                    let previous = self.state.configured.clone().ok_or("Missing playing rig")?;
                    self.phase(AudioPhase::Stopping, None);
                    let reserved = self.release_reserved().await?;
                    self.rollback = Some(previous);
                    self.restored_error = None;
                    if let Err(error) = self.start_with_scene(*settings, reserved, scene).await {
                        self.preparation_failed(error.clone()).await;
                        return Err(error);
                    }
                } else {
                    self.start_with_scene(*settings, None, scene).await?;
                    self.rollback = None;
                    self.restored_error = None;
                }
                self.follow_preparation = Some(revision);
            }
            RigAudioAction::PrepareBank {
                revisions,
                active_position,
                library,
            } => {
                self.prepare_bank(revisions, active_position, library)
                    .await?
            }
            RigAudioAction::Reconfigure { stream } => self.reconfigure(stream, restoring).await?,
            RigAudioAction::Stop => {
                self.checkpoint();
                if let Some(previous) = self.rollback.take() {
                    self.state.configured = Some(previous);
                } else if self.state.phase == AudioPhase::Starting
                    && let Some(confirmed) = &self.confirmed
                {
                    self.state.configured = Some(confirmed.clone());
                }
                self.rollback = None;
                self.restored_error = None;
                self.phase(AudioPhase::Stopping, None);
                let released = self.release().await;
                self.loading.idle();
                if let Err(e) = released {
                    self.phase(AudioPhase::Failed, Some(e.clone()));
                    return Err(e);
                }
                self.finish_recovery().await;
                self.state.configured = self.whole_configuration();
                self.failed_bank = None;
                self.phase(AudioPhase::Stopped, None);
            }
            RigAudioAction::DiscardChanges => {
                if self
                    .state
                    .telemetry
                    .as_ref()
                    .and_then(|s| s.monitoring)
                    .is_some_and(|host| {
                        host.capture.is_some_and(|job| job.running || !job.finished)
                            || host.backing.is_some_and(|backing| backing.playing)
                    })
                {
                    return Err(
                        "Stop the recording or backing playback before reloading the rig".into(),
                    );
                }
                if self.state.phase != AudioPhase::Running
                    || !self
                        .state
                        .control
                        .as_ref()
                        .is_some_and(|c| c.modified && !c.scene_transitioning)
                {
                    return Err("Wait for a changed, running rig before discarding edits".into());
                }
                self.check_trial_admission()?;
                self.flush_trial_history().await?;
                let previous = self
                    .state
                    .configured
                    .clone()
                    .ok_or("Missing mixed configuration")?;
                let mut saved = previous.clone();
                saved.recall = None;
                self.replace_configuration(saved, Some(previous)).await?;
            }
            RigAudioAction::Restart => {
                if self.state.phase == AudioPhase::Starting {
                    return Err("Cancel preparation before restarting".into());
                }
                self.rollback = None;
                self.restored_error = None;
                // After a bank failure this tries the whole bank again.
                let settings = self.whole_configuration().ok_or("No mixed configuration")?;
                self.phase(AudioPhase::Stopping, None);
                let reserved = match self.release_reserved().await {
                    Ok(permit) => permit,
                    Err(e) => {
                        self.phase(AudioPhase::Failed, Some(e.clone()));
                        return Err(e);
                    }
                };
                if let Err(error) = self.start_reserved(settings, reserved).await {
                    return Err(self.fault(error).await);
                }
            }
            RigAudioAction::Draft { revision } => {
                if !matches!(self.state.phase, AudioPhase::Stopped | AudioPhase::Failed) {
                    return Err("Stop the audio before changing the draft".into());
                }
                let mut next = self
                    .state
                    .configured
                    .clone()
                    .ok_or("No mixed configuration")?;
                next.revision = revision;
                next.recall = None;
                next.active_position = 0;
                next.prepared.retain(|p| p.revision != next.revision);
                next.validate()?;
                self.state.configured = Some(next);
                self.publish();
            }
            RigAudioAction::Authoring { command } => {
                if self.state.phase != AudioPhase::Running {
                    return Err("Mixed audio is not running".into());
                }
                use oxidal_audio::structure::AuthoringAction;
                let armed = self
                    .state
                    .control
                    .as_ref()
                    .and_then(|control| control.native_bypass_armed.as_ref())
                    .is_some_and(|rows| rows.iter().any(|row| row.node == command.node));
                if matches!(command.action, AuthoringAction::Parameter { .. })
                    || (armed
                        && matches!(
                            command.action,
                            AuthoringAction::Edit { .. }
                                | AuthoringAction::Remove { .. }
                                | AuthoringAction::SelectModel { .. }
                                | AuthoringAction::Undo
                                | AuthoringAction::Redo
                        ))
                {
                    self.prepare_native_edit(
                        command.node,
                        &command.session,
                        command.expected_revision,
                        PreparedNativeEdit::Authoring {
                            action: command.action,
                        },
                    )
                    .await?;
                    return Ok(());
                }
                let reply = match self.exchange(&WorkerRequest::Authoring { command }).await {
                    Ok(r) => r,
                    Err(e) => return Err(self.fault(e).await),
                };
                let error = reply.error.clone();
                if let Err(e) = self.readback(reply) {
                    return Err(self.fault(e).await);
                }
                if let Some(e) = error {
                    return Err(e);
                }
            }
            action @ (RigAudioAction::RestorePluginDefaults { .. }
            | RigAudioAction::ApplyBlockSettings { .. }) => {
                if self.export.is_some() {
                    return Err("Finish saving before changing plugin settings".into());
                }
                if self.state.phase != AudioPhase::Running {
                    return Err("Mixed audio is not running".into());
                }
                let request = match action {
                    RigAudioAction::ApplyBlockSettings {
                        command,
                        plugin,
                        controls,
                    } => {
                        if !oxidal_lv2::supports_named_settings(&plugin)
                            || controls.is_empty()
                            || controls.len() > 128
                            || controls.keys().any(|s| s.is_empty() || s.len() > 128)
                        {
                            return Err("Invalid named block settings".into());
                        }
                        WorkerRequest::ApplyBlockSettings {
                            command,
                            plugin,
                            controls,
                        }
                    }
                    RigAudioAction::RestorePluginDefaults { command } => {
                        WorkerRequest::RestorePluginDefaults { command }
                    }
                    _ => unreachable!(),
                };
                let reply = match self.exchange(&request).await {
                    Ok(reply) => reply,
                    Err(error) => {
                        let error = format!("Plugin settings could not be confirmed: {error}");
                        return Err(self.release_after_fault(error, false).await);
                    }
                };
                let error = reply.error.clone();
                if let Err(error) = self.readback(reply) {
                    return Err(self.release_after_fault(error, false).await);
                }
                if let Some(error) = error {
                    return Err(error);
                }
            }
            RigAudioAction::Control { command } => {
                if self.state.phase != AudioPhase::Running {
                    return Err("Mixed audio is not running".into());
                }
                let reply = match self.exchange(&WorkerRequest::Control { command }).await {
                    Ok(r) => r,
                    Err(e) => return Err(self.fault(e).await),
                };
                let error = reply.error.clone();
                if let Err(e) = self.readback(reply) {
                    return Err(self.fault(e).await);
                }
                if let Some(e) = error {
                    return Err(e);
                }
            }
            RigAudioAction::HostUtility { command } => {
                if self.state.phase != AudioPhase::Running {
                    return Err("Mixed audio is not running".into());
                }
                let reply = match self
                    .exchange(&WorkerRequest::HostUtility {
                        command: command.clone(),
                    })
                    .await
                {
                    Ok(reply) => reply,
                    Err(error) => return Err(self.fault(error).await),
                };
                let monitor = reply
                    .telemetry
                    .monitoring
                    .ok_or("Missing input monitoring readback")?;
                let error = reply.error.clone();
                if let Err(error) = self.readback(reply) {
                    return Err(self.fault(error).await);
                }
                if let Some(error) = error {
                    return Err(error);
                }
                self.state
                    .configured
                    .as_mut()
                    .ok_or("Missing mixed configuration")?
                    .stream
                    .hear_yourself = monitor.hear_yourself;
                self.levels.follow_mute(&monitor);
                if let Some(levels) = self.levels.confirm(&command, monitor.levels)?
                    && let Some(configured) = self.state.configured.as_mut()
                {
                    configured.stream.levels = levels;
                }
                self.confirmed = self.whole_configuration();
                if matches!(
                    command,
                    oxidal_audio::tools::HostUtility::HearYourself { .. }
                ) {
                    self.schedule_recovery();
                }
                if command.is_metronome_sync() {
                    self.publish();
                } else {
                    self.changed();
                }
            }
            RigAudioAction::Midi { settings } => {
                if self.state.phase != AudioPhase::Running {
                    return Err("Mixed audio is not running".into());
                }
                if let Some(settings) = &settings {
                    settings.validate()?;
                }
                let previous = self
                    .state
                    .configured
                    .as_ref()
                    .and_then(|configured| configured.midi.clone());
                let reply = match self
                    .exchange(&WorkerRequest::Midi {
                        settings: settings.clone(),
                    })
                    .await
                {
                    Ok(reply) => reply,
                    Err(error) => return Err(self.fault(error).await),
                };
                let error = reply.error.clone();
                if let Err(error) = self.readback(reply) {
                    return Err(self.fault(error).await);
                }
                if let Some(error) = error {
                    return Err(error);
                }
                let entry = oxidal_presets::LibraryReference {
                    kind: oxidal_presets::LibraryKind::Rig,
                    id: self
                        .state
                        .configured
                        .as_ref()
                        .ok_or("Missing mixed configuration")?
                        .revision
                        .clone(),
                };
                let stored = match settings.clone() {
                    Some(settings) => self.midi_map.configure(entry, settings),
                    None => self.midi_map.disable(),
                };
                if let Err(error) = stored {
                    if let Ok(reply) = self
                        .exchange(&WorkerRequest::Midi { settings: previous })
                        .await
                    {
                        let _ = self.readback(reply);
                    }
                    return Err(error.to_string());
                }
                self.state.configured.as_mut().unwrap().midi = settings;
                self.confirmed = self.whole_configuration();
                self.schedule_recovery();
                self.changed();
            }
            RigAudioAction::MidiLearn { on } => {
                if self.state.phase != AudioPhase::Running {
                    return Err("Mixed audio is not running".into());
                }
                let reply = match self.exchange(&WorkerRequest::MidiLearn { on }).await {
                    Ok(reply) => reply,
                    Err(error) => return Err(self.fault(error).await),
                };
                let error = reply.error.clone();
                if let Err(error) = self.readback(reply) {
                    return Err(self.fault(error).await);
                }
                if let Some(error) = error {
                    return Err(error);
                }
                self.changed();
            }
            RigAudioAction::MidiTest { message } => {
                if self.state.phase != AudioPhase::Running {
                    return Err("Mixed audio is not running".into());
                }
                let reply = match self.exchange(&WorkerRequest::MidiTest { message }).await {
                    Ok(reply) => reply,
                    Err(error) => return Err(self.fault(error).await),
                };
                let error = reply.error.clone();
                if let Err(error) = self.readback(reply) {
                    return Err(self.fault(error).await);
                }
                if let Some(error) = error {
                    return Err(error);
                }
                self.changed();
            }
            action @ (RigAudioAction::Scene { .. } | RigAudioAction::Morph { .. }) => {
                let request = match action {
                    RigAudioAction::Morph { command } => WorkerRequest::Morph { command },
                    RigAudioAction::Scene { command } => WorkerRequest::Scene { command },
                    _ => unreachable!(),
                };
                if self.state.phase != AudioPhase::Running {
                    return Err("Mixed audio is not running".into());
                }
                let reply = match self.exchange(&request).await {
                    Ok(r) => r,
                    Err(e) => return Err(self.fault(e).await),
                };
                let error = reply.error.clone();
                if let Err(e) = self.readback(reply) {
                    return Err(self.fault(e).await);
                }
                if let Some(e) = error {
                    return Err(e);
                }
            }
            RigAudioAction::Branch { command } => {
                if self.state.phase != AudioPhase::Running {
                    return Err("Mixed audio is not running".into());
                }
                let reply = match self.exchange(&WorkerRequest::Branch { command }).await {
                    Ok(r) => r,
                    Err(e) => return Err(self.fault(e).await),
                };
                let error = reply.error.clone();
                if let Err(e) = self.readback(reply) {
                    return Err(self.fault(e).await);
                }
                if let Some(e) = error {
                    return Err(e);
                }
            }
            RigAudioAction::StompGroup { command } => {
                if self.state.phase != AudioPhase::Running {
                    return Err("Mixed audio is not running".into());
                }
                let reply = match self.exchange(&WorkerRequest::StompGroup { command }).await {
                    Ok(reply) => reply,
                    Err(error) => return Err(self.fault(error).await),
                };
                let error = reply.error.clone();
                if let Err(error) = self.readback(reply) {
                    return Err(self.fault(error).await);
                }
                if let Some(error) = error {
                    return Err(error);
                }
            }
            RigAudioAction::BranchSleep { command } => {
                if self.state.phase != AudioPhase::Running {
                    return Err("Mixed audio is not running".into());
                }
                let reply = match self.exchange(&WorkerRequest::BranchSleep { command }).await {
                    Ok(reply) => reply,
                    Err(error) => return Err(self.fault(error).await),
                };
                let error = reply.error.clone();
                if let Err(error) = self.readback(reply) {
                    return Err(self.fault(error).await);
                }
                if let Some(error) = error {
                    return Err(error);
                }
            }
            RigAudioAction::Eq { command } => {
                if self.state.phase != AudioPhase::Running {
                    return Err("Mixed audio is not running".into());
                }
                let reply = match self.exchange(&WorkerRequest::Eq { command }).await {
                    Ok(r) => r,
                    Err(e) => return Err(self.fault(e).await),
                };
                let error = reply.error.clone();
                if let Err(e) = self.readback(reply) {
                    return Err(self.fault(e).await);
                }
                if let Some(e) = error {
                    return Err(e);
                }
            }
            RigAudioAction::Model { command } => {
                if self.state.phase != AudioPhase::Running {
                    return Err("Mixed audio is not running".into());
                }
                let armed = self
                    .state
                    .control
                    .as_ref()
                    .and_then(|control| control.native_bypass_armed.as_ref())
                    .is_some_and(|rows| rows.iter().any(|row| row.node == command.node));
                if armed
                    && let oxidal_audio::lifecycle::ModelOperation::Prepare { assignment } =
                        command.operation
                {
                    self.prepare_native_edit(
                        command.node,
                        &command.session,
                        command.expected_revision,
                        PreparedNativeEdit::Model { assignment },
                    )
                    .await?;
                    return Ok(());
                }
                let reply = match self.exchange(&WorkerRequest::Model { command }).await {
                    Ok(r) => r,
                    Err(e) => return Err(self.fault(e).await),
                };
                let error = reply.error.clone();
                if let Err(e) = self.readback(reply) {
                    return Err(self.fault(e).await);
                }
                if let Some(e) = error {
                    return Err(e);
                }
            }
            RigAudioAction::Switch { command } => {
                if self.state.phase != AudioPhase::Running {
                    return Err("Mixed audio is not running".into());
                }
                let target = command.revision.clone();
                let old = self
                    .state
                    .configured
                    .as_ref()
                    .ok_or("No mixed configuration")?
                    .clone();
                let index = old
                    .prepared
                    .iter()
                    .position(|p| p.revision == target)
                    .ok_or("Select a prepared alternative")?;
                let midi = self
                    .midi_map
                    .settings(Some(&oxidal_presets::LibraryReference {
                        kind: oxidal_presets::LibraryKind::Rig,
                        id: target.clone(),
                    }))
                    .map_err(|error| error.to_string())?;
                let request = match &scene {
                    Some(scene) => WorkerRequest::RecallSwitch {
                        command,
                        scene: scene.clone(),
                        midi: midi.clone(),
                    },
                    None => WorkerRequest::Switch { command },
                };
                let reply = match self.exchange(&request).await {
                    Ok(reply) => reply,
                    Err(e) => return Err(self.fault(e).await),
                };
                if let Some(error) = reply.error.clone() {
                    if let Err(e) = self.readback(reply) {
                        return Err(self.fault(e).await);
                    }
                    return Err(error);
                }
                if reply.control.source_revision != target
                    || scene.as_ref().is_some_and(|id| {
                        reply.control.scene.as_ref() != Some(id)
                            || reply.control.scene_transitioning
                    })
                    || self
                        .state
                        .control
                        .as_ref()
                        .is_none_or(|c| c.session == reply.control.session)
                    || reply.processed_frames <= self.state.processed_frames
                {
                    return Err(self.fault("Unconfirmed resident switch".into()).await);
                }
                let mut settings = old;
                settings.recall = self.state.control.as_ref().map(|c| c.recall());
                settings.select_prepared(index);
                settings.midi = midi;
                self.state.configured = Some(settings);
                self.state.control = None;
                // An isolated export retains its source-session receipt even
                // while another resident is sounding.
                if let Err(e) = self.readback(reply) {
                    return Err(self.fault(e).await);
                }
                if scene.is_some() {
                    return Ok(());
                }
                let midi = self
                    .state
                    .configured
                    .as_ref()
                    .and_then(|configured| configured.midi.clone());
                let reply = match self.exchange(&WorkerRequest::Midi { settings: midi }).await {
                    Ok(reply) => reply,
                    Err(error) => return Err(self.fault(error).await),
                };
                let error = reply.error.clone();
                if let Err(error) = self.readback(reply) {
                    return Err(self.fault(error).await);
                }
                if let Some(error) = error {
                    return Err(error);
                }
            }
            RigAudioAction::CopyPlaying { name, copy_id } => {
                self.save(name, None, Some(copy_id), false).await?
            }
            RigAudioAction::Save { name, working } => self.save(name, None, None, working).await?,
            RigAudioAction::SaveVersion { name, target } => {
                self.save(name, Some(target), None, false).await?
            }
            RigAudioAction::SetBoot { enabled } => {
                if enabled {
                    if self.model_pending() {
                        return Err("Finish model preparation before boot capture".into());
                    }
                    if self.state.phase != AudioPhase::Running {
                        return Err(
                            "Start and verify mixed audio before enabling boot playback".into()
                        );
                    }
                    self.boot.set(Choice::Mixed {
                        scene: None,
                        settings: self.confirmed.clone().ok_or("No confirmed mixed session")?,
                    })?;
                } else {
                    self.boot.clear(Role::Mixed)?;
                }
                self.state.start_on_boot = self.boot.enabled(Role::Mixed);
                self.changed();
            }
        }
        Ok(())
    }
    /// What Last session opens at power-on. An unsaved copy comes back with the
    /// knob changes that were on the card, or as the saved preset it was made
    /// from when its files are gone.
    fn reopen(&mut self, settings: StartRig, scene: Option<String>) -> (StartRig, Option<String>) {
        if !self.boot.follows() {
            return (settings, scene);
        }
        let opened =
            crate::audio_boot::reopen(&self.root, settings, scene, self.confirmed.as_ref());
        if opened.original {
            self.restored_error = Some(
                "Your unsaved copy could not be opened. The saved preset it was made from plays instead."
                    .into(),
            );
        }
        (opened.settings, opened.scene)
    }
    fn wait_for_device(&mut self, settings: StartRig, scene: Option<String>) {
        let missing = !crate::device_wait::present(&settings.stream.output.endpoint);
        let stream = settings.stream.clone();
        self.resume = Some(crate::device_wait::Wait::new(
            (settings, scene),
            &stream,
            missing,
        ));
        self.state.waiting_for_device = missing;
    }
    fn cancel_wait(&mut self) {
        self.resume = None;
        self.state.waiting_for_device = false;
    }
    /// Starts the waiting session once its interface is listed again.
    async fn resume_after_fault(&mut self) {
        if self.state.phase == AudioPhase::Running {
            if self.resume.is_some() {
                self.cancel_wait();
            }
            return;
        }
        if self.worker.is_some() {
            // A spawned worker still has to open ALSA and confirm processed frames.
            return;
        }
        let Some(wait) = self.resume.as_mut() else {
            return;
        };
        let due = wait.due(Instant::now(), crate::device_wait::present);
        if wait.missing != self.state.waiting_for_device {
            self.state.waiting_for_device = wait.missing;
            self.changed();
        }
        let Some((settings, scene)) = due else {
            return;
        };
        self.state.waiting_for_device = false;
        if let Err(error) = self.start_with_scene(settings, None, scene).await {
            self.fault(error).await;
        }
    }
    async fn poll(&mut self) {
        if !self.change.active() {
            self.resume_after_fault().await;
        }
        if self.worker.is_some() {
            if self.state.phase == AudioPhase::Failed {
                if self.release().await.is_ok() {
                    self.publish();
                }
            } else if self.state.phase == AudioPhase::Starting {
                self.poll_preparing().await;
            } else {
                let previous_events = self
                    .state
                    .control
                    .as_ref()
                    .map_or(0, |control| control.midi.events);
                // Install the mappings for all prepared rigs in one batch. The worker
                // then handles each pedal movement without waiting for this poll.
                let generation = self
                    .morphs
                    .generation
                    .load(std::sync::atomic::Ordering::Acquire);
                let key = (
                    self.state
                        .control
                        .as_ref()
                        .map(|c| c.session.clone())
                        .unwrap_or_default(),
                    generation,
                    self.midi_map.generation(),
                );
                let mut request = WorkerRequest::Status;
                if self.morph_sent.as_ref() != Some(&key)
                    && let Ok(map) = self.midi_map.snapshot()
                {
                    let profiles = self.morphs.worker_profiles(&map);
                    if !profiles.is_empty()
                        || self
                            .morph_sent
                            .as_ref()
                            .is_some_and(|old| old.1 != generation || old.2 != key.2)
                    {
                        request = WorkerRequest::MorphProfiles { profiles };
                    }
                    self.morph_sent = Some(key);
                }
                let result = match self.exchange(&request).await {
                    Ok(r) if r.error.is_none() => self.readback(r),
                    Ok(_) => Err("Invalid mixed status reply".into()),
                    Err(e) => Err(e),
                };
                if let Err(e) = result {
                    self.fault(e).await;
                } else {
                    // Startup is announced before the worker opens its MIDI inputs.
                    // Arm once on the first status poll, before routing its first press.
                    // A cancelled load drops its worker and the pending selection with it.
                    if self
                        .worker
                        .as_mut()
                        .is_some_and(|w| std::mem::take(&mut w.arm_scenes))
                        && let Ok(map) = self.midi_map.snapshot()
                    {
                        crate::midi_recall::arm_start(&self.midi.action, &map, &self.state);
                    }
                    self.forward_midi(previous_events);
                }
            }
        }
        if self.state.phase == AudioPhase::Running {
            let nodes: Vec<_> = self
                .state
                .control
                .as_ref()
                .map(|s| {
                    s.authoring
                        .iter()
                        .filter(|r| r.status.tools.active() || r.status.gesture.is_some())
                        .map(|r| r.node.clone())
                        .collect()
                })
                .unwrap_or_default();
            for node in nodes {
                let cursor = self.state.control.as_ref().unwrap();
                let command = AuthoringCommand {
                    session: cursor.session.clone(),
                    expected_revision: cursor.revision,
                    node,
                    action: oxidal_audio::structure::AuthoringAction::Utility {
                        command: oxidal_audio::tools::Command::Poll,
                    },
                    scope: Default::default(),
                };
                match self.exchange(&WorkerRequest::Authoring { command }).await {
                    Ok(reply) => {
                        let error = reply.error.clone();
                        if let Err(error) = self.readback(reply) {
                            self.fault(error).await;
                            break;
                        }
                        if let Some(error) = error {
                            self.state.error = Some(error);
                            self.publish();
                        }
                    }
                    Err(error) => {
                        self.fault(error).await;
                        break;
                    }
                }
            }
        }
        self.poll_export().await;
        if self.recovery_saving
            && let Some(result) = self.recovery_saver.finished()
        {
            self.recovery_saving = false;
            self.recovery_result(result);
        }
        if self.recovery_due.is_some_and(|due| due <= Instant::now()) {
            self.checkpoint();
        }
    }
}
impl RigPlayback {
    pub fn new(
        config: &Config,
        policy: Arc<Policy>,
        protect: Arc<crate::protect::Protect>,
        levels: Arc<crate::levels::Levels>,
        context: OwnerContext,
        midi_map: Arc<oxidal_presets::MidiMapStore>,
        midi: MidiOutputs,
    ) -> Result<Self, String> {
        let OwnerContext {
            library_access,
            change,
            protect: _,
        } = context;

        if config
            .rig_worker
            .as_ref()
            .is_some_and(|p| !p.is_absolute() || !p.is_file())
        {
            return Err("Mixed worker must be a configured absolute executable".into());
        }
        let boot = policy.snapshot();
        let recovery_path = config.preset_dir.join("last-rig-session.json");
        let recovery = Recovery::read(&recovery_path);
        let file = recovery_path.clone();
        let recovery_saver = Arc::new(Saver::new(move |recovery: Recovery| recovery.write(&file)));
        let recovery_error = recovery.as_ref().err().cloned();
        let recovered = recovery.ok().flatten().map(|r| r.settings);
        let initial = RigAudioState {
            start_on_boot: policy.enabled(Role::Mixed),
            waiting_for_device: false,
            session: format!(
                "rig-owner-{}-{}",
                std::process::id(),
                std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .map_err(|e| e.to_string())?
                    .as_nanos()
            ),
            revision: 0,
            phase: if config.rig_worker.is_some() {
                AudioPhase::Stopped
            } else {
                AudioPhase::Unavailable
            },
            configured: recovered.clone(),
            recovery_error,
            control: None,
            telemetry: None,
            processed_frames: 0,
            device_owned: false,
            error: None,
            save: None,
        };
        let (updates, state) = watch::channel(initial.clone());
        let (progress, loading) = crate::bank_loading::Progress::new();
        let (commands, mut receiver) =
            mpsc::channel::<OwnerMessage<RigAudioCommand, RigAudioState>>(1);
        let (forget, mut forgotten) = mpsc::channel::<crate::library_removal::Forget>(1);
        let (protection, mut protection_updates) = mpsc::channel::<crate::protect::Update>(1);
        let morphs = Arc::new(crate::morph::Store::load(
            config.preset_dir.join("morph.json"),
        ));
        let mut owner = Owner {
            morphs: morphs.clone(),
            morph_sent: None,
            change: change.clone(),
            protect,
            following: false,
            levels,
            midi_map,
            midi,
            boot: policy.clone(),
            executable: config.rig_worker.clone(),
            media_dir: config.media_dir.clone(),
            root: config.preset_dir.join("bundles"),
            runtime: config.preset_dir.join("rig-runtime"),
            worker: None,
            export: None,
            saved: None,
            timed: None,
            rollback: None,
            restored_error: None,
            failed_bank: None,
            recovery_path,
            confirmed: recovered,
            follow_preparation: None,
            recovery_due: None,
            recovery_saver: recovery_saver.clone(),
            recovery_saving: false,
            resume: None,
            state: initial,
            updates,
            loading: progress,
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
                Ok(Some(Choice::Mixed { settings, scene })) if owner.executable.is_some() => {
                    let (settings, scene) = owner.reopen(settings, scene);
                    owner.wait_for_device(settings.clone(), scene.clone());
                    if let Err(error) = owner.start_with_scene(settings, None, scene).await {
                        owner.fault(error).await;
                        if owner.state.waiting_for_device {
                            owner.phase(AudioPhase::Stopped, None);
                        }
                    }
                }
                // The shared boot error remains recoverable without changing PCM state.
                _ => (),
            }
            drop(boot_access);
            let mut interval = tokio::time::interval(Duration::from_millis(200));
            interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
            loop {
                tokio::select! {biased;
                    _=async{match shutdown.as_mut(){Some(s)=>{if !*s.borrow(){let _=s.changed().await;}},None=>std::future::pending::<()>().await}}=>break,
                    request = forgotten.recv() => match request { Some((entry, reply)) => { let _ = reply.send(owner.forget(&entry)); }, None => break },
                    update = protection_updates.recv() => match update { Some((on, reply)) => { let _ = reply.send(owner.set_protect(on).await); }, None => break },
                    item=receiver.recv()=>match item{Some((command,response,_access))=>{let _=response.send(owner.request(command).await);},None=>break},
                    _=interval.tick()=>{if let Ok(_access) = owner_access.clone().try_read_owned() { owner.poll().await; } else if owner.change.active() && owner.state.phase == AudioPhase::Starting { owner.poll_preparing().await; }},
                }
            }
            drop(receiver);
            drop(forgotten);
            let _shutdown_access = owner_access.clone().read_owned().await;
            owner.checkpoint();
            let _ = owner.recovery_saver.settle();
            let _ = owner.boot.settle();
            let _ = owner.levels.settle();
            while owner.worker.is_some() || owner.export.is_some() {
                let _ = owner.release().await;
                let _ = owner.cancel_export().await;
                if owner.worker.is_some() || owner.export.is_some() {
                    tokio::time::sleep(Duration::from_secs(1)).await;
                }
            }
            done.send_replace(true);
        });
        Ok(Self {
            morphs,
            change,
            boot: policy,
            recovery_saver,
            library_access,
            forget,
            protection,
            finished,
            commands,
            state,
            loading,
            executable: config.rig_worker.clone(),
            preset_dir: config.preset_dir.clone(),
        })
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
    /// Finish background saves of the files that a library removal may move.
    pub(super) fn settle(&self) {
        let _ = self.recovery_saver.settle();
        let _ = self.boot.settle();
    }
    pub(super) fn subscribe(&self) -> watch::Receiver<RigAudioState> {
        self.state.clone()
    }
    pub(super) fn loading(&self) -> &watch::Receiver<crate::bank_loading::BankLoading> {
        &self.loading
    }
    pub fn snapshot(&self) -> RigAudioState {
        let mut state = self.state.borrow().clone();
        state.start_on_boot = self.boot.enabled(Role::Mixed);
        state
    }
    pub(crate) async fn dispatch(&self, command: RigAudioCommand) -> Reply {
        let access = self.action_access(&command).await;
        self.send(OwnerRequest::Action(command), access).await
    }

    /// The level that belongs to a sound, on either side of its change.
    pub(crate) async fn follow_level(&self, command: RigAudioCommand) -> Reply {
        let access = self.action_access(&command).await;
        self.send_recall(OwnerRequest::Follow(command), access)
            .await
    }

    /// A step of a confirmed recall. Unlike `dispatch`, it waits briefly for
    /// the owner's queue slot instead of failing behind a background update.
    pub(super) async fn dispatch_recall(&self, command: RigAudioCommand) -> Reply {
        let access = self.action_access(&command).await;
        self.send_recall(OwnerRequest::Action(command), access)
            .await
    }

    async fn action_access(
        &self,
        command: &RigAudioCommand,
    ) -> Option<tokio::sync::OwnedRwLockReadGuard<()>> {
        if matches!(command.action, RigAudioAction::Stop)
            && self.change.allows_stop(AudioChangeOwner::Mixed)
        {
            None
        } else {
            Some(self.library_access.clone().read_owned().await)
        }
    }

    pub(super) async fn check_occurrence(&self, request: &OccurrenceStart) -> Result<(), String> {
        self.check_candidate("--check-occurrence", encode(request)?)
            .await
    }

    pub(super) async fn check_rig(
        &self,
        request: &WorkingRigCheck,
    ) -> Result<Option<Recall>, String> {
        self.check_candidate("--check-rig", encode(request)?).await
    }

    async fn check_candidate<T: serde::de::DeserializeOwned>(
        &self,
        mode: &str,
        input_bytes: Vec<u8>,
    ) -> Result<T, String> {
        let root = self.preset_dir.join("bundles");
        let runtime = self.preset_dir.join("rig-runtime/prepare-check");
        std::fs::create_dir_all(&runtime).map_err(|error| error.to_string())?;
        let runtime = runtime.canonicalize().map_err(|error| error.to_string())?;
        let mut child = tokio::process::Command::new(
            self.executable.as_ref().ok_or("Mixed worker unavailable")?,
        )
        .arg(mode)
        .env("OXIDAL_BUNDLE_STORE", root)
        .env("OXIDAL_PRESET_DIR", &self.preset_dir)
        .env("OXIDAL_QUALIFICATION_DATA", runtime)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::inherit())
        .kill_on_drop(true)
        .spawn()
        .map_err(|error| error.to_string())?;
        let result = tokio::time::timeout(Duration::from_secs(25), async {
            let mut input = child.stdin.take().ok_or("Missing recall check input")?;
            input
                .write_all(&input_bytes)
                .await
                .map_err(|error| error.to_string())?;
            drop(input);
            let mut output = Vec::new();
            child
                .stdout
                .take()
                .ok_or("Missing recall check output")?
                .take(2049)
                .read_to_end(&mut output)
                .await
                .map_err(|error| error.to_string())?;
            if output.len() > 2048
                || !child
                    .wait()
                    .await
                    .map_err(|error| error.to_string())?
                    .success()
            {
                return Err("Rig preparation failed".into());
            }
            serde_json::from_slice::<Result<T, String>>(&output)
                .map_err(|_| "Invalid rig preparation reply")?
        })
        .await
        .unwrap_or_else(|_| Err("Rig preparation timed out".into()));
        if result.is_err() {
            let _ = child.start_kill();
            let _ = child.wait().await;
        }
        result
    }

    pub(super) async fn dispatch_occurrence(
        &self,
        action: RigAudioCommand,
        scene: String,
    ) -> Reply {
        let access = self.library_access.clone().read_owned().await;
        self.send_recall(OwnerRequest::Occurrence { action, scene }, Some(access))
            .await
    }

    /// A sound change that begins when the song reaches `song`, or now.
    pub(super) async fn dispatch_at(
        &self,
        action: RigAudioCommand,
        scene: Option<String>,
        song: Option<oxidal_engine::protocol::SongTime>,
    ) -> Reply {
        let access = self.library_access.clone().read_owned().await;
        let request = match (song, scene) {
            (Some(song), scene) => OwnerRequest::Timed {
                action,
                scene,
                song,
            },
            (None, Some(scene)) => OwnerRequest::Occurrence { action, scene },
            (None, None) => OwnerRequest::Action(action),
        };
        self.send_recall(request, Some(access)).await
    }

    pub(super) async fn confirm_occurrence(
        &self,
        target: &str,
        scene: &str,
        session: Option<&str>,
    ) -> Reply {
        let mut watch = self.state.clone();
        let limit = if watch
            .borrow()
            .configured
            .as_ref()
            .is_some_and(|rig| !rig.prepared.is_empty())
        {
            BANK_LIMIT
        } else {
            STARTUP_STALL
        };
        let confirm = async {
            loop {
                let state = watch.borrow_and_update().clone();
                let still_target = state
                    .configured
                    .as_ref()
                    .is_some_and(|s| s.revision == target);
                if !still_target
                    || !matches!(state.phase, AudioPhase::Starting | AudioPhase::Running)
                {
                    return Err(state
                        .error
                        .unwrap_or_else(|| "Starting scene was not confirmed".into()));
                }
                if let Some(control) = &state.control {
                    if session.is_some_and(|expected| control.session != expected) {
                        return Err("Playing rig changed during scene recall".into());
                    }
                    if !control.scene_transitioning && state.phase == AudioPhase::Running {
                        return if control.scene.as_deref() == Some(scene) {
                            Ok(state)
                        } else {
                            Err(control
                                .branch_sleep
                                .as_ref()
                                .and_then(|sleep| sleep.message.clone())
                                .unwrap_or_else(|| "Starting scene was not confirmed".into()))
                        };
                    }
                }
                watch
                    .changed()
                    .await
                    .map_err(|_| "Mixed audio owner stopped")?;
            }
        };
        tokio::time::timeout(limit + Duration::from_secs(2), confirm)
            .await
            .unwrap_or_else(|_| Err("Starting scene confirmation timed out".into()))
    }

    pub(super) async fn set_host_tempo(
        &self,
        worker_session: String,
        bpm: Option<f32>,
        tap_note: Option<oxidal_lv2::TapNote>,
    ) -> Result<(), String> {
        self.send(
            OwnerRequest::Tempo {
                worker_session,
                bpm,
                tap_note,
            },
            None,
        )
        .await
        .map(|_| ())
    }

    pub(super) async fn dispatch_change(&self, request: OwnerRequest<RigAudioCommand>) -> Reply {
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
        request: OwnerRequest<RigAudioCommand>,
        access: Option<tokio::sync::OwnedRwLockReadGuard<()>>,
    ) -> Reply {
        let (response, received) = oneshot::channel();
        let message = (request, response, access);
        crate::audio_change::enqueue(&self.commands, message).await?;
        self.receipt(received).await
    }

    async fn send_recall(
        &self,
        request: OwnerRequest<RigAudioCommand>,
        access: Option<tokio::sync::OwnedRwLockReadGuard<()>>,
    ) -> Reply {
        let (response, received) = oneshot::channel();
        let message = (request, response, access);
        crate::audio_change::enqueue_within(
            &self.commands,
            message,
            crate::audio_change::RECALL_ADMISSION,
        )
        .await?;
        self.receipt(received).await
    }

    async fn receipt(&self, received: oneshot::Receiver<Reply>) -> Reply {
        let mut state = received.await.map_err(|_| "Audio owner stopped")??;
        state.start_on_boot = self.boot.enabled(Role::Mixed);
        Ok(state)
    }
}
pub(super) async fn state(State(shared): State<Arc<Shared>>) -> Json<RigAudioState> {
    Json(shared.rig_playback.snapshot())
}
/// The pre-fade gain change is itself a revisioned owner command. Only
/// advance the caller's revision on that command's own receipt. Never rebase
/// onto a fresh snapshot that could include another player's edit.
/// @see docs/audio.md
pub(crate) async fn prepare_gain(
    shared: &Shared,
    request: &mut RigAudioCommand,
    starting_scene: Option<&str>,
) -> Result<bool, String> {
    let (levels, session, revision) = match &request.action {
        RigAudioAction::Scene { command } => (
            crate::boosts::lead(shared, &command.scene).await,
            &command.session,
            command.expected_revision,
        ),
        RigAudioAction::Switch { command } => (
            crate::boosts::lead_bank(shared, &command.revision, starting_scene).await,
            &command.session,
            command.expected_revision,
        ),
        _ => return Ok(false),
    };
    let Some(levels) = levels else {
        return Ok(false);
    };
    let state = shared.rig_playback.snapshot();
    if !state
        .control
        .as_ref()
        .is_some_and(|c| &c.session == session && c.revision == revision)
    {
        return Err("Scene control changed; refresh status".into());
    }
    let result = shared
        .rig_playback
        .follow_level(RigAudioCommand {
            session: request.session.clone(),
            expected_revision: request.expected_revision,
            action: RigAudioAction::HostUtility {
                command: oxidal_audio::tools::HostUtility::Levels { levels },
            },
        })
        .await?;
    request.expected_revision = result.revision;
    Ok(true)
}

pub(super) async fn command(
    State(shared): State<Arc<Shared>>,
    body: Result<Json<RigAudioCommand>, JsonRejection>,
) -> Response {
    let Ok(Json(mut command)) = body else {
        return failure(StatusCode::BAD_REQUEST, "invalid_rig_audio_command");
    };
    let safety_stop = matches!(command.action, RigAudioAction::Stop)
        && shared.audio_change.allows_stop(AudioChangeOwner::Mixed);
    if !safety_stop
        && let Some(reason) = shared.protect.refuse(crate::protect::rig(
            &command.action,
            shared.rig_playback.snapshot().phase,
        ))
    {
        return crate::protect::locked(reason);
    }
    crate::blends::apply(&shared, &mut command).await;
    let lowered = match prepare_gain(&shared, &mut command, None).await {
        Ok(value) => value,
        Err(e) => return failure(StatusCode::CONFLICT, &e),
    };
    let prior_midi = if matches!(command.action, RigAudioAction::Switch { .. }) {
        shared.rig_playback.snapshot().control.map(|c| c.midi)
    } else {
        None
    };
    // Like footswitch recalls, a tap may arrive while the tempo follower
    // holds the queue slot. Keep the original session and revision guards.
    let result = match command.action {
        RigAudioAction::Switch { .. }
        | RigAudioAction::Scene { .. }
        | RigAudioAction::HostUtility {
            command: oxidal_audio::tools::HostUtility::OutputMute { .. },
        } => shared.rig_playback.dispatch_recall(command).await,
        _ => shared.rig_playback.dispatch(command).await,
    };
    if let (Some(previous), Ok(state)) = (prior_midi, &result) {
        crate::midi_recall::direct_selection(&shared, &previous, state);
    }
    if result.is_ok() || lowered {
        // Also restore the previous level if the scene was refused.
        crate::boosts::follow(&shared).await;
    }
    match result {
        // Applying a boost advances the revision: answer with the state after it.
        Ok(_) => Json(shared.rig_playback.snapshot()).into_response(),
        Err(e) => failure(StatusCode::CONFLICT, &e),
    }
}

/// Why the bank cannot be prepared yet. A rig that is only ringing out is named,
/// because a held effect on it can last until the player turns it off.
fn bank_wait(control: Option<&oxidal_engine::protocol::Snapshot>) -> String {
    match control.and_then(|c| c.prepared.iter().find(|p| p.tail)) {
        Some(rig) => format!(
            "{} is still ringing. Wait for it to end, then try again. If Hold or Freeze is on, play that rig and turn it off first.",
            rig.name
        ),
        None => "Wait for the current rig and its transitions to finish preparing".into(),
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;

    #[tokio::test]
    async fn a_refused_save_gives_the_reason() {
        let said: &[u8] = br#"{"error":"Saved model identities differ"}"#;
        assert_eq!(
            refused_save(Some(said)).await,
            "The preset was not saved: Saved model identities differ. What you hear has not changed."
        );
        for silent in [&b""[..], b"thread panicked", br#"{"error":" "}"#] {
            assert_eq!(
                refused_save(Some(silent)).await,
                "The preset was not saved. What you hear has not changed."
            );
        }
    }

    #[tokio::test(start_paused = true)]
    async fn bank_progress_allows_a_slow_start_but_only_audio_confirms_it() {
        let (mut sender, reader) = tokio::io::duplex(4096);
        let control = serde_json::from_value(serde_json::json!({
            "modified":false,"session":"worker","revision":1,"source_revision":"b".repeat(64),
            "controls":[],"buffer_bytes":0,"latency_frames":0,
            "midi":{"input_ports":[],"connected":false,"events":0,"learning":false}
        }))
        .unwrap();
        let reply = WorkerReply {
            control,
            telemetry: Default::default(),
            processed_frames: 128,
            error: None,
        };
        let worker = tokio::spawn(async move {
            for count in 1..=33 {
                tokio::time::sleep(Duration::from_secs(2)).await;
                sender
                    .write_all(bank_progress(count).as_bytes())
                    .await
                    .unwrap();
            }
            sender.write_all(&encode(&reply).unwrap()).await.unwrap();
        });
        let result = start_worker(
            &mut tokio::io::sink(),
            &mut BufReader::new(reader),
            b"start",
            33,
            |_| {},
        )
        .await
        .unwrap();
        assert_eq!(result.processed_frames, 128);
        worker.await.unwrap();
    }

    #[tokio::test(start_paused = true)]
    async fn stalled_or_endlessly_preparing_banks_are_bounded() {
        for (residents, interval, limit) in [(1, 0, 60), (33, 0, 60), (33, 45, 120)] {
            let (mut sender, reader) = tokio::io::duplex(256);
            let start = tokio::time::Instant::now();
            let worker = tokio::spawn(async move {
                sender.write_all(b"prepared ").await.unwrap();
                if interval > 0 {
                    tokio::time::sleep(Duration::from_secs(interval)).await;
                    sender.write_all(b"1\n").await.unwrap();
                    tokio::time::sleep(Duration::from_secs(interval)).await;
                    sender.write_all(b"prepared 2\n").await.unwrap();
                }
                std::future::pending::<()>().await;
            });
            let error = start_worker(
                &mut tokio::io::sink(),
                &mut BufReader::new(reader),
                b"start",
                residents,
                |_| {},
            )
            .await
            .err()
            .unwrap();
            assert_eq!(error.failure, "Mixed startup timed out");
            assert_eq!(start.elapsed(), Duration::from_secs(limit));
            worker.abort();
        }
    }

    #[tokio::test]
    async fn invalid_progress_cannot_hide_failure_or_confirm_startup() {
        for (frames, reason) in [
            ("prepared 1\nprepared 1\n", "Invalid mixed worker protocol"),
            ("prepared 2\n", "Invalid mixed worker protocol"),
            ("prepared 1\n{\"failure\":\"load failed\"}\n", "load failed"),
        ] {
            let error = start_worker(
                &mut tokio::io::sink(),
                &mut frames.as_bytes(),
                b"start",
                2,
                |_| {},
            )
            .await
            .err()
            .unwrap();
            assert_eq!(error.failure, reason);
        }
    }

    #[test]
    fn a_ringing_rig_is_named_when_the_bank_must_wait() {
        let control = |tail: bool| -> oxidal_engine::protocol::Snapshot {
            serde_json::from_value(serde_json::json!({
                "modified":false,"session":"worker","revision":1,"source_revision":"b",
                "controls":[],"buffer_bytes":0,"latency_frames":0,
                "prepared":[
                    {"revision":"a","name":"Quiet rig","modified":false,"error":null},
                    {"revision":"c","name":"Held pad","modified":false,"error":null,
                     "rendering":true,"tail":tail}]
            }))
            .unwrap()
        };
        assert!(bank_wait(Some(&control(true))).starts_with("Held pad is still ringing."));
        let switching = bank_wait(Some(&control(false)));
        assert!(!switching.contains("Held pad"), "{switching}");
        assert_eq!(bank_wait(None), switching);
    }
    #[cfg(not(all(target_os = "linux", feature = "alsa")))]
    use crate::device_wait::TEST_DEVICE_MISSING;
    use std::os::unix::fs::PermissionsExt;
    static OWNER_TEST: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
    use crate::bank_loading::{BankLoadState, BankLoading};
    async fn loading_when(rig: &RigPlayback, state: BankLoadState) -> BankLoading {
        let mut loading = rig.loading().clone();
        // Progress is paced, so give an older value time to be replaced.
        tokio::time::sleep(Duration::from_millis(600)).await;
        tokio::time::timeout(
            Duration::from_secs(5),
            loading.wait_for(|value| value.state == state),
        )
        .await
        .unwrap()
        .unwrap()
        .clone()
    }
    async fn check_running_bank(rig: &RigPlayback, root: &std::path::Path) {
        let a = "a".repeat(64);
        let b = "b".repeat(64);
        let c = "c".repeat(64);
        oxidal_presets::CatalogStore::open(root.join("presets"))
            .unwrap()
            .set_keep_ready(oxidal_presets::KeepReady {
                revisions: vec![a.clone(), b.clone(), c.clone()],
                ..Default::default()
            })
            .unwrap();
        let prepare = |revisions| {
            let s = rig.snapshot();
            RigAudioCommand {
                session: s.session,
                expected_revision: s.revision,
                action: RigAudioAction::PrepareBank {
                    revisions,
                    active_position: 0,
                    library: None,
                },
            }
        };
        let original = rig.snapshot();
        for invalid in [
            vec![],
            vec![b.clone()],
            vec!["d".repeat(64)],
            vec![a.clone(), a.clone()],
        ] {
            assert!(rig.dispatch(prepare(invalid)).await.is_err());
            assert_eq!(rig.snapshot().phase, AudioPhase::Running);
            assert_eq!(rig.snapshot().revision, original.revision);
        }
        let request = prepare(vec![a.clone()]);
        assert!(!crate::protect::rig(&request.action, AudioPhase::Running));
        let stale = prepare(vec![c.clone()]);
        let starting = rig.dispatch(request).await.unwrap();
        assert_eq!(starting.phase, AudioPhase::Starting);
        let next = starting.configured.unwrap();
        assert_eq!(next.revision, b);
        assert_eq!(next.recall.unwrap().source_revision, b);
        assert_eq!(next.prepared[0].revision, a);
        assert_eq!(next.stream.input.period_frames, 128);
        assert!(rig.dispatch(stale).await.is_err());
        let wait = || async {
            let mut state = rig.state.clone();
            tokio::time::timeout(
                Duration::from_secs(5),
                state.wait_for(|s| s.phase == AudioPhase::Running),
            )
            .await
            .unwrap()
            .unwrap()
            .clone()
        };
        assert!(wait().await.error.is_none());
        let loaded = loading_when(rig, BankLoadState::Ready).await;
        assert_eq!((loaded.ready, loaded.total), (2, 2));
        assert_eq!(loaded.presets[0].revision, b, "bank order");
        assert_eq!(loaded.failure, None);
        // The fixture rejects C during startup. The owner must recover A alongside B.
        rig.dispatch(prepare(vec![c])).await.unwrap();
        let restored = wait().await;
        assert!(
            restored
                .error
                .unwrap()
                .contains("previous settings restored")
        );
        let settings = restored.configured.unwrap();
        assert_eq!(settings.revision, b);
        assert_eq!(settings.prepared[0].revision, a);
        // The bank is loaded again, and the refused change is still explained.
        let loaded = loading_when(rig, BankLoadState::Ready).await;
        assert_eq!((loaded.ready, loaded.total), (2, 2));
        assert!(loaded.presets.iter().all(|p| p.revision != "c".repeat(64)));
        assert!(loaded.failure.is_some());
    }
    /// A stopped or failed rig keeps an edited revision as its draft without
    /// opening audio; a running rig refuses it.
    #[tokio::test]
    async fn draft_changes_the_stopped_rig_without_starting_audio() {
        use serde_json::json;
        let _serial = OWNER_TEST.lock().await;
        for mode in ["stopped", "failed"] {
            let root =
                std::env::temp_dir().join(format!("oxidal-draft-{}-{mode}", std::process::id()));
            let _ = std::fs::remove_dir_all(&root);
            std::fs::create_dir_all(&root).unwrap();
            let input = json!({"endpoint":"hw:CARD=Test,DEV=0","direction":"capture","sample_rate":48000,"channels":2,"format":"s16","period_frames":128,"periods":3});
            let mut output = input.clone();
            output["direction"] = json!("playback");
            let settings: StartRig = serde_json::from_value(json!({"revision":"b".repeat(64),"stream":{"input":input,"output":output,"input_map":[0,1],"output_map":[0,1]}})).unwrap();
            let control: oxidal_engine::protocol::Snapshot = serde_json::from_value(json!({
                "modified":false,"session":"worker","revision":1,"source_revision":settings.revision,
                "controls":[],"buffer_bytes":0,"latency_frames":0
            })).unwrap();
            let mut reply = WorkerReply {
                control,
                telemetry: Default::default(),
                processed_frames: 128,
                error: (mode == "failed").then(|| "Candidate rejected".into()),
            };
            let executable = root.join("worker");
            let install_worker = |reply: &WorkerReply| {
                let reply = serde_json::to_string(reply).unwrap();
                let rejected = if mode == "stopped" { "c" } else { "never" }.repeat(64);
                std::fs::write(&executable, format!("#!/bin/sh\nwhile IFS= read -r request; do\ncase \"$request\" in *'{rejected}'*) exit 1;; esac\nsleep 0.1\nprintf '%s\\n' '{reply}'\ndone\n")).unwrap();
                std::fs::set_permissions(&executable, std::fs::Permissions::from_mode(0o700))
                    .unwrap();
            };
            install_worker(&reply);
            let (shutdown, signal) = watch::channel(false);
            let _keep = shutdown;
            let policy = Arc::new(Policy::new(root.join("presets/boot-audio.json")));
            let rig = RigPlayback::new(
                &Config {
                    debug_socket: None,
                    device_socket: None,
                    simulator: false,
                    native_worker: None,
                    audio_worker: None,
                    graph_worker: None,
                    rig_worker: Some(executable.clone()),
                    mapping_path: root.join("mapping"),
                    preset_dir: root.join("presets"),
                    media_dir: None,
                    ui_dir: root.join("ui"),
                    shutdown: Some(signal),
                },
                policy,
                Arc::new(crate::protect::Protect::new(root.join("protect.json"))),
                Arc::new(crate::levels::Levels::load(root.join("levels.json"))),
                OwnerContext {
                    library_access: Arc::new(tokio::sync::RwLock::new(())),
                    change: Arc::new(Change::default()),
                    protect: Arc::new(crate::protect::Protect::new(root.join("protect.json"))),
                },
                Arc::new(oxidal_presets::MidiMapStore::new(root.join("presets"))),
                MidiOutputs {
                    events: mpsc::channel(1).0,
                    action: watch::channel(Default::default()).0,
                },
            )
            .unwrap();
            let current = rig.snapshot();
            rig.dispatch(RigAudioCommand {
                session: current.session,
                expected_revision: current.revision,
                action: RigAudioAction::Start {
                    settings: Box::new(settings),
                },
            })
            .await
            .unwrap();
            let want = if mode == "failed" {
                AudioPhase::Failed
            } else {
                AudioPhase::Running
            };
            tokio::time::timeout(Duration::from_secs(5), async {
                while rig.snapshot().phase != want {
                    tokio::time::sleep(Duration::from_millis(25)).await;
                }
            })
            .await
            .unwrap();
            let draft = |revision: &str| {
                let s = rig.snapshot();
                RigAudioCommand {
                    session: s.session,
                    expected_revision: s.revision,
                    action: RigAudioAction::Draft {
                        revision: revision.into(),
                    },
                }
            };
            if mode == "stopped" {
                // A running rig keeps playing what it has.
                assert!(rig.dispatch(draft(&"c".repeat(64))).await.is_err());
                assert_eq!(rig.snapshot().configured.unwrap().revision, "b".repeat(64));
                check_running_bank(&rig, &root).await;
                let s = rig.snapshot();
                rig.dispatch(RigAudioCommand {
                    session: s.session,
                    expected_revision: s.revision,
                    action: RigAudioAction::Stop,
                })
                .await
                .unwrap();
                assert_eq!(rig.snapshot().phase, AudioPhase::Stopped);
            }
            let changed = rig.dispatch(draft(&"c".repeat(64))).await.unwrap();
            assert_eq!(changed.phase, want_after(mode));
            let configured = changed.configured.unwrap();
            assert_eq!(configured.revision, "c".repeat(64));
            assert!(configured.recall.is_none());
            assert_eq!(configured.stream.input.period_frames, 128);
            // Not a revision: refused, and the draft stays.
            assert!(rig.dispatch(draft("not-a-revision")).await.is_err());
            assert_eq!(rig.snapshot().configured.unwrap().revision, "c".repeat(64));
            assert_eq!(rig.snapshot().phase, want_after(mode));
            if mode == "failed" {
                // Applying a larger buffer must start recovery without a retry
                // at the buffer size that failed.
                let s = rig.snapshot();
                reply.error = None;
                reply.control.source_revision = configured.revision.clone();
                install_worker(&reply);
                let mut stream = configured.stream;
                stream.input.period_frames = 256;
                stream.output.period_frames = 256;
                let preparing = rig
                    .dispatch(RigAudioCommand {
                        session: s.session,
                        expected_revision: s.revision,
                        action: RigAudioAction::Reconfigure { stream },
                    })
                    .await
                    .unwrap();
                assert_eq!(preparing.phase, AudioPhase::Starting);
                tokio::time::timeout(Duration::from_secs(5), async {
                    while rig.snapshot().phase != AudioPhase::Running {
                        tokio::time::sleep(Duration::from_millis(25)).await;
                    }
                })
                .await
                .unwrap();
                let next = rig.snapshot().configured.unwrap();
                assert_eq!(next.revision, configured.revision);
                assert_eq!(next.stream.input.period_frames, 256);
                assert_eq!(next.stream.output.period_frames, 256);
            }
        }
        fn want_after(mode: &str) -> AudioPhase {
            if mode == "failed" {
                AudioPhase::Failed
            } else {
                AudioPhase::Stopped
            }
        }
    }
    #[tokio::test]
    async fn last_played_follows_only_successful_explicit_async_start() {
        use serde_json::json;
        let _serial = OWNER_TEST.lock().await;
        for mode in [
            "follow",
            "unsaved",
            "pinned",
            "off",
            "failed",
            "cancelled",
            "storage_failed",
        ] {
            let root = std::env::temp_dir()
                .join(format!("oxidal-follow-start-{}-{mode}", std::process::id()));
            let _ = std::fs::remove_dir_all(&root);
            std::fs::create_dir_all(&root).unwrap();
            let input = json!({"endpoint":"hw:CARD=Test,DEV=0","direction":"capture","sample_rate":48000,"channels":2,"format":"s16","period_frames":128,"periods":3});
            let mut output = input.clone();
            output["direction"] = json!("playback");
            let settings: StartRig = serde_json::from_value(json!({"revision":"b".repeat(64),"stream":{"input":input,"output":output,"input_map":[0,1],"output_map":[0,1]}})).unwrap();
            let control: oxidal_engine::protocol::Snapshot = serde_json::from_value(json!({
                "modified":false,"session":"worker","revision":1,"source_revision":settings.revision,
                "controls":[],"buffer_bytes":0,"latency_frames":0,
                "scene":"scene-1","scenes":{"fade_ms":15,"scenes":[{"id":"scene-1","name":"Clean","gains":[]},{"id":"scene-4","name":"Solo","gains":[]}]},
                "midi":{"input_ports":["hw:SINCO,0,0"],"connected":true,"events":0,"learning":false}
            })).unwrap();
            let reply = WorkerReply {
                control,
                telemetry: Default::default(),
                processed_frames: 128,
                error: (mode == "failed").then(|| "Candidate rejected".into()),
            };
            let executable = root.join("worker");
            let response = root.join("response");
            std::fs::write(&response, serde_json::to_vec(&reply).unwrap()).unwrap();
            // Real subprocess/IPC with delayed startup; no PCM or external runtime needed.
            let offline = root.join("interface-offline");
            std::fs::write(&executable, format!("#!/bin/sh\nwhile IFS= read -r request; do\nif test -e '{}' ; then exit 1; fi\nsleep 0.3\ncat '{}'\necho\ndone\n", offline.display(),response.display())).unwrap();
            std::fs::set_permissions(&executable, std::fs::Permissions::from_mode(0o700)).unwrap();
            let (shutdown, signal) = watch::channel(false);
            let policy = Arc::new(Policy::new(root.join("presets/boot-audio.json")));
            let map = Arc::new(oxidal_presets::MidiMapStore::new(root.join("presets")));
            map.replace(
                serde_json::from_value(json!({
                    "expected_revision":map.snapshot().unwrap().revision,
                    "input":"hw:SINCO,0,0","channel":1,"entries":[],
                    "bank_profiles":[{"input":"hw:SINCO,0,0","channel":1,"scenes":0,
                        "entries":[null,null,null,null],"chocolate":true,"auto_scene":true}]
                }))
                .unwrap(),
            )
            .unwrap();
            let (action, mut status) = watch::channel(Default::default());
            let rig = RigPlayback::new(
                &Config {
                    debug_socket: None,
                    device_socket: None,
                    simulator: false,
                    native_worker: None,
                    audio_worker: None,
                    graph_worker: None,
                    rig_worker: Some(executable),
                    mapping_path: root.join("mapping"),
                    preset_dir: root.join("presets"),
                    media_dir: None,
                    ui_dir: root.join("ui"),
                    shutdown: Some(signal),
                },
                policy.clone(),
                Arc::new(crate::protect::Protect::new(root.join("protect.json"))),
                Arc::new(crate::levels::Levels::load(root.join("levels.json"))),
                OwnerContext {
                    library_access: Arc::new(tokio::sync::RwLock::new(())),
                    change: Arc::new(Change::default()),
                    protect: Arc::new(crate::protect::Protect::new(root.join("protect.json"))),
                },
                map,
                MidiOutputs {
                    events: mpsc::channel(1).0,
                    action,
                },
            )
            .unwrap();
            if mode != "off" {
                let mut previous = settings.clone();
                previous.revision = "a".repeat(64);
                policy
                    .select(
                        Choice::Mixed {
                            scene: None,
                            settings: crate::audio_boot::saved_mixed(previous),
                        },
                        mode != "pinned",
                    )
                    .unwrap();
            } else {
                policy.set_follow(true).unwrap();
            }
            if mode == "unsaved" {
                oxidal_presets::CatalogStore::open(root.join("presets"))
                    .unwrap()
                    .mark_working(
                        oxidal_presets::LibraryKind::Rig,
                        &settings.revision,
                        &"a".repeat(64),
                    )
                    .unwrap();
            }
            let before = policy.startup();
            if mode == "storage_failed" {
                std::fs::create_dir(root.join("presets/boot-audio.tmp")).unwrap();
            }
            let current = rig.snapshot();
            let starting = rig
                .dispatch(RigAudioCommand {
                    session: current.session,
                    expected_revision: current.revision,
                    action: RigAudioAction::Start {
                        settings: Box::new(settings),
                    },
                })
                .await
                .unwrap();
            assert_eq!(starting.phase, AudioPhase::Starting);
            assert_eq!(policy.startup(), before);
            if mode == "cancelled" {
                rig.dispatch(RigAudioCommand {
                    session: starting.session,
                    expected_revision: starting.revision,
                    action: RigAudioAction::Stop,
                })
                .await
                .unwrap();
            } else {
                tokio::time::timeout(Duration::from_secs(5), async {
                    while rig.snapshot().phase == AudioPhase::Starting {
                        tokio::time::sleep(Duration::from_millis(25)).await;
                    }
                })
                .await
                .unwrap();
                assert_eq!(
                    rig.snapshot().phase,
                    if mode == "failed" {
                        AudioPhase::Failed
                    } else {
                        AudioPhase::Running
                    }
                );
            }
            if matches!(mode, "failed" | "cancelled") {
                assert!(status.borrow().auto_scenes.is_empty());
            } else {
                tokio::time::timeout(Duration::from_secs(5), status.changed())
                    .await
                    .unwrap()
                    .unwrap();
                let latest = status.borrow();
                assert_eq!(latest.auto_scenes.len(), 1);
                let role = &latest.auto_scenes[0];
                assert_eq!(role.rig_session, "worker");
                assert!(role.awaiting_page);
                assert_eq!(role.selected, None);
            }
            if matches!(mode, "follow" | "unsaved") {
                assert_eq!(policy.startup().target.unwrap().id, "b".repeat(64));
                assert_eq!(
                    Policy::new(root.join("presets/boot-audio.json")).startup(),
                    policy.startup()
                );
                let Some(Choice::Mixed { settings, scene }) =
                    Policy::new(root.join("presets/boot-audio.json"))
                        .snapshot()
                        .unwrap()
                else {
                    panic!("Missing startup")
                };
                assert_eq!(scene.as_deref(), Some("scene-1"));
                assert!(settings.recall.unwrap().values.is_empty());
                // A MIDI scene can settle during polling, without a preset switch.
                let mut next = reply;
                next.control.revision += 1;
                next.control.scene = Some("scene-4".into());
                next.control.scene_transitioning = true;
                let publish = |reply: &WorkerReply| {
                    let tmp = response.with_extension("tmp");
                    std::fs::write(&tmp, serde_json::to_vec(reply).unwrap()).unwrap();
                    std::fs::rename(tmp, &response).unwrap();
                };
                let scene_on_disk = || match Policy::new(root.join("presets/boot-audio.json"))
                    .snapshot()
                    .unwrap()
                {
                    Some(Choice::Mixed { scene, .. }) => scene,
                    _ => panic!("Missing startup"),
                };
                publish(&next);
                tokio::time::timeout(Duration::from_secs(5), async {
                    while !rig.snapshot().control.unwrap().scene_transitioning {
                        tokio::time::sleep(Duration::from_millis(25)).await;
                    }
                })
                .await
                .unwrap();
                assert_eq!(scene_on_disk().as_deref(), Some("scene-1"));
                next.control.scene_transitioning = false;
                publish(&next);
                tokio::time::timeout(Duration::from_secs(5), async {
                    while scene_on_disk().as_deref() != Some("scene-4") {
                        tokio::time::sleep(Duration::from_millis(25)).await;
                    }
                })
                .await
                .unwrap();
            } else {
                assert_eq!(policy.startup(), before);
            }
            if mode == "storage_failed" {
                assert!(
                    rig.snapshot()
                        .error
                        .as_deref()
                        .is_some_and(|e| e.contains("startup could not be saved"))
                );
            }
            // The portable backend lets the fake device stay enumerated while opens fail.
            #[cfg(not(all(target_os = "linux", feature = "alsa")))]
            if mode == "follow" {
                for manual_stop in [false, true] {
                    TEST_DEVICE_MISSING.set(true);
                    std::fs::write(&offline, "").unwrap();
                    tokio::time::timeout(Duration::from_secs(5), async {
                        while rig.snapshot().phase != AudioPhase::Failed {
                            tokio::time::sleep(Duration::from_millis(25)).await;
                        }
                    })
                    .await
                    .unwrap();
                    TEST_DEVICE_MISSING.set(false);
                    // Keep it offline through at least one replacement worker's startup.
                    tokio::time::sleep(Duration::from_millis(3200)).await;
                    if manual_stop {
                        let s = rig.snapshot();
                        rig.dispatch(RigAudioCommand {
                            session: s.session,
                            expected_revision: s.revision,
                            action: RigAudioAction::Stop,
                        })
                        .await
                        .unwrap();
                    }
                    std::fs::remove_file(&offline).unwrap();
                    if manual_stop {
                        tokio::time::sleep(Duration::from_secs(4)).await;
                        assert_eq!(rig.snapshot().phase, AudioPhase::Stopped);
                    } else {
                        tokio::time::timeout(Duration::from_secs(10), async {
                            while rig.snapshot().phase != AudioPhase::Running {
                                tokio::time::sleep(Duration::from_millis(25)).await;
                            }
                        })
                        .await
                        .unwrap();
                        assert_eq!(rig.snapshot().configured.unwrap().revision, "b".repeat(64));
                    }
                }
            }
            shutdown.send_replace(true);
            let mut done = rig.finished.clone();
            tokio::time::timeout(Duration::from_secs(5), async {
                while !*done.borrow_and_update() {
                    done.changed().await.unwrap();
                }
            })
            .await
            .unwrap();
            std::fs::remove_dir_all(root).unwrap();
        }
    }
    #[tokio::test]
    async fn a_failed_bank_starts_its_active_rig_alone_and_keeps_the_whole_bank() {
        use serde_json::json;
        let _serial = OWNER_TEST.lock().await;
        // "alone" plays once the bank is left out, "never" fails both ways. In
        // "named" the worker says which preset failed, in "crash" it just dies.
        for mode in ["alone", "never", "named", "crash"] {
            let root = std::env::temp_dir()
                .join(format!("oxidal-failed-bank-{}-{mode}", std::process::id()));
            let _ = std::fs::remove_dir_all(&root);
            std::fs::create_dir_all(&root).unwrap();
            let input = json!({"endpoint":"hw:CARD=Test,DEV=0","direction":"capture","sample_rate":48000,"channels":2,"format":"s16","period_frames":128,"periods":3});
            let mut output = input.clone();
            output["direction"] = json!("playback");
            let other = "c".repeat(64);
            let settings: StartRig = serde_json::from_value(json!({
                "revision":"b".repeat(64),"active_position":1,
                "prepared":[{"revision":other,"recall":null}],
                "stream":{"input":input,"output":output,"input_map":[0,1],"output_map":[0,1]}
            }))
            .unwrap();
            let control: oxidal_engine::protocol::Snapshot = serde_json::from_value(json!({
                "modified":false,"session":"worker","revision":1,"source_revision":settings.revision,
                "controls":[],"buffer_bytes":0,"latency_frames":0
            }))
            .unwrap();
            let mut reply = WorkerReply {
                control,
                telemetry: Default::default(),
                processed_frames: 128,
                error: None,
            };
            let (good, bad) = (root.join("good"), root.join("bad"));
            std::fs::write(&good, serde_json::to_vec(&reply).unwrap()).unwrap();
            reply.error = Some("Capture is missing".into());
            std::fs::write(&bad, serde_json::to_vec(&reply).unwrap()).unwrap();
            let alone = if mode == "never" { &bad } else { &good };
            let bank = match mode {
                "named" => format!(
                    r#"echo '{{"failure":"Capture is missing","preset":"{other}"}}'; exit 1"#
                ),
                "crash" => "echo 'prepared 1'; exit 1".to_owned(),
                _ => format!("answer='{}'", bad.display()),
            };
            let executable = root.join("worker");
            let starts = root.join("starts");
            std::fs::write(
                &executable,
                format!(
                    "#!/bin/sh\necho start >> '{}'\nanswer='{}'\nwhile IFS= read -r request; do\ncase \"$request\" in *{other}*) {bank} ;; esac\ncat \"$answer\"\necho\ndone\n",
                    starts.display(), alone.display()
                ),
            )
            .unwrap();
            std::fs::set_permissions(&executable, std::fs::Permissions::from_mode(0o700)).unwrap();
            let (shutdown, signal) = watch::channel(false);
            let rig = RigPlayback::new(
                &Config {
                    debug_socket: None,
                    device_socket: None,
                    simulator: false,
                    native_worker: None,
                    audio_worker: None,
                    graph_worker: None,
                    rig_worker: Some(executable),
                    mapping_path: root.join("mapping"),
                    preset_dir: root.join("presets"),
                    media_dir: None,
                    ui_dir: root.join("ui"),
                    shutdown: Some(signal),
                },
                Arc::new(Policy::new(root.join("presets/boot-audio.json"))),
                Arc::new(crate::protect::Protect::new(root.join("protect.json"))),
                Arc::new(crate::levels::Levels::load(root.join("levels.json"))),
                OwnerContext {
                    library_access: Arc::new(tokio::sync::RwLock::new(())),
                    change: Arc::new(Change::default()),
                    protect: Arc::new(crate::protect::Protect::new(root.join("protect.json"))),
                },
                Arc::new(oxidal_presets::MidiMapStore::new(root.join("presets"))),
                MidiOutputs {
                    events: mpsc::channel(1).0,
                    action: watch::channel(Default::default()).0,
                },
            )
            .unwrap();
            let whole = |state: &RigAudioState| {
                let rig = state.configured.as_ref().unwrap();
                assert_eq!(rig.revision, settings.revision);
                assert_eq!(rig.active_position, 1);
                assert_eq!(rig.prepared.len(), 1);
                assert_eq!(rig.prepared[0].revision, other);
            };
            let current = rig.snapshot();
            rig.dispatch(RigAudioCommand {
                session: current.session,
                expected_revision: current.revision,
                action: RigAudioAction::Start {
                    settings: Box::new(settings.clone()),
                },
            })
            .await
            .unwrap();
            let mut watch = rig.state.clone();
            let settled = tokio::time::timeout(
                Duration::from_secs(8),
                watch.wait_for(|s| matches!(s.phase, AudioPhase::Running | AudioPhase::Failed)),
            )
            .await
            .unwrap()
            .unwrap()
            .clone();
            // One start for the bank and one for the rig alone, never a loop.
            assert_eq!(std::fs::read_to_string(&starts).unwrap().lines().count(), 2);
            let error = settled.error.as_deref().unwrap();
            let loading = loading_when(&rig, BankLoadState::Failed).await;
            assert_eq!(loading.total, 2, "it still describes the whole bank");
            let failure = loading.failure.unwrap();
            assert_eq!(
                failure.preset.as_deref(),
                match mode {
                    "named" => Some(other.as_str()),
                    "crash" => Some(settings.revision.as_str()),
                    _ => None,
                },
            );
            if mode != "crash" {
                assert!(error.contains("Capture is missing"), "{error}");
                assert!(failure.reason.contains("Capture is missing"));
            }
            if mode != "never" {
                assert_eq!(settled.phase, AudioPhase::Running);
                assert!(error.contains("Only the active preset is ready"), "{error}");
                let playing = settled.configured.as_ref().unwrap();
                assert_eq!(playing.revision, settings.revision);
                assert!(playing.prepared.is_empty());
                let now = rig.snapshot();
                let stopped = rig
                    .dispatch(RigAudioCommand {
                        session: now.session,
                        expected_revision: now.revision,
                        action: RigAudioAction::Stop,
                    })
                    .await
                    .unwrap();
                assert_eq!(stopped.phase, AudioPhase::Stopped);
                whole(&stopped);
                loading_when(&rig, BankLoadState::Idle).await;
                // Durable recovery still names every preset in the bank.
                let saved = std::fs::read_dir(root.join("presets"))
                    .unwrap()
                    .filter_map(|entry| std::fs::read_to_string(entry.unwrap().path()).ok())
                    .any(|text| text.contains(&settings.revision) && text.contains(&other));
                assert!(saved, "recovery lost the bank");
            } else {
                assert_eq!(settled.phase, AudioPhase::Failed);
                assert!(error.contains("It then failed alone"), "{error}");
                whole(&settled);
            }
            shutdown.send_replace(true);
            let mut done = rig.finished.clone();
            tokio::time::timeout(Duration::from_secs(4), done.wait_for(|v| *v))
                .await
                .unwrap()
                .unwrap();
            std::fs::remove_dir_all(root).unwrap();
        }
    }
    /// A louder scene is reached by lowering the output first. Protect must not
    /// stop that step, or the scene cannot be played at all.
    #[tokio::test]
    async fn protect_lets_a_sound_bring_its_own_level() {
        let root = std::env::temp_dir().join(format!("oxidal-follow-{}", std::process::id()));
        std::fs::create_dir_all(&root).unwrap();
        let protect = Arc::new(crate::protect::Protect::new(root.join("protect.json")));
        let rig = RigPlayback::new(
            &Config {
                debug_socket: None,
                device_socket: None,
                simulator: false,
                native_worker: None,
                audio_worker: None,
                graph_worker: None,
                rig_worker: None,
                mapping_path: root.join("mapping"),
                preset_dir: root.join("presets"),
                media_dir: None,
                ui_dir: root.join("ui"),
                shutdown: None,
            },
            Arc::new(Policy::new(root.join("presets/boot-audio.json"))),
            protect.clone(),
            Arc::new(crate::levels::Levels::load(root.join("levels.json"))),
            OwnerContext {
                library_access: Arc::new(tokio::sync::RwLock::new(())),
                change: Arc::new(Change::default()),
                protect: protect.clone(),
            },
            Arc::new(oxidal_presets::MidiMapStore::new(root.join("presets"))),
            MidiOutputs {
                events: mpsc::channel(1).0,
                action: watch::channel(Default::default()).0,
            },
        )
        .unwrap();
        let command = |action| {
            let s = rig.snapshot();
            RigAudioCommand {
                session: s.session,
                expected_revision: s.revision,
                action,
            }
        };
        let levels = || {
            command(RigAudioAction::HostUtility {
                command: oxidal_audio::tools::HostUtility::Levels {
                    levels: Default::default(),
                },
            })
        };
        let locked = "Protect is on";
        // Nothing plays here, so every command is refused in the end. The
        // reason shows whether Protect was what stopped it.
        let open = rig.dispatch(levels()).await.unwrap_err();
        assert!(!open.contains(locked), "{open}");
        protect.set(true).unwrap();
        let by_hand = rig.dispatch(levels()).await.unwrap_err();
        assert!(by_hand.contains(locked), "{by_hand}");
        assert_eq!(rig.follow_level(levels()).await.unwrap_err(), open);
        // The route carries levels only, and a reamp still holds the rig.
        for other in [
            RigAudioAction::Restart,
            RigAudioAction::HostUtility {
                command: oxidal_audio::tools::HostUtility::OutputMute { enabled: false },
            },
        ] {
            let refused = rig.follow_level(command(other)).await.unwrap_err();
            assert_eq!(refused, "Only a level can follow a sound");
        }
        protect
            .job_flag()
            .store(true, std::sync::atomic::Ordering::SeqCst);
        let held = rig.follow_level(levels()).await.unwrap_err();
        assert_eq!(held, crate::capture::REAMP_LOCKED);
        std::fs::remove_dir_all(root).unwrap();
    }
    #[tokio::test]
    async fn preparation_is_cancellable_and_shutdown_reaps_before_releasing_device() {
        let _serial = OWNER_TEST.lock().await;
        let root =
            std::env::temp_dir().join(format!("oxidal-prepare-cancel-{}", std::process::id()));
        std::fs::create_dir_all(&root).unwrap();
        let executable = root.join("slow-worker");
        // An exec replaces the shell: no grandchildren survive forced teardown.
        std::fs::write(&executable, "#!/bin/sh\nexec sleep 60\n").unwrap();
        std::fs::set_permissions(&executable, std::fs::Permissions::from_mode(0o700)).unwrap();
        let (shutdown, signal) = watch::channel(false);
        let library_access = Arc::new(tokio::sync::RwLock::new(()));
        let rig = RigPlayback::new(
            &Config {
                debug_socket: None,
                device_socket: None,
                simulator: false,
                native_worker: None,
                audio_worker: None,
                graph_worker: None,
                rig_worker: Some(executable),
                mapping_path: root.join("mapping"),
                preset_dir: root.join("presets"),
                media_dir: None,
                ui_dir: root.join("ui"),
                shutdown: Some(signal),
            },
            Arc::new(Policy::new(root.join("presets/boot-audio.json"))),
            Arc::new(crate::protect::Protect::new(
                root.join("presets/protect.json"),
            )),
            Arc::new(crate::levels::Levels::load(
                root.join("presets/unit-levels.json"),
            )),
            OwnerContext {
                library_access: library_access.clone(),
                change: Arc::new(Change::default()),
                protect: Arc::new(crate::protect::Protect::new(root.join("protect.json"))),
            },
            Arc::new(oxidal_presets::MidiMapStore::new(root.join("presets"))),
            MidiOutputs {
                events: mpsc::channel(1).0,
                action: watch::channel(Default::default()).0,
            },
        )
        .unwrap();
        let probe = oxidal_audio::AudioProbe {
            endpoint: "hw:CARD=Test,DEV=0".into(),
            direction: oxidal_audio::Direction::Capture,
            sample_rate: 48000,
            channels: 2,
            format: oxidal_audio::SampleFormat::S16,
            period_frames: 128,
            periods: 3,
        };
        let mut output = probe.clone();
        output.direction = oxidal_audio::Direction::Playback;
        let settings = StartRig {
            active_position: 0,
            midi: None,
            prepared: Vec::new(),
            revision: "a".repeat(64),
            stream: oxidal_audio::StreamConfig {
                levels: Default::default(),
                hear_yourself: true,
                input: probe,
                output,
                input_map: [0, 1],
                output_map: [0, 1],
                venue: None,
            },
            recall: None,
        };
        for iteration in 0..2 {
            let s = rig.snapshot();
            let dispatch = rig.dispatch(RigAudioCommand {
                session: s.session,
                expected_revision: s.revision,
                action: RigAudioAction::Start {
                    settings: Box::new(settings.clone()),
                },
            });
            tokio::pin!(dispatch);
            let exclusive = library_access.write().await;
            assert!(
                tokio::time::timeout(Duration::from_millis(20), &mut dispatch)
                    .await
                    .is_err()
            );
            assert_eq!(rig.snapshot().revision, s.revision);
            drop(exclusive);
            let starting = tokio::time::timeout(Duration::from_secs(1), dispatch)
                .await
                .unwrap()
                .unwrap();
            assert_eq!(starting.phase, AudioPhase::Starting);
            assert!(starting.device_owned);
            assert!(crate::audio::PROBE.try_acquire().is_err());
            let entry = oxidal_presets::LibraryReference {
                kind: oxidal_presets::LibraryKind::Rig,
                id: settings.revision.clone(),
            };
            assert!(rig.forget(entry.clone()).await.is_err());
            // The guard covers file operations, never the running PCM lifetime.
            drop(
                tokio::time::timeout(Duration::from_secs(1), library_access.write())
                    .await
                    .unwrap(),
            );
            if iteration == 0 {
                let stopped = tokio::time::timeout(
                    Duration::from_secs(4),
                    rig.dispatch(RigAudioCommand {
                        session: starting.session,
                        expected_revision: starting.revision,
                        action: RigAudioAction::Stop,
                    }),
                )
                .await
                .unwrap()
                .unwrap();
                assert_eq!(stopped.phase, AudioPhase::Stopped);
                assert!(!stopped.device_owned);
                assert!(crate::audio::PROBE.try_acquire().is_ok());
                tokio::time::sleep(Duration::from_millis(250)).await;
                // Cancelling is not a failure.
                assert_eq!(
                    loading_when(&rig, BankLoadState::Idle).await,
                    BankLoading::default()
                );
                assert_eq!(rig.snapshot().phase, AudioPhase::Stopped);
                let mut candidate = settings.stream.clone();
                candidate.input.period_frames = 256;
                candidate.output.period_frames = 256;
                let preparing = rig
                    .dispatch(RigAudioCommand {
                        session: stopped.session,
                        expected_revision: stopped.revision,
                        action: RigAudioAction::Reconfigure { stream: candidate },
                    })
                    .await
                    .unwrap();
                assert_eq!(preparing.phase, AudioPhase::Starting);
                assert!(crate::audio::PROBE.try_acquire().is_err());
                let cancelled = rig
                    .dispatch(RigAudioCommand {
                        session: preparing.session,
                        expected_revision: preparing.revision,
                        action: RigAudioAction::Stop,
                    })
                    .await
                    .unwrap();
                assert_eq!(cancelled.phase, AudioPhase::Stopped);
                assert_eq!(
                    cancelled.configured.unwrap().stream.input.period_frames,
                    128
                );
                assert!(crate::audio::PROBE.try_acquire().is_ok());
                let exclusive = library_access.write().await;
                tokio::time::timeout(Duration::from_secs(1), rig.forget(entry))
                    .await
                    .unwrap()
                    .unwrap();
                assert!(rig.snapshot().configured.is_none());
                drop(exclusive);
            } else {
                shutdown.send_replace(true);
                let mut done = rig.finished.clone();
                tokio::time::timeout(Duration::from_secs(4), done.wait_for(|v| *v))
                    .await
                    .unwrap()
                    .unwrap();
                assert!(crate::audio::PROBE.try_acquire().is_ok());
            }
        }
        std::fs::remove_dir_all(root).unwrap();
    }
}
