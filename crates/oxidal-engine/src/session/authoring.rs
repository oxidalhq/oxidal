// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Whole-native node authoring; host topology and guarded extracted roles stay separate.
use super::*;
use oxidal_audio::structure::{AuthoringAction, StructureEdit};
use std::path::Path;
pub fn origin(revision: &str, node: &str) -> String {
    format!("mixed:{revision}:{node}")
}
impl Session {
    pub(crate) fn gesture_pending(&self) -> bool {
        self.authoring_histories
            .values()
            .any(|owner| owner.gesture_pending())
    }
    pub(crate) fn measurement_pending(&self) -> bool {
        self.authoring_histories
            .values()
            .any(|owner| owner.measurement_pending())
    }
    pub fn settle_authoring(&mut self) -> Result<bool, String> {
        let mut settled = true;
        let mut changed = false;
        for (node, history) in &mut self.authoring_histories {
            settled &= history.history_settled()?;
            let Some(receipt) = history.working_receipt() else {
                continue;
            };
            let working = Arc::make_mut(&mut self.state)
                .working
                .iter_mut()
                .find(|entry| entry.node == *node);
            match working {
                Some(entry) if entry.receipt == receipt => continue,
                Some(entry) => entry.receipt = receipt.to_owned(),
                None => Arc::make_mut(&mut self.state).working.push(NodeWorking {
                    node: node.clone(),
                    receipt: receipt.to_owned(),
                }),
            }
            if let Some(authoring) = Arc::make_mut(&mut self.state)
                .authoring
                .iter_mut()
                .find(|entry| entry.node == *node)
            {
                authoring.status.working = Some(receipt.to_owned());
            }
            Arc::make_mut(&mut self.state)
                .models
                .retain(|entry| entry.node != *node);
            changed = true;
        }
        if changed {
            Arc::make_mut(&mut self.state).revision = self
                .state
                .revision
                .checked_add(1)
                .ok_or("Rig revision exhausted")?;
            if !self.reply_fits()? {
                return Err("Authored native state exceeds IPC budget".into());
            }
        }
        Ok(settled)
    }

