// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Resident prepared sessions share one continuous PCM owner. Construction and
//! destruction happen before/after streaming; switching never loads a plugin.
#[path = "resident_schedule.rs"]
mod schedule;
use schedule::{Schedule, THREADS};
use std::time::{Duration, Instant};

use crate::{
    Session,
    ports::{Delay, PreparationBudget, is_still, settle_frames},
    protocol::*,
    timings::{Rig, Step, time},
};
use oxidal_lv2::World;
use oxidal_presets::{BundleStore, manifest::Tails};

#[derive(Debug)]
pub(crate) struct Resident {
    session: Session,
    name: std::sync::Arc<str>,
    left: Vec<f32>,
    right: Vec<f32>,
    delay: [Delay; 2],
    aligned_latency: u32,
    input: [Vec<f32>; 2],
    preserve: bool,
    retained: bool,
    draining: bool,
    quiet_frames: u64,
    quiet_limit: u64,
    error: Option<String>,
    early: bool,
    elapsed: Duration,
    estimated_ns: u64,
}
impl Resident {
    /// Audio-only work on one exclusive resident. Errors are consumed after all
    /// helpers join; no graph ownership/control/state operation runs here.
    pub(crate) fn process_block(&mut self) {
        if self.error.is_some() {
            return;
        }
        let started = Instant::now();
        if let Err(error) = self.session.process(
            &[&self.input[0], &self.input[1]],
            &mut [&mut self.left, &mut self.right],
        ) {
            self.error = Some(error);
            return;
        }
        self.delay[0].align_block(&mut self.left);
        self.delay[1].align_block(&mut self.right);
        self.elapsed = started.elapsed();
        // Smooth short scheduling pauses. Bound estimates only, never timing
        // reports, so a single long stall cannot dominate later switches.
        let ns = self.elapsed.as_nanos().clamp(1, 100_000_000) as u64;
        self.estimated_ns = (3 * self.estimated_ns + ns) / 4;
    }

    /// How long this rig must stay quiet before it stops, as set by its echo
    /// times now. Runs with the controls, never in the audio callback. A Cut
    /// tail is not heard, so two seconds is always enough.
    fn set_quiet_limit(&mut self, rate: u32) {
        let gap = if self.preserve {
            self.session.graph.longest_echo_gap()
        } else {
            0.0
        };
        self.quiet_limit = settle_frames(f64::from(rate), gap);
    }

    /// Stops a tail once it has stayed still for its wait. A capture can rest
    /// on a tiny constant offset, so stillness is judged as it is for a
    /// sleeping branch. An endless Hold or feedback path keeps moving, or holds
    /// a level far above such an offset, and is never stopped.
    fn observe_tail(&mut self) {
        if !(self.retained || self.draining) || self.error.is_some() {
            self.quiet_frames = 0;
            return;
        }
        if is_still(&self.left) && is_still(&self.right) {
            self.quiet_frames = self.quiet_frames.saturating_add(self.left.len() as u64);
            if self.quiet_frames >= self.quiet_limit {
                self.retained = false;
                self.draining = false;
                self.left.fill(0.0);
                self.right.fill(0.0);
            }
        } else {
            self.quiet_frames = 0;
        }
    }
}
#[derive(Debug)]
struct Transition {
    target: usize,
    prime: usize,
    latency: usize,
    cursor: usize,
    length: usize,
    preserve: bool,
    retained_target: bool,
    starting_scene: Option<String>,
    scene_wait: usize,
    /// Hand over to a long fade of this many frames once the target is warm.
    long: Option<usize>,
}
/// The rig before a long fade, going down while the playing one comes up.
/// The new rig already takes the controls, so nothing waits for the end.
#[derive(Debug)]
struct Blend {
    from: usize,
    /// How far the playing rig has come up, 0 to 1.
    weight: f32,
    step: f32,
    /// The playing rig still rang from earlier. Bring up what it is sent, so
    /// that tail stays whole.
    send: bool,
}
#[derive(Debug)]
pub struct ResidentSet {
    pool: Option<crate::render::RenderPool>,
    local_jobs: Vec<crate::render::ResidentJob>,
    warm_local: bool,
    residents: Vec<Resident>,
    active: usize,
    transition: Option<Transition>,
    blend: Option<Blend>,
    /// A switch asked for during a long fade. It starts when that has ended.
    waiting: Option<Transition>,
    frames: usize,
    rate: u32,
    buffer_bytes: usize,
    switch_error: Option<String>,
    tempo: Option<(Option<f32>, Option<oxidal_lv2::TapNote>)>,
}
pub(crate) struct LiveBank<'a> {
    helper_cpus: &'a [u16],
    step: &'a mut dyn FnMut(BankStep<'_>) -> Result<(), String>,
}

