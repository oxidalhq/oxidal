// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Oxidal Fuzz: a compact, original waveshaping fuzz for guitar and synth.
//!
//! Drive controls the amount of waveshaping, Tone is a post-fuzz one-pole
//! tilt, and Mix blends the processed signal with the untouched input. The
//! Full voice adds Bias and lives in its own module.
//! @see docs/native-fuzz.md

mod full;

use full::{Full, Settings};
use oxidal_dsp::Smoothed;
use oxidal_lv2_plugin::Plugin;

pub const CONTROLS: [&str; 4] = ["drive", "tone", "mix", "level"];

/// Controls added later. Their ports follow the audio ports.
pub const ADDED_CONTROLS: [&str; 2] = ["voice", "bias"];

fn value(controls: &[f32], index: usize, default: f32, min: f32, max: f32) -> f32 {
    controls
        .get(index)
        .copied()
        .filter(|value| value.is_finite())
        .unwrap_or(default)
        .clamp(min, max)
}

#[derive(Debug)]
pub struct Fuzz<const N: usize> {
    rate: f32,
    tone_state: [f32; 2],
    /// How far the sound has moved from Classic (0) to Full (1).
    fade: Smoothed,
    full: Full,
    started: bool,
}

impl<const N: usize> Plugin for Fuzz<N> {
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
            tone_state: [0.0; 2],
            fade: Smoothed::new(rate, 5.0, 0.0),
            full: Full::new(rate),
            started: false,
        }
    }

    fn reset(&mut self) {
        *self = Self::new(self.rate);
    }

    fn process(&mut self, controls: &[f32], inputs: &[&[f32]], outputs: &mut [&mut [f32]]) {
        let drive = value(controls, 0, 55.0, 0.0, 100.0);
        let tone = value(controls, 1, 55.0, 0.0, 100.0) * 0.01;
        let mix = value(controls, 2, 75.0, 0.0, 100.0) * 0.01;
        let level = 10.0_f32.powf(value(controls, 3, 0.0, -24.0, 6.0) / 20.0);
        let voice = value(controls, 4, 0.0, 0.0, 1.0).round();
        let bias = value(controls, 5, 25.0, 0.0, 100.0) * 0.01;
        let first = !self.started;
        self.started = true;
        if first {
            self.fade.snap(voice);
        }
        self.fade.set(voice);
        let was_classic = self.fade.current() == 0.0;
        let classic = Classic {
            drive: drive * 0.08,
            tone,
            mix,
            level,
        };
        if was_classic && voice == 0.0 {
            for channel in 0..N {
                let state = &mut self.tone_state[channel];
                for (out, sample) in outputs[channel].iter_mut().zip(inputs[channel]) {
                    *out = classic.process(finite(*sample), state);
                }
            }
            return;
        }
        if was_classic {
            self.full = Full::new(self.rate);
        }
        // Full starts on its settings when it was silent, and glides after.
        let settings = Settings {
            drive: drive * 0.01,
            tone,
            mix,
            level,
            bias,
        };
        self.full.set(settings, was_classic || first);
        for i in 0..inputs[0].len() {
            let mut dry = [0.0; 2];
            for (dry, input) in dry.iter_mut().zip(inputs) {
                *dry = finite(input[i]);
            }
            let fade = self.fade.next();
            let full = self.full.process(dry, N);
            for channel in 0..N {
                let old = classic.process(dry[channel], &mut self.tone_state[channel]);
                outputs[channel][i] = old + (full[channel] - old) * fade;
            }
        }
    }
}

fn finite(sample: f32) -> f32 {
    if sample.is_finite() { sample } else { 0.0 }
}

/// The first voice, kept sample for sample.
#[derive(Debug, Clone, Copy)]
struct Classic {
    drive: f32,
    tone: f32,
    mix: f32,
    level: f32,
}

impl Classic {
    fn process(self, clean: f32, state: &mut f32) -> f32 {
        let shaped = (clean * (1.0 + self.drive * 8.0)).tanh();
        let bright = shaped * (0.45 + self.tone * 0.55);
        let filtered = *state + self.tone * (bright - *state);
        *state = filtered;
        ((clean * (1.0 - self.mix) + filtered * self.mix) * self.level).clamp(-8.0, 8.0)
    }
}

oxidal_lv2_plugin::export!(
    Fuzz<1> => c"urn:oxidal:plugin:fuzz#mono",
    Fuzz<2> => c"urn:oxidal:plugin:fuzz#stereo",
);

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dry_mix_is_bit_exact_and_extremes_are_finite() {
        let input = [0.0, 0.25, -0.5, 1.0];
        let mut output = [0.0; 4];
        let mut plugin = Fuzz::<1>::new(48_000.0);
        plugin.process(&[100.0, 0.0, 0.0, 0.0], &[&input], &mut [&mut output]);
        assert_eq!(output, input);
        plugin.process(&[100.0, 100.0, 100.0, 6.0], &[&input], &mut [&mut output]);
        assert!(
            output
                .iter()
                .all(|value| value.is_finite() && value.abs() <= 8.0)
        );
    }
}
