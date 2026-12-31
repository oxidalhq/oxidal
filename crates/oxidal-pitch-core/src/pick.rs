// SPDX-FileCopyrightText: 2027 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Hears a new pick over notes that are still ringing.
//! A pick is bright, so watch the treble of the last millisecond. A low string
//! already gives one bright pulse per turn, so compare it with the loudest
//! pulse over a time longer than one turn of a low B.

/// How far the treble must rise above the pulses before it.
const RISE: f64 = 3.;
/// Milliseconds to look back, leaving out the newest while a pick is rising.
const LOOK: usize = 40;
const SKIP: usize = 3;

#[derive(Debug)]
pub(super) struct Picks {
    keep: f64,
    fast: f64,
    previous: f64,
    treble: f64,
    now: f64,
    /// The loudest treble in each recent millisecond, oldest overwritten first.
    loudest: [f64; LOOK],
    slot: usize,
    left: u32,
    millisecond: u32,
    before: f64,
}
impl Picks {
    pub fn new(rate: f64) -> Self {
        let millisecond = (rate * 0.001) as u32;
        Self {
            keep: (-std::f64::consts::TAU * 1500. / rate).exp(),
            fast: 1. / (rate * 0.001),
            previous: 0.,
            treble: 0.,
            now: 0.,
            loudest: [0.; LOOK],
            slot: 0,
            left: millisecond,
            millisecond,
            before: 0.,
        }
    }
    pub fn heard(&mut self, x: f64) -> bool {
        self.treble = x - self.previous + self.keep * self.treble;
        self.previous = x;
        self.now += (self.treble * self.treble - self.now) * self.fast;
        let peak = &mut self.loudest[self.slot];
        *peak = peak.max(self.now);
        self.left -= 1;
        if self.left == 0 {
            self.left = self.millisecond;
            self.slot = (self.slot + 1) % LOOK;
            self.loudest[self.slot] = 0.;
            self.before = (1..LOOK - SKIP)
                .map(|k| self.loudest[(self.slot + k) % LOOK])
                .fold(0., f64::max);
        }
        self.now > 1e-7 && self.now > self.before * RISE
    }
}
