// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Device-local MIDI map keyed by immutable preset identity.
//! Portable tone and rig payloads never carry controller or device bindings.
mod bank;
pub use bank::BankProfile;
pub mod switches;
use crate::{Error, LibraryKind, LibraryReference, Result};
use oxidal_audio::midi::{
    Binding, BranchBinding, ControlTarget, ExtraInput, Message, ParameterBinding, Settings,
};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, BTreeSet},
    fs::{self, File, OpenOptions},
    io::{Read, Write},
    path::PathBuf,
    sync::atomic::{AtomicU64, Ordering},
};
use switches::SwitchLayout;

/// What a saved revision still has, for [`MidiMapStore::follow_save`].
struct Saved<'a> {
    retain_source: bool,
    branches: &'a [String],
    blocks: &'a [(String, u8)],
    stomp_groups: &'a [String],
}

const LIMIT: u64 = crate::room::LIBRARY_FILE_BYTES;
static NEXT: AtomicU64 = AtomicU64::new(0);

/// Which kind of preset assignment a [`Disabled`] marker refers to.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum AssignmentKind {
    Scene,
    Branch,
    Parameter,
}

/// An assignment kept in the map but switched off. Identified by its trigger, which
/// is unique inside a preset. A disabled Program no longer overrides set-list recall.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Disabled {
    pub kind: AssignmentKind,
    pub program: Option<u8>,
    pub controller: Option<u8>,
}

#[derive(Debug, Default, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct PresetMap {
    bindings: Vec<Binding>,
    branch_bindings: Vec<BranchBinding>,
    parameter_bindings: Vec<ParameterBinding>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    disabled: Vec<Disabled>,
}

impl PresetMap {
    fn off(&self, kind: AssignmentKind, program: Option<u8>, controller: Option<u8>) -> bool {
        self.disabled.contains(&Disabled {
            kind,
            program,
            controller,
        })
    }

    /// What the worker runs: disabled assignments are left out.
    fn settings(&self, input: String, channel: u8, extras: &[ExtraInput]) -> Settings {
        let mut settings = self.full(input, channel, extras);
        settings
            .bindings
            .retain(|b| !self.off(AssignmentKind::Scene, b.program, b.controller));
        settings
            .branch_bindings
            .retain(|b| !self.off(AssignmentKind::Branch, None, Some(b.controller)));
        settings
            .parameter_bindings
            .retain(|b| !self.off(AssignmentKind::Parameter, None, Some(b.controller)));
        settings
    }

    /// Every stored assignment, used for validation and collision checks.
    fn full(&self, input: String, channel: u8, extras: &[ExtraInput]) -> Settings {
        Settings {
            extra_inputs: extras.to_vec(),
            input,
            channel,
            bindings: self.bindings.clone(),
            branch_bindings: self.branch_bindings.clone(),
            parameter_bindings: self.parameter_bindings.clone(),
        }
    }

    /// Each marker must name a stored assignment, once.
    fn disabled_valid(&self) -> bool {
        self.disabled.iter().enumerate().all(|(i, d)| {
            !self.disabled[..i].contains(d)
                && match d.kind {
                    AssignmentKind::Scene => self
                        .bindings
                        .iter()
                        .any(|b| b.program == d.program && b.controller == d.controller),
                    AssignmentKind::Branch => {
                        d.program.is_none()
                            && self
                                .branch_bindings
                                .iter()
                                .any(|b| Some(b.controller) == d.controller)
                    }
                    AssignmentKind::Parameter => {
                        d.program.is_none()
                            && self
                                .parameter_bindings
                                .iter()
                                .any(|b| Some(b.controller) == d.controller)
                    }
                }
        })
    }

    fn from_settings(settings: &Settings) -> Self {
        Self {
            bindings: settings.bindings.clone(),
            branch_bindings: settings.branch_bindings.clone(),
            parameter_bindings: settings.parameter_bindings.clone(),
            disabled: vec![],
        }
    }

    /// A save from the scene editor carries only active assignments. Keep what was
    /// switched off, unless the editor now uses the same trigger for something else.
    fn keep_disabled_from(&mut self, old: &PresetMap) {
        for d in &old.disabled {
            match d.kind {
                AssignmentKind::Scene => {
                    let free = !self
                        .bindings
                        .iter()
                        .any(|b| b.program == d.program && b.controller == d.controller);
                    if let (true, Some(b)) = (
                        free,
                        old.bindings
                            .iter()
                            .find(|b| b.program == d.program && b.controller == d.controller),
                    ) {
                        self.bindings.push(b.clone());
                        self.disabled.push(*d);
                    }
                }
                AssignmentKind::Branch => {
                    let free = !self
                        .branch_bindings
                        .iter()
                        .any(|b| Some(b.controller) == d.controller);
                    if let (true, Some(b)) = (
                        free,
                        old.branch_bindings
                            .iter()
                            .find(|b| Some(b.controller) == d.controller),
                    ) {
                        self.branch_bindings.push(b.clone());
                        self.disabled.push(*d);
                    }
                }
                AssignmentKind::Parameter => {
                    let free = !self
                        .parameter_bindings
                        .iter()
                        .any(|b| Some(b.controller) == d.controller);
                    if let (true, Some(b)) = (
                        free,
                        old.parameter_bindings
                            .iter()
                            .find(|b| Some(b.controller) == d.controller),
                    ) {
                        self.parameter_bindings.push(b.clone());
                        self.disabled.push(*d);
                    }
                }
            }
        }
    }

    fn empty(&self) -> bool {
        self.bindings.is_empty()
            && self.branch_bindings.is_empty()
            && self.parameter_bindings.is_empty()
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Book {
    schema: u8,
    input: Option<String>,
    channel: u8,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    template: Option<MidiTemplate>,
    #[serde(default, skip_serializing_if = "Navigation::is_empty")]
    navigation: Navigation,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    saved_layouts: Vec<SavedLayout>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    extra_inputs: Vec<ExtraInput>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    bank_profiles: Vec<BankProfile>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    switch_layouts: BTreeMap<String, SwitchLayout>,
    entries: BTreeMap<String, PresetMap>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct MidiDefaults {
    template: MidiTemplate,
    navigation: Navigation,
}

impl Default for Book {
    fn default() -> Self {
        static DEFAULTS: std::sync::LazyLock<MidiDefaults> = std::sync::LazyLock::new(|| {
            serde_json::from_str(include_str!("../midi-defaults.json"))
                .expect("bundled MIDI defaults must match the device map")
        });
        Self {
            schema: 1,
            input: None,
            channel: 1,
            template: Some(DEFAULTS.template),
            navigation: DEFAULTS.navigation,
            saved_layouts: Vec::new(),
            extra_inputs: Vec::new(),
            switch_layouts: BTreeMap::new(),
            bank_profiles: Vec::new(),
            entries: BTreeMap::new(),
        }
    }
}

/// One PC or CC press that runs a device-wide action. A Program Change fires
/// on arrival; a CC fires on a value of 64 or more, like scene buttons.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Trigger {
    pub program: Option<u8>,
    pub controller: Option<u8>,
}

impl Trigger {
    fn valid(self) -> bool {
        self.program.is_some() != self.controller.is_some()
            && self.program.is_none_or(|program| program <= 127)
            && self
                .controller
                .is_none_or(|controller| controller <= 127 && !matches!(controller, 0 | 32))
    }

    /// Whether a received message is this trigger's press.
    pub fn matches(self, message: Message) -> bool {
        match message {
            Message::Program { program, .. } => self.program == Some(program),
            Message::Control {
                controller, value, ..
            } => self.controller == Some(controller) && value >= 64,
        }
    }
}

/// Device-wide actions through the current Mine set-list and playing engine.
/// They sit outside every preset map, so no preset can silently change what
/// they do.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Navigation {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub previous: Option<Trigger>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub next: Option<Trigger>,
    /// Flips the output mute, like the Mute button.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mute: Option<Trigger>,
    /// Opens the global tuner overlay when a browser is connected.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tuner: Option<Trigger>,
    /// Selects the next guitar profile, wrapping after the last.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub guitar: Option<Trigger>,
    /// A device-stamped performance tempo tap.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tap: Option<Trigger>,
    /// Toggle the temporary instrument boost.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub boost: Option<Trigger>,
    /// Toggle the device performance lock.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub protect: Option<Trigger>,
    /// Toggle automatic scrolling in open chord-sheet viewers.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sheet_scroll: Option<Trigger>,
    /// Continuous CC for chord-sheet scrolling speed.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sheet_speed: Option<u8>,
    /// Start or stop the device metronome.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub metronome: Option<Trigger>,
    /// Count in, then play the cued backing track on the downbeat.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub count_in: Option<Trigger>,
    /// Raise the performance tempo by 1 BPM.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tempo_up: Option<Trigger>,
    /// Lower the performance tempo by 1 BPM.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tempo_down: Option<Trigger>,
    /// Continuous CC for the unit master output level.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub output_level: Option<u8>,
    /// Backing-track player switches and level knob.
    #[serde(default, skip_serializing_if = "BackingTriggers::is_empty")]
    pub backing: BackingTriggers,
}

/// Device-wide backing-player controls. New maps assign CC 80–83 to transport.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct BackingTriggers {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub play_pause: Option<Trigger>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stop: Option<Trigger>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub next: Option<Trigger>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub previous: Option<Trigger>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub skip_back: Option<Trigger>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub skip_forward: Option<Trigger>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub repeat: Option<Trigger>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub click: Option<Trigger>,
    /// A CC whose value (0–127) sets the player level, −60 to +6 dB.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub level: Option<u8>,
}

impl BackingTriggers {
    pub fn is_empty(&self) -> bool {
        *self == Self::default()
    }
    fn triggers(&self) -> [Option<Trigger>; 8] {
        [
            self.play_pause,
            self.stop,
            self.next,
            self.previous,
            self.skip_back,
            self.skip_forward,
            self.repeat,
            self.click,
        ]
    }
}

/// CC value to player level: linear in dB like a fader, 0 is silent (−60 dB).
pub fn backing_level_db(value: u8) -> f32 {
    -60.0 + 66.0 * f32::from(value.min(127)) / 127.0
}

/// A device-wide action a footswitch can run.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DeviceAction {
    Previous,
    Next,
    MuteToggle,
    TunerOpen,
    GuitarNext,
    TapTempo,
    BoostToggle,
    ProtectToggle,
    OutputLevel {
        value: u8,
    },
    BackingPlayPause,
    BackingStop,
    BackingNext,
    BackingPrevious,
    BackingSkipBack,
    BackingSkipForward,
    SheetScroll,
    SheetSpeed {
        value: u8,
    },
    BackingRepeat,
    BackingClick,
    MetronomeToggle,
    CountInPlay,
    TempoUp,
    TempoDown,
    /// The level CC moved to this value.
    BackingLevel {
        value: u8,
    },
}

