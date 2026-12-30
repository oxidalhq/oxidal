// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Turn a capture's own controls while it plays. Setting one takes
//! microseconds. Reading what the engine then shows takes longer than an audio
//! block, so a playing rig does that without its lock.
use super::*;
use oxidal_audio::lifecycle::LiveControl;
use oxidal_tone3000::{Engine, KeepAudioOut};
use std::collections::BTreeSet;

/// Set a control and show the value asked for until the engine is read.
pub(super) fn set_now(
    engine: &mut Engine,
    controls: &mut [Control],
    unread: &mut BTreeSet<String>,
    (node, parameter): (&str, &str),
    value: f32,
) -> Result<(), String> {
    let at = |controls: &[Control], wanted: &str| {
        controls.iter().position(|c| {
            matches!(&c.target, Target::Native { node: n, parameter: p } if n == node && p == wanted)
        })
    };
    let mut change = |controls: &mut [Control], wanted: &str, value: f32| {
        let index = at(controls, wanted).ok_or("Missing native control")?;
        // From here the engine may differ from what is shown.
        unread.insert(node.to_owned());
        engine
            .set_normalized(wanted, value)
            .map_err(|e| e.to_string())?;
        controls[index].value = f64::from(value);
        Ok::<_, String>(())
    };
    change(controls, parameter, value)?;
    let other = match parameter {
        "chainPanLeft" => "chainPanRight",
        "chainPanRight" => "chainPanLeft",
        _ => return Ok(()),
    };
    if at(controls, "chainPanLinked").is_some_and(|i| controls[i].value == 1.0) {
        change(controls, other, 1.0 - value)?;
    }
    Ok(())
}
/// Show what the engine reports for every control of one node.
pub(super) fn publish(
    controls: &mut [Control],
    node: &str,
    read: &[LiveControl],
) -> Result<(), String> {
    let mut count = 0;
    for c in controls {
        if let Target::Native { node: n, parameter } = &c.target
            && n == node
        {
            let actual = read
                .iter()
                .find(|r| &r.target == parameter)
                .ok_or("Native control disappeared")?;
            c.value = f64::from(actual.value);
            c.display.clone_from(&actual.display);
            if !c.accepts(c.value) {
                return Err("Invalid backend readback".into());
            }
            count += 1;
        }
    }
    if count != read.len() {
        return Err("Native catalog changed during scalar edit".into());
    }
    Ok(())
}

/// One node to read on the owner thread while the audio thread plays the rig.
#[derive(Debug)]
pub struct ReadBack {
    session: String,
    node: String,
    engine: Engine,
    read: Option<Result<Vec<LiveControl>, String>>,
}
impl ReadBack {
    pub fn session(&self) -> &str {
        &self.session
    }
    /// Call without the rig lock.
    pub fn run(&mut self) {
        self.read = Some(self.engine.live_controls().map_err(|e| e.to_string()));
    }
}
impl Session {
    pub fn read_controls_later(&mut self) {
        self.read_later = true;
    }
    /// The next node whose controls were changed and not read yet.
    pub fn start_read_back(&mut self, keep_out: KeepAudioOut) -> Option<ReadBack> {
        let node = self.unread.pop_first()?;
        let Some(Processor::Native(engine)) = self.graph.processor_mut(&node) else {
            return None;
        };
        Some(ReadBack {
            session: self.state.session.clone(),
            engine: crate::render::live_handle(engine, keep_out),
            node,
            read: None,
        })
    }
    /// A capture that cannot be read back cannot be trusted to play on.
    pub fn finish_read_back(&mut self, read: ReadBack) -> Result<(), String> {
        let ReadBack {
            node, engine, read, ..
        } = read;
        drop(engine);
        let result = read
            .ok_or_else(|| "The controls were not read".to_owned())
            .flatten()
            .and_then(|read| publish(&mut Arc::make_mut(&mut self.state).controls, &node, &read));
        self.failed |= result.is_err();
        result
    }
}
