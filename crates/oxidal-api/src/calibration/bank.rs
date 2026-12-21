// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Level matching for the exact stereo wrapper saved by Create and add.
//! @see docs/audio.md#even-out
use super::{Measured, Store, measurement_content};
use crate::rig_library::ResourceSource;
use oxidal_presets::manifest::{Manifest, NodeKind, ProcessingRole, ResourceKind};
use std::collections::BTreeMap;

// A matching title or embedded file alone says nothing about output gain.
// Require two direct, unaltered channels through the entire native preset.
fn unchanged_chain(manifest: &Manifest) -> Option<(&str, &str)> {
    let [resource] = manifest.resources.as_slice() else {
        return None;
    };
    let [native] = manifest.tone3000.instances.as_slice() else {
        return None;
    };
    let host = manifest.oxidal.as_ref()?;
    let [input, block, output] = host.graph.nodes.as_slice() else {
        return None;
    };
    if resource.kind != ResourceKind::Tone3000Preset
        || native.preset != resource.id
        || native.role() != ProcessingRole::Whole
        || native.partition.is_some()
        || native.profile != oxidal_engine::native_profile_id().ok()?
        || !host.lv2.is_empty()
        || manifest
            .extensions
            .keys()
            .any(|k| k != "urn:oxidal:authoring")
        || manifest
            .extensions
            .get("urn:oxidal:authoring")
            .is_some_and(|a| a.get("draft").and_then(|v| v.as_bool()) == Some(true))
        || input.kind != NodeKind::Input
        || output.kind != NodeKind::Output
        || block.kind != NodeKind::Tone3000
        || block.instance.as_ref() != Some(&native.id)
        || host
            .graph
            .nodes
            .iter()
            .any(|n| n.bypassed == Some(true) || n.input_gains.is_some())
        || host.graph.edges.len() != 4
    {
        return None;
    }
    for (from, to) in [(input, block), (block, output)] {
        if from.audio_outputs != 2 || to.audio_inputs != 2 {
            return None;
        }
        for channel in 0..2 {
            if !host.graph.edges.iter().any(|edge| {
                edge.from.node == from.id
                    && edge.to.node == to.id
                    && edge.from.port == channel
                    && edge.to.port == channel
            }) {
                return None;
            }
        }
    }
    Some((&resource.id, &resource.sha256))
}

impl Store {
    pub(crate) fn seed_chain(
        &self,
        manifest: &Manifest,
        sources: &BTreeMap<String, ResourceSource>,
        revision: &str,
        mono: bool,
    ) -> Result<(), String> {
        let Some((id, sha)) = unchanged_chain(manifest) else {
            return Ok(());
        };
        let key = match sources.get(id) {
            Some(ResourceSource::Original { preset }) if preset == sha => {
                crate::boosts::key_tone3000(preset, false)
            }
            Some(ResourceSource::Owned { preset }) => crate::boosts::key_tone3000(preset, true),
            _ => return Ok(()),
        };
        let mut data = self.current();
        let Some(source) = data.measured.get(&key) else {
            return Ok(());
        };
        let dest = format!("scenes:{}", manifest.id);
        if data.measured.contains_key(&dest)
            || source.content != measurement_content(sha, mono)
            || source.lufs <= -70.0
        {
            return Ok(());
        }
        data.measured.insert(
            dest,
            Measured {
                name: manifest.name.clone(),
                content: measurement_content(revision, mono),
                lufs: source.lufs,
            },
        );
        self.save(data)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::calibration::{Item, Target, select_bank};
    use serde_json::json;

    #[test]
    fn bank_selection_keeps_all_scenes_and_refuses_stale_members() {
        let item = |revision: &str, scene: Option<&str>| Item {
            opening: scene.is_none(),
            key: revision.into(),
            name: "Mesa".into(),
            content: revision.into(),
            target: Target::Scene {
                revision: revision.into(),
                scene: scene.map(String::from),
            },
        };
        let mut items = vec![item("a", None), item("a", Some("solo")), item("b", None)];
        let a = ["a".into()];
        assert!(select_bank(&mut items, &[], &a).is_err());
        assert!(select_bank(&mut items, &["b".into()], &a).is_err());
        select_bank(&mut items, &a, &a).unwrap();
        assert_eq!(items.len(), 2);
        assert!(select_bank(&mut items, &["b".into()], &["b".into()]).is_err());
    }

    #[test]
    fn copy_requires_exact_file_mode_and_unchanged_stereo_routing() {
        let hash = "a".repeat(64);
        let mut manifest:Manifest=serde_json::from_value(json!({
          "format":"oxidal.preset","formatVersion":1,"id":"copy","name":"Mesa",
          "tone3000":{"instances":[{"id":"amp","preset":"file","profile":oxidal_engine::native_profile_id().unwrap()}]},
          "resources":[{"id":"file","kind":"tone3000-preset","path":"tone3000/a.t3kpreset","sha256":hash,"bytes":100}],
          "extensions":{},"requiredExtensions":[],
          "oxidal":{"graph":{"nodes":[
              {"id":"in","kind":"input","audioInputs":0,"audioOutputs":2},
              {"id":"amp","instance":"amp","kind":"tone3000","audioInputs":2,"audioOutputs":2},
              {"id":"out","kind":"output","audioInputs":2,"audioOutputs":0}],
              "edges":[{"from":{"node":"in","port":0},"to":{"node":"amp","port":0}},
              {"from":{"node":"in","port":1},"to":{"node":"amp","port":1}},
              {"from":{"node":"amp","port":0},"to":{"node":"out","port":0}},
              {"from":{"node":"amp","port":1},"to":{"node":"out","port":1}}]},
              "lv2":[],"recall":{"tails":"cut"}}
        })).unwrap();
        let path = std::env::temp_dir().join(format!("oxidal-bank-{}.json", std::process::id()));
        let store = Store::load(path.clone());
        let key = crate::boosts::key_tone3000(&hash, false);
        let mut c = super::super::Calibration::default();
        c.measured.insert(
            key,
            Measured {
                content: measurement_content(&hash, true),
                name: "Mesa".into(),
                lufs: -19.61,
            },
        );
        store.save(c).unwrap();
        let sources = [("file".into(), ResourceSource::Original { preset: hash })].into();
        store.seed_chain(&manifest, &sources, "new", false).unwrap();
        assert_eq!(store.current().measured.len(), 1);
        store.seed_chain(&manifest, &sources, "new", true).unwrap();
        let keys = ["scenes:copy".into()];
        assert_eq!(store.current().total(&keys, Some("new")), -5.5);
        assert_eq!(store.current().total(&keys, Some("edit")), 0.0);
        manifest.oxidal.as_mut().unwrap().graph.edges[0].to.port = 1;
        assert!(unchanged_chain(&manifest).is_none());
        std::fs::remove_file(path).unwrap();
    }
}
