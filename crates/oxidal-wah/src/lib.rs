// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Oxidal Wah: an original, zero-latency resonant wah filter that a player,
//! the picking or a steady sweep can move.
//! @see docs/native-wah.md

mod movement;

use movement::{Moving, Shape};
use oxidal_lv2_plugin::Plugin;

pub const CONTROLS: [&str; 4] = ["position", "resonance", "range", "mix"];

/// Controls added later. Their ports follow the audio ports.
pub const ADDED_CONTROLS: [&str; 10] = [
    "movement",
    "voice",
    "depth",
    "sensitivity",
    "attack",
    "release",
    "rate",
    "sync",
    "bpm",
    "division",
];

/// The plugin's defaults, added controls included. A preset saved before those
/// existed plays with them.
pub const DEFAULTS: [f32; 14] = [
    50.0, 45.0, 75.0, 100.0, 0.0, 0.0, 60.0, 50.0, 10.0, 150.0, 1.0, 0.0, 120.0, 6.0,
];

fn value(controls: &[f32], index: usize, min: f32, max: f32) -> f32 {
    controls
        .get(index)
        .copied()
        .filter(|value| value.is_finite())
        .unwrap_or(DEFAULTS[index])
        .clamp(min, max)
}

#[derive(Debug)]
pub struct Wah<const N: usize> {
    rate: f32,
    low: [f32; 2],
    band: [f32; 2],
    moving: Moving,
}

/// Centre frequency for a pedal at `position`, both from 0 to 1.
fn centre(position: f32, range: f32) -> f32 {
    350.0 * (2200.0_f32 / 350.0).powf(position * (0.4 + 0.8 * range))
}

impl<const N: usize> Plugin for Wah<N> {
    const CONTROLS: usize = CONTROLS.len();
    const CHANNELS: usize = N;
    const ADDED_CONTROLS: usize = ADDED_CONTROLS.len();

    fn new(sample_rate: f32) -> Self {
        let rate = if sample_rate.is_finite() {
            sample_rate.max(8000.0)
        } else {
            48000.0
        };
        Self {
            rate,
            low: [0.0; 2],
            band: [0.0; 2],
            moving: Moving::new(rate),
        }
    }

    fn reset(&mut self) {
        self.low = [0.0; 2];
        self.band = [0.0; 2];
        self.moving = Moving::new(self.rate);
    }

    fn process(&mut self, controls: &[f32], inputs: &[&[f32]], outputs: &mut [&mut [f32]]) {
        if self.moving.follow(controls) {
            self.process_moving(inputs, outputs);
            return;
        }
        let position = value(controls, 0, 0.0, 100.0) * 0.01;
        let resonance = value(controls, 1, 0.0, 100.0) * 0.01;
        let range = value(controls, 2, 0.0, 100.0) * 0.01;
        let mix = value(controls, 3, 0.0, 100.0) * 0.01;
        // Trapezoidal state-variable filter. Damping is inverse Q.
        // @see crates/oxidal-wah/REFERENCES.md
        let hz = centre(position, range);
        let g = (std::f32::consts::PI * hz.min(0.4 * self.rate) / self.rate).tan();
        let q = 0.7 + 4.3 * resonance;
        let a = 1.0 / (1.0 + g * (g + 1.0 / q));
        let b = g * a;
        let gain = q.sqrt().recip();
        for channel in 0..N {
            for (out, sample) in outputs[channel].iter_mut().zip(inputs[channel]) {
                let clean = if sample.is_finite() { *sample } else { 0.0 };
                let delta = clean - self.low[channel];
                let band = a * self.band[channel] + b * delta;
                let low = self.low[channel] + g * band;
                self.band[channel] = 2.0 * band - self.band[channel];
                self.low[channel] = 2.0 * low - self.low[channel];
                let filtered = band * gain;
                *out = (clean * (1.0 - mix) + filtered * mix).clamp(-8.0, 8.0);
            }
        }
    }
}

