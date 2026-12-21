// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Native editor wire contract; only the optional worker executes native operations.
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Parameter {
    pub id: String,
    pub label: String,
    pub display: String,
    pub toggle: bool,
    pub minimum: f64,
    pub maximum: f64,
    pub interval: f64,
    pub default: f64,
    pub value: f64,
    pub normalized: f64,
    pub automatable: bool,
    pub tone: bool,
    pub machine_default: bool,
    /// Adapter qualification, separate from the native automation flag.
    #[serde(default)]
    pub writable: bool,
    #[serde(default)]
    pub staged: bool,
}
/// Native block readback, with a server-issued edit target. Values are normalized 0–1.
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct BlockControl {
    pub id: String,
    pub block_id: String,
    pub lane: String,
    pub name: String,
    pub parameter: String,
    pub value: f64,
    pub step: f64,
    pub staged: bool,
}
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Editing {
    pub owner: String,
    pub target: String,
}
pub use oxidal_audio::structure::{
    BlockLoad, ChainBlock, ChainLane, ChainLayout, MergeInfo, StructureEdit,
};
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct EditorSnapshot {
    pub session: String,
    pub revision: u32,
    pub loaded: Option<String>,
    pub source_sha256: Option<String>,
    pub dirty: bool,
    pub edit: Option<Editing>,
    pub parameters: Vec<Parameter>,
    pub block_controls: Vec<BlockControl>,
    #[serde(default)]
    pub layout: ChainLayout,
    pub owned: Vec<oxidal_presets::OwnedPreset>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub staged_preset: Option<oxidal_presets::Inspection>,
    pub state_captures: u32,
    pub live_audio: bool,
    pub can_undo: bool,
    pub can_redo: bool,
}
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum EditorAction {
    Load {
        id: String,
        owned: bool,
    },
    LoadResource {
        revision: String,
        resource: String,
    },
    LoadDraft {
        id: String,
    },
    Begin {
        owner: String,
        token: String,
        target: String,
    },
    Preview {
        owner: String,
        token: String,
        sequence: u32,
        value: f32,
    },
    Commit {
        owner: String,
        token: String,
        sequence: u32,
        value: f32,
    },
    Cancel {
        owner: String,
        token: String,
    },
    Save {
        name: String,
    },
    StageDraft {
        name: String,
    },
    RemoveBlock {
        block_id: String,
    },
    Structure {
        edit: StructureEdit,
    },
    Undo,
    Redo,
}
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct EditorCommand {
    pub session: String,
    pub expected_revision: u32,
    pub request_id: String,
    pub action: EditorAction,
}
#[derive(Debug, Serialize, Deserialize)]
#[serde(tag = "operation", rename_all = "snake_case", deny_unknown_fields)]
pub enum WorkerRequest {
    State,
    Command { command: EditorCommand },
}
#[derive(Debug, Serialize, Deserialize)]
#[serde(untagged)]
pub enum WorkerReply {
    State(Box<EditorSnapshot>),
    Error { error: String },
}
/// This initial slice exposes only controls whose behavior is exercised by native tests.
pub fn writable(id: &str) -> bool {
    live_writable(id)
        || matches!(
            id,
            "inputCalibrationLevel"
                | "osEnabled"
                | "osFactor"
                | "alignEnabled"
                | "alignOffset"
                | "alignWobble"
                | "alignWobbleEnabled"
                | "alignCrossover"
                | "alignCrossoverEnabled"
                | "alignDiffuseEnabled"
                | "chainPanLeft"
                | "chainPanRight"
                | "chainPanLinked"
                | "chainInvertLeft"
                | "chainInvertRight"
                | "pitchEnabled"
                | "pitchSemitones"
                | "pitchStep"
                | "pitchTonality"
                | "pitchWindow"
        )
}
pub fn staged(id: &str) -> bool {
    matches!(
        id,
        "osEnabled" | "osFactor" | "pitchEnabled" | "pitchWindow"
    )
}

/// Scalar controls without routing, model, calibration or latency changes.
/// Qualified separately from prepared structural transitions.
pub fn live_writable(id: &str) -> bool {
    matches!(
        id,
        "inputLevel"
            | "outputLevel"
            | "toneBass"
            | "toneMid"
            | "toneTreble"
            | "toneEqEnabled"
            | "gateEnabled"
            | "gateThreshold"
            | "gateRelease"
            | "gateHold"
            | "gateRange"
            | "outputBalance"
            | "spreadEnabled"
            | "spreadOffset"
            | "spreadWobble"
            | "spreadWobbleEnabled"
            | "spreadCrossover"
            | "spreadCrossoverEnabled"
            | "spreadDiffuseEnabled"
    ) || matches!(
        id,
        "alignEnabled"
            | "alignOffset"
            | "alignWobble"
            | "alignWobbleEnabled"
            | "alignCrossover"
            | "alignCrossoverEnabled"
            | "alignDiffuseEnabled"
            | "chainPanLeft"
            | "chainPanRight"
            | "chainPanLinked"
            | "chainInvertLeft"
            | "chainInvertRight"
            | "pitchMix"
            | "pitchSemitones"
            | "pitchStep"
            | "pitchTonality"
    )
}

