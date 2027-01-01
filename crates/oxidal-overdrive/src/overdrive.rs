// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! The overdrive's sound, in real units and with no plugin interface, so any
//! host can wrap it.
//!
//! A copy of the signal loses its low end, is made louder and is clipped
//! softly. That copy is added to the clean signal, so picking and low notes
//! stay clear under the dirt. A tone filter then sets the brightness. Drive also
//! turns the sum down by a fixed amount, so it changes the dirt and not the
//! volume.
//!
//! The clean signal takes the same path as the clipped copy, apart from the
//! clip itself. Both are delayed alike, so adding them leaves no notches.
//!
//! Sources for each part, and which parts are Oxidal's own, are in
//! `crates/oxidal-overdrive/REFERENCES.md`.
//! @see docs/native-overdrive.md

use oxidal_dsp::{OnePole, Smoothed, StateVariable, db_to_gain, soft_clip};

/// Most the clipped copy can add: the peak level of a hard pick. Much
/// lower, and the clean peak of a normal note would stand out of the clipped
/// copy, so hard playing would sound cleaner than soft playing.
pub const CEILING: f32 = 0.2;
/// Drive turns the sum down so that a tone of this peak level would keep its
/// size. Chosen so that Oxidal's test phrase at its usual level, -18 dB peak,
/// keeps its loudness.
const USUAL: f32 = 0.015;
/// Brings that note out about as loud as it went in, as measured.
const EVEN: f32 = 1.55;
/// Q of each section of a fourth and a sixth order Butterworth low-pass.
const RISE: [f32; 2] = [0.5412, 1.3066];
const FALL: [f32; 3] = [0.5176, core::f32::consts::FRAC_1_SQRT_2, 1.9319];
/// Corner of both low-passes around the clip. Three octaves above the highest
/// fretted note, and far enough under half of 44.1 kHz to stop most folding.
const BAND_HZ: f32 = 12_000.0;
/// Tone turns what lies above this up and the rest down, or the reverse. Most
/// notes of a guitar have their pitch below it: the twelfth fret of the high E
/// string is 659 Hz.
const TILT_HZ: f32 = 700.0;
/// Always rounds off the top, two octaves above the highest fretted note.
const FIZZ_HZ: f32 = 5_000.0;
/// Takes away any steady offset, two octaves below the low E of a guitar.
const OFFSET_HZ: f32 = 20.0;
const GLIDE_MS: f32 = 5.0;
/// Nothing louder than this goes in or comes out.
pub const LIMIT: f32 = 8.0;

/// What the player sets.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Settings {
    /// Gain into the clip, in dB.
    pub drive_db: f32,
    /// Treble over bass after the clip, with the turning point at 700 Hz.
    pub tone_db: f32,
    /// The clipped copy loses what lies below this.
    pub body_hz: f32,
    /// Output level.
    pub level_db: f32,
}

/// Two smoothers in a row, so a jump starts as gently as it ends.
#[derive(Debug, Clone, Copy)]
struct Glide(Smoothed, Smoothed);

impl Glide {
    fn new(rate: f32) -> Self {
        let smoothed = Smoothed::new(rate, GLIDE_MS, 0.0);
        Self(smoothed, smoothed)
    }

    fn set(&mut self, target: f32) {
        self.0.set(target);
    }

    fn arrive(&mut self) {
        let target = self.0.target();
        self.0.snap(target);
        self.1.snap(target);
    }

    fn value(&self) -> f32 {
        self.1.current()
    }

    /// Advances one frame. False once it has arrived.
    fn moves(&mut self) -> bool {
        if self.1.current() == self.0.target() {
            return false;
        }
        let target = self.0.next();
        self.1.set(target);
        self.1.next();
        true
    }
}

#[derive(Debug, Clone, Copy, Default)]
struct Channel {
    rise: [StateVariable; 2],
    body: OnePole,
    last_clean: f32,
    last_driven: f32,
    tilt: OnePole,
    fizz: OnePole,
    fall: [StateVariable; 3],
    offset: OnePole,
}

/// A soft overdrive for `N` channels, each clipped on its own.
#[derive(Debug, Clone)]
pub struct Overdrive<const N: usize> {
    rate: f32,
    /// Steps around the clip for each sample.
    steps: usize,
    drive_db: Glide,
    tone_db: Glide,
    /// Octaves above 1 Hz, so a glide is even to the ear.
    body: Glide,
    level_db: Glide,
    /// Gain into the clip over the clip's ceiling.
    push: f32,
    /// Half of Tone as a factor: the treble gets it and the bass loses it.
    tilt: f32,
    /// Level, and what Drive takes back.
    out: f32,
    empty: Channel,
    channels: [Channel; N],
}

