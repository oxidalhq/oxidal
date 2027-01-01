// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! The compressor's sound, in real units and with no plugin interface, so any
//! host can wrap it.
//!
//! It measures the input, not its own output. One peak level, taken from every
//! channel, goes through a soft-knee curve in decibels. The result is smoothed
//! in decibels: a peak hold that lets go at the release speed, then a lag at
//! the attack speed. The gain is then blended with the dry sound.
//!
//! Sources for each part, and which parts are Oxidal's own, are in
//! `crates/oxidal-compressor/REFERENCES.md`.
//! @see docs/native-compressor.md

use oxidal_dsp::{OnePole, Smoothed, db_to_gain, gain_to_db, lerp};

/// Threshold at the lowest Amount, in dB below full scale.
pub const HIGHEST_THRESHOLD_DB: f32 = -12.0;
/// How far Amount lowers the threshold over its whole range.
pub const THRESHOLD_TRAVEL_DB: f32 = 30.0;
/// Width of the bend in the curve, half on each side of the threshold.
pub const KNEE_DB: f32 = 10.0;
/// A steady note whose peak the detector hears at this level comes out as loud
/// as it went in, at every Amount and Ratio.
pub const REFERENCE_DB: f32 = -25.0;
/// The detector hears less below this, so the low strings do not turn the
/// whole guitar down. The sound itself is not filtered.
pub const LOW_CUT_HZ: f32 = 100.0;
/// Time constant for turning a knob.
const GLIDE_MS: f32 = 20.0;

/// What the player sets.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Settings {
    /// 0 to 1. Lowers the threshold and raises the make-up gain. 0 is off.
    pub amount: f32,
    /// Above the knee, the input rises this many dB for each dB out.
    pub ratio: f32,
    /// Time constant of turning down: 63 % of the way after this long.
    pub attack_ms: f32,
    /// Time constant of letting go. Attack comes on top of it.
    pub release_ms: f32,
    /// 0 to 1, dry to compressed.
    pub mix: f32,
    /// Output level in dB.
    pub level_db: f32,
}

/// The threshold in dB for an Amount of 0 to 1.
pub fn threshold_db(amount: f32) -> f32 {
    HIGHEST_THRESHOLD_DB - THRESHOLD_TRAVEL_DB * amount
}

/// How many dB a steady level is turned down. `slope` is `1 - 1 / ratio`.
pub fn reduction_db(level_db: f32, threshold_db: f32, slope: f32) -> f32 {
    let over = level_db - threshold_db;
    if over <= -0.5 * KNEE_DB {
        0.0
    } else if over < 0.5 * KNEE_DB {
        let into = over + 0.5 * KNEE_DB;
        slope * into * into / (2.0 * KNEE_DB)
    } else {
        slope * over
    }
}

/// How much a setting raises the sound: as much as the reference level is
/// turned down.
pub fn make_up_db(amount: f32, ratio: f32) -> f32 {
    reduction_db(REFERENCE_DB, threshold_db(amount), 1.0 - 1.0 / ratio)
}

/// A compressor for `N` channels that share one detector and one gain.
#[derive(Debug, Clone)]
pub struct Compressor<const N: usize> {
    rate: f32,
    low_cut: [OnePole; N],
    amount: Smoothed,
    slope: Smoothed,
    /// Share of the compressed sound. Amount 0 takes it to zero.
    mix: Smoothed,
    level: Smoothed,
    /// Share of the distance covered each frame.
    attack: f32,
    release: f32,
    /// Reduction less make-up, in dB: held at its peak, then smoothed.
    held_db: f32,
    smooth_db: f32,
}

/// Share of the remaining distance a one-pole smoother covers each frame.
fn share(rate: f32, milliseconds: f32) -> f32 {
    -(-1000.0 / (rate * milliseconds.max(0.01))).exp_m1()
}

impl<const N: usize> Compressor<N> {
    pub fn new(rate: f32, settings: Settings) -> Self {
        let mut low_cut = [OnePole::default(); N];
        for filter in &mut low_cut {
            filter.set_cutoff(rate, LOW_CUT_HZ);
        }
        let knob = Smoothed::new(rate, GLIDE_MS, 0.0);
        let mut compressor = Self {
            rate,
            low_cut,
            amount: knob,
            slope: knob,
            mix: knob,
            level: knob,
            attack: 1.0,
            release: 1.0,
            held_db: 0.0,
            smooth_db: 0.0,
        };
        compressor.set(settings);
        compressor.reset();
        compressor
    }

    /// Takes new settings. The sound glides to them from where it is.
    pub fn set(&mut self, settings: Settings) {
        self.amount.set(settings.amount);
        self.slope.set(1.0 - 1.0 / settings.ratio.max(1.0));
        self.mix.set(if settings.amount > 0.0 {
            settings.mix
        } else {
            0.0
        });
        self.level.set(db_to_gain(settings.level_db));
        self.attack = share(self.rate, settings.attack_ms);
        self.release = share(self.rate, settings.release_ms);
    }

    /// Forgets the sound so far and takes the newest settings at once.
    pub fn reset(&mut self) {
        for filter in &mut self.low_cut {
            filter.reset(0.0);
        }
        for knob in [
            &mut self.amount,
            &mut self.slope,
            &mut self.mix,
            &mut self.level,
        ] {
            knob.snap(knob.target());
        }
        let (amount, slope) = (self.amount.current(), self.slope.current());
        self.held_db = -reduction_db(REFERENCE_DB, threshold_db(amount), slope);
        self.smooth_db = self.held_db;
    }

    /// Hears one frame and returns the gain for every channel of it.
    pub fn next(&mut self, frame: [f32; N]) -> f32 {
        let mut peak = 0.0_f32;
        for (filter, x) in self.low_cut.iter_mut().zip(frame) {
            peak = peak.max(filter.highpass(x).abs());
        }
        let (threshold, slope) = (threshold_db(self.amount.next()), self.slope.next());
        // The make-up gain goes through the same smoothing as the reduction.
        // Turning Amount then moves both together, with no dip or jump.
        let goal = reduction_db(gain_to_db(peak), threshold, slope)
            - reduction_db(REFERENCE_DB, threshold, slope);
        self.held_db = goal.max(lerp(self.held_db, goal, self.release));
        self.smooth_db = lerp(self.smooth_db, self.held_db, self.attack);
        let compressed = db_to_gain(-self.smooth_db);
        // With no mix and no level change this is exactly one.
        (1.0 + self.mix.next() * (compressed - 1.0)) * self.level.next()
    }
}
