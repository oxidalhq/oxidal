// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Isolated export only: reconstruct confirmed scalar state, never serialize the
//! playing native instance. No audio device is opened by this path.
mod processing;
use crate::{Processor, Session, protocol::*};
use oxidal_lv2::World;
use oxidal_presets::{
    Bundle, BundleStore, LibraryOrigin,
    manifest::{
        Manifest, Origin, Resource, ResourceKind, SCENES_INNER_BYPASS_EXTENSION,
        SCENES_NATIVE_EXTENSION, SceneBypass, SceneControl, SceneNativeControl,
    },
};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet};

fn make_owned(manifest: &mut Manifest, seed: &[u8], new_copy: bool) -> Result<(), String> {
    let source_origin = LibraryOrigin::from_manifest(manifest).map_err(|e| e.to_string())?;
    let authoring = manifest
        .extensions
        .entry("urn:oxidal:authoring".into())
        .or_default();
    authoring.remove("draft");
    if source_origin == LibraryOrigin::Mine && !new_copy {
        return Ok(());
    }
    let mut digest = Sha256::new();
    digest.update(manifest.id.as_bytes());
    digest.update(seed);
    let hash = digest.finalize();
    let mut bytes = [0; 16];
    bytes.copy_from_slice(&hash[..16]);
    bytes[6] = (bytes[6] & 0x0f) | 0x50;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    manifest.id = format!(
        "{:02x}{:02x}{:02x}{:02x}-{:02x}{:02x}-{:02x}{:02x}-{:02x}{:02x}-{:02x}{:02x}{:02x}{:02x}{:02x}{:02x}",
        bytes[0],
        bytes[1],
        bytes[2],
        bytes[3],
        bytes[4],
        bytes[5],
        bytes[6],
        bytes[7],
        bytes[8],
        bytes[9],
        bytes[10],
        bytes[11],
        bytes[12],
        bytes[13],
        bytes[14],
        bytes[15]
    );
    authoring.insert("origin".into(), serde_json::Value::String("mine".into()));
    Ok(())
}

