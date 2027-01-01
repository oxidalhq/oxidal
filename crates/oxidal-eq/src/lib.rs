// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Oxidal EQ: a low shelf, two bells and a high shelf for a guitar or bass.
//! This file is the LV2 plugin; the sound is in [`eq`]. No latency.
//! @see docs/native-eq.md

pub mod eq;

use eq::{BandSettings, Eq, Settings, WIDTH_OCTAVES};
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
pub const LOW: usize = 0;
pub const LOW_FREQ: usize = 1;
pub const LOW_MID: usize = 2;
pub const LOW_MID_FREQ: usize = 3;
pub const HIGH_MID: usize = 4;
pub const HIGH_MID_FREQ: usize = 5;
pub const WIDTH: usize = 6;
pub const HIGH: usize = 7;
pub const HIGH_FREQ: usize = 8;
pub const LEVEL: usize = 9;

/// Every control input, in port order.
pub const CONTROLS: [Control; 10] = [
    control("low", -15.0, 15.0, 0.0),
    control("low_freq", 50.0, 400.0, 120.0),
    control("low_mid", -15.0, 15.0, 0.0),
    control("low_mid_freq", 100.0, 2000.0, 400.0),
    control("high_mid", -15.0, 15.0, 0.0),
    control("high_mid_freq", 500.0, 8000.0, 1600.0),
    control("width", 0.0, 2.0, 1.0),
    control("high", -15.0, 15.0, 0.0),
    control("high_freq", 1500.0, 10_000.0, 4000.0),
    control("level", -24.0, 12.0, 0.0),
];

/// Names of the width values, in order.
pub const WIDTHS: [&str; 3] = ["Narrow", "Normal", "Wide"];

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
    let band = |gain, frequency| BandSettings {
        gain_db: value(controls, gain),
        hertz: value(controls, frequency),
    };
    Settings {
        bands: [
            band(LOW, LOW_FREQ),
            band(LOW_MID, LOW_MID_FREQ),
            band(HIGH_MID, HIGH_MID_FREQ),
            band(HIGH, HIGH_FREQ),
        ],
        width_octaves: WIDTH_OCTAVES[value(controls, WIDTH).round() as usize],
        level_db: value(controls, LEVEL),
    }
}

/// The plugin: one equaliser across `N` channels.
#[derive(Debug, Clone)]
pub struct EqPlugin<const N: usize> {
    eq: Eq<N>,
    settings: Settings,
    started: bool,
}

impl<const N: usize> Plugin for EqPlugin<N> {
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
            eq: Eq::new(rate, settings),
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
            self.eq.set(settings);
        }
        // The first block after a start or reset takes its settings at once.
        if !self.started {
            self.started = true;
            self.eq.reset();
        }
        self.eq.process(inputs, outputs);
    }
}

oxidal_lv2_plugin::export!(
    EqPlugin<1> => c"urn:oxidal:plugin:eq#mono",
    EqPlugin<2> => c"urn:oxidal:plugin:eq#stereo",
);
