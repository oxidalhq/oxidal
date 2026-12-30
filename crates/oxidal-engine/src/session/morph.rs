// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Performance overlay. The saved and editable controls stay at Base.
//! @see docs/morph.md
use super::*;
use crate::morph::Motion;

impl Session {
    /// Route the active scene before forwarding unused events to the bank. @see docs/morph.md
    pub fn morph_midi(
        &mut self,
        profiles: &[MorphProfile],
        port: &str,
        settings: &oxidal_audio::midi::Settings,
        message: oxidal_audio::midi::Message,
    ) -> Option<Result<bool, String>> {
        let channel = match message {
            oxidal_audio::midi::Message::Program { channel, .. }
            | oxidal_audio::midi::Message::Control { channel, .. } => channel,
        };
        if (settings.channel != 0 && settings.channel != channel)
            || settings.scene(message).is_some()
            || settings.branch(message).is_some()
            || settings.parameter(message).is_some()
        {
            return None;
        }
        for profile in profiles {
            if profile.revision != self.state.source_revision {
                continue;
            }
            let Some(gesture) = profile.gesture(port, message) else {
                continue;
            };
            let base = self
                .state
                .scene
                .clone()
                .or_else(|| self.live_scene().map(str::to_owned));
            if base.as_ref() != Some(&profile.base) {
                continue;
            }
            return Some(
                self.morph(MorphCommand {
                    session: self.state.session.clone(),
                    expected_revision: self.state.revision,
                    base: profile.base.clone(),
                    target: profile.target.clone(),
                    rise_ms: profile.rise_ms,
                    fall_ms: profile.fall_ms,
                    gesture,
                })
                .map(|_| true),
            );
        }
        None
    }
    pub(super) fn playing_morph(&self) -> bool {
        self.morph_status
            .as_ref()
            .is_some_and(|m| m.destination != 0.0 || m.position != 0.0)
    }
    pub(super) fn require_base(&self) -> Result<(), String> {
        if self.playing_morph() || matches!(self.sleep_pending, Some(sleep::Pending::Morph(_))) {
            return Err("Return Morph to Base before editing controls".into());
        }
        Ok(())
    }
    /// Retarget prepared gain and continuous LV2 ramps together. @see docs/morph.md
    pub fn morph(&mut self, command: MorphCommand) -> Result<(), String> {
        if self.failed
            || self.model_pending()
            || self.gesture_pending()
            || self.measurement_pending()
            || self.scene_readback
            || self
                .sleep_pending
                .as_ref()
                .is_some_and(|p| !matches!(p, sleep::Pending::Morph(_)))
        {
            return Err("Finish the current rig change before morphing".into());
        }
        if !self.matches_cursor(&command.session, command.expected_revision) {
            return Err("rig_control_conflict; refresh status".into());
        }
        let next = self
            .state
            .revision
            .checked_add(1)
            .ok_or("Rig revision exhausted")?;
        let current = if self.playing_morph() {
            self.morph_status.as_ref().map(|m| m.base.clone())
        } else {
            self.state
                .scene
                .clone()
                .or_else(|| self.live_scene().map(str::to_owned))
        };
        if current.as_ref() != Some(&command.base) || command.base == command.target {
            return Err("Select a base scene and a different Morph target".into());
        }
        let mut status = if self.playing_morph() {
            let active = self.morph_status.as_ref().unwrap();
            if active.target != command.target || active.base != command.base {
                return Err("Return Morph to Base before changing targets".into());
            }
            active.clone()
        } else {
            MorphStatus {
                base: command.base.clone(),
                target: command.target.clone(),
                position: 0.0,
                destination: 0.0,
                rising: false,
            }
        };
        let (motion, frames) = Motion::plan(
            &mut status,
            command.gesture,
            command.rise_ms,
            command.fall_ms,
            self.rate,
        )?;
        let mix = status.destination;
        let scene = self
            .state
            .scenes
            .as_ref()
            .and_then(|s| s.scenes.iter().find(|s| s.id == command.target))
            .ok_or("Unknown Morph target")?;
        let mut changed = false;
        let mut gains = scene.gains.clone();
        for gain in &mut gains {
            let value = self.state.controls.iter().find(|c| {
                matches!(&c.target,Target::Merge{node,port} if *node==gain.node && *port==usize::from(gain.port))
            }).ok_or("Unknown Morph path")?.value;
            changed |= value as f32 != gain.value as f32;
            gain.value = value + (gain.value - value) * mix;
        }
        let mut controls = Vec::new();
        let held = self.scene_values(scene, &self.state.scene_knobs);
        for target in &held.controls {
            let c = self.state.controls.iter().find(|c| {
                matches!(&c.target,Target::Lv2{node,symbol} if *node==target.node && *symbol==target.symbol)
            }).ok_or("Unknown Morph control")?;
            if c.integer
                || c.toggle
                || !c.scale_points.is_empty()
                || c.value as f32 == target.value as f32
            {
                continue;
            }
            let mut control = target.clone();
            control.value = if c.logarithmic && c.value > 0.0 && target.value > 0.0 {
                c.value * (target.value / c.value).powf(mix)
            } else {
                c.value + (target.value - c.value) * mix
            };
            controls.push(control);
        }
        if !changed && controls.is_empty() {
            return Err("These scenes have no different path levels or smooth LV2 controls".into());
        }
        self.graph.check_scene_controls(&controls)?;
        self.graph.check_scene_gains(&gains, frames, frames)?;
        if self.queue_sleep_change(&gains, sleep::Pending::Morph(command))? {
            return Ok(());
        }
        self.graph.scene_gains(&gains, frames, frames, false)?;
        if let Err(e) = self.graph.scene_controls(&controls, frames) {
            self.failed = true;
            return Err(e);
        }
        self.motion = motion;
        self.morph_status = Some(status);
        Arc::make_mut(&mut self.state).revision = next;
        Ok(())
    }
}