impl<const N: usize> Wah<N> {
    /// The same filter, on the same memory, with every setting gliding.
    fn process_moving(&mut self, inputs: &[&[f32]], outputs: &mut [&mut [f32]]) {
        for i in 0..inputs[0].len() {
            let mut clean = [0.0; 2];
            for (clean, input) in clean.iter_mut().zip(inputs) {
                if input[i].is_finite() {
                    *clean = input[i];
                }
            }
            let Shape {
                g,
                damping,
                gain,
                warmth,
                mix,
            } = self.moving.next(clean[0].abs().max(clean[1].abs()));
            let a = 1.0 / (1.0 + g * (g + damping));
            let b = g * a;
            for channel in 0..N {
                let clean = clean[channel];
                let delta = clean - self.low[channel];
                let band = a * self.band[channel] + b * delta;
                let low = self.low[channel] + g * band;
                self.band[channel] = 2.0 * band - self.band[channel];
                self.low[channel] = 2.0 * low - self.low[channel];
                let filtered = band * gain;
                // Rounds off the strong peak near 6 dB over full scale.
                let wet = filtered / (1.0 + warmth * filtered * filtered).sqrt();
                outputs[channel][i] = (clean * (1.0 - mix) + wet * mix).clamp(-8.0, 8.0);
            }
        }
    }
}

oxidal_lv2_plugin::export!(
    Wah<1> => c"urn:oxidal:plugin:wah#mono",
    Wah<2> => c"urn:oxidal:plugin:wah#stereo",
);

#[cfg(test)]
mod tests {
    use super::*;

    fn response(rate: f32, hz: f32, position: f32, resonance: f32) -> f32 {
        response_at(rate, hz, [position, resonance, 75.0, 100.0])
    }

    fn response_at(rate: f32, hz: f32, settings: [f32; 4]) -> f32 {
        let mut wah = Wah::<1>::new(rate);
        let input: Vec<_> = (0..8192)
            .map(|i| (i as f32 * std::f32::consts::TAU * hz / rate).sin() * 0.1)
            .collect();
        let mut output = vec![0.0; input.len()];
        wah.process(&settings, &[&input], &mut [&mut output]);
        let energy = |x: &[f32]| x[4096..].iter().map(|v| v * v).sum::<f32>();
        10.0 * (energy(&output) / energy(&input)).log10()
    }

    #[test]
    fn broad_wah_keeps_body_and_limits_the_upper_mid_peak() {
        for rate in [44100.0, 48000.0, 96000.0] {
            let broad = |hz| response_at(rate, hz, [48.0, 22.0, 65.0, 35.0]);
            let old = |hz| response_at(rate, hz, [85.0, 55.0, 75.0, 100.0]);
            let contrast = |f: &dyn Fn(f32) -> f32| f(1670.0) - f(220.0);
            eprintln!(
                "{rate} Hz: 1670 vs 220 Hz, old {:.1} dB, broad {:.1} dB",
                contrast(&old),
                contrast(&broad)
            );
            assert!(broad(220.0) > -4.0);
            assert!(contrast(&broad) < 3.0);
            for hz in [350.0, 550.0, 790.0, 1000.0, 1670.0, 2200.0, 3300.0] {
                assert!(broad(hz) < 1.5);
            }
        }
    }

    #[test]
    fn resonance_focuses_the_mid_position_and_sweep_moves_the_peak() {
        for rate in [44100.0, 48000.0, 96000.0] {
            let middle = response(rate, 880.0, 50.0, 55.0);
            let toe = response(rate, 880.0, 100.0, 55.0);
            let heel = response(rate, 880.0, 0.0, 55.0);
            let contrast = |q| response(rate, 880.0, 50.0, q) - response(rate, 220.0, 50.0, q);
            println!(
                "{rate}: heel {heel:.1}, middle {middle:.1}, toe {toe:.1} dB, contrast {:.1} -> {:.1}",
                contrast(10.0),
                contrast(90.0)
            );
            assert!(contrast(90.0) > contrast(10.0) + 6.0);
            assert!(middle > heel + 10.0 && middle > toe + 10.0);
            assert!(response(rate, 350.0, 0.0, 55.0) > middle - 1.0);
            assert!(response(rate, 2200.0, 100.0, 55.0) > middle - 1.0);
        }
    }
    #[test]
    fn dry_mix_is_bit_exact_and_filter_stays_bounded() {
        let input = [0.0, 0.25, -0.5, 1.0];
        let mut output = [0.0; 4];
        let mut plugin = Wah::<1>::new(48_000.0);
        plugin.process(&[50.0, 45.0, 75.0, 0.0], &[&input], &mut [&mut output]);
        assert_eq!(output, input);
        plugin.process(&[100.0, 100.0, 100.0, 100.0], &[&input], &mut [&mut output]);
        assert!(
            output
                .iter()
                .all(|value| value.is_finite() && value.abs() <= 8.0)
        );
    }
}