impl Navigation {
    pub fn is_empty(&self) -> bool {
        self.previous.is_none()
            && self.next.is_none()
            && self.mute.is_none()
            && self.tuner.is_none()
            && self.guitar.is_none()
            && self.tap.is_none()
            && self.boost.is_none()
            && self.protect.is_none()
            && self.sheet_scroll.is_none()
            && self.sheet_speed.is_none()
            && self.metronome.is_none()
            && self.count_in.is_none()
            && self.tempo_up.is_none()
            && self.tempo_down.is_none()
            && self.output_level.is_none()
            && self.backing.is_empty()
    }

    /// Which device action a message runs, if any.
    pub fn action(&self, message: Message) -> Option<DeviceAction> {
        if self.previous.is_some_and(|t| t.matches(message)) {
            Some(DeviceAction::Previous)
        } else if self.next.is_some_and(|t| t.matches(message)) {
            Some(DeviceAction::Next)
        } else if self.mute.is_some_and(|t| t.matches(message)) {
            Some(DeviceAction::MuteToggle)
        } else if self.tuner.is_some_and(|t| t.matches(message)) {
            Some(DeviceAction::TunerOpen)
        } else if self.guitar.is_some_and(|t| t.matches(message)) {
            Some(DeviceAction::GuitarNext)
        } else if self.tap.is_some_and(|t| t.matches(message)) {
            Some(DeviceAction::TapTempo)
        } else if self.boost.is_some_and(|t| t.matches(message)) {
            Some(DeviceAction::BoostToggle)
        } else if self.sheet_scroll.is_some_and(|t| t.matches(message)) {
            Some(DeviceAction::SheetScroll)
        } else if self.protect.is_some_and(|t| t.matches(message)) {
            Some(DeviceAction::ProtectToggle)
        } else if self.metronome.is_some_and(|t| t.matches(message)) {
            Some(DeviceAction::MetronomeToggle)
        } else if self.count_in.is_some_and(|t| t.matches(message)) {
            Some(DeviceAction::CountInPlay)
        } else if self.tempo_up.is_some_and(|t| t.matches(message)) {
            Some(DeviceAction::TempoUp)
        } else if self.tempo_down.is_some_and(|t| t.matches(message)) {
            Some(DeviceAction::TempoDown)
        } else {
            match message {
                Message::Control {
                    controller, value, ..
                } if self.output_level == Some(controller) => {
                    Some(DeviceAction::OutputLevel { value })
                }
                Message::Control {
                    controller, value, ..
                } if self.sheet_speed == Some(controller) => {
                    Some(DeviceAction::SheetSpeed { value })
                }
                _ => self.backing_action(message),
            }
        }
    }

    fn backing_action(&self, message: Message) -> Option<DeviceAction> {
        let b = &self.backing;
        let actions = [
            (b.play_pause, DeviceAction::BackingPlayPause),
            (b.stop, DeviceAction::BackingStop),
            (b.next, DeviceAction::BackingNext),
            (b.previous, DeviceAction::BackingPrevious),
            (b.skip_back, DeviceAction::BackingSkipBack),
            (b.skip_forward, DeviceAction::BackingSkipForward),
            (b.repeat, DeviceAction::BackingRepeat),
            (b.click, DeviceAction::BackingClick),
        ];
        if let Some((_, action)) = actions
            .iter()
            .find(|(trigger, _)| trigger.is_some_and(|t| t.matches(message)))
        {
            return Some(*action);
        }
        match message {
            // Any value moves the knob, unlike a switch press.
            Message::Control {
                controller, value, ..
            } if b.level == Some(controller) => Some(DeviceAction::BackingLevel { value }),
            _ => None,
        }
    }

    fn triggers(&self) -> impl Iterator<Item = Trigger> {
        [
            self.previous,
            self.next,
            self.mute,
            self.tuner,
            self.guitar,
            self.tap,
            self.boost,
            self.protect,
            self.sheet_scroll,
            self.metronome,
            self.count_in,
            self.tempo_up,
            self.tempo_down,
        ]
        .into_iter()
        .chain(self.backing.triggers())
        .flatten()
    }

    fn validate(&self, entries: &BTreeMap<String, PresetMap>) -> Result<()> {
        let all: Vec<_> = self.triggers().collect();
        if all.iter().any(|t| !t.valid())
            || all.iter().enumerate().any(|(i, a)| all[..i].contains(a))
        {
            return Err(Error::Invalid("Invalid MIDI navigation control"));
        }
        let knobs = [self.output_level, self.backing.level, self.sheet_speed];
        if knobs
            .iter()
            .enumerate()
            .any(|(i, knob)| knob.is_some() && knobs[..i].contains(knob))
            || knobs.into_iter().flatten().any(|cc| {
                cc > 127 || matches!(cc, 0 | 32) || all.iter().any(|t| t.controller == Some(cc))
            })
        {
            return Err(Error::Invalid(
                "Each continuous CC must be its own controller",
            ));
        }
        let taken = |program: Option<u8>, controller: Option<u8>| {
            self.triggers().any(|t| {
                (program.is_some() && t.program == program)
                    || (controller.is_some() && t.controller == controller)
            }) || (controller.is_some() && knobs.contains(&controller))
        };
        for mapping in entries.values() {
            if mapping
                .bindings
                .iter()
                .any(|b| taken(b.program, b.controller))
                || mapping
                    .branch_bindings
                    .iter()
                    .any(|b| taken(None, Some(b.controller)))
                || mapping
                    .parameter_bindings
                    .iter()
                    .any(|b| taken(None, Some(b.controller)))
            {
                return Err(Error::Invalid(
                    "A MIDI navigation control is also assigned inside a preset",
                ));
            }
        }
        Ok(())
    }
}

/// A named starting layout the owner saved: the scene template and device-wide
/// triggers to apply together. It never contains preset mappings or device identity.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct SavedLayout {
    pub id: String,
    pub name: String,
    /// The controller profile it was made from, for display only.
    pub profile: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub template: Option<MidiTemplate>,
    #[serde(default, skip_serializing_if = "Navigation::is_empty")]
    pub navigation: Navigation,
}

fn saved_layouts_valid(layouts: &[SavedLayout]) -> Result<()> {
    let text_ok = |s: &str, max: usize| {
        !s.trim().is_empty() && s.chars().count() <= max && !s.chars().any(char::is_control)
    };
    if layouts.len() > 32 {
        return Err(Error::Invalid("Too many saved MIDI layouts"));
    }
    for (index, layout) in layouts.iter().enumerate() {
        if layout.id.is_empty()
            || layout.id.len() > 40
            || !layout
                .id
                .bytes()
                .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
            || !text_ok(&layout.name, 48)
            || !text_ok(&layout.profile, 32)
            || layouts[..index].iter().any(|old| old.id == layout.id)
        {
            return Err(Error::Invalid("Invalid saved MIDI layout"));
        }
        if let Some(template) = layout.template {
            template.validate()?;
        }
        layout.navigation.validate(&BTreeMap::new())?;
    }
    Ok(())
}

/// Unit default for controllers whose buttons emit consecutive CC messages.
/// Program Change remains reserved for the Mine set-list; these buttons select
/// scenes inside the recalled preset.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct MidiTemplate {
    pub scene_buttons: u8,
    pub first_controller: u8,
    /// Also map bypassable blocks and named branches in each mixed rig.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub block_switches: bool,
}

/// Stable worker target identifiers in the preset's authored order.
#[derive(Debug, Default)]
pub struct MidiTemplateTargets {
    pub scenes: Vec<String>,
    blocks: Vec<String>,
    branches: Vec<String>,
}

impl MidiTemplateTargets {
    pub fn from_manifest(manifest: &crate::manifest::Manifest) -> Result<Self> {
        use crate::manifest::NodeKind;
        let mut targets = Self::default();
        if let Some(set) = manifest.scenes()? {
            targets.scenes = set.scenes.into_iter().map(|scene| scene.id).collect();
            targets.branches = set.branches.into_iter().map(|branch| branch.id).collect();
        }
        targets.blocks = manifest
            .oxidal
            .iter()
            .flat_map(|rig| &rig.graph.nodes)
            .filter(|node| matches!(node.kind, NodeKind::Tone3000 | NodeKind::Lv2))
            .map(|node| node.id.clone())
            .collect();
        Ok(targets)
    }
}

impl MidiTemplate {
    fn validate(self) -> Result<()> {
        if !matches!(self.scene_buttons, 2 | 4 | 8)
            || self.first_controller >= 128
            || u16::from(self.first_controller) + u16::from(self.scene_buttons) > 128
            || (u16::from(self.first_controller)
                ..u16::from(self.first_controller) + u16::from(self.scene_buttons))
                .any(|controller| matches!(controller, 0 | 32))
        {
            return Err(Error::Invalid("Invalid MIDI controller template"));
        }
        Ok(())
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct MidiMapEntry {
    pub entry: LibraryReference,
    pub bindings: Vec<Binding>,
    pub branch_bindings: Vec<BranchBinding>,
    pub parameter_bindings: Vec<ParameterBinding>,
    /// Assignments kept but switched off; they do nothing until enabled.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub disabled: Vec<Disabled>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct MidiMap {
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub bank_profiles: Vec<BankProfile>,
    pub revision: String,
    pub input: Option<String>,
    pub channel: u8,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub template: Option<MidiTemplate>,
    #[serde(default, skip_serializing_if = "Navigation::is_empty")]
    pub navigation: Navigation,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub saved_layouts: Vec<SavedLayout>,
    /// Further controllers heard at once, each enabled explicitly (at most three).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub extra_inputs: Vec<ExtraInput>,
    pub entries: Vec<MidiMapEntry>,
}

/// Optimistic whole-map replacement used by the management screen and imports.
/// The revision is deliberately separate from the portable JSON payload so an
/// exported map cannot overwrite changes made after it was downloaded.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct MidiMapUpdate {
    /// Omitted by older clients. An explicit empty list removes the profiles.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bank_profiles: Option<Vec<BankProfile>>,
    pub expected_revision: String,
    pub input: Option<String>,
    pub channel: u8,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub template: Option<MidiTemplate>,
    #[serde(default, skip_serializing_if = "Navigation::is_empty")]
    pub navigation: Navigation,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub saved_layouts: Vec<SavedLayout>,
    /// Further controllers heard at once, each enabled explicitly (at most three).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub extra_inputs: Vec<ExtraInput>,
    pub entries: Vec<MidiMapEntry>,
}

fn identity(key: &str) -> Result<LibraryReference> {
    let (kind, id) = key
        .split_once(':')
        .ok_or(Error::Invalid("Invalid MIDI preset identity"))?;
    let kind = match kind {
        "original" => LibraryKind::Original,
        "owned" => LibraryKind::Owned,
        "graph" => LibraryKind::Graph,
        "rig" => LibraryKind::Rig,
        _ => return Err(Error::Invalid("Invalid MIDI preset kind")),
    };
    kind.key(id)?;
    Ok(LibraryReference {
        kind,
        id: id.into(),
    })
}

fn revision(book: &Book) -> Result<String> {
    Ok(format!(
        "{:x}",
        Sha256::digest(serde_json::to_vec(book).map_err(|_| Error::Invalid("Invalid MIDI map"))?)
    ))
}

#[derive(Debug)]
pub struct MidiMapStore {
    generation: AtomicU64,
    root: PathBuf,
}

impl MidiMapStore {
    pub fn new(root: PathBuf) -> Self {
        Self {
            root,
            generation: AtomicU64::new(0),
        }
    }

