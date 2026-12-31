// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Explicit bundle-to-backend preparation on the native owner, before streaming.
use crate::{
    PreparedPorts, Processor,
    ports::PreparationBudget,
    timings::{Step, time},
};
use oxidal_lv2::{Plugin, PluginInfo, World};
use oxidal_presets::{
    Bundle,
    manifest::{
        Lv2Instance, Manifest, NodeKind, PROCESSING_EXTENSION, ProcessingRole, RigProcessing,
        SceneNativeControl,
    },
};
use oxidal_tone3000::{Engine, InputMode};

use crate::native_profile_supported;
use oxidal_presets::manifest::SceneNativeBypass;
type PreparedSource = (
    PreparedPorts,
    Option<Vec<SceneNativeControl>>,
    Option<Vec<SceneNativeBypass>>,
);
#[derive(Clone, Copy)]
pub(crate) struct NativeRecovery<'a> {
    pub(crate) working: Option<(&'a std::path::Path, &'a [crate::protocol::NodeWorking])>,
    pub(crate) models: &'a [crate::protocol::NodeModels],
    /// Temporary choices used in place of the saved ones, never written back.
    pub(crate) processing: Option<&'a RigProcessing>,
}

impl PreparedPorts {
    /// Load exact verified payloads and installed plugins. Discovery/instantiation
    /// must not overlap a running DSP callback from the same plugin library.
    /// This is preparation, not a live graph-replacement or gapless operation.
    pub fn from_bundle(
        bundle: &Bundle,
        world: &World,
        rate: f64,
        frames: usize,
        buffer_budget: usize,
    ) -> Result<Self, String> {
        Self::from_bundle_working(bundle, world, rate, frames, buffer_budget, None)
    }
    pub fn from_bundle_working(
        bundle: &Bundle,
        world: &World,
        rate: f64,
        frames: usize,
        buffer_budget: usize,
        working: Option<(&std::path::Path, &[crate::protocol::NodeWorking])>,
    ) -> Result<Self, String> {
        Self::load_bundle(
            bundle,
            world,
            rate,
            frames,
            PreparationBudget::standalone(bundle, buffer_budget),
            NativeRecovery {
                working,
                models: &[],
                processing: None,
            },
            false,
        )
        .map(|(graph, _, _)| graph)
    }
    pub(crate) fn load_for_session(
        bundle: &Bundle,
        world: &World,
        rate: f64,
        frames: usize,
        budget: PreparationBudget,
        recovery: NativeRecovery<'_>,
    ) -> Result<PreparedSource, String> {
        Self::load_bundle(bundle, world, rate, frames, budget, recovery, true)
    }
    fn load_bundle(
        bundle: &Bundle,
        world: &World,
        rate: f64,
        frames: usize,
        budget: PreparationBudget,
        recovery: NativeRecovery<'_>,
        collect_defaults: bool,
    ) -> Result<PreparedSource, String> {
        let working = recovery.working;
        let manifest = bundle.manifest();
        manifest.validate().map_err(|e| e.to_string())?;
        manifest
            .check_required_extensions()
            .map_err(|e| e.to_string())?;
        if !rate.is_finite() || !(8000.0..=192000.0).contains(&rate) || frames == 0 || frames > 2048
        {
            return Err("Invalid bundle audio configuration".into());
        }
        let host = manifest
            .oxidal
            .as_ref()
            .ok_or("Explicit host graph required")?;
        if host.lv2.iter().any(|p| !p.required_features.is_empty()) {
            return Err("Unsupported declared feature or tail policy".into());
        }
        let samples = host
            .graph
            .nodes
            .iter()
            .try_fold(0usize, |total, n| {
                usize::from(n.audio_inputs.max(n.audio_outputs))
                    .checked_mul(frames)
                    .and_then(|value| total.checked_add(value))
            })
            .ok_or("Port buffer size overflow")?;
        if samples
            .checked_mul(size_of::<f32>())
            .is_none_or(|bytes| bytes > budget.host)
        {
            return Err("Port graph exceeds its host buffer budget".into());
        }
        for native in &manifest.tone3000.instances {
            if !native_profile_supported(&native.profile)? {
                return Err("Unsupported native preset profile".into());
            }
            if native.role() != ProcessingRole::Whole && native.partition.is_none() {
                return Err("Extracted stages require paired state restoration".into());
            }
        }
        let processing = match recovery.processing {
            Some(choice) => temporary_processing(manifest, choice)?,
            None => manifest.rig_processing().map_err(|e| e.to_string())?,
        };
        let native_settings = manifest
            .playback_native_settings()
            .map_err(|e| e.to_string())?;
        if let Some((root, rows)) = working
            && (!root.is_absolute()
                || rows.iter().enumerate().any(|(i, row)| {
                    !crate::protocol::valid_revision(&row.receipt)
                        || rows[..i].iter().any(|p| p.node == row.node)
                        || !host.graph.nodes.iter().any(|node| {
                            node.id == row.node
                                && node.kind == NodeKind::Tone3000
                                && manifest.tone3000.instances.iter().any(|n| {
                                    Some(&n.id) == node.instance.as_ref()
                                        && n.role() == ProcessingRole::Whole
                                })
                        })
                }))
        {
            return Err("Invalid native working catalog".into());
        }
        // Check every declaration before instantiating any processor. A missing
        // plugin/control/profile never partially replaces an existing graph.
        for node in &host.graph.nodes {
            match node.kind {
                NodeKind::Tone3000 if node.audio_inputs != 2 || node.audio_outputs != 2 => {
                    return Err("Native bundle loader requires stereo ABI ports".into());
                }
                NodeKind::Lv2 => {
                    let instance = host
                        .lv2
                        .iter()
                        .find(|p| Some(&p.id) == node.instance.as_ref())
                        .ok_or("Missing LV2 declaration")?;
                    let info = time(Step::Scan, || world.plugin(&instance.plugin_uri, rate))?
                        .ok_or("Required LV2 plugin is not installed")?;
                    if let Some(reason) = &info.unsupported {
                        return Err(reason.clone());
                    }
                    if info.ports.iter().filter(|p| p.audio && p.input).count()
                        != usize::from(node.audio_inputs)
                        || info.ports.iter().filter(|p| p.audio && p.output).count()
                            != usize::from(node.audio_outputs)
                    {
                        return Err("Declared LV2 ports differ from installed plugin".into());
                    }
                    control_values(instance, &info)?;
                }
                _ => {}
            }
        }
        let mut processors = time(Step::Captures, || {
            crate::partition::prepare(bundle, rate, frames)
        })?;
        let mut saved = collect_defaults.then(Vec::new);
        let mut bypass = collect_defaults.then(Vec::new);
        for node in &host.graph.nodes {
            if let Some(Processor::Native(engine)) =
                node.instance.as_ref().and_then(|id| processors.get_mut(id))
                && let Some(defaults) = bypass.take()
            {
                bypass = saved_bypass(engine, &node.id, defaults);
            }
        }
        for native in &manifest.tone3000.instances {
            if native.partition.is_some() {
                continue;
            }
            let mut engine =
                time(Step::Engine, || Engine::new(rate, frames)).map_err(|e| e.to_string())?;
            let settings = native_settings
                .as_ref()
                .and_then(|settings| settings.instances.get(&native.id));
            let (size, factor, blocks) =
                processing.resolve(&native.id, settings.and_then(|s| s.nam_size));
            let mut parameters = settings.map(|s| s.parameters.clone()).unwrap_or_default();
            if let Some(factor) = factor {
                parameters.insert("osFactor".into(), factor);
                parameters.insert("osEnabled".into(), 1.0);
            }
            if !parameters.is_empty() {
                // Fix the processing domain before loading embedded models,
                // so background preparation starts with the saved rate.
                for id in ["osFactor", "osEnabled"] {
                    engine
                        .set_normalized(id, parameters[id])
                        .map_err(|e| e.to_string())?;
                }
                engine.pump().map_err(|e| e.to_string())?;
            }
            let preset = bundle
                .resource(&native.preset)
                .ok_or("Missing verified native payload")?;
            time(Step::Captures, || engine.load_preset(preset)).map_err(|e| e.to_string())?;
            // Hardware selection belongs to StreamConfig.input_map. Embedded
            // whole-native blocks receive both routed ports; native mono chains
            // perform their own documented fold, stereo chains retain two lanes.
            engine
                .set_input_mode(InputMode::Stereo)
                .map_err(|e| e.to_string())?;
            if let Some(settings) = settings {
                engine
                    .set_input_mode(settings.input_mode)
                    .map_err(|e| e.to_string())?;
            }
            if !parameters.is_empty() || size.is_some() || blocks.is_some() {
                for (id, value) in &parameters {
                    engine
                        .set_normalized(id, *value)
                        .map_err(|e| e.to_string())?;
                }
                time(Step::Captures, || engine.wait_ready())
                    .map_err(|e| format!("Native instance {}: {e}", native.id))?;
                if size.is_some() || blocks.is_some() {
                    time(Step::Size, || engine.prepare_block_sizes(size, blocks))
                        .map_err(|e| format!("Native instance {}: {e}", native.id))?;
                }
                let catalog: Vec<oxidal_tone3000::protocol::Parameter> =
                    serde_json::from_value(engine.catalog().map_err(|e| e.to_string())?)
                        .map_err(|e| e.to_string())?;
                if parameters.iter().any(|(id, value)| {
                    !catalog
                        .iter()
                        .any(|p| p.id == *id && (p.normalized - *value as f64).abs() < 1e-5)
                }) {
                    return Err("Native instance setting readback differs".into());
                }
            }
            if let Some(defaults) = bypass.take() {
                let node = host
                    .graph
                    .nodes
                    .iter()
                    .find(|n| n.instance.as_ref() == Some(&native.id))
                    .ok_or("Missing native node")?;
                time(Step::Captures, || engine.wait_ready())
                    .map_err(|e| format!("Native instance {}: {e}", native.id))?;
                bypass = saved_bypass(&mut engine, &node.id, defaults);
            }
            if let Some((root, rows)) = working {
                let node = host
                    .graph
                    .nodes
                    .iter()
                    .find(|n| n.instance.as_ref() == Some(&native.id))
                    .ok_or("Missing native node")?;
                if let Some(row) = rows.iter().find(|r| r.node == node.id) {
                    if let Some(defaults) = saved.take() {
                        saved = saved_before_working(&mut engine, &node.id, defaults);
                    }
                    let state = oxidal_tone3000::working::read(
                        root,
                        &row.receipt,
                        &crate::session::authoring::origin(bundle.revision(), &node.id),
                    )?;
                    engine.restore(&state).map_err(|e| e.to_string())?;
                    time(Step::Captures, || engine.wait_ready()).map_err(|e| e.to_string())?;
                }
            }
            processors.insert(native.id.clone(), Processor::Native(engine));
        }
        // Restore verified model assignments before computing the fixed
        // layout and arming inner slots. Their saved defaults came from the
        // original engines, before recovery changed any asset or added IDs.
        if !recovery.models.is_empty() {
            let (root, working_rows) = working.ok_or("Model asset store unavailable")?;
            for (index, row) in recovery.models.iter().enumerate() {
                let instance = host
                    .graph
                    .nodes
                    .iter()
                    .find(|n| n.id == row.node)
                    .and_then(|node| node.instance.as_deref())
                    .ok_or("Missing native model recovery node")?;
                let Some(Processor::Native(engine)) = processors.get_mut(instance) else {
                    return Err("Missing native model recovery processor".into());
                };
                if row.assignments.is_empty()
                    || !oxidal_audio::lifecycle::valid_models(&row.assignments)
                    || recovery.models[..index]
                        .iter()
                        .any(|old| old.node == row.node)
                {
                    return Err("Invalid native model recovery catalog".into());
                }
                for assignment in &row.assignments {
                    crate::session::models::validate_model_assignment(
                        bundle, &row.node, assignment,
                    )?;
                }
                if !working_rows.iter().any(|w| w.node == row.node)
                    && let Some(defaults) = saved.take()
                {
                    saved = saved_before_working(engine, &row.node, defaults);
                }
                oxidal_tone3000::model_preparation::restore(engine, root, &row.assignments, frames)
                    .map_err(|e| e.to_string())?;
            }
        }
        // Apply after restoring all whole and partitioned processors, before
        // native scene preparation. No dispatch setting enters the preset.
        if !manifest.tone3000.instances.is_empty()
            && let Some(root) = std::env::var_os("OXIDAL_PRESET_DIR")
            && let Some(&enabled) = oxidal_tone3000::preferences::read(std::path::Path::new(&root))?
                .settings
                .rig_multi_core
                .get(bundle.revision())
        {
            let mut count = 0;
            for processor in processors.values_mut() {
                if let Processor::Native(engine) = processor {
                    engine
                        .set_rig_multi_core(enabled)
                        .map_err(|e| e.to_string())?;
                    count += 1;
                }
            }
            eprintln!(
                "Multi-core {enabled} on {count} native processors for rig {}",
                &bundle.revision()[..8]
            );
        }
        for plugin in &host.lv2 {
            processors.insert(
                plugin.id.clone(),
                Processor::Lv2(time(Step::Plugins, || {
                    Plugin::new_ports(world, &plugin.plugin_uri, rate, frames)
                })?),
            );
        }
        let graph = time(Step::Graph, || {
            Self::new_with_budget(bundle, processors, rate, frames, budget)
        })?;
        Ok((graph, saved, bypass))
    }
}