    /// Run a whole edit with nothing else using the rig: exports, checks and a
    /// rig that is not playing.
    pub fn authoring_command(
        &mut self,
        command: AuthoringCommand,
        root: &Path,
    ) -> Result<(), String> {
        let Some(mut edit) = self.start_edit(command, root)? else {
            return Ok(());
        };
        let Some(Processor::Native(engine)) = self.graph.processor_mut(&edit.node) else {
            return Err("Native authoring requires a native node".into());
        };
        edit.run(engine);
        self.finish_edit(edit)
    }
    /// Start an edit the owner runs while the rig plays: it opens files, waits
    /// for models and writes the undo history, which takes far longer than an
    /// audio block. None means the edit was short and is already done.
    pub fn start_live_edit(
        &mut self,
        command: AuthoringCommand,
        root: &Path,
        keep_out: oxidal_tone3000::KeepAudioOut,
    ) -> Result<Option<LiveEdit>, String> {
        let Some(edit) = self.start_edit(command, root)? else {
            return Ok(None);
        };
        let Some(Processor::Native(engine)) = self.graph.processor_mut(&edit.node) else {
            return Err("Native authoring requires a native node".into());
        };
        let engine = crate::render::live_handle(engine, keep_out);
        Ok(Some(LiveEdit { edit, engine }))
    }
    pub fn finish_live_edit(&mut self, edit: LiveEdit) -> Result<(), String> {
        let LiveEdit { edit, engine } = edit;
        // The engine itself is used again from here.
        drop(engine);
        self.finish_edit(edit)
    }
    fn start_edit(
        &mut self,
        command: AuthoringCommand,
        root: &Path,
    ) -> Result<Option<Edit>, String> {
        if self.failed
            || self.model_pending()
            || !self.matches_cursor(&command.session, command.expected_revision)
            || !root.is_absolute()
        {
            return Err("Native authoring state conflict or model pending".into());
        }
        if self.has_armed_native_node(&command.node)
            && matches!(
                &command.action,
                AuthoringAction::Edit { .. }
                    | AuthoringAction::Remove { .. }
                    | AuthoringAction::SelectModel { .. }
                    | AuthoringAction::Undo
                    | AuthoringAction::Redo
                    | AuthoringAction::Parameter { .. }
            )
        {
            return Err("This native edit requires a rebuilt warm scene candidate".into());
        }
        let orphaned = match &command.action {
            AuthoringAction::Remove { block_id } => {
                self.protects_capture_target(&command.node, Some(block_id))
            }
            AuthoringAction::Edit {
                edit: StructureEdit::Reset,
            } => self.protects_capture_target(&command.node, None),
            _ => false,
        };
        if orphaned {
            return Err("Edit would remove a capture scene control".into());
        }
        let scope = command.scope;
        // Undo and Redo move the same controls back, so their scene follows.
        let turn = if scope != KnobScope::Shared
            && matches!(
                &command.action,
                AuthoringAction::Gesture { .. }
                    | AuthoringAction::Parameter { .. }
                    | AuthoringAction::Undo
                    | AuthoringAction::Redo
            ) {
            self.begin_turn(
                |target| matches!(target, Target::Native { node, .. } if *node == command.node),
            )
        } else {
            None
        };
        let source = origin(self.source_revision(), &command.node);
        let receipt = self
            .state
            .working
            .iter()
            .find(|r| r.node == command.node)
            .map(|r| r.receipt.clone());
        let before_working = receipt.clone();
        let expected_latency = self
            .graph
            .expected_latency(&command.node)
            .ok_or("Missing node latency")?;
        let Some(Processor::Native(engine)) = self.graph.processor_mut(&command.node) else {
            return Err("Native authoring requires a native node".into());
        };
        if engine.processing_role() != oxidal_tone3000::ProcessingRole::WholePreset {
            return Err("Extracted stages retain their guarded editing contract".into());
        }
        let owner = self
            .authoring_histories
            .entry(command.node.clone())
            .or_insert_with(|| {
                oxidal_tone3000::working::Authoring::for_source(root, source, receipt)
            });
        let tuner_command = match &command.action {
            AuthoringAction::Utility {
                command:
                    utility @ (oxidal_audio::tools::Command::Tuner { .. }
                    | oxidal_audio::tools::Command::Poll),
            } => Some(*utility),
            _ => None,
        };
        if let Some(utility) = tuner_command
            && let Some(tools) = owner.lightweight_tuner_command(engine, utility)?
        {
            let row = Arc::make_mut(&mut self.state)
                .authoring
                .iter_mut()
                .find(|row| row.node == command.node)
                .ok_or("Missing native authoring status")?;
            row.status.tools = tools;
            return Ok(None);
        }
        if let AuthoringAction::Gesture { edit } = &command.action
            && let Some((parameter, value, display)) = owner.turn(engine, edit)?
        {
            let revision = self
                .state
                .revision
                .checked_add(1)
                .ok_or("Rig revision exhausted")?;
            let state = Arc::make_mut(&mut self.state);
            let control = state
                .controls
                .iter_mut()
                .find(|c| {
                    matches!(&c.target, Target::Native { node, parameter: p }
                        if *node == command.node && *p == parameter)
                })
                .ok_or("Missing native control")?;
            control.value = f64::from(value);
            control.display = display;
            state.revision = revision;
            self.end_turn(turn, scope);
            return Ok(None);
        }
        let required_controls = self.state.scenes.as_ref().map_or_else(Vec::new, |scenes| {
            scenes.scenes[0]
                .native_controls
                .iter()
                .filter(|c| c.node == command.node)
                .map(|c| c.parameter.clone())
                .collect()
        });
        let utility_poll = matches!(
            command.action,
            AuthoringAction::Utility {
                command: oxidal_audio::tools::Command::Poll
            }
        );
        let owner = self
            .authoring_histories
            .remove(&command.node)
            .ok_or("Missing native history")?;
        Ok(Some(Edit {
            node: command.node,
            mutating: command.action.changes_tone(),
            action: Some(command.action),
            utility_poll,
            owner,
            required_controls,
            before_working,
            expected_latency,
            outcome: None,
            turn,
            scope,
        }))
    }
    fn finish_edit(&mut self, edit: Edit) -> Result<(), String> {
        let Edit {
            node,
            mutating,
            utility_poll,
            owner,
            before_working,
            outcome,
            turn,
            scope,
            ..
        } = edit;
        if owner.failed() {
            self.failed = true;
        }
        self.authoring_histories.insert(node.clone(), owner);
        let (status, read) = outcome.ok_or("The native edit did not run")??;
        let mutating = mutating || status.working != before_working;
        if mutating {
            let receipt = status
                .working
                .clone()
                .ok_or("Missing authored native working state")?;
            if let Some(row) = Arc::make_mut(&mut self.state)
                .working
                .iter_mut()
                .find(|r| r.node == node)
            {
                row.receipt = receipt;
            } else {
                Arc::make_mut(&mut self.state).working.push(NodeWorking {
                    node: node.clone(),
                    receipt,
                });
            }
            Arc::make_mut(&mut self.state)
                .models
                .retain(|row| row.node != node);
            Arc::make_mut(&mut self.state).model_change = None;
        }
        if let Err(error) = read.and_then(|read| self.publish_model_node(&node, read)) {
            self.failed = true;
            return Err(error);
        }
        self.end_turn(turn, scope);
        if let Some(row) = Arc::make_mut(&mut self.state)
            .authoring
            .iter_mut()
            .find(|r| r.node == node)
        {
            row.status = status;
        }
        if !utility_poll || mutating {
            Arc::make_mut(&mut self.state).revision = self
                .state
                .revision
                .checked_add(1)
                .ok_or("Rig revision exhausted")?;
        }
        if !self.reply_fits()? {
            self.failed = true;
            return Err("Authored native state exceeds IPC budget".into());
        }
        Ok(())
    }
}

