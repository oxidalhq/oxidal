// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! A knob turned, or a block switched, while a scene plays belongs to that
//! scene until it is saved. Every way of choosing a scene goes through the
//! session, so a footswitch keeps the change apart as the screen does.
//! @see docs/lv2.md#scene-changes
use super::*;
use oxidal_presets::manifest::{
    MAX_SCENE_BYPASS, MAX_SCENE_CONTROLS, Scene, SceneBypass, SceneControl, SceneNativeControl,
};

/// What one scene sets, with the unsaved changes that belong to it.
pub(super) struct SceneValues {
    pub controls: Vec<SceneControl>,
    pub native: Vec<SceneNativeControl>,
    /// Blocks the preset's scenes already switch.
    pub bypass: Vec<SceneBypass>,
    /// Block switches and capture controls that only the unsaved changes set.
    pub extra: Vec<(usize, f64)>,
}

/// A change about to happen: the scene it belongs to and the value before it.
#[derive(Debug, Clone)]
pub(super) struct Turn {
    scene: String,
    before: Vec<(Target, f64)>,
}

fn same(a: f64, b: f64) -> bool {
    a as f32 == b as f32
}

/// The value a scene has for a control, unsaved changes first.
pub(super) fn held(knobs: &[SceneKnob], scene: &Scene, target: &Target) -> Option<f64> {
    knobs
        .iter()
        .find(|k| &k.target == target)
        .and_then(|k| k.values.iter().find(|v| v.scene == scene.id))
        .map(|v| v.value)
        .or_else(|| scene_value(scene, target))
}

fn capture_target(target: &Target) -> bool {
    matches!(target, Target::Native { node, parameter }
        if SceneNativeControl { node: node.clone(), parameter: parameter.clone(), value: 0.0 }
            .capture_parameter()
            .is_some())
}

/// Whether one more control can join the scenes. Knobs and on/off switches
/// have separate limits in a saved preset.
fn room(state: &Snapshot, switches: bool) -> bool {
    let Some(first) = state.scenes.as_ref().and_then(|s| s.scenes.first()) else {
        return false;
    };
    let joined = state
        .scene_knobs
        .iter()
        .filter(|k| matches!(k.target, Target::Bypass { .. }) == switches)
        .filter(|k| scene_value(first, &k.target).is_none())
        .count();
    if switches {
        first.bypass.len() + first.native_bypass.len() + joined < MAX_SCENE_BYPASS
    } else {
        first.controls.len() + first.native_controls.len() + joined < MAX_SCENE_CONTROLS
    }
}

/// Says for each control whether it can have its own value in a scene now.
pub(super) fn mark(state: &mut Snapshot) {
    let several = state.scenes.as_ref().is_some_and(|s| s.scenes.len() > 1);
    let rooms = [room(state, false), room(state, true)];
    let first = state.scenes.as_ref().and_then(|s| s.scenes.first());
    for control in &mut state.controls {
        if !control.per_scene {
            continue;
        }
        let switch = matches!(control.target, Target::Bypass { .. });
        control.per_scene = several
            && (rooms[usize::from(switch)]
                || state.scene_knobs.iter().any(|k| k.target == control.target)
                || first.is_some_and(|s| scene_value(s, &control.target).is_some()));
    }
}

/// Native controls read again after an edit keep the same answer.
pub(super) fn native_per_scene(target: &Target, toggle: bool) -> bool {
    !toggle && capture_target(target)
}

impl Session {
    /// The scene that is playing, also after one of its values changed.
    fn scene_heard(&self) -> Option<String> {
        self.scene_chosen
            .clone()
            .or_else(|| self.live_scene().map(str::to_owned))
    }

    pub(super) fn begin_turn(&self, wanted: impl Fn(&Target) -> bool) -> Option<Turn> {
        if self.state.scenes.as_ref()?.scenes.len() < 2 {
            return None;
        }
        let before: Vec<_> = self
            .state
            .controls
            .iter()
            .filter(|c| c.per_scene && wanted(&c.target))
            .map(|c| (c.target.clone(), c.value))
            .collect();
        (!before.is_empty()).then_some(())?;
        Some(Turn {
            scene: self.scene_heard()?,
            before,
        })
    }

