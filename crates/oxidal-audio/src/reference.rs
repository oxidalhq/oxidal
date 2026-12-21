// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Calibration reference: a built-in guitar phrase played into a rig in place of
//! the live input, and a loudness meter on the rig's output. Every preset hears
//! the same phrase at the same level, so their measured loudness can be evened
//! out. Allocation happens once, when the host stage is built.
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

/// Loudness of the rig's output while the reference riff plays.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct ReferenceReading {
    /// Seconds measured so far (the first second after starting is skipped).
    pub seconds: f32,
    /// Gated K-weighted loudness (LUFS) over those seconds; none until measured.
    pub lufs: Option<f32>,
}

const STRINGS: usize = 6;
/// Long enough for low E (82.4 Hz) up to 192 kHz.
const LINE: usize = 2400;
/// The phrase repeats every eight seconds.
const LOOP_SECONDS: f64 = 8.0;
/// Skip the first second: amps, compressors and delays settle.
pub const SETTLE_SECONDS: f64 = 1.0;
/// Loudness is collected in 100 ms pieces; four make one 400 ms gating block.
const PIECE_SECONDS: f64 = 0.1;
/// Two minutes of pieces, allocated once.
const PIECES: usize = 1200;
/// Raw peak of one loop when every pluck has amplitude 1. A test keeps the
/// phrase's real peak within 1 dB of the requested level.
const LOOP_PEAK: f32 = 2.6;
/// (start in seconds, frequency in Hz, sustain per period: low is muted,
/// picking strength from 0 to 1).
///
/// One phrase covers what players do: a full strummed chord left to ring,
/// palm-muted low notes, a power chord, firm single notes, a softly picked
/// arpeggio, held lead notes and short muted funk strokes. A sound that only
/// reacts to one of these (a gate, a swell, an envelope filter) is still heard.
const NOTES: &[(f64, f64, f32, f32)] = &[
    // Open E major, strummed hard and left to ring.
    (0.000, 82.41, 0.997, 1.0),
    (0.012, 123.47, 0.997, 1.0),
    (0.024, 164.81, 0.997, 1.0),
    (0.036, 207.65, 0.997, 1.0),
    (0.048, 246.94, 0.997, 1.0),
    (0.060, 329.63, 0.997, 1.0),
    // Palm-muted low E.
    (1.500, 82.41, 0.93, 1.0),
    (1.625, 82.41, 0.93, 1.0),
    (1.750, 82.41, 0.93, 1.0),
    (1.875, 82.41, 0.93, 1.0),
    // A5 power chord.
    (2.000, 110.00, 0.996, 1.0),
    (2.008, 164.81, 0.996, 1.0),
    (2.016, 220.00, 0.996, 1.0),
    // Firm single notes.
    (3.000, 196.00, 0.995, 0.9),
    (3.250, 220.00, 0.995, 0.9),
    (3.500, 246.94, 0.995, 0.9),
    (3.750, 293.66, 0.995, 0.9),
    // A minor arpeggio, picked softly.
    (4.000, 110.00, 0.997, 0.3),
    (4.250, 164.81, 0.997, 0.3),
    (4.500, 220.00, 0.997, 0.3),
    (4.750, 261.63, 0.997, 0.3),
    (5.000, 329.63, 0.997, 0.3),
    // Held lead notes higher up.
    (5.500, 392.00, 0.998, 0.8),
    (6.000, 440.00, 0.998, 0.8),
    // Short muted funk strokes on three high strings.
    (6.500, 277.18, 0.9, 0.7),
    (6.504, 349.23, 0.9, 0.7),
    (6.508, 415.30, 0.9, 0.7),
    (6.750, 277.18, 0.9, 0.7),
    (6.754, 349.23, 0.9, 0.7),
    (6.758, 415.30, 0.9, 0.7),
    (6.875, 277.18, 0.9, 0.7),
    (6.879, 349.23, 0.9, 0.7),
    (6.883, 415.30, 0.9, 0.7),
    // E5 to finish.
    (7.000, 82.41, 0.996, 1.0),
    (7.008, 123.47, 0.996, 1.0),
    (7.016, 164.81, 0.996, 1.0),
];

#[derive(Debug)]
struct Voice {
    line: Box<[f32]>,
    period: usize,
    position: usize,
    sustain: f32,
}

