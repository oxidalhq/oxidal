// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! One DSP owner with confirmed controls and guarded whole-native authoring.
use crate::loading::NativeRecovery;
use crate::{PreparedPorts, Processor, ports::PreparationBudget, protocol::*};
use oxidal_lv2::{ControlError, World};
use oxidal_presets::{Bundle, manifest::NodeKind};
use std::collections::BTreeSet;
use std::sync::{Arc, OnceLock, Weak};
pub(crate) mod authoring;
mod capture_scenes;
#[cfg(all(test, feature = "qualification"))]
mod live_edit_tests;
pub(crate) mod models;
mod morph;
mod native_scenes;
pub mod read_back;
mod scene_knobs;
mod sleep;

pub(crate) const MAX_CAPTURE_DEFAULTS: usize = 512;
const MAX_CAPTURE_DEFAULT_BYTES: usize = 128 * 1024;

/// What one session starts with, besides its immutable bundle.
#[derive(Clone, Copy)]
pub(crate) struct StartChoices<'a> {
    pub(crate) recall: Option<&'a Recall>,
    pub(crate) processing: Option<&'a oxidal_presets::manifest::RigProcessing>,
}

// Weak references identify the exact controls without retaining their data.
// Arc::make_mut detaches them even for readback edits with no revision bump.
#[derive(Debug)]
struct PreparedComparison {
    state: Weak<Snapshot>,
    initial: Weak<Vec<Control>>,
    initial_eq: Weak<Vec<NodeEq>>,
    sleep_changed: bool,
    result: Arc<OnceLock<(String, bool)>>,
}

#[derive(Debug)]
pub struct Session {
    prepared: std::cell::RefCell<Option<PreparedComparison>>,
    pub(crate) graph: PreparedPorts,
    pub(crate) bundle: Bundle,
    pub(crate) initial: std::sync::Arc<Vec<Control>>,
    pub(crate) initial_eq: Arc<Vec<NodeEq>>,
    // The owner edits this between blocks. A status request can hold the
    // same immutable controls while it builds a reply outside the PCM lock.
    state: Arc<Snapshot>,
    // Only the small, advancing morph status changes on the audio thread.
    morph_status: Option<MorphStatus>,
    failed: bool,
    /// Another thread plays this rig, so its owner does slow work on captures
    /// without the rig lock: reading controls back and changing models.
    live: bool,
    /// Nodes whose controls were turned and not read back yet.
    unread: std::collections::BTreeSet<String>,
    replay_token: u64,
    model_task: oxidal_tone3000::model_preparation::Models,
    model_root: Option<std::path::PathBuf>,
    model_node: Option<String>,
    rate: f64,
    /// Scene control ramps started; read the plugins back once they end.
    scene_readback: bool,
    motion: crate::morph::Motion,
    initial_sleep_enabled: Option<bool>,
    sleep_pending: Option<sleep::Pending>,
    sleep_message: Option<String>,
    capture_fade_remaining: usize,
    /// The scene chosen last. It stays when one of its values changes.
    scene_chosen: Option<String>,
    authoring_histories: std::collections::BTreeMap<String, oxidal_tone3000::working::Authoring>,
}
impl Session {
    pub fn new(
        bundle: Bundle,
        world: &World,
        rate: f64,
        frames: usize,
        budget: usize,
    ) -> Result<Self, String> {
        Self::new_with_working(bundle, world, rate, frames, budget, None)
    }
    pub fn new_with_working(
        bundle: Bundle,
        world: &World,
        rate: f64,
        frames: usize,
        budget: usize,
        working: Option<(&std::path::Path, &[NodeWorking])>,
    ) -> Result<Self, String> {
        let budget = PreparationBudget::standalone(&bundle, budget);
        Self::new_with_budget(
            bundle,
            world,
            rate,
            frames,
            budget,
            NativeRecovery {
                working,
                models: &[],
                processing: None,
            },
        )
    }

    pub(crate) fn new_with_budget(
        bundle: Bundle,
        world: &World,
        rate: f64,
        frames: usize,
        budget: PreparationBudget,
        recovery: NativeRecovery<'_>,
    ) -> Result<Self, String> {
        let working = recovery.working;
        let (mut graph, saved_before_working, native_bypass_defaults) =
            PreparedPorts::load_for_session(&bundle, world, rate, frames, budget, recovery)?;
        let host = bundle
            .manifest()
            .oxidal
            .as_ref()
            .ok_or("Missing host graph")?;
        let mut controls = Vec::new();
        let mut eq = Vec::new();
        let mut slots = Vec::new();
        let mut authoring = Vec::new();
        let mut authoring_histories = std::collections::BTreeMap::new();
        for node in &host.graph.nodes {
            match graph.processor_mut(&node.id) {
                Some(Processor::Native(p)) => {
                    eq.push(NodeEq {
                        node: node.id.clone(),
                        blocks: p.eq_snapshot().map_err(|e| e.to_string())?,
                    });
                    slots.push(NodeSlots {
                        node: node.id.clone(),
                        // Extracted roles expose replacement, never insertion.
                        slots: if p.processing_role()
                            == oxidal_tone3000::ProcessingRole::WholePreset
                        {
                            p.slots().map_err(|e| e.to_string())?
                        } else {
                            vec![]
                        },
                    });
                    controls.extend(native_controls(&node.id, p)?);
                    if p.processing_role() == oxidal_tone3000::ProcessingRole::WholePreset {
                        p.set_solo(oxidal_audio::tools::Solo::None)
                            .map_err(|e| e.to_string())?;
                        let receipt = working
                            .and_then(|(_, rows)| rows.iter().find(|r| r.node == node.id))
                            .map(|r| r.receipt.clone());
                        let owner = oxidal_tone3000::working::Authoring::for_source(
                            working
                                .map(|(root, _)| root)
                                .unwrap_or(std::path::Path::new(".")),
                            authoring::origin(bundle.revision(), &node.id),
                            receipt,
                        );
                        authoring.push(NodeAuthoring {
                            node: node.id.clone(),
                            status: owner.snapshot(p)?,
                        });
                        if working.is_some() {
                            authoring_histories.insert(node.id.clone(), owner);
                        }
                    }
                }
                Some(Processor::Lv2(p)) => {
                    let scene_ports = crate::ports::scene_symbols(p.info());
                    for port in p.info().ports.iter().filter(|p| p.input && p.control) {
                        let value = p.value(port.index)?;
                        port.normalize(value)?;
                        let per_scene = scene_ports.contains(&port.symbol);
                        controls.push(Control {
                            target: Target::Lv2 {
                                node: node.id.clone(),
                                symbol: port.symbol.clone(),
                            },
                            label: port.symbol.clone(),
                            value: f64::from(value),
                            minimum: f64::from(port.minimum.ok_or("Missing range")?),
                            maximum: f64::from(port.maximum.ok_or("Missing range")?),
                            integer: port.integer,
                            toggle: port.toggled,
                            logarithmic: port.logarithmic,
                            display: port.display(value),
                            scale_points: port.scale_points.clone(),
                            saved: None,
                            per_scene,
                        });
                    }
                }
                None => {}
            }
            if matches!(node.kind, NodeKind::Tone3000 | NodeKind::Lv2) {
                controls.push(Control {
                    target: Target::Bypass {
                        node: node.id.clone(),
                    },
                    label: "Bypass".into(),
                    value: if node.bypassed.unwrap_or(false) {
                        1.0
                    } else {
                        0.0
                    },
                    minimum: 0.0,
                    maximum: 1.0,
                    integer: true,
                    toggle: true,
                    logarithmic: false,
                    display: if node.bypassed.unwrap_or(false) {
                        "On"
                    } else {
                        "Off"
                    }
                    .into(),
                    scale_points: Vec::new(),
                    saved: None,
                    per_scene: true,
                });
            }
            if let Some(gains) = &node.input_gains {
                controls.extend(gains.iter().enumerate().map(|(port, g)| Control {
                    target: Target::Merge {
                        node: node.id.clone(),
                        port,
                    },
                    label: format!("Input {}", port + 1),
                    value: f64::from(*g as f32),
                    minimum: -4.0,
                    maximum: 4.0,
                    integer: false,
                    toggle: false,
                    logarithmic: false,
                    display: format!("{g:.3}"),
                    scale_points: Vec::new(),
                    saved: None,
                    per_scene: false,
                }));
            }
        }
        let scenes = bundle
            .manifest()
            .playback_scenes()
            .map_err(|e| e.to_string())?;
        let stomp_groups = bundle
            .manifest()
            .stomp_groups()
            .map_err(|e| e.to_string())?
            .into_iter()
            .map(|group| StompGroupState {
                id: group.id,
                name: group.name,
                nodes: group.nodes,
                enabled: false,
                partial: false,
            })
            .collect();
        if let Some(scenes) = &scenes {
            capture_scenes::check_targets(&controls, &scenes.scenes[0].native_controls)?;
        }
        let capture_defaults = capture_scenes::saved_defaults(
            &controls,
            working.map_or(&[], |(_, rows)| rows),
            recovery.models,
            saved_before_working,
        );
        let state = Snapshot {
            modified: false,
            matches_saved_scene: false,
            session: format!(
                "rig-{}-{}",
                std::process::id(),
                std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .map_err(|e| e.to_string())?
                    .as_nanos()
            ),
            revision: 0,
            source_revision: bundle.revision().into(),
            controls: controls.clone(),
            eq: eq.clone(),
            buffer_bytes: graph.buffer_bytes(),
            latency_frames: graph.latency_frames(),
            prepared: Vec::new(),
            models: recovery.models.to_vec(),
            working: working.map(|(_, rows)| rows.to_vec()).unwrap_or_default(),
            authoring,
            slots,
            model_change: None,
            capture_defaults,
            native_bypass_defaults: native_bypass_defaults.filter(|defaults| {
                !defaults.is_empty()
                    && serde_json::to_vec(defaults)
                        .is_ok_and(|bytes| bytes.len() <= MAX_CAPTURE_DEFAULT_BYTES)
            }),
            native_bypass_armed: graph.native_scene5().then(|| {
                scenes.as_ref().expect("prepared native scenes").scenes[0]
                    .native_bypass
                    .iter()
                    .map(|row| row.key())
                    .collect()
            }),
            scenes,
            scene: None,
            scene_knobs: Vec::new(),
            scene_transitioning: false,
            morph: None,
            branches: Vec::new(),
            stomp_groups,
            stomp_scene: None,
            branch_sleep: None,
            midi: Default::default(),
        };
        let initial_sleep_enabled = graph.sleep_enabled();
        let mut result = Self {
            graph,
            bundle,
            initial: controls.into(),
            initial_eq: eq.into(),
            state: Arc::new(state),
            prepared: Default::default(),
            morph_status: None,
            failed: false,
            replay_token: 0,
            model_task: Default::default(),
            model_root: None,
            model_node: None,
            authoring_histories,
            rate,
            scene_readback: false,
            motion: Default::default(),
            initial_sleep_enabled,
            sleep_pending: None,
            live: false,
            unread: Default::default(),
            sleep_message: None,
            capture_fade_remaining: 0,
            scene_chosen: None,
        };
        result.apply_initial_scene()?;
        // Nothing has played yet, so the branches the first scene does not use
        // sleep at once instead of draining for seconds while they render.
        result.graph.settle_sleep_cold();
        if !result.state.stomp_groups.is_empty() && result.state.scene.is_none() {
            Arc::make_mut(&mut result.state).scene = result.snapshot().scene;
        }
        if !result.reply_fits()? {
            return Err("Rig controls exceed IPC byte budget".into());
        }
        Ok(result)
    }
    pub(crate) fn new_from_recall(
        bundle: Bundle,
        world: &World,
        rate: f64,
        frames: usize,
        budget: PreparationBudget,
        model_root: Option<&std::path::Path>,
        recall: Option<&Recall>,
    ) -> Result<Self, String> {
        let choices = StartChoices {
            recall,
            processing: None,
        };
        Self::new_from_choices(bundle, world, rate, frames, budget, model_root, choices)
    }
    pub(crate) fn new_from_choices(
        bundle: Bundle,
        world: &World,
        rate: f64,
        frames: usize,
        budget: PreparationBudget,
        model_root: Option<&std::path::Path>,
        StartChoices { recall, processing }: StartChoices<'_>,
    ) -> Result<Self, String> {
        // Restoring these replaces the captures after their processing is set,
        // so the temporary choices would be lost without notice.
        if processing.is_some()
            && recall.is_some_and(|r| !r.working.is_empty() || !r.models.is_empty())
        {
            return Err("Save the changed captures before trying other processing".into());
        }
        let rows = recall.map_or(&[][..], |r| r.working.as_slice());
        let working = match model_root {
            Some(root) => Some((root, rows)),
            None if rows.is_empty() => None,
            None => return Err("Native working store unavailable".into()),
        };
        let scene5 = bundle
            .manifest()
            .extensions
            .contains_key(oxidal_presets::manifest::SCENES_INNER_BYPASS_EXTENSION);
        let models = if scene5 {
            recall.map_or(&[][..], |r| r.models.as_slice())
        } else {
            &[]
        };
        if let Some(recall) = recall
            && recall.source_revision != bundle.revision()
        {
            return Err("Recall revision differs".into());
        }
        let mut session = Self::new_with_budget(
            bundle,
            world,
            rate,
            frames,
            budget,
            NativeRecovery {
                working,
                models,
                processing,
            },
        )?;
        // Native checkpoints were already applied during preparation. A
        // checkpoint-only startup uses the prepared values for every control.
        let recall = recall.filter(|r| {
            !r.values.is_empty()
                || r.eq.is_some()
                || !r.models.is_empty()
                || r.sleep_enabled.is_some()
        });
        if let Some(recall) = recall {
            if recall.models.is_empty() {
                session.restore(recall)?;
            } else if scene5 {
                let mut controls = recall.clone();
                controls.models.clear();
                session.restore(&controls)?;
            } else {
                session.restore_with_models(
                    recall,
                    model_root.ok_or("Model asset store unavailable")?,
                )?;
            }
        }
        Ok(session)
    }