/// Typed operations from the preserved PiPedal/TONE3000 stage bridge. Tokens
/// belong to the caller's confirmed gesture, never arbitrary native method names.
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum StageAction {
    Runtime,
    AutoBalance,
    AutoAlign,
    Cancel,
    MeasureOutput { seconds: f64 },
    LinkedPan { side: PanSide, value: f64 },
    ExclusiveSolo { side: SoloSide },
    BlockEdit { edit: BlockEdit },
}
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum PanSide {
    Left,
    Right,
}
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum SoloSide {
    Left,
    Right,
    None,
}
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum EditPhase {
    Preview,
    Commit,
}
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub enum BlockEdit {
    Param {
        phase: EditPhase,
        #[serde(rename = "blockId")]
        block_id: String,
        param: String,
        value: f64,
    },
    EqEnabled {
        phase: EditPhase,
        #[serde(rename = "blockId")]
        block_id: String,
        value: bool,
    },
    EqPre {
        phase: EditPhase,
        #[serde(rename = "blockId")]
        block_id: String,
        value: bool,
    },
    EqBand {
        phase: EditPhase,
        #[serde(rename = "blockId")]
        block_id: String,
        index: u8,
        band: EqBand,
    },
}
pub use oxidal_audio::eq::{BlockEqState, EqBand, EqState, EqType};
#[cfg(any(feature = "native", test))]
impl StageAction {
    pub(crate) fn encode(&self) -> Result<(u32, Vec<u8>), String> {
        use serde_json::json;
        let (command, payload) = match self {
            Self::Runtime => (1, None),
            Self::AutoBalance => (2, None),
            Self::AutoAlign => (3, None),
            Self::Cancel => (4, None),
            Self::MeasureOutput { seconds }
                if seconds.is_finite() && (1.0..=10.0).contains(seconds) =>
            {
                (5, Some(json!({"seconds": seconds})))
            }
            Self::LinkedPan { side, value } if value.is_finite() && (0.0..=1.0).contains(value) => {
                (6, Some(json!({"side":side,"value":value})))
            }
            Self::ExclusiveSolo { side } => (7, Some(json!({"side":side}))),
            Self::BlockEdit { edit } => {
                let valid = match edit {
                    BlockEdit::Param { param, value, .. } => {
                        value.is_finite()
                            && (0.0..=1.0).contains(value)
                            && match param.as_str() {
                                "enabled" | "normalize" => *value == 0.0 || *value == 1.0,
                                "inputGain" | "outputGain" | "mix" => true,
                                _ => false,
                            }
                    }
                    BlockEdit::EqBand { index, band, .. } => band.valid(usize::from(*index)),
                    _ => true,
                };
                let id = match edit {
                    BlockEdit::Param { block_id, .. }
                    | BlockEdit::EqEnabled { block_id, .. }
                    | BlockEdit::EqPre { block_id, .. }
                    | BlockEdit::EqBand { block_id, .. } => block_id,
                };
                if !valid || id.is_empty() || id.len() > 128 || id.chars().any(char::is_control) {
                    return Err("Invalid stage block edit".into());
                }
                (
                    8,
                    Some(serde_json::to_value(edit).map_err(|e| e.to_string())?),
                )
            }
            _ => return Err("Invalid stage operation value".into()),
        };
        Ok((
            command,
            match payload {
                Some(value) => serde_json::to_vec(&value).map_err(|e| e.to_string())?,
                None => vec![],
            },
        ))
    }
}

#[cfg(test)]
mod stage_tests {
    use super::*;
    #[test]
    fn stage_payloads_match_reference_and_reject_invalid_values() {
        let action = StageAction::BlockEdit {
            edit: BlockEdit::EqBand {
                phase: EditPhase::Preview,
                block_id: "block".into(),
                index: 1,
                band: EqBand {
                    kind: EqType::Bell,
                    freq_hz: 1000.0,
                    gain_db: 3.0,
                    q: 0.7,
                },
            },
        };
        let (command, bytes) = action.encode().unwrap();
        assert_eq!(command, 8);
        let value: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(value["kind"], "eqBand");
        assert_eq!(value["blockId"], "block");
        assert_eq!(value["band"]["freqHz"], 1000.0);
        assert!(
            StageAction::MeasureOutput { seconds: f64::NAN }
                .encode()
                .is_err()
        );
        assert!(
            StageAction::LinkedPan {
                side: PanSide::Left,
                value: 1.1
            }
            .encode()
            .is_err()
        );
        let mut invalid = value;
        invalid["index"] = serde_json::json!(0);
        let edit: BlockEdit = serde_json::from_value(invalid).unwrap();
        assert!(StageAction::BlockEdit { edit }.encode().is_err());
        assert_eq!(StageAction::Cancel.encode().unwrap(), (4, vec![]));
    }
}

