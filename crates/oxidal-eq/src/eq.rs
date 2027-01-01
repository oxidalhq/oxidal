// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! The equaliser's sound, in real units and with no plugin interface, so any
//! host can wrap it.
//!
//! Four bands in series: a low shelf, two bells and a high shelf. Each one is
//! a state-variable filter whose input, band and low signals are added up.
//! Its two states are what an analog filter would hold in its capacitors, so
//! they keep their meaning while the gain and frequency move. The energy in
//! them cannot grow by itself at any setting or speed of change; the working
//! is in `REFERENCES.md`. A filter that stores past samples with its own
//! coefficients has no such limit when those coefficients move.
//!
//! Sources for each part, and which parts are Oxidal's own, are in
//! `crates/oxidal-eq/REFERENCES.md`.
//! @see docs/native-eq.md

use core::f32::consts::{FRAC_1_SQRT_2, LN_2, TAU};

use oxidal_dsp::{Smoothed, db_to_gain, lerp};

/// Width of the two bells for each Width setting, in octaves between the two
/// frequencies where the gain is half the band's gain in decibels.
pub const WIDTH_OCTAVES: [f32; 3] = [0.7, 1.4, 2.8];
/// Time constant of every control's glide.
pub const GLIDE_MS: f32 = 12.0;
/// Shelf slope 1, the steepest shelf with no bump: 1/Q = √2 at every gain.
const SHELF_Q: f32 = FRAC_1_SQRT_2;
/// The glides advance once in this many frames. Between two advances every
/// filter value moves in a straight line, frame by frame.
const STEP: usize = 16;
/// Input beyond this, +60 dB over full scale, is held there. It keeps a
/// broken block before this one from overflowing the filters.
const INPUT_LIMIT: f32 = 1000.0;

/// What the player sets.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Settings {
    /// Gain and frequency of the low shelf, the two bells and the high shelf.
    pub bands: [BandSettings; 4],
    /// Width of both bells, in octaves.
    pub width_octaves: f32,
    pub level_db: f32,
}

/// One band's gain and frequency.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct BandSettings {
    pub gain_db: f32,
    pub hertz: f32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Shape {
    LowShelf,
    Bell,
    HighShelf,
}

const SHAPES: [Shape; 4] = [Shape::LowShelf, Shape::Bell, Shape::Bell, Shape::HighShelf];

/// The numbers one band filters with.
#[derive(Debug, Clone, Copy, PartialEq)]
struct Values {
    /// How far the states move in one frame: the tangent of half the angle.
    g: f32,
    /// Damping, 1/Q.
    k: f32,
    /// Shares of the input, band and low signals in the output.
    input: f32,
    band: f32,
    low: f32,
}

impl Values {
    fn new(shape: Shape, rate: f32, gain_db: f32, hertz: f32, octaves: f32) -> Self {
        // The square root of the band's gain. Exactly 1 at 0 dB, which makes
        // the band and low shares exactly 0.
        let a = db_to_gain(0.5 * gain_db);
        let angle = TAU * hertz.clamp(10.0, 0.45 * rate) / rate;
        let g = (0.5 * angle).tan();
        match shape {
            Shape::Bell => {
                // Octaves to 1/Q, with the width the digital filter loses
                // near the top of its range given back.
                let damping = 2.0 * (0.5 * LN_2 * octaves * angle / angle.sin()).sinh();
                let k = damping / a;
                Self {
                    g,
                    k,
                    input: 1.0,
                    band: k * (a * a - 1.0),
                    low: 0.0,
                }
            }
            Shape::LowShelf => {
                let k = 1.0 / SHELF_Q;
                Self {
                    g: g / a.sqrt(),
                    k,
                    input: 1.0,
                    band: k * (a - 1.0),
                    low: a * a - 1.0,
                }
            }
            Shape::HighShelf => {
                let k = 1.0 / SHELF_Q;
                Self {
                    g: g * a.sqrt(),
                    k,
                    input: a * a,
                    band: k * a * (1.0 - a),
                    low: 1.0 - a * a,
                }
            }
        }
    }