    fn apply_initial_scene(&mut self) -> Result<(), String> {
        let Some(scene) = self
            .state
            .scenes
            .as_ref()
            .and_then(|s| s.initial_scene.clone())
        else {
            return Ok(());
        };
        self.prepare_initial_scene(scene)?;
        Arc::make_mut(&mut self.state).revision = 0;
        std::sync::Arc::make_mut(&mut self.initial).clone_from(&self.state.controls);
        Ok(())
    }
    /// An isolated candidate has never received live input. Set the endpoint
    /// directly before the first PCM sample and keep the saved baseline intact.
    pub fn prepare_initial_scene(&mut self, scene: String) -> Result<(), String> {
        let previous: Vec<_> = self.state.controls.iter().map(|c| c.value).collect();
        self.select_starting_scene(scene.clone())?;
        if self.sleep_pending.is_some() {
            return Err("Starting scene requires live branch preparation".into());
        }
        for (index, old) in previous.into_iter().enumerate() {
            let control = &self.state.controls[index];
            if matches!(control.target, Target::Lv2 { .. }) && old != control.value {
                self.set(index, control.value)
                    .map_err(|error| error.to_string())?;
            }
        }
        self.graph.finish_preparation()?;
        self.capture_fade_remaining = 0;
        self.scene_readback = false;
        if self.live_scene() != Some(scene.as_str()) {
            return Err("Could not confirm the starting scene".into());
        }
        Ok(())
    }

    pub(crate) fn select_starting_scene(&mut self, scene: String) -> Result<(), String> {
        self.choose_scene(
            SceneCommand {
                session: self.state.session.clone(),
                expected_revision: self.state.revision,
                scene,
                release_ms: None,
                native_bypass_preview: None,
            },
            true,
        )
    }

    pub(crate) fn starting_scene_ready(&self, scene: &str) -> Result<bool, String> {
        if let Some(message) = &self.sleep_message {
            return Err(message.clone());
        }
        if self.sleep_pending.is_some()
            || self.graph.scene_transitioning()
            || self.capture_fade_remaining > 0
            || self.scene_readback
        {
            return Ok(false);
        }
        if self.live_scene() != Some(scene) {
            return Err("Could not confirm the starting scene".into());
        }
        Ok(true)
    }

    fn reply_fits(&mut self) -> Result<bool, String> {
        let fits = |session: &Session| {
            serde_json::to_vec(&session.snapshot())
                .map(|bytes| bytes.len() + 65536 <= REPLY_LIMIT)
                .map_err(|e| e.to_string())
        };
        if fits(self)? {
            return Ok(true);
        }
        Arc::make_mut(&mut self.state).native_bypass_defaults = None;
        if fits(self)? {
            return Ok(true);
        }
        Arc::make_mut(&mut self.state).capture_defaults.clear();
        fits(self)
    }
    pub(crate) fn midi_targets(&self) -> Arc<Snapshot> {
        Arc::clone(&self.state)
    }

    pub fn snapshot(&self) -> Snapshot {
        self.capture_snapshot()()
    }

    /// Capture one coherent block. The returned work owns everything needed
    /// to compare scenes, controls and branches after releasing the render lock.
    pub(crate) fn capture_snapshot(&self) -> impl FnOnce() -> Snapshot + use<> {
        let captured = Arc::clone(&self.state);
        let morph = self.morph_status.clone();
        let sleep_changed = self.graph.sleep_enabled() != self.initial_sleep_enabled;
        let transitioning = self.graph.scene_transitioning()
            || self.capture_fade_remaining > 0
            || self.sleep_pending.is_some();
        let branch_sleep = self.graph.sleep_snapshot(
            self.sleep_pending
                .as_ref()
                .and_then(sleep::Pending::requested_scene),
            None,
            self.sleep_message.clone(),
        );
        let baseline = self.initial.clone();
        let initial_eq = self.initial_eq.clone();
        let playing_morph = self.playing_morph();
        move || {
            let mut state = Arc::unwrap_or_clone(captured);
            let eq_unchanged = state.eq == *initial_eq;
            state.modified = Self::modified(&state, &baseline, eq_unchanged, sleep_changed);
            state.scene_transitioning = transitioning;
            state.branch_sleep = branch_sleep;
            state.morph = morph;
            let mut state = Self::finish_snapshot(state, &baseline, eq_unchanged, playing_morph);
            // A changed sleep setting is an edit in every scene.
            state.matches_saved_scene &= !sleep_changed;
            state
        }
    }

