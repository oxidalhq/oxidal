// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Actor-owned graph worker. HTTP lifetimes never own PCM or in-flight commands.
use crate::audio_boot::{Choice, Policy, Role};
use crate::audio_change::{
    AudioChangeOwner, AudioChangePhase, Change, OwnerContext, OwnerMessage, OwnerRequest,
};
use crate::{Config, Shared, failure};
use axum::{
    Json,
    extract::{State, rejection::JsonRejection},
    http::StatusCode,
    response::{IntoResponse, Response},
};
use oxidal_audio::lifecycle::AudioPhase;
use oxidal_lv2::protocol::*;
use std::{collections::BTreeSet, path::PathBuf, process::Stdio, sync::Arc, time::Duration};
use tokio::{
    io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader},
    process::{Child, ChildStdin, ChildStdout},
    sync::{mpsc, oneshot, watch},
};
type Reply = Result<GraphAudioState, String>;
#[derive(Debug)]
pub(super) struct GraphPlayback {
    boot: Arc<Policy>,
    change: Arc<Change>,
    library_access: Arc<tokio::sync::RwLock<()>>,
    forget: mpsc::Sender<crate::library_removal::Forget>,
    pub(super) finished: watch::Receiver<bool>,
    commands: mpsc::Sender<OwnerMessage<GraphAudioCommand, GraphAudioState>>,
    state: watch::Receiver<GraphAudioState>,
}
struct Worker {
    child: Child,
    input: Option<ChildStdin>,
    output: BufReader<ChildStdout>,
    _permit: Option<tokio::sync::SemaphorePermit<'static>>,
}
impl Worker {
    async fn read(&mut self) -> Result<WorkerReply, String> {
        let mut bytes = vec![];
        (&mut self.output)
            .take((REPLY_LIMIT + 1) as u64)
            .read_until(b'\n', &mut bytes)
            .await
            .map_err(|e| e.to_string())?;
        if bytes.len() > REPLY_LIMIT || bytes.last() != Some(&b'\n') {
            return Err("Invalid graph worker reply".into());
        }
        serde_json::from_slice(&bytes).map_err(|_| "Invalid graph worker protocol".into())
    }
    async fn write<T: serde::Serialize>(&mut self, value: &T) -> Result<(), String> {
        let mut bytes = serde_json::to_vec(value).map_err(|e| e.to_string())?;
        if bytes.len() >= REQUEST_LIMIT {
            return Err("Graph command exceeds IPC limit".into());
        }
        bytes.push(b'\n');
        self.input
            .as_mut()
            .ok_or("Graph worker stopped")?
            .write_all(&bytes)
            .await
            .map_err(|e| e.to_string())
    }
}
fn forward_midi(
    previous: &mut Option<oxidal_audio::midi::Status>,
    next: Option<oxidal_audio::midi::Status>,
    sender: &mpsc::Sender<crate::midi_recall::Event>,
    origin: impl Fn(u8) -> Option<crate::switch_layout::Origin>,
) {
    if let Some(status) = &next {
        for seen in status.unseen(previous.as_ref().map_or(0, |s| s.events)) {
            let _ = sender.try_send(crate::midi_recall::Event {
                origin: origin(seen.source),
                message: seen.message,
                source: seen.source,
                received_ms: seen.received_ms,
                local_program: false,
            });
        }
    }
    *previous = next;
}
struct Owner {
    protect: Arc<crate::protect::Protect>,
    /// Set while the level that belongs to a sound follows it.
    following: bool,
    change: Arc<Change>,
    levels: Arc<crate::levels::Levels>,
    boot: Arc<Policy>,
    midi_enabled: bool,
    midi_map: Arc<oxidal_presets::MidiMapStore>,
    midi_events: mpsc::Sender<crate::midi_recall::Event>,
    midi_generation: Option<u64>,
    midi_inputs: Option<oxidal_audio::midi::Settings>,
    executable: Option<PathBuf>,
    /// Passed to workers so they read renders from the daemon's media store.
    media_dir: Option<PathBuf>,
    preset_root: PathBuf,
    worker: Option<Worker>,
    state: GraphAudioState,
    updates: watch::Sender<GraphAudioState>,
    /// Startup playback waiting for its interface (device_wait).
    wait: Option<crate::device_wait::Wait<StartGraph>>,
    recovery_due: bool,
    recovery_root: PathBuf,
}
impl Owner {
    fn cancel_wait(&mut self) {
        self.wait = None;
        self.state.waiting_for_device = false;
    }
    /// Starts the saved startup sound once its interface is listed.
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
        if wait.missing != self.state.waiting_for_device {
            self.state.waiting_for_device = wait.missing;
            self.publish();
        }
        let Some(settings) = due else {
            return;
        };
        self.state.waiting_for_device = false;
        match self.start(settings).await {
            Ok(()) => self.cancel_wait(),
            Err(error) => {
                self.phase(AudioPhase::Failed, Some(error));
            }
        }
    }
    fn forget(&mut self, entry: &oxidal_presets::LibraryReference) -> Result<(), String> {
        if entry.kind != oxidal_presets::LibraryKind::Graph {
            return Ok(());
        }
        if self
            .state
            .configured
            .as_ref()
            .is_some_and(|s| s.library_id.as_deref() == Some(&entry.id))
        {
            if self.worker.is_some() {
                return Err("Preset is still in use".into());
            }
            self.state.configured = None;
            self.state.control = None;
            self.state.telemetry = None;
            self.state.native_values.clear();
            self.state.saved_copy = None;
            self.phase(AudioPhase::Stopped, None);
        } else if self.state.saved_copy.as_deref() == Some(&entry.id) {
            self.state.saved_copy = None;
            self.phase(self.state.phase, self.state.error.clone());
        }
        Ok(())
    }
    fn persist_trial(&self, candidate: bool) -> Result<(), String> {
        let mut settings = self
            .state
            .configured
            .clone()
            .ok_or("No Effects audio recovery")?;
        if !candidate {
            self.change
                .previous(AudioChangeOwner::Effects, &mut settings.stream);
        }
        crate::audio_change::recovery::write_graph(&self.recovery_root, &settings)
    }

    fn keep_previous_stream(&mut self) {
        if let Some(settings) = self.state.configured.as_mut() {
            self.change
                .previous(AudioChangeOwner::Effects, &mut settings.stream);
        }
    }

    fn check_trial_admission(&self) -> Result<(), String> {
        if self
            .state
            .control
            .as_ref()
            .is_none_or(|control| control.edit.is_some())
        {
            return Err(
                "Finish the current Effects adjustment before changing audio settings".into(),
            );
        }
        Ok(())
    }

    fn checkpoint(&mut self) {
        if self.recovery_due && self.state.phase == AudioPhase::Running {
            self.recovery_due = false;
            if let Err(error) = self.persist_trial(false) {
                self.state.error = Some(format!("Effects recovery could not be saved: {error}"));
                self.publish();
            }
        }
    }

    fn publish(&mut self) {
        self.state.device_owned = self.worker.is_some();
        self.updates.send_replace(self.state.clone());
    }
    fn phase(&mut self, phase: AudioPhase, error: Option<String>) {
        self.state.revision += 1;
        self.state.phase = phase;
        self.state.error = error;
        self.publish();
    }
    fn readback(&mut self, reply: WorkerReply) {
        let id = self
            .state
            .configured
            .as_ref()
            .and_then(|p| p.library_id.as_ref())
            .or(self.state.saved_copy.as_ref());
        forward_midi(
            &mut self.state.midi,
            reply.midi,
            &self.midi_events,
            |source| {
                crate::switch_layout::Origin::new(
                    oxidal_presets::LibraryKind::Graph,
                    id?,
                    &reply.control.session,
                    self.midi_inputs.as_ref(),
                    source,
                )
            },
        );
        if self.state.control.as_ref().is_none_or(|old| {
            old.session != reply.control.session || old.revision != reply.control.revision
        }) {
            self.state.revision += 1;
            self.state.saved_copy = None;
            self.recovery_due = true;
        }
        // Retain only settled adjustments; an abandoned gesture must not become
        // the restart value. Running DSP owns the preview until commit/cancel.
        if let Ok(recall) = GraphRecall::from_snapshot(&reply.control)
            && let Some(settings) = &mut self.state.configured
        {
            settings.rig = reply.control.rig.clone();
            settings.recall = Some(recall);
        }
        self.state.telemetry = Some(reply.telemetry);
        self.state.control = Some(reply.control);
        self.state.native_values = reply.native_values;
        self.state.processed_frames = reply.processed_frames;
        self.publish();
    }
    async fn release(&mut self) -> Result<(), String> {
        self.release_reserved().await.map(|_| ())
    }
    async fn release_reserved(
        &mut self,
    ) -> Result<Option<tokio::sync::SemaphorePermit<'static>>, String> {
        let Some(worker) = self.worker.as_mut() else {
            return Ok(None);
        };
        worker.input.take();
        match tokio::time::timeout(Duration::from_secs(2), worker.child.wait()).await {
            Ok(Ok(_)) => (),
            _ => {
                worker.child.start_kill().map_err(|e| e.to_string())?;
                tokio::time::timeout(Duration::from_secs(2), worker.child.wait())
                    .await
                    .map_err(|_| "Graph worker not reaped; device remains owned")?
                    .map_err(|e| e.to_string())?;
            }
        }
        let reserved = worker._permit.take();
        self.worker = None;
        self.midi_generation = None;
        self.midi_inputs = None;
        self.state.midi = None;
        Ok(reserved)
    }
    async fn fault(&mut self, error: String) -> String {
        if self.state.phase == AudioPhase::Running
            && let Some(settings) = self.state.configured.clone()
        {
            let stream = settings.stream.clone();
            let missing = !crate::device_wait::present(&stream.output.endpoint);
            self.wait = Some(crate::device_wait::Wait::new(settings, &stream, missing));
            self.state.waiting_for_device = missing;
        }
        let error = match self.release().await {
            Ok(()) => error,
            Err(e) => format!("{error}; {e}"),
        };
        self.phase(AudioPhase::Failed, Some(error.clone()));
        error
    }
    async fn exchange(&mut self, request: &WorkerRequest) -> Result<WorkerReply, String> {
        let worker = self.worker.as_mut().ok_or("Graph audio is not running")?;
        tokio::time::timeout(Duration::from_secs(3), async {
            worker.write(request).await?;
            worker.read().await
        })
        .await
        .map_err(|_| "Graph worker response timed out".to_owned())?
    }
    async fn start(&mut self, settings: StartGraph) -> Result<(), String> {
        self.start_reserved(settings, &mut None).await
    }
    async fn start_reserved(
        &mut self,
        mut settings: StartGraph,
        reserved: &mut Option<tokio::sync::SemaphorePermit<'static>>,
    ) -> Result<(), String> {
        // Unit levels follow the player, not the preset or the recovered session.
        settings.stream.levels = self.levels.for_start();
        settings.stream.venue = self.levels.venue();
        settings.validate()?;
        let saved_copy = if let Some(id) = &settings.library_id {
            let saved = oxidal_presets::GraphStore::new(self.preset_root.clone())
                .read(id)
                .map_err(|e| e.to_string())?;
            settings.recall.as_ref().and_then(|recall| {
                let working = oxidal_presets::GraphPreset {
                    version: 1,
                    name: settings.name.clone().unwrap_or_default(),
                    sample_rate: settings.stream.input.sample_rate,
                    bindings: settings.bindings.clone(),
                    rig: settings.rig.clone(),
                    recall: recall.clone(),
                };
                (working.revision().ok().as_ref() == Some(&saved.id)).then_some(saved.id)
            })
        } else {
            None
        };
        if self.worker.is_some() {
            return Err("Stop graph audio before changing its configuration".into());
        }
        let executable = self.executable.as_ref().ok_or("Graph worker unavailable")?;
        if reserved.is_none() {
            *reserved = Some(
                crate::audio::PROBE
                    .try_acquire()
                    .map_err(|_| "Audio device operation already in progress")?,
            );
        }
        let mut child = self.change.spawn_worker(AudioChangeOwner::Effects, || {
            tokio::process::Command::new(executable)
                .envs(self.media_dir.iter().map(|dir| ("OXIDAL_MEDIA_DIR", dir)))
                .envs([self.levels.mute_for_start()])
                .stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .stderr(Stdio::inherit())
                .kill_on_drop(true)
                .spawn()
                .map_err(|e| e.to_string())
        })?;
        let input = child.stdin.take().ok_or("Graph stdin unavailable")?;
        let output = BufReader::new(child.stdout.take().ok_or("Graph stdout unavailable")?);
        self.worker = Some(Worker {
            child,
            input: Some(input),
            output,
            _permit: None,
        });
        self.state.configured = Some(settings.clone());
        self.state.control = None;
        self.state.native_values.clear();
        self.state.processed_frames = 0;
        self.state.telemetry = None;
        self.phase(AudioPhase::Starting, None);
        let change = self.change.clone();
        let startup = async {
            tokio::time::timeout(Duration::from_secs(15), async {
                let worker = self.worker.as_mut().unwrap();
                worker.write(&settings).await?;
                worker.read().await
            })
            .await
            .map_err(|_| "Graph startup timed out".to_owned())
            .and_then(|r| r)
        };
        let result = tokio::select! {
            biased;
            error = change.wait_stopping(AudioChangeOwner::Effects) => Err(error),
            result = startup => result,
        };
        let result = match result {
            Ok(reply) if reply.error.is_none() && reply.processed_frames > 0 => {
                self.worker.as_mut().unwrap()._permit = reserved.take();
                self.readback(reply);
                self.state.saved_copy = saved_copy;
                self.phase(AudioPhase::Running, None);
                Ok(())
            }
            Ok(_) => Err(self.fault("Graph worker rejected startup".into()).await),
            Err(e) => Err(self.fault(e).await),
        };
        // A child that could not be reaped still owns the interface. Never let
        // the caller drop its reservation while that child may be alive.
        if result.is_err()
            && let Some(worker) = &mut self.worker
        {
            worker._permit = reserved.take();
        }
        result
    }
    async fn recall_saved(
        &mut self,
        id: String,
        discard_changes: bool,
        expected_revision: u64,
    ) -> Result<(), String> {
        let change = self.change.clone();
        let _operation = change.operation().map_err(str::to_owned)?;
        let previous = self
            .state
            .configured
            .clone()
            .ok_or("Set up effects audio before recalling a preset")?;
        let was_running = self.state.phase == AudioPhase::Running;
        if !matches!(
            self.state.phase,
            AudioPhase::Running | AudioPhase::Stopped | AudioPhase::Failed
        ) || (!was_running && self.worker.is_some())
        {
            return Err("Wait for effects audio to settle before recalling a preset".into());
        }
        if was_running && self.state.saved_copy.as_deref() == Some(&id) {
            return Ok(());
        }
        self.check_recall_safety(discard_changes, was_running)?;
        let saved = oxidal_presets::GraphStore::new(self.preset_root.clone())
            .read(&id)
            .map_err(|error| format!("Saved effects preset unavailable: {error}"))?;
        let rate = previous.stream.input.sample_rate;
        if saved.preset.sample_rate != rate {
            return Err(format!(
                "This effects preset uses {} Hz; the current device uses {rate} Hz",
                saved.preset.sample_rate
            ));
        }
        let candidate = StartGraph {
            library_id: Some(saved.id),
            name: Some(saved.preset.name),
            recall: Some(saved.preset.recall),
            stream: previous.stream.clone(),
            rig: saved.preset.rig,
            bindings: saved.preset.bindings,
        };
        candidate.validate()?;
        if !candidate.bindings.is_empty() {
            let executable = self.executable.clone().ok_or("Graph worker unavailable")?;
            let catalog = crate::plugins::discover(executable, rate).await?;
            check_recall_plugins(&candidate, &catalog)?;
        } else if candidate
            .recall
            .as_ref()
            .is_some_and(|recall| !recall.values.is_empty())
        {
            return Err("Saved effects controls no longer match the installed plugins".into());
        }
        if was_running {
            // Force a readback: an expired adjustment or worker-side change
            // can invalidate the browser cursor during dependency discovery.
            self.poll().await;
        }
        if self.state.revision != expected_revision {
            return Err("Effects session changed; refresh before switching".into());
        }
        if let Some(reason) = self.protect.refuse(false) {
            return Err(reason.into());
        }
        self.check_recall_safety(discard_changes, was_running)?;
        let saved_copy = self.state.saved_copy.clone();
        let previous_control = self.state.control.clone();
        let mut reserved = if was_running {
            self.checkpoint();
            self.phase(AudioPhase::Stopping, None);
            match self.release_reserved().await {
                Ok(reservation) => reservation,
                Err(error) => {
                    self.phase(AudioPhase::Failed, Some(error.clone()));
                    return Err(error);
                }
            }
        } else {
            None
        };
        if let Err(error) = self.start_reserved(candidate, &mut reserved).await {
            if was_running {
                match self.start_reserved(previous.clone(), &mut reserved).await {
                    Ok(()) => {
                        self.state.saved_copy = saved_copy;
                        let message = format!(
                            "Effects preset could not start; previous sound restored: {error}"
                        );
                        self.phase(AudioPhase::Running, Some(message.clone()));
                        return Err(message);
                    }
                    Err(recovery) => {
                        self.state.configured = Some(previous);
                        self.state.control = None;
                        self.state.saved_copy = saved_copy;
                        let message = format!(
                            "Effects preset could not start: {error}; previous sound could not restart: {recovery}"
                        );
                        self.phase(AudioPhase::Failed, Some(message.clone()));
                        return Err(message);
                    }
                }
            }
            self.state.configured = Some(previous);
            self.state.control = previous_control;
            self.state.saved_copy = saved_copy;
            self.phase(AudioPhase::Failed, Some(error.clone()));
            return Err(error);
        }
        Ok(())
    }

    fn check_recall_safety(&self, discard_changes: bool, running: bool) -> Result<(), String> {
        if running {
            self.check_trial_admission()?;
            if let Some(monitor) = self.state.telemetry.as_ref().and_then(|t| t.monitoring) {
                if monitor.output_muted {
                    return Err("Unmute before switching effects presets. The effects worker restarts when switching.".into());
                }
                if monitor
                    .capture
                    .is_some_and(|capture| !capture.finished && !capture.discarded)
                {
                    return Err("Finish the recording before switching effects presets".into());
                }
            }
        }
        if self.state.saved_copy.is_none() && !discard_changes {
            return Err(
                "Save the current effects preset or confirm switching without saving".into(),
            );
        }
        Ok(())
    }

    async fn request(&mut self, request: OwnerRequest<GraphAudioCommand>) -> Reply {
        match request {
            OwnerRequest::Tempo {
                worker_session,
                bpm,
                tap_note,
            } => {
                self.change.admits(AudioChangeOwner::Effects, false, None)?;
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
                self.readback(reply);
                match error {
                    Some(error) => Err(error),
                    None => Ok(self.state.clone()),
                }
            }

            OwnerRequest::Occurrence { .. } | OwnerRequest::Timed { .. } => {
                Err("Only Mixed presets have starting scenes".into())
            }
            OwnerRequest::Follow(command) => {
                let GraphAudioAction::HostUtility {
                    command: utility @ oxidal_audio::tools::HostUtility::Levels { .. },
                } = &command.action
                else {
                    return Err("Only a level can follow a sound".into());
                };
                self.change
                    .admits(AudioChangeOwner::Effects, false, Some(utility))?;
                self.following = true;
                let result = self.command(command, false, false).await;
                self.following = false;
                result
            }
            OwnerRequest::Action(command) => {
                let stop = matches!(&command.action, GraphAudioAction::Stop);
                if stop
                    && (self.state.session != command.session
                        || self.state.revision != command.expected_revision)
                {
                    return Err("Audio state conflict; refresh before stopping".into());
                }
                let utility = match &command.action {
                    GraphAudioAction::HostUtility { command } => Some(command),
                    _ => None,
                };
                let safety_stop = self
                    .change
                    .admits(AudioChangeOwner::Effects, stop, utility)?;
                if safety_stop {
                    self.keep_previous_stream();
                }
                self.command(command, safety_stop, false).await
            }
            OwnerRequest::Stop { id } => {
                self.change.check_stop(AudioChangeOwner::Effects, &id)?;
                self.keep_previous_stream();
                let command = GraphAudioCommand {
                    session: self.state.session.clone(),
                    expected_revision: self.state.revision,
                    action: GraphAudioAction::Stop,
                };
                self.command(command, true, false).await
            }
            OwnerRequest::Apply {
                id,
                action: command,
            } => {
                self.change
                    .check(AudioChangeOwner::Effects, &id, AudioChangePhase::Restarting)?;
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
                self.persist_trial(false)?;
                self.change
                    .marker(&self.recovery_root, AudioChangeOwner::Effects, &id)?;
                self.command(command, false, false).await
            }
            OwnerRequest::Restore {
                id,
                action: mut command,
            } => {
                self.change
                    .check(AudioChangeOwner::Effects, &id, AudioChangePhase::Reverting)?;
                command.session.clone_from(&self.state.session);
                command.expected_revision = self.state.revision;
                self.command(command, true, true).await
            }
            OwnerRequest::SealRollback { id } => {
                self.persist_trial(false)?;
                self.change
                    .seal_rollback(&self.recovery_root, AudioChangeOwner::Effects, &id)?;
                Ok(self.state.clone())
            }
            OwnerRequest::Commit { id } => {
                if let Some(reason) = self.protect.refuse(false) {
                    return Err(reason.into());
                }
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
                    .check_keep(AudioChangeOwner::Effects, &id, &current.stream)?;
                self.persist_trial(true)?;
                if let Err(error) = self.change.commit(&self.recovery_root, &id) {
                    self.persist_trial(false)?;
                    return Err(error);
                }
                Ok(self.state.clone())
            }
        }
    }

    async fn command(
        &mut self,
        command: GraphAudioCommand,
        safety: bool,
        restoring: bool,
    ) -> Reply {
        if !safety
            && let Some(reason) = if self.following {
                self.protect.refuse_follow()
            } else {
                self.protect
                    .refuse(crate::protect::graph(&command.action, self.state.phase))
            }
        {
            return Err(reason.into());
        }
        if command.session != self.state.session || command.expected_revision != self.state.revision
        {
            if matches!(command.action, GraphAudioAction::RecallSaved { .. }) {
                return Err("Effects session changed; refresh before switching".into());
            }
            return Err("graph_audio_state_conflict; refresh status".into());
        }
        // A player's command takes over from any automatic start.
        self.cancel_wait();
        if self.executable.is_none()
            && !matches!(command.action, GraphAudioAction::SetBoot { enabled: false })
        {
            return Err("Graph worker unavailable".into());
        }
        match command.action {
            GraphAudioAction::MidiLearn { on } => {
                if self.state.midi.is_none() {
                    return Err("Effects MIDI input is unavailable".into());
                }
                let reply = self.exchange(&WorkerRequest::MidiLearn { on }).await?;
                if let Some(error) = reply.error.clone() {
                    return Err(error);
                }
                self.readback(reply);
            }
            GraphAudioAction::HostUtility { command } => {
                if self.state.phase != AudioPhase::Running {
                    return Err("Effects audio is not running".into());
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
                self.readback(reply);
                if let Some(error) = error {
                    return Err(error);
                }
                self.state
                    .configured
                    .as_mut()
                    .ok_or("Missing effects configuration")?
                    .stream
                    .hear_yourself = monitor.hear_yourself;
                self.levels.follow_mute(&monitor);
                if let Some(levels) = self.levels.confirm(&command, monitor.levels)?
                    && let Some(configured) = self.state.configured.as_mut()
                {
                    configured.stream.levels = levels;
                }
                if !command.is_metronome_sync() {
                    self.state.revision += 1;
                }
                self.publish();
            }

            GraphAudioAction::SetBoot { enabled } => {
                if enabled {
                    if self.state.phase != AudioPhase::Running {
                        return Err(
                            "Start and verify effects audio before enabling boot playback".into(),
                        );
                    }
                    let control = self
                        .state
                        .control
                        .as_ref()
                        .ok_or("No confirmed effects controls")?;
                    let mut settings = self
                        .state
                        .configured
                        .clone()
                        .ok_or("No effects configuration")?;
                    settings.rig = control.rig.clone();
                    settings.recall = Some(GraphRecall::from_snapshot(control)?);
                    self.boot.set(Choice::Effects { settings })?;
                } else {
                    self.boot.clear(Role::Effects)?;
                }
                self.state.start_on_boot = self.boot.enabled(Role::Effects);
                self.state.revision += 1;
                self.publish();
            }
            GraphAudioAction::Reconfigure { stream } => {
                let previous = self
                    .state
                    .configured
                    .clone()
                    .ok_or("No effects configuration")?;
                let mut candidate = previous.clone();
                candidate.stream = stream;
                candidate.validate()?;
                if self.worker.is_some() {
                    if !restoring && self.state.phase != AudioPhase::Running {
                        return Err(
                            "Wait for effects audio to settle before applying settings".into()
                        );
                    }
                    if self
                        .state
                        .control
                        .as_ref()
                        .is_some_and(|s| s.edit.is_some())
                    {
                        return Err("Finish the current adjustment first".into());
                    }
                    if restoring {
                        self.keep_previous_stream();
                    }
                    self.phase(AudioPhase::Stopping, None);
                    let mut reserved = match self.release_reserved().await {
                        Ok(permit) => permit,
                        Err(error) => return Err(self.fault(error).await),
                    };
                    if restoring {
                        self.state.configured = Some(candidate.clone());
                    }
                    if let Err(error) = self.start_reserved(candidate, &mut reserved).await {
                        if restoring {
                            self.phase(AudioPhase::Failed, Some(error.clone()));
                            return Err(error);
                        }
                        let restored = self.start_reserved(previous.clone(), &mut reserved).await;
                        if restored.is_err() {
                            self.state.configured = Some(previous);
                            self.state.phase = AudioPhase::Failed;
                        }
                        let message = match restored {
                            Ok(()) => format!(
                                "Audio settings rejected; previous session restored: {error}"
                            ),
                            Err(recovery) => format!(
                                "Audio settings rejected: {error}; previous session could not restart: {recovery}"
                            ),
                        };
                        self.state.error = Some(message.clone());
                        self.state.revision += 1;
                        self.publish();
                        return Err(message);
                    }
                } else {
                    if restoring {
                        self.state.configured = Some(candidate.clone());
                    }
                    if let Err(error) = self.start(candidate).await {
                        if !restoring {
                            self.state.configured = Some(previous);
                        }
                        self.phase(AudioPhase::Failed, Some(error.clone()));
                        return Err(error);
                    }
                }
            }
            GraphAudioAction::Configure { stream } => {
                if self.worker.is_some() {
                    return Err(
                        "Stop effects audio before changing its device configuration".into(),
                    );
                }
                let settings = if let Some(mut previous) = self.state.configured.clone() {
                    previous.stream = stream;
                    previous
                } else {
                    StartGraph {
                        library_id: None,
                        name: None,
                        stream,
                        recall: None,
                        bindings: vec![],
                        rig: oxidal_graph::Rig {
                            nodes: vec![
                                oxidal_graph::Node {
                                    id: "in".into(),
                                    kind: oxidal_graph::BlockKind::Input,
                                    level: 1.0,
                                },
                                oxidal_graph::Node {
                                    id: "out".into(),
                                    kind: oxidal_graph::BlockKind::Output,
                                    level: 1.0,
                                },
                            ],
                            edges: vec![oxidal_graph::Edge {
                                from: "in".into(),
                                to: "out".into(),
                            }],
                        },
                    }
                };
                settings.validate()?;
                self.state.configured = Some(settings);
                self.state.revision += 1;
                self.publish();
            }
            GraphAudioAction::Start { settings } => {
                self.start(*settings).await?;
            }
            GraphAudioAction::RecallSaved {
                id,
                discard_changes,
            } => {
                self.recall_saved(id, discard_changes, command.expected_revision)
                    .await?;
            }
            GraphAudioAction::Stop => {
                self.checkpoint();
                self.phase(AudioPhase::Stopping, None);
                if let Err(e) = self.release().await {
                    self.phase(AudioPhase::Failed, Some(e.clone()));
                    return Err(e);
                }
                self.phase(AudioPhase::Stopped, None);
            }
            GraphAudioAction::Restart => {
                let settings = self
                    .state
                    .configured
                    .clone()
                    .ok_or("No previous graph configuration")?;
                self.phase(AudioPhase::Stopping, None);
                let mut reserved = match self.release_reserved().await {
                    Ok(permit) => permit,
                    Err(e) => {
                        self.phase(AudioPhase::Failed, Some(e.clone()));
                        return Err(e);
                    }
                };
                if let Err(e) = self.start_reserved(settings, &mut reserved).await {
                    if self.state.phase != AudioPhase::Failed {
                        self.phase(AudioPhase::Failed, Some(e.clone()));
                    }
                    return Err(e);
                }
            }
            action @ (GraphAudioAction::CopyPlaying { .. }
            | GraphAudioAction::SaveCopy { .. }
            | GraphAudioAction::SaveVersion { .. }) => {
                let copying_playing = matches!(action, GraphAudioAction::CopyPlaying { .. });
                let saving_copy = matches!(action, GraphAudioAction::SaveCopy { .. });
                let (name, target) = match action {
                    GraphAudioAction::CopyPlaying { name }
                    | GraphAudioAction::SaveCopy { name } => (name, None),
                    GraphAudioAction::SaveVersion { name, target } => (name, Some(target)),
                    _ => unreachable!(),
                };
                if self.state.phase != AudioPhase::Running {
                    return Err("Graph audio is not running".into());
                }
                let control = self
                    .state
                    .control
                    .as_ref()
                    .ok_or("No confirmed graph controls")?;
                let settings = self
                    .state
                    .configured
                    .as_ref()
                    .ok_or("No configured graph")?;
                let preset = oxidal_presets::GraphPreset {
                    version: 1,
                    name,
                    sample_rate: settings.stream.input.sample_rate,
                    rig: control.rig.clone(),
                    bindings: settings.bindings.clone(),
                    recall: GraphRecall::from_snapshot(control)?,
                };
                preset.validate().map_err(|e| e.to_string())?;
                let root = self.preset_root.clone();
                let source = settings.library_id.clone();
                let saved = tokio::task::spawn_blocking(move || {
                    if copying_playing {
                        let store = oxidal_presets::GraphStore::new(root.clone());
                        match store.read(&preset.revision()?) {
                            Ok(_) => {
                                return Err(oxidal_presets::Error::Conflict(
                                    "An identical effects preset already has this name in Mine",
                                ));
                            }
                            Err(oxidal_presets::Error::Io(e))
                                if e.kind() == std::io::ErrorKind::NotFound => {}
                            Err(e) => return Err(e),
                        }
                    }
                    if let Some(target) = target {
                        let source = source.as_ref().ok_or(oxidal_presets::Error::Invalid(
                            "Choose a saved effects preset",
                        ))?;
                        let parent = root
                            .parent()
                            .ok_or(oxidal_presets::Error::Invalid("Invalid graph store"))?;
                        let kind = oxidal_presets::LibraryKind::Graph;
                        let id = preset.revision()?;
                        let store = oxidal_presets::GraphStore::new(root.clone());
                        oxidal_presets::CatalogStore::publish_version(
                            parent,
                            kind,
                            source,
                            target,
                            &id,
                            || {
                                store.save(preset)?;
                                oxidal_presets::DetailsStore::new(parent.into()).inherit(
                                    oxidal_presets::LibraryReference {
                                        kind,
                                        id: id.clone(),
                                    },
                                    oxidal_presets::LibraryReference {
                                        kind,
                                        id: source.clone(),
                                    },
                                )
                            },
                        )?;
                        return store.read(&id);
                    }
                    if let Some(id) = source {
                        use oxidal_presets::{DetailsStore, LibraryKind, LibraryReference};
                        let parent = root
                            .parent()
                            .ok_or(oxidal_presets::Error::Invalid("Invalid graph store"))?;
                        DetailsStore::new(parent.into()).inherit(
                            LibraryReference {
                                kind: LibraryKind::Graph,
                                id: preset.revision()?,
                            },
                            LibraryReference {
                                kind: LibraryKind::Graph,
                                id,
                            },
                        )?;
                    }
                    oxidal_presets::GraphStore::new(root).save(preset)
                })
                .await
                .map_err(|_| "Graph save task failed")?
                .map_err(|e| e.to_string())?;
                if saving_copy && let Some(settings) = &mut self.state.configured {
                    settings.name = Some(saved.preset.name);
                }
                self.state.saved_copy = Some(saved.id);
                self.state.revision += 1;
                self.publish();
            }
            action @ (GraphAudioAction::RestorePluginDefaults { .. }
            | GraphAudioAction::ApplyBlockSettings { .. }) => {
                if self.state.phase != AudioPhase::Running {
                    return Err("Effects audio is not running".into());
                }
                let request = match action {
                    GraphAudioAction::RestorePluginDefaults { command } => {
                        WorkerRequest::RestorePluginDefaults { command }
                    }
                    GraphAudioAction::ApplyBlockSettings {
                        command,
                        plugin,
                        controls,
                    } => {
                        if !oxidal_lv2::supports_named_settings(&plugin)
                            || controls.is_empty()
                            || controls.len() > 128
                        {
                            return Err("Invalid named block settings".into());
                        }
                        WorkerRequest::ApplyBlockSettings {
                            command,
                            plugin,
                            controls,
                        }
                    }
                    _ => unreachable!(),
                };
                let reply = match self.exchange(&request).await {
                    Ok(reply) => reply,
                    Err(error) => {
                        let error = format!("Plugin settings could not be confirmed: {error}");
                        return Err(self.fault(error).await);
                    }
                };
                let error = reply.error.clone();
                self.readback(reply);
                if let Some(error) = error {
                    return Err(error);
                }
            }
            GraphAudioAction::Control { command } => {
                if !self.midi_enabled
                    && matches!(command.action, oxidal_control::Action::Midi { .. })
                {
                    return Err("simulator_disabled".into());
                }
                if self.state.phase != AudioPhase::Running {
                    return Err("Graph audio is not running".into());
                }
                let reply = match self.exchange(&WorkerRequest::Control { command }).await {
                    Ok(r) => r,
                    Err(e) => return Err(self.fault(e).await),
                };
                let error = reply.error.clone();
                self.readback(reply);
                if let Some(error) = error {
                    return Err(error);
                }
            }
        }
        Ok(self.state.clone())
    }
    async fn poll(&mut self) {
        if self.worker.is_none() {
            return;
        }
        if self.state.phase == AudioPhase::Failed {
            if self.release().await.is_ok() {
                self.publish();
            }
            return;
        }
        let generation = self.midi_map.generation();
        let refresh = self.state.midi.is_some() && self.midi_generation != Some(generation);
        let request = if refresh {
            // A graph has device-wide controls. Its graph parameter bindings use
            // a separate target format and are not part of this input map.
            let settings = self.midi_map.settings(None).unwrap_or_default();
            if self.midi_generation.is_some() && settings == self.midi_inputs {
                WorkerRequest::Status
            } else {
                WorkerRequest::MidiInput { settings }
            }
        } else {
            WorkerRequest::Status
        };
        match self.exchange(&request).await {
            Ok(reply) if reply.error.is_none() => {
                if refresh {
                    if let WorkerRequest::MidiInput { settings } = &request {
                        self.midi_inputs.clone_from(settings);
                    }
                    self.midi_generation = Some(generation);
                }
                self.readback(reply);
            }
            Ok(_) => {
                self.fault("Invalid graph status reply".into()).await;
            }
            Err(e) => {
                self.fault(e).await;
            }
        }
    }
}
fn check_recall_plugins(
    settings: &StartGraph,
    catalog: &oxidal_lv2::PluginCatalog,
) -> Result<(), String> {
    let mut targets = BTreeSet::new();
    for binding in &settings.bindings {
        let plugin = catalog
            .plugins
            .iter()
            .find(|plugin| plugin.uri == binding.uri)
            .ok_or_else(|| format!("Required effect is not installed: {}", binding.uri))?;
        if let Some(reason) = &plugin.unsupported {
            return Err(format!("{} is unavailable: {reason}", plugin.name));
        }
        targets.extend(
            plugin
                .ports
                .iter()
                .filter(|port| port.control && port.input)
                .map(|port| format!("{}.{}", binding.node, port.symbol)),
        );
    }
    let recall = settings
        .recall
        .as_ref()
        .ok_or("Saved effects controls are missing")?;
    if targets.len() != recall.values.len()
        || recall
            .values
            .iter()
            .any(|value| !targets.contains(&value.target))
    {
        return Err("Saved effects controls no longer match the installed plugins".into());
    }
    Ok(())
}