/// Average of `soft_clip` between two inputs, in closed form. The average of
/// a clip aliases much less than its value at one instant.
fn average_clip(from: f32, to: f32) -> f32 {
    (from + to) / ((1.0 + from * from).sqrt() + (1.0 + to * to).sqrt())
}

impl<const N: usize> Overdrive<N> {
    pub fn new(rate: f32, settings: Settings) -> Self {
        // At least 176.4 kHz around the clip at every usual sample rate.
        let steps = if rate < 70_000.0 { 4 } else { 2 };
        let fast = rate * steps as f32;
        let mut empty = Channel::default();
        for (section, q) in empty.rise.iter_mut().zip(RISE) {
            section.set(fast, BAND_HZ, q);
        }
        for (section, q) in empty.fall.iter_mut().zip(FALL) {
            section.set(fast, BAND_HZ, q);
        }
        empty.tilt.set_cutoff(fast, TILT_HZ);
        empty.fizz.set_cutoff(fast, FIZZ_HZ);
        empty.offset.set_cutoff(rate, OFFSET_HZ);
        let glide = Glide::new(rate);
        let mut overdrive = Self {
            rate,
            steps,
            drive_db: glide,
            tone_db: glide,
            body: glide,
            level_db: glide,
            push: 1.0,
            tilt: 1.0,
            out: 1.0,
            empty,
            channels: [empty; N],
        };
        overdrive.set(settings);
        overdrive.reset();
        overdrive
    }

    /// Takes new settings. The sound glides to them from where it is.
    pub fn set(&mut self, settings: Settings) {
        self.drive_db.set(settings.drive_db);
        self.tone_db.set(settings.tone_db);
        self.body.set(settings.body_hz.max(1.0).log2());
        self.level_db.set(settings.level_db);
    }

    /// Forgets the sound so far and takes the newest settings at once.
    pub fn reset(&mut self) {
        for glide in [
            &mut self.drive_db,
            &mut self.tone_db,
            &mut self.body,
            &mut self.level_db,
        ] {
            glide.arrive();
        }
        self.channels = [self.empty; N];
        self.apply();
    }

    /// Turns the glides' present values into gains and filter settings.
    fn apply(&mut self) {
        let gain = db_to_gain(self.drive_db.value());
        self.push = gain / CEILING;
        let usual = USUAL + CEILING * soft_clip(USUAL * self.push);
        self.out = db_to_gain(self.level_db.value()) * USUAL * EVEN / usual;
        let fast = self.rate * self.steps as f32;
        self.tilt = db_to_gain(0.5 * self.tone_db.value());
        let body = self.body.value().exp2();
        for channel in &mut self.channels {
            channel.body.set_cutoff(fast, body);
        }
    }

    /// Hears one frame and returns it overdriven.
    pub fn next(&mut self, frame: [f32; N]) -> [f32; N] {
        let glides = [
            &mut self.drive_db,
            &mut self.tone_db,
            &mut self.body,
            &mut self.level_db,
        ];
        let mut moving = false;
        for glide in glides {
            moving |= glide.moves();
        }
        if moving {
            self.apply();
        }
        let mut output = [0.0; N];
        for ((channel, x), y) in self.channels.iter_mut().zip(frame).zip(&mut output) {
            let x = if x.is_finite() {
                x.clamp(-LIMIT, LIMIT)
            } else {
                0.0
            };
            let mut slow = 0.0;
            for step in 0..self.steps {
                // Only the first step has a sample, so it carries them all.
                let mut clean = if step == 0 {
                    x * self.steps as f32
                } else {
                    0.0
                };
                for section in &mut channel.rise {
                    section.process(clean);
                    clean = section.low();
                }
                let driven = channel.body.highpass(clean) * self.push;
                // Averaging delays by half a step, so the clean part is
                // averaged too.
                let sum = 0.5 * (channel.last_clean + clean)
                    + CEILING * average_clip(channel.last_driven, driven);
                channel.last_clean = clean;
                channel.last_driven = driven;
                let low = channel.tilt.lowpass(sum);
                slow = channel
                    .fizz
                    .lowpass(low / self.tilt + (sum - low) * self.tilt);
                for section in &mut channel.fall {
                    section.process(slow);
                    slow = section.low();
                }
            }
            *y = (channel.offset.highpass(slow) * self.out).clamp(-LIMIT, LIMIT);
        }
        output
    }
}