    // MIDI reads the same scene and branch decisions as the UI, without
    // building the status reply or copying every control under the rig lock.
    fn selected_scene(state: &Snapshot) -> Option<&oxidal_presets::manifest::Scene> {
        let scenes = state.scenes.as_ref()?;
        let knobs = state.scene_knobs.as_slice();
        let matches = |scene: &&oxidal_presets::manifest::Scene| {
            scene.gains.iter().all(|gain| {
                state.controls.iter().any(|c| {
                    matches!(&c.target, Target::Merge { node, port }
                            if *node == gain.node && *port == usize::from(gain.port))
                        && c.value == f64::from(gain.value as f32)
                })
            }) && scene.controls.iter().all(|control| {
                state.controls.iter().any(|c| {
                    matches!(&c.target, Target::Lv2 { node, symbol }
                            if *node == control.node && *symbol == control.symbol)
                        && c.value
                            == f64::from(
                                scene_knobs::held(knobs, scene, &c.target).unwrap_or(control.value)
                                    as f32,
                            )
                })
            }) && scene.bypass.iter().all(|bypass| {
                state.controls.iter().any(|c| {
                    matches!(&c.target, Target::Bypass { node } if *node == bypass.node)
                        && c.value
                            == scene_knobs::held(knobs, scene, &c.target)
                                .unwrap_or(f64::from(u8::from(bypass.value)))
                })
            }) && scene.native_controls.iter().all(|value| {
                state.controls.iter().any(|c| {
                    capture_scenes::matches_control(c, value)
                        && c.value
                            == f64::from(
                                scene_knobs::held(knobs, scene, &c.target).unwrap_or(value.value)
                                    as f32,
                            )
                })
            }) && scene.native_bypass.iter().all(|target| {
                let key = native_scenes::enabled_target(&target.node, &target.block);
                state
                    .controls
                    .iter()
                    .any(|row| row.target == key && (row.value == 0.0) == target.value)
            })
        };
        scenes
            .scenes
            .iter()
            .find(|s| Some(&s.id) == state.scene.as_ref())
            .filter(matches)
            // Two scenes can differ only by a change that is not saved yet.
            .or_else(|| {
                scenes.scenes.iter().filter(matches).find(|scene| {
                    knobs.iter().all(|knob| {
                        let held = scene_knobs::held(knobs, scene, &knob.target);
                        state
                            .controls
                            .iter()
                            .find(|c| c.target == knob.target)
                            .is_none_or(|c| held.is_none_or(|v| c.value as f32 == v as f32))
                    })
                })
            })
            .or_else(|| scenes.scenes.iter().find(matches))
    }

    fn live_scene(&self) -> Option<&str> {
        if self.playing_morph() {
            self.morph_status.as_ref().map(|m| m.base.as_str())
        } else {
            Self::selected_scene(&self.state).map(|s| s.id.as_str())
        }
    }

    fn branch_levels(state: &Snapshot, branch: &oxidal_presets::manifest::Scene) -> (bool, bool) {
        let mut enabled = false;
        let mut full = true;
        for gain in &branch.gains {
            let current = state
                .controls
                .iter()
                .find(|c| {
                    matches!(&c.target, Target::Merge { node, port }
                    if *node == gain.node && *port == usize::from(gain.port))
                })
                .expect("prepared branch gain")
                .value;
            enabled |= current != 0.0;
            full &= current == f64::from(gain.value as f32);
        }
        (enabled, enabled && !full)
    }

    fn finish_snapshot(
        mut state: Snapshot,
        baseline: &[Control],
        eq_unchanged: bool,
        playing_morph: bool,
    ) -> Snapshot {
        if !state.stomp_groups.is_empty() {
            state.stomp_scene.clone_from(&state.scene);
            for group in &mut state.stomp_groups {
                (group.enabled, group.partial) = group.read_enabled(&state.controls);
            }
        }

        // Each control says what the saved preset holds while it differs:
        // the value the playing scene saves, else the preset's own value.
        let scene = state.scenes.as_ref().and_then(|all| {
            all.scenes
                .iter()
                .chain(&all.branches)
                .find(|s| Some(&s.id) == state.scene.as_ref())
        });
        let saved: Vec<Option<f64>> = state
            .controls
            .iter()
            .zip(baseline.iter())
            .map(|(current, initial)| {
                if current.target != initial.target {
                    return None;
                }
                let held = scene
                    .and_then(|scene| scene_value(scene, &current.target))
                    .unwrap_or(initial.value);
                (current.value != held).then_some(held)
            })
            .collect();
        for (current, saved) in state.controls.iter_mut().zip(saved) {
            current.saved = saved;
        }
        scene_knobs::mark(&mut state);

        if let Some(scenes) = &state.scenes {
            let selected = Self::selected_scene(&state);
            let matches_saved_scene = Self::holds_saved_scene(&state, baseline, eq_unchanged);
            // A stomp can break the saved scene match without ending the overlay.
            // Keep the return-to-Base control reachable until it finishes.
            state.scene = if playing_morph {
                state.morph.as_ref().map(|m| m.base.clone())
            } else {
                selected.map(|s| s.id.clone())
            };
            state.matches_saved_scene = matches_saved_scene;
            state.branches = scenes
                .branches
                .iter()
                .map(|branch| {
                    let (enabled, partial) = Self::branch_levels(&state, branch);
                    BranchState {
                        id: branch.id.clone(),
                        name: branch.name.clone(),
                        enabled,
                        partial,
                    }
                })
                .collect();
        }

        if let Some(sleep) = &mut state.branch_sleep {
            sleep.active_scene = state.scene.clone();
        }
        state
    }
    // The live owner can capture a whole bank without walking its controls
    // under the render lock. Only the owner edits these shared snapshots.
    pub(crate) fn capture_prepared(&self) -> impl FnOnce() -> (String, bool) + use<> {
        let sleep_changed = self.graph.sleep_enabled() != self.initial_sleep_enabled;
        let mut cached = self.prepared.borrow_mut();
        let comparison = cached
            .take()
            .filter(|c| {
                c.state.as_ptr() == Arc::as_ptr(&self.state)
                    && c.initial.as_ptr() == Arc::as_ptr(&self.initial)
                    && c.initial_eq.as_ptr() == Arc::as_ptr(&self.initial_eq)
                    && c.sleep_changed == sleep_changed
            })
            .unwrap_or_else(|| PreparedComparison {
                state: Arc::downgrade(&self.state),
                initial: Arc::downgrade(&self.initial),
                initial_eq: Arc::downgrade(&self.initial_eq),
                sleep_changed,
                result: Arc::default(),
            });
        let result = comparison.result.clone();
        *cached = Some(comparison);
        // The owner never waits here for another reader. Each unfinished
        // comparison carries its own references until after the lock drops.
        let inputs = result.get().is_none().then(|| {
            (
                self.state.clone(),
                self.initial.clone(),
                self.initial_eq.clone(),
            )
        });
        move || {
            result
                .get_or_init(|| {
                    let (state, initial, initial_eq) = inputs.expect("uncached prepared status");
                    // A ready preset left on another of its scenes has no edit to lose.
                    let eq_unchanged = state.eq == *initial_eq;
                    let modified = sleep_changed
                        || Self::modified(&state, &initial, eq_unchanged, false)
                            && !Self::holds_saved_scene(&state, &initial, eq_unchanged);
                    (state.source_revision.clone(), modified)
                })
                .clone()
        }
    }

    /// Every control is where one of the preset's own scenes saved it.
    fn holds_saved_scene(state: &Snapshot, initial: &[Control], eq_unchanged: bool) -> bool {
        Self::selected_scene(state).is_some_and(|scene| {
            eq_unchanged
                && state.scene_knobs.is_empty()
                && state.models.is_empty()
                && state.working.is_empty()
                && state.controls.len() == initial.len()
                && state
                    .controls
                    .iter()
                    .zip(initial)
                    .all(|(current, initial)| {
                        current.target == initial.target
                            && current.value as f32
                                == scene_value(scene, &current.target).unwrap_or(initial.value)
                                    as f32
                    })
        })
    }

    fn modified(
        state: &Snapshot,
        initial: &[Control],
        eq_unchanged: bool,
        sleep_changed: bool,
    ) -> bool {
        sleep_changed
            || !eq_unchanged
            || !state.models.is_empty()
            || !state.working.is_empty()
            || !state.scene_knobs.is_empty()
            || state
                .controls
                .iter()
                .zip(initial)
                .any(|(current, initial)| current.value != initial.value)
    }

    pub(crate) fn source_revision(&self) -> &str {
        &self.state.source_revision
    }
    pub(crate) fn is(&self, session: &str) -> bool {
        self.state.session == session
    }
    pub(crate) fn matches_cursor(&self, session: &str, revision: u64) -> bool {
        self.state.session == session && self.state.revision == revision
    }
    pub(crate) fn buffer_bytes(&self) -> usize {
        self.state.buffer_bytes
    }
    pub(crate) fn latency_frames(&self) -> u32 {
        self.state.latency_frames
    }
    pub fn healthy(&self) -> bool {
        !self.failed
    }
    pub fn channels(&self) -> (usize, usize) {
        self.graph.channels()
    }
    pub fn process(&mut self, input: &[&[f32]], output: &mut [&mut [f32]]) -> Result<(), String> {
        if self.failed {
            for port in output {
                port.fill(0.0);
            }
            return Err("Failed rig session".into());
        }
        let result = self.graph.process(input, output);
        if result.is_err() {
            self.failed = true;
        } else {
            if let Some(m) = &mut self.morph_status {
                self.motion.advance(m, self.graph.frames());
            }
            self.capture_fade_remaining = self
                .capture_fade_remaining
                .saturating_sub(self.graph.frames());
        }
        result
    }
    /// JUCE dispatch handle for the owner to pump outside the rig lock.
    pub(crate) fn dispatcher(&mut self) -> Option<oxidal_tone3000::PumpPort> {
        if self.failed {
            return None;
        }
        for node in &self.bundle.manifest().oxidal.as_ref()?.graph.nodes {
            if let Some(Processor::Native(p)) = self.graph.processor_mut(&node.id) {
                return Some(crate::render::pump_port(p));
            }
        }
        None
    }
    /// Owner upkeep without JUCE dispatch: latency verification and model steps.
    pub(crate) fn tick(&mut self) -> Result<(), String> {
        if self.failed {
            return Err("Failed rig session".into());
        }
        if let Err(error) = self
            .graph
            .verify_latency()
            .and_then(|()| self.graph.verify_warm_scene_health())
        {
            self.failed = true;
            return Err(error);
        }
        self.finish_sleep_change()?;
        self.settle_scene_controls()?;
        self.advance_model()
    }
    pub fn pump(&mut self) -> Result<(), String> {
        if self.failed {
            return Err("Failed rig session".into());
        }
        for node in &self.bundle.manifest().oxidal.as_ref().unwrap().graph.nodes {
            if let Some(Processor::Native(p)) = self.graph.processor_mut(&node.id) {
                if let Err(e) = p.pump() {
                    self.failed = true;
                    return Err(e.to_string());
                }
                // JUCE's message loop is process-wide; one dispatch per owner tick.
                break;
            }
        }
        if crate::render::render_thread_enabled()
            && let Err(error) = self.graph.verify_latency()
        {
            self.failed = true;
            return Err(error);
        }
        if let Err(error) = self.graph.verify_warm_scene_health() {
            self.failed = true;
            return Err(error);
        }
        self.finish_sleep_change()?;
        self.settle_scene_controls()?;
        self.advance_model()
    }
    pub fn apply(&mut self, command: ControlCommand) -> Result<(), String> {
        let scope = command.scope;
        let turn = match scope {
            KnobScope::Shared => None,
            _ => self.begin_turn(|target| target == &command.target),
        };
        self.apply_control(command, true)?;
        self.end_turn(turn, scope);
        Ok(())
    }