pub fn save_revision(
    store: &BundleStore,
    world: &World,
    request: SaveRequest,
) -> Result<String, String> {
    save_with_assets(store, world, request, None, None, None)
}
pub fn save_revision_with_models(
    store: &BundleStore,
    world: &World,
    request: SaveRequest,
    root: &std::path::Path,
) -> Result<String, String> {
    save_with_assets(store, world, request, Some(root), None, None)
}
pub fn save_named_version(
    store: &BundleStore,
    world: &World,
    request: SaveRequest,
    root: &std::path::Path,
    target: oxidal_audio::lifecycle::VersionTarget,
) -> Result<String, String> {
    save_with_assets(store, world, request, Some(root), Some(target), None)
}
/// Exports the sounding recall into a separate Library preset, including when
/// the original already belongs to Mine. Repeating the same request is stable.
pub fn copy_playing(
    store: &BundleStore,
    world: &World,
    request: SaveRequest,
    root: &std::path::Path,
    copy_id: &str,
) -> Result<String, String> {
    if !valid_copy_id(copy_id) {
        return Err("Invalid new preset copy ID".into());
    }
    save_with_assets(store, world, request, Some(root), None, Some(copy_id))
}
fn save_with_assets(
    store: &BundleStore,
    world: &World,
    request: SaveRequest,
    model_root: Option<&std::path::Path>,
    target: Option<oxidal_audio::lifecycle::VersionTarget>,
    copy_id: Option<&str>,
) -> Result<String, String> {
    let input_hash = target
        .as_ref()
        .map(|_| serde_json::to_vec(&request).map(|bytes| format!("{:x}", Sha256::digest(bytes))))
        .transpose()
        .map_err(|e| e.to_string())?;
    request.settings.validate()?;
    if !oxidal_audio::lifecycle::valid_preset_name(&request.name)
        || request.recall.source_revision != request.settings.revision
    {
        return Err("Invalid save identity or name".into());
    }
    let original = store
        .read(&request.settings.revision)
        .map_err(|e| e.to_string())?;
    let rate = f64::from(request.settings.stream.input.sample_rate);
    let frames = request.settings.stream.input.period_frames as usize;
    let mut session = Session::new_from_recall(
        original.clone(),
        world,
        rate,
        frames,
        crate::ports::PreparationBudget::standalone(&original, BUFFER_BUDGET),
        model_root,
        Some(&request.recall),
    )?;
    let confirmed = session.snapshot();
    let mut manifest = original.manifest().clone();
    let mut processing = manifest.rig_processing().map_err(|e| e.to_string())?;
    manifest.name = request.name.clone();
    if let Some(enabled) = request.recall.sleep_enabled
        && let Some(extension) = manifest
            .extensions
            .get_mut(oxidal_presets::manifest::SLEEP_BRANCHES_EXTENSION)
    {
        extension.insert("enabled".into(), serde_json::Value::Bool(enabled));
    }
    for key in [SCENES_NATIVE_EXTENSION, SCENES_INNER_BYPASS_EXTENSION] {
        let Some(extension) = manifest.extensions.get_mut(key) else {
            continue;
        };
        if let Some(scene) = &confirmed.scene {
            extension.insert(
                "initial_scene".into(),
                serde_json::Value::String(scene.clone()),
            );
        } else {
            extension.remove("initial_scene");
        }
    }
    save_scene_changes(&mut manifest, &confirmed)?;
    let mut identity_seed = request.settings.revision.as_bytes().to_vec();
    identity_seed.extend(serde_json::to_vec(&request.recall).map_err(|e| e.to_string())?);
    if let Some(id) = copy_id {
        identity_seed.extend_from_slice(b"new-preset:");
        identity_seed.extend_from_slice(id.as_bytes());
    }
    make_owned(&mut manifest, &identity_seed, copy_id.is_some())?;
    let mut resources: BTreeMap<String, Vec<u8>> = manifest
        .resources
        .iter()
        .map(|r| {
            Ok((
                r.id.clone(),
                original.resource(&r.id).ok_or("Missing resource")?.to_vec(),
            ))
        })
        .collect::<Result<_, String>>()?;
    if !confirmed.models.is_empty() {
        let sources = crate::partition::model_sources(
            &original,
            &confirmed,
            model_root.ok_or("Model asset store is unavailable")?,
            frames,
            &request.name,
        )?;
        for (pair, bytes) in sources {
            let replacement = append(
                &mut manifest.resources,
                &mut resources,
                bytes,
                ResourceKind::Tone3000Preset,
            )?;
            let mut provenance: Option<String> = None;
            for native in &mut manifest.tone3000.instances {
                if native.partition.as_ref().is_none_or(|p| p.pair != pair) {
                    continue;
                }
                if native.origin.is_none() {
                    let resource = match &provenance {
                        Some(id) => id.clone(),
                        None => {
                            let bytes = original
                                .resource(&native.preset)
                                .ok_or("Missing partition provenance")?
                                .to_vec();
                            let id = append(
                                &mut manifest.resources,
                                &mut resources,
                                bytes,
                                ResourceKind::Tone3000Source,
                            )?;
                            provenance = Some(id.clone());
                            id
                        }
                    };
                    native.origin = Some(Origin {
                        resource,
                        source_preset_id: None,
                    });
                }
                native.preset = replacement.clone();
            }
        }
    }
    let host = manifest.oxidal.as_mut().ok_or("Missing host graph")?;
    for control in &confirmed.controls {
        match &control.target {
            Target::Native { .. } => (),
            Target::StompGroup { .. } => return Err("Stomp groups are not scalar controls".into()),
            Target::Lv2 { node, symbol } => {
                let node = host
                    .graph
                    .nodes
                    .iter()
                    .find(|n| &n.id == node)
                    .ok_or("Missing node")?;
                let plugin = host
                    .lv2
                    .iter_mut()
                    .find(|p| Some(&p.id) == node.instance.as_ref())
                    .ok_or("Missing plugin")?;
                *plugin.controls.get_mut(symbol).ok_or("Missing port")? = control.value;
            }
            Target::Bypass { node } => {
                host.graph
                    .nodes
                    .iter_mut()
                    .find(|n| &n.id == node)
                    .ok_or("Missing node")?
                    .bypassed = Some(control.value == 1.0)
            }
            Target::Merge { node, port } => {
                *host
                    .graph
                    .nodes
                    .iter_mut()
                    .find(|n| &n.id == node)
                    .and_then(|n| n.input_gains.as_mut())
                    .and_then(|g| g.get_mut(*port))
                    .ok_or("Missing merge")? = control.value
            }
        }
    }
    for native in &mut manifest.tone3000.instances {
        let node = host
            .graph
            .nodes
            .iter()
            .find(|n| n.instance.as_ref() == Some(&native.id))
            .ok_or("Missing native node")?;
        let changed = confirmed.controls.iter().any(|c| {
            matches!(&c.target,Target::Native{node:id,..} if id==&node.id)
                && session
                    .initial
                    .iter()
                    .any(|old| old.target == c.target && old.value != c.value)
        });
        let models_changed = confirmed
            .models
            .iter()
            .any(|m| m.node == node.id && !m.assignments.is_empty());
        let eq_changed = confirmed.eq.iter().find(|e| e.node == node.id)
            != session.initial_eq.iter().find(|e| e.node == node.id);
        let structure_changed = confirmed.working.iter().any(|w| w.node == node.id);
        if !changed && !eq_changed && !models_changed && !structure_changed {
            continue;
        } // Exact unchanged native bytes, including unknown fields.
        let Some(Processor::Native(engine)) = session.graph.processor_mut(&node.id) else {
            return Err("Missing native processor".into());
        };
        if native.partition.is_some() {
            // Preserve exact source bytes; standalone .t3kpreset serialization
            // would discard host roles and instance-only input/control allocation.
            crate::partition::capture(native, engine)?;
            continue;
        }
        let expected = engine.live_controls().map_err(|e| e.to_string())?;
        let owner = oxidal_tone3000::working::Authoring::for_source(
            std::path::Path::new("."),
            String::new(),
            None,
        );
        let status = owner.snapshot(engine)?;
        let mut instance_settings = oxidal_presets::manifest::NativeSettings {
            // An edited preset carries the current per-block sizes in its payload.
            // Reapplying a factory size would overwrite the player's choices.
            nam_size: None,
            input_mode: status.layout.input_mode,
            parameters: status
                .settings
                .iter()
                .filter(|p| {
                    oxidal_presets::manifest::NativeSettings::IDS.contains(&p.target.as_str())
                })
                .map(|p| (p.target.clone(), p.value))
                .collect(),
        };
        if !instance_settings.valid() {
            return Err("Cannot capture native instance settings".into());
        }
        processing::separate(
            &original,
            native,
            &mut processing,
            &mut instance_settings,
            engine,
            rate,
            frames,
        )?;
        let extension = manifest
            .extensions
            .entry(oxidal_presets::manifest::NATIVE_SETTINGS_EXTENSION.into())
            .or_default();
        let instances = extension
            .entry("instances")
            .or_insert_with(|| serde_json::json!({}))
            .as_object_mut()
            .ok_or("Invalid native settings extension")?;
        instances.insert(
            native.id.clone(),
            serde_json::to_value(&instance_settings).map_err(|e| e.to_string())?,
        );
        if !manifest
            .required_extensions
            .iter()
            .any(|e| e == oxidal_presets::manifest::NATIVE_SETTINGS_EXTENSION)
        {
            manifest
                .required_extensions
                .push(oxidal_presets::manifest::NATIVE_SETTINGS_EXTENSION.into());
        }
        let expected_eq = engine.eq_snapshot().map_err(|e| e.to_string())?;
        let expected_models =
            oxidal_tone3000::model_preparation::identities(engine).map_err(|e| e.to_string())?;
        let bytes = engine
            .save_preset(&request.name)
            .map_err(|e| e.to_string())?;
        let mut verify = oxidal_tone3000::Engine::new(rate, frames).map_err(|e| e.to_string())?;
        verify.load_preset(&bytes).map_err(|e| e.to_string())?;
        verify
            .set_input_mode(oxidal_tone3000::InputMode::Stereo)
            .map_err(|e| e.to_string())?;
        verify
            .set_input_mode(instance_settings.input_mode)
            .map_err(|e| e.to_string())?;
        for (id, value) in &instance_settings.parameters {
            verify
                .set_normalized(id, *value)
                .map_err(|e| e.to_string())?;
        }
        verify.wait_ready().map_err(|e| e.to_string())?;
        let actual = verify.live_controls().map_err(|e| e.to_string())?;
        if oxidal_tone3000::model_preparation::identities(&mut verify).map_err(|e| e.to_string())?
            != expected_models
        {
            return Err("Saved model identities differ".into());
        }
        if verify.eq_snapshot().map_err(|e| e.to_string())? != expected_eq {
            return Err("Native EQ did not survive fresh recall".into());
        }
        if actual.len() != expected.len()
            || expected.iter().any(|c| {
                !actual
                    .iter()
                    .any(|a| a.target == c.target && (a.value - c.value).abs() < 1e-5)
            })
        {
            return Err("Native saved controls did not survive fresh recall".into());
        }
        if native.origin.is_none() {
            let source = resources
                .get(&native.preset)
                .ok_or("Missing source")?
                .clone();
            let resource = append(
                &mut manifest.resources,
                &mut resources,
                source,
                ResourceKind::Tone3000Source,
            )?;
            native.origin = Some(Origin {
                resource,
                source_preset_id: None,
            });
        }
        native.preset = append(
            &mut manifest.resources,
            &mut resources,
            bytes,
            ResourceKind::Tone3000Preset,
        )?;
    }
    if processing.enabled {
        let serde_json::Value::Object(settings) =
            serde_json::to_value(&processing).map_err(|e| e.to_string())?
        else {
            return Err("Invalid rig processing settings".into());
        };
        manifest.extensions.insert(
            oxidal_presets::manifest::PROCESSING_EXTENSION.into(),
            settings,
        );
    }
    let mut captured_states = BTreeMap::new();
    for plugin in &host.lv2 {
        let Some(state_id) = &plugin.state else {
            continue;
        };
        let node = host
            .graph
            .nodes
            .iter()
            .find(|n| n.instance.as_ref() == Some(&plugin.id))
            .ok_or("Missing LV2 state node")?;
        let state = session.graph.lv2_state(&node.id, &plugin.id)?;
        let bytes = serde_json::to_vec(&state).map_err(|e| e.to_string())?;
        let resource = manifest
            .resources
            .iter_mut()
            .find(|r| &r.id == state_id)
            .ok_or("Missing state resource")?;
        resource.bytes = bytes.len() as u64;
        resource.sha256 = format!("{:x}", Sha256::digest(&bytes));
        resources.insert(state_id.clone(), bytes);
        captured_states.insert(plugin.id.clone(), (node.id.clone(), state));
    }
    let used: BTreeSet<_> = manifest
        .tone3000
        .instances
        .iter()
        .map(|n| n.preset.as_str())
        .collect();
    manifest
        .resources
        .retain(|r| r.kind != ResourceKind::Tone3000Preset || used.contains(r.id.as_str()));
    resources.retain(|id, _| manifest.resources.iter().any(|r| &r.id == id));
    let bundle = Bundle::from_parts(manifest.encode().map_err(|e| e.to_string())?, resources)
        .map_err(|e| e.to_string())?;
    // A saved partition must survive fresh derivation, not merely serialization.
    if bundle
        .manifest()
        .tone3000
        .instances
        .iter()
        .any(|n| n.partition.is_some())
        || bundle
            .manifest()
            .extensions
            .contains_key(SCENES_INNER_BYPASS_EXTENSION)
    {
        let mut fresh = Session::new(bundle.clone(), world, rate, frames, BUFFER_BUDGET)?;
        let reopened = fresh.snapshot();
        for node in &bundle.manifest().oxidal.as_ref().unwrap().graph.nodes {
            if let Some(Processor::Native(expected)) = session.graph.processor_mut(&node.id) {
                let Some(Processor::Native(actual)) = fresh.graph.processor_mut(&node.id) else {
                    return Err("Missing saved native node".into());
                };
                if oxidal_tone3000::model_preparation::identities(expected)
                    .map_err(|e| e.to_string())?
                    != oxidal_tone3000::model_preparation::identities(actual)
                        .map_err(|e| e.to_string())?
                {
                    return Err("Saved partition models did not survive fresh derivation".into());
                }
            }
        }
        if reopened.eq != confirmed.eq
            || reopened.controls.len() != confirmed.controls.len()
            || confirmed.controls.iter().any(|c| {
                !reopened.controls.iter().any(|actual| {
                    actual.target == c.target && (actual.value - c.value).abs() < 1e-5
                })
            })
        {
            return Err("Saved partition controls did not survive fresh recall".into());
        }
    }
    if !captured_states.is_empty() {
        let mut reopened = Session::new(bundle.clone(), world, rate, frames, BUFFER_BUDGET)?;
        for (instance, (node, expected)) in captured_states {
            if reopened.graph.lv2_state(&node, &instance)? != expected {
                return Err("Saved LV2 state did not survive fresh recall".into());
            }
        }
    }
    if let Some(target) = target {
        let root = model_root.ok_or("Missing version store")?;
        if LibraryOrigin::from_manifest(original.manifest()).map_err(|e| e.to_string())?
            != LibraryOrigin::Mine
        {
            return Err("Choose an owned rig version".into());
        }
        // A second save in one session replaces the version that the first one
        // made, while the rig still plays from the version it started with.
        let earlier = target.expected_content.clone();
        if earlier != request.settings.revision
            && store.manifest(&earlier).map_err(|e| e.to_string())?.id != original.manifest().id
        {
            return Err("The selected version belongs to another preset".into());
        }
        let revision = bundle.revision().to_owned();
        let kind = oxidal_presets::LibraryKind::Rig;
        let version = target.version.clone();
        let result = oxidal_presets::CatalogStore::publish_export(
            root,
            kind,
            &earlier,
            target,
            &revision,
            input_hash.as_deref(),
            || {
                store.save(&bundle)?;
                let source = oxidal_presets::LibraryReference {
                    kind,
                    id: earlier.clone(),
                };
                let dest = oxidal_presets::LibraryReference {
                    kind,
                    id: revision.clone(),
                };
                oxidal_presets::MidiMapStore::new(root.into())
                    .follow_rig(&manifest, &source, &dest, true)?;
                oxidal_presets::DetailsStore::new(root.into()).inherit(dest, source)
            },
        )
        .map_err(|e| e.to_string())?;
        return result
            .content(&version)
            .map(str::to_owned)
            .map_err(|e| e.to_string());
    }
    if let Some(root) = model_root {
        use oxidal_presets::{DetailsStore, LibraryKind, LibraryReference};
        DetailsStore::new(root.into())
            .inherit(
                LibraryReference {
                    kind: LibraryKind::Rig,
                    id: bundle.revision().into(),
                },
                LibraryReference {
                    kind: LibraryKind::Rig,
                    id: request.settings.revision.clone(),
                },
            )
            .map_err(|e| e.to_string())?;
    }
    store.save(&bundle).map_err(|e| e.to_string())
}
/// Writes the changes that belong to some of the scenes into every scene, so
/// each one opens as it sounded.
fn save_scene_changes(manifest: &mut Manifest, confirmed: &Snapshot) -> Result<(), String> {
    if confirmed.scene_knobs.is_empty() {
        return Ok(());
    }
    let missing = "Missing scene for an unsaved change";
    let mut scenes = manifest
        .scenes()
        .map_err(|e| e.to_string())?
        .ok_or(missing)?;
    for knob in &confirmed.scene_knobs {
        for scene in &mut scenes.scenes {
            let value = knob
                .values
                .iter()
                .find(|v| v.scene == scene.id)
                .ok_or(missing)?
                .value;
            match &knob.target {
                Target::Lv2 { node, symbol } => {
                    let row = scene
                        .controls
                        .iter_mut()
                        .find(|c| &c.node == node && &c.symbol == symbol);
                    if let Some(row) = row {
                        row.value = value;
                    } else {
                        scene.controls.push(SceneControl {
                            node: node.clone(),
                            symbol: symbol.clone(),
                            value,
                        });
                    }
                }
                Target::Native { node, parameter } => {
                    let row = scene
                        .native_controls
                        .iter_mut()
                        .find(|c| &c.node == node && &c.parameter == parameter);
                    if let Some(row) = row {
                        row.value = value;
                    } else {
                        scene.native_controls.push(SceneNativeControl {
                            node: node.clone(),
                            parameter: parameter.clone(),
                            value,
                        });
                    }
                }
                Target::Bypass { node } => {
                    let value = value == 1.0;
                    if let Some(row) = scene.bypass.iter_mut().find(|b| &b.node == node) {
                        row.value = value;
                    } else {
                        scene.bypass.push(SceneBypass {
                            node: node.clone(),
                            value,
                        });
                    }
                }
                Target::Merge { .. } | Target::StompGroup { .. } => {
                    return Err("This change cannot belong to one scene".into());
                }
            }
        }
    }
    if scenes.scenes.iter().any(|s| !s.native_controls.is_empty()) {
        scenes.initial_scene.clone_from(&confirmed.scene);
    }
    manifest.set_scenes(&scenes).map_err(|e| e.to_string())
}
fn append(
    declarations: &mut Vec<Resource>,
    resources: &mut BTreeMap<String, Vec<u8>>,
    bytes: Vec<u8>,
    kind: ResourceKind,
) -> Result<String, String> {
    let hash = oxidal_presets::inspect(&bytes)
        .map_err(|e| e.to_string())?
        .sha256;
    // Allocate a fresh path rather than overwrite shared current or source assets.
    let (id, path) = (0usize..)
        .map(|i| (format!("saved_{i}"), format!("saved-{i}.t3kpreset")))
        .find(|(id, path)| {
            !resources.contains_key(id)
                && !declarations.iter().any(|r| {
                    r.path.eq_ignore_ascii_case(path)
                        || r.path.to_ascii_lowercase().starts_with(&format!("{path}/"))
                })
        })
        .ok_or("Resource names exhausted")?;
    declarations.push(Resource {
        id: id.clone(),
        path,
        kind,
        bytes: bytes.len() as u64,
        sha256: hash,
    });
    resources.insert(id.clone(), bytes);
    Ok(id)
}