impl ResidentSet {
    pub fn new(
        store: &BundleStore,
        world: &World,
        settings: &StartRig,
        budget: usize,
    ) -> Result<Self, String> {
        Self::new_with_models(store, world, settings, budget, None)
    }
    pub fn new_with_models(
        store: &BundleStore,
        world: &World,
        settings: &StartRig,
        budget: usize,
        model_root: Option<&std::path::Path>,
    ) -> Result<Self, String> {
        Self::new_with_processing(store, world, settings, budget, model_root, None, None)
    }
    /// Live playback only. The calling audio thread is placed by the worker.
    pub fn new_with_bank_cpus(
        store: &BundleStore,
        world: &World,
        settings: &StartRig,
        budget: usize,
        model_root: Option<&std::path::Path>,
        helper_cpus: &[u16],
    ) -> Result<Self, String> {
        Self::new_with_progress(
            store,
            world,
            settings,
            budget,
            model_root,
            helper_cpus,
            |_| Ok(()),
        )
    }

    /// Reports each preset before it is read, and each resident once after it has
    /// passed preparation and budget checks.
    pub fn new_with_progress(
        store: &BundleStore,
        world: &World,
        settings: &StartRig,
        budget: usize,
        model_root: Option<&std::path::Path>,
        helper_cpus: &[u16],
        mut step: impl FnMut(BankStep<'_>) -> Result<(), String>,
    ) -> Result<Self, String> {
        Self::new_with_processing(
            store,
            world,
            settings,
            budget,
            model_root,
            None,
            Some(LiveBank {
                helper_cpus,
                step: &mut step,
            }),
        )
    }
    /// Offline trials of one rig: `processing` replaces its saved choices in
    /// memory. The stored bundle keeps its own.
    pub(crate) fn new_with_processing(
        store: &BundleStore,
        world: &World,
        settings: &StartRig,
        budget: usize,
        model_root: Option<&std::path::Path>,
        processing: Option<&oxidal_presets::manifest::RigProcessing>,
        mut live: Option<LiveBank<'_>>,
    ) -> Result<Self, String> {
        if processing.is_some() && !settings.prepared.is_empty() {
            return Err("Temporary processing applies to a single rig".into());
        }
        settings.validate()?;
        let frames = settings.stream.input.period_frames as usize;
        let rate = settings.stream.input.sample_rate;
        let mut residents = Vec::new();
        let mut used = 0;
        let active = PreparedRecall {
            revision: settings.revision.clone(),
            recall: settings.recall.clone(),
        };
        let (before, after) = settings.prepared.split_at(settings.active_position);
        let choices = || before.iter().chain(std::iter::once(&active)).chain(after);
        let mut warm_remaining = usize::MAX;
        let checked = std::time::Instant::now();
        for choice in choices() {
            if let Some(bank) = &mut live {
                (bank.step)(BankStep::Reading(&choice.revision))?;
            }
            let manifest = store
                .manifest(&choice.revision)
                .map_err(|e| e.to_string())?;
            if manifest
                .extensions
                .contains_key(oxidal_presets::manifest::SCENES_INNER_BYPASS_EXTENSION)
            {
                warm_remaining = WARM_SCENE_BUDGET;
                break;
            }
        }
        if live.is_some() {
            eprintln!("Checked saved rigs in {} ms", checked.elapsed().as_millis());
        }
        for choice in choices() {
            if let Some(bank) = &mut live {
                (bank.step)(BankStep::Reading(&choice.revision))?;
            }
            let timing = live.is_some().then(Rig::start);
            let bundle =
                time(Step::Read, || store.read(&choice.revision)).map_err(|e| e.to_string())?;
            let name = bundle.manifest().name.clone();
            let preserve = bundle
                .manifest()
                .oxidal
                .as_ref()
                .is_some_and(|host| host.recall.tails == Tails::Preserve);
            let session = Session::new_from_choices(
                bundle,
                world,
                f64::from(rate),
                frames,
                PreparationBudget {
                    host: budget.saturating_sub(used),
                    warm: warm_remaining,
                },
                model_root,
                crate::session::StartChoices {
                    recall: choice.recall.as_ref(),
                    processing,
                },
            )?;
            warm_remaining -= session.graph.warm_bytes();
            if session.channels() != (2, 2) {
                return Err("Resident transport requires stereo logical ports".into());
            }
            used = used
                .checked_add(session.buffer_bytes())
                .and_then(|n| n.checked_add(frames * 4 * size_of::<f32>()))
                .filter(|n| *n <= budget)
                .ok_or("Resident buffers exceed host budget")?;
            residents.push(Resident {
                session,
                name: name.into(),
                left: vec![0.0; frames],
                right: vec![0.0; frames],
                delay: Default::default(),
                aligned_latency: 0,
                input: [vec![0.0; frames], vec![0.0; frames]],
                preserve,
                retained: false,
                draining: false,
                quiet_frames: 0,
                quiet_limit: 0,
                error: None,
                early: false,
                elapsed: Duration::ZERO,
                estimated_ns: 100_000,
            });
            residents
                .last_mut()
                .expect("just added")
                .set_quiet_limit(rate);
            if let Some(timing) = timing {
                eprintln!(
                    "Rig {}/{} {} prepared in {}",
                    residents.len(),
                    settings.prepared.len() + 1,
                    &choice.revision[..8],
                    timing.line()
                );
            }
            if let Some(bank) = &mut live {
                (bank.step)(BankStep::Prepared(residents.len()))?;
            }
        }
        // Keep phase alignment within each family. A delayed Pitch in
        // another rig must never add a delay line to a direct path.
        let mut longest = [0u32; 2];
        for r in &residents {
            let group = usize::from(r.session.graph.delayed_pitch());
            longest[group] = longest[group].max(r.session.latency_frames());
        }
        if residents.len() > 1
            && u64::from(longest[0].max(longest[1])) + frames as u64 + 2 > u64::from(rate)
        {
            return Err("Prepared set delay exceeds the one-second live switch window".into());
        }
        for resident in &mut residents {
            resident.aligned_latency = longest[usize::from(resident.session.graph.delayed_pitch())];
            let delay = (resident.aligned_latency - resident.session.latency_frames()) as usize;
            resident.delay = [
                Delay::new(delay, &mut used, budget)?,
                Delay::new(delay, &mut used, budget)?,
            ];
        }
        let helpers = residents.len().saturating_sub(1).min(THREADS - 1);
        let width = helpers + 1;
        let per_thread = residents.len().div_ceil(width);
        let pool = if crate::render::render_thread_enabled() && helpers > 0 {
            Some(crate::render::RenderPool::named(
                helpers,
                per_thread,
                "oxidal-set",
                live.as_ref().map_or(&[], |bank| bank.helper_cpus),
            )?)
        } else {
            None
        };
        let mut result = Self {
            warm_local: pool.is_some()
                && (residents.len() > width || settings.active_position != 0),
            local_jobs: Vec::with_capacity(if pool.is_some() { per_thread } else { 0 }),
            pool,
            residents,
            active: settings.active_position,
            transition: None,
            blend: None,
            waiting: None,
            frames,
            rate,
            buffer_bytes: used,
            switch_error: None,
            tempo: None,
        };
        // Bind helper jobs here. Jobs on the audio thread must wait for
        // that thread's pre-roll. Binding them on the owner would be permanent.
        for index in 0..result.residents.len() {
            if index == result.active {
                continue;
            }
            if result.pool.is_some() && index % width == 0 {
                continue;
            }
            result.render_batch(|i, _| i == index)?;
            result.residents[index].left.fill(0.0);
            result.residents[index].right.fill(0.0);
        }
        if serde_json::to_vec(&result.snapshot())
            .map_err(|e| e.to_string())?
            .len()
            + 65536
            > REPLY_LIMIT
        {
            return Err("Resident status exceeds IPC budget".into());
        }
        Ok(result)
    }
    pub fn set_host_tempo(&mut self, bpm: Option<f32>, tap_note: Option<oxidal_lv2::TapNote>) {
        // Each recall may resend the same device tempo. A dormant graph
        // keeps its overlay. Refresh edited or moving echoes and tails even
        // on a repeat, and always propagate changes (including clearing).
        let setting = (bpm, tap_note);
        let repeated = self.tempo.replace(setting) == Some(setting);
        let target = self.transition.as_ref().map(|t| t.target);
        for (index, resident) in self.residents.iter_mut().enumerate() {
            if repeated
                && index != self.active
                && Some(index) != target
                && !resident.retained
                && !resident.draining
            {
                continue;
            }
            resident.session.graph.set_host_tempo(bpm, tap_note);
            resident.set_quiet_limit(self.rate);
        }
    }

    pub(crate) fn render_budget(&self) -> (std::time::Duration, usize) {
        (
            std::time::Duration::from_secs_f64(self.frames as f64 / self.rate as f64),
            self.residents.len(),
        )
    }

    // Read before process: a fade or a tail can finish within this block.
    pub(crate) fn render_roles(&self) -> impl Iterator<Item = (usize, &'static str)> + '_ {
        self.residents.iter().enumerate().filter_map(|(i, r)| {
            let role = if i == self.active {
                "active"
            } else if let Some(t) = self.transition.as_ref().filter(|t| t.target == i) {
                if t.starting_scene.is_some() {
                    "priming"
                } else if t.preserve {
                    "spillover"
                } else {
                    "crossfade"
                }
            } else if self.blend.as_ref().is_some_and(|b| b.from == i) {
                "fading"
            } else if r.retained {
                "tail"
            } else if r.draining {
                "draining"
            } else {
                return None;
            };
            Some((i, role))
        })
    }

    pub(crate) fn render_detail(&self, index: usize) -> ([u8; 8], usize, Duration) {
        let mut prefix = [b'-'; 8];
        for (byte, source) in prefix
            .iter_mut()
            .zip(self.residents[index].session.source_revision().bytes())
        {
            *byte = source;
        }
        let width = self.pool.as_ref().map_or(1, |pool| pool.helpers() + 1);
        (prefix, index % width, self.residents[index].elapsed)
    }

    pub(crate) fn render_work(&self, index: usize) -> (crate::ports::BlockWork, &str) {
        self.residents[index].session.graph.last_work()
    }

    pub fn active_mut(&mut self) -> &mut Session {
        &mut self.residents[self.active].session
    }
    /// For a rig that another thread plays while its owner changes it. The
    /// owner then calls `start_read_back` after each change to a capture's
    /// controls, and `continue_live_model` for the rigs in `changing_models`.
    pub fn play_live(&mut self) {
        for resident in &mut self.residents {
            resident.session.play_live();
        }
    }
    pub fn changing_models(&self) -> Vec<usize> {
        (0..self.residents.len())
            .filter(|&i| {
                self.residents[i].error.is_none() && self.residents[i].session.model_pending()
            })
            .collect()
    }
    pub fn continue_live_model(
        &mut self,
        index: usize,
        keep_out: oxidal_tone3000::KeepAudioOut,
    ) -> Result<Option<crate::session::models::LiveModelStep>, String> {
        let step = self.residents[index].session.continue_live_model(keep_out);
        self.contain(index, step).map(Option::flatten)
    }
    pub fn finish_live_model(
        &mut self,
        index: usize,
        step: crate::session::models::LiveModelStep,
    ) -> Result<(), String> {
        let finished = self.residents[index].session.finish_live_model(step);
        self.contain(index, finished).map(|_| ())
    }
    /// A fault in a rig that is not playing stops only that rig.
    fn contain<T>(&mut self, index: usize, result: Result<T, String>) -> Result<Option<T>, String> {
        let error = match result {
            Ok(value) => return Ok(Some(value)),
            Err(error) if index == self.active => return Err(error),
            Err(error) => error,
        };
        self.residents[index].error = Some(error.clone());
        if self.transition.as_ref().is_some_and(|t| t.target == index) {
            self.transition = None;
            self.switch_error = Some(format!("Prepared alternative failed: {error}"));
        }
        Ok(None)
    }
    /// The rig with this live session, playing or not.
    pub fn session_mut(&mut self, session: &str) -> Option<&mut Session> {
        self.residents
            .iter_mut()
            .map(|resident| &mut resident.session)
            .find(|candidate| candidate.is(session))
    }
    pub fn switching(&self) -> bool {
        self.transition.is_some() || self.waiting.is_some()
    }
    pub fn healthy(&self) -> bool {
        self.residents[self.active].session.healthy()
    }
    pub fn snapshot(&self) -> Snapshot {
        self.capture_snapshot()()
    }
    pub fn capture_snapshot(&self) -> impl FnOnce() -> Snapshot + use<> {
        let (active, finish) = self.capture_overview();
        let prepared = self
            .prepared_range(0, self.residents.len(), active)
            .collect::<Vec<_>>();
        move || finish(prepared.into_iter().map(|read| read()).collect())
    }

    // The owner alone changes these values. Audio can advance roles and
    // tails between batches without changing any saved control comparison.
    pub(crate) fn prepared_range(
        &self,
        start: usize,
        end: usize,
        active: usize,
    ) -> impl Iterator<Item = impl FnOnce() -> (String, bool) + use<>> + '_ {
        self.residents[start..end]
            .iter()
            .enumerate()
            .filter(move |(offset, _)| start + offset != active)
            .map(|(_, r)| r.session.capture_prepared())
    }

    // Capture all audio-dependent values at one instant. The prepared
    // comparisons skip the slot active at this instant, even if playback moves.
    pub(crate) fn capture_overview(
        &self,
    ) -> (usize, impl FnOnce(Vec<(String, bool)>) -> Snapshot + use<>) {
        let active = self.active;
        let finish = self.residents[active].session.capture_snapshot();
        let buffer_bytes = self.buffer_bytes;
        let latency_frames = self.residents[active].aligned_latency;
        let roles = self
            .residents
            .iter()
            .enumerate()
            .filter(|(i, _)| *i != active)
            .map(|(i, r)| {
                let tail = r.retained || r.draining;
                let rendering = tail || self.transition.as_ref().is_some_and(|t| t.target == i);
                (r.name.clone(), r.error.clone(), tail, rendering)
            })
            .collect::<Vec<_>>();
        (active, move |prepared: Vec<(String, bool)>| {
            let mut state = finish();
            state.buffer_bytes = buffer_bytes;
            state.latency_frames = latency_frames;
            assert_eq!(prepared.len(), roles.len());
            state.prepared = roles
                .into_iter()
                .zip(prepared)
                .map(
                    |((name, error, tail, rendering), (revision, modified))| PreparedStatus {
                        revision,
                        name: name.to_string(),
                        modified,
                        error,
                        rendering,
                        tail,
                    },
                )
                .collect();
            state
        })
    }
    pub fn switch(&mut self, command: SwitchCommand) -> Result<(), String> {
        self.switch_with_scene(command, None)
    }

    /// Copy a reference to the immutable target list. The owner can then
    /// release the audio lock before checking the controller mapping.
    pub fn capture_switch_midi(
        &self,
        revision: &str,
    ) -> Result<impl FnOnce(&oxidal_audio::midi::Settings) -> Result<(), String> + use<>, String>
    {
        let candidate = self
            .residents
            .iter()
            .find(|row| row.session.source_revision() == revision)
            .ok_or("Select a prepared alternative")?;
        let targets = candidate.session.midi_targets();
        Ok(move |settings: &oxidal_audio::midi::Settings| targets.validate_prepared_midi(settings))
    }

    pub fn validate_switch_midi(
        &self,
        revision: &str,
        midi: Option<&oxidal_audio::midi::Settings>,
    ) -> Result<(), String> {
        if let Some(settings) = midi {
            self.capture_switch_midi(revision)?(settings)?;
        }
        Ok(())
    }

    /// Frames between asking for `revision` and the start of its fade in.
    pub fn switch_lead(&self, revision: &str) -> usize {
        self.residents
            .iter()
            .find(|r| r.session.source_revision() == revision)
            .map_or(0, |next| {
                let old = &self.residents[self.active];
                old.aligned_latency.max(next.aligned_latency) as usize + self.frames
            })
    }

    pub fn switch_with_scene(
        &mut self,
        command: SwitchCommand,
        scene: Option<String>,
    ) -> Result<(), String> {
        if !self.healthy()
            || self.switching()
            || self.residents[self.active].session.model_pending()
            || !self.residents[self.active]
                .session
                .matches_cursor(&command.session, command.expected_revision)
        {
            return Err("Resident switch session conflict".into());
        }
        if command.fade_frames < 2
            || command.fade_frames > self.rate * crate::protocol::LONGEST_FADE_SECONDS
        {
            return Err("Invalid resident fade length".into());
        }
        let target = self
            .residents
            .iter()
            .position(|r| r.session.source_revision() == command.revision)
            .filter(|i| *i != self.active)
            .ok_or("Select a prepared alternative")?;
        let old = &self.residents[self.active];
        let next = &self.residents[target];
        let latency = old.aligned_latency.max(next.aligned_latency) as usize;
        // Pitch reports the midpoint of a moving tap. An attack can land
        // earlier or later. Spread unequal send ramps over two offsets so
        // that a short requested fade cannot expose the entire difference.
        let spread =
            (old.aligned_latency.abs_diff(next.aligned_latency) as usize).saturating_mul(2);
        let long = (command.fade_frames > self.rate / 4).then_some(command.fade_frames as usize);
        let mut length = if long.is_some() {
            2
        } else {
            command.fade_frames as usize
        };
        let mut prime = latency + self.frames;
        if long.is_none() && (old.preserve || next.retained) {
            length = length.max(spread.min(self.rate as usize / 4));
        } else if next.aligned_latency > old.aligned_latency {
            prime = prime.max(spread + self.frames);
        }
        if prime + length > self.rate as usize {
            return Err("Prepared transition exceeds the one-second live switch window; previous sound retained".into());
        }
        if let Some(error) = &self.residents[target].error {
            return Err(format!("Prepared alternative unavailable: {error}"));
        }
        let candidate = &mut self.residents[target];
        let mut starting_scene = None;
        if let Some(scene) = scene {
            if candidate.retained {
                if !candidate
                    .session
                    .starting_scene_ready(&scene)
                    .unwrap_or(false)
                {
                    return Err(
                        "Wait for the prepared preset's tail before changing its starting scene"
                            .into(),
                    );
                }
            } else {
                if let Err(error) = candidate.session.select_starting_scene(scene.clone()) {
                    if !candidate.session.healthy() {
                        candidate.error = Some(error.clone());
                    }
                    return Err(error);
                }
                starting_scene = Some(scene);
            }
        }
        self.residents[target].quiet_frames = 0;
        // The player may have changed the echo since this rig was prepared.
        self.residents[self.active].set_quiet_limit(self.rate);
        self.switch_error = None;
        // A long fade still running ends quickly but without a click.
        if let Some(blend) = &mut self.blend {
            blend.step = blend.step.max(100.0 / self.rate as f32);
        }
        if let Some(length) = long
            && self.residents[target].retained
            && self.blend.is_none()
        {
            // It is ringing, so it is warm, and its scene was confirmed above.
            self.start_blend(target, length);
            return Ok(());
        }
        // Align the ramp endpoints at the outputs. No delay line is
        // inserted into or removed from a playing graph on recall.
        let transition = Some(Transition {
            target,
            prime,
            latency,
            cursor: 0,
            length,
            preserve: long.is_none() && self.residents[self.active].preserve,
            retained_target: long.is_none() && self.residents[target].retained,
            starting_scene,
            scene_wait: self.rate as usize - prime - length,
            long,
        });
        if self.blend.is_some() {
            self.waiting = transition;
        } else {
            self.transition = transition;
        }
        Ok(())
    }
    /// `target` plays from here on, and the rig before it fades out.
    fn start_blend(&mut self, target: usize, length: usize) {
        let send = self.residents[target].retained;
        self.residents[target].retained = false;
        self.residents[target].draining = false;
        self.blend = Some(Blend {
            from: self.active,
            weight: 0.0,
            step: 1.0 / length as f32,
            send,
        });
        self.active = target;
        self.transition = None;
    }
    pub fn process(&mut self, input: &[&[f32]], output: &mut [&mut [f32]]) -> Result<(), String> {
        if input.len() != 2
            || output.len() != 2
            || input.iter().any(|p| p.len() != self.frames)
            || output.iter().any(|p| p.len() != self.frames)
        {
            for port in output.iter_mut() {
                port.fill(0.0);
            }
            return Err("Invalid resident process block".into());
        }
        if self.blend.is_none() && self.waiting.is_some() {
            self.transition = self.waiting.take();
        }
        if self.warm_local {
            // Same one silent block as the helper warm-up, before live PCM.
            let width = self.pool.as_ref().expect("parallel warm-up").helpers() + 1;
            for (index, resident) in self.residents.iter_mut().enumerate().step_by(width) {
                if index == self.active {
                    continue;
                }
                resident.process_block();
                resident.left.fill(0.0);
                resident.right.fill(0.0);
            }
            self.warm_local = false;
        }
        // Only fading the outgoing send depends on successful candidate
        // rendering. A cut crossfades the outputs, so the old graph receives
        // full input even if its replacement fails on this very block.
        let target = self.transition.as_ref().map(|t| t.target);
        let candidate_first = self.transition.as_ref().is_some_and(|t| {
            // Before the outgoing ramp its input is identical on success
            // and failure. Both graphs can safely run together.
            let offset = t.latency - self.residents[self.active].aligned_latency as usize;
            self.pool.is_none()
                || (t.preserve && t.starting_scene.is_none() && t.cursor + self.frames > offset + 1)
        });
        if let Some(index) = target.filter(|_| candidate_first) {
            self.schedule_switch(index);
            self.render_returns(input, Some(true))?;
        } else {
            self.render_returns(input, None)?;
        }
        if let Some(index) = target {
            if let Some(error) = &self.residents[index].error {
                self.switch_error = Some(format!("Prepared alternative failed: {error}"));
                self.transition = None;
            } else if let Some(transition) = &mut self.transition
                && transition.starting_scene.is_some()
            {
                transition.scene_wait = transition.scene_wait.saturating_sub(self.frames);
                if transition.scene_wait == 0 {
                    self.switch_error = Some("Starting scene did not confirm in the live switch window; previous sound retained".into());
                    self.transition = None;
                }
            }
        }
        if candidate_first {
            // On failure the transition is already cancelled. Feed the
            // previous graph unchanged and never run the candidate twice.
            self.render_returns(input, Some(false))?;
        }
        for resident in &mut self.residents {
            resident.observe_tail();
        }
        if let Some(error) = &self.residents[self.active].error {
            for port in output.iter_mut() {
                port.fill(0.0);
            }
            return Err(error.clone());
        }
        // Between fades the return set is constant for this entire block.
        // Keep the same addition order while skipping dormant rigs once per block.
        if self.transition.is_none() && self.blend.is_none() {
            let active = &self.residents[self.active];
            output[0].copy_from_slice(&active.left);
            output[1].copy_from_slice(&active.right);
            for (index, r) in self.residents.iter().enumerate() {
                if index != self.active && r.retained && r.error.is_none() {
                    for (channel, tail) in output.iter_mut().zip([&r.left, &r.right]) {
                        for (out, sample) in channel.iter_mut().zip(tail) {
                            *out += *sample;
                        }
                    }
                }
            }
            return Ok(());
        }
        let (left_output, right_output) = output.split_at_mut(1);
        for (i, (out_left, out_right)) in left_output[0]
            .iter_mut()
            .zip(right_output[0].iter_mut())
            .enumerate()
        {
            let old = &self.residents[self.active];
            let (mut left, mut right) = (old.left[i], old.right[i]);
            if let Some(blend) = &mut self.blend {
                let from = &self.residents[blend.from];
                if !blend.send {
                    left *= blend.weight;
                    right *= blend.weight;
                }
                if from.error.is_none() {
                    left += from.left[i] * (1.0 - blend.weight);
                    right += from.right[i] * (1.0 - blend.weight);
                }
                blend.weight = (blend.weight + blend.step).min(1.0);
            }
            for (index, resident) in self.residents.iter().enumerate() {
                if resident.retained
                    && resident.error.is_none()
                    && index != self.active
                    && self.transition.as_ref().is_none_or(|t| t.target != index)
                {
                    left += resident.left[i];
                    right += resident.right[i];
                }
            }
            if let Some(t) = &mut self.transition {
                if t.starting_scene.is_some() {
                    // Keep the current return while the candidate settles.
                } else if t.preserve {
                    // Fade the sends, never the stored return. Report completion
                    // only after the aligned graph latency has drained the ramp.
                    left += self.residents[t.target].left[i];
                    right += self.residents[t.target].right[i];
                    t.cursor += 1;
                    if t.cursor >= t.length + t.latency {
                        self.residents[self.active].retained = true;
                        self.residents[self.active].draining = false;
                        self.residents[self.active].quiet_frames = 0;
                        self.residents[t.target].retained = false;
                        self.residents[t.target].draining = false;
                        self.active = t.target;
                        self.transition = None;
                    }
                } else if t.retained_target {
                    // This incoming graph already has an audible return. Keep
                    // it at unity; ramp only its new send. Fading the return a
                    // second time would dip/cut a tail on A → B(Cut) → A.
                    let weight = (t.cursor.saturating_sub(t.latency) as f32
                        / (t.length - 1) as f32)
                        .min(1.0);
                    left += self.residents[t.target].left[i] - old.left[i] * weight;
                    right += self.residents[t.target].right[i] - old.right[i] * weight;
                    t.cursor += 1;
                    if t.cursor >= t.length + t.latency {
                        self.residents[self.active].retained = false;
                        self.residents[self.active].draining = true;
                        self.residents[self.active].quiet_frames = 0;
                        self.residents[t.target].retained = false;
                        self.residents[t.target].draining = false;
                        self.active = t.target;
                        self.transition = None;
                    }
                } else if t.prime > 0 {
                    t.prime -= 1;
                } else if let Some(length) = t.long {
                    let target = t.target;
                    self.start_blend(target, length);
                } else {
                    let next = &self.residents[t.target];
                    let weight = (t.cursor as f32 / (t.length - 1) as f32).min(1.0);
                    left += (next.left[i] - old.left[i]) * weight;
                    right += (next.right[i] - old.right[i]) * weight;
                    t.cursor += 1;
                    if t.cursor == t.length {
                        self.residents[self.active].retained = false;
                        self.residents[self.active].draining = true;
                        self.residents[self.active].quiet_frames = 0;
                        self.residents[t.target].retained = false;
                        self.residents[t.target].draining = false;
                        self.active = t.target;
                        self.transition = None;
                    }
                }
            }
            *out_left = left;
            *out_right = right;
        }
        if let Some(blend) = self.blend.take_if(|b| b.weight >= 1.0) {
            // It has faded out, echoes included. Let it settle unheard.
            let from = &mut self.residents[blend.from];
            from.retained = false;
            from.draining = true;
            from.quiet_frames = 0;
        }
        Ok(())
    }
    fn schedule_switch(&mut self, target: usize) {
        let width = self.pool.as_ref().map_or(1, |pool| pool.helpers() + 1);
        let job = |index: usize| (index % width, self.residents[index].estimated_ns);
        let mut schedule = Schedule::new(job(target), job(self.active));
        for (index, resident) in self.residents.iter_mut().enumerate() {
            resident.early = index == target
                || (width > 1
                    && index != self.active
                    && (resident.retained || resident.draining)
                    && resident.error.is_none()
                    && schedule.early(index % width, resident.estimated_ns));
        }
    }

    fn render_returns(&mut self, input: &[&[f32]], early: Option<bool>) -> Result<(), String> {
        let active = self.active;
        let target = self.transition.as_ref().map(|t| t.target);
        let from = self.blend.as_ref().map(|b| b.from);
        let selected = |index: usize, r: &Resident| {
            early.is_none_or(|first| first == r.early)
                && (index == active
                    || Some(index) == target
                    || Some(index) == from
                    || r.retained
                    || r.draining)
        };
        for index in 0..self.residents.len() {
            if selected(index, &self.residents[index]) {
                self.prepare_input(index, input);
            }
        }
        self.render_batch(selected)
    }

    fn prepare_input(&mut self, index: usize, input: &[&[f32]]) {
        let latency = self.residents[index].aligned_latency as usize;
        let dest = &mut self.residents[index].input;
        let active = index == self.active;
        let transition = self.transition.as_ref();
        if let Some(blend) = &self.blend
            && (index == blend.from || active)
        {
            let ramp = (active && blend.send).then_some((blend.weight, blend.step));
            for (channel, source) in dest.iter_mut().zip(input) {
                channel.copy_from_slice(source);
                if let Some((weight, step)) = ramp {
                    for (i, sample) in channel.iter_mut().enumerate() {
                        *sample *= (weight + step * i as f32).min(1.0);
                    }
                }
            }
            return;
        }
        let mut silent = !active && transition.is_none_or(|t| t.target != index);
        if !silent
            && let Some(t) = transition
            && t.starting_scene.is_none()
            && (t.preserve || (!active && t.retained_target))
        {
            // The faster graph starts its ramp later. With a retained
            // target and Cut, only the new send ramps while the old output
            // fades at the common output time.
            let offset = t.latency - latency;
            if t.cursor < offset + t.length - 1 {
                fade_send(dest, input, t.cursor, offset, t.length, active);
                return;
            }
            silent = active;
        }
        for (channel, source) in dest.iter_mut().zip(input) {
            if silent {
                // Multiplying live guitar by zero can alternate +0 and -0
                // and restart a NAM model's constant-input window.
                channel.fill(0.0);
            } else {
                channel.copy_from_slice(source);
            }
        }
    }
    fn render_batch(&mut self, selected: impl Fn(usize, &Resident) -> bool) -> Result<(), String> {
        let Some(pool) = &self.pool else {
            for (index, resident) in self.residents.iter_mut().enumerate() {
                if selected(index, resident) {
                    resident.process_block();
                }
            }
            return Ok(());
        };
        // Share consecutive rigs across every thread, including the caller.
        // Keep the assignment fixed because native ports bind on first use.
        // Collect jobs in one pass so no second mutable borrow of the slice
        // can overlap a helper processing its disjoint residents.
        let width = pool.helpers() + 1;
        for (index, resident) in self.residents.iter_mut().enumerate() {
            if selected(index, resident) && resident.error.is_none() {
                let job = crate::render::ResidentJob::block(resident);
                match index % width {
                    0 => self.local_jobs.push(job),
                    thread => pool.queue(thread - 1, job),
                }
            }
        }
        pool.start();
        for job in self.local_jobs.drain(..) {
            job.run();
        }
        // Always join, including when the main resident failed. Owner controls
        // and buffer reuse cannot race work still running on another core.
        pool.finish()
    }
    pub fn take_switch_error(&mut self) -> Option<String> {
        self.switch_error.take()
    }
    /// JUCE dispatch handle from the first healthy resident, for the owner to
    /// pump outside the rig lock (dispatch is process-wide).
    pub fn dispatcher(&mut self) -> Option<oxidal_tone3000::PumpPort> {
        self.residents
            .iter_mut()
            .filter(|r| r.error.is_none())
            .find_map(|r| r.session.dispatcher())
    }
    /// Owner upkeep under the rig lock, without JUCE dispatch.
    pub fn tick(&mut self) -> Result<(), String> {
        self.tick_range(0, usize::MAX).map(|_| ())
    }

    // The roster is fixed for the life of the stream. A switch between
    // batches changes roles, never the index or the owner of a session.
    pub(crate) fn tick_range(
        &mut self,
        start: usize,
        count: usize,
    ) -> Result<Option<usize>, String> {
        let end = start.saturating_add(count).min(self.residents.len());
        for index in start..end {
            let r = &mut self.residents[index];
            if r.error.is_some() {
                continue;
            }
            let ticked = r.session.tick();
            self.contain(index, ticked)?;
        }
        if end < self.residents.len() {
            return Ok(Some(end));
        }
        self.check_starting_scene();
        Ok(None)
    }
    fn check_starting_scene(&mut self) {
        let Some(transition) = &mut self.transition else {
            return;
        };
        let Some(scene) = &transition.starting_scene else {
            return;
        };
        match self.residents[transition.target]
            .session
            .starting_scene_ready(scene)
        {
            Ok(true) => transition.starting_scene = None,
            Ok(false) => {}
            Err(error) => {
                self.switch_error = Some(error);
                self.transition = None;
            }
        }
    }
    pub fn pump(&mut self) -> Result<(), String> {
        for (index, r) in self.residents.iter_mut().enumerate() {
            if r.error.is_some() {
                continue;
            }
            if let Err(error) = r.session.pump() {
                if index == self.active {
                    return Err(error);
                }
                r.error = Some(error.clone());
                if self.transition.as_ref().is_some_and(|t| t.target == index) {
                    self.transition = None;
                    self.switch_error = Some(format!("Prepared alternative failed: {error}"));
                }
            }
        }
        self.check_starting_scene();
        Ok(())
    }
}

fn fade_send(
    dest: &mut [Vec<f32>; 2],
    input: &[&[f32]],
    cursor: usize,
    offset: usize,
    length: usize,
    outgoing: bool,
) {
    for (i, (&left, &right)) in input[0].iter().zip(input[1]).enumerate() {
        let weight = ((cursor + i).saturating_sub(offset) as f32 / (length - 1) as f32).min(1.0);
        let gain = if outgoing { 1.0 - weight } else { weight };
        dest[0][i] = if gain == 0.0 { 0.0 } else { left * gain };
        dest[1][i] = if gain == 0.0 { 0.0 } else { right * gain };
    }
}

#[cfg(test)]
mod tests {
    use super::fade_send;