    fn apply_control(&mut self, command: ControlCommand, with_sleep: bool) -> Result<(), String> {
        self.require_base()?;
        if self.measurement_pending() || self.gesture_pending() {
            return Err("Cancel measurement before editing".into());
        }
        if self.model_pending() {
            return Err("Finish model preparation before adjusting controls".into());
        }
        if self.failed {
            return Err("Failed rig session".into());
        }
        if command.session != self.state.session || command.expected_revision != self.state.revision
        {
            return Err("rig_control_conflict; refresh status".into());
        }
        let index = self
            .state
            .controls
            .iter()
            .position(|c| c.target == command.target)
            .ok_or("Unknown rig control")?;
        if !self.state.controls[index].accepts(command.value) {
            return Err("Invalid rig control value".into());
        }
        let revision = self
            .state
            .revision
            .checked_add(1)
            .ok_or("Rig revision exhausted")?;
        if with_sleep
            && let Target::Merge { node, port } = &command.target
            && self.graph.sleep_owns_return(node, *port)
        {
            let gain = oxidal_presets::manifest::SceneGain {
                node: node.clone(),
                port: *port as u8,
                value: command.value,
            };
            if self.queue_sleep_change(
                std::slice::from_ref(&gain),
                sleep::Pending::Control(command),
            )? {
                return Ok(());
            }
            let fade = self
                .state
                .scenes
                .as_ref()
                .ok_or("Rig has no scenes")?
                .fade_ms;
            self.apply_mix(&[gain], fade, fade, false)?;
            Arc::make_mut(&mut self.state).scene = None;
            return Ok(());
        }
        if let Some((node, block)) = self.armed_edit(&command.target) {
            let (node, block) = (node.to_owned(), block.to_owned());
            self.set_native_bypass(index, &node, &block, command.value as f32)?;
            Arc::make_mut(&mut self.state).revision = revision;
            return Ok(());
        }
        let result = self.set(index, command.value);
        // Native errors after admission may have changed DSP; never retain a
        // supposedly confirmed state or continue playback after an ambiguous result.
        if let Err(reason) = result {
            if !matches!(
                reason,
                ControlError::LatencyRestored | ControlError::ReadbackRestored
            ) {
                self.failed = true;
            }
            return Err(reason.to_string());
        }
        Arc::make_mut(&mut self.state).revision = revision;
        Ok(())
    }
    pub fn restore_plugin_defaults(
        &mut self,
        command: oxidal_lv2::protocol::PluginDefaultsCommand,
    ) -> Result<(), String> {
        self.apply_plugin_settings(command, None)
    }
    pub fn apply_plugin_settings(
        &mut self,
        command: oxidal_lv2::protocol::PluginDefaultsCommand,
        settings: Option<(&str, &std::collections::BTreeMap<String, f32>)>,
    ) -> Result<(), String> {
        self.require_base()?;
        if !self.matches_cursor(&command.session, command.expected_revision) {
            return Err("rig_control_conflict; refresh status".into());
        }
        if self.failed
            || self.model_pending()
            || self.gesture_pending()
            || self.measurement_pending()
            || self.graph.scene_transitioning()
            || self.capture_fade_remaining > 0
        {
            return Err("Finish the current rig transition or edit first".into());
        }
        let revision = self
            .state
            .revision
            .checked_add(1)
            .ok_or("Rig revision exhausted")?;
        let Some(Processor::Lv2(plugin)) = self.graph.processor_mut(&command.node) else {
            return Err("Block settings require a running LV2 node".into());
        };
        let values = match settings {
            Some((uri, controls)) => plugin.named_settings(uri, controls)?,
            None => plugin.factory_defaults()?,
        };
        let confirmed = values
            .values()
            .iter()
            .map(|&(index, value)| {
                let port = &plugin.info().ports[index as usize];
                let target = Target::Lv2 {
                    node: command.node.clone(),
                    symbol: port.symbol.clone(),
                };
                let control = self
                    .state
                    .controls
                    .iter()
                    .position(|c| c.target == target && c.accepts(f64::from(value)))
                    .ok_or("Missing or invalid rig control binding")?;
                Ok((control, f64::from(value), port.display(value)))
            })
            .collect::<Result<Vec<_>, String>>()?;
        let turn = self.begin_turn(
            |target| matches!(target, Target::Lv2 { node, .. } if *node == command.node),
        );
        let Some(Processor::Lv2(plugin)) = self.graph.processor_mut(&command.node) else {
            return Err("Block settings require a running LV2 node".into());
        };
        if let Err(error) = plugin.write_values(&values) {
            self.failed = !plugin.healthy();
            return Err(error.to_string());
        }
        for (index, value, display) in confirmed {
            let control = &mut Arc::make_mut(&mut self.state).controls[index];
            control.value = value;
            control.display = display;
        }
        self.end_turn(
            turn,
            if command.all_scenes {
                KnobScope::AllScenes
            } else {
                KnobScope::Scene
            },
        );
        Arc::make_mut(&mut self.state).revision = revision;
        Ok(())
    }
    /// Select a validated scene on the already running graph. All targets are
    /// admitted before the first gain, control or bypass ramp starts.
    ///
    /// Unsaved changes stay with their scenes. Choosing the scene that already
    /// plays goes back to what it saved.
    pub fn select_scene(&mut self, command: SceneCommand) -> Result<(), String> {
        let preview = command.native_bypass_preview.is_some();
        self.choose_scene(command, preview)
    }
    fn choose_scene(&mut self, command: SceneCommand, keep_changes: bool) -> Result<(), String> {
        if self.failed || self.model_pending() {
            return Err("Rig is not ready for scene selection".into());
        }
        if !self.matches_cursor(&command.session, command.expected_revision) {
            return Err("rig_control_conflict; refresh status".into());
        }
        if command
            .release_ms
            .is_some_and(|ms| ms > crate::protocol::MAX_RELEASE_MS)
        {
            return Err("Scene blend must be at most 10 seconds".into());
        }
        let scenes = self.state.scenes.as_ref().ok_or("Rig has no scenes")?;
        let scene = scenes
            .scenes
            .iter()
            .find(|s| s.id == command.scene)
            .ok_or("Unknown rig scene")?;
        let gains = scene.gains.clone();
        let knobs = self.knobs_after(&scene.id, keep_changes);
        let scene_knobs::SceneValues {
            controls,
            native: capture_controls,
            bypass,
            extra,
        } = self.scene_values(scene, &knobs);
        let mut native_bypass = scene.native_bypass.clone();
        if let Some(edits) = &command.native_bypass_preview {
            let armed = self
                .state
                .native_bypass_armed
                .as_ref()
                .ok_or("Prepare capture blocks before preview")?;
            if edits.is_empty() || edits.len() > armed.len() {
                return Err("Invalid capture block preview".into());
            }
            for (index, edit) in edits.iter().enumerate() {
                let same = |node: &str, block: &str| edit.node == node && edit.block == block;
                if edits[..index].iter().any(|row| same(&row.node, &row.block))
                    || !armed.iter().any(|row| same(&row.node, &row.block))
                {
                    return Err("Preview requires unique, already prepared capture blocks".into());
                }
                let row = native_bypass
                    .iter_mut()
                    .find(|row| same(&row.node, &row.block))
                    .ok_or("Capture block is missing from the saved scene")?;
                row.value = edit.value;
            }
        }
        if (!capture_controls.is_empty() || !native_bypass.is_empty())
            && (self.gesture_pending() || self.measurement_pending())
        {
            return Err(
                "Finish the active native adjustment before selecting a capture scene".into(),
            );
        }
        let fade_ms = scenes.fade_ms;
        // A blend keeps the outgoing scene sounding while it fades out.
        let release_ms = command.release_ms.unwrap_or(fade_ms).max(fade_ms);
        // Every control target is checked before the first gain moves, so a
        // refused scene leaves the mix and every plugin as they were.
        self.graph.check_scene_controls(&controls)?;
        self.graph.check_scene_bypass(&bypass)?;
        self.check_capture_scene(&capture_controls)?;
        let scene5 = self.graph.native_scene5();
        self.graph.check_scene_gains(
            &gains,
            self.fade_frames(fade_ms),
            self.fade_frames(release_ms),
        )?;
        if self.queue_sleep_change(&gains, sleep::Pending::Scene(command.clone()))? {
            return Ok(());
        }
        if scene5 {
            self.state
                .revision
                .checked_add(1)
                .ok_or("Rig revision exhausted")?;
            self.apply_native_scene(&native_bypass, &capture_controls)?;
        }
        let applied = self
            .apply_mix(
                &gains,
                fade_ms,
                release_ms,
                command.release_ms.unwrap_or(0) == 0,
            )
            .and_then(|()| self.apply_scene_controls(&controls, fade_ms));
        if let Err(error) = applied {
            self.failed |= scene5;
            return Err(error);
        }
        if !scene5 && let Err(error) = self.apply_capture_scene(&capture_controls) {
            self.failed = true;
            return Err(error);
        }
        self.graph.scene_bypass(&bypass, self.fade_frames(fade_ms));
        for bypass in bypass {
            let control = Arc::make_mut(&mut self.state)
                .controls
                .iter_mut()
                .find(|c| matches!(&c.target, Target::Bypass { node } if *node == bypass.node))
                .unwrap();
            control.value = f64::from(u8::from(bypass.value));
            control.display = if bypass.value { "On" } else { "Off" }.into();
        }
        for (index, value) in extra {
            if let Err(error) = self.set(index, value) {
                self.failed = true;
                return Err(error.to_string());
            }
        }
        self.morph_status = None;
        self.scene_chosen = Some(command.scene.clone());
        let state = Arc::make_mut(&mut self.state);
        state.scene_knobs = knobs;
        state.scene = Some(command.scene);
        Ok(())
    }
    /// Branch controls change only their declared selector inputs. Other ready
    /// branches and shared downstream processors retain their current state.
    pub fn set_branch(&mut self, command: BranchCommand) -> Result<(), String> {
        self.require_base()?;
        if self.failed || self.model_pending() {
            return Err("Rig is not ready for branch control".into());
        }
        if !self.matches_cursor(&command.session, command.expected_revision) {
            return Err("rig_control_conflict; refresh status".into());
        }
        let scenes = self.state.scenes.as_ref().ok_or("Rig has no branches")?;
        let branch = scenes
            .branches
            .iter()
            .find(|b| b.id == command.branch)
            .ok_or("Unknown rig branch")?;
        let gains: Vec<_> = branch
            .gains
            .iter()
            .cloned()
            .map(|mut gain| {
                if !command.enabled {
                    gain.value = 0.0;
                }
                gain
            })
            .collect();
        let fade_ms = scenes.fade_ms;
        if self.queue_sleep_change(&gains, sleep::Pending::Branch(command))? {
            return Ok(());
        }
        self.apply_mix(&gains, fade_ms, fade_ms, false)?;
        Arc::make_mut(&mut self.state).scene = None;
        Ok(())
    }
    /// Toggle all declared warm bypass targets together and keep other values.
    pub fn stomp_group(&mut self, command: StompGroupCommand) -> Result<(), String> {
        if !self.matches_cursor(&command.session, command.expected_revision) {
            return Err("rig_control_conflict; refresh status".into());
        }
        if self.failed
            || self.model_pending()
            || self.gesture_pending()
            || self.measurement_pending()
            || self.sleep_pending.is_some()
        {
            return Err("Rig is not ready for a stomp group change".into());
        }
        let group = self
            .state
            .stomp_groups
            .iter()
            .find(|group| group.id == command.group)
            .ok_or("Unknown rig stomp group")?;
        let bypass = group.read_enabled(&self.state.controls).0;
        let controls = group
            .nodes
            .iter()
            .map(|node| {
                self.state
                    .controls
                    .iter()
                    .position(|control| matches!(&control.target, Target::Bypass { node: target } if node == target))
                    .ok_or("Stomp group bypass control is unavailable")
            })
            .collect::<Result<Vec<_>, _>>()?;
        let targets: Vec<_> = group
            .nodes
            .iter()
            .map(|node| oxidal_presets::manifest::SceneBypass {
                node: node.clone(),
                value: bypass,
            })
            .collect();
        self.graph.check_warm_bypass_targets(&targets)?;
        let fade = self.fade_frames(
            self.state
                .scenes
                .as_ref()
                .ok_or("Rig has no scenes")?
                .fade_ms,
        );
        let revision = self
            .state
            .revision
            .checked_add(1)
            .ok_or("Rig revision exhausted")?;
        self.graph.scene_bypass(&targets, fade);
        for index in controls {
            Arc::make_mut(&mut self.state).controls[index].value = f64::from(u8::from(bypass));
            Arc::make_mut(&mut self.state).controls[index].display =
                if bypass { "On" } else { "Off" }.into();
        }
        Arc::make_mut(&mut self.state).revision = revision;
        Ok(())
    }
    /// Shared hardware/test dispatch: MIDI never owns a second copy of mix state.
    /// True means a mapped trigger was accepted, including an unchanged target.
    pub fn midi_message(
        &mut self,
        settings: &oxidal_audio::midi::Settings,
        message: oxidal_audio::midi::Message,
    ) -> Result<bool, String> {
        if let Some(scene) = settings.scene(message) {
            if self.live_scene() != Some(scene)
                || self.scene_changed(scene)
                || (!self.state.stomp_groups.is_empty()
                    && self.state.scene.as_deref() != Some(scene))
            {
                self.select_scene(SceneCommand {
                    session: self.state.session.clone(),
                    expected_revision: self.state.revision,
                    scene: scene.into(),
                    release_ms: None,
                    native_bypass_preview: None,
                })?;
            }
            return Ok(true);
        }
        if let Some((binding, target)) = settings.branch(message) {
            let branch = self
                .state
                .scenes
                .as_ref()
                .and_then(|s| s.branches.iter().find(|b| b.id == binding.branch))
                .ok_or("MIDI branch is unavailable")?;
            let (current, partial) = Self::branch_levels(&self.state, branch);
            let enabled = target.unwrap_or(!current);
            if enabled != current || partial {
                self.set_branch(BranchCommand {
                    session: self.state.session.clone(),
                    expected_revision: self.state.revision,
                    branch: binding.branch.clone(),
                    enabled,
                })?;
            }
            return Ok(true);
        }
        if let Some((binding, raw)) = settings.parameter(message) {
            if let Target::StompGroup { group } = &binding.target {
                if raw >= 64 {
                    self.stomp_group(StompGroupCommand {
                        session: self.state.session.clone(),
                        expected_revision: self.state.revision,
                        group: group.clone(),
                    })?;
                }
                return Ok(true);
            }
            let control = self
                .state
                .controls
                .iter()
                .find(|c| c.target == binding.target)
                .ok_or("MIDI parameter is unavailable")?;
            let Some(value) = control.midi_value(binding.mode, raw)? else {
                return Ok(true);
            };
            if (value as f32) != (control.value as f32) {
                let command = ControlCommand {
                    session: self.state.session.clone(),
                    expected_revision: self.state.revision,
                    target: binding.target.clone(),
                    value,
                    // A pedal sweep must not jump when the scene changes.
                    scope: KnobScope::Shared,
                };
                self.apply(command)?;
            }
            return Ok(true);
        }
        Ok(false)
    }
    fn fade_frames(&self, ms: u32) -> u32 {
        (self.rate * f64::from(ms) / 1000.0).round().max(1.0) as u32
    }
    fn apply_mix(
        &mut self,
        gains: &[oxidal_presets::manifest::SceneGain],
        fade_ms: u32,
        release_ms: u32,
        trails: bool,
    ) -> Result<(), String> {
        let revision = self
            .state
            .revision
            .checked_add(1)
            .ok_or("Rig revision exhausted")?;
        self.graph.scene_gains(
            gains,
            self.fade_frames(fade_ms),
            self.fade_frames(release_ms),
            trails,
        )?;
        for gain in gains {
            let target = Target::Merge {
                node: gain.node.clone(),
                port: usize::from(gain.port),
            };
            let control = Arc::make_mut(&mut self.state)
                .controls
                .iter_mut()
                .find(|c| c.target == target)
                .unwrap();
            control.value = f64::from(gain.value as f32);
            control.display = format!("{:.3}", control.value);
        }
        Arc::make_mut(&mut self.state).revision = revision;
        Ok(())
    }
    /// Starts the host ramps of a scene's plugin controls (over the preset's
    /// fade) and publishes each target at once, as the scene's gains are.
    fn apply_scene_controls(
        &mut self,
        controls: &[oxidal_presets::manifest::SceneControl],
        fade_ms: u32,
    ) -> Result<(), String> {
        if controls.is_empty() {
            return Ok(());
        }
        let frames = self.fade_frames(fade_ms);
        if let Err(error) = self.graph.scene_controls(controls, frames) {
            // Targets were admitted; a refusal now means the DSP state is unknown.
            self.failed = true;
            return Err(error);
        }
        for control in controls {
            let value = control.value as f32;
            let display = match self.graph.processor_mut(&control.node) {
                Some(Processor::Lv2(p)) => p
                    .info()
                    .ports
                    .iter()
                    .find(|p| p.symbol == control.symbol)
                    .map(|p| p.display(value)),
                _ => None,
            }
            .ok_or("Missing LV2 port")?;
            let c = Arc::make_mut(&mut self.state)
                .controls
                .iter_mut()
                .find(|c| {
                    matches!(&c.target, Target::Lv2 { node, symbol }
                        if *node == control.node && *symbol == control.symbol)
                })
                .ok_or("Missing scene control")?;
            c.value = f64::from(value);
            c.display = display;
        }
        self.scene_readback = true;
        Ok(())
    }
    /// After the ramps end, publish what the plugins actually hold.
    fn settle_scene_controls(&mut self) -> Result<(), String> {
        if !self.scene_readback || self.graph.scene_transitioning() {
            return Ok(());
        }
        self.scene_readback = false;
        let state = Arc::make_mut(&mut self.state);
        let Some(scenes) = &state.scenes else {
            return Ok(());
        };
        let knobs = state.scene_knobs.iter().filter_map(|k| match &k.target {
            Target::Lv2 { node, symbol } => Some((node, symbol)),
            _ => None,
        });
        for (node, symbol) in scenes.scenes[0]
            .controls
            .iter()
            .map(|c| (&c.node, &c.symbol))
            .chain(knobs)
        {
            let Some(Processor::Lv2(p)) = self.graph.processor_mut(node) else {
                return Err("Missing LV2 processor".into());
            };
            let port = p
                .info()
                .ports
                .iter()
                .find(|p| p.symbol == *symbol)
                .ok_or("Missing LV2 port")?;
            let actual = p.value(port.index)?;
            if let Some(c) = state.controls.iter_mut().find(|c| {
                matches!(&c.target, Target::Lv2 { node: n, symbol: s } if n == node && s == symbol)
            }) && c.value.to_bits() != f64::from(actual).to_bits() {
                c.value = f64::from(actual);
                c.display = port.display(actual);
            }
        }
        Ok(())
    }
    pub fn apply_eq(&mut self, command: EqCommand) -> Result<(), String> {
        if self.measurement_pending() || self.gesture_pending() {
            return Err("Cancel measurement before editing EQ".into());
        }
        if self.model_pending() {
            return Err("Finish model preparation before adjusting EQ".into());
        }
        if self.failed
            || command.session != self.state.session
            || command.expected_revision != self.state.revision
        {
            return Err("Stale or failed rig session".into());
        }
        let index = self
            .state
            .eq
            .iter()
            .position(|e| e.node == command.node)
            .ok_or("EQ requires a whole-native node")?;
        let mut expected = self.state.eq[index].blocks.clone();
        let block = expected
            .iter_mut()
            .find(|b| b.block_id == command.block_id)
            .ok_or("Unknown EQ block")?;
        command.edit.apply(&mut block.eq)?;
        if expected == self.state.eq[index].blocks {
            return Ok(());
        }
        let revision = self
            .state
            .revision
            .checked_add(1)
            .ok_or("Rig revision exhausted")?;
        let result = (|| {
            let Some(Processor::Native(p)) = self.graph.processor_mut(&command.node) else {
                return Err("Missing EQ processor".to_owned());
            };
            p.set_eq(&command.block_id, &command.edit)
                .map_err(|e| e.to_string())?;
            let actual = p.eq_snapshot().map_err(|e| e.to_string())?;
            if actual != expected {
                return Err("EQ readback differs".into());
            }
            Ok(actual)
        })();
        match result {
            Ok(blocks) => {
                Arc::make_mut(&mut self.state).eq[index].blocks = blocks;
                Arc::make_mut(&mut self.state).revision = revision;
                Ok(())
            }
            Err(error) => {
                self.failed = true;
                Err(error)
            }
        }
    }
    fn set(&mut self, index: usize, value: f64) -> Result<(), ControlError> {
        let target = self.state.controls[index].target.clone();
        if let Target::Native { node, parameter } = &target {
            let Some(Processor::Native(p)) = self.graph.processor_mut(node) else {
                return Err("Missing native processor".into());
            };
            // A pedal can send this many times a second. Reading the whole
            // engine back takes longer than an audio block.
            if let Some(display) = p
                .set_block_control(parameter, value as f32)
                .map_err(|e| e.to_string())?
            {
                let c = &mut Arc::make_mut(&mut self.state).controls[index];
                c.value = f64::from(value as f32);
                c.display = display;
                return Ok(());
            }
            if self.live {
                return Ok(read_back::set_now(
                    p,
                    &mut Arc::make_mut(&mut self.state).controls,
                    &mut self.unread,
                    (node, parameter),
                    value as f32,
                )?);
            }
            p.set_live_control(parameter, value as f32)
                .map_err(|e| e.to_string())?;
            let read = p.live_controls().map_err(|e| e.to_string())?;
            return Ok(read_back::publish(
                &mut Arc::make_mut(&mut self.state).controls,
                node,
                &read,
            )?);
        }
        let bypass_frames = self
            .state
            .scenes
            .as_ref()
            .map_or(0, |s| self.fade_frames(s.fade_ms));
        let c = &mut Arc::make_mut(&mut self.state).controls[index];
        match &c.target {
            Target::Native { .. } => unreachable!("handled above"),
            Target::StompGroup { .. } => return Err("Stomp groups are not scalar controls".into()),
            Target::Lv2 { node, symbol } => {
                // The edit wins over a scene ramp still running on this control.
                self.graph.cancel_control_ramp(node, symbol);
                let Some(Processor::Lv2(p)) = self.graph.processor_mut(node) else {
                    return Err("Missing LV2 processor".into());
                };
                let port = p
                    .info()
                    .ports
                    .iter()
                    .find(|p| &p.symbol == symbol)
                    .ok_or("Missing LV2 port")?
                    .index;
                let actual = match p.set_control(port, value as f32) {
                    Ok(actual) => actual,
                    Err(error) => {
                        self.failed = !p.healthy();
                        return Err(error);
                    }
                };
                c.value = f64::from(actual);
                c.display = p.info().ports[port as usize].display(actual);
            }
            Target::Bypass { .. } | Target::Merge { .. } => {
                self.graph.host_value(&c.target, value, bypass_frames)?;
                c.value = f64::from(value as f32);
                c.display = if c.toggle {
                    if c.value == 1.0 {
                        "On".into()
                    } else {
                        "Off".into()
                    }
                } else {
                    format!("{:.3}", c.value)
                };
            }
        }
        if !c.accepts(c.value) {
            return Err("Invalid backend readback".into());
        }
        Ok(())
    }
    /// Startup/export only. Prevalidate the entire catalog before mutation.
    pub fn restore(&mut self, recall: &Recall) -> Result<(), String> {
        if recall.working.len() != self.state.working.len()
            || recall
                .working
                .iter()
                .any(|r| !self.state.working.contains(r))
        {
            return Err("Working state requires fresh verified graph preparation".into());
        }
        if !recall.models.is_empty() {
            return Err("Model recall requires the verified asset store".into());
        }

        if self.failed || recall.source_revision != self.state.source_revision {
            return Err("Recall revision or catalog differs".into());
        }
        let mut seen = BTreeSet::new();
        for value in &recall.values {
            if !seen.insert(&value.target)
                || !self
                    .state
                    .controls
                    .iter()
                    .any(|c| c.target == value.target && c.accepts(value.value))
            {
                return Err("Invalid recall control".into());
            }
        }
        // Additive deck migration: each native node must have either the full
        // current catalog or exactly the eight newly exposed image controls absent.
        let mut missing = std::collections::BTreeMap::<&str, Vec<&str>>::new();
        for control in &self.state.controls {
            if !seen.contains(&control.target) {
                let Target::Native { node, parameter } = &control.target else {
                    return Err("Recall catalog differs".into());
                };
                missing.entry(node).or_default().push(parameter);
            }
        }
        if missing
            .values()
            .any(|ids| !oxidal_tone3000::protocol::legacy_image_gap(ids))
        {
            return Err("Recall catalog differs".into());
        }
        let mut eq = recall.eq.clone();
        if let Some(rows) = &mut eq {
            let whole: Vec<_> = self
                .state
                .eq
                .iter()
                .filter(|row| {
                    self.bundle
                        .manifest()
                        .oxidal
                        .as_ref()
                        .unwrap()
                        .graph
                        .nodes
                        .iter()
                        .find(|node| node.id == row.node)
                        .and_then(|node| node.instance.as_ref())
                        .and_then(|id| {
                            self.bundle
                                .manifest()
                                .tone3000
                                .instances
                                .iter()
                                .find(|i| &i.id == id)
                        })
                        .is_some_and(|i| i.partition.is_none())
                })
                .collect();
            // Only the exact previous whole-node catalog may omit all stage EQ.
            if rows.len() != self.state.eq.len()
                && rows.len() == whole.len()
                && rows.iter().zip(&whole).all(|(a, b)| a.node == b.node)
            {
                *rows = self
                    .state
                    .eq
                    .iter()
                    .map(|current| {
                        rows.iter()
                            .find(|r| r.node == current.node)
                            .unwrap_or(current)
                            .clone()
                    })
                    .collect();
            }
            if rows.len() != self.state.eq.len()
                || rows.iter().zip(&self.state.eq).any(|(a, b)| {
                    a.node != b.node
                        || !oxidal_audio::eq::valid_snapshot(&a.blocks)
                        || a.blocks.len() != b.blocks.len()
                        || a.blocks
                            .iter()
                            .zip(&b.blocks)
                            .any(|(a, b)| a.block_id != b.block_id)
                })
            {
                return Err("Recall EQ catalog differs".into());
            }
        }
        for value in &recall.values {
            let command = ControlCommand {
                session: self.state.session.clone(),
                expected_revision: self.state.revision,
                target: value.target.clone(),
                value: value.value,
                scope: KnobScope::Shared,
            };
            self.apply_control(command, false)?;
        }
        self.restore_scene_knobs(&recall.scene_knobs)?;
        if let Some(enabled) = recall.sleep_enabled {
            self.graph.set_sleep_enabled(enabled, 0)?;
        }
        if let Some(eq) = &eq {
            for row in eq {
                let Some(Processor::Native(p)) = self.graph.processor_mut(&row.node) else {
                    return Err("Missing EQ processor".into());
                };
                if p.eq_snapshot().map_err(|e| e.to_string())? == row.blocks {
                    continue;
                }
                if let Err(error) = p.restore_eq(&row.blocks, &mut self.replay_token) {
                    self.failed = true;
                    return Err(error.to_string());
                }
            }
            Arc::make_mut(&mut self.state).eq = eq.clone();
        }
        self.graph.finish_preparation()
    }
}