/// Hold temporary choices to the saved format's rules, on a copy in memory.
fn temporary_processing(
    manifest: &Manifest,
    choice: &RigProcessing,
) -> Result<RigProcessing, String> {
    let serde_json::Value::Object(value) =
        serde_json::to_value(choice).map_err(|e| e.to_string())?
    else {
        return Err("Invalid temporary processing".into());
    };
    let mut copy = manifest.clone();
    copy.extensions.insert(PROCESSING_EXTENSION.into(), value);
    copy.required_extensions.push(PROCESSING_EXTENSION.into());
    copy.rig_processing().map_err(|e| e.to_string())
}

fn saved_bypass(
    engine: &mut Engine,
    node: &str,
    mut saved: Vec<SceneNativeBypass>,
) -> Option<Vec<SceneNativeBypass>> {
    for row in engine.scene_bypass_candidates().ok()? {
        if saved.len() >= crate::session::MAX_CAPTURE_DEFAULTS
            || !SceneNativeBypass::valid_block(&row.block)
            || saved
                .iter()
                .any(|old| old.node == node && old.block == row.block)
        {
            return None;
        }
        saved.push(SceneNativeBypass {
            node: node.into(),
            block: row.block,
            value: row.value,
        });
    }
    Some(saved)
}

fn saved_before_working(
    engine: &mut Engine,
    node: &str,
    mut saved: Vec<SceneNativeControl>,
) -> Option<Vec<SceneNativeControl>> {
    for row in engine.block_controls().ok()? {
        let value = SceneNativeControl {
            node: node.into(),
            parameter: row.id,
            value: f64::from(row.value as f32),
        };
        if !row.staged && value.capture_parameter().is_some() {
            saved.push(value);
            if saved.len() > crate::session::MAX_CAPTURE_DEFAULTS {
                return None;
            }
        }
    }
    Some(saved)
}

