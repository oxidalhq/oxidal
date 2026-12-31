// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! What moves the wah, and the filter settings that follow from it.
//! @see docs/native-wah.md

use std::f32::consts::PI;

use oxidal_dsp::{
    EnvelopeFollower, Lfo, QUARTER_NOTE_DIVISION, Smoothed, TEMPO_DIVISIONS, db_to_gain,
    gain_to_db, lerp,
};

use crate::{centre, value};

/// Samples between new filter settings. They glide in a straight line between.
const STEP: usize = 16;
/// How long the picking is averaged, to tell a new pick from a ringing note.
const AVERAGE_MS: f32 = 300.0;
/// About -50 dB. Hiss below this does not move the wah.
const QUIET: f32 = 0.003;
/// Peak of the Vocal voice above the dry signal.
const VOCAL_PEAK_DB: f32 = 9.0;
/// Toe-down frequency, where the Vocal peak is widest.
const TOE_HZ: f32 = 2200.0;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Movement {
    Pedal,
    Touch,
    Sweep,
}

/// Filter settings for one sample.
#[derive(Debug, Clone, Copy, Default)]
pub(crate) struct Shape {
    pub(crate) g: f32,
    /// Inverse of Q.
    pub(crate) damping: f32,
    pub(crate) gain: f32,
    /// How much the peak is rounded off; none in the Classic voice.
    pub(crate) warmth: f32,
    pub(crate) mix: f32,
}

#[derive(Debug)]
pub(crate) struct Moving {
    rate: f32,
    started: bool,
    /// The filter plays the fixed Classic settings and nothing here runs.
    resting: bool,
    movement: Movement,
    /// Gliding settings, from 0 to 1. Depth runs from -1 to 1.
    position: Smoothed,
    resonance: Smoothed,
    range: Smoothed,
    mix: Smoothed,
    depth: Smoothed,
    /// Shares of Touch, Sweep and the Vocal voice.
    touch: Smoothed,
    sweep: Smoothed,
    vocal: Smoothed,
    /// The size of the string's swing, its recent average, and how far the
    /// picking has opened the wah.
    peaks: EnvelopeFollower,
    average: EnvelopeFollower,
    opening: EnvelopeFollower,
    sensitivity: f32,
    lfo: Lfo,
    now: Shape,
    /// Where the glide ends, reached exactly, and its size per sample.
    end: Shape,
    change: Shape,
    left: usize,
}

impl Moving {
    pub(crate) fn new(rate: f32) -> Self {
        let glide = || Smoothed::new(rate / STEP as f32, 10.0, 0.0);
        let mut peaks = EnvelopeFollower::default();
        peaks.set_times(rate, 0.5, 30.0);
        let mut average = EnvelopeFollower::default();
        average.set_times(rate / STEP as f32, AVERAGE_MS, AVERAGE_MS);
        Self {
            rate,
            started: false,
            resting: true,
            movement: Movement::Pedal,
            position: glide(),
            resonance: glide(),
            range: glide(),
            mix: glide(),
            depth: glide(),
            touch: glide(),
            sweep: glide(),
            vocal: glide(),
            peaks,
            average,
            opening: EnvelopeFollower::default(),
            sensitivity: 0.0,
            lfo: Lfo::default(),
            now: Shape::default(),
            end: Shape::default(),
            change: Shape::default(),
            left: 0,
        }
    }

    fn settings(&mut self) -> [&mut Smoothed; 8] {
        [
            &mut self.position,
            &mut self.resonance,
            &mut self.range,
            &mut self.mix,
            &mut self.depth,
            &mut self.touch,
            &mut self.sweep,
            &mut self.vocal,
        ]
    }