/// The value a scene saves for one control, when it sets one.
fn scene_value(scene: &oxidal_presets::manifest::Scene, target: &Target) -> Option<f64> {
    match target {
        Target::Lv2 { node, symbol } => scene
            .controls
            .iter()
            .find(|c| &c.node == node && &c.symbol == symbol)
            .map(|c| c.value),
        Target::Bypass { node } => scene
            .bypass
            .iter()
            .find(|b| &b.node == node)
            .map(|b| if b.value { 1.0 } else { 0.0 }),
        Target::Merge { node, port } => scene
            .gains
            .iter()
            .find(|g| &g.node == node && usize::from(g.port) == *port)
            .map(|g| g.value),
        Target::Native { node, parameter } => scene
            .native_controls
            .iter()
            .find(|c| &c.node == node && &c.parameter == parameter)
            .map(|c| c.value)
            .or_else(|| {
                let block = parameter.strip_prefix("block:")?.strip_suffix(":enabled")?;
                scene
                    .native_bypass
                    .iter()
                    .find(|b| &b.node == node && b.block == block)
                    .map(|b| if b.value { 0.0 } else { 1.0 })
            }),
        Target::StompGroup { .. } => None,
    }
}

fn native_controls(
    node: &str,
    engine: &mut oxidal_tone3000::Engine,
) -> Result<Vec<Control>, String> {
    Ok(engine
        .live_controls()
        .map_err(|e| e.to_string())?
        .into_iter()
        .map(|c| {
            (
                Target::Native {
                    node: node.into(),
                    parameter: c.target.clone(),
                },
                c,
            )
        })
        .map(|(target, c)| Control {
            per_scene: scene_knobs::native_per_scene(&target, c.toggle),
            target,
            label: c.label,
            value: f64::from(c.value),
            minimum: 0.0,
            maximum: 1.0,
            integer: c.toggle,
            toggle: c.toggle,
            logarithmic: false,
            display: c.display,
            scale_points: Vec::new(),
            saved: None,
        })
        .collect())
}
#[cfg(all(test, feature = "qualification"))]
mod scene_control_tests {
    use super::*;
    use oxidal_presets::manifest::SCENES_BYPASS_EXTENSION;
    use serde_json::json;

