// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Portable document declarations. Parsing does not authorize a backend, execute a
//! plugin, resolve resource files, or change the playing rig.
//! @see docs/presets/format.md
mod scenes;
pub use scenes::{
    MAX_SCENE_BYPASS, MAX_SCENE_CONTROLS, SCENES_BYPASS_EXTENSION, SCENES_CONTROLS_EXTENSION,
    SCENES_EXTENSION, SCENES_INNER_BYPASS_EXTENSION, SCENES_NATIVE_EXTENSION, Scene, SceneBypass,
    SceneControl, SceneGain, SceneNativeBypass, SceneNativeBypassKey, SceneNativeControl, Scenes,
    UNSUPPORTED_SCENES,
};
pub mod optimise;
mod processing;
pub use processing::{InstanceProcessing, PROCESSING_EXTENSION, RigProcessing};
mod sleep;
pub use sleep::{
    MAX_SLEEP_BRANCHES, RigSleepPlan, SLEEP_BRANCHES_EXTENSION, SleepBranch, SleepBranches,
    SleepSendBoundary,
};
mod stomp;
mod strict;
pub use stomp::{MAX_STOMP_GROUPS, STOMP_GROUPS_EXTENSION, StompGroup};
#[cfg(test)]
mod tests;
mod validation;

use crate::{Error, Result};
use schemars::JsonSchema;
use serde::{Deserialize, Deserializer, Serialize};
use serde_json::{Map, Value};
use std::collections::BTreeMap;

pub const MAX_MANIFEST_BYTES: usize = 1024 * 1024;
pub const MAX_RESOURCE_BYTES: u64 = 256 * 1024 * 1024;
pub const MAX_BUNDLE_BYTES: u64 = 1024 * 1024 * 1024;

// JSON Schema integers include 1.0 and 1e0. Accept exact non-negative integer
// numbers, never strings or truncation; all format-1 numeric bounds are < 2^53.
fn integer<'de, D: Deserializer<'de>, T: TryFrom<u64>>(d: D) -> std::result::Result<T, D::Error> {
    use serde::de::Error;
    let number = serde_json::Number::deserialize(d)?;
    let value = number
        .as_u64()
        .or_else(|| {
            number
                .as_f64()
                .filter(|v| v.fract() == 0.0 && (0.0..=9007199254740991.0).contains(v))
                .map(|v| v as u64)
        })
        .ok_or_else(|| D::Error::custom("Expected unsigned integer"))?;
    T::try_from(value).map_err(|_| D::Error::custom("Integer out of range"))
}