    /// Allows a running worker to refresh its input settings after a durable map change.
    pub fn generation(&self) -> u64 {
        self.generation.load(Ordering::Acquire)
    }

    fn read(&self) -> Result<Book> {
        let path = self.root.join("midi-map.json");
        let metadata = match fs::symlink_metadata(&path) {
            Ok(metadata) => metadata,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                return Ok(Book::default());
            }
            Err(error) => return Err(error.into()),
        };
        if !metadata.is_file() || metadata.len() > LIMIT {
            return Err(Error::Invalid("Invalid MIDI map file"));
        }
        let mut bytes = Vec::new();
        File::open(path)?.take(LIMIT + 1).read_to_end(&mut bytes)?;
        if bytes.len() as u64 > LIMIT {
            return Err(Error::Invalid("MIDI map exceeds storage limit"));
        }
        let book: Book = serde_json::from_slice(&bytes)
            .map_err(|_| Error::Invalid("MIDI map could not be read"))?;
        if book.schema != 1 || book.channel > 16 || book.entries.len() > 4096 {
            return Err(Error::Invalid("Unsupported or oversized MIDI map"));
        }
        if let Some(template) = book.template {
            template.validate()?;
        }
        if let Some(input) = &book.input {
            Settings {
                extra_inputs: book.extra_inputs.clone(),
                input: input.clone(),
                channel: book.channel,
                bindings: vec![],
                branch_bindings: vec![],
                parameter_bindings: vec![],
            }
            .validate()
            .map_err(|_| Error::Invalid("Invalid MIDI map device"))?;
        }
        for (key, mapping) in &book.entries {
            identity(key)?;
            let input = book.input.clone().unwrap_or_else(|| "hw:Stored,0,0".into());
            mapping
                .settings(input, book.channel, &book.extra_inputs)
                .validate()
                .map_err(|_| Error::Invalid("Invalid stored MIDI mapping"))?;
        }
        book.validate_bank_profiles()?;
        Ok(book)
    }

    fn lock(&self) -> Result<File> {
        fs::create_dir_all(&self.root)?;
        let path = self.root.join(".midi-map.lock");
        match fs::symlink_metadata(&path) {
            Ok(metadata) if !metadata.is_file() => {
                return Err(Error::Invalid("Invalid MIDI map lock"));
            }
            Err(error) if error.kind() != std::io::ErrorKind::NotFound => return Err(error.into()),
            _ => (),
        }
        let file = OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .truncate(false)
            .open(path)?;
        file.lock()?;
        Ok(file)
    }

    fn write(&self, book: &Book) -> Result<()> {
        book.validate_bank_profiles()?;
        book.validate_switch_inputs()?;
        book.navigation.validate(&book.entries)?;
        let bytes = serde_json::to_vec(book).map_err(|_| Error::Invalid("Invalid MIDI map"))?;
        if bytes.len() as u64 > LIMIT {
            return Err(Error::Invalid("MIDI map exceeds storage limit"));
        }
        let temporary = self.root.join(format!(
            ".midi-map-{}-{}.tmp",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        ));
        let result = (|| -> Result<()> {
            let mut file = OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(&temporary)?;
            file.write_all(&bytes)?;
            file.sync_all()?;
            fs::rename(&temporary, self.root.join("midi-map.json"))?;
            File::open(&self.root)?.sync_all()?;
            self.generation.fetch_add(1, Ordering::Release);
            Ok(())
        })();
        if result.is_err() {
            let _ = fs::remove_file(temporary);
        }
        result
    }

    /// Joins the MIDI map of a backup. A unit without a saved map takes it
    /// whole. Otherwise this unit's inputs and switches stay, and only presets
    /// without assignments here get theirs.
    pub fn join(&self, other: &Self, apply: bool) -> Result<crate::Joined> {
        let theirs = other.read()?;
        let _lock = self.lock()?;
        let (book, joined) = if self.root.join("midi-map.json").try_exists()? {
            let mut book = self.read()?;
            let mut joined = crate::join_entries(&mut book.entries, &theirs.entries);
            let layouts = crate::join_entries(&mut book.switch_layouts, &theirs.switch_layouts);
            joined.added += layouts.added;
            joined.kept += layouts.kept;
            (book, joined)
        } else {
            let added = 1 + theirs.entries.len() + theirs.switch_layouts.len();
            (theirs, crate::Joined { added, kept: 0 })
        };
        if book.entries.len() > 4096 {
            return Err(Error::Invalid("Unsupported or oversized MIDI map"));
        }
        book.validate_bank_profiles()?;
        book.validate_switch_inputs()?;
        book.navigation.validate(&book.entries)?;
        if apply && joined.added > 0 {
            self.write(&book)?;
        }
        Ok(joined)
    }

    pub fn snapshot(&self) -> Result<MidiMap> {
        let book = self.read()?;
        let revision = revision(&book)?;
        let entries = book
            .entries
            .into_iter()
            .map(|(key, mapping)| {
                Ok(MidiMapEntry {
                    entry: identity(&key)?,
                    bindings: mapping.bindings,
                    branch_bindings: mapping.branch_bindings,
                    parameter_bindings: mapping.parameter_bindings,
                    disabled: mapping.disabled,
                })
            })
            .collect::<Result<Vec<_>>>()?;
        Ok(MidiMap {
            bank_profiles: book.bank_profiles,
            revision,
            input: book.input,
            channel: book.channel,
            template: book.template,
            navigation: book.navigation,
            saved_layouts: book.saved_layouts,
            extra_inputs: book.extra_inputs,
            entries,
        })
    }

    pub fn settings(&self, entry: Option<&LibraryReference>) -> Result<Option<Settings>> {
        let book = self.read()?;
        let Some(input) = book.input else {
            return Ok(None);
        };
        let mapping = entry
            .map(|entry| entry.kind.key(&entry.id))
            .transpose()?
            .and_then(|key| book.entries.get(&key).cloned())
            .unwrap_or_default();
        Ok(Some(mapping.settings(
            input,
            book.channel,
            &book.extra_inputs,
        )))
    }

    /// Adopt the legacy mapping embedded in a recovered playback session once.
    /// A real device-local map always wins, including an intentionally disabled one.
    pub fn adopt(
        &self,
        entry: Option<&LibraryReference>,
        settings: Option<&Settings>,
    ) -> Result<()> {
        let Some(settings) = settings else {
            return Ok(());
        };
        let mut settings = settings.clone();
        // CC 0/32 became global Bank Select in schema 1. Preserve the old device,
        // channel and all other mappings rather than making an upgrade unbootable.
        settings.bindings.retain(|binding| {
            !binding
                .controller
                .is_some_and(|controller| matches!(controller, 0 | 32))
        });
        settings
            .branch_bindings
            .retain(|binding| !matches!(binding.controller, 0 | 32));
        settings
            .parameter_bindings
            .retain(|binding| !matches!(binding.controller, 0 | 32));
        settings
            .validate()
            .map_err(|_| Error::Invalid("Invalid legacy MIDI configuration"))?;
        let _lock = self.lock()?;
        match fs::symlink_metadata(self.root.join("midi-map.json")) {
            Ok(_) => return Ok(()),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => (),
            Err(error) => return Err(error.into()),
        }
        let mut book = Book {
            input: Some(settings.input.clone()),
            channel: settings.channel,
            template: None,
            navigation: Navigation::default(),
            ..Book::default()
        };
        let mapping = PresetMap::from_settings(&settings);
        if !mapping.empty()
            && let Some(entry) = entry
        {
            book.entries.insert(entry.kind.key(&entry.id)?, mapping);
        }
        self.write(&book)
    }

    pub fn configure(&self, entry: LibraryReference, settings: Settings) -> Result<MidiMap> {
        settings
            .validate()
            .map_err(|_| Error::Invalid("Invalid MIDI configuration"))?;
        let key = entry.kind.key(&entry.id)?;
        let _lock = self.lock()?;
        let mut book = self.read()?;
        book.input = Some(settings.input.clone());
        book.channel = settings.channel;
        let mut mapping = PresetMap::from_settings(&settings);
        if let Some(old) = book.entries.get(&key) {
            mapping.keep_disabled_from(old);
        }
        if mapping.empty() {
            book.entries.remove(&key);
        } else {
            book.entries.insert(key, mapping);
        }
        self.write(&book)?;
        self.snapshot()
    }