/// Karplus–Strong plucked strings playing the phrase above, deterministic and
/// identical on every unit.
#[derive(Debug)]
struct Riff {
    rate: f64,
    voices: Vec<Voice>,
    next_voice: usize,
    frame: u64,
    next_note: usize,
    amplitude: f32,
    noise: u32,
}
impl Riff {
    fn new(rate: u32) -> Self {
        Self {
            rate: f64::from(rate.max(1)),
            voices: (0..STRINGS)
                .map(|_| Voice {
                    line: vec![0.0; LINE].into_boxed_slice(),
                    period: 2,
                    position: 0,
                    sustain: 0.0,
                })
                .collect(),
            next_voice: 0,
            frame: 0,
            next_note: 0,
            amplitude: 0.0,
            noise: 0x1234_5678,
        }
    }
    fn restart(&mut self, peak_db: f32) {
        for voice in &mut self.voices {
            voice.line.fill(0.0);
            voice.sustain = 0.0;
        }
        self.frame = 0;
        self.next_note = 0;
        self.noise = 0x1234_5678;
        self.amplitude = 10f32.powf(peak_db / 20.0) / LOOP_PEAK;
    }
    fn pluck(&mut self, frequency: f64, sustain: f32, strength: f32) {
        let voice = &mut self.voices[self.next_voice];
        self.next_voice = (self.next_voice + 1) % STRINGS;
        voice.period = ((self.rate / frequency).round() as usize).clamp(2, LINE);
        voice.position = 0;
        voice.sustain = sustain;
        for sample in &mut voice.line[..voice.period] {
            // Deterministic noise burst, the string's initial shape.
            self.noise = self
                .noise
                .wrapping_mul(1_664_525)
                .wrapping_add(1_013_904_223);
            *sample = ((self.noise >> 9) as f32 / (1u32 << 23) as f32 * 2.0 - 1.0)
                * self.amplitude
                * strength;
        }
    }
    fn next(&mut self) -> f32 {
        let loop_frames = (LOOP_SECONDS * self.rate) as u64;
        let at = self.frame % loop_frames;
        if at == 0 {
            self.next_note = 0;
        }
        while let Some(&(start, frequency, sustain, strength)) = NOTES.get(self.next_note) {
            if ((start * self.rate) as u64) > at {
                break;
            }
            self.pluck(frequency, sustain, strength);
            self.next_note += 1;
        }
        self.frame += 1;
        let mut out = 0.0;
        for voice in &mut self.voices {
            if voice.sustain == 0.0 {
                continue;
            }
            let i = voice.position;
            let j = (i + 1) % voice.period;
            let value = voice.line[i];
            voice.line[i] = (value + voice.line[j]) * 0.5 * voice.sustain;
            voice.position = j;
            out += value;
        }
        out
    }
}

/// One direct-form-I biquad.
#[derive(Debug, Clone, Copy, Default)]
struct Biquad {
    b: [f64; 3],
    a: [f64; 2],
    x: [f64; 2],
    y: [f64; 2],
}
impl Biquad {
    fn run(&mut self, input: f64) -> f64 {
        let out = self.b[0] * input + self.b[1] * self.x[0] + self.b[2] * self.x[1]
            - self.a[0] * self.y[0]
            - self.a[1] * self.y[1];
        self.x = [input, self.x[0]];
        self.y = [out, self.y[0]];
        out
    }
}
/// ITU-R BS.1770 K-weighting at any sample rate: a high shelf, then a high pass.
fn k_weighting(rate: f64) -> [Biquad; 2] {
    let shelf = {
        let (f0, gain, q) = (
            1_681.974_450_955_533,
            3.999_843_853_973_347,
            0.707_175_236_955_419_6,
        );
        let k = (std::f64::consts::PI * f0 / rate).tan();
        let vh = 10f64.powf(gain / 20.0);
        let vb = vh.powf(0.499_666_774_154_541_6);
        let a0 = 1.0 + k / q + k * k;
        Biquad {
            b: [
                (vh + vb * k / q + k * k) / a0,
                2.0 * (k * k - vh) / a0,
                (vh - vb * k / q + k * k) / a0,
            ],
            a: [2.0 * (k * k - 1.0) / a0, (1.0 - k / q + k * k) / a0],
            ..Biquad::default()
        }
    };
    let high_pass = {
        let (f0, q) = (38.135_470_876_024_44, 0.500_327_037_323_877_3);
        let k = (std::f64::consts::PI * f0 / rate).tan();
        let a0 = 1.0 + k / q + k * k;
        Biquad {
            b: [1.0, -2.0, 1.0],
            a: [2.0 * (k * k - 1.0) / a0, (1.0 - k / q + k * k) / a0],
            ..Biquad::default()
        }
    };
    [shelf, high_pass]
}