    /// Keeps what changed since `turn` with its scene, or with every scene.
    pub(super) fn end_turn(&mut self, turn: Option<Turn>, scope: KnobScope) {
        let Some(turn) = turn else { return };
        for (target, before) in &turn.before {
            self.keep(&turn.scene, target, *before, scope);
        }
        self.scene_chosen = Some(turn.scene);
    }

    fn keep(&mut self, scene: &str, target: &Target, before: f64, scope: KnobScope) {
        let Some(value) = self
            .state
            .controls
            .iter()
            .find(|c| &c.target == target)
            .map(|c| c.value)
        else {
            return;
        };
        let at = self
            .state
            .scene_knobs
            .iter()
            .position(|k| &k.target == target);
        let Some(scenes) = &self.state.scenes else {
            return;
        };
        let saved: Vec<Option<f64>> = scenes
            .scenes
            .iter()
            .map(|s| scene_value(s, target))
            .collect();
        let listed = saved.iter().all(Option::is_some);
        if at.is_none() && (same(before, value) && scope != KnobScope::AllScenes) {
            return;
        }
        if at.is_none() && !listed {
            // One value for every scene is how the preset already works.
            if scope != KnobScope::Scene
                || !room(&self.state, matches!(target, Target::Bypass { .. }))
            {
                return;
            }
        }
        let mut row = at.map_or_else(
            || SceneKnob {
                target: target.clone(),
                values: scenes
                    .scenes
                    .iter()
                    .zip(&saved)
                    .map(|(s, saved)| SceneKnobValue {
                        scene: s.id.clone(),
                        value: saved.unwrap_or(before),
                    })
                    .collect(),
            },
            |at| self.state.scene_knobs[at].clone(),
        );
        for entry in &mut row.values {
            if scope == KnobScope::AllScenes || entry.scene == scene {
                entry.value = value;
            }
        }
        let settled = if listed {
            row.values
                .iter()
                .zip(&saved)
                .all(|(v, saved)| saved.is_some_and(|saved| same(v.value, saved)))
        } else {
            row.values.iter().all(|v| same(v.value, value))
        };
        if !settled
            && at.is_none()
            && let Target::Lv2 { node, symbol } = target
            && self
                .graph
                .add_scene_ramp(&self.bundle, node, symbol)
                .is_err()
        {
            return;
        }
        let knobs = &mut Arc::make_mut(&mut self.state).scene_knobs;
        match (at, settled) {
            (Some(at), true) => {
                knobs.remove(at);
            }
            (Some(at), false) => knobs[at] = row,
            (None, true) => (),
            (None, false) => knobs.push(row),
        }
    }

    /// Changes to forget when `scene` is chosen: choosing the scene that
    /// already plays goes back to its saved values.
    pub(super) fn knobs_after(&self, scene: &str, starting: bool) -> Vec<SceneKnob> {
        let mut knobs = self.state.scene_knobs.clone();
        if starting || self.scene_heard().as_deref() != Some(scene) {
            return knobs;
        }
        let Some(scenes) = &self.state.scenes else {
            return knobs;
        };
        knobs.retain_mut(|knob| {
            let mut changed = false;
            for (entry, saved) in knob.values.iter_mut().zip(&scenes.scenes) {
                let saved = scene_value(saved, &knob.target).or_else(|| {
                    self.initial
                        .iter()
                        .find(|c| c.target == knob.target)
                        .map(|c| c.value)
                });
                if entry.scene == scene
                    && let Some(saved) = saved
                {
                    entry.value = saved;
                }
                changed |= saved.is_none_or(|saved| !same(saved, entry.value));
            }
            changed
        });
        knobs
    }

    /// True while the playing scene has a change to go back from.
    pub(super) fn scene_changed(&self, scene: &str) -> bool {
        !self.state.scene_knobs.is_empty()
            && self.knobs_after(scene, false) != self.state.scene_knobs
    }

