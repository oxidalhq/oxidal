// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Oxidal Overdrive: soft clipping added to the clean guitar.
//! This file is the LV2 plugin; the sound is in [`overdrive`].
//! @see docs/native-overdrive.md

pub mod overdrive;

use overdrive::{Overdrive, Settings};
use oxidal_dsp::lerp;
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
pub const DRIVE: usize = 0;
pub const TONE: usize = 1;
pub const BODY: usize = 2;
pub const LEVEL: usize = 3;

/// Every control input, in port order.
pub const CONTROLS: [Control; 4] = [
    control("drive", 0.0, 100.0, 35.0),
    control("tone", 0.0, 100.0, 50.0),
    control("body", 0.0, 100.0, 30.0),
    control("level", -24.0, 12.0, 0.0),
];

/// Gain into the clip at Drive 0 and 100, in dB.
const DRIVE_DB: [f32; 2] = [0.0, 36.0];
/// Treble over bass at Tone 0 and 100, in dB. At 50 both are left alone.
const TONE_DB: [f32; 2] = [-10.0, 10.0];
/// Lowest sound that is driven, at Body 0 and 100: three octaves.
const BODY_HZ: [f32; 2] = [480.0, 60.0];

fn value(controls: &[f32], index: usize) -> f32 {
    let control = CONTROLS[index];
    controls
        .get(index)
        .copied()
        .filter(|value| value.is_finite())
        .unwrap_or(control.default)
        .clamp(control.minimum, control.maximum)
}

/// Turns the controls into real units: Drive and Tone evenly in decibels,
/// Body evenly in octaves.
pub fn settings(controls: &[f32]) -> Settings {
    let part = |index| value(controls, index) * 0.01;
    Settings {
        drive_db: lerp(DRIVE_DB[0], DRIVE_DB[1], part(DRIVE)),
        tone_db: lerp(TONE_DB[0], TONE_DB[1], part(TONE)),
        body_hz: BODY_HZ[0] * (BODY_HZ[1] / BODY_HZ[0]).powf(part(BODY)),
        level_db: value(controls, LEVEL),
    }
}

/// The plugin: one overdrive for each of `N` channels.
#[derive(Debug, Clone)]
pub struct OverdrivePlugin<const N: usize> {
    overdrive: Overdrive<N>,
    controls: [f32; CONTROLS.len()],
    started: bool,
}

impl<const N: usize> Plugin for OverdrivePlugin<N> {
    const CONTROLS: usize = CONTROLS.len();
    const CHANNELS: usize = N;

    fn new(sample_rate: f32) -> Self {
        let rate = if sample_rate.is_finite() {
            sample_rate.max(8000.0)
        } else {
            48_000.0
        };
        let controls = CONTROLS.map(|control| control.default);
        Self {
            overdrive: Overdrive::new(rate, settings(&controls)),
            controls,
            started: false,
        }
    }

    fn reset(&mut self) {
        self.started = false;
    }

    fn process(&mut self, controls: &[f32], inputs: &[&[f32]], outputs: &mut [&mut [f32]]) {
        let controls = core::array::from_fn(|index| value(controls, index));
        if controls != self.controls {
            self.controls = controls;
            self.overdrive.set(settings(&controls));
        }
        // The first block after a start or reset takes its settings at once.
        if !self.started {
            self.started = true;
            self.overdrive.reset();
        }
        for frame in 0..inputs[0].len() {
            let y = self
                .overdrive
                .next(core::array::from_fn(|channel| inputs[channel][frame]));
            for (out, y) in outputs.iter_mut().zip(y) {
                out[frame] = y;
            }
        }
    }
}

oxidal_lv2_plugin::export!(
    OverdrivePlugin<1> => c"urn:oxidal:plugin:overdrive#mono",
    OverdrivePlugin<2> => c"urn:oxidal:plugin:overdrive#stereo",
);