    fn between(self, to: Self, t: f32) -> Self {
        Self {
            g: lerp(self.g, to.g, t),
            k: lerp(self.k, to.k, t),
            input: lerp(self.input, to.input, t),
            band: lerp(self.band, to.band, t),
            low: lerp(self.low, to.low, t),
        }
    }

    /// The factor that solves both states of one frame together.
    fn solve(self) -> f32 {
        1.0 / (1.0 + self.g * (self.g + self.k))
    }
}

/// What one band remembers of one channel.
#[derive(Debug, Clone, Copy, Default)]
struct State {
    first: f32,
    second: f32,
}

impl State {
    fn next(&mut self, x: f32, values: Values, solve: f32) -> f32 {
        let band = (self.first + values.g * (x - self.second)) * solve;
        let rise = values.g * band;
        let low = self.second + rise;
        self.first = 2.0 * band - self.first;
        self.second = low + rise;
        values.input * x + values.band * band + values.low * low
    }
}

#[derive(Debug, Clone)]
struct Band<const N: usize> {
    shape: Shape,
    gain_db: Smoothed,
    /// Base-two logarithm of the frequency, so a sweep moves evenly in octaves.
    pitch: Smoothed,
    octaves: Smoothed,
    from: Values,
    to: Values,
    states: [State; N],
}

/// Moves a glide on and says whether it was still moving.
fn advance(value: &mut Smoothed) -> bool {
    let moving = value.current() != value.target();
    if moving {
        value.next();
    }
    moving
}

impl<const N: usize> Band<N> {
    fn new(shape: Shape, rate: f32) -> Self {
        let glide = |value| Smoothed::new(rate / STEP as f32, GLIDE_MS, value);
        let values = Values::new(shape, rate, 0.0, 1000.0, 1.0);
        Self {
            shape,
            gain_db: glide(0.0),
            pitch: glide(1000.0_f32.log2()),
            octaves: glide(1.0),
            from: values,
            to: values,
            states: [State::default(); N],
        }
    }

    fn set(&mut self, settings: BandSettings, octaves: f32) {
        self.gain_db.set(settings.gain_db);
        self.pitch.set(settings.hertz.max(1.0).log2());
        self.octaves.set(octaves);
    }

    fn values(&self, rate: f32) -> Values {
        Values::new(
            self.shape,
            rate,
            self.gain_db.current(),
            self.pitch.current().exp2(),
            self.octaves.current(),
        )
    }

    fn reset(&mut self, rate: f32) {
        for value in [&mut self.gain_db, &mut self.pitch, &mut self.octaves] {
            value.snap(value.target());
        }
        self.to = self.values(rate);
        self.from = self.to;
        self.states = [State::default(); N];
    }

    fn advance(&mut self, rate: f32) {
        self.from = self.to;
        let gain = advance(&mut self.gain_db);
        let pitch = advance(&mut self.pitch);
        let octaves = advance(&mut self.octaves);
        if gain || pitch || octaves {
            self.to = self.values(rate);
        }
    }

    /// Filters one channel. `done` is how much of the step has passed.
    fn run(&mut self, channel: usize, done: usize, samples: &mut [f32]) {
        let state = &mut self.states[channel];
        if self.from == self.to {
            let solve = self.to.solve();
            for sample in samples {
                *sample = state.next(*sample, self.to, solve);
            }
        } else {
            for (index, sample) in samples.iter_mut().enumerate() {
                let t = (done + index + 1) as f32 / STEP as f32;
                let values = self.from.between(self.to, t);
                *sample = state.next(*sample, values, values.solve());
            }
        }
    }
}