/// An edit taken out of its session, with the history it changes.
#[derive(Debug)]
struct Edit {
    node: String,
    mutating: bool,
    action: Option<AuthoringAction>,
    utility_poll: bool,
    owner: oxidal_tone3000::working::Authoring,
    required_controls: Vec<String>,
    before_working: Option<String>,
    expected_latency: u32,
    outcome: Option<Result<Outcome, String>>,
    turn: Option<scene_knobs::Turn>,
    scope: KnobScope,
}
type Outcome = (
    oxidal_audio::structure::AuthoringStatus,
    Result<super::models::NodeRead, String>,
);
impl Edit {
    fn run(&mut self, engine: &mut oxidal_tone3000::Engine) {
        let Some(action) = self.action.take() else {
            return;
        };
        let required: Vec<_> = self.required_controls.iter().map(String::as_str).collect();
        let owner = &mut self.owner;
        let (node, latency) = (&self.node, self.expected_latency);
        self.outcome = Some(
            owner
                .command_retaining(engine, action, &required)
                .map(|status| {
                    let read = super::models::NodeRead::take(node, engine, latency);
                    (status, read)
                }),
        );
    }
}
/// An edit running on the owner thread while the audio thread plays the rig.
#[derive(Debug)]
pub struct LiveEdit {
    edit: Edit,
    engine: oxidal_tone3000::Engine,
}
impl LiveEdit {
    /// Call without the rig lock.
    pub fn run(&mut self) {
        self.edit.run(&mut self.engine);
    }
}

