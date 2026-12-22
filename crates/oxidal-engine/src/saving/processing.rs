// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Keep a temporary override out of the underlying tone when saving another
//! edit. This operates only on the isolated export engine. @see docs/performance.md
use oxidal_presets::{
    Bundle,
    manifest::{NativeInstance, NativeSettings, RigProcessing},
};
use oxidal_tone3000::Engine;
use std::collections::BTreeMap;

fn sizes(engine: &mut Engine) -> Result<BTreeMap<String, f32>, String> {
    Ok(engine
        .block_controls()
        .map_err(|e| e.to_string())?
        .into_iter()
        .filter(|p| p.staged && p.parameter == "slimSize")
        .map(|p| (p.block_id, p.value as f32))
        .collect())
}

/// Load the unmodified payload only when the edited instance has an override.
/// Keep edits made with the individual controls as explicit exceptions.
pub(super) fn separate(
    original: &Bundle,
    native: &NativeInstance,
    processing: &mut RigProcessing,
    settings: &mut NativeSettings,
    engine: &mut Engine,
    rate: f64,
    frames: usize,
) -> Result<(), String> {
    let (size, factor, exceptions) = processing.resolve(&native.id, None);
    if size.is_none() && factor.is_none() && exceptions.is_none() {
        return Ok(());
    }
    let saved = original
        .manifest()
        .playback_native_settings()
        .map_err(|e| e.to_string())?;
    let saved = saved.as_ref().and_then(|s| s.instances.get(&native.id));
    let mut source = Engine::new(rate, frames).map_err(|e| e.to_string())?;
    let payload = original
        .manifest()
        .tone3000
        .instances
        .iter()
        .find(|n| n.id == native.id)
        .and_then(|n| original.resource(&n.preset))
        .ok_or("Missing original tone")?;
    source.load_preset(payload).map_err(|e| e.to_string())?;
    source.wait_ready().map_err(|e| e.to_string())?;
    let current = sizes(engine)?;
    let mut restore = BTreeMap::new();
    let mut changes = BTreeMap::new();
    let previous = sizes(&mut source)?;
    for (id, value) in &current {
        let Some(expected) = exceptions.and_then(|b| b.get(id)).copied().or(size) else {
            continue;
        };
        if (expected - value).abs() > 1e-5 {
            changes.insert(id.clone(), *value);
        }
        if let Some(baseline) = saved
            .and_then(|s| s.nam_size)
            .or_else(|| previous.get(id).copied())
        {
            restore.insert(id.clone(), baseline);
        }
    }
    if !restore.is_empty() {
        engine
            .prepare_block_sizes(None, Some(&restore))
            .map_err(|e| e.to_string())?;
    }
    let row = processing.instances.entry(native.id.clone()).or_default();
    row.blocks.retain(|id, _| current.contains_key(id));
    row.blocks.extend(changes);
    if let Some(factor) = factor {
        if settings.parameters["osEnabled"] != 1.0 {
            return Err(
                "Clear the rig oversampling override before saving oversampling switched off"
                    .into(),
            );
        }
        let active = settings.parameters["osFactor"];
        if (factor - active).abs() > 1e-5 {
            row.oversampling = Some(if active < 0.25 {
                2
            } else if active < 0.75 {
                4
            } else {
                8
            });
        }
        let catalog: Vec<oxidal_tone3000::protocol::Parameter> =
            serde_json::from_value(source.catalog().map_err(|e| e.to_string())?)
                .map_err(|e| e.to_string())?;
        for key in ["osFactor", "osEnabled"] {
            let value = saved
                .and_then(|s| s.parameters.get(key).copied())
                .or_else(|| {
                    catalog
                        .iter()
                        .find(|p| p.id == key)
                        .map(|p| p.normalized as f32)
                })
                .ok_or("Missing original oversampling setting")?;
            settings.parameters.insert(key.into(), value);
        }
    }
    if row.blocks.is_empty() && row.oversampling.is_none() {
        processing.instances.remove(&native.id);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use oxidal_presets::manifest::Manifest;
    use sha2::{Digest, Sha256};

    #[test]
    #[ignore = "requires the native qualification adapter and OXIDAL_TONE3000_TEST_MODEL"]
    fn saving_an_edit_keeps_the_original_size_and_rate() -> Result<(), Box<dyn std::error::Error>> {
        let mut loaded = Engine::new(48000.0, 128)?;
        let model = std::env::var("OXIDAL_TONE3000_TEST_MODEL")?;
        loaded.load_local_model(std::path::Path::new(&model))?;
        loaded.wait_ready()?;
        loaded.prepare_nam_size(1.0)?;
        let bytes = loaded.save_preset("Shared amp")?;
        let mut manifest = Manifest::parse(include_bytes!(
            "../../../../docs/presets/examples/mixed-delay.json"
        ))?;
        let native = &mut manifest.tone3000.instances[0];
        native.origin = None;
        let id = native.id.clone();
        let preset = native.preset.clone();
        manifest
            .resources
            .retain(|r| r.id != "sourceTone3000Preset");
        let mut files = BTreeMap::new();
        for r in &mut manifest.resources {
            let payload = if r.id == preset {
                bytes.clone()
            } else {
                b"{}".to_vec()
            };
            r.bytes = payload.len() as u64;
            r.sha256 = format!("{:x}", Sha256::digest(&payload));
            files.insert(r.id.clone(), payload);
        }
        let bundle = Bundle::from_parts(manifest.encode()?, files)?;
        let mut processing = RigProcessing {
            enabled: true,
            nam_size: Some(0.0),
            oversampling: Some(2),
            ..Default::default()
        };
        let mut active = Engine::new(48000.0, 128)?;
        active.load_preset(&bytes)?;
        active.wait_ready()?;
        active.prepare_nam_size(0.0)?;
        assert_eq!(
            sizes(&mut active)?.values().copied().collect::<Vec<_>>(),
            [0.0]
        );
        let mut settings = NativeSettings {
            nam_size: None,
            input_mode: oxidal_tone3000::InputMode::Stereo,
            parameters: BTreeMap::from([("osEnabled".into(), 1.0), ("osFactor".into(), 0.0)]),
        };
        separate(
            &bundle,
            &bundle.manifest().tone3000.instances[0],
            &mut processing,
            &mut settings,
            &mut active,
            48000.0,
            128,
        )?;
        assert_eq!(
            sizes(&mut active)?.values().copied().collect::<Vec<_>>(),
            [1.0]
        );
        assert_eq!(settings.parameters["osFactor"], 1.0);
        assert_eq!(processing.resolve(&id, None), (Some(0.0), Some(0.0), None));
        assert_eq!(bundle.resource(&preset).unwrap(), bytes);
        Ok(())
    }
}