// A missing optional field is permitted; an explicit null is not in the schema.
fn optional<'de, D: Deserializer<'de>, T: Deserialize<'de>>(
    d: D,
) -> std::result::Result<Option<T>, D::Error> {
    T::deserialize(d).map(Some)
}
fn host<'de, D: Deserializer<'de>>(d: D) -> std::result::Result<Option<Host>, D::Error> {
    Option::<Host>::deserialize(d)
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[schemars(rename = "PortableManifest")]
pub struct Manifest {
    pub format: String,
    #[serde(deserialize_with = "integer")]
    pub format_version: u32,
    pub id: String,
    pub name: String,
    pub tone3000: NativeInstances,
    // deserialize_with makes the nullable field required, unlike a bare Option.
    #[serde(deserialize_with = "host")]
    pub oxidal: Option<Host>,
    pub resources: Vec<Resource>,
    pub extensions: BTreeMap<String, Map<String, Value>>,
    pub required_extensions: Vec<String>,
}
impl Manifest {
    /// Strict JSON, shape and document semantics only. Resources and runtime
    /// capabilities must be verified separately before DSP preparation.
    pub fn parse(bytes: &[u8]) -> Result<Self> {
        let result = Self::parse_shape(bytes)?;
        result.validate()?;
        Ok(result)
    }
    fn parse_shape(bytes: &[u8]) -> Result<Self> {
        if bytes.len() > MAX_MANIFEST_BYTES {
            return Err(Error::Invalid("Preset manifest exceeds 1 MiB"));
        }
        let value = strict::parse(bytes)?;
        let result: Self = serde_json::from_value(value)
            .map_err(|_| Error::Invalid("Invalid preset manifest shape"))?;
        result.shape()?;
        Ok(result)
    }
    /// Recheck edited declarations before serialization. No backend is admitted.
    pub fn validate(&self) -> Result<()> {
        self.shape()?;
        self.semantics()?;
        self.scenes()?;
        self.stomp_groups()?;
        self.sleep_branches()?;
        self.native_settings()?;
        self.rig_processing()?;
        crate::LibraryOrigin::from_manifest(self)?;
        Ok(())
    }
    pub fn encode(&self) -> Result<Vec<u8>> {
        self.validate()?;
        let bytes = serde_json::to_vec(self)
            .map_err(|_| Error::Invalid("Cannot encode preset manifest"))?;
        if bytes.len() > MAX_MANIFEST_BYTES {
            return Err(Error::Invalid("Preset manifest exceeds 1 MiB"));
        }
        Ok(bytes)
    }
    /// Only explicitly implemented required extensions are admitted. Unknown
    /// optional metadata is preserved, never treated as a sonic capability.
    pub fn check_required_extensions(&self) -> Result<()> {
        if self.required_extensions.iter().any(|key| {
            key != SCENES_EXTENSION
                && key != SCENES_CONTROLS_EXTENSION
                && key != SCENES_BYPASS_EXTENSION
                && key != SCENES_NATIVE_EXTENSION
                && key != SCENES_INNER_BYPASS_EXTENSION
                && key != STOMP_GROUPS_EXTENSION
                && key != SLEEP_BRANCHES_EXTENSION
                && key != PROCESSING_EXTENSION
                && key != NATIVE_SETTINGS_EXTENSION
                && key != GAIN_EXTENSION
                && key != PATH_DELAYS_EXTENSION
        }) {
            return Err(Error::Invalid("Unsupported required preset extension"));
        }
        Ok(())
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(deny_unknown_fields)]
#[schemars(rename = "PortableNativeInstances")]
pub struct NativeInstances {
    pub instances: Vec<NativeInstance>,
}
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[schemars(rename = "PortableNativeInstance")]
pub struct NativeInstance {
    pub id: String,
    pub preset: String,
    pub profile: String,
    #[serde(
        default,
        deserialize_with = "optional",
        skip_serializing_if = "Option::is_none"
    )]
    pub origin: Option<Origin>,
    #[serde(
        default,
        deserialize_with = "optional",
        skip_serializing_if = "Option::is_none"
    )]
    pub processing_role: Option<ProcessingRole>,
    #[serde(
        default,
        deserialize_with = "optional",
        skip_serializing_if = "Option::is_none"
    )]
    pub partition: Option<NativePartition>,
}
impl NativeInstance {
    pub fn role(&self) -> ProcessingRole {
        self.processing_role.unwrap_or(ProcessingRole::Whole)
    }
}
/// Reproducible guarded derivation from the exact source preset, never imported
/// opaque JUCE bytes. Both roles share a pair/recipe; scalar overrides are local.
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(deny_unknown_fields)]
#[schemars(rename = "PortableNativePartition")]
pub struct NativePartition {
    #[serde(deserialize_with = "integer")]
    pub version: u32,
    pub pair: String,
    pub amp: String,
    pub cab: String,
    pub input: PartitionInput,
    /// Native chain multiplier for scene5 partitions. Missing means 1×.
    #[serde(
        default,
        deserialize_with = "optional",
        skip_serializing_if = "Option::is_none"
    )]
    pub oversampling: Option<u8>,
    pub controls: BTreeMap<String, f64>,
    #[serde(
        default,
        deserialize_with = "optional",
        skip_serializing_if = "Option::is_none"
    )]
    pub eq: Option<Vec<oxidal_audio::eq::BlockEqState>>,
}
#[derive(Debug, Clone, Copy, Serialize, Deserialize, JsonSchema, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
#[schemars(rename = "PortablePartitionInput")]
pub enum PartitionInput {
    Left,
    Right,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, JsonSchema, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
#[schemars(rename = "PortableProcessingRole")]
pub enum ProcessingRole {
    Whole,
    Amp,
    Cab,
}
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[schemars(rename = "PortableOrigin")]
pub struct Origin {
    pub resource: String,
    #[serde(
        default,
        deserialize_with = "optional",
        skip_serializing_if = "Option::is_none"
    )]
    pub source_preset_id: Option<String>,
}
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(deny_unknown_fields)]
#[schemars(rename = "PortableResource")]
pub struct Resource {
    pub id: String,
    pub path: String,
    pub kind: ResourceKind,
    pub sha256: String,
    #[serde(deserialize_with = "integer")]
    pub bytes: u64,
}
#[derive(Debug, Clone, Copy, Serialize, Deserialize, JsonSchema, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
#[schemars(rename = "PortableResourceKind")]
pub enum ResourceKind {
    Tone3000Preset,
    Tone3000Source,
    Lv2State,
    Lv2Asset,
}
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(deny_unknown_fields)]
#[schemars(rename = "PortableHost")]
pub struct Host {
    pub graph: Graph,
    pub lv2: Vec<Lv2Instance>,
    pub recall: Recall,
}
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(deny_unknown_fields)]
#[schemars(rename = "PortableRecall")]
pub struct Recall {
    pub tails: Tails,
}
#[derive(Debug, Clone, Copy, Serialize, Deserialize, JsonSchema, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
#[schemars(rename = "PortableTails")]
pub enum Tails {
    Cut,
    Preserve,
}
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[schemars(rename = "PortableLv2Instance")]
pub struct Lv2Instance {
    pub id: String,
    pub plugin_uri: String,
    pub controls: BTreeMap<String, f64>,
    #[serde(
        default,
        deserialize_with = "optional",
        skip_serializing_if = "Option::is_none"
    )]
    pub state: Option<String>,
    pub assets: Vec<String>,
    pub required_features: Vec<String>,
}
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(deny_unknown_fields)]
#[schemars(rename = "PortableGraph")]
pub struct Graph {
    pub nodes: Vec<Node>,
    pub edges: Vec<Edge>,
}
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[schemars(rename = "PortableNode")]
pub struct Node {
    pub id: String,
    pub kind: NodeKind,
    #[serde(deserialize_with = "integer")]
    pub audio_inputs: u8,
    #[serde(deserialize_with = "integer")]
    pub audio_outputs: u8,
    #[serde(
        default,
        deserialize_with = "optional",
        skip_serializing_if = "Option::is_none"
    )]
    pub instance: Option<String>,
    #[serde(
        default,
        deserialize_with = "optional",
        skip_serializing_if = "Option::is_none"
    )]
    pub bypassed: Option<bool>,
    #[serde(
        default,
        deserialize_with = "optional",
        skip_serializing_if = "Option::is_none"
    )]
    pub input_gains: Option<Vec<f64>>,
    /// Holds each input of a merge back, in milliseconds, so that two amps line
    /// up. Needs [`PATH_DELAYS_EXTENSION`]. See `docs/interface.md`.
    #[serde(
        default,
        deserialize_with = "optional",
        skip_serializing_if = "Option::is_none"
    )]
    pub input_delays: Option<Vec<f64>>,
}
#[derive(Debug, Clone, Copy, Serialize, Deserialize, JsonSchema, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
#[schemars(rename = "PortableNodeKind")]
pub enum NodeKind {
    Input,
    Output,
    Tone3000,
    Lv2,
    Split,
    Merge,
    Gain,
}
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
#[schemars(rename = "PortableEdge")]
pub struct Edge {
    pub from: Endpoint,
    pub to: Endpoint,
}
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq, Eq, PartialOrd, Ord)]
#[serde(deny_unknown_fields)]
#[schemars(rename = "PortableEndpoint")]
pub struct Endpoint {
    pub node: String,
    #[serde(deserialize_with = "integer")]
    pub port: u8,
}