    /// Two paths into a merge, then an effect whose gain both scenes set,
    /// with the scenes stored under `key`.
    fn scene_rig(key: &str) -> serde_json::Value {
        let edge = |a: &str, ap: u8, b: &str, bp: u8| json!({"from":{"node":a,"port":ap},"to":{"node":b,"port":bp}});
        let scene = |id: &str, a: f64, b: f64, gain: f64| {
            json!({"id":id,"name":id,
                "gains":[{"node":"merge","port":0,"value":a},{"node":"merge","port":1,"value":b}],
                "controls":[{"node":"fx","symbol":"gain","value":gain}]})
        };
        json!({"format":"oxidal.preset","formatVersion":1,
            "id":"0b8f8d4e-9a39-4a43-a0f2-3c8f3b6d9a12","name":"Refused scene",
            "tone3000":{"instances":[]},"resources":[],
            "requiredExtensions":[key],
            "extensions":{key:{"fade_ms":10,
                "scenes":[scene("a",1.0,0.0,0.5),scene("b",0.0,1.0,1.5)]}},
            "oxidal":{"graph":{"nodes":[
                {"id":"in","kind":"input","audioInputs":0,"audioOutputs":2},
                {"id":"split","kind":"split","audioInputs":1,"audioOutputs":2},
                {"id":"merge","kind":"merge","audioInputs":2,"audioOutputs":1,"inputGains":[1.0,0.0]},
                {"id":"fx","kind":"lv2","audioInputs":2,"audioOutputs":2,"instance":"fx","bypassed":false},
                {"id":"out","kind":"output","audioInputs":2,"audioOutputs":0}],
                "edges":[edge("in",0,"split",0),edge("split",0,"merge",0),edge("split",1,"merge",1),
                    edge("merge",0,"fx",0),edge("in",1,"fx",1),edge("fx",0,"out",0),edge("fx",1,"out",1)]},
            "lv2":[{"id":"fx","pluginUri":"urn:oxidal:test:contract","controls":{"gain":0.5,"feedback":0},
                "assets":[],"requiredFeatures":[]}],"recall":{"tails":"cut"}}})
    }
    fn prepare(key: &str) -> Result<Session, String> {
        let mut value = scene_rig(key);
        if key == SCENES_BYPASS_EXTENSION {
            for (i, bypassed) in [false, true].into_iter().enumerate() {
                value["extensions"][key]["scenes"][i]["bypass"] =
                    json!([{"node":"fx","value":bypassed}]);
            }
        }
        let bundle = Bundle::from_parts(serde_json::to_vec(&value).unwrap(), Default::default())
            .map_err(|e| e.to_string())?;
        let world = World::bundle(oxidal_lv2::qualification_bundle()).unwrap();
        Session::new(bundle, &world, 48000.0, 64, 1 << 20)
    }
    #[test]
    fn repeated_program_taps_freeze_and_return_without_global_recall() {
        use oxidal_audio::midi::{Message, Settings};
        use oxidal_presets::manifest::SCENES_CONTROLS_EXTENSION;
        let mut rig = prepare(SCENES_CONTROLS_EXTENSION).unwrap();
        rig.prepare_initial_scene("a".into()).unwrap();
        let settings: Settings =
            serde_json::from_value(json!({"input":"hw:1,0,0","channel":1,"bindings":[]})).unwrap();
        let profiles = [MorphProfile {
            revision: rig.snapshot().source_revision,
            base: "a".into(),
            target: "b".into(),
            rise_ms: 100,
            fall_ms: 100,
            steps: 4,
            mode: MorphMode::Freeze,
            binding: Some(MorphBinding {
                input: settings.input.clone(),
                channel: 1,
                program: true,
                number: 8,
            }),
        }];
        let msg = Message::Program {
            channel: 1,
            program: 8,
        };
        assert!(
            rig.morph_midi(&profiles, "hw:2,0,0", &settings, msg)
                .is_none()
        );
        let tap = |r: &mut Session| {
            assert_eq!(
                r.morph_midi(&profiles, &settings.input, &settings, msg),
                Some(Ok(true))
            )
        };
        let render = |r: &mut Session| {
            for _ in 0..30 {
                r.process(
                    &[&[0.25; 64], &[0.0; 64]],
                    &mut [&mut [0.0; 64], &mut [0.0; 64]],
                )
                .unwrap();
            }
        };
        tap(&mut rig);
        let finish = rig.capture_snapshot();
        let shared = Arc::as_ptr(&rig.state);
        assert_eq!(Arc::strong_count(&rig.state), 2);
        render(&mut rig);
        assert_eq!(
            shared,
            Arc::as_ptr(&rig.state),
            "audio must not copy controls"
        );
        assert_eq!(finish().morph.unwrap().position, 0.0);
        tap(&mut rig);
        render(&mut rig);
        assert_eq!(rig.snapshot().morph.unwrap().position, 0.4);
        tap(&mut rig);
        render(&mut rig);
        assert_eq!(rig.snapshot().morph.unwrap().position, 0.0);
        tap(&mut rig);
        rig.select_starting_scene("b".into()).unwrap();
        assert!(rig.snapshot().morph.is_none());
    }
    #[test]
    fn midi_uses_the_playing_scene_while_an_earlier_status_is_pending() {
        use oxidal_audio::midi::{Message, Settings};
        use oxidal_presets::manifest::SCENES_CONTROLS_EXTENSION;
        let mut rig = prepare(SCENES_CONTROLS_EXTENSION).unwrap();
        rig.prepare_initial_scene("a".into()).unwrap();
        let finish = rig.capture_snapshot();
        let settings: Settings = serde_json::from_value(json!({
            "input":"hw:1,0,0", "channel":1,
            "bindings":[{"scene":"b","program":9,"controller":null}]
        }))
        .unwrap();
        let press = Message::Program {
            channel: 1,
            program: 9,
        };
        assert!(rig.midi_message(&settings, press).unwrap());
        let switched = rig.snapshot();
        assert_eq!(switched.scene.as_deref(), Some("b"));
        assert!(rig.midi_message(&settings, press).unwrap());
        assert_eq!(rig.snapshot().revision, switched.revision);
        assert_eq!(finish().scene.as_deref(), Some("a"));
    }

