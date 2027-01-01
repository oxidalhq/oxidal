// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! The gate's sound, in real units and with no plugin interface, so any host
//! can wrap it.
//!
//! One peak level, taken from every channel, opens the gate at the threshold.
//! The gate closes after the level has stayed under a slightly lower
//! threshold for a whole listening window and then for the hold time. The
//! gain moves in decibels, so a closing gate fades evenly to the ear.
//!
//! Sources for each part, and which parts are Oxidal's own, are in
//! `crates/oxidal-gate/REFERENCES.md`.
//! @see docs/native-gate.md

use oxidal_dsp::{OnePole, db_to_gain};

/// The gate closes this far under the level that opens it. Half the
/// amplitude, as in Oxidal's guitar input gate.
pub const CLOSE_BELOW_DB: f32 = 6.0;
/// The level is the highest peak of this many milliseconds. One whole cycle
/// of the lowest note of a seven-string guitar (61.7 Hz) lasts 16.2 ms, so a
/// steady note shows its peak in every window.
pub const WINDOW_MS: f32 = 17.0;
/// Time constant of the opening, in decibels. From the deepest setting, 90 dB,
/// the gain is within 1 dB of fully open after ln(90) = 4.5 of these: 0.9 ms.
const OPEN_MS: f32 = 0.2;
/// The detector hears less below this, so rumble and offset do not hold the
/// gate open. The sound itself is not filtered.
const RUMBLE_HZ: f32 = 40.0;
/// Closer than this to its goal, the gain settles there. Too small to hear.
const SETTLED_DB: f32 = 0.001;

/// What the player sets.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Settings {
    /// Peak level that opens the gate, in dB below full scale.
    pub threshold_db: f32,
    /// How much quieter a closed gate is, in dB. Zero turns the gate off.
    pub depth_db: f32,
    /// How long the gate waits before it starts to close.
    pub hold_ms: f32,
    /// Time constant of the closing: 63 % of the depth after this long.
    pub release_ms: f32,
}

/// A noise gate for `N` channels that share one detector and one gain.
#[derive(Debug, Clone)]
pub struct Gate<const N: usize> {
    rate: f32,
    rumble: [OnePole; N],
    open_at: f32,
    close_at: f32,
    depth_db: f32,
    /// Frames under the closing level before the gate closes.
    wait: u32,
    /// Frames since the level last reached the closing level.
    quiet: u32,
    open: bool,
    opening: f32,
    closing: f32,
    /// Where the gain is now, in dB: 0 is open, `-depth_db` is closed.
    gain_db: f32,
    gain: f32,
}

/// Share of the remaining distance a one-pole smoother covers each frame.
fn share(rate: f32, milliseconds: f32) -> f32 {
    1.0 - (-1000.0 / (rate * milliseconds.max(0.01))).exp()
}

impl<const N: usize> Gate<N> {
    /// Starts closed, so noise is not let through when a preset loads.
    pub fn new(rate: f32, settings: Settings) -> Self {
        let mut rumble = [OnePole::default(); N];
        for filter in &mut rumble {
            filter.set_cutoff(rate, RUMBLE_HZ);
        }
        let mut gate = Self {
            rate,
            rumble,
            open_at: 1.0,
            close_at: 1.0,
            depth_db: 0.0,
            wait: 0,
            quiet: 0,
            open: false,
            opening: share(rate, OPEN_MS),
            closing: 1.0,
            gain_db: 0.0,
            gain: 1.0,
        };
        gate.set(settings);
        gate.reset();
        gate
    }

    /// Takes new settings. The gain glides to them from where it is.
    pub fn set(&mut self, settings: Settings) {
        self.open_at = db_to_gain(settings.threshold_db);
        self.close_at = db_to_gain(settings.threshold_db - CLOSE_BELOW_DB);
        self.depth_db = settings.depth_db.max(0.0);
        self.wait = ((WINDOW_MS + settings.hold_ms.max(0.0)) * 0.001 * self.rate) as u32;
        self.closing = share(self.rate, settings.release_ms);
    }

    /// Forgets the sound so far and closes at once.
    pub fn reset(&mut self) {
        for filter in &mut self.rumble {
            filter.reset(0.0);
        }
        self.open = false;
        self.quiet = 0;
        self.gain_db = -self.depth_db;
        self.gain = db_to_gain(self.gain_db);
    }

    /// Whether the gate is letting the sound through.
    pub fn is_open(&self) -> bool {
        self.open
    }

    /// Hears one frame and returns the gain for every channel of it.
    pub fn next(&mut self, frame: [f32; N]) -> f32 {
        let mut peak = 0.0_f32;
        for (filter, x) in self.rumble.iter_mut().zip(frame) {
            peak = peak.max(filter.highpass(x).abs());
        }
        if peak >= self.open_at {
            self.open = true;
        }
        if peak >= self.close_at {
            self.quiet = 0;
        } else {
            self.quiet = self.quiet.saturating_add(1);
            if self.quiet > self.wait {
                self.open = false;
            }
        }
        let (goal, share) = if self.open {
            (0.0, self.opening)
        } else {
            (-self.depth_db, self.closing)
        };
        // The gain in dB becomes a factor only while it moves.
        if self.gain_db != goal {
            self.gain_db += (goal - self.gain_db) * share;
            if (goal - self.gain_db).abs() < SETTLED_DB {
                self.gain_db = goal;
            }
            self.gain = db_to_gain(self.gain_db);
        }
        self.gain
    }
}
