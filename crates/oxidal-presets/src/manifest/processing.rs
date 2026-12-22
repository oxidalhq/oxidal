// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Reversible processing choices. @see docs/performance.md
use super::{Manifest, ProcessingRole};
use crate::{Error, Result};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

pub const PROCESSING_EXTENSION: &str = "urn:oxidal:processing:1";

#[derive(Debug, Clone, Default, PartialEq, Deserialize, Serialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct RigProcessing {
    pub enabled: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub nam_size: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub oversampling: Option<u8>,
    /// A preference only. Playback must always use the negotiated stream.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub target_frames: Option<u16>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub instances: BTreeMap<String, InstanceProcessing>,
}

#[derive(Debug, Clone, Default, PartialEq, Deserialize, Serialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct InstanceProcessing {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub oversampling: Option<u8>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub blocks: BTreeMap<String, f32>,
}

impl Manifest {
    pub fn rig_processing(&self) -> Result<RigProcessing> {
        let Some(value) = self.extensions.get(PROCESSING_EXTENSION) else {
            return Ok(RigProcessing::default());
        };
        let bad = || Error::Invalid("Invalid rig processing settings");
        let settings: RigProcessing =
            serde_json::from_value(serde_json::Value::Object(value.clone())).map_err(|_| bad())?;
        let rate = |factor: Option<u8>| matches!(factor, None | Some(2 | 4 | 8));
        let valid = |size: f32| (0.0..=1.0).contains(&size);
        if !self
            .required_extensions
            .iter()
            .any(|v| v == PROCESSING_EXTENSION)
            || !rate(settings.oversampling)
            || !settings.nam_size.is_none_or(valid)
            || !settings
                .target_frames
                .is_none_or(|v| (16..=2048).contains(&v))
            || settings.instances.iter().any(|(id, instance)| {
                !self.tone3000.instances.iter().any(|i| {
                    &i.id == id && i.role() == ProcessingRole::Whole && i.partition.is_none()
                }) || !rate(instance.oversampling)
                    || instance.blocks.iter().any(|(id, v)| {
                        id.is_empty()
                            || id.len() > 128
                            || id.chars().any(char::is_control)
                            || !valid(*v)
                    })
            })
        {
            return Err(bad());
        }
        Ok(settings)
    }
}

impl RigProcessing {
    /// Resolve only the choices that override the loaded settings. The engine
    /// keeps its normal source and device defaults for everything else.
    pub fn resolve(
        &self,
        id: &str,
        saved_size: Option<f32>,
    ) -> (Option<f32>, Option<f32>, Option<&BTreeMap<String, f32>>) {
        if !self.enabled {
            return (saved_size, None, None);
        }
        let row = self.instances.get(id);
        let factor =
            row.and_then(|r| r.oversampling)
                .or(self.oversampling)
                .map(|rate| match rate {
                    2 => 0.0,
                    4 => 0.5,
                    _ => 1.0,
                });
        (
            self.nam_size.or(saved_size),
            factor,
            row.map(|r| &r.blocks).filter(|blocks| !blocks.is_empty()),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn overrides_are_scoped_and_reversible() {
        let mut doc: serde_json::Value = serde_json::from_str(include_str!(
            "../../../../docs/presets/examples/mixed-delay.json"
        ))
        .unwrap();
        let id = doc["tone3000"]["instances"][0]["id"]
            .as_str()
            .unwrap()
            .to_owned();
        doc["extensions"][PROCESSING_EXTENSION] = json!({"enabled":true,"target_frames":64,"nam_size":0,"oversampling":2,"instances":{id.clone():{"oversampling":4,"blocks":{"drive":1}}}});
        let parse = |v: &serde_json::Value| Manifest::parse(&serde_json::to_vec(v).unwrap());
        assert!(parse(&doc).is_err());
        doc["requiredExtensions"]
            .as_array_mut()
            .unwrap()
            .push(json!(PROCESSING_EXTENSION));
        let manifest = parse(&doc).unwrap();
        manifest.check_required_extensions().unwrap();
        let mut choice = manifest.rig_processing().unwrap();
        let (size, os, blocks) = choice.resolve(&id, Some(1.0));
        assert_eq!((size, os), (Some(0.0), Some(0.5)));
        assert_eq!(blocks.unwrap()["drive"], 1.0);
        assert_eq!(
            choice.resolve("another", None),
            (Some(0.0), Some(0.0), None)
        );
        choice.enabled = false;
        assert_eq!(choice.resolve(&id, Some(1.0)), (Some(1.0), None, None));
        assert_eq!(choice.resolve(&id, None), (None, None, None));
        for (key, value) in [
            ("nam_size", json!(-1)),
            ("oversampling", json!(3)),
            ("instances", json!({"unknown":{}})),
            ("target_frames", json!(0)),
            ("instances", json!({id.clone():{"blocks":{"drive":2}}})),
        ] {
            let mut bad = doc.clone();
            bad["extensions"][PROCESSING_EXTENSION][key] = value;
            assert!(parse(&bad).is_err());
        }
    }
}
