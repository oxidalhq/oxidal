// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Resident prepared sessions share one continuous PCM owner. Construction and
//! destruction happen before/after streaming; switching never loads a plugin.
use crate::{
    Session,
    ports::{Delay, PreparationBudget, is_still, settle_frames},
    protocol::*,
};
use oxidal_lv2::World;
use oxidal_presets::{BundleStore, manifest::Tails};

#[derive(Debug)]
pub(crate) struct Resident {
    session: Session,
    name: String,
    left: Vec<f32>,
    right: Vec<f32>,
    delay: [Delay; 2],
    input: [Vec<f32>; 2],
    preserve: bool,
    retained: bool,
    draining: bool,
    quiet_frames: u64,
    quiet_limit: u64,
    error: Option<String>,
}
impl Resident {
    /// Audio-only work on one exclusive resident. Errors are consumed after all
    /// helpers join; no graph ownership/control/state operation runs here.
    pub(crate) fn process_block(&mut self) {
        if self.error.is_some() {
            return;
        }
        if let Err(error) = self.session.process(
            &[&self.input[0], &self.input[1]],
            &mut [&mut self.left, &mut self.right],
        ) {
            self.error = Some(error);
            return;
        }
        self.delay[0].align_block(&mut self.left);
        self.delay[1].align_block(&mut self.right);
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
    cursor: usize,
    length: usize,
    preserve: bool,
    retained_target: bool,
    starting_scene: Option<String>,
    scene_wait: usize,
}
#[derive(Debug)]
pub struct ResidentSet {
    pool: Option<crate::render::RenderPool>,
    residents: Vec<Resident>,
    active: usize,
    transition: Option<Transition>,
    frames: usize,
    rate: u32,
    latency: u32,
    buffer_bytes: usize,
    switch_error: Option<String>,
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
        Self::new_with_processing(store, world, settings, budget, model_root, None)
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
        let choices = || std::iter::once(&active).chain(&settings.prepared);
        let mut warm_remaining = usize::MAX;
        for choice in choices() {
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
        for choice in choices() {
            let bundle = store.read(&choice.revision).map_err(|e| e.to_string())?;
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
                name,
                left: vec![0.0; frames],
                right: vec![0.0; frames],
                delay: Default::default(),
                input: [vec![0.0; frames], vec![0.0; frames]],
                preserve,
                retained: false,
                draining: false,
                quiet_frames: 0,
                quiet_limit: 0,
                error: None,
            });
            residents
                .last_mut()
                .expect("just added")
                .set_quiet_limit(rate);
        }
        let latency = residents
            .iter()
            .map(|r| r.session.latency_frames())
            .max()
            .unwrap_or(0);
        if residents.len() > 1 && u64::from(latency) + frames as u64 + 2 > u64::from(rate) {
            return Err("Prepared set delay exceeds the one-second live switch window".into());
        }
        for resident in &mut residents {
            let delay = (latency - resident.session.latency_frames()) as usize;
            resident.delay = [
                Delay::new(delay, &mut used, budget)?,
                Delay::new(delay, &mut used, budget)?,
            ];
        }
        let helpers = residents.len().saturating_sub(1).min(3);
        let pool = if crate::render::render_thread_enabled() && helpers > 0 {
            Some(crate::render::RenderPool::named(
                helpers,
                residents.len().div_ceil(helpers),
                "oxidal-set",
            )?)
        } else {
            None
        };
        let mut result = Self {
            pool,
            residents,
            active: 0,
            transition: None,
            frames,
            rate,
            latency,
            buffer_bytes: used,
            switch_error: None,
        };
        // Bind and warm every dormant processor on its permanent helper before
        // PCM opens. A ready alternative can then sleep until selected instead
        // of consuming every callback merely because it is loaded.
        for index in 1..result.residents.len() {
            result.render_batch(Some(index), None)?;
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
        for resident in &mut self.residents {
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

    pub(crate) fn revision_prefix(&self, index: usize) -> [u8; 8] {
        let mut prefix = [b'-'; 8];
        for (byte, source) in prefix
            .iter_mut()
            .zip(self.residents[index].session.source_revision().bytes())
        {
            *byte = source;
        }
        prefix
    }

    pub fn active_mut(&mut self) -> &mut Session {
        &mut self.residents[self.active].session
    }
    pub fn switching(&self) -> bool {
        self.transition.is_some()
    }
    pub fn healthy(&self) -> bool {
        self.residents[self.active].session.healthy()
    }
    pub fn snapshot(&self) -> Snapshot {
        self.capture_snapshot()()
    }
    pub fn capture_snapshot(&self) -> impl FnOnce() -> Snapshot + use<> {
        let finish = self.residents[self.active].session.capture_snapshot();
        let buffer_bytes = self.buffer_bytes;
        let latency_frames = self.latency;
        let prepared = self
            .residents
            .iter()
            .enumerate()
            .filter(|(i, _)| *i != self.active)
            .map(|(i, r)| PreparedStatus {
                revision: r.session.source_revision().into(),
                name: r.name.clone(),
                modified: r.session.is_modified(),
                error: r.error.clone(),
                rendering: r.retained
                    || r.draining
                    || self.transition.as_ref().is_some_and(|t| t.target == i),
                tail: r.retained || r.draining,
            })
            .collect();
        move || {
            let mut state = finish();
            state.buffer_bytes = buffer_bytes;
            state.latency_frames = latency_frames;
            state.prepared = prepared;
            state
        }
    }
    pub fn switch(&mut self, command: SwitchCommand) -> Result<(), String> {
        self.switch_with_scene(command, None)
    }

    pub fn validate_switch_midi(
        &self,
        revision: &str,
        midi: Option<&oxidal_audio::midi::Settings>,
    ) -> Result<(), String> {
        if let Some(settings) = midi {
            let candidate = self
                .residents
                .iter()
                .find(|row| row.session.source_revision() == revision)
                .ok_or("Select a prepared alternative")?;
            candidate.session.snapshot().validate_midi(settings)?;
        }
        Ok(())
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
        if command.fade_frames < 2 || command.fade_frames > self.rate / 4 {
            return Err("Invalid resident fade length".into());
        }
        if u64::from(self.latency) + self.frames as u64 + u64::from(command.fade_frames)
            > u64::from(self.rate)
        {
            return Err("Prepared transition exceeds the one-second live switch window; previous sound retained".into());
        }
        let target = self
            .residents
            .iter()
            .position(|r| r.session.source_revision() == command.revision)
            .filter(|i| *i != self.active)
            .ok_or("Select a prepared alternative")?;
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
        // Feed the candidate current input before blending. Both output paths
        // already have the same fixed host delay, including the active path.
        self.transition = Some(Transition {
            target,
            prime: self.latency as usize + self.frames,
            cursor: 0,
            length: command.fade_frames as usize,
            preserve: self.residents[self.active].preserve,
            retained_target: self.residents[target].retained,
            starting_scene,
            scene_wait: self.rate as usize
                - self.latency as usize
                - self.frames
                - command.fade_frames as usize,
        });
        Ok(())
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
        // Only fading the outgoing send depends on successful candidate
        // rendering. A cut crossfades the outputs, so the old graph receives
        // full input even if its replacement fails on this very block.
        let target = self.transition.as_ref().map(|t| t.target);
        let candidate_first = self
            .transition
            .as_ref()
            .filter(|t| self.pool.is_none() || (t.preserve && t.starting_scene.is_none()))
            .map(|t| t.target);
        if let Some(index) = candidate_first {
            self.prepare_input(index, input);
            self.render_batch(Some(index), None)?;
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
        if candidate_first.is_some() {
            // On failure the transition is already cancelled. Feed the
            // previous graph unchanged and never run the candidate twice.
            self.render_returns(input, candidate_first)?;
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
        if self.transition.is_none() {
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
                    if t.cursor >= t.length + self.latency as usize {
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
                    let weight = (t.cursor.saturating_sub(self.latency as usize) as f32
                        / (t.length - 1) as f32)
                        .min(1.0);
                    left += self.residents[t.target].left[i] - old.left[i] * weight;
                    right += self.residents[t.target].right[i] - old.right[i] * weight;
                    t.cursor += 1;
                    if t.cursor >= t.length + self.latency as usize {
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
        Ok(())
    }
    fn render_returns(&mut self, input: &[&[f32]], skip: Option<usize>) -> Result<(), String> {
        let target = self.transition.as_ref().map(|t| t.target);
        for index in 0..self.residents.len() {
            if Some(index) != skip
                && (index == self.active
                    || Some(index) == target
                    || self.residents[index].retained
                    || self.residents[index].draining)
            {
                self.prepare_input(index, input);
            }
        }
        self.render_batch(None, skip)
    }
    fn prepare_input(&mut self, index: usize, input: &[&[f32]]) {
        let resident = &mut self.residents[index];
        let audible =
            index == self.active || self.transition.as_ref().is_some_and(|t| t.target == index);
        if self.transition.is_none() {
            for (dest, source) in resident.input.iter_mut().zip(input) {
                if audible {
                    dest.copy_from_slice(source);
                } else {
                    dest.fill(0.0);
                }
            }
            return;
        }
        for (i, (&left, &right)) in input[0].iter().zip(input[1]).enumerate() {
            let gain = match &self.transition {
                Some(t) if t.starting_scene.is_none() && (t.preserve || t.retained_target) => {
                    let weight = ((t.cursor + i) as f32 / (t.length - 1) as f32).min(1.0);
                    if index == self.active {
                        if t.preserve { 1.0 - weight } else { 1.0 }
                    } else if index == t.target {
                        weight
                    } else {
                        0.0
                    }
                }
                _ => {
                    if audible {
                        1.0
                    } else {
                        0.0
                    }
                }
            };
            resident.input[0][i] = left * gain;
            resident.input[1][i] = right * gain;
        }
    }
    fn render_batch(&mut self, only: Option<usize>, skip: Option<usize>) -> Result<(), String> {
        let active = self.active;
        let target = self.transition.as_ref().map(|t| t.target);
        let selected = |index: usize, resident: &Resident| {
            only.is_none_or(|i| i == index)
                && skip != Some(index)
                && (only.is_some()
                    || index == active
                    || target == Some(index)
                    || resident.retained
                    || resident.draining)
        };
        let Some(pool) = &self.pool else {
            for (index, resident) in self.residents.iter_mut().enumerate() {
                if selected(index, resident) {
                    resident.process_block();
                }
            }
            return Ok(());
        };
        let (first, others) = self
            .residents
            .split_first_mut()
            .expect("nonempty resident set");
        for (offset, resident) in others.iter_mut().enumerate() {
            let index = offset + 1;
            if selected(index, resident) && resident.error.is_none() {
                // Stable assignment for the full session: native AudioPort binds
                // to its first render thread, including while it is the candidate.
                pool.queue(
                    (index - 1) % pool.helpers(),
                    crate::render::ResidentJob::block(resident),
                );
            }
        }
        pool.start();
        if selected(0, first) {
            first.process_block();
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
        for (index, r) in self.residents.iter_mut().enumerate() {
            if r.error.is_some() {
                continue;
            }
            if let Err(error) = r.session.tick() {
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