/// Values for controls that one of Oxidal's effects gained after its first
/// release. A preset saved before then does not hold them, and with these it
/// sounds as it did.
/// @see docs/native-effects.md
fn older_values(uri: &str) -> &'static [(&'static str, f64)] {
    match uri {
        // Pitch was fully wet, with no Keep tone or Glide.
        "urn:oxidal:plugin:pitch#mono" | "urn:oxidal:plugin:pitch#stereo" => {
            &[("mix", 1.0), ("keep_tone", 0.0), ("glide", 0.0)]
        }
        // Wah stayed at Position with one voice. The other values do nothing
        // until Movement is changed.
        "urn:oxidal:plugin:wah#mono" | "urn:oxidal:plugin:wah#stereo" => &[
            ("movement", 0.0),
            ("voice", 0.0),
            ("depth", 60.0),
            ("sensitivity", 50.0),
            ("attack", 10.0),
            ("release", 150.0),
            ("rate", 1.0),
            ("sync", 0.0),
            ("bpm", 120.0),
            ("division", 6.0),
        ],
        // Fuzz had one voice. Bias does nothing in it.
        "urn:oxidal:plugin:fuzz#mono" | "urn:oxidal:plugin:fuzz#stereo" => {
            &[("voice", 0.0), ("bias", 25.0)]
        }
        _ => &[],
    }
}

