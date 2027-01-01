// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Oxidal Hum: learns mains hum while the guitar is quiet and takes it away,
//! also under a note. This file is the LV2 plugin; the sound is in [`hum`].
//! No latency.
//! @see docs/native-hum.md

pub mod hum;

use hum::{Hum, Mains, Settings};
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
pub const MAINS: usize = 0;
pub const AMOUNT: usize = 1;
pub const HARMONICS: usize = 2;
pub const THRESHOLD: usize = 3;

/// Every control input, in port order.
pub const CONTROLS: [Control; 4] = [
    control("mains", 0.0, 2.0, 0.0),
    control("amount", 0.0, 100.0, 100.0),
    control("harmonics", 1.0, 32.0, 16.0),
    control("threshold", -90.0, -20.0, -50.0),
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
        mains: match value(controls, MAINS).round() as u32 {
            1 => Mains::Fifty,
            2 => Mains::Sixty,
            _ => Mains::Auto,
        },
        amount: value(controls, AMOUNT) * 0.01,
        harmonics: value(controls, HARMONICS).round() as usize,
        threshold_db: value(controls, THRESHOLD),
    }
}

/// The plugin: one hum remover across `N` channels.
#[derive(Debug, Clone)]
pub struct HumPlugin<const N: usize> {
    hum: Hum<N>,
    /// As created, for a restart.
    new: Hum<N>,
    settings: Settings,
}

impl<const N: usize> Plugin for HumPlugin<N> {
    const CONTROLS: usize = CONTROLS.len();
    const CHANNELS: usize = N;

    fn new(sample_rate: f32) -> Self {
        let rate = if sample_rate.is_finite() {
            sample_rate.clamp(8000.0, 768_000.0)
        } else {
            48_000.0
        };
        let settings = settings(&[]);
        let hum = Hum::new(rate, settings);
        Self {
            new: hum.clone(),
            hum,
            settings,
        }
    }

    fn reset(&mut self) {
        self.hum.clone_from(&self.new);
        self.hum.set(self.settings);
    }

    fn process(&mut self, controls: &[f32], inputs: &[&[f32]], outputs: &mut [&mut [f32]]) {
        let settings = settings(controls);
        if settings != self.settings {
            self.settings = settings;
            self.hum.set(settings);
        }
        for frame in 0..inputs[0].len() {
            let x: [f32; N] = core::array::from_fn(|channel| {
                let x = inputs[channel][frame];
                if x.is_finite() { x } else { 0.0 }
            });
            for (out, y) in outputs.iter_mut().zip(self.hum.next(x)) {
                out[frame] = y;
            }
        }
    }
}

oxidal_lv2_plugin::export!(
    HumPlugin<1> => c"urn:oxidal:plugin:hum#mono",
    HumPlugin<2> => c"urn:oxidal:plugin:hum#stereo",
);