/// Only the complete additive stereo deck may be absent in pre-deck recovery records.
/// Source-preset values remain authoritative for those newly exposed controls.
pub fn legacy_image_gap(missing: &[&str]) -> bool {
    const IMAGE: [&str; 8] = [
        "outputBalance",
        "spreadEnabled",
        "spreadOffset",
        "spreadWobble",
        "spreadWobbleEnabled",
        "spreadCrossover",
        "spreadCrossoverEnabled",
        "spreadDiffuseEnabled",
    ];
    const AUTHORING: [&str; 15] = [
        "alignEnabled",
        "alignOffset",
        "alignWobble",
        "alignWobbleEnabled",
        "alignCrossover",
        "alignCrossoverEnabled",
        "alignDiffuseEnabled",
        "chainPanLeft",
        "chainPanRight",
        "chainPanLinked",
        "chainInvertLeft",
        "chainInvertRight",
        "pitchSemitones",
        "pitchStep",
        "pitchTonality",
    ];
    const AMP: [&str; 3] = ["pitchSemitones", "pitchStep", "pitchTonality"];
    // Pre-mix snapshots inherit the preset's fully wet pitch default.
    let missing: Vec<_> = missing
        .iter()
        .copied()
        .filter(|id| *id != "pitchMix")
        .collect();
    let exact = |expected: &[&str]| {
        missing.len() == expected.len() && expected.iter().all(|id| missing.contains(id))
    };
    missing.is_empty()
        || exact(&IMAGE)
        || exact(&AUTHORING)
        || exact(&AMP)
        || missing.len() == IMAGE.len() + AUTHORING.len()
            && IMAGE
                .iter()
                .chain(&AUTHORING)
                .all(|id| missing.contains(id))
}

#[cfg(test)]
mod image_catalog_tests {
    #[test]
    fn only_a_complete_legacy_deck_gap_is_accepted() {
        use super::legacy_image_gap;
        let all = [
            "outputBalance",
            "spreadEnabled",
            "spreadOffset",
            "spreadWobble",
            "spreadWobbleEnabled",
            "spreadCrossover",
            "spreadCrossoverEnabled",
            "spreadDiffuseEnabled",
        ];
        assert!(legacy_image_gap(&[]));
        assert!(legacy_image_gap(&all));
        assert!(!legacy_image_gap(&all[..7]));
        let mut unknown = all;
        unknown[0] = "outputLevel";
        assert!(!legacy_image_gap(&unknown));
    }
}

/// The engine that runs A2 captures in the installed native adapter, and the
/// TONE3000 release it was built from. Read once per daemon start from the
/// native worker; no model is loaded to answer.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct CaptureEngine {
    /// `nam-a2-engine` (the fast A2 engine) or `core` (NeuralAmpModelerCore's own).
    pub a2_engine: String,
    /// The development comparison switch (`OXIDAL_A2_ENGINE=core`) is on.
    pub comparison: bool,
    /// The instruction set the fast engine uses here, such as `neon`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub instruction_set: Option<String>,
    /// TONE3000 release tag of the adapter source, such as `v0.0.14`.
    pub tone3000: String,
    pub tone3000_revision: String,
}
impl CaptureEngine {
    /// From the adapter's own report (`oxidal_t3k_engine_info`).
    pub fn from_native(report: &serde_json::Value) -> Option<Self> {
        let text = |key: &str| report.get(key)?.as_str().map(str::to_owned);
        let a2_engine = text("a2Engine").filter(|e| e == "nam-a2-engine" || e == "core")?;
        Some(Self {
            comparison: report.get("a2Comparison")?.as_bool()?,
            instruction_set: text("a2InstructionSet").filter(|s| !s.is_empty() && s.len() <= 32),
            tone3000: text("tone3000").filter(|s| !s.is_empty() && s.len() <= 32)?,
            tone3000_revision: text("tone3000Revision").filter(|s| s.len() == 40)?,
            a2_engine,
        })
    }
}

#[cfg(test)]
mod lane_agreement {
    #[test]
    fn capture_engine_reads_the_adapter_report_and_rejects_odd_values() {
        use super::CaptureEngine;
        let report = serde_json::json!({"a2Engine":"nam-a2-engine","a2Comparison":false,
            "a2InstructionSet":"neon","tone3000":"v0.0.14",
            "tone3000Revision":"39e00606870ef0532c8020a029fde9e1d922106f"});
        let engine = CaptureEngine::from_native(&report).unwrap();
        assert_eq!(engine.a2_engine, "nam-a2-engine");
        assert_eq!(engine.instruction_set.as_deref(), Some("neon"));
        let mut odd = report.clone();
        odd["a2Engine"] = "other".into();
        assert!(CaptureEngine::from_native(&odd).is_none());
        let mut core = report.clone();
        core["a2Engine"] = "core".into();
        core["a2InstructionSet"] = "".into();
        assert_eq!(
            CaptureEngine::from_native(&core).unwrap().instruction_set,
            None
        );
    }

    /// The preset reader and the native adapter name the same four lanes.
    #[test]
    fn preset_inspection_and_native_lanes_agree() {
        use oxidal_audio::structure::ChainLane;
        assert_eq!(
            ChainLane::SIGNAL_ORDER.map(ChainLane::tree_name),
            oxidal_presets::SNAPSHOT_LANES
        );
    }
}
