// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Oxidal Compressor: evens out loud and quiet playing. This file is the LV2
//! plugin; the sound is in [`compressor`]. No latency.
//! @see docs/native-compressor.md

pub mod compressor;

use compressor::{Compressor, Settings};
use oxidal_lv2_plugin::Plugin;

/// Samples are held inside this, 40 dB over full scale, so a broken input
/// cannot make the output overflow.
const LARGEST_SAMPLE: f32 = 100.0;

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
pub const AMOUNT: usize = 0;
pub const RATIO: usize = 1;
pub const ATTACK: usize = 2;
pub const RELEASE: usize = 3;
pub const MIX: usize = 4;
pub const LEVEL: usize = 5;

/// Every control input, in port order.
pub const CONTROLS: [Control; 6] = [
    control("amount", 0.0, 100.0, 40.0),
    control("ratio", 1.5, 20.0, 4.0),
    control("attack", 0.5, 100.0, 10.0),
    control("release", 30.0, 1000.0, 150.0),
    control("mix", 0.0, 100.0, 100.0),
    control("level", -24.0, 12.0, 0.0),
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
        amount: value(controls, AMOUNT) * 0.01,
        ratio: value(controls, RATIO),
        attack_ms: value(controls, ATTACK),
        release_ms: value(controls, RELEASE),
        mix: value(controls, MIX) * 0.01,
        level_db: value(controls, LEVEL),
    }
}

/// The plugin: one compressor across `N` channels.
#[derive(Debug, Clone)]
pub struct CompressorPlugin<const N: usize> {
    compressor: Compressor<N>,
    settings: Settings,
    started: bool,
}

impl<const N: usize> Plugin for CompressorPlugin<N> {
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
            compressor: Compressor::new(rate, settings),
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
            self.compressor.set(settings);
        }
        // The first block after a start or reset takes its settings at once.
        if !self.started {
            self.started = true;
            self.compressor.reset();
        }
        for frame in 0..inputs[0].len() {
            let x: [f32; N] = core::array::from_fn(|channel| {
                let x = inputs[channel][frame];
                if x.is_finite() {
                    x.clamp(-LARGEST_SAMPLE, LARGEST_SAMPLE)
                } else {
                    0.0
                }
            });
            let gain = self.compressor.next(x);
            for (out, x) in outputs.iter_mut().zip(x) {
                out[frame] = x * gain;
            }
        }
    }
}

oxidal_lv2_plugin::export!(
    CompressorPlugin<1> => c"urn:oxidal:plugin:compressor#mono",
    CompressorPlugin<2> => c"urn:oxidal:plugin:compressor#stereo",
);