/// A four-band equaliser for `N` channels that share every setting.
#[derive(Debug, Clone)]
pub struct Eq<const N: usize> {
    rate: f32,
    bands: [Band<N>; 4],
    level_db: Smoothed,
    from: f32,
    to: f32,
    /// Frames passed in the current step. It carries over from block to
    /// block, so the block size does not change the sound.
    done: usize,
}

impl<const N: usize> Eq<N> {
    pub fn new(rate: f32, settings: Settings) -> Self {
        let mut eq = Self {
            rate,
            bands: SHAPES.map(|shape| Band::new(shape, rate)),
            level_db: Smoothed::new(rate / STEP as f32, GLIDE_MS, 0.0),
            from: 1.0,
            to: 1.0,
            done: 0,
        };
        eq.set(settings);
        eq.reset();
        eq
    }

    /// Takes new settings. Every control glides to them from where it is.
    pub fn set(&mut self, settings: Settings) {
        for (band, to) in self.bands.iter_mut().zip(settings.bands) {
            band.set(to, settings.width_octaves);
        }
        self.level_db.set(settings.level_db);
    }

    /// Forgets the sound so far and takes the newest settings at once.
    pub fn reset(&mut self) {
        for band in &mut self.bands {
            band.reset(self.rate);
        }
        self.level_db.snap(self.level_db.target());
        self.to = db_to_gain(self.level_db.current());
        self.from = self.to;
        self.done = 0;
    }

    pub fn process(&mut self, inputs: &[&[f32]], outputs: &mut [&mut [f32]]) {
        let frames = inputs[0].len();
        let mut begin = 0;
        while begin < frames {
            if self.done == 0 {
                for band in &mut self.bands {
                    band.advance(self.rate);
                }
                self.from = self.to;
                if advance(&mut self.level_db) {
                    self.to = db_to_gain(self.level_db.current());
                }
            }
            let end = (begin + STEP - self.done).min(frames);
            for channel in 0..N {
                let out = &mut outputs[channel][begin..end];
                for (out, x) in out.iter_mut().zip(&inputs[channel][begin..end]) {
                    *out = if x.is_finite() {
                        x.clamp(-INPUT_LIMIT, INPUT_LIMIT)
                    } else {
                        0.0
                    };
                }
                for band in &mut self.bands {
                    band.run(channel, self.done, out);
                }
                for (index, out) in out.iter_mut().enumerate() {
                    let t = (self.done + index + 1) as f32 / STEP as f32;
                    *out *= lerp(self.from, self.to, t);
                }
            }
            self.done = (self.done + end - begin) % STEP;
            begin = end;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use oxidal_dsp::Noise;

    /// The reason for this kind of filter: with no sound coming in, the
    /// energy in the states never grows, even when the settings jump to a
    /// random place on every frame with no glide.
    #[test]
    fn the_energy_in_a_band_never_grows_by_itself() {
        let mut noise = Noise::new(5);
        for shape in [Shape::LowShelf, Shape::Bell, Shape::HighShelf] {
            for rate in [44_100.0, 48_000.0, 96_000.0] {
                let mut state = State {
                    first: 1.0,
                    second: -1.0,
                };
                let mut energy = 2.0_f32;
                for _ in 0..20_000 {
                    let mut share = || 0.5 + 0.5 * noise.next();
                    let gain_db = -15.0 + 30.0 * share();
                    let hertz = 50.0 * 200.0_f32.powf(share());
                    let octaves = 0.7 + 2.1 * share();
                    let values = Values::new(shape, rate, gain_db, hertz, octaves);
                    state.next(0.0, values, values.solve());
                    let now = state.first * state.first + state.second * state.second;
                    // The second term is for numbers too small to round well.
                    let most = energy * (1.0 + 1.0e-6) + 1.0e-30;
                    assert!(now <= most, "{energy} to {now}");
                    energy = now;
                }
                assert!(energy < 1.0e-6, "{energy}");
            }
        }
    }
}