    #[test]
    fn prepared_comparison_reuses_only_the_same_controls_and_baseline() {
        use oxidal_presets::manifest::SCENES_CONTROLS_EXTENSION;
        let mut rig = prepare(SCENES_CONTROLS_EXTENSION).unwrap();
        let first = rig.capture_prepared();
        let second = rig.capture_prepared();
        assert!(!second().1);
        assert!(!first().1);
        let cached = rig.capture_prepared();
        assert_eq!(Arc::strong_count(&rig.state), 1);
        Arc::make_mut(&mut rig.state).controls[0].value += 1.0;
        assert!(rig.capture_prepared()().1);
        assert!(!cached().1);
        Arc::make_mut(&mut rig.initial).clone_from(&rig.state.controls);
        assert!(!rig.capture_prepared()().1);
        rig.initial_sleep_enabled = Some(!rig.graph.sleep_enabled().unwrap_or(false));
        assert!(rig.capture_prepared()().1);
    }

    #[test]
    fn prepared_status_compares_the_captured_values_after_a_later_edit() {
        use oxidal_presets::manifest::SCENES_CONTROLS_EXTENSION;
        let mut rig = prepare(SCENES_CONTROLS_EXTENSION).unwrap();
        let revision = rig.source_revision().to_owned();
        let original = rig.capture_prepared();
        rig.prepare_initial_scene("b".into()).unwrap();
        let scene = rig.capture_prepared();
        let playing = rig.snapshot();
        assert!(playing.modified && playing.matches_saved_scene);
        Arc::make_mut(&mut rig.state).controls[0].value += 1.0;
        let edited = rig.capture_prepared();
        drop(rig);
        assert_eq!(original(), (revision.clone(), false));
        // Another scene is not an edit. A turned knob in that scene is.
        assert_eq!(scene(), (revision.clone(), false));
        assert_eq!(edited(), (revision, true));
    }