pub const NATIVE_SETTINGS_EXTENSION: &str = "urn:oxidal:native-settings:1";
/// Explicit instance settings which the upstream tone preset intentionally omits.
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct NativeSettings {
    /// Initial size for adjustable NAM blocks. Omit to use the embedded sizes.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub nam_size: Option<f32>,
    pub input_mode: oxidal_audio::structure::InputMode,
    pub parameters: BTreeMap<String, f32>,
}
impl NativeSettings {
    pub const IDS: [&str; 7] = [
        "osEnabled",
        "osFactor",
        "pitchEnabled",
        "pitchWindow",
        "inputCalibrationLevel",
        "calibrateInput",
        "targetLoudness",
    ];
    pub fn valid(&self) -> bool {
        self.nam_size.is_none_or(|v| (0.0..=1.0).contains(&v))
            && self.parameters.len() == Self::IDS.len()
            && Self::IDS.iter().all(|id| {
                self.parameters.get(*id).is_some_and(|v| {
                    v.is_finite()
                        && (0.0..=1.0).contains(v)
                        && (!matches!(*id, "osEnabled" | "pitchEnabled" | "calibrateInput")
                            || *v == 0.0
                            || *v == 1.0)
                })
            })
    }
}
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct NativeSettingsExtension {
    pub instances: BTreeMap<String, NativeSettings>,
}
impl Manifest {
    /// Compatibility for factory v1's zero-filled capture settings. Saved bytes
    /// remain immutable; user-authored settings never enter this correction.
    /// @see docs/factory-collection.md
    pub fn needs_factory_gain_repair(&self) -> bool {
        let Some(author) = self.extensions.get("urn:oxidal:authoring") else {
            return false;
        };
        author.get("origin").and_then(Value::as_str) == Some("oxidal_example")
            && author.get("factory_version").and_then(Value::as_u64) == Some(1)
            && author
                .get("factory_recipe")
                .and_then(Value::as_str)
                .is_some()
            && self
                .native_settings()
                .ok()
                .flatten()
                .is_some_and(|settings| {
                    settings.instances.values().all(|s| {
                        s.parameters.get("targetLoudness") == Some(&0.0)
                            && s.parameters.get("pitchEnabled") == Some(&0.0)
                            && s.parameters.get("pitchWindow") == Some(&0.0)
                    })
                })
    }
    /// Effective capture settings for playing old factory recipes.
    /// @see docs/factory-collection.md
    pub fn playback_native_settings(&self) -> Result<Option<NativeSettingsExtension>> {
        let mut settings = self.native_settings()?;
        if self.needs_factory_gain_repair() {
            for instance in settings.iter_mut().flat_map(|s| s.instances.values_mut()) {
                for (id, value) in [
                    ("targetLoudness", 0.7),
                    ("calibrateInput", 0.0),
                    ("inputCalibrationLevel", 0.6),
                    ("pitchWindow", 1.0 / 3.0),
                ] {
                    instance.parameters.insert(id.into(), value);
                }
            }
        }
        Ok(settings)
    }
    /// Make this copy the player's own, with the sound that the source plays.
    /// Corrections for old factory sounds apply only while a preset is marked as
    /// one, so they are written into the copy before the mark changes.
    /// @see docs/factory-collection.md
    pub fn become_owned(&mut self) -> Result<()> {
        if let Some(scenes) = self.playback_scenes()?
            && self.scenes()?.as_ref() != Some(&scenes)
        {
            self.set_scenes(&scenes)?;
        }
        if self.needs_factory_gain_repair()
            && let Some(settings) = self.playback_native_settings()?
            && let Ok(Value::Object(settings)) = serde_json::to_value(settings)
        {
            self.extensions
                .insert(NATIVE_SETTINGS_EXTENSION.into(), settings);
        }
        let author = self
            .extensions
            .entry("urn:oxidal:authoring".into())
            .or_default();
        author.insert("origin".into(), Value::String("mine".into()));
        author.remove("draft");
        Ok(())
    }
    pub fn native_settings(&self) -> Result<Option<NativeSettingsExtension>> {
        let Some(extension) = self.extensions.get(NATIVE_SETTINGS_EXTENSION) else {
            return Ok(None);
        };
        let bad = || Error::Invalid("Invalid native instance settings");
        if !self
            .required_extensions
            .iter()
            .any(|id| id == NATIVE_SETTINGS_EXTENSION)
        {
            return Err(bad());
        }
        let settings: NativeSettingsExtension =
            serde_json::from_value(Value::Object(extension.clone())).map_err(|_| bad())?;
        if settings.instances.is_empty()
            || settings.instances.iter().any(|(id, settings)| {
                !settings.valid()
                    || !self
                        .tone3000
                        .instances
                        .iter()
                        .any(|n| n.id == *id && n.role() == ProcessingRole::Whole)
            })
        {
            return Err(bad());
        }
        Ok(Some(settings))
    }
}

/// Required support for explicit mono routing gains, including scene input gates.
pub const GAIN_EXTENSION: &str = "urn:oxidal:gain:1";
/// Required support for holding back a path of a split.
pub const PATH_DELAYS_EXTENSION: &str = "urn:oxidal:path-delays:1";
/// The longest a path can be held back, in milliseconds.
pub const MAX_PATH_DELAY_MS: f64 = 10.0;
