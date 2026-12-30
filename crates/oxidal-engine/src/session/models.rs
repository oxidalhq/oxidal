// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Verified native model transactions; extracted roles permit replacement only.
use super::*;
use oxidal_audio::lifecycle::{ModelOperation, ModelPhase, ModelProgress, valid_models};
use std::path::Path;

pub(crate) fn validate_model_assignment(
    bundle: &Bundle,
    node_id: &str,
    assignment: &oxidal_audio::lifecycle::ModelAssignment,
) -> Result<(), String> {
    if let Some(instance) = bundle
        .manifest()
        .tone3000
        .instances
        .iter()
        .find(|instance| {
            bundle
                .manifest()
                .oxidal
                .as_ref()
                .unwrap()
                .graph
                .nodes
                .iter()
                .any(|node| node.id == node_id && node.instance.as_ref() == Some(&instance.id))
        })
        && let Some(recipe) = &instance.partition
    {
        let target = match instance.role() {
            oxidal_presets::manifest::ProcessingRole::Amp => &recipe.amp,
            oxidal_presets::manifest::ProcessingRole::Cab => &recipe.cab,
            _ => return Err("Invalid model processing role".into()),
        };
        if assignment.target != *target || assignment.insertion.is_some() {
            return Err("Extracted stages support only their existing model".into());
        }
    }
    Ok(())
}
/// What a native node shows after an edit, read before the rig is locked.
#[derive(Debug)]
pub(super) struct NodeRead {
    controls: Vec<Control>,
    eq: Vec<oxidal_audio::eq::BlockEqState>,
    slots: Vec<oxidal_audio::lifecycle::NativeSlot>,
}
impl NodeRead {
    pub(super) fn take(
        node: &str,
        engine: &mut oxidal_tone3000::Engine,
        expected_latency: u32,
    ) -> Result<Self, String> {
        if engine.latency_samples().map_err(|e| e.to_string())? != expected_latency {
            return Err(
                "Native model changed reported delay; fresh graph preparation required".into(),
            );
        }
        Ok(Self {
            controls: native_controls(node, engine)?,
            eq: engine.eq_snapshot().map_err(|e| e.to_string())?,
            slots: if engine.processing_role() == oxidal_tone3000::ProcessingRole::WholePreset {
                engine.slots().map_err(|e| e.to_string())?
            } else {
                vec![]
            },
        })
    }
}
type Applied = (NodeRead, Option<oxidal_audio::structure::AuthoringStatus>);
/// Everything shown for a node whose model changed.
fn read_applied(
    node: &str,
    engine: &mut oxidal_tone3000::Engine,
    expected_latency: u32,
    owner: Option<&oxidal_tone3000::working::Authoring>,
    source: String,
    receipt: Option<String>,
) -> Result<Applied, String> {
    let read = NodeRead::take(node, engine, expected_latency)?;
    let status = if engine.processing_role() == oxidal_tone3000::ProcessingRole::WholePreset {
        Some(match owner {
            Some(owner) => owner.snapshot(engine)?,
            None => {
                oxidal_tone3000::working::Authoring::for_source(Path::new("."), source, receipt)
                    .snapshot(engine)?
            }
        })
    } else {
        None
    };
    Ok((read, status))
}