pub(crate) fn control_values(
    instance: &Lv2Instance,
    info: &PluginInfo,
) -> Result<Vec<(u32, f32)>, String> {
    if info.ports.iter().any(|p| p.atom)
        && instance.state.is_none()
        && !oxidal_lv2::scalar_state_complete(info)
    {
        return Err("Atom effects require an explicit portable state resource".into());
    }
    let controls: Vec<_> = info.ports.iter().filter(|p| p.input && p.control).collect();
    let mut saved = std::borrow::Cow::Borrowed(&instance.controls);
    for (symbol, value) in older_values(&info.uri) {
        if !saved.contains_key(*symbol) && controls.iter().any(|p| p.symbol == *symbol) {
            saved.to_mut().insert((*symbol).into(), *value);
        }
    }
    if controls.len() != saved.len() {
        return Err("Portable LV2 controls must be complete".into());
    }
    controls
        .into_iter()
        .map(|port| {
            let value = *saved
                .get(&port.symbol)
                .ok_or("Missing LV2 control symbol")?;
            if !value.is_finite()
                || (port.integer && value.fract() != 0.0)
                || (port.toggled
                    && Some(value) != port.minimum.map(f64::from)
                    && Some(value) != port.maximum.map(f64::from))
            {
                return Err("Invalid discrete portable LV2 value".into());
            }
            let native = value as f32;
            port.normalize(native)?;
            Ok((port.index, native))
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn temporary_processing_is_checked_and_leaves_the_manifest_alone() {
        let manifest = Manifest::parse(include_bytes!(
            "../../../docs/presets/examples/mixed-delay.json"
        ))
        .unwrap();
        let before = manifest.clone();
        let id = manifest.tone3000.instances[0].id.clone();
        let choice = |value| serde_json::from_value::<RigProcessing>(value).unwrap();
        let lite = choice(json!({"enabled":true,"nam_size":0.0,
            "instances":{id.clone():{"oversampling":2}}}));
        let prepared = temporary_processing(&manifest, &lite).unwrap();
        assert_eq!(
            prepared.resolve(&id, Some(1.0)),
            (Some(0.0), Some(0.0), None)
        );
        for bad in [
            json!({"enabled":true,"oversampling":3}),
            json!({"enabled":true,"instances":{"unknown":{"oversampling":2}}}),
        ] {
            assert!(temporary_processing(&manifest, &choice(bad)).is_err());
        }
        assert_eq!(manifest, before);
    }

    #[test]
    fn an_older_wah_preset_stays_a_still_wah() {
        for (kind, audio) in [("mono", 2), ("stereo", 4)] {
            let uri = format!("urn:oxidal:plugin:wah#{kind}");
            let ports: Vec<_> = ["position", "resonance", "range", "mix"]
                .into_iter()
                .zip(0..)
                .chain(
                    older_values(&uri)
                        .iter()
                        .map(|(symbol, _)| *symbol)
                        .zip(4 + audio..),
                )
                .map(|(symbol, index)| {
                    json!({
                        "index": index, "symbol": symbol, "control": true, "input": true,
                        "audio": false, "output": false, "integer": false, "toggled": false,
                        "logarithmic": false, "latency": false, "minimum": 0, "maximum": 1000
                    })
                })
                .collect();
            let info: PluginInfo =
                serde_json::from_value(json!({"name": "Wah", "uri": uri, "ports": ports})).unwrap();
            let mut saved: Lv2Instance = serde_json::from_value(json!({
                "id": "fx", "pluginUri": uri, "assets": [], "requiredFeatures": [],
                "controls": {"position": 35, "resonance": 55, "range": 75, "mix": 100}
            }))
            .unwrap();
            let values = control_values(&saved, &info).unwrap();
            assert_eq!(values.len(), 14);
            assert_eq!(values[0], (0, 35.0));
            assert_eq!(values[4..6], [(4 + audio, 0.0), (5 + audio, 0.0)]);
            // A newer preset keeps its own choice, and an old gap still fails.
            saved.controls.insert("movement".into(), 1.0);
            assert_eq!(control_values(&saved, &info).unwrap()[4], (4 + audio, 1.0));
            saved.controls.remove("mix");
            assert!(control_values(&saved, &info).is_err());
        }
    }

    #[test]
    fn legacy_pitch_is_fully_wet_without_newer_controls_and_other_gaps_are_rejected() {
        for (variant, index) in [("mono", 9), ("stereo", 11)] {
            let uri = format!("urn:oxidal:plugin:pitch#{variant}");
            let port = |index, symbol| {
                json!({
                    "index": index, "symbol": symbol, "control": true, "input": true,
                    "audio": false, "output": false, "integer": false, "toggled": false,
                    "logarithmic": false, "latency": false, "minimum": 0, "maximum": 1
                })
            };
            let mut info: PluginInfo = serde_json::from_value(json!({
                "name": "Pitch", "uri": uri, "ports": [port(0, "enabled"), port(index, "mix"),
                    port(index + 1, "keep_tone"), port(index + 2, "glide")]
            }))
            .unwrap();
            let mut saved: Lv2Instance = serde_json::from_value(json!({
                "id": "fx", "pluginUri": uri, "controls": {"enabled": 1},
                "assets": [], "requiredFeatures": []
            }))
            .unwrap();
            assert_eq!(
                control_values(&saved, &info).unwrap(),
                [(0, 1.0), (index, 1.0), (index + 1, 0.0), (index + 2, 0.0)]
            );
            saved.controls.insert("mix".into(), 0.25);
            assert_eq!(control_values(&saved, &info).unwrap()[1], (index, 0.25));
            saved.controls.remove("enabled");
            assert!(control_values(&saved, &info).is_err());
            saved.controls = [("enabled".into(), 1.0)].into();
            info.uri = "urn:other".into();
            saved.plugin_uri.clone_from(&info.uri);
            assert!(control_values(&saved, &info).is_err());
        }
    }
}
