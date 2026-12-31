// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! What the Full voice promises, and proof that Classic has not changed.
//! @see docs/native-fuzz.md

use std::f32::consts::TAU;

use oxidal_fuzz::{ADDED_CONTROLS, CONTROLS, Fuzz};
use oxidal_lv2_plugin::Plugin;

const RATE: f32 = 48_000.0;

fn sine(rate: f32, hertz: f32, peak: f32, frames: usize) -> Vec<f32> {
    (0..frames)
        .map(|i| (TAU * (hertz * i as f32 / rate).fract()).sin() * peak)
        .collect()
}

fn play(rate: f32, controls: [f32; 6], input: &[f32]) -> Vec<f32> {
    let mut fuzz = Fuzz::<1>::new(rate);
    let mut output = vec![0.0; input.len()];
    for (x, y) in input.chunks(64).zip(output.chunks_mut(64)) {
        fuzz.process(&controls, &[x], &mut [y]);
    }
    output
}

fn decibels(x: &[f32]) -> f32 {
    10.0 * (x.iter().map(|v| v * v).sum::<f32>() / x.len() as f32 + 1e-20).log10()
}

/// The first release, written out again: any change to Classic shows here.
fn first_release(controls: [f32; 4], input: &[f32]) -> Vec<f32> {
    let [drive, tone, mix, level] = controls;
    let (drive, tone, mix) = (drive * 0.08, tone * 0.01, mix * 0.01);
    let level = 10.0_f32.powf(level / 20.0);
    let mut state = 0.0;
    input
        .iter()
        .map(|&clean| {
            let shaped = (clean * (1.0 + drive * 8.0)).tanh();
            let bright = shaped * (0.45 + tone * 0.55);
            state += tone * (bright - state);
            ((clean * (1.0 - mix) + state * mix) * level).clamp(-8.0, 8.0)
        })
        .collect()
}

#[test]
fn classic_gives_the_first_releases_samples_whatever_bias_says() {
    let input = sine(RATE, 196.0, 0.4, 9_600);
    for old in [
        [55.0, 55.0, 75.0, 0.0],
        [100.0, 5.0, 100.0, 6.0],
        [0.0, 100.0, 30.0, -24.0],
    ] {
        let [drive, tone, mix, level] = old;
        for bias in [0.0, 25.0, 100.0] {
            let new = play(RATE, [drive, tone, mix, level, 0.0, bias], &input);
            assert_eq!(new, first_release(old, &input));
        }
    }
}

#[test]
fn full_keeps_high_notes_in_tune_with_themselves() {
    // Sound away from the harmonics of the note is digital clipping noise.
    let frames = 48_000;
    let stray = |voice: f32| {
        let input = sine(RATE, 3_001.0, 0.1, 2 * frames);
        let output = play(RATE, [55.0, 55.0, 100.0, 0.0, voice, 0.0], &input);
        let output = &output[frames..];
        let bin = |hertz: usize| {
            let (mut re, mut im) = (0.0_f64, 0.0_f64);
            for (i, x) in output.iter().enumerate() {
                let phase = std::f64::consts::TAU * ((hertz * i) % frames) as f64 / frames as f64;
                re += f64::from(*x) * phase.cos();
                im += f64::from(*x) * phase.sin();
            }
            re * re + im * im
        };
        // Folded odd harmonics of 3001 Hz: 17 and 19 times, below 9 kHz.
        let folded: f64 = [17, 19]
            .into_iter()
            .map(|k: usize| {
                let at = (k * 3_001) % frames;
                bin(at.min(frames - at))
            })
            .sum();
        10.0 * (folded / bin(3_001)).log10()
    };
    let (classic, full) = (stray(0.0), stray(1.0));
    println!("stray tones: Classic {classic:.1} dB, Full {full:.1} dB");
    assert!(full < classic - 15.0);
}

#[test]
fn drive_changes_the_dirt_more_than_the_loudness() {
    let input = sine(RATE, 147.0, 0.04, 48_000);
    let loud = |voice: f32, drive: f32| {
        decibels(&play(RATE, [drive, 55.0, 100.0, 0.0, voice, 25.0], &input)[24_000..])
    };
    let spread = |voice| loud(voice, 100.0) - loud(voice, 0.0);
    println!(
        "0 to 100% drive: Classic {:.1} dB, Full {:.1} dB",
        spread(0.0),
        spread(1.0)
    );
    let beside_dry = loud(1.0, 55.0) - decibels(&input[24_000..]);
    println!("Full at 55% beside dry: {beside_dry:.1} dB");
    assert!(spread(1.0).abs() < 5.0);
    assert!((0.0..12.0).contains(&beside_dry));
}

