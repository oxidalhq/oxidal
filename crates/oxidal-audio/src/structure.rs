// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Shared native authoring contract; no native library dependency.
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
#[repr(i32)]
pub enum InputMode {
    #[default]
    Stereo = 0,
    Left = 1,
    Right = 2,
    #[serde(rename = "dual")]
    DualMono = 3,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct ModelVariant {
    pub id: u32,
    pub name: String,
}
/// Where a block's model is: still loading, ready to play, or could not be
/// loaded. Insertion tiles have none.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum BlockLoad {
    Loading,
    Ready,
    Failed,
}
/// Exact native lane order, including insertion tiles. No provider credentials or model paths.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct ChainBlock {
    pub id: String,
    pub insert: bool,
    /// The engine's own load state for this block, so a tile can say so.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub load: Option<BlockLoad>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tone_id: Option<u64>,
    /// Upstream IR playback mode, including the reason stereo is unavailable.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ir_image: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub variants: Vec<ModelVariant>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub active_model: Option<u32>,
    /// The TONE3000 model this block plays, so the editor can name it among
    /// the tone's models. Absent for files added on this unit.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub model_id: Option<u64>,
    /// The input level the capture was recorded at, in dBu for a full-scale
    /// signal. Absent when its file does not say; never estimated.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub input_dbu: Option<f64>,
}
/// A native rig in signal order: blocks before the split (`head`), the Left
/// and Right chains, and blocks after the merge (`tail`). `head` and `tail`
/// are empty unless TONE3000 routing makes them live; older layouts without
/// them read back unchanged.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct ChainLayout {
    pub stereo: bool,
    #[serde(default)]
    pub input_mode: InputMode,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub head: Vec<ChainBlock>,
    pub left: Vec<ChainBlock>,
    pub right: Vec<ChainBlock>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub tail: Vec<ChainBlock>,
    /// Present when the two chains merge before the `tail` blocks.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub merge: Option<MergeInfo>,
    /// Spread runs before the chain (each side through its own amp voice).
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub spread_pre: bool,
}
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct MergeInfo {
    /// The chains are summed to one signal at the merge (a NAM after the
    /// merge, or a mono rig) instead of kept on a stereo bus.
    pub mono: bool,
}
impl ChainLayout {
    /// Every block in signal order with its lane.
    pub fn lanes(&self) -> [(ChainLane, &[ChainBlock]); 4] {
        [
            (ChainLane::Head, &self.head),
            (ChainLane::Left, &self.left),
            (ChainLane::Right, &self.right),
            (ChainLane::Tail, &self.tail),
        ]
    }
}
/// A native lane. Oxidal's codes are its own and never upstream's lane
/// index: 0 Left and 1 Right keep the meaning they had before TONE3000
/// 0.0.14 in stored working state and history; the shared lanes are new.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum ChainLane {
    Left,
    Right,
    Head,
    Tail,
}
impl ChainLane {
    /// Order in which audio passes through the lanes.
    pub const SIGNAL_ORDER: [Self; 4] = [Self::Head, Self::Left, Self::Right, Self::Tail];
    pub fn name(self) -> &'static str {
        match self {
            Self::Left => "left",
            Self::Right => "right",
            Self::Head => "head",
            Self::Tail => "tail",
        }
    }
    /// Oxidal wire and storage code.
    pub const fn code(self) -> u8 {
        match self {
            Self::Left => 0,
            Self::Right => 1,
            Self::Head => 2,
            Self::Tail => 3,
        }
    }
    pub fn from_code(code: u8) -> Option<Self> {
        Self::SIGNAL_ORDER
            .into_iter()
            .find(|lane| lane.code() == code)
    }
    /// Key of this lane in TONE3000's chain state document.
    pub const fn state_key(self) -> &'static str {
        match self {
            Self::Head => "chainHead",
            Self::Left => "chain",
            Self::Right => "chainRight",
            Self::Tail => "chainTail",
        }
    }
    /// Child of a TONE3000 chain snapshot that stores this lane's blocks.
    pub const fn tree_name(self) -> &'static str {
        match self {
            Self::Head => "HeadChainBlocks",
            Self::Left => "ChainBlocks",
            Self::Right => "RightChainBlocks",
            Self::Tail => "TailChainBlocks",
        }
    }
}
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum StructureEdit {
    Reset,
    Swap,
    Paste {
        lane: ChainLane,
        index: usize,
    },
    Input {
        mode: InputMode,
    },
    Reorder {
        lane: ChainLane,
        block_ids: Vec<String>,
    },
    Move {
        block_id: String,
        lane: ChainLane,
        index: usize,
    },
    Duplicate {
        block_id: String,
        lane: ChainLane,
        index: usize,
    },
    IrStereo {
        block_id: String,
        enabled: bool,
    },
    Stereo {
        enabled: bool,
    },
    /// Spread before the chain (true) or after it (false). Saved with the
    /// preset; heard only while the rig plays one chain.
    SpreadPlacement {
        before_chain: bool,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct GestureOwner {
    pub owner: String,
    pub token: String,
    pub target: String,
}
impl GestureOwner {
    pub fn valid(&self) -> bool {
        [&self.owner, &self.token, &self.target]
            .into_iter()
            .all(|s| !s.is_empty() && s.len() <= 128 && !s.chars().any(char::is_control))
    }
}
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(tag = "phase", rename_all = "snake_case", deny_unknown_fields)]
pub enum LiveGesture {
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
}
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum AuthoringAction {
    RefreshMetadata {
        block_id: String,
        tone: serde_json::Value,
    },
    Spectrum {
        block_id: String,
        enabled: bool,
    },
    SelectModel {
        block_id: String,
        model_id: u32,
    },
    Eq {
        block_id: String,
        edit: crate::eq::EqEdit,
    },
    Gesture {
        edit: LiveGesture,
    },
    Utility {
        command: crate::tools::Command,
    },
    Copy {
        block_id: String,
    },
    Inspect,
    Parameter {
        parameter: String,
        value: f32,
    },
    Edit {
        edit: StructureEdit,
    },
    Remove {
        block_id: String,
    },
    Undo,
    Redo,
}
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct AuthoringStatus {
    #[serde(default)]
    pub history_error: Option<String>,
    #[serde(default)]
    pub gesture: Option<GestureOwner>,
    pub layout: ChainLayout,
    #[serde(default)]
    pub tools: crate::tools::State,
    #[serde(default)]
    pub settings: Vec<crate::lifecycle::LiveControl>,
    #[serde(default)]
    pub setting_steps: std::collections::BTreeMap<String, f32>,
    #[serde(default)]
    pub can_paste: bool,
    pub can_undo: bool,
    pub can_redo: bool,
    /// Immutable local working-state receipt; never a file path or portable preset.
    pub working: Option<String>,
}
impl AuthoringStatus {
    pub fn valid(&self) -> bool {
        let blocks: Vec<_> = self.layout.left.iter().chain(&self.layout.right).collect();
        self.history_error
            .as_ref()
            .is_none_or(|e| !e.is_empty() && e.len() <= 1024 && !e.chars().any(char::is_control))
            && self.gesture.as_ref().is_none_or(GestureOwner::valid)
            && self.tools.valid()
            && crate::lifecycle::catalog_fits(self)
            && (self.settings.is_empty() || crate::lifecycle::valid_controls(&self.settings))
            && self.setting_steps.len() == self.settings.len()
            && self.settings.iter().all(|p| {
                self.setting_steps
                    .get(&p.target)
                    .is_some_and(|step| step.is_finite() && *step > 0.0 && *step <= 1.0)
            })
            && self.working.as_deref().is_none_or(valid_receipt)
            && blocks.iter().enumerate().all(|(i, b)| {
                !b.id.is_empty()
                    && b.id.len() <= 128
                    && !b.id.chars().any(char::is_control)
                    && blocks[..i].iter().all(|a| a.id != b.id)
                    && b.variants.iter().enumerate().all(|(i, m)| {
                        m.id > 0
                            && m.id <= i32::MAX as u32
                            && !m.name.is_empty()
                            && m.name.len() <= 1024
                            && !m.name.chars().any(char::is_control)
                            && b.variants[..i].iter().all(|p| p.id != m.id)
                    })
                    && (b.model_id.is_none() || b.tone_id.is_some())
                    && (if b.variants.is_empty() {
                        b.active_model.is_none()
                    } else {
                        b.active_model
                            .is_some_and(|id| b.variants.iter().any(|m| m.id == id))
                    })
            })
    }
}
pub fn valid_receipt(id: &str) -> bool {
    id.len() == 64
        && id
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AuthoringRequest {
    pub serial: u64,
    /// Private daemon-to-worker handoff after verifying a saved copy.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub saved_copy: Option<(String, Option<String>)>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub settle_history: bool,
    pub authoring: AuthoringAction,
}

/// A separate preparation child reconstructs the confirmed playing session before
/// changing a setting which may alter latency or allocate DSP resources.
#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PrepareParameter {
    pub playback: crate::lifecycle::SavePlayback,
    pub parameter: String,
    pub value: f32,
}

impl AuthoringAction {
    pub fn changes_tone(&self) -> bool {
        !matches!(
            self,
            Self::Inspect
                | Self::Copy { .. }
                | Self::Utility { .. }
                | Self::Gesture { .. }
                | Self::Spectrum { .. }
        )
    }
}

#[cfg(test)]
mod lane_tests {
    use super::*;

    #[test]
    fn oxidal_lane_codes_keep_left_and_right_and_add_shared_lanes() {
        assert_eq!(ChainLane::Left.code(), 0);
        assert_eq!(ChainLane::Right.code(), 1);
        assert_eq!(ChainLane::Head.code(), 2);
        assert_eq!(ChainLane::Tail.code(), 3);
        for lane in ChainLane::SIGNAL_ORDER {
            assert_eq!(ChainLane::from_code(lane.code()), Some(lane));
        }
        assert_eq!(ChainLane::from_code(4), None);
    }

    #[test]
    fn older_layouts_read_back_with_empty_shared_lanes() {
        let old: ChainLayout =
            serde_json::from_str(r#"{"stereo":false,"left":[],"right":[]}"#).unwrap();
        assert!(old.head.is_empty() && old.tail.is_empty());
        assert_eq!(old.merge, None);
        assert!(!old.spread_pre);
        // Writing it again adds nothing, so stored layouts stay byte-stable.
        assert_eq!(
            serde_json::to_string(&old).unwrap(),
            r#"{"stereo":false,"input_mode":"stereo","left":[],"right":[]}"#
        );
    }

    #[test]
    fn slot_positions_accept_every_oxidal_lane_code() {
        use crate::lifecycle::SlotPosition;
        assert!((0..4).all(|lane| SlotPosition { lane, index: 0 }.valid()));
        assert!(!SlotPosition { lane: 4, index: 0 }.valid());
    }

    #[test]
    fn spread_placement_travels_as_its_own_structure_edit() {
        let edit = StructureEdit::SpreadPlacement { before_chain: true };
        assert_eq!(
            serde_json::to_string(&edit).unwrap(),
            r#"{"kind":"spread_placement","before_chain":true}"#
        );
    }
}
