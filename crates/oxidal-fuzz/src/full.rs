// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! The Full voice: an even Drive, a lopsided clip set by Bias, and far less
//! of the harsh, off-key sound that digital clipping adds to high notes.
//! @see docs/native-fuzz.md
//! @see crates/oxidal-fuzz/REFERENCES.md

use oxidal_dsp::{OnePole, Smoothed, StateVariable};

/// A ringing guitar note of this size comes out near `OUTPUT` at every Drive, so Drive
/// sets the dirt and not the loudness.
const USUAL: f32 = 0.04;
const OUTPUT: f32 = 0.13;
/// Q of each section of a fourth and a sixth order Butterworth low-pass.
const RISE: [f32; 2] = [0.5412, 1.3066];
const FALL: [f32; 3] = [0.5176, std::f32::consts::FRAC_1_SQRT_2, 1.9319];
const GLIDE_MS: f32 = 10.0;

#[derive(Debug, Clone, Copy)]
pub struct Settings {
    pub drive: f32,
    pub tone: f32,
    pub mix: f32,
    pub level: f32,
    pub bias: f32,
}

#[derive(Debug, Clone, Copy, Default)]
struct Channel {
    rumble: OnePole,
    rise: [StateVariable; 2],
    fall: [StateVariable; 3],
    last: f32,
    offset: OnePole,
    tone: [OnePole; 2],
}

#[derive(Debug)]
pub struct Full {
    rate: f32,
    gain: Smoothed,
    makeup: Smoothed,
    bias: Smoothed,
    hertz: Smoothed,
    mix: Smoothed,
    level: Smoothed,
    channels: [Channel; 2],
}

/// Average of `x / sqrt(1 + x * x)` between two inputs, in closed form. The
/// average of a clip aliases much less than its value at one instant.
fn clip(from: f32, to: f32) -> f32 {
    (from + to) / ((1.0 + from * from).sqrt() + (1.0 + to * to).sqrt())
}

impl Full {
    pub fn new(rate: f32) -> Self {
        let glide = |value| Smoothed::new(rate, GLIDE_MS, value);
        let mut channel = Channel::default();
        channel.rumble.set_cutoff(rate, 40.0);
        channel.offset.set_cutoff(rate, 20.0);
        for (section, q) in channel.rise.iter_mut().zip(RISE) {
            section.set(2.0 * rate, 0.36 * rate, q);
        }
        for (section, q) in channel.fall.iter_mut().zip(FALL) {
            section.set(2.0 * rate, 0.36 * rate, q);
        }
        Self {
            rate,
            gain: glide(1.0),
            makeup: glide(1.0),
            bias: glide(0.0),
            hertz: glide(3000.0),
            mix: glide(0.0),
            level: glide(1.0),
            channels: [channel; 2],
        }
    }

    pub fn set(&mut self, settings: Settings, jump: bool) {
        // Drive is even in decibels, from 6 to 48 dB.
        let gain = 10.0_f32.powf((6.0 + 42.0 * settings.drive) / 20.0);
        let usual = USUAL * gain;
        let targets = [
            gain,
            OUTPUT * (1.0 + usual * usual).sqrt() / usual,
            4.0 * settings.bias * settings.bias,
            // Tone is even in octaves, from 500 Hz to 10 kHz.
            500.0 * 20.0_f32.powf(settings.tone),
            settings.mix,
            settings.level,
        ];
        let glides = [
            &mut self.gain,
            &mut self.makeup,
            &mut self.bias,
            &mut self.hertz,
            &mut self.mix,
            &mut self.level,
        ];
        for (glide, target) in glides.into_iter().zip(targets) {
            if jump {
                glide.snap(target);
            } else {
                glide.set(target);
            }
        }
        if jump {
            self.set_tone(self.hertz.current());
            for channel in &mut self.channels {
                channel.last = self.bias.current();
            }
        }
    }

    fn set_tone(&mut self, hertz: f32) {
        for channel in &mut self.channels {
            for pole in &mut channel.tone {
                pole.set_cutoff(self.rate, hertz);
            }
        }
    }

    /// One sample of every channel.
    pub fn process(&mut self, dry: [f32; 2], count: usize) -> [f32; 2] {
        let gain = self.gain.next();
        let makeup = self.makeup.next();
        let bias = self.bias.next();
        if !self.hertz.settled() {
            let hertz = self.hertz.next();
            self.set_tone(hertz);
        }
        let mix = self.mix.next();
        let level = self.level.next();
        let rest = bias / (1.0 + bias * bias).sqrt();
        let mut out = [0.0; 2];
        for ((channel, out), dry) in self.channels.iter_mut().zip(&mut out).zip(dry).take(count) {
            let mut clipped = 0.0;
            let x = channel.rumble.highpass(dry);
            // Twice the sample rate around the clip. The second input is
            // empty, so the first carries double.
            for mut half in [2.0 * x, 0.0] {
                for section in &mut channel.rise {
                    section.process(half);
                    half = section.low();
                }
                let driven = half * gain + bias;
                clipped = clip(channel.last, driven) - rest;
                channel.last = driven;
                for section in &mut channel.fall {
                    section.process(clipped);
                    clipped = section.low();
                }
            }
            let mut wet = channel.offset.highpass(clipped) * makeup;
            for pole in &mut channel.tone {
                wet = pole.lowpass(wet);
            }
            *out = ((dry * (1.0 - mix) + wet * mix) * level).clamp(-8.0, 8.0);
        }
        out
    }
}