impl Session {
    /// Apply an edit to an independent native engine. The receipt is not
    /// eligible for PCM until a fresh resident set can re-arm its exact scene
    /// targets and verify routing, recovery and the combined memory budget.
    pub(crate) fn prepare_native_edit(
        &mut self,
        node: &str,
        operation: PreparedNativeEdit,
        root: &Path,
    ) -> Result<Recall, String> {
        if matches!(&operation, PreparedNativeEdit::Authoring { action } if !matches!(
            action,
            AuthoringAction::Parameter { .. }
                | AuthoringAction::Edit { .. }
                | AuthoringAction::Remove { .. }
                | AuthoringAction::SelectModel { .. }
                | AuthoringAction::Undo
                | AuthoringAction::Redo
        )) {
            return Err("Unsupported prepared native edit".into());
        }

        let source = origin(self.source_revision(), node);
        let mut recall = self.snapshot().recall();
        let receipt = recall
            .working
            .iter()
            .find(|r| r.node == node)
            .map(|r| r.receipt.clone());
        let frames = self.graph.frames();
        let operation = match operation {
            PreparedNativeEdit::Model { mut assignment } => {
                super::models::validate_model_assignment(&self.bundle, node, &assignment)?;
                let coordinate = recall
                    .models
                    .iter()
                    .find(|m| m.node == node)
                    .and_then(|m| m.assignments.iter().find(|a| a.target == assignment.target))
                    .and_then(|a| a.insertion.clone())
                    .or_else(|| {
                        self.state
                            .slots
                            .iter()
                            .find(|s| s.node == node)
                            .and_then(|s| s.slots.iter().find(|s| s.target == assignment.target))
                            .map(|s| s.position.clone())
                    });
                if assignment
                    .insertion
                    .as_ref()
                    .is_some_and(|value| Some(value) != coordinate.as_ref())
                {
                    return Err("Model insertion coordinate differs from its owner".into());
                }
                assignment.insertion = coordinate;
                PreparedNativeEdit::Model { assignment }
            }
            other => other,
        };
        let Some(Processor::Native(engine)) = self.graph.processor_mut(node) else {
            return Err("Native node required".into());
        };
        let whole = engine.processing_role() == oxidal_tone3000::ProcessingRole::WholePreset;
        if !whole && matches!(operation, PreparedNativeEdit::Authoring { .. }) {
            return Err("Whole-native node required".into());
        }

        let mut candidate = engine.copy_for_edit().map_err(|e| e.to_string())?;
        let mut owner = oxidal_tone3000::working::Authoring::for_source(root, source, receipt);
        let status = match operation {
            PreparedNativeEdit::Authoring {
                action: AuthoringAction::Parameter { parameter, value },
            } => Some(owner.prepare_parameter(&mut candidate, parameter, value)?),
            PreparedNativeEdit::Authoring { action } => {
                let required = self.state.scenes.as_ref().map_or_else(Vec::new, |scenes| {
                    let first = &scenes.scenes[0];
                    first
                        .native_controls
                        .iter()
                        .filter(|row| row.node == node)
                        .map(|row| row.parameter.clone())
                        .chain(
                            first
                                .native_bypass
                                .iter()
                                .filter(|row| row.node == node)
                                .map(|row| format!("block:{}:enabled", row.block)),
                        )
                        .collect()
                });
                let required: Vec<_> = required.iter().map(String::as_str).collect();
                Some(owner.command_retaining(&mut candidate, action, &required)?)
            }
            PreparedNativeEdit::Model { assignment } => {
                if !assignment.valid() {
                    return Err("Invalid prepared model assignment".into());
                }
                let before = candidate.capture().map_err(|e| e.to_string())?;
                oxidal_tone3000::model_preparation::restore(
                    &mut candidate,
                    root,
                    std::slice::from_ref(&assignment),
                    frames,
                )
                .map_err(|e| e.to_string())?;
                if whole {
                    Some(owner.record_external(&mut candidate, before)?)
                } else {
                    recall.models.retain(|r| r.node != node);
                    recall.models.push(NodeModels {
                        node: node.into(),
                        assignments: vec![assignment],
                    });
                    None
                }
            }
        };
        if let Some(status) = status {
            let receipt = status.working.ok_or("Missing prepared working receipt")?;
            recall.working.retain(|r| r.node != node);
            recall.working.push(NodeWorking {
                node: node.into(),
                receipt,
            });
            recall.models.retain(|r| r.node != node);
        }
        recall
            .values
            .retain(|row| !matches!(&row.target, Target::Native { node: id, .. } if id == node));
        recall.values.extend(
            native_controls(node, &mut candidate)?
                .into_iter()
                .map(|control| Value {
                    target: control.target,
                    value: control.value,
                }),
        );
        if let Some(eq) = &mut recall.eq {
            let row = eq
                .iter_mut()
                .find(|r| r.node == node)
                .ok_or("Missing prepared native EQ row")?;
            row.blocks = candidate.eq_snapshot().map_err(|e| e.to_string())?;
        }
        Ok(recall)
    }
}
