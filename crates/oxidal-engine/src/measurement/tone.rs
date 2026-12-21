// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Relative band energy and crest factor of the offline mono fold.
//! @see docs/factory-collection.md
use std::f64::consts::{SQRT_2, TAU};

const HZ: [u32; 7] = [125, 250, 500, 1000, 2000, 4000, 8000];

struct Band {
    gain: f64,
    feedback: f64,
    decay: f64,
    first: f64,
    second: f64,
    energy: f64,
}

impl Band {
    fn new(hz: u32, rate: u32) -> Self {
        // Unity peak band-pass, Q = sqrt(2) for octave spacing.
        let w = TAU * f64::from(hz) / f64::from(rate);
        let alpha = w.sin() / (2.0 * SQRT_2);
        Self {
            gain: alpha / (1.0 + alpha),
            feedback: 2.0 * w.cos() / (1.0 + alpha),
            decay: (alpha - 1.0) / (1.0 + alpha),
            first: 0.0,
            second: 0.0,
            energy: 0.0,
        }
    }

    fn push(&mut self, sample: f64) {
        let input = sample * self.gain;
        let y = input + self.first;
        self.first = self.second + self.feedback * y;
        self.second = self.decay * y - input;
        self.energy += y * y;
    }
}

pub(super) struct Profile {
    bands: [Band; 7],
    energy: f64,
    peak: f64,
    count: u64,
    settling: usize,
}

impl Profile {
    pub(super) fn new(rate: u32) -> Self {
        Self {
            bands: HZ.map(|hz| Band::new(hz, rate)),
            energy: 0.0,
            peak: 0.0,
            count: 0,
            settling: (oxidal_audio::reference::SETTLE_SECONDS * f64::from(rate)) as usize,
        }
    }

    pub(super) fn feed(&mut self, left: &[f32], right: &[f32]) {
        // Use the loudness meter's window even when it starts mid-block.
        let skip = self.settling.min(left.len()).min(right.len());
        self.settling -= skip;
        for (&l, &r) in left[skip..].iter().zip(&right[skip..]) {
            let x = (f64::from(l) + f64::from(r)) * 0.5;
            self.peak = self.peak.max(x.abs());
            self.energy += x * x;
            self.count += 1;
            for band in &mut self.bands {
                band.push(x);
            }
        }
    }

    pub(super) fn report(&self, lufs: [f32; 2]) -> Result<serde_json::Value, String> {
        if !self.energy.is_finite() || self.energy <= 0.0 {
            return Err("No usable mono signal".into());
        }
        let bands = self
            .bands
            .each_ref()
            .map(|b| 10.0 * (b.energy / self.energy).max(1e-12).log10());
        let crest = 10.0 * (self.peak.powi(2) * self.count as f64 / self.energy).log10();
        Ok(serde_json::json!({"lufs":lufs,"hz":HZ,"bands_db":bands,"crest_db":crest}))
    }
}

#[test]
fn gain_independent_profile_locates_a_sine_and_rejects_mono_cancellation() {
    let samples: Vec<_> = (0..96000)
        .map(|i| (TAU * f64::from(i) / 48.0).sin() as f32)
        .collect();
    let read = |gain| {
        let mut meter = Profile::new(48000);
        let right: Vec<_> = samples.iter().map(|x| x * gain).collect();
        meter.feed(&samples, &right);
        meter.report([-20.0; 2])
    };
    assert!(read(-1.0).is_err());
    let a = read(1.0).unwrap();
    assert_eq!(a, read(0.0).unwrap());
    assert!((a["crest_db"].as_f64().unwrap() - 3.01).abs() < 0.01);
    assert!(a["bands_db"][3].as_f64().unwrap().abs() < 0.01);
    assert!(a["bands_db"][2].as_f64().unwrap() < -6.0);
}

#[test]
fn profile_excludes_startup_peaks_even_across_a_partial_block() {
    let mut meter = Profile::new(48000);
    let startup = vec![1.0; 47999];
    meter.feed(&startup, &startup);
    assert!(meter.report([-20.0; 2]).is_err());
    meter.feed(&[1.0, 0.125, -0.125], &[1.0, 0.125, -0.125]);
    assert_eq!(meter.count, 2);
    assert_eq!(meter.peak, 0.125);
    assert_eq!(meter.report([-20.0; 2]).unwrap()["crest_db"], 0.0);
}