    pub fn replace(&self, update: MidiMapUpdate) -> Result<MidiMap> {
        if update.entries.len() > 4096 || update.channel > 16 {
            return Err(Error::Invalid("Unsupported or oversized MIDI map"));
        }
        saved_layouts_valid(&update.saved_layouts)?;
        if update.input.is_none() && !update.extra_inputs.is_empty() {
            return Err(Error::Invalid(
                "Choose the first MIDI controller before adding others",
            ));
        }
        if let Some(template) = update.template {
            template.validate()?;
        }
        let lock = self.lock()?;
        let current = self.read()?;
        if revision(&current)? != update.expected_revision {
            return Err(Error::Conflict("MIDI map changed; refresh before editing"));
        }
        let mut entries = BTreeMap::new();
        for entry in update.entries {
            let key = entry.entry.kind.key(&entry.entry.id)?;
            let mapping = PresetMap {
                bindings: entry.bindings,
                branch_bindings: entry.branch_bindings,
                parameter_bindings: entry.parameter_bindings,
                disabled: entry.disabled,
            };
            if mapping.empty() {
                continue;
            }
            if !mapping.disabled_valid() {
                return Err(Error::Invalid("A disabled MIDI assignment does not exist"));
            }
            let input = update
                .input
                .clone()
                .unwrap_or_else(|| "hw:Stored,0,0".into());
            mapping
                .full(input, update.channel, &update.extra_inputs)
                .validate()
                .map_err(|_| Error::Invalid("Invalid stored MIDI mapping"))?;
            if entries.insert(key, mapping).is_some() {
                return Err(Error::Invalid("Duplicate MIDI preset mapping"));
            }
        }
        if let Some(input) = &update.input {
            Settings {
                extra_inputs: update.extra_inputs.clone(),
                input: input.clone(),
                channel: update.channel,
                bindings: vec![],
                branch_bindings: vec![],
                parameter_bindings: vec![],
            }
            .validate()
            .map_err(|_| Error::Invalid("Invalid MIDI map device"))?;
        }
        let book = Book {
            schema: 1,
            input: update.input,
            channel: update.channel,
            template: update.template,
            navigation: update.navigation,
            saved_layouts: update.saved_layouts,
            switch_layouts: current.switch_layouts,
            bank_profiles: update.bank_profiles.unwrap_or(current.bank_profiles),
            extra_inputs: update.extra_inputs,
            entries,
        };
        self.write(&book)?;
        drop(lock);
        self.snapshot()
    }

    pub fn disable(&self) -> Result<MidiMap> {
        let _lock = self.lock()?;
        let mut book = self.read()?;
        book.input = None;
        self.write(&book)?;
        self.snapshot()
    }

    fn template_map(
        template: MidiTemplate,
        targets: &MidiTemplateTargets,
        navigation: &Navigation,
    ) -> Result<PresetMap> {
        let scenes = &targets.scenes;
        template.validate()?;
        let mut unique = BTreeSet::new();
        if scenes.len() > 1024
            || scenes
                .iter()
                .any(|scene| scene.is_empty() || !unique.insert(scene))
        {
            return Err(Error::Invalid("Invalid MIDI template scene list"));
        }
        let mut mapping = PresetMap {
            disabled: vec![],
            bindings: scenes
                .iter()
                .take(usize::from(template.scene_buttons))
                .enumerate()
                .map(|(index, scene)| Binding {
                    scene: scene.clone(),
                    program: None,
                    controller: Some(template.first_controller + index as u8),
                })
                .collect(),
            branch_bindings: vec![],
            parameter_bindings: vec![],
        };
        if template.block_switches {
            // Keep the original ordinal when a controller is already in use.
            // A skipped switch must never silently operate the next block.
            let mut reserved: BTreeSet<_> = navigation
                .triggers()
                .filter_map(|trigger| trigger.controller)
                .chain(navigation.output_level)
                .chain(navigation.sheet_speed)
                .chain(navigation.backing.level)
                .collect();
            mapping
                .bindings
                .retain(|binding| binding.controller.is_none_or(|cc| !reserved.contains(&cc)));
            reserved.extend(
                mapping
                    .bindings
                    .iter()
                    .filter_map(|binding| binding.controller),
            );
            mapping.parameter_bindings = (48..=55)
                .zip(&targets.blocks)
                .filter(|(controller, _)| !reserved.contains(controller))
                .map(|(controller, node)| ParameterBinding {
                    expression: None,
                    target: ControlTarget::Bypass { node: node.clone() },
                    controller,
                    mode: oxidal_audio::midi::ControlMode::Toggle,
                })
                .collect();
            mapping.branch_bindings = (56..=63)
                .zip(&targets.branches)
                .filter(|(controller, _)| !reserved.contains(controller))
                .map(|(controller, branch)| BranchBinding {
                    branch: branch.clone(),
                    controller,
                    mode: oxidal_audio::midi::BranchMode::Toggle,
                })
                .collect();
        }
        Ok(mapping)
    }

    /// Replace one preset's local assignments with the current unit template.
    pub fn apply_template(
        &self,
        expected_revision: &str,
        entry: LibraryReference,
        targets: &MidiTemplateTargets,
    ) -> Result<MidiMap> {
        let key = entry.kind.key(&entry.id)?;
        let lock = self.lock()?;
        let mut book = self.read()?;
        if revision(&book)? != expected_revision {
            return Err(Error::Conflict("MIDI map changed; refresh before editing"));
        }
        let template = book
            .template
            .ok_or(Error::Invalid("Choose a MIDI controller template first"))?;
        let mapping = Self::template_map(template, targets, &book.navigation)?;
        if mapping.empty() {
            return Err(Error::Invalid(
                "No available targets for this MIDI template",
            ));
        }
        book.entries.insert(key, mapping);
        self.write(&book)?;
        drop(lock);
        self.snapshot()
    }

    /// Give a newly published scene preset the unit template once. Retrying a
    /// publication never overwrites an explicit map the musician already made.
    pub fn inherit_template(
        &self,
        entry: LibraryReference,
        targets: &MidiTemplateTargets,
    ) -> Result<()> {
        let key = entry.kind.key(&entry.id)?;
        let _lock = self.lock()?;
        let mut book = self.read()?;
        if book.entries.contains_key(&key) {
            return Ok(());
        }
        let Some(template) = book.template else {
            return Ok(());
        };
        let mapping = Self::template_map(template, targets, &book.navigation)?;
        if !mapping.empty() {
            book.entries.insert(key, mapping);
            self.write(&book)?;
        }
        Ok(())
    }

    /// Give a duplicate the source's MIDI assignments. Scene bindings follow
    /// the scene id, not its position, and bindings of scenes that no longer
    /// exist are dropped. An existing map of the target always wins, so a
    /// retry never overwrites it. Returns whether the source had assignments.
    pub fn follow(
        &self,
        source: &LibraryReference,
        target: &LibraryReference,
        scenes: &[String],
    ) -> Result<bool> {
        self.carry(source, target, scenes, None)
    }

    /// Carry the assignments supported by the saved rig topology.
    pub fn follow_rig(
        &self,
        manifest: &crate::manifest::Manifest,
        source: &LibraryReference,
        target: &LibraryReference,
        retain_source: bool,
    ) -> Result<()> {
        let (scenes, branches) = manifest
            .scenes()?
            .map(|s| {
                let ids = |list: Vec<_>| {
                    list.into_iter()
                        .map(|item: crate::manifest::Scene| item.id)
                        .collect::<Vec<_>>()
                };
                (ids(s.scenes), ids(s.branches))
            })
            .unwrap_or_default();
        let blocks = manifest
            .oxidal
            .iter()
            .flat_map(|host| &host.graph.nodes)
            .map(|node| {
                let gains = node.input_gains.as_ref().map_or(0, Vec::len);
                (node.id.clone(), u8::try_from(gains).unwrap_or(u8::MAX))
            })
            .collect::<Vec<_>>();
        let stomp_groups = manifest
            .stomp_groups()?
            .into_iter()
            .map(|group| group.id)
            .collect::<Vec<_>>();
        self.carry(
            source,
            target,
            &scenes,
            Some(Saved {
                branches: &branches,
                blocks: &blocks,
                stomp_groups: &stomp_groups,
                retain_source,
            }),
        )?;
        Ok(())
    }

    /// Move the MIDI assignments of a preset to the revision that replaces it.
    /// Assignments the new revision cannot run are dropped with their
    /// switched-off markers, because the rig worker refuses a map that names a
    /// missing scene, path or control (`Snapshot::validate_midi` in
    /// `oxidal-engine`): scene bindings of removed scenes, path bindings of
    /// removed `branches`, and setting bindings whose block is gone or whose
    /// merge input no longer exists. `blocks` lists every node id of the new
    /// revision with its number of merge input gains (0 when it has none).
    ///
    /// The source is superseded by this save, so its entry is removed rather
    /// than left behind. An existing map of the target still wins. A retried
    /// save finds no source entry and changes nothing.
    pub fn follow_save(
        &self,
        source: &LibraryReference,
        target: &LibraryReference,
        scenes: &[String],
        branches: &[String],
        blocks: &[(String, u8)],
    ) -> Result<bool> {
        self.carry(
            source,
            target,
            scenes,
            Some(Saved {
                branches,
                blocks,
                stomp_groups: &[],
                retain_source: false,
            }),
        )
    }

    /// A named version can share its source with another version. Retain that
    /// source's map and filter copied assignments against the new contents.
    pub fn follow_version(
        &self,
        source: &LibraryReference,
        target: &LibraryReference,
        scenes: &[String],
        branches: &[String],
        blocks: &[(String, u8)],
    ) -> Result<bool> {
        self.carry(
            source,
            target,
            scenes,
            Some(Saved {
                branches,
                blocks,
                stomp_groups: &[],
                retain_source: true,
            }),
        )
    }

    fn carry(
        &self,
        source: &LibraryReference,
        target: &LibraryReference,
        scenes: &[String],
        saved: Option<Saved<'_>>,
    ) -> Result<bool> {
        let (from, to) = (source.kind.key(&source.id)?, target.kind.key(&target.id)?);
        if from == to {
            return Ok(true);
        }
        let _lock = self.lock()?;
        let mut book = self.read()?;
        let mut copied_layout = false;
        if !book.switch_layouts.contains_key(&to)
            && let Some(mut layout) = book.switch_layouts.get(&from).cloned()
        {
            if let Some(saved) = &saved {
                layout.switches.retain(|s| match &s.action {
                    switches::SwitchAction::Freeze { node, .. } => {
                        saved.blocks.iter().any(|(id, _)| id == node)
                    }
                    _ => true,
                });
            }
            book.switch_layouts.insert(to.clone(), layout);
            copied_layout = true;
        }
        let Some(mut mapping) = book.entries.get(&from).cloned() else {
            if copied_layout {
                self.write(&book)?;
            }
            return Ok(book.switch_layouts.contains_key(&to));
        };
        if book.entries.contains_key(&to) {
            if copied_layout {
                self.write(&book)?;
            }
            return Ok(true);
        }
        let known = scenes.iter().collect::<BTreeSet<_>>();
        mapping
            .bindings
            .retain(|binding| known.contains(&binding.scene));
        if let Some(Saved {
            branches,
            blocks,
            stomp_groups,
            ..
        }) = &saved
        {
            mapping
                .branch_bindings
                .retain(|binding| branches.contains(&binding.branch));
            mapping.parameter_bindings.retain(|binding| {
                let (node, port) = match &binding.target {
                    ControlTarget::Native { node, .. }
                    | ControlTarget::Lv2 { node, .. }
                    | ControlTarget::Bypass { node } => (node, None),
                    ControlTarget::Merge { node, port } => (node, Some(*port)),
                    ControlTarget::StompGroup { group } => return stomp_groups.contains(group),
                };
                blocks.iter().any(|(id, inputs)| {
                    id == node && port.is_none_or(|port| port < usize::from(*inputs))
                })
            });
        }
        // A switched-off assignment that was dropped has nothing to switch off.
        let kept = mapping.clone();
        mapping.disabled.retain(|d| match d.kind {
            AssignmentKind::Scene => kept
                .bindings
                .iter()
                .any(|b| b.program == d.program && b.controller == d.controller),
            AssignmentKind::Branch => kept
                .branch_bindings
                .iter()
                .any(|b| Some(b.controller) == d.controller),
            AssignmentKind::Parameter => kept
                .parameter_bindings
                .iter()
                .any(|b| Some(b.controller) == d.controller),
        });
        if saved.is_some_and(|s| !s.retain_source) {
            book.entries.remove(&from);
        } else if mapping.empty() {
            if copied_layout {
                self.write(&book)?;
            }
            return Ok(true);
        }
        if !mapping.empty() {
            book.entries.insert(to, mapping);
        }
        self.write(&book)?;
        Ok(true)
    }