/// Prepare one whole-native instance away from the playing graph. Its receipt is
/// admitted only by constructing a fresh graph (including latency compensation).
pub fn prepare_native_edit(
    store: &BundleStore,
    world: &World,
    request: PrepareNativeEdit,
    root: &std::path::Path,
) -> Result<Recall, String> {
    request.settings.validate()?;
    if request.settings.recall.is_none() {
        return Err("Missing confirmed rig state".into());
    }
    let mut resident = crate::ResidentSet::new_with_models(
        store,
        world,
        &request.settings,
        BUFFER_BUDGET,
        Some(root),
    )?;
    let session = resident.active_mut();
    let recall = session.prepare_native_edit(&request.node, request.operation, root)?;
    drop(resident);
    let mut settings = request.settings;
    settings.recall = Some(recall.clone());
    // Rebuild every resident, including authored graph latency and warm
    // storage. Nothing has acquired PCM and no edit is confirmed yet.
    crate::ResidentSet::new_with_models(store, world, &settings, BUFFER_BUDGET, Some(root))?;
    Ok(recall)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn immutable_origin_becomes_a_distinct_mine_identity() {
        let mut value: serde_json::Value =
            serde_json::from_str(include_str!("../../../docs/presets/examples/lv2-only.json"))
                .unwrap();
        value["extensions"]["urn:oxidal:authoring"] =
            serde_json::json!({"origin":"oxidal_example", "draft":true});
        let mut manifest = Manifest::parse(&serde_json::to_vec(&value).unwrap()).unwrap();
        let source_id = manifest.id.clone();
        make_owned(&mut manifest, b"confirmed sound", false).unwrap();
        assert_ne!(manifest.id, source_id);
        assert_eq!(
            LibraryOrigin::from_manifest(&manifest).unwrap(),
            LibraryOrigin::Mine
        );
        assert!(
            manifest.extensions["urn:oxidal:authoring"]
                .get("draft")
                .is_none()
        );

        let mine_id = manifest.id.clone();
        make_owned(&mut manifest, b"later edit", false).unwrap();
        assert_eq!(manifest.id, mine_id);
    }
}
