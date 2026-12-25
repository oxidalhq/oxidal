// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Oxidal Filter: a low cut and a high cut in one block, each with its own
//! slope, sharing one resonance. No latency.
//! @see docs/native-filter.md

use oxidal_dsp::{Smoothed, StateVariable, db_to_gain};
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
pub const LOW_CUT: usize = 0;
pub const LOW_SLOPE: usize = 1;
pub const HIGH_CUT: usize = 2;
pub const HIGH_SLOPE: usize = 3;
pub const RESONANCE: usize = 4;
pub const LEVEL: usize = 5;

/// Every control input, in port order. A cut at the end of its range is off.
pub const CONTROLS: [Control; 6] = [
    control("low_cut", 20.0, 2000.0, 20.0),
    control("low_slope", 0.0, 2.0, 1.0),
    control("high_cut", 40.0, 20_000.0, 20_000.0),
    control("high_slope", 0.0, 2.0, 1.0),
    control("resonance", 0.0, 100.0, 0.0),
    control("level", -12.0, 12.0, 0.0),
];

/// Names of the slope values, in order.
pub const SLOPES: [&str; 3] = ["6 dB/oct", "12 dB/oct", "24 dB/oct"];

/// Frames between coefficient updates while a control moves.
const STEP: usize = 16;
/// Glide time of the frequency, resonance and level controls.
const GLIDE_MS: f32 = 12.0;
/// Crossfade time when a cut turns on or off or changes slope.
const FADE_MS: f32 = 10.0;
/// Resonance at 100 raises the corner by this many decibels.
const PEAK_DB: f32 = 12.0;
/// Section Q of second- and fourth-order Butterworth filters:
/// 1 / (2 cos θ), with θ = 45°, then 67.5° and 22.5°.
const Q2: f32 = core::f32::consts::FRAC_1_SQRT_2;
const Q4: [f32; 2] = [1.306_563, 0.541_196_1];