    #[test]
    fn delayed_send_starts_inside_a_block_and_continues_in_the_next() {
        let mut send = [vec![0.; 4], vec![0.; 4]];
        let input: &[&[f32]] = &[&[1.; 4], &[-1.; 4]];
        fade_send(&mut send, input, 4, 6, 5, false);
        assert_eq!(send[0], [0., 0., 0., 0.25]);
        fade_send(&mut send, input, 8, 6, 5, false);
        assert_eq!(send[0], [0.5, 0.75, 1., 1.]);
        fade_send(&mut send, input, 8, 6, 5, true);
        assert_eq!(send[1], [-0.5, -0.25, 0., 0.]);
    }

    #[test]
    fn fade_endpoints_send_positive_zero_on_both_channels() {
        let mut send = [vec![1.0; 5], vec![1.0; 5]];
        let input: &[&[f32]] = &[&[-1., 1., -1., 1., -1.], &[-2., -2., 2., -2., 2.]];
        fade_send(&mut send, input, 0, 0, 3, true);
        assert_eq!(send[0][..2], [-1., 0.5]);
        assert_eq!(send[1][..2], [-2., -1.]);
        for channel in &send {
            assert!(channel[2..].iter().all(|s| s.to_bits() == 0));
        }
        fade_send(&mut send, input, 0, 0, 3, false);
        for channel in &send {
            assert_eq!(channel[0].to_bits(), 0);
        }
        assert_eq!(send[0][1..], [0.5, -1., 1., -1.]);
    }
}