    pub(super) fn scene_values(&self, scene: &Scene, knobs: &[SceneKnob]) -> SceneValues {
        let mut result = SceneValues {
            controls: scene.controls.clone(),
            native: scene.native_controls.clone(),
            bypass: scene.bypass.clone(),
            extra: Vec::new(),
        };
        // A knob that just went back to one shared value is set once more.
        let gone = self
            .state
            .scene_knobs
            .iter()
            .filter(|old| !knobs.iter().any(|k| k.target == old.target))
            .filter_map(|old| {
                let value = scene_value(scene, &old.target).or_else(|| {
                    self.initial
                        .iter()
                        .find(|c| c.target == old.target)
                        .map(|c| c.value)
                })?;
                Some((&old.target, value))
            });
        let kept = knobs
            .iter()
            .filter_map(|knob| held(knobs, scene, &knob.target).map(|value| (&knob.target, value)));
        for (target, value) in kept.chain(gone) {
            match target {
                Target::Lv2 { node, symbol } => {
                    match result
                        .controls
                        .iter_mut()
                        .find(|c| &c.node == node && &c.symbol == symbol)
                    {
                        Some(control) => control.value = value,
                        None => result.controls.push(SceneControl {
                            node: node.clone(),
                            symbol: symbol.clone(),
                            value,
                        }),
                    }
                }
                Target::Native { node, parameter } => {
                    if let Some(control) = result
                        .native
                        .iter_mut()
                        .find(|c| &c.node == node && &c.parameter == parameter)
                    {
                        control.value = value;
                    } else {
                        result.extra.extend(self.moved(target, value));
                    }
                }
                Target::Bypass { node } => {
                    if let Some(bypass) = result.bypass.iter_mut().find(|b| &b.node == node) {
                        bypass.value = value == 1.0;
                    } else {
                        result.extra.extend(self.moved(target, value));
                    }
                }
                Target::Merge { .. } | Target::StompGroup { .. } => (),
            }
        }
        result
    }

    fn moved(&self, target: &Target, value: f64) -> Option<(usize, f64)> {
        self.state
            .controls
            .iter()
            .position(|c| &c.target == target && !same(c.value, value))
            .map(|index| (index, value))
    }

    /// An amp or cabinet change can take away the control that a scene held.
    pub(super) fn drop_lost_knobs(&mut self) {
        let lost = |state: &Snapshot, knob: &SceneKnob| {
            !state.controls.iter().any(|c| c.target == knob.target)
        };
        if self
            .state
            .scene_knobs
            .iter()
            .any(|knob| lost(&self.state, knob))
        {
            let state = Arc::make_mut(&mut self.state);
            let mut knobs = std::mem::take(&mut state.scene_knobs);
            knobs.retain(|knob| !lost(state, knob));
            state.scene_knobs = knobs;
        }
    }

    /// Puts back the unsaved scene changes that a recovery or a save carries.
    pub(super) fn restore_scene_knobs(&mut self, knobs: &[SceneKnob]) -> Result<(), String> {
        if knobs.is_empty() {
            return Ok(());
        }
        let bad = || String::from("Recall scene changes differ");
        let scenes = self.state.scenes.as_ref().ok_or_else(bad)?;
        for (index, knob) in knobs.iter().enumerate() {
            let control = self
                .state
                .controls
                .iter()
                .find(|c| c.target == knob.target && c.per_scene)
                .ok_or_else(bad)?;
            if knobs[..index].iter().any(|k| k.target == knob.target)
                || knob.values.len() != scenes.scenes.len()
                || knob
                    .values
                    .iter()
                    .zip(&scenes.scenes)
                    .any(|(v, s)| v.scene != s.id || !control.accepts(v.value))
            {
                return Err(bad());
            }
        }
        for knob in knobs {
            if let Target::Lv2 { node, symbol } = &knob.target {
                self.graph.add_scene_ramp(&self.bundle, node, symbol)?;
            }
        }
        Arc::make_mut(&mut self.state).scene_knobs = knobs.to_vec();
        self.scene_chosen = None;
        Ok(())
    }
}