fn value(controls: &[f32], index: usize) -> f32 {
    let control = CONTROLS[index];
    controls
        .get(index)
        .copied()
        .filter(|value| value.is_finite())
        .unwrap_or(control.default)
        .clamp(control.minimum, control.maximum)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Shape {
    Off,
    Six,
    Twelve,
    TwentyFour,
}

impl Shape {
    fn new(on: bool, slope: f32) -> Self {
        match (on, slope.round() as i32) {
            (false, _) => Self::Off,
            (_, 0) => Self::Six,
            (_, 1) => Self::Twelve,
            _ => Self::TwentyFour,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Side {
    /// Removes what is below the corner.
    Low,
    /// Removes what is above the corner.
    High,
}

/// First-order section in the trapezoidal form, so its corner is exactly 3 dB
/// down at every sample rate.
#[derive(Debug, Clone, Copy, Default)]
struct FirstOrder {
    share: f32,
    state: f32,
}

impl FirstOrder {
    fn set(&mut self, rate: f32, hertz: f32) {
        let g = (core::f32::consts::PI * hertz / rate).tan();
        self.share = g / (1.0 + g);
    }

    fn low(&mut self, x: f32) -> f32 {
        let step = (x - self.state) * self.share;
        let low = self.state + step;
        self.state = low + step;
        low
    }
}

/// One set of filter states for one shape.
#[derive(Debug, Clone)]
struct Sections<const N: usize> {
    shape: Shape,
    pole: [FirstOrder; N],
    first: [StateVariable; N],
    second: [StateVariable; N],
}

impl<const N: usize> Sections<N> {
    fn new(shape: Shape) -> Self {
        Self {
            shape,
            pole: core::array::from_fn(|_| FirstOrder::default()),
            first: core::array::from_fn(|_| StateVariable::default()),
            second: core::array::from_fn(|_| StateVariable::default()),
        }
    }

    fn restart(&mut self, shape: Shape) {
        self.shape = shape;
        for channel in 0..N {
            self.pole[channel].state = 0.0;
            self.first[channel].reset();
            self.second[channel].reset();
        }
    }

    fn tune(&mut self, rate: f32, hertz: f32, peak: f32) {
        for channel in 0..N {
            match self.shape {
                Shape::Off => {}
                Shape::Six => self.pole[channel].set(rate, hertz),
                Shape::Twelve => self.first[channel].set(rate, hertz, Q2 * peak),
                Shape::TwentyFour => {
                    self.first[channel].set(rate, hertz, Q4[0] * peak);
                    self.second[channel].set(rate, hertz, Q4[1]);
                }
            }
        }
    }

    fn next(&mut self, side: Side, channel: usize, x: f32) -> f32 {
        let run = |filter: &mut StateVariable, x: f32| {
            filter.process(x);
            match side {
                Side::Low => filter.high(),
                Side::High => filter.low(),
            }
        };
        match self.shape {
            Shape::Off => x,
            Shape::Six => match side {
                Side::Low => x - self.pole[channel].low(x),
                Side::High => self.pole[channel].low(x),
            },
            Shape::Twelve => run(&mut self.first[channel], x),
            Shape::TwentyFour => {
                let x = run(&mut self.first[channel], x);
                run(&mut self.second[channel], x)
            }
        }
    }
}

/// A low cut or a high cut. A change of shape fades from the old sections to
/// new ones, so neither turning on nor changing slope clicks.
#[derive(Debug, Clone)]
struct Cut<const N: usize> {
    side: Side,
    now: Sections<N>,
    old: Sections<N>,
    /// Share of `now` in the output, 0 to 1.
    fade: f32,
    /// Base-two logarithm of the corner, so a sweep moves evenly in octaves.
    pitch: Smoothed,
}

impl<const N: usize> Cut<N> {
    fn new(side: Side, rate: f32) -> Self {
        Self {
            side,
            now: Sections::new(Shape::Off),
            old: Sections::new(Shape::Off),
            fade: 1.0,
            // The value advances once per coefficient step.
            pitch: Smoothed::new(rate / STEP as f32, GLIDE_MS, 10.0),
        }
    }

    fn aim(&mut self, shape: Shape, hertz: f32, first: bool) {
        // A cut that is turning off keeps its corner while it fades out.
        if shape != Shape::Off {
            if first || (self.now.shape == Shape::Off && self.fade >= 1.0) {
                self.pitch.snap(hertz.log2());
            } else {
                self.pitch.set(hertz.log2());
            }
        }
        if first {
            self.now.restart(shape);
            self.fade = 1.0;
        } else if shape != self.now.shape && self.fade >= 1.0 {
            core::mem::swap(&mut self.now, &mut self.old);
            self.now.restart(shape);
            self.fade = 0.0;
        }
    }

    fn tune(&mut self, rate: f32, peak: f32) {
        let hertz = self.pitch.next().exp2().min(0.45 * rate);
        self.now.tune(rate, hertz, peak);
        if self.fade < 1.0 {
            self.old.tune(rate, hertz, peak);
        }
    }

    fn run(&mut self, channel: usize, samples: &mut [f32], fade_step: f32) {
        if self.fade >= 1.0 {
            if self.now.shape != Shape::Off {
                for sample in samples {
                    *sample = self.now.next(self.side, channel, *sample);
                }
            }
            return;
        }
        let mut fade = self.fade;
        for sample in samples {
            fade = (fade + fade_step).min(1.0);
            let new = self.now.next(self.side, channel, *sample);
            let old = self.old.next(self.side, channel, *sample);
            // A smooth start and end, so the fade itself has no corner.
            *sample = old + (new - old) * fade * fade * (3.0 - 2.0 * fade);
        }
    }
}

#[derive(Debug, Clone)]
pub struct Filter<const N: usize> {
    rate: f32,
    low: Cut<N>,
    high: Cut<N>,
    peak: Smoothed,
    gain: Smoothed,
    started: bool,
}

impl<const N: usize> Plugin for Filter<N> {
    const CONTROLS: usize = CONTROLS.len();
    const CHANNELS: usize = N;

    fn new(sample_rate: f32) -> Self {
        let rate = if sample_rate.is_finite() {
            sample_rate.max(8000.0)
        } else {
            48_000.0
        };
        Self {
            rate,
            low: Cut::new(Side::Low, rate),
            high: Cut::new(Side::High, rate),
            peak: Smoothed::new(rate / STEP as f32, GLIDE_MS, 1.0),
            gain: Smoothed::new(rate, GLIDE_MS, 1.0),
            started: false,
        }
    }

    fn reset(&mut self) {
        self.started = false;
    }

    fn process(&mut self, controls: &[f32], inputs: &[&[f32]], outputs: &mut [&mut [f32]]) {
        // The first block after a start or reset takes its settings at once.
        let first = !self.started;
        self.started = true;
        let low = value(controls, LOW_CUT);
        let high = value(controls, HIGH_CUT);
        let shape = |on, index| Shape::new(on, value(controls, index));
        let peak = db_to_gain(PEAK_DB * value(controls, RESONANCE) * 0.01);
        let level = value(controls, LEVEL);
        let gain = if level == 0.0 { 1.0 } else { db_to_gain(level) };
        if first {
            self.peak.snap(peak);
            self.gain.snap(gain);
        } else {
            self.peak.set(peak);
            self.gain.set(gain);
        }
        let frames = inputs[0].len();
        let fade_step = 1000.0 / (FADE_MS * self.rate);
        let mut begin = 0;
        while begin < frames {
            let end = (begin + STEP).min(frames);
            let restart = first && begin == 0;
            self.low.aim(
                shape(low > CONTROLS[LOW_CUT].minimum, LOW_SLOPE),
                low,
                restart,
            );
            self.high.aim(
                shape(high < CONTROLS[HIGH_CUT].maximum, HIGH_SLOPE),
                high,
                restart,
            );
            let peak = self.peak.next();
            self.low.tune(self.rate, peak);
            self.high.tune(self.rate, peak);
            for channel in 0..N {
                let out = &mut outputs[channel][begin..end];
                for (out, x) in out.iter_mut().zip(&inputs[channel][begin..end]) {
                    *out = if x.is_finite() { *x } else { 0.0 };
                }
                self.low.run(channel, out, fade_step);
                self.high.run(channel, out, fade_step);
            }
            for cut in [&mut self.low, &mut self.high] {
                cut.fade = (cut.fade + fade_step * (end - begin) as f32).min(1.0);
            }
            for frame in begin..end {
                let gain = self.gain.next();
                for out in outputs.iter_mut().take(N) {
                    out[frame] *= gain;
                }
            }
            begin = end;
        }
    }
}

oxidal_lv2_plugin::export!(
    Filter<1> => c"urn:oxidal:plugin:filter#mono",
    Filter<2> => c"urn:oxidal:plugin:filter#stereo",
);
