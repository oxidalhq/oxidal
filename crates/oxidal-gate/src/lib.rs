// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Oxidal Gate: quiets hiss and hum between notes, at any place in the rig.
//! This file is the LV2 plugin; the sound is in [`gate`]. No latency.
//! @see docs/native-gate.md

pub mod gate;

use gate::{Gate, Settings};
use oxidal_lv2_plugin::Plugin;

/// One control input port.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Control {
    pub symbol: &'static str,
    pub minimum: f32,
    pub maximum: f32,
    pub default: f32,
}

const fn control(symbol: &'static str, minimum: f32, maximum: f32, default: f32) -> Control {
    Control {
        symbol,
        minimum,
        maximum,
        default,
    }
}

/// Port indexes, in the order of [`CONTROLS`].
pub const THRESHOLD: usize = 0;
pub const DEPTH: usize = 1;
pub const HOLD: usize = 2;
pub const RELEASE: usize = 3;

/// Every control input, in port order.
pub const CONTROLS: [Control; 4] = [
    control("threshold", -90.0, 0.0, -60.0),
    control("depth", 0.0, 90.0, 60.0),
    control("hold", 0.0, 500.0, 40.0),
    control("release", 5.0, 2000.0, 120.0),
];

fn value(controls: &[f32], index: usize) -> f32 {
    let control = CONTROLS[index];
    controls
        .get(index)
        .copied()
        .filter(|value| value.is_finite())
        .unwrap_or(control.default)
        .clamp(control.minimum, control.maximum)
}

fn settings(controls: &[f32]) -> Settings {
    Settings {
        threshold_db: value(controls, THRESHOLD),
        depth_db: value(controls, DEPTH),
        hold_ms: value(controls, HOLD),
        release_ms: value(controls, RELEASE),
    }
}

/// The plugin: one gate across `N` channels.
#[derive(Debug, Clone)]
pub struct GatePlugin<const N: usize> {
    gate: Gate<N>,
    settings: Settings,
    started: bool,
}

impl<const N: usize> Plugin for GatePlugin<N> {
    const CONTROLS: usize = CONTROLS.len();
    const CHANNELS: usize = N;

    fn new(sample_rate: f32) -> Self {
        let rate = if sample_rate.is_finite() {
            sample_rate.max(8000.0)
        } else {
            48_000.0
        };
        let settings = settings(&[]);
        Self {
            gate: Gate::new(rate, settings),
            settings,
            started: false,
        }
    }

    fn reset(&mut self) {
        self.started = false;
    }

    fn process(&mut self, controls: &[f32], inputs: &[&[f32]], outputs: &mut [&mut [f32]]) {
        let settings = settings(controls);
        if settings != self.settings {
            self.settings = settings;
            self.gate.set(settings);
        }
        // The first block after a start or reset takes its settings at once.
        if !self.started {
            self.started = true;
            self.gate.reset();
        }
        for frame in 0..inputs[0].len() {
            let x: [f32; N] = core::array::from_fn(|channel| {
                let x = inputs[channel][frame];
                if x.is_finite() { x } else { 0.0 }
            });
            let gain = self.gate.next(x);
            for (out, x) in outputs.iter_mut().zip(x) {
                out[frame] = x * gain;
            }
        }
    }
}

oxidal_lv2_plugin::export!(
    GatePlugin<1> => c"urn:oxidal:plugin:gate#mono",
    GatePlugin<2> => c"urn:oxidal:plugin:gate#stereo",
);
