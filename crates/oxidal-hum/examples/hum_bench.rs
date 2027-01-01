// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Times 64-frame stereo blocks at 48 kHz: with no hum, while it listens for
//! both mains frequencies, and while it subtracts under a note.
//! @see docs/native-hum.md

use std::f64::consts::TAU;
use std::time::Instant;

use oxidal_dsp::Noise;
use oxidal_hum::HumPlugin;
use oxidal_lv2_plugin::Plugin;

const BLOCK: usize = 64;
const RATE: f64 = 48_000.0;
/// Auto, all of the hum, every multiple, -50 dB.
const CONTROLS: [f32; 4] = [0.0, 100.0, 32.0, -50.0];

fn main() {
    let mut noise = Noise::new(7);
    // Two seconds of quiet hum, then a note, then quiet again.
    let sound: Vec<f32> = (0..(RATE * 6.0) as usize)
        .map(|i| {
            let t = i as f64 / RATE;
            let hum: f64 = (1..=16)
                .map(|k| (TAU * 50.0 * f64::from(k) * t).sin() / f64::from(k))
                .sum();
            let note = if (2.0..4.0).contains(&t) { 0.2 } else { 0.0 };
            (0.0005 * hum + note * (TAU * 196.0 * t).sin()) as f32 + 0.0001 * noise.next()
        })
        .collect();
    let (mut left, mut right) = ([0.0; BLOCK], [0.0; BLOCK]);
    let mut plugin = HumPlugin::<2>::new(RATE as f32);
    let mut times: Vec<(f64, f32)> = Vec::new();
    for _ in 0..3 {
        for (index, x) in sound.as_chunks::<BLOCK>().0.iter().enumerate() {
            let started = Instant::now();
            plugin.process(&CONTROLS, &[x, x], &mut [&mut left, &mut right]);
            let took = started.elapsed().as_secs_f32() * 1.0e6;
            times.push(((index * BLOCK) as f64 / RATE, took));
            assert!(left.iter().chain(&right).all(|x| x.is_finite()));
        }
    }
    for (name, from, to) in [("listening", 0.1, 1.9), ("under_a_note", 2.1, 3.9)] {
        let mut part: Vec<f32> = times
            .iter()
            .filter(|(t, _)| (from..to).contains(t))
            .map(|(_, took)| *took)
            .collect();
        part.sort_by(f32::total_cmp);
        let at = |fraction: f32| part[((part.len() - 1) as f32 * fraction) as usize];
        println!(
            "{name} median_us {:.2} p99_us {:.2} max_us {:.2}",
            at(0.5),
            at(0.99),
            at(1.0)
        );
    }
}
