// SPDX-FileCopyrightText: 2027 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Puts back the brightness that a shift moves.
//! A guitar's treble falls away above a corner set by its pickups and strings.
//! Reading the audio faster or slower moves that corner with the notes. Each
//! section moves it back, with a zero at the moved corner and a pole at the
//! original one. See docs/native-pitch.md for the measured effect.
const CORNER: f64 = 2200.;
const SECTIONS: usize = 3;

#[derive(Clone, Copy, Debug)]
pub(super) struct Correction {
    x0: f32,
    x1: f32,
    y1: f32,
}
impl Correction {
    pub fn new(rate: f64, ratio: f64) -> Self {
        // More than an octave of correction would mostly raise noise.
        let moved = (CORNER * ratio.clamp(0.5, 2.)).min(rate * 0.45);
        let warp = |hz: f64| 1. / (std::f64::consts::PI * hz / rate).tan();
        let (zero, pole) = (warp(moved), warp(CORNER));
        let scale = 1. / (1. + pole);
        Self {
            x0: ((1. + zero) * scale) as f32,
            x1: ((1. - zero) * scale) as f32,
            y1: ((1. - pole) * scale) as f32,
        }
    }
}
#[derive(Clone, Copy, Debug, Default)]
pub(super) struct Tone([(f32, f32); SECTIONS]);
impl Tone {
    pub fn next(&mut self, mut x: f32, c: Correction) -> f32 {
        for (before, after) in &mut self.0 {
            let y = c.x0 * x + c.x1 * *before - c.y1 * *after;
            *before = x;
            *after = if y.abs() < 1e-20 { 0. } else { y };
            x = y;
        }
        x
    }
}