#[test]
fn full_is_audible_at_every_tone_and_alike_at_every_rate() {
    for tone in [0.0, 55.0, 100.0] {
        let level = |rate: f32| {
            let input = sine(rate, 440.0, 0.1, rate as usize);
            decibels(&play(rate, [55.0, tone, 100.0, 0.0, 1.0, 25.0], &input)[rate as usize / 2..])
        };
        let levels = [44_100.0, 48_000.0, 96_000.0].map(level);
        println!("tone {tone}: {levels:?}");
        assert!(levels[1] > -30.0);
        assert!(levels.iter().all(|l| (l - levels[1]).abs() < 0.5));
    }
}

#[test]
fn bias_closes_the_fuzz_on_quiet_notes() {
    let change = |bias: f32| {
        let level = |peak: f32| {
            let input = sine(RATE, 196.0, peak, 48_000);
            decibels(&play(RATE, [40.0, 55.0, 100.0, 0.0, 1.0, bias], &input)[24_000..])
        };
        level(0.2) - level(0.002)
    };
    println!(
        "loud to quiet: bias 0 {:.1} dB, bias 100 {:.1} dB",
        change(0.0),
        change(100.0)
    );
    assert!(change(100.0) > change(0.0) + 10.0);
}

#[test]
fn changing_voice_is_smooth_and_every_setting_stays_finite() {
    let input = sine(RATE, 110.0, 0.2, 48_000);
    let mut fuzz = Fuzz::<1>::new(RATE);
    let mut output = vec![0.0; input.len()];
    for (block, (x, y)) in input.chunks(64).zip(output.chunks_mut(64)).enumerate() {
        let voice = f32::from(u8::from((block / 150) % 2 == 1));
        fuzz.process(&[10.0, 30.0, 100.0, 0.0, voice, 25.0], &[x], &mut [y]);
    }
    let step = |x: &[f32]| {
        x.windows(2)
            .map(|w| (w[1] - w[0]).abs())
            .fold(0.0, f32::max)
    };
    let steady = [0.0, 1.0]
        .map(|voice| step(&play(RATE, [10.0, 30.0, 100.0, 0.0, voice, 25.0], &input)[9_600..]));
    println!("largest step {}, steady {steady:?}", step(&output));
    assert!(step(&output) < steady[0].max(steady[1]) * 1.5);

    let noise: Vec<f32> = (0..9_600_u32)
        .map(|i| match i % 97 {
            0 => f32::NAN,
            1 => f32::INFINITY,
            n => (n.wrapping_mul(2_654_435_761) as f32 / u32::MAX as f32 - 0.5) * 8.0,
        })
        .collect();
    for a in [0.0, 100.0] {
        for b in [0.0, 100.0] {
            let y = play(RATE, [a, b, 100.0, 6.0, 1.0, b], &noise);
            assert!(y.iter().all(|v| v.is_finite() && v.abs() <= 8.0));
        }
    }
}

#[test]
fn the_port_list_matches_the_code_and_keeps_the_first_ports_in_place() {
    let text = include_str!("../lv2/fuzz.ttl");
    for (kind, channels) in [("mono", 1), ("stereo", 2)] {
        let plugin = text
            .split(&format!("<urn:oxidal:plugin:fuzz#{kind}> a lv2:Plugin"))
            .nth(1)
            .and_then(|rest| rest.split("\n<urn").next())
            .unwrap();
        let symbols: Vec<(&str, bool)> = plugin
            .split("Port, lv2:")
            .flat_map(|part| {
                part.split("Port ; lv2:index ")
                    .nth(1)
                    .map(|rest| (part, rest))
            })
            .enumerate()
            .map(|(at, (part, rest))| {
                assert_eq!(rest.split(' ').next(), Some(at.to_string().as_str()));
                let symbol = rest.split("lv2:symbol \"").nth(1).unwrap();
                (
                    symbol.split('"').next().unwrap(),
                    part.starts_with("Control"),
                )
            })
            .collect();
        let controls: Vec<&str> = symbols
            .iter()
            .filter(|(_, c)| *c)
            .map(|(s, _)| *s)
            .collect();
        let expected: Vec<&str> = CONTROLS.iter().chain(&ADDED_CONTROLS).copied().collect();
        assert_eq!(controls, expected);
        assert!(
            symbols[4..4 + 2 * channels]
                .iter()
                .all(|(_, control)| !control)
        );
    }
}