    /// Takes the newest controls. False while the wah is a still Classic
    /// filter, which needs none of this.
    pub(crate) fn follow(&mut self, controls: &[f32]) -> bool {
        let movement = match value(controls, 4, 0.0, 2.0).round() as u8 {
            0 => Movement::Pedal,
            1 => Movement::Touch,
            _ => Movement::Sweep,
        };
        let vocal = value(controls, 5, 0.0, 1.0) >= 0.5;
        let mix = value(controls, 3, 0.0, 100.0) * 0.01;
        // A sweep starts from Position each time it is switched on.
        if movement == Movement::Sweep
            && (self.movement != movement || (mix > 0.0 && self.mix.target() == 0.0))
        {
            self.lfo.set_phase(0.0);
        }
        self.movement = movement;
        let still = movement == Movement::Pedal && !vocal;
        let targets = [
            value(controls, 0, 0.0, 100.0) * 0.01,
            value(controls, 1, 0.0, 100.0) * 0.01,
            value(controls, 2, 0.0, 100.0) * 0.01,
            mix,
            value(controls, 6, -100.0, 100.0) * 0.01,
            f32::from(movement == Movement::Touch),
            f32::from(movement == Movement::Sweep),
            f32::from(vocal),
        ];
        let jump = !self.started || (self.resting && still);
        for (setting, target) in self.settings().into_iter().zip(targets) {
            if jump {
                setting.snap(target);
            } else {
                setting.set(target);
            }
        }
        if jump {
            self.resting = still;
        } else if self.resting {
            // Leave from the settings the fixed filter was using.
            self.resting = false;
            self.end = self.shape(0.0);
            self.left = 0;
        } else if still && self.settings().iter().all(|setting| setting.settled()) {
            self.resting = true;
        }
        if self.resting {
            self.started = true;
            return false;
        }
        self.sensitivity = value(controls, 7, 0.0, 100.0) * 0.01;
        self.opening.set_times(
            self.rate / STEP as f32,
            value(controls, 8, 1.0, 500.0),
            value(controls, 9, 20.0, 2000.0),
        );
        let hertz = if value(controls, 11, 0.0, 1.0) >= 0.5 {
            let division = value(controls, 13, 0.0, 12.0).round() as usize;
            let quarters = TEMPO_DIVISIONS
                .get(division)
                .unwrap_or(&TEMPO_DIVISIONS[QUARTER_NOTE_DIVISION])
                .1;
            value(controls, 12, 40.0, 240.0) / (60.0 * quarters)
        } else {
            value(controls, 10, 0.05, 10.0)
        };
        self.lfo.set_rate(self.rate / STEP as f32, hertz);
        if !self.started {
            self.started = true;
            self.end = self.shape(0.0);
        }
        true
    }

    /// The filter settings with the pedal moved by `moved`, from 0 to 1.
    fn shape(&self, moved: f32) -> Shape {
        let position = (self.position.current() + self.depth.current() * moved).clamp(0.0, 1.0);
        let hz = centre(position, self.range.current());
        let vocal = self.vocal.current();
        let resonance = self.resonance.current();
        let classic_q = 0.7 + 4.3 * resonance;
        // The peak keeps its height and narrows towards the heel.
        // @see crates/oxidal-wah/REFERENCES.md
        let vocal_q = (0.9 + 2.4 * resonance) * (TOE_HZ / hz).max(0.5).powf(0.75);
        Shape {
            g: (PI * hz.min(0.4 * self.rate) / self.rate).tan(),
            damping: lerp(classic_q.recip(), vocal_q.recip(), vocal),
            gain: lerp(
                classic_q.sqrt().recip(),
                db_to_gain(VOCAL_PEAK_DB) / vocal_q,
                vocal,
            ),
            warmth: 0.25 * vocal,
            mix: self.mix.current(),
        }
    }

    /// How far the picking opens the wah, from 0 to 1. A pick stands out from
    /// the recent average whatever the guitar's level, so the wah opens for it
    /// and closes again while the note rings.
    fn picked(&mut self, peak: f32) -> f32 {
        let average = self.average.process(peak);
        let above = gain_to_db(peak / (average + QUIET));
        let open = ((above + 12.0 * self.sensitivity - 4.0) / 10.0).clamp(0.0, 1.0);
        self.opening.process(open * open * (3.0 - 2.0 * open))
    }

    /// The settings for the next sample. `level` is the size of the input.
    pub(crate) fn next(&mut self, level: f32) -> Shape {
        let peak = self.peaks.process(level);
        if self.left == 0 {
            for setting in self.settings() {
                setting.next();
            }
            let swept = 0.5 - 0.5 * (std::f32::consts::TAU * self.lfo.advance()).cos();
            let moved = self.touch.current() * self.picked(peak) + self.sweep.current() * swept;
            self.now = self.end;
            self.end = self.shape(moved);
            let part = |to: f32, from: f32| (to - from) / STEP as f32;
            self.change = Shape {
                g: part(self.end.g, self.now.g),
                damping: part(self.end.damping, self.now.damping),
                gain: part(self.end.gain, self.now.gain),
                warmth: part(self.end.warmth, self.now.warmth),
                mix: part(self.end.mix, self.now.mix),
            };
            self.left = STEP;
        }
        self.left -= 1;
        self.now.g += self.change.g;
        self.now.damping += self.change.damping;
        self.now.gain += self.change.gain;
        self.now.warmth += self.change.warmth;
        self.now.mix += self.change.mix;
        self.now
    }
}
