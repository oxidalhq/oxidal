// SPDX-FileCopyrightText: 2027 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Chords, low strings and fresh picks with the Smooth window.
use oxidal_pitch_core::{LiveShift, Pitch, Window};
use std::f64::consts::TAU;

const RATE: f64 = 48000.;

fn shifter(steps: f32, window: Window) -> Pitch {
    let mut p = Pitch::new(RATE);
    p.configure(true, steps, window, 1., 0.);
    p
}
fn play(p: &mut Pitch, input: &[f32]) -> Vec<f32> {
    input.iter().map(|&x| p.frame([x; 2])[0]).collect()
}
/// Every overtone of a chord up to 1.2 kHz, as frequency and level.
fn overtones(notes: &[f64]) -> Vec<(f64, f64)> {
    let mut all: Vec<(f64, f64)> = Vec::new();
    for note in notes {
        for n in 1..12 {
            let f = note * f64::from(n);
            match all.iter_mut().find(|o| (o.0 - f).abs() < 0.01) {
                Some(same) => same.1 += 0.1 / f64::from(n),
                None if f < 1200. => all.push((f, 0.1 / f64::from(n))),
                None => {}
            }
        }
    }
    all
}
fn chord(notes: &[f64], frames: usize) -> Vec<f32> {
    let parts = overtones(notes);
    (0..frames)
        .map(|i| {
            let t = i as f64 / RATE;
            parts
                .iter()
                .map(|(f, a)| a * (TAU * f * t + f).sin())
                .sum::<f64>() as f32
        })
        .collect()
}
/// Power at one frequency over a Hann window, on the scale of a sine's power.
fn power_at(y: &[f32], f: f64) -> f64 {
    let n = y.len() as f64;
    let (mut re, mut im) = (0., 0.);
    for (i, &v) in y.iter().enumerate() {
        let w = 0.5 - 0.5 * (TAU * i as f64 / n).cos();
        let a = TAU * f * i as f64 / RATE;
        re += f64::from(v) * w * a.cos();
        im += f64::from(v) * w * a.sin();
    }
    8. * (re * re + im * im) / (n * n)
}
/// How far the wanted notes stand above everything else, in dB. Half-second
/// pieces allow the cent or two by which a splice can move an overtone.
fn clean(steps: f32, window: Window, notes: &[f64]) -> f64 {
    let ratio = 2f64.powf(f64::from(steps) / 12.);
    let out = play(&mut shifter(steps, window), &chord(notes, 144_000));
    let (mut wanted, mut total) = (0., 0.);
    for part in out[24_000..].chunks_exact(24_000) {
        let n = part.len() as f64;
        for (i, &v) in part.iter().enumerate() {
            let w = 0.5 - 0.5 * (TAU * i as f64 / n).cos();
            total += (f64::from(v) * w).powi(2) * 8. / (3. * n);
        }
        for (f, _) in overtones(notes) {
            wanted += power_at(part, f * ratio);
        }
    }
    10. * (wanted / (total - wanted).max(1e-12)).log10()
}

#[test]
fn power_chords_stay_steady() {
    // E, B and E. The chord repeats every 24.3 ms, longer than the live window.
    let notes = [82.4069, 123.6103, 164.8138];
    for steps in [-5., -2., 2.] {
        let (live, smooth) = (
            clean(steps, Window::Live, &notes),
            clean(steps, Window::Smooth, &notes),
        );
        println!("{steps:+} power chord, dB clean: live {live:.1}, smooth {smooth:.1}");
        assert!(smooth > 18. && smooth > live + 10.);
    }
}

#[test]
fn a_low_b_shifts_up_in_tune() {
    for steps in [1., 5., 7.] {
        let (live, smooth) = (
            clean(steps, Window::Live, &[61.7354]),
            clean(steps, Window::Smooth, &[61.7354]),
        );
        println!("{steps:+} low B, dB clean: live {live:.1}, smooth {smooth:.1}");
        assert!(smooth > 20. && smooth > live + 10.);
    }
}

/// Bright picks over a low note that keeps ringing. Returns the middle delay in
/// frames and how many of the 24 came out at half their level or more.
fn picks(steps: f32, window: Window) -> (usize, usize) {
    let mut p = shifter(steps, window);
    let mut delays = Vec::new();
    let mut heard = 0;
    let mut n = 0u32;
    for trial in 0..25 {
        let (mut first, mut peak) = (2400, 0f32);
        for i in 0..(9000 + trial * 211) {
            let bed = 0.05 * (f64::from(n) * TAU * 82.4 / RATE).sin();
            n += 1;
            let t = i as f64 / RATE;
            let pick = 0.3 * (TAU * 3100. * t).sin() * (-t * 250.).exp();
            let out = p.frame([(bed + pick) as f32; 2])[0].abs();
            if i < 2400 {
                peak = peak.max(out);
                // The ringing note alone never passes 0.06.
                if out > 0.12 {
                    first = first.min(i);
                }
            }
        }
        if trial > 0 {
            delays.push(first);
            heard += usize::from(peak > 0.15);
        }
    }
    delays.sort_unstable();
    (delays[12], heard)
}