    #[test]
    fn a_changed_sleep_setting_is_an_edit_in_every_scene() {
        use oxidal_presets::manifest::SCENES_CONTROLS_EXTENSION;
        let mut rig = prepare(SCENES_CONTROLS_EXTENSION).unwrap();
        rig.prepare_initial_scene("b".into()).unwrap();
        assert!(rig.snapshot().matches_saved_scene);
        rig.initial_sleep_enabled = Some(!rig.graph.sleep_enabled().unwrap_or(false));
        let playing = rig.snapshot();
        assert!(playing.modified && !playing.matches_saved_scene);
        assert!(rig.capture_prepared()().1);
    }
    #[test]
    fn captured_status_keeps_the_original_scene_after_the_rig_moves_on() {
        use oxidal_presets::manifest::SCENES_CONTROLS_EXTENSION;
        let mut rig = prepare(SCENES_CONTROLS_EXTENSION).unwrap();
        rig.prepare_initial_scene("a".into()).unwrap();
        let before = rig.snapshot();
        let finish = rig.capture_snapshot();
        rig.prepare_initial_scene("b".into()).unwrap();
        assert_ne!(before.scene, rig.snapshot().scene);
        drop(rig);
        assert_eq!(
            serde_json::to_value(before).unwrap(),
            serde_json::to_value(finish()).unwrap()
        );
    }
    #[test]
    fn morph_blends_audio_without_changing_the_saved_scene() {
        use oxidal_presets::manifest::SCENES_CONTROLS_EXTENSION;
        let mut rig = prepare(SCENES_CONTROLS_EXTENSION).unwrap();
        rig.prepare_initial_scene("a".into()).unwrap();
        let base = rig.snapshot();
        let command = |position| MorphCommand {
            session: base.session.clone(),
            expected_revision: base.revision,
            base: "a".into(),
            target: "b".into(),
            rise_ms: 1000,
            fall_ms: 1000,
            gesture: MorphGesture::Set { position },
        };
        assert!(rig.morph(command(1.1)).is_err());
        rig.morph(command(0.5)).unwrap();
        assert!(rig.morph(command(0.0)).is_err());
        let mut l = [0.0; 64];
        let mut r = [0.0; 64];
        for _ in 0..20 {
            rig.process(&[&[0.25; 64], &[0.0; 64]], &mut [&mut l, &mut r])
                .unwrap();
        }
        let live = rig.snapshot();
        assert_eq!(live.morph.unwrap().position, 0.5);
        assert_eq!(live.scene, base.scene);
        assert_eq!(live.modified, base.modified);
        assert!((l[63] - 0.25).abs() < 0.0001, "{}", l[63]);
        rig.morph(MorphCommand {
            expected_revision: live.revision,
            ..command(0.0)
        })
        .unwrap();
        for _ in 0..20 {
            rig.process(&[&[0.25; 64], &[0.0; 64]], &mut [&mut l, &mut r])
                .unwrap();
        }
        assert!((l[63] - 0.125).abs() < 0.0001, "{}", l[63]);
    }
    #[test]
    fn saved_default_startup_loads_but_partial_or_wrong_revision_recall_is_rejected() {
        use oxidal_presets::manifest::SCENES_CONTROLS_EXTENSION;
        let baseline = prepare(SCENES_CONTROLS_EXTENSION).unwrap().snapshot();
        let mut recall = baseline.recall();
        recall.values.clear();
        recall.eq = None;
        recall.models.clear();
        recall.working.clear();
        recall.sleep_enabled = None;
        let load = |recall: &Recall| {
            let bundle = Bundle::from_parts(
                serde_json::to_vec(&scene_rig(SCENES_CONTROLS_EXTENSION)).unwrap(),
                Default::default(),
            )
            .unwrap();
            let budget = PreparationBudget::standalone(&bundle, 1 << 20);
            let world = World::bundle(oxidal_lv2::qualification_bundle()).unwrap();
            Session::new_from_recall(bundle, &world, 48000.0, 64, budget, None, Some(recall))
        };
        let restored = load(&recall).unwrap().snapshot();
        assert_eq!(
            serde_json::to_value(restored.recall().values).unwrap(),
            serde_json::to_value(baseline.recall().values).unwrap()
        );
        let mut partial = recall.clone();
        partial.values.push(baseline.recall().values[0].clone());
        assert!(load(&partial).is_err());
        let mut empty_eq = recall.clone();
        empty_eq.eq = Some(vec![]);
        assert!(load(&empty_eq).is_err());
        recall.source_revision = "f".repeat(64);
        assert!(load(&recall).is_err());
    }
    #[test]
    fn scenes_with_controls_prepare_from_known_versions_and_refuse_an_unknown_one() {
        use oxidal_presets::manifest::{
            SCENES_CONTROLS_EXTENSION, SCENES_EXTENSION, UNSUPPORTED_SCENES,
        };
        // Version 1 with controls: presets saved before version 2 still play.
        for key in [
            SCENES_EXTENSION,
            SCENES_CONTROLS_EXTENSION,
            SCENES_BYPASS_EXTENSION,
        ] {
            let mut session = prepare(key).unwrap();
            let before = session.snapshot();
            session
                .select_scene(SceneCommand {
                    session: before.session.clone(),
                    expected_revision: before.revision,
                    scene: "b".into(),
                    release_ms: None,
                    native_bypass_preview: None,
                })
                .unwrap();
            assert_eq!(session.snapshot().scene.as_deref(), Some("b"), "{key}");
            assert!(session.snapshot().matches_saved_scene);
        }
        match prepare("urn:oxidal:scenes:6") {
            Err(error) => assert_eq!(error, UNSUPPORTED_SCENES),
            Ok(_) => panic!("an unknown scenes version prepared"),
        }
    }
    #[test]
    fn a_refused_scene_bypass_leaves_mix_controls_and_revision_unchanged() {
        let mut session = prepare(SCENES_BYPASS_EXTENSION).unwrap();
        let before = session.snapshot();
        Arc::make_mut(&mut session.state)
            .scenes
            .as_mut()
            .unwrap()
            .scenes[1]
            .bypass[0]
            .node = "gone".into();
        let error = session
            .select_scene(SceneCommand {
                session: before.session.clone(),
                expected_revision: before.revision,
                scene: "b".into(),
                release_ms: None,
                native_bypass_preview: None,
            })
            .unwrap_err();
        assert_eq!(error, "Invalid scene bypass target");
        let after = session.snapshot();
        assert_eq!(after.scene.as_deref(), Some("a"));
        assert_eq!(after.revision, before.revision);
        assert!(!after.scene_transitioning);
        assert_eq!(
            serde_json::to_value(after.controls).unwrap(),
            serde_json::to_value(before.controls).unwrap()
        );
    }
    #[test]
    fn a_refused_scene_control_leaves_the_mix_plugins_and_scene_unchanged() {
        let mut session = prepare("urn:oxidal:scenes:1").unwrap();
        let before = session.snapshot();
        assert_eq!(before.scene.as_deref(), Some("a"));
        // A target the prepared rig never admitted (out of range, unknown
        // port, or a second copy) is refused before the first gain moves.
        for change in [
            json!([{"node":"fx","symbol":"gain","value":9.0}]),
            json!([{"node":"fx","symbol":"feedback","value":0.1}]),
            json!([{"node":"fx","symbol":"gain","value":1.0},{"node":"fx","symbol":"gain","value":1.0}]),
        ] {
            Arc::make_mut(&mut session.state)
                .scenes
                .as_mut()
                .unwrap()
                .scenes[1]
                .controls = serde_json::from_value(change).unwrap();
            assert!(
                session
                    .select_scene(SceneCommand {
                        session: before.session.clone(),
                        expected_revision: before.revision,
                        scene: "b".into(),
                        release_ms: None,
                        native_bypass_preview: None,
                    })
                    .is_err()
            );
            let after = session.snapshot();
            assert!(session.healthy());
            assert_eq!(after.revision, before.revision);
            assert_eq!(after.scene.as_deref(), Some("a"));
            assert!(!after.scene_transitioning);
            assert_eq!(
                serde_json::to_value(&after.controls).unwrap(),
                serde_json::to_value(&before.controls).unwrap()
            );
            let (mut l, mut r) = ([0.0; 64], [0.0; 64]);
            session
                .process(&[&[1.0; 64], &[0.0; 64]], &mut [&mut l, &mut r])
                .unwrap();
            assert!(l.iter().all(|v| *v == 0.5), "plugin and mix untouched");
        }
    }
}

#[cfg(test)]
mod saved_value_tests {
    use super::*;
    use oxidal_presets::manifest::{
        Scene, SceneBypass, SceneControl, SceneGain, SceneNativeBypass, SceneNativeControl,
    };

    #[test]
    fn a_scene_supplies_its_own_saved_value_for_each_kind_of_control() {
        let scene = Scene {
            id: "lead".into(),
            name: "Lead".into(),
            gains: vec![SceneGain {
                node: "mix-left".into(),
                port: 1,
                value: 0.5,
            }],
            controls: vec![SceneControl {
                node: "echo".into(),
                symbol: "mix".into(),
                value: 40.0,
            }],
            bypass: vec![SceneBypass {
                node: "echo".into(),
                value: true,
            }],
            native_controls: vec![SceneNativeControl {
                node: "amp".into(),
                parameter: "block:a:mix".into(),
                value: 0.25,
            }],
            native_bypass: vec![SceneNativeBypass {
                node: "amp".into(),
                block: "b".into(),
                value: true,
            }],
        };
        let lv2 = Target::Lv2 {
            node: "echo".into(),
            symbol: "mix".into(),
        };
        assert_eq!(scene_value(&scene, &lv2), Some(40.0));
        let bypass = Target::Bypass {
            node: "echo".into(),
        };
        assert_eq!(scene_value(&scene, &bypass), Some(1.0));
        let merge = Target::Merge {
            node: "mix-left".into(),
            port: 1,
        };
        assert_eq!(scene_value(&scene, &merge), Some(0.5));
        let native = Target::Native {
            node: "amp".into(),
            parameter: "block:a:mix".into(),
        };
        assert_eq!(scene_value(&scene, &native), Some(0.25));
        let enabled = Target::Native {
            node: "amp".into(),
            parameter: "block:b:enabled".into(),
        };
        assert_eq!(
            scene_value(&scene, &enabled),
            Some(0.0),
            "bypassed reads as not enabled"
        );
        let other = Target::Lv2 {
            node: "verb".into(),
            symbol: "mix".into(),
        };
        assert_eq!(scene_value(&scene, &other), None);
    }
}