/// One step of a model change, taken out of its session with what it needs.
#[derive(Debug)]
struct ModelStep {
    node: String,
    root: std::path::PathBuf,
    source: String,
    receipt: Option<String>,
    shown: Option<NodeModelChange>,
    expected_latency: u32,
    operation: Option<ModelOperation>,
    serial: u64,
    task: oxidal_tone3000::model_preparation::Models,
    owner: Option<oxidal_tone3000::working::Authoring>,
    outcome: Option<Result<Stepped, String>>,
}
#[derive(Debug)]
struct Stepped {
    progress: Option<ModelProgress>,
    /// Where the undo history of an applied change was written.
    receipt: Option<String>,
    applied: Option<Result<Applied, String>>,
}
impl ModelStep {
    fn run(&mut self, engine: &mut oxidal_tone3000::Engine) {
        if let Some(operation) = self.operation.take() {
            self.outcome = Some(self.step(engine, operation));
        }
    }
    fn step(
        &mut self,
        engine: &mut oxidal_tone3000::Engine,
        operation: ModelOperation,
    ) -> Result<Stepped, String> {
        let mut progress = self
            .task
            .operation(engine, &self.root, operation, self.serial)?;
        let mut written = None;
        if let Some(before) = self.task.take_applied_history() {
            let owner = self.owner.get_or_insert_with(|| {
                oxidal_tone3000::working::Authoring::for_source(
                    &self.root,
                    self.source.clone(),
                    self.receipt.clone(),
                )
            });
            match owner.record_external(engine, before) {
                Ok(status) => {
                    written = Some(status.working.ok_or("Missing model history receipt")?);
                }
                Err(error) if owner.failed() => return Err(error),
                Err(error) => progress = self.task.reject_history(error),
            }
        }
        let applied = progress.as_ref().is_some_and(|now| {
            now.phase == ModelPhase::Applied
                && self
                    .shown
                    .as_ref()
                    .is_none_or(|shown| shown.node != self.node || shown.progress != *now)
        });
        let receipt = written.clone().or_else(|| self.receipt.clone());
        Ok(Stepped {
            applied: applied.then(|| {
                read_applied(
                    &self.node,
                    engine,
                    self.expected_latency,
                    self.owner.as_ref(),
                    self.source.clone(),
                    receipt,
                )
            }),
            progress,
            receipt: written,
        })
    }
}
/// A step to run on the owner thread while the audio thread plays the rig.
#[derive(Debug)]
pub struct LiveModelStep {
    session: String,
    engine: oxidal_tone3000::Engine,
    step: ModelStep,
}
impl LiveModelStep {
    pub fn session(&self) -> &str {
        &self.session
    }
    /// Call without the rig lock.
    pub fn run(&mut self) {
        self.step.run(&mut self.engine);
    }
}
impl Session {
    pub fn model_pending(&self) -> bool {
        self.model_task.pending()
    }
    fn editable_model_node(&self, node: &str) -> Result<(), String> {
        if self.measurement_pending() || self.gesture_pending() {
            return Err("Cancel measurement before loading models".into());
        }
        if self.failed || !self.state.slots.iter().any(|s| s.node == node) {
            return Err("Model editing requires a native node".into());
        }
        Ok(())
    }
    /// Run a whole step with nothing else using the rig.
    pub fn model_command(&mut self, command: ModelCommand, root: &Path) -> Result<(), String> {
        let step = self.start_model_command(command, root)?;
        self.run_model_step(step)
    }
    fn run_model_step(&mut self, mut step: ModelStep) -> Result<(), String> {
        match self.graph.processor_mut(&step.node) {
            Some(Processor::Native(engine)) => step.run(engine),
            _ => step.outcome = Some(Err("Missing model processor".into())),
        }
        self.finish_model_step(step)
    }
    /// Take a step the owner runs while the rig plays: a finished change reads
    /// the whole engine and writes the undo history to storage.
    pub fn start_live_model(
        &mut self,
        command: ModelCommand,
        root: &Path,
        keep_out: oxidal_tone3000::KeepAudioOut,
    ) -> Result<LiveModelStep, String> {
        let step = self.start_model_command(command, root)?;
        self.live_model_step(step, keep_out)
    }
    /// The next step of a change that is under way in a playing rig.
    pub fn continue_live_model(
        &mut self,
        keep_out: oxidal_tone3000::KeepAudioOut,
    ) -> Result<Option<LiveModelStep>, String> {
        if self.failed || !self.model_pending() {
            return Ok(None);
        }
        let step = self.next_model_step()?;
        self.live_model_step(step, keep_out).map(Some)
    }
    fn live_model_step(
        &mut self,
        step: ModelStep,
        keep_out: oxidal_tone3000::KeepAudioOut,
    ) -> Result<LiveModelStep, String> {
        let Some(Processor::Native(engine)) = self.graph.processor_mut(&step.node) else {
            self.put_back(step.task, &step.node, step.owner);
            return Err("Missing model processor".into());
        };
        Ok(LiveModelStep {
            session: self.state.session.clone(),
            engine: crate::render::live_handle(engine, keep_out),
            step,
        })
    }
    pub fn finish_live_model(&mut self, live: LiveModelStep) -> Result<(), String> {
        let LiveModelStep { step, engine, .. } = live;
        // The engine itself is used again from here.
        drop(engine);
        self.finish_model_step(step)
    }
    fn put_back(
        &mut self,
        task: oxidal_tone3000::model_preparation::Models,
        node: &str,
        owner: Option<oxidal_tone3000::working::Authoring>,
    ) {
        self.model_task = task;
        if let Some(owner) = owner {
            self.authoring_histories.insert(node.to_owned(), owner);
        }
    }
    fn model_step(
        &mut self,
        node: &str,
        root: &Path,
        operation: ModelOperation,
        serial: u64,
    ) -> Result<ModelStep, String> {
        let expected_latency = self
            .graph
            .expected_latency(node)
            .ok_or("Missing node latency")?;
        Ok(ModelStep {
            node: node.to_owned(),
            root: root.to_owned(),
            source: super::authoring::origin(self.source_revision(), node),
            receipt: self
                .state
                .working
                .iter()
                .find(|r| r.node == node)
                .map(|r| r.receipt.clone()),
            shown: self.state.model_change.clone(),
            expected_latency,
            operation: Some(operation),
            serial,
            task: std::mem::take(&mut self.model_task),
            owner: self.authoring_histories.remove(node),
            outcome: None,
        })
    }
    fn start_model_command(
        &mut self,
        mut command: ModelCommand,
        root: &Path,
    ) -> Result<ModelStep, String> {
        if self.has_armed_native_node(&command.node) {
            return Err("This model edit requires a rebuilt warm scene candidate".into());
        }
        self.editable_model_node(&command.node)?;
        if !self.matches_cursor(&command.session, command.expected_revision) || !root.is_absolute()
        {
            return Err("Model session conflict or invalid asset store".into());
        }
        if let ModelOperation::Prepare { assignment } = &mut command.operation {
            validate_model_assignment(&self.bundle, &command.node, assignment)?;
            let current = self.state.models.iter().find(|m| m.node == command.node);
            let coordinate = current
                .and_then(|m| m.assignments.iter().find(|a| a.target == assignment.target))
                .and_then(|a| a.insertion.clone())
                .or_else(|| {
                    self.state
                        .slots
                        .iter()
                        .find(|s| s.node == command.node)
                        .and_then(|s| s.slots.iter().find(|s| s.target == assignment.target))
                        .map(|s| s.position.clone())
                });
            if assignment
                .insertion
                .as_ref()
                .is_some_and(|p| Some(p) != coordinate.as_ref())
            {
                return Err("Model insertion coordinate differs from its owner".into());
            }
            assignment.insertion = coordinate;
            let mut prospective = current.map(|m| m.assignments.clone()).unwrap_or_default();
            if let Some(old) = prospective
                .iter_mut()
                .find(|a| a.target == assignment.target)
            {
                *old = assignment.clone();
            } else {
                prospective.push(assignment.clone());
            }
            if !valid_models(&prospective)
                || serde_json::to_vec(self.state.as_ref())
                    .map_err(|e| e.to_string())?
                    .len()
                    + 32768
                    > REPLY_LIMIT
            {
                return Err("Model exceeds the mixed control-state byte budget".into());
            }
        } else if self.model_node.as_deref() != Some(&command.node) {
            return Err("No model transaction for this node".into());
        }
        let serial = self
            .state
            .revision
            .checked_add(1)
            .ok_or("Rig revision exhausted")?;
        self.model_step(&command.node, root, command.operation, serial)
    }
    fn finish_model_step(&mut self, step: ModelStep) -> Result<(), String> {
        let ModelStep {
            node,
            root,
            task,
            owner,
            outcome,
            ..
        } = step;
        if owner.as_ref().is_some_and(|owner| owner.failed()) {
            self.failed = true;
        }
        self.put_back(task, &node, owner);
        let Stepped {
            progress,
            receipt,
            applied,
        } = outcome.ok_or("The model step did not run")??;
        self.model_root = Some(root);
        self.model_node = Some(node.clone());
        if let Some(receipt) = receipt {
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
        }
        let next = progress.map(|progress| NodeModelChange {
            node: node.clone(),
            progress,
        });
        if next == self.state.model_change {
            return Ok(());
        }
        if let Some(change) = &next
            && change.progress.phase == ModelPhase::Applied
        {
            let assignment = change.progress.assignment.clone();
            if let Some(row) = Arc::make_mut(&mut self.state)
                .models
                .iter_mut()
                .find(|r| r.node == node)
            {
                if let Some(old) = row
                    .assignments
                    .iter_mut()
                    .find(|a| a.target == assignment.target)
                {
                    *old = assignment;
                } else {
                    row.assignments.push(assignment);
                }
            } else {
                Arc::make_mut(&mut self.state).models.push(NodeModels {
                    node: node.clone(),
                    assignments: vec![assignment],
                });
            }
            let read = applied.unwrap_or_else(|| Err("The changed model was not read".into()));
            if let Err(error) = read.and_then(|read| self.publish_applied(&node, read)) {
                self.failed = true;
                return Err(error);
            }
        }
        Arc::make_mut(&mut self.state).model_change = next;
        Arc::make_mut(&mut self.state).revision = self
            .state
            .revision
            .checked_add(1)
            .ok_or("Rig revision exhausted")?;
        Ok(())
    }
    fn publish_applied(&mut self, node: &str, (read, status): Applied) -> Result<(), String> {
        if let Some(status) = status
            && let Some(row) = Arc::make_mut(&mut self.state)
                .authoring
                .iter_mut()
                .find(|r| r.node == node)
        {
            row.status = status;
        }
        self.publish_model_node(node, read)
    }
    pub(super) fn refresh_model_node(&mut self, node: &str) -> Result<(), String> {
        let source = super::authoring::origin(self.source_revision(), node);
        let receipt = self
            .state
            .working
            .iter()
            .find(|r| r.node == node)
            .map(|r| r.receipt.clone());
        let expected = self
            .graph
            .expected_latency(node)
            .ok_or("Missing node latency")?;
        let Some(Processor::Native(engine)) = self.graph.processor_mut(node) else {
            return Err("Missing native processor".into());
        };
        let read = read_applied(
            node,
            engine,
            expected,
            self.authoring_histories.get(node),
            source,
            receipt,
        )?;
        self.publish_applied(node, read)
    }
    pub(super) fn publish_model_node(&mut self, node: &str, read: NodeRead) -> Result<(), String> {
        let NodeRead {
            controls,
            eq,
            slots,
        } = read;
        let matches = |c: &Control| matches!(&c.target,Target::Native {node:n,..} if n==node);
        let start = self
            .state
            .controls
            .iter()
            .position(matches)
            .ok_or("Missing native controls")?;
        let end = self.state.controls.iter().rposition(matches).unwrap() + 1;
        Arc::make_mut(&mut self.state)
            .controls
            .splice(start..end, controls);
        Arc::make_mut(&mut self.state)
            .eq
            .iter_mut()
            .find(|e| e.node == node)
            .ok_or("Missing native EQ")?
            .blocks = eq;
        Arc::make_mut(&mut self.state)
            .slots
            .iter_mut()
            .find(|s| s.node == node)
            .ok_or("Missing native slots")?
            .slots = slots;
        self.drop_lost_knobs();
        Ok(())
    }
    pub(super) fn advance_model(&mut self) -> Result<(), String> {
        // The owner of a playing rig takes these steps without its lock.
        if self.live || !self.model_pending() {
            return Ok(());
        }
        let step = self.next_model_step()?;
        self.run_model_step(step)
    }
    fn next_model_step(&mut self) -> Result<ModelStep, String> {
        let node = self.model_node.clone().ok_or("Missing model owner")?;
        let root = self.model_root.clone().ok_or("Missing model asset store")?;
        let operation = if self
            .state
            .model_change
            .as_ref()
            .is_some_and(|m| m.progress.phase == ModelPhase::Ready)
        {
            ModelOperation::Commit
        } else {
            ModelOperation::Poll
        };
        self.model_step(&node, &root, operation, self.state.revision)
    }
    /// Isolated preparation/export only. Discard this candidate after any failure.
    pub fn restore_with_models(&mut self, recall: &Recall, root: &Path) -> Result<(), String> {
        if self.model_pending() || !self.state.models.is_empty() {
            return Err("Model recall requires a fresh isolated candidate".into());
        }
        if recall.source_revision != self.source_revision() || !root.is_absolute() {
            return Err("Invalid model recall source".into());
        }
        let mut seen = BTreeSet::new();
        let store = oxidal_presets::ModelStore::new(root.join("audition-models"));
        for row in &recall.models {
            if self.has_armed_native_node(&row.node) {
                return Err("Warm scene model recovery requires a rebuilt candidate".into());
            }
            self.editable_model_node(&row.node)?;
            if !seen.insert(&row.node)
                || !valid_models(&row.assignments)
                || row.assignments.is_empty()
            {
                return Err("Invalid model recall catalog".into());
            }
            for assignment in &row.assignments {
                validate_model_assignment(&self.bundle, &row.node, assignment)?;
                store.read(&assignment.asset).map_err(|e| e.to_string())?;
            }
        }
        let frames = self.graph.frames();
        for row in &recall.models {
            let Some(Processor::Native(engine)) = self.graph.processor_mut(&row.node) else {
                return Err("Missing model processor".into());
            };
            oxidal_tone3000::model_preparation::restore(engine, root, &row.assignments, frames)
                .map_err(|e| e.to_string())?;
            self.refresh_model_node(&row.node)?;
        }
        Arc::make_mut(&mut self.state).models = recall.models.clone();
        self.model_root = Some(root.into());
        let mut scalar = recall.clone();
        scalar.models.clear();
        self.restore(&scalar)
    }
}