#[test]
fn every_pick_over_a_ringing_note_comes_through_early() {
    for steps in [-12., -7., -5., -2.] {
        let (smooth, all) = picks(steps, Window::Smooth);
        let (block, some) = picks(steps, Window::Ms30);
        println!(
            "{steps:+} frames and picks heard of 24: smooth {smooth}, {all}; 30 ms {block}, {some}"
        );
        assert_eq!(all, 24);
        assert!(smooth <= Window::Smooth.latency(RATE) as usize);
        assert!(smooth <= block);
    }
}

#[test]
fn a_held_chord_is_not_taken_for_new_picks() {
    // False picks would cut into the note, so the level must hold steady.
    let input = chord(&[82.4069, 123.6103, 164.8138], 96_000);
    let out = play(&mut shifter(-5., Window::Smooth), &input);
    let level = |x: &[f32]| x.iter().map(|&v| f64::from(v * v)).sum::<f64>();
    let ratio = level(&out[24_000..]) / level(&input[24_000..]);
    assert!((ratio - 1.).abs() < 0.03, "{ratio}");
}

#[test]
fn keep_tone_moves_treble_back_and_leaves_bass() {
    let gain = |steps: f32, keep: f32, hz: f64| {
        let input: Vec<f32> = (0..48_000)
            .map(|i| (0.2 * (TAU * hz * f64::from(i) / RATE).sin()) as f32)
            .collect();
        let mut p = Pitch::new(RATE);
        p.voice(keep, 0.);
        p.configure(true, steps, Window::Smooth, 1., 0.);
        let out = play(&mut p, &input);
        let level: f64 = out[12_000..].iter().map(|&v| f64::from(v * v)).sum();
        10. * (level / 36_000. / 0.02).log10()
    };
    assert!(gain(-12., 1., 200.).abs() < 0.5);
    assert!((5.0..18.).contains(&gain(-12., 1., 8000.)));
    assert!((-18.0..-5.).contains(&gain(12., 1., 4000.)));
    for steps in [-12., 12.] {
        assert!(gain(steps, 0., 4000.).abs() < 0.3);
    }
    // Halfway sits between off and full.
    let half = gain(-12., 0.5, 8000.);
    assert!(half > 2. && half < gain(-12., 1., 8000.));
    // At zero semitones there is nothing to put back.
    assert!(gain(0., 1., 4000.).abs() < 0.01);
}

#[test]
fn glide_slides_evenly_and_arrives() {
    let mut p = Pitch::new(RATE);
    p.voice(0., 0.5);
    let mut out = Vec::new();
    for block in 0..1500 {
        // Half a second at pitch, then an octave down.
        let steps = if block < 375 { 0. } else { -12. };
        p.configure(true, steps, Window::Smooth, 1., 0.);
        for i in 0..64 {
            let t = f64::from(block * 64 + i) / RATE;
            out.push(p.frame([(0.4 * (TAU * 440. * t).sin()) as f32; 2])[0]);
        }
    }
    let loudest = |from: usize| {
        let part = &out[from - 1200..from + 1200];
        (0..=24)
            .map(|k| -f64::from(k) * 0.5)
            .max_by(|a, b| {
                let power = |s: &f64| power_at(part, 440. * 2f64.powf(s / 12.));
                power(a).total_cmp(&power(b))
            })
            .unwrap()
    };
    assert_eq!(loudest(22_000), 0.);
    assert_eq!(loudest(36_000), -6.);
    assert_eq!(loudest(60_000), -12.);
}

#[test]
fn new_controls_at_rest_change_nothing() {
    let input = chord(&[82.4069, 123.6103], 48_000);
    for window in [Window::Live, Window::Ms20, Window::Ms30, Window::Ms60] {
        for steps in [-12., -1., 5.] {
            let plain = play(&mut shifter(steps, window), &input);
            let mut p = Pitch::new(RATE);
            p.voice(0., 0.);
            p.configure(true, steps, window, 1., 0.);
            assert_eq!(play(&mut p, &input), plain);
        }
    }
}

#[test]
fn nothing_is_allocated_and_channels_stay_together() {
    let mut p = Pitch::new(RATE);
    let mut block = Pitch::new(RATE);
    let stats = allocation_counter::measure(|| {
        for turn in 0..400 {
            let shift = LiveShift {
                semitones: [-12, -2, 0, 5, 12][turn / 40 % 5],
                smooth: turn % 160 < 120,
                keep_tone: turn % 60 < 30,
            };
            let mut left = [0.; 64];
            for (i, x) in left.iter_mut().enumerate() {
                *x = ((turn * 64 + i) as f32 * 0.043).sin() * if turn % 50 < 40 { 0.5 } else { 0. };
            }
            let mut right = left.map(|x| -x);
            p.live(shift, &mut left, &mut right);
            assert!(left.iter().zip(right).all(|(x, y)| *x == -y));
            block.voice(0.5, 0.2);
            block.configure(
                turn % 90 < 80,
                f32::from(shift.semitones),
                Window::Smooth,
                0.6,
                5000.,
            );
            for x in left {
                assert!(block.frame([x, -x])[0].is_finite());
            }
            block.finish_block();
        }
    });
    assert_eq!(stats.count_total, 0);
}