    pub fn forget(&self, kind: LibraryKind, id: &str) -> Result<()> {
        let key = kind.key(id)?;
        let _lock = self.lock()?;
        let mut book = self.read()?;
        let removed_layout = book.switch_layouts.remove(&key).is_some();
        if book.entries.remove(&key).is_some() || removed_layout {
            self.write(&book)?;
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    pub(super) fn root(name: &str) -> PathBuf {
        let path = std::env::temp_dir().join(format!(
            "oxidal-midi-map-{name}-{}-{}",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir_all(&path).unwrap();
        path
    }

    fn entry(id: char) -> LibraryReference {
        LibraryReference {
            kind: LibraryKind::Rig,
            id: id.to_string().repeat(64),
        }
    }

    fn settings(program: u8) -> Settings {
        Settings {
            extra_inputs: vec![],
            input: "hw:Controller,0,0".into(),
            channel: 2,
            bindings: vec![Binding {
                scene: "clean".into(),
                program: Some(program),
                controller: None,
            }],
            branch_bindings: vec![],
            parameter_bindings: vec![],
        }
    }

    #[test]
    fn a_saved_revision_takes_only_the_assignments_it_can_still_run() {
        use oxidal_audio::midi::{BranchMode, ControlMode};
        let root = root("follow-save");
        let store = MidiMapStore::new(root.clone());
        let scene = |scene: &str, controller| Binding {
            scene: scene.into(),
            program: None,
            controller: Some(controller),
        };
        let branch = |branch: &str, controller| BranchBinding {
            branch: branch.into(),
            controller,
            mode: BranchMode::Toggle,
        };
        let parameter = |target, controller| ParameterBinding {
            expression: None,
            target,
            controller,
            mode: ControlMode::Absolute,
        };
        let lv2 = |node: &str| ControlTarget::Lv2 {
            node: node.into(),
            symbol: "gain".into(),
        };
        let merge = |port| ControlTarget::Merge {
            node: "mix".into(),
            port,
        };
        let off = |kind, controller| Disabled {
            kind,
            program: None,
            controller: Some(controller),
        };
        let revision = store.snapshot().unwrap().revision;
        store
            .replace(MidiMapUpdate {
                bank_profiles: None,
                expected_revision: revision,
                input: Some("hw:Controller,0,0".into()),
                channel: 1,
                template: None,
                navigation: Navigation::default(),
                saved_layouts: vec![],
                extra_inputs: vec![],
                entries: vec![MidiMapEntry {
                    entry: entry('a'),
                    bindings: vec![scene("clean", 20), scene("gone", 21)],
                    branch_bindings: vec![branch("amp", 30), branch("removed", 31)],
                    parameter_bindings: vec![
                        parameter(lv2("drive"), 40),
                        parameter(lv2("deleted"), 41),
                        parameter(merge(1), 42),
                        parameter(merge(2), 43),
                        parameter(
                            ControlTarget::Bypass {
                                node: "deleted".into(),
                            },
                            44,
                        ),
                    ],
                    disabled: vec![
                        off(AssignmentKind::Scene, 21),
                        off(AssignmentKind::Branch, 30),
                        off(AssignmentKind::Branch, 31),
                        off(AssignmentKind::Parameter, 40),
                        off(AssignmentKind::Parameter, 41),
                    ],
                }],
            })
            .unwrap();
        let scenes = ["clean".to_owned()];
        let branches = ["amp".to_owned()];
        let blocks = [("drive".to_owned(), 1), ("mix".to_owned(), 2)];
        assert!(
            store
                .follow_save(&entry('a'), &entry('b'), &scenes, &branches, &blocks)
                .unwrap()
        );
        let map = store.snapshot().unwrap();
        // The superseded revision keeps no copy.
        assert_eq!(map.entries.len(), 1);
        let saved = &map.entries[0];
        assert_eq!(saved.entry, entry('b'));
        assert_eq!(saved.bindings, vec![scene("clean", 20)]);
        assert_eq!(saved.branch_bindings, vec![branch("amp", 30)]);
        assert_eq!(
            saved.parameter_bindings,
            vec![parameter(lv2("drive"), 40), parameter(merge(1), 42)]
        );
        assert_eq!(
            saved.disabled,
            vec![
                off(AssignmentKind::Branch, 30),
                off(AssignmentKind::Parameter, 40)
            ]
        );
        // The same save arriving again finds nothing to move and changes nothing.
        assert!(
            !store
                .follow_save(&entry('a'), &entry('b'), &scenes, &branches, &blocks)
                .unwrap()
        );
        assert_eq!(store.snapshot().unwrap(), map);
        // A map the target already has always wins, and nothing is lost.
        store.configure(entry('c'), settings(9)).unwrap();
        let before = store.snapshot().unwrap();
        assert!(
            store
                .follow_save(&entry('c'), &entry('b'), &scenes, &branches, &blocks)
                .unwrap()
        );
        assert_eq!(store.snapshot().unwrap(), before);
        // A duplicate copies, and keeps every path and setting assignment.
        assert!(store.follow(&entry('b'), &entry('d'), &scenes).unwrap());
        let map = store.snapshot().unwrap();
        let of = |id| map.entries.iter().find(|e| e.entry == entry(id)).unwrap();
        assert_eq!(of('d').branch_bindings, of('b').branch_bindings);
        assert_eq!(of('d').parameter_bindings, of('b').parameter_bindings);
        // Nothing left to run: the source entry still goes away.
        assert!(
            store
                .follow_save(&entry('d'), &entry('e'), &[], &[], &[])
                .unwrap()
        );
        let map = store.snapshot().unwrap();
        assert!(map.entries.iter().all(|e| e.entry != entry('d')));
        assert!(map.entries.iter().all(|e| e.entry != entry('e')));
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn a_duplicate_follows_its_source_by_scene_id_and_keeps_the_source_map() {
        let root = root("follow");
        let store = MidiMapStore::new(root.clone());
        let scene = |scene: &str, program| Binding {
            scene: scene.into(),
            program: Some(program),
            controller: None,
        };
        let off = |program| Disabled {
            kind: AssignmentKind::Scene,
            program: Some(program),
            controller: None,
        };
        // Nothing to follow: no map is written.
        assert!(!store.follow(&entry('a'), &entry('b'), &[]).unwrap());
        assert!(store.snapshot().unwrap().entries.is_empty());
        let revision = store.snapshot().unwrap().revision;
        store
            .replace(MidiMapUpdate {
                bank_profiles: None,
                expected_revision: revision,
                input: Some("hw:Controller,0,0".into()),
                channel: 1,
                template: None,
                navigation: Navigation::default(),
                saved_layouts: vec![],
                extra_inputs: vec![],
                entries: vec![MidiMapEntry {
                    entry: entry('a'),
                    bindings: vec![scene("clean", 1), scene("lead", 2), scene("gone", 3)],
                    branch_bindings: vec![],
                    parameter_bindings: vec![],
                    disabled: vec![off(2), off(3)],
                }],
            })
            .unwrap();
        // The copy's scenes are in another order and one is gone: bindings
        // follow the scene id, and the removed scene's binding and its
        // switched-off marker are dropped.
        let scenes = ["lead".to_owned(), "clean".to_owned()];
        assert!(store.follow(&entry('a'), &entry('b'), &scenes).unwrap());
        let map = store.snapshot().unwrap();
        let of = |id| map.entries.iter().find(|e| e.entry == entry(id)).cloned();
        let copy = of('b').unwrap();
        assert_eq!(copy.bindings, vec![scene("clean", 1), scene("lead", 2)]);
        assert_eq!(copy.disabled, vec![off(2)]);
        // Unlike a save, the source keeps its own map unchanged.
        assert_eq!(of('a').unwrap().bindings.len(), 3);
        // Following a preset onto itself changes nothing.
        assert!(store.follow(&entry('a'), &entry('a'), &scenes).unwrap());
        assert_eq!(store.snapshot().unwrap(), map);
        // An existing map of the target wins: a retry never overwrites it.
        store.configure(entry('c'), settings(9)).unwrap();
        let before = store.snapshot().unwrap();
        assert!(store.follow(&entry('a'), &entry('c'), &scenes).unwrap());
        assert_eq!(store.snapshot().unwrap(), before);
        // A copy keeping none of the source's scenes gets no empty map.
        assert!(
            store
                .follow(&entry('a'), &entry('d'), &["new".to_owned()])
                .unwrap()
        );
        assert_eq!(store.snapshot().unwrap(), before);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn device_is_global_while_mappings_follow_immutable_preset_identity() {
        let root = root("identity");
        let store = MidiMapStore::new(root.clone());
        store.configure(entry('a'), settings(7)).unwrap();
        let mut second = settings(9);
        second.channel = 4;
        store.configure(entry('b'), second).unwrap();
        let first = store.settings(Some(&entry('a'))).unwrap().unwrap();
        let second = store.settings(Some(&entry('b'))).unwrap().unwrap();
        assert_eq!(first.input, "hw:Controller,0,0");
        assert_eq!(first.channel, 4);
        assert_eq!(first.bindings[0].program, Some(7));
        assert_eq!(second.bindings[0].program, Some(9));
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn empty_local_map_keeps_global_preset_recall_and_disable_keeps_maps() {
        let root = root("global");
        let store = MidiMapStore::new(root.clone());
        store.configure(entry('a'), settings(7)).unwrap();
        let empty = Settings {
            extra_inputs: vec![],
            input: "hw:Controller,0,0".into(),
            channel: 1,
            bindings: vec![],
            branch_bindings: vec![],
            parameter_bindings: vec![],
        };
        store.configure(entry('b'), empty).unwrap();
        assert!(
            store
                .settings(Some(&entry('b')))
                .unwrap()
                .unwrap()
                .bindings
                .is_empty()
        );
        store.disable().unwrap();
        assert!(store.settings(Some(&entry('a'))).unwrap().is_none());
        assert_eq!(store.snapshot().unwrap().entries.len(), 1);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn backing_player_switches_and_level_knob_match_and_never_collide() {
        let cc = |controller| Trigger {
            program: None,
            controller: Some(controller),
        };
        let pc = |program| Trigger {
            program: Some(program),
            controller: None,
        };
        let nav = Navigation {
            next: Some(pc(1)),
            backing: BackingTriggers {
                play_pause: Some(cc(20)),
                stop: Some(cc(21)),
                next: Some(pc(9)),
                skip_back: Some(cc(22)),
                level: Some(7),
                ..BackingTriggers::default()
            },
            ..Navigation::default()
        };
        nav.validate(&BTreeMap::new()).unwrap();
        let control = |controller, value| Message::Control {
            channel: 0,
            controller,
            value,
        };
        assert_eq!(
            nav.action(control(20, 127)),
            Some(DeviceAction::BackingPlayPause)
        );
        assert_eq!(nav.action(control(20, 0)), None, "a release does nothing");
        assert_eq!(nav.action(control(21, 64)), Some(DeviceAction::BackingStop));
        assert_eq!(
            nav.action(Message::Program {
                channel: 0,
                program: 9
            }),
            Some(DeviceAction::BackingNext)
        );
        assert_eq!(
            nav.action(Message::Program {
                channel: 0,
                program: 1
            }),
            Some(DeviceAction::Next),
            "preset navigation keeps its own switch"
        );
        // The level knob answers every value, including zero.
        assert_eq!(
            nav.action(control(7, 0)),
            Some(DeviceAction::BackingLevel { value: 0 })
        );
        assert_eq!(
            nav.action(control(7, 100)),
            Some(DeviceAction::BackingLevel { value: 100 })
        );
        assert_eq!(backing_level_db(0), -60.0);
        assert_eq!(backing_level_db(127), 6.0);
        assert!((backing_level_db(64) + 26.7).abs() < 0.1);
        // One switch, one job: duplicates and a knob on a switch's CC are refused.
        let mut twice = nav;
        twice.backing.previous = Some(cc(20));
        assert!(twice.validate(&BTreeMap::new()).is_err());
        let mut clash = nav;
        clash.next = Some(pc(9));
        assert!(clash.validate(&BTreeMap::new()).is_err());
        let mut knob = nav;
        knob.backing.level = Some(21);
        assert!(knob.validate(&BTreeMap::new()).is_err());
        knob.backing.level = Some(0);
        assert!(
            knob.validate(&BTreeMap::new()).is_err(),
            "bank select is reserved"
        );
        // Nothing assigned serializes to nothing.
        assert!(BackingTriggers::default().is_empty());
        let json = serde_json::to_value(Navigation::default()).unwrap();
        assert_eq!(json, serde_json::json!({}));
    }

    #[test]
    fn navigation_is_global_validated_and_never_overlaps_a_preset_mapping() {
        let root = root("navigation");
        let store = MidiMapStore::new(root);
        let initial = store.snapshot().unwrap();
        let program = |p| Trigger {
            program: Some(p),
            controller: None,
        };
        let update = |nav: Navigation, entries: Vec<MidiMapEntry>, revision: &str| MidiMapUpdate {
            bank_profiles: None,
            saved_layouts: vec![],
            extra_inputs: vec![],
            navigation: nav,
            expected_revision: revision.into(),
            input: Some("hw:Controller,0,0".into()),
            channel: 1,
            template: None,
            entries,
        };
        let nav = Navigation {
            previous: Some(program(2)),
            next: Some(Trigger {
                program: None,
                controller: Some(21),
            }),
            mute: Some(Trigger {
                program: None,
                controller: Some(22),
            }),
            tuner: Some(Trigger {
                program: None,
                controller: Some(23),
            }),
            backing: BackingTriggers::default(),
            metronome: None,
            count_in: None,
            tempo_up: None,
            tempo_down: None,
            guitar: None,
            tap: None,
            boost: None,
            protect: None,
            sheet_scroll: None,
            sheet_speed: None,
            output_level: None,
        };
        let saved = store
            .replace(update(nav, vec![], &initial.revision))
            .unwrap();
        assert_eq!(saved.navigation, nav);
        assert_ne!(saved.revision, initial.revision);
        // Same trigger twice, Bank Select and a trigger with both fields are refused.
        for bad in [
            Navigation {
                previous: Some(program(2)),
                next: Some(program(2)),
                mute: None,
                tuner: None,
                backing: BackingTriggers::default(),
                metronome: None,
                count_in: None,
                tempo_up: None,
                tempo_down: None,
                guitar: None,
                tap: None,
                boost: None,
                protect: None,
                sheet_scroll: None,
                sheet_speed: None,
                output_level: None,
            },
            // Mute may not reuse Previous either.
            Navigation {
                previous: Some(program(2)),
                next: None,
                mute: Some(program(2)),
                tuner: None,
                backing: BackingTriggers::default(),
                metronome: None,
                count_in: None,
                tempo_up: None,
                tempo_down: None,
                guitar: None,
                tap: None,
                boost: None,
                protect: None,
                sheet_scroll: None,
                sheet_speed: None,
                output_level: None,
            },
            Navigation {
                previous: Some(Trigger {
                    program: None,
                    controller: Some(32),
                }),
                next: None,
                mute: None,
                tuner: None,
                backing: BackingTriggers::default(),
                metronome: None,
                count_in: None,
                tempo_up: None,
                tempo_down: None,
                guitar: None,
                tap: None,
                boost: None,
                protect: None,
                sheet_scroll: None,
                sheet_speed: None,
                output_level: None,
            },
            Navigation {
                previous: Some(Trigger {
                    program: Some(1),
                    controller: Some(21),
                }),
                next: None,
                mute: None,
                tuner: None,
                backing: BackingTriggers::default(),
                metronome: None,
                count_in: None,
                tempo_up: None,
                tempo_down: None,
                guitar: None,
                tap: None,
                boost: None,
                protect: None,
                sheet_scroll: None,
                sheet_speed: None,
                output_level: None,
            },
        ] {
            assert!(matches!(
                store.replace(update(bad, vec![], &saved.revision)),
                Err(Error::Invalid(_))
            ));
        }
        // A scene binding on the Previous Program would run two actions: refused.
        let overlapping = vec![MidiMapEntry {
            disabled: vec![],
            entry: entry('a'),
            bindings: settings(2).bindings,
            branch_bindings: vec![],
            parameter_bindings: vec![],
        }];
        assert!(matches!(
            store.replace(update(nav, overlapping, &saved.revision)),
            Err(Error::Invalid(_))
        ));
        let press = |controller, value| Message::Control {
            channel: 1,
            controller,
            value,
        };
        assert_eq!(
            nav.action(Message::Program {
                channel: 1,
                program: 2
            }),
            Some(DeviceAction::Previous)
        );
        assert_eq!(nav.action(press(21, 127)), Some(DeviceAction::Next));
        assert_eq!(nav.action(press(22, 127)), Some(DeviceAction::MuteToggle));
        assert_eq!(nav.action(press(23, 127)), Some(DeviceAction::TunerOpen));
        assert_eq!(nav.action(press(21, 0)), None, "release is not a press");
        let cleared = store
            .replace(update(Navigation::default(), vec![], &saved.revision))
            .unwrap();
        assert!(cleared.navigation.is_empty());
        assert_ne!(cleared.revision, saved.revision);
        // An empty navigation is not serialized, so maps saved before this
        // field existed keep their revision (value recorded from the prior build).
        assert_eq!(
            revision(&Book {
                template: None,
                navigation: Navigation::default(),
                ..Book::default()
            })
            .unwrap(),
            "38eb924807afdfc80f86e87b767cfecb01000b48928f176256ab153593285691"
        );
    }

    #[test]
    fn a_disabled_assignment_is_kept_but_not_run_and_survives_a_scene_editor_save() {
        let root = root("disabled");
        let store = MidiMapStore::new(root);
        let initial = store.snapshot().unwrap();
        let both = Settings {
            bindings: vec![
                Binding {
                    scene: "clean".into(),
                    program: Some(5),
                    controller: None,
                },
                Binding {
                    scene: "lead".into(),
                    program: None,
                    controller: Some(41),
                },
            ],
            ..settings(5)
        };
        let off = Disabled {
            kind: AssignmentKind::Scene,
            program: Some(5),
            controller: None,
        };
        let update = |disabled: Vec<Disabled>, revision: &str| MidiMapUpdate {
            bank_profiles: None,
            navigation: Navigation::default(),
            saved_layouts: vec![],
            extra_inputs: vec![],
            expected_revision: revision.into(),
            input: Some("hw:Controller,0,0".into()),
            channel: 2,
            template: None,
            entries: vec![MidiMapEntry {
                disabled,
                entry: entry('a'),
                bindings: both.bindings.clone(),
                branch_bindings: vec![],
                parameter_bindings: vec![],
            }],
        };
        // A marker naming an assignment that is not stored is refused.
        let bogus = Disabled {
            controller: Some(99),
            ..off
        };
        assert!(matches!(
            store.replace(update(vec![bogus], &initial.revision)),
            Err(Error::Invalid(_))
        ));
        let saved = store.replace(update(vec![off], &initial.revision)).unwrap();
        // The map still lists both assignments and marks one off...
        assert_eq!(saved.entries[0].bindings.len(), 2);
        assert_eq!(saved.entries[0].disabled, vec![off]);
        // ...but the worker's settings only run the other one, so Program 5 falls
        // back to set-list recall instead of being swallowed by a dead assignment.
        let running = store.settings(Some(&entry('a'))).unwrap().unwrap();
        assert_eq!(running.bindings.len(), 1);
        assert_eq!(running.bindings[0].scene, "lead");
        // The scene editor saves what it was given (active only): the disabled
        // assignment must not be lost.
        store.configure(entry('a'), running).unwrap();
        let after = store.snapshot().unwrap();
        assert_eq!(after.entries[0].bindings.len(), 2);
        assert_eq!(after.entries[0].disabled, vec![off]);
        // Enabling it again makes it run.
        let enabled = store.replace(update(vec![], &after.revision)).unwrap();
        assert!(enabled.entries[0].disabled.is_empty());
        let running = store.settings(Some(&entry('a'))).unwrap().unwrap();
        assert_eq!(running.bindings.len(), 2);
    }

    #[test]
    fn saved_layouts_round_trip_and_reject_bad_names_ids_and_numbers() {
        let store = MidiMapStore::new(root("saved-layouts"));
        let initial = store.snapshot().unwrap();
        let layout = |id: &str, name: &str| SavedLayout {
            id: id.into(),
            name: name.into(),
            profile: "chocolate".into(),
            template: Some(MidiTemplate {
                scene_buttons: 2,
                first_controller: 40,
                block_switches: false,
            }),
            navigation: Navigation {
                previous: Some(Trigger {
                    program: Some(2),
                    controller: None,
                }),
                next: None,
                mute: None,
                tuner: None,
                backing: BackingTriggers::default(),
                metronome: None,
                count_in: None,
                tempo_up: None,
                tempo_down: None,
                guitar: None,
                tap: None,
                boost: None,
                protect: None,
                sheet_scroll: None,
                sheet_speed: None,
                output_level: None,
            },
        };
        let update = |layouts: Vec<SavedLayout>, revision: &str| MidiMapUpdate {
            bank_profiles: None,
            extra_inputs: vec![],
            saved_layouts: layouts,
            navigation: Navigation::default(),
            expected_revision: revision.into(),
            input: None,
            channel: 1,
            template: None,
            entries: vec![],
        };
        let saved = store
            .replace(update(
                vec![
                    layout("stage-a", "Stage A"),
                    layout("stage-b", "Copy of Stage A"),
                ],
                &initial.revision,
            ))
            .unwrap();
        assert_eq!(saved.saved_layouts.len(), 2);
        assert_eq!(saved.saved_layouts[1].name, "Copy of Stage A");
        // Reopening shows the same list; it is part of the revision-checked map.
        assert_eq!(store.snapshot().unwrap().saved_layouts, saved.saved_layouts);
        let too_many: Vec<_> = (0..33)
            .map(|i| layout(&format!("l{i}"), "Layout"))
            .collect();
        for bad in [
            vec![layout("Bad Id", "Name")],
            vec![layout("ok", "   ")],
            vec![layout("ok", "bell\u{7}")],
            vec![layout("same", "A"), layout("same", "B")],
            too_many,
        ] {
            assert!(
                matches!(
                    store.replace(update(bad, &saved.revision)),
                    Err(Error::Invalid(_))
                ),
                "a bad layout list must be refused"
            );
        }
        // A layout that claims Bank Select as a trigger is refused like any trigger.
        let mut bank = layout("bank", "Bank");
        bank.navigation.previous = Some(Trigger {
            program: None,
            controller: Some(32),
        });
        assert!(matches!(
            store.replace(update(vec![bank], &saved.revision)),
            Err(Error::Invalid(_))
        ));
        // Removing them all returns the map to its original revision shape.
        let cleared = store.replace(update(vec![], &saved.revision)).unwrap();
        assert!(cleared.saved_layouts.is_empty());
    }

    #[test]
    fn extra_controllers_are_explicit_validated_and_reach_the_worker_settings() {
        let store = MidiMapStore::new(root("extra-inputs"));
        let initial = store.snapshot().unwrap();
        let extra = |input: &str, channel| ExtraInput {
            input: input.into(),
            channel,
        };
        let update = |input: Option<&str>, extras: Vec<ExtraInput>, revision: &str| MidiMapUpdate {
            bank_profiles: None,
            extra_inputs: extras,
            saved_layouts: vec![],
            navigation: Navigation::default(),
            expected_revision: revision.into(),
            input: input.map(str::to_owned),
            channel: 1,
            template: None,
            entries: vec![],
        };
        // A second controller needs a first one, and is never an implicit copy of it.
        assert!(matches!(
            store.replace(update(None, vec![extra("hw:B,0,0", 1)], &initial.revision)),
            Err(Error::Invalid(_))
        ));
        assert!(matches!(
            store.replace(update(
                Some("hw:A,0,0"),
                vec![extra("hw:A,0,0", 1)],
                &initial.revision
            )),
            Err(Error::Invalid(_))
        ));
        let saved = store
            .replace(update(
                Some("hw:A,0,0"),
                vec![extra("hw:B,0,0", 3)],
                &initial.revision,
            ))
            .unwrap();
        assert_eq!(saved.extra_inputs, vec![extra("hw:B,0,0", 3)]);
        let worker = store.settings(None).unwrap().unwrap();
        assert_eq!(worker.input, "hw:A,0,0");
        assert_eq!(worker.extra_inputs, vec![extra("hw:B,0,0", 3)]);
        // Turning the first controller Off keeps the rest of the map valid only
        // when the extras go with it.
        assert!(matches!(
            store.replace(update(None, vec![extra("hw:B,0,0", 3)], &saved.revision)),
            Err(Error::Invalid(_))
        ));
        let single = store
            .replace(update(Some("hw:A,0,0"), vec![], &saved.revision))
            .unwrap();
        assert!(single.extra_inputs.is_empty());
    }

    #[test]
    fn whole_map_replace_is_validated_and_revision_bound() {
        let root = root("replace");
        let store = MidiMapStore::new(root.clone());
        let initial = store.snapshot().unwrap();
        let updated = store
            .replace(MidiMapUpdate {
                bank_profiles: None,
                navigation: Navigation::default(),
                saved_layouts: vec![],
                extra_inputs: vec![],
                expected_revision: initial.revision.clone(),
                input: Some("hw:Controller,0,0".into()),
                channel: 3,
                template: None,
                entries: vec![MidiMapEntry {
                    disabled: vec![],
                    entry: entry('a'),
                    bindings: settings(11).bindings,
                    branch_bindings: vec![],
                    parameter_bindings: vec![],
                }],
            })
            .unwrap();
        assert_ne!(updated.revision, initial.revision);
        assert_eq!(updated.channel, 3);
        assert_eq!(updated.entries[0].bindings[0].program, Some(11));

        let stale = store.replace(MidiMapUpdate {
            bank_profiles: None,
            navigation: Navigation::default(),
            saved_layouts: vec![],
            extra_inputs: vec![],
            expected_revision: initial.revision,
            input: None,
            channel: 1,
            template: None,
            entries: vec![],
        });
        assert!(matches!(stale, Err(Error::Conflict(_))));

        let duplicate = store.replace(MidiMapUpdate {
            bank_profiles: None,
            navigation: Navigation::default(),
            saved_layouts: vec![],
            extra_inputs: vec![],
            expected_revision: updated.revision,
            input: Some("hw:Controller,0,0".into()),
            channel: 1,
            template: None,
            entries: vec![
                MidiMapEntry {
                    disabled: vec![],
                    entry: entry('b'),
                    bindings: settings(1).bindings,
                    branch_bindings: vec![],
                    parameter_bindings: vec![],
                },
                MidiMapEntry {
                    disabled: vec![],
                    entry: entry('b'),
                    bindings: settings(2).bindings,
                    branch_bindings: vec![],
                    parameter_bindings: vec![],
                },
            ],
        });
        assert!(matches!(duplicate, Err(Error::Invalid(_))));
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn block_defaults_use_fixed_slots_and_leave_other_assignments_in_place() {
        let root = root("block-defaults");
        let store = MidiMapStore::new(root.clone());
        let mut book = store.read().unwrap();
        let targets = MidiTemplateTargets {
            scenes: vec!["scene".into()],
            blocks: (0..10).map(|i| format!("block-{i}")).collect(),
            branches: (0..10).map(|i| format!("path-{i}")).collect(),
        };
        book.navigation.mute = Some(Trigger {
            program: None,
            controller: Some(49),
        });
        book.navigation.backing.level = Some(57);
        store.write(&book).unwrap();
        let preset = entry('a');
        store.inherit_template(preset.clone(), &targets).unwrap();
        let initial = store.snapshot().unwrap();
        let mapped = &initial.entries[0];
        let cc = |number: u8| !matches!(number, 49 | 57);
        let blocks: Vec<_> = (48..=55)
            .filter(|n| cc(*n))
            .map(|n| ParameterBinding {
                expression: None,
                controller: n,
                target: ControlTarget::Bypass {
                    node: format!("block-{}", n - 48),
                },
                mode: oxidal_audio::midi::ControlMode::Toggle,
            })
            .collect();
        let branches: Vec<_> = (56..=63)
            .filter(|n| cc(*n))
            .map(|n| BranchBinding {
                controller: n,
                branch: format!("path-{}", n - 56),
                mode: oxidal_audio::midi::BranchMode::Toggle,
            })
            .collect();
        assert_eq!(mapped.parameter_bindings, blocks);
        assert_eq!(mapped.branch_bindings, branches);
        assert_eq!(mapped.bindings[0].controller, Some(16));
        // Only explicit application can change a preset that already has a map.
        let replacement = MidiTemplateTargets {
            blocks: vec!["replacement".into()],
            ..Default::default()
        };
        store
            .inherit_template(preset.clone(), &replacement)
            .unwrap();
        assert_eq!(store.snapshot().unwrap(), initial);
        let reset = store
            .apply_template(&initial.revision, preset, &replacement)
            .unwrap();
        assert_eq!(
            reset.entries[0].parameter_bindings[0].target,
            ControlTarget::Bypass {
                node: "replacement".into()
            }
        );
        assert!(reset.entries[0].branch_bindings.is_empty());
        assert_eq!(MidiMapStore::new(root.clone()).snapshot().unwrap(), reset);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn scene_template_applies_and_new_presets_inherit_once() {
        let root = root("template");
        let store = MidiMapStore::new(root.clone());
        let initial = store.snapshot().unwrap();
        let configured = store
            .replace(MidiMapUpdate {
                bank_profiles: None,
                navigation: Navigation::default(),
                saved_layouts: vec![],
                extra_inputs: vec![],
                expected_revision: initial.revision,
                input: Some("hw:Controller,0,0".into()),
                channel: 1,
                template: Some(MidiTemplate {
                    scene_buttons: 4,
                    first_controller: 40,
                    block_switches: false,
                }),
                entries: vec![],
            })
            .unwrap();
        let scenes = vec![
            "clean".into(),
            "crunch".into(),
            "lead".into(),
            "ambient".into(),
            "extra".into(),
        ];
        let first = entry('a');
        let applied = store
            .apply_template(
                &configured.revision,
                first.clone(),
                &MidiTemplateTargets {
                    scenes: scenes.clone(),
                    ..Default::default()
                },
            )
            .unwrap();
        assert_eq!(applied.entries[0].bindings.len(), 4);
        assert_eq!(applied.entries[0].bindings[0].controller, Some(40));
        assert_eq!(applied.entries[0].bindings[3].scene, "ambient");

        let second = entry('b');
        store
            .inherit_template(
                second.clone(),
                &MidiTemplateTargets {
                    scenes: scenes[..2].to_vec(),
                    ..Default::default()
                },
            )
            .unwrap();
        assert_eq!(
            store
                .settings(Some(&second))
                .unwrap()
                .unwrap()
                .bindings
                .len(),
            2
        );
        let manual = settings(9);
        store.configure(second.clone(), manual.clone()).unwrap();
        store
            .inherit_template(
                second.clone(),
                &MidiTemplateTargets {
                    scenes: scenes.clone(),
                    ..Default::default()
                },
            )
            .unwrap();
        assert_eq!(
            store.settings(Some(&second)).unwrap().unwrap().bindings,
            manual.bindings
        );

        let bad = store.replace(MidiMapUpdate {
            bank_profiles: None,
            navigation: Navigation::default(),
            saved_layouts: vec![],
            extra_inputs: vec![],
            expected_revision: store.snapshot().unwrap().revision,
            input: None,
            channel: 1,
            template: Some(MidiTemplate {
                scene_buttons: 8,
                first_controller: 28,
                block_switches: false,
            }),
            entries: vec![],
        });
        assert!(matches!(bad, Err(Error::Invalid(_))));
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn adopts_a_legacy_mapping_once_without_overwriting_local_state() {
        let root = root("adopt");
        let store = MidiMapStore::new(root.clone());
        let first = entry('a');
        store
            .adopt(Some(&first), Some(&settings(7)))
            .expect("adopt legacy map");
        let adopted = store.snapshot().unwrap();
        assert!(adopted.template.is_none());
        assert!(adopted.navigation.is_empty());
        assert_eq!(store.settings(Some(&first)).unwrap(), Some(settings(7)));

        let second = entry('b');
        store
            .adopt(Some(&second), Some(&settings(8)))
            .expect("existing map wins");
        assert_eq!(store.settings(Some(&first)).unwrap(), Some(settings(7)));
        assert_eq!(
            store.settings(Some(&second)).unwrap().unwrap().bindings,
            vec![]
        );
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn a_guitar_switch_selects_the_next_guitar_and_is_a_device_control() {
        let nav = Navigation {
            guitar: Some(Trigger {
                program: None,
                controller: Some(30),
            }),
            ..Navigation::default()
        };
        assert!(!nav.is_empty());
        nav.validate(&BTreeMap::new()).unwrap();
        let press = |value| Message::Control {
            channel: 0,
            controller: 30,
            value,
        };
        assert_eq!(nav.action(press(127)), Some(DeviceAction::GuitarNext));
        assert_eq!(nav.action(press(0)), None, "a release does nothing");
        let clash = Navigation {
            mute: nav.guitar,
            ..nav
        };
        assert!(clash.validate(&BTreeMap::new()).is_err());
    }
    #[test]
    fn device_defaults_only_initialize_a_missing_map() {
        let root = root("new-map-defaults");
        let store = MidiMapStore::new(root.clone());
        let initial = store.snapshot().unwrap();
        assert_eq!(initial.channel, 1);
        assert!(initial.input.is_none());
        assert_eq!(
            initial.navigation.action(Message::Control {
                channel: 1,
                controller: 7,
                value: 0
            }),
            Some(DeviceAction::OutputLevel { value: 0 })
        );
        let template = initial.template.unwrap();
        assert_eq!((template.first_controller, template.scene_buttons), (16, 8));
        for (cc, action) in [
            (24, DeviceAction::Previous),
            (25, DeviceAction::Next),
            (26, DeviceAction::TunerOpen),
            (27, DeviceAction::TapTempo),
            (28, DeviceAction::BoostToggle),
            (29, DeviceAction::ProtectToggle),
            (80, DeviceAction::BackingPlayPause),
            (81, DeviceAction::BackingStop),
            (82, DeviceAction::BackingPrevious),
            (83, DeviceAction::BackingNext),
            (84, DeviceAction::BackingRepeat),
            (85, DeviceAction::BackingClick),
            (86, DeviceAction::SheetScroll),
            (88, DeviceAction::MetronomeToggle),
            (89, DeviceAction::CountInPlay),
            (90, DeviceAction::TempoUp),
            (91, DeviceAction::TempoDown),
        ] {
            let message = |value| Message::Control {
                channel: 1,
                controller: cc,
                value,
            };
            assert_eq!(initial.navigation.action(message(127)), Some(action));
            assert_eq!(initial.navigation.action(message(0)), None);
        }
        let path = root.join("midi-map.json");
        assert!(!path.exists());
        let scenes: Vec<_> = (1..=9).map(|i| format!("scene-{i}")).collect();
        store
            .inherit_template(
                entry('a'),
                &MidiTemplateTargets {
                    scenes: scenes.clone(),
                    ..Default::default()
                },
            )
            .unwrap();
        let saved = MidiMapStore::new(root.clone()).snapshot().unwrap();
        assert_eq!(saved.navigation, initial.navigation);
        let bindings = &saved.entries[0].bindings;
        assert_eq!(bindings.len(), 8);
        for (index, binding) in bindings.iter().enumerate() {
            assert_eq!(binding.scene, scenes[index]);
            assert_eq!(binding.controller, Some(16 + u8::try_from(index).unwrap()));
        }

        // A legacy installation may deliberately have no triggers. Preserve both
        // its file and the optimistic revision clients already use.
        let legacy = r#"{"schema":1,"input":null,"channel":1,"entries":{}}"#;
        fs::write(&path, legacy).unwrap();
        let snapshot = store.snapshot().unwrap();
        assert!(snapshot.template.is_none());
        assert!(snapshot.navigation.is_empty());
        assert_eq!(
            snapshot.revision,
            "38eb924807afdfc80f86e87b767cfecb01000b48928f176256ab153593285691"
        );
        assert_eq!(fs::read_to_string(&path).unwrap(), legacy);

        // A persisted custom layout with omitted newer controls also survives.
        let custom = r#"{"schema":1,"input":"hw:Controller,0,0","channel":3,"template":{"scene_buttons":4,"first_controller":40},"navigation":{"previous":{"program":null,"controller":90}},"entries":{}}"#;
        fs::write(&path, custom).unwrap();
        let reopened = MidiMapStore::new(root.clone()).snapshot().unwrap();
        assert_eq!(reopened.input.as_deref(), Some("hw:Controller,0,0"));
        assert_eq!(reopened.channel, 3);
        assert_eq!(reopened.template.unwrap().first_controller, 40);
        assert_eq!(reopened.navigation.previous.unwrap().controller, Some(90));
        assert!(reopened.navigation.next.is_none());
        assert!(reopened.navigation.backing.is_empty());
        assert_eq!(reopened.revision, format!("{:x}", Sha256::digest(custom)));
        assert_eq!(fs::read_to_string(&path).unwrap(), custom);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn only_new_maps_assign_cc28_to_boost_and_only_presses_toggle_it() {
        let nav = Book::default().navigation;
        let cc = |value| Message::Control {
            channel: 1,
            controller: 28,
            value,
        };
        assert_eq!(nav.action(cc(127)), Some(DeviceAction::BoostToggle));
        assert_eq!(nav.action(cc(0)), None);
        let old: Book = serde_json::from_value(serde_json::json!({
            "schema":1, "input":null, "channel":1, "entries":{}
        }))
        .unwrap();
        assert_eq!(old.navigation.action(cc(127)), None);
        let clash = Navigation {
            tap: nav.boost,
            ..nav
        };
        assert!(clash.validate(&BTreeMap::new()).is_err());
    }
    #[test]
    fn sheet_controls_respect_existing_maps_and_reserved_ccs() {
        let nav = Book::default().navigation;
        let cc = |controller, value| Message::Control {
            channel: 1,
            controller,
            value,
        };
        assert_eq!(nav.action(cc(86, 0)), None);
        assert_eq!(
            nav.action(cc(87, 0)),
            Some(DeviceAction::SheetSpeed { value: 0 })
        );
        assert_eq!(
            nav.action(cc(87, 126)),
            Some(DeviceAction::SheetSpeed { value: 126 })
        );
        let old: Navigation = serde_json::from_str("{}").unwrap();
        assert_eq!(old.action(cc(86, 127)), None);
        assert_eq!(old.action(cc(87, 127)), None);
        for shared_cc in [7, 24, 86, 32] {
            assert!(
                Navigation {
                    sheet_speed: Some(shared_cc),
                    ..nav
                }
                .validate(&BTreeMap::new())
                .is_err()
            );
        }
    }

    #[test]
    fn backing_loop_and_click_respond_only_to_their_assigned_presses() {
        let nav: Navigation = serde_json::from_value(serde_json::json!({
            "backing":{"repeat":{"controller":84},"click":{"controller":85}}
        }))
        .unwrap();
        for (controller, action) in [
            (84, DeviceAction::BackingRepeat),
            (85, DeviceAction::BackingClick),
        ] {
            let cc = |value| Message::Control {
                channel: 1,
                controller,
                value,
            };
            assert_eq!(nav.action(cc(127)), Some(action));
            assert_eq!(nav.action(cc(0)), None);
            assert_eq!(Navigation::default().action(cc(127)), None);
            assert!(
                Navigation {
                    tap: Some(Trigger {
                        controller: Some(controller),
                        program: None
                    }),
                    ..nav
                }
                .validate(&BTreeMap::new())
                .is_err()
            );
        }
    }
    #[test]
    fn master_cc_uses_all_values_and_cannot_overlap_another_assignment() {
        let nav = Navigation {
            output_level: Some(7),
            ..Navigation::default()
        };
        for value in [0, 32, 64, 127] {
            assert_eq!(
                nav.action(Message::Control {
                    channel: 1,
                    controller: 7,
                    value
                }),
                Some(DeviceAction::OutputLevel { value })
            );
        }
        assert!(
            Navigation {
                backing: BackingTriggers {
                    level: Some(7),
                    ..Default::default()
                },
                ..nav
            }
            .validate(&BTreeMap::new())
            .is_err()
        );
        assert!(
            Navigation {
                output_level: Some(32),
                ..nav
            }
            .validate(&BTreeMap::new())
            .is_err()
        );
    }
}