impl GraphPlayback {
    pub fn new(
        config: &Config,
        policy: Arc<Policy>,
        levels: Arc<crate::levels::Levels>,
        context: OwnerContext,
        midi_map: Arc<oxidal_presets::MidiMapStore>,
        midi_events: mpsc::Sender<crate::midi_recall::Event>,
    ) -> Result<Self, String> {
        let OwnerContext {
            library_access,
            change,
            protect: trial_protect,
        } = context;

        if let Some(p) = &config.graph_worker
            && (!p.is_absolute() || !p.is_file())
        {
            return Err("Graph worker must be a configured absolute executable".into());
        }
        let boot = policy.snapshot();
        let recovery = crate::audio_change::recovery::read_graph(&config.preset_dir);
        let recovery_error = recovery.as_ref().err().cloned();
        let recovered = recovery.ok().flatten();
        let initial = GraphAudioState {
            midi: None,
            start_on_boot: policy.enabled(Role::Effects),
            waiting_for_device: false,
            telemetry: None,
            session: format!(
                "graph-{}-{}",
                std::process::id(),
                std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .map_err(|e| e.to_string())?
                    .as_nanos()
            ),
            revision: 0,
            phase: if config.graph_worker.is_some() {
                AudioPhase::Stopped
            } else {
                AudioPhase::Unavailable
            },
            configured: recovered,
            control: None,
            native_values: vec![],
            processed_frames: 0,
            device_owned: false,
            error: recovery_error,
            experimental: true,
            saved_copy: None,
        };
        let (updates, state) = watch::channel(initial.clone());
        let (commands, mut receiver) =
            mpsc::channel::<OwnerMessage<GraphAudioCommand, GraphAudioState>>(1);
        let (forget, mut forgotten) = mpsc::channel::<crate::library_removal::Forget>(1);
        let mut owner = Owner {
            protect: trial_protect,
            change: change.clone(),
            following: false,
            levels,
            boot: policy.clone(),
            midi_enabled: config.simulator,
            midi_map,
            midi_events,
            midi_generation: None,
            midi_inputs: None,
            executable: config.graph_worker.clone(),
            media_dir: config.media_dir.clone(),
            preset_root: config.preset_dir.join("graphs"),
            worker: None,
            state: initial,
            updates,
            wait: None,
            recovery_due: false,
            recovery_root: config.preset_dir.clone(),
        };
        let mut shutdown = config.shutdown.clone();
        let (done, finished) = watch::channel(false);
        let owner_access = library_access.clone();
        let boot_access = owner_access
            .clone()
            .try_read_owned()
            .map_err(|_| "Library operation in progress during startup")?;
        tokio::spawn(async move {
            if let Ok(Some(Choice::Effects { settings })) = boot
                && owner.executable.is_some()
            {
                let saved = settings.clone();
                if let Err(error) = owner.start(settings).await {
                    let stream = saved.stream.clone();
                    let missing = !crate::device_wait::present(&stream.output.endpoint);
                    owner.wait = Some(crate::device_wait::Wait::new(saved, &stream, missing));
                    owner.state.waiting_for_device = missing;
                    if !missing {
                        owner.phase(AudioPhase::Failed, Some(error));
                    } else {
                        owner.phase(AudioPhase::Stopped, None);
                    }
                }
            }
            drop(boot_access);
            let mut interval = tokio::time::interval(Duration::from_millis(200));
            interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
            loop {
                tokio::select! {
                    biased;
                    _=async {match shutdown.as_mut(){Some(s)=>{if !*s.borrow(){let _=s.changed().await;}},None=>std::future::pending::<()>().await}}=>break,
                    request = forgotten.recv() => match request { Some((entry, reply)) => { let _ = reply.send(owner.forget(&entry)); }, None => break },
                    item=receiver.recv()=>match item {Some((command,response,_access))=>{let _=response.send(owner.request(command).await);},None=>break},
                    _=interval.tick()=>{if let Ok(_access) = owner_access.clone().try_read_owned() { if !owner.change.active() { owner.retry_device().await; } owner.poll().await; owner.checkpoint(); }},
                }
            }
            drop(receiver);
            drop(forgotten);
            let _shutdown_access = owner_access.clone().read_owned().await;
            owner.checkpoint();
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
            commands,
            state,
            finished,
        })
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
    pub(super) fn subscribe(&self) -> watch::Receiver<GraphAudioState> {
        self.state.clone()
    }
    pub fn snapshot(&self) -> GraphAudioState {
        let mut state = self.state.borrow().clone();
        state.start_on_boot = self.boot.enabled(Role::Effects);
        state
    }
    /// The level that belongs to a sound, on either side of its change.
    pub(crate) async fn follow_level(&self, command: GraphAudioCommand) -> Reply {
        let access = self.library_access.clone().read_owned().await;
        self.send(OwnerRequest::Follow(command), Some(access)).await
    }

    pub(crate) async fn dispatch(&self, command: GraphAudioCommand) -> Reply {
        let access = if matches!(command.action, GraphAudioAction::Stop)
            && self.change.allows_stop(AudioChangeOwner::Effects)
        {
            None
        } else {
            Some(self.library_access.clone().read_owned().await)
        };
        self.send(OwnerRequest::Action(command), access).await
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

    pub(super) async fn dispatch_change(&self, request: OwnerRequest<GraphAudioCommand>) -> Reply {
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
        request: OwnerRequest<GraphAudioCommand>,
        access: Option<tokio::sync::OwnedRwLockReadGuard<()>>,
    ) -> Reply {
        let (response, received) = oneshot::channel();
        let message = (request, response, access);
        enqueue_graph(&self.commands, message).await?;
        let mut state = received.await.map_err(|_| "Audio owner stopped")??;
        state.start_on_boot = self.boot.enabled(Role::Effects);
        Ok(state)
    }
}

type GraphMessage = OwnerMessage<GraphAudioCommand, GraphAudioState>;

async fn enqueue_graph(
    commands: &mpsc::Sender<GraphMessage>,
    message: GraphMessage,
) -> Result<(), String> {
    // A just-restored worker can still have an update queued. Bound only
    // admission, never cancel a recall after the owner has accepted it.
    if matches!(&message.0, OwnerRequest::Action(command) if matches!(command.action, GraphAudioAction::RecallSaved { .. }))
    {
        let slot = tokio::time::timeout(Duration::from_millis(50), commands.reserve())
            .await
            .map_err(|_| "Audio owner is busy")?
            .map_err(|_| "Audio owner stopped")?;
        // Owner::command still validates the original session and revision.
        slot.send(message);
        Ok(())
    } else {
        crate::audio_change::enqueue(commands, message).await
    }
}

pub(super) async fn state(State(shared): State<Arc<Shared>>) -> Json<GraphAudioState> {
    Json(shared.graph_playback.snapshot())
}
pub(super) async fn command(
    State(shared): State<Arc<Shared>>,
    body: Result<Json<GraphAudioCommand>, JsonRejection>,
) -> Response {
    let Ok(Json(command)) = body else {
        return failure(StatusCode::BAD_REQUEST, "invalid_graph_audio_command");
    };
    let safety_stop = matches!(command.action, GraphAudioAction::Stop)
        && shared.audio_change.allows_stop(AudioChangeOwner::Effects);
    if !safety_stop
        && let Some(reason) = shared.protect.refuse(crate::protect::graph(
            &command.action,
            shared.graph_playback.snapshot().phase,
        ))
    {
        return crate::protect::locked(reason);
    }
    match shared.graph_playback.dispatch(command).await {
        Ok(state) => Json(state).into_response(),
        Err(e) => failure(StatusCode::CONFLICT, &e),
    }
}

#[cfg(test)]
mod recall_tests {
    use super::*;

    fn recall() -> GraphMessage {
        let command = GraphAudioCommand {
            session: "restored".into(),
            expected_revision: 7,
            action: GraphAudioAction::RecallSaved {
                id: "saved".into(),
                discard_changes: true,
            },
        };
        (OwnerRequest::Action(command), oneshot::channel().0, None)
    }

    #[tokio::test]
    async fn saved_recall_waits_for_space_without_rebasing_or_delivering_late() {
        let (tx, mut rx) = mpsc::channel(1);
        let slot = tx.reserve().await.unwrap();
        let pending = enqueue_graph(&tx, recall());
        tokio::pin!(pending);
        tokio::select! {
            biased;
            result = &mut pending => panic!("recall did not wait: {result:?}"),
            () = std::future::ready(()) => drop(slot),
        }
        pending.await.unwrap();
        assert!(
            matches!(rx.try_recv().unwrap().0, OwnerRequest::Action(command)
            if command.session == "restored" && command.expected_revision == 7)
        );

        let slot = tx.reserve().await.unwrap();
        assert_eq!(
            enqueue_graph(&tx, recall()).await.unwrap_err(),
            "Audio owner is busy"
        );
        drop(slot);
        assert!(rx.try_recv().is_err());
        assert_eq!(tx.capacity(), 1);
    }
}

#[cfg(test)]
mod midi_tests {
    use super::*;
    use oxidal_audio::midi::{Message, Status};

    #[test]
    fn graph_forwards_each_source_message_once_across_polls_learn_and_restart() {
        let (sender, mut events) = mpsc::channel(8);
        let mut previous = None;
        let mut status = Status::default();
        let cc = |value| Message::Control {
            channel: 2,
            controller: 28,
            value,
        };
        status.observe(1, cc(127));
        status.observe(1, cc(0));
        for _ in 0..2 {
            forward_midi(&mut previous, Some(status.clone()), &sender, |_| None);
        }
        let press = events.try_recv().unwrap();
        assert_eq!(
            (press.source, press.message, press.local_program),
            (1, cc(127), false)
        );
        assert_eq!(events.try_recv().unwrap().message, cc(0));
        status.learning = true;
        status.observe(0, cc(127));
        forward_midi(&mut previous, Some(status.clone()), &sender, |_| None);
        status.learning = false;
        forward_midi(&mut previous, Some(status), &sender, |_| None);
        assert!(events.try_recv().is_err());
        forward_midi(&mut previous, None, &sender, |_| None);
        let mut restarted = Status::default();
        restarted.observe(0, cc(127));
        forward_midi(&mut previous, Some(restarted), &sender, |_| None);
        assert_eq!(events.try_recv().unwrap().source, 0);
        assert!(events.try_recv().is_err());
    }
}