/// The phrase, while active, and the loudness of what the rig makes of it.
#[derive(Debug)]
pub(crate) struct Reference {
    riff: Riff,
    active: bool,
    rate: f64,
    filters: [[Biquad; 2]; 2],
    frames: u64,
    /// Mean square of each finished 100 ms piece after the settling second.
    pieces: Box<[f64]>,
    finished: usize,
    piece_energy: f64,
    piece_frames: u64,
}
impl Reference {
    pub(crate) fn new(rate: u32) -> Self {
        Self {
            riff: Riff::new(rate),
            active: false,
            rate: f64::from(rate.max(1)),
            filters: [k_weighting(f64::from(rate.max(1))); 2],
            frames: 0,
            pieces: vec![0.0; PIECES].into_boxed_slice(),
            finished: 0,
            piece_energy: 0.0,
            piece_frames: 0,
        }
    }
    /// Starts the phrase from the top at `peak_db`, with a fresh measurement.
    pub(crate) fn start(&mut self, peak_db: f32) {
        self.riff.restart(peak_db);
        self.filters = [k_weighting(self.rate); 2];
        self.frames = 0;
        self.finished = 0;
        self.piece_energy = 0.0;
        self.piece_frames = 0;
        self.active = true;
    }
    pub(crate) fn stop(&mut self) {
        self.active = false;
    }
    pub(crate) fn active(&self) -> bool {
        self.active
    }
    /// Replaces the live input with the phrase.
    pub(crate) fn input(&mut self, left: &mut [f32], right: &mut [f32]) {
        if !self.active {
            return;
        }
        for (l, r) in left.iter_mut().zip(right.iter_mut()) {
            let sample = self.riff.next();
            *l = sample;
            *r = sample;
        }
    }
    /// Measures the rig's output, before Level, Boost or Mono.
    pub(crate) fn measure(&mut self, left: &[f32], right: &[f32]) {
        if !self.active {
            return;
        }
        let settle = (SETTLE_SECONDS * self.rate) as u64;
        let piece = ((PIECE_SECONDS * self.rate) as u64).max(1);
        for (l, r) in left.iter().zip(right) {
            let [lf, rf] = &mut self.filters;
            let l = lf.iter_mut().fold(f64::from(*l), |x, f| f.run(x));
            let r = rf.iter_mut().fold(f64::from(*r), |x, f| f.run(x));
            self.frames += 1;
            if self.frames <= settle || self.finished == self.pieces.len() {
                continue;
            }
            self.piece_energy += l * l + r * r;
            self.piece_frames += 1;
            if self.piece_frames == piece {
                self.pieces[self.finished] = self.piece_energy / piece as f64;
                self.finished += 1;
                self.piece_energy = 0.0;
                self.piece_frames = 0;
            }
        }
    }
    /// Gated loudness as in ITU-R BS.1770: 400 ms blocks that overlap by
    /// three quarters, without blocks under −70 LUFS and without blocks more
    /// than 10 LU under the average of the rest. Silence between notes and a
    /// slow swell's quiet start do not pull the reading down.
    fn gated(&self) -> Option<f64> {
        let pieces = &self.pieces[..self.finished];
        let blocks = || pieces.windows(4).map(|w| w.iter().sum::<f64>() / 4.0);
        let mean_above = |floor: f64| {
            let (sum, count) = blocks()
                .filter(|&block| block > floor)
                .fold((0.0, 0usize), |(sum, count), block| {
                    (sum + block, count + 1)
                });
            (count > 0).then(|| sum / count as f64)
        };
        let absolute = 10f64.powf((-70.0 + 0.691) / 10.0);
        let relative = mean_above(absolute)? * 0.1;
        mean_above(absolute.max(relative))
    }
    pub(crate) fn reading(&self) -> Option<ReferenceReading> {
        if !self.active {
            return None;
        }
        let settle = (SETTLE_SECONDS * self.rate) as u64;
        let measured = self.frames.saturating_sub(settle);
        Some(ReferenceReading {
            seconds: (measured as f64 / self.rate) as f32,
            lufs: self
                .gated()
                .map(|energy| (-0.691 + 10.0 * energy.log10()) as f32),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn measure(rate: u32, seconds: f64, gain: f32) -> ReferenceReading {
        let mut reference = Reference::new(rate);
        reference.start(-18.0);
        let mut remaining = (seconds * f64::from(rate)) as usize;
        while remaining > 0 {
            let n = remaining.min(64);
            let (mut l, mut r) = (vec![0.0; n], vec![0.0; n]);
            reference.input(&mut l, &mut r);
            for v in l.iter_mut().chain(r.iter_mut()) {
                *v *= gain;
            }
            reference.measure(&l, &r);
            remaining -= n;
        }
        reference.reading().unwrap()
    }
    #[test]
    fn the_phrase_is_deterministic_and_peaks_at_the_requested_level() {
        for rate in [44100, 48000, 96000] {
            let mut a = Riff::new(rate);
            let mut b = Riff::new(rate);
            a.restart(-18.0);
            b.restart(-18.0);
            let mut peak = 0.0f32;
            for _ in 0..rate * 8 {
                let (x, y) = (a.next(), b.next());
                assert_eq!(x.to_bits(), y.to_bits());
                peak = peak.max(x.abs());
            }
            let peak_db = 20.0 * peak.log10();
            assert!((peak_db + 18.0).abs() < 1.0, "{rate}: peak {peak_db}");
        }
    }
    #[test]
    fn loudness_tracks_gain_and_skips_the_settling_second() {
        let unity = measure(48000, 9.0, 1.0);
        assert!((unity.seconds - 8.0).abs() < 0.01);
        let quieter = measure(48000, 9.0, 0.5);
        // Half the amplitude is 6.02 dB less loudness.
        let difference = unity.lufs.unwrap() - quieter.lufs.unwrap();
        assert!((difference - 6.02).abs() < 0.05, "{difference}");
        assert_eq!(measure(48000, 0.5, 1.0).lufs, None);
        // The same phrase at another sample rate reads about the same.
        let other = measure(44100, 9.0, 1.0);
        assert!((other.lufs.unwrap() - unity.lufs.unwrap()).abs() < 1.0);
    }
    /// A sound with long gaps reads as loud as it is while it sounds, so Even
    /// out cannot turn it up by the length of its silences.
    #[test]
    fn long_silences_do_not_lower_the_reading() {
        let read = |sounding_seconds: usize| {
            let mut reference = Reference::new(48000);
            reference.start(-18.0);
            for block in 0..9 * 750 {
                let on = (750..750 * (1 + sounding_seconds)).contains(&block);
                let tone: Vec<f32> = (0..64)
                    .map(|i| {
                        let t = (block * 64 + i) as f32 / 48000.0;
                        if on {
                            0.1 * (t * 1000.0 * std::f32::consts::TAU).sin()
                        } else {
                            0.0
                        }
                    })
                    .collect();
                reference.measure(&tone, &tone);
            }
            reference.reading().unwrap().lufs.unwrap()
        };
        // Sounding for all eight measured seconds against only two of them:
        // a plain average would read 6 dB lower.
        let (always, briefly) = (read(8), read(2));
        assert!((always - briefly).abs() < 1.0, "{always} {briefly}");
    }
    #[test]
    fn k_weighting_matches_the_standard_at_48k() {
        // BS.1770 publishes these 48 kHz coefficients.
        let [shelf, high_pass] = k_weighting(48000.0);
        assert!((shelf.b[0] - 1.535_124_859_586_97).abs() < 1e-9);
        assert!((shelf.a[0] + 1.690_659_293_182_41).abs() < 1e-9);
        assert!((high_pass.a[0] + 1.990_047_454_833_98).abs() < 1e-9);
        assert!((high_pass.a[1] - 0.990_072_250_366_21).abs() < 1e-9);
    }
}
