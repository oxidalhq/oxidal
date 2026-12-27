// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Fourth-order Linkwitz–Riley crossover built from Butterworth sections.
//! Both integrators use the trapezoidal rule with frequency prewarping.
use std::f32::consts::SQRT_2;
#[derive(Clone, Copy, Debug)]
pub(super) struct Coefficients {
    g: f32,
    scale: f32,
}
impl Coefficients {
    pub fn new(rate: f64, cutoff: f32) -> Self {
        let g = (std::f64::consts::PI * f64::from(cutoff) / rate).tan() as f32;
        Self {
            g,
            scale: 1. / (1. + SQRT_2 * g + g * g),
        }
    }
}
#[derive(Default, Debug, Clone, Copy)]
pub(super) struct Section {
    band: f32,
    low: f32,
}
impl Section {
    pub fn split(&mut self, x: f32, c: Coefficients) -> [f32; 3] {
        let high = (x - (SQRT_2 + c.g) * self.band - self.low) * c.scale;
        let band = self.band + c.g * high;
        self.band = band + c.g * high;
        let low = self.low + c.g * band;
        self.low = low + c.g * band;
        [low, high, low - SQRT_2 * band + high]
    }
}
#[derive(Debug)]
pub(super) struct Ramp {
    v: f32,
    target: f32,
    left: u32,
    inc: f32,
    len: u32,
}
impl Ramp {
    pub fn new(rate: f64, v: f32) -> Self {
        Self {
            v,
            target: v,
            left: 0,
            inc: 0.,
            len: (rate * 0.025) as u32,
        }
    }
    pub fn to(&mut self, x: f32) {
        if self.target != x {
            self.target = x;
            self.left = self.len;
            self.inc = (x - self.v) / self.len as f32;
        }
    }
    pub fn next(&mut self) -> f32 {
        if self.left > 0 {
            self.left -= 1;
            if self.left == 0 {
                self.v = self.target
            } else {
                self.v += self.inc
            }
        }
        self.v
    }
    pub fn silent(&self) -> bool {
        self.left == 0 && self.v == 0.
    }
}
