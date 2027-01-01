// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! @see docs/native-overdrive.md

use core::f64::consts::TAU;

use oxidal_dsp::{Noise, db_to_gain};
use oxidal_lv2_plugin::Plugin;
use oxidal_overdrive::overdrive::LIMIT;
use oxidal_overdrive::{CONTROLS, OverdrivePlugin};

const RATES: [f32; 3] = [44_100.0, 48_000.0, 96_000.0];
const TTL: &str = include_str!("../lv2/overdrive.ttl");

fn sine(rate: f32, hertz: f64, peak: f32, frames: usize) -> Vec<f32> {
    (0..frames)
        .map(|i| peak * (TAU * (i as f64 * hertz / f64::from(rate)).fract()).sin() as f32)
        .collect()
}

fn play(rate: f32, controls: [f32; 4], input: &[f32]) -> Vec<f32> {
    let mut plugin = OverdrivePlugin::<1>::new(rate);
    let mut output = vec![0.0; input.len()];
    for (x, y) in input.chunks(64).zip(output.chunks_mut(64)) {
        plugin.process(&controls, &[x], &mut [y]);
    }
    output
}

fn power(x: &[f32]) -> f64 {
    x.iter().map(|v| f64::from(*v).powi(2)).sum::<f64>() / x.len() as f64
}

fn decibels(power: f64) -> f64 {
    10.0 * (power + 1.0e-30).log10()
}

/// Power of the sine that makes `cycles` whole cycles in `x`.
fn part(x: &[f32], cycles: usize) -> f64 {
    let (mut re, mut im) = (0.0, 0.0);
    for (i, v) in x.iter().enumerate() {
        let phase = TAU * ((cycles * i) % x.len()) as f64 / x.len() as f64;
        re += f64::from(*v) * phase.cos();
        im += f64::from(*v) * phase.sin();
    }
    2.0 * (re * re + im * im) / (x.len() as f64).powi(2)
}

/// The last of two seconds of a sine, so that every filter has settled.
fn steady(rate: f32, controls: [f32; 4], hertz: usize, peak: f32) -> Vec<f32> {
    let second = rate as usize;
    play(rate, controls, &sine(rate, hertz as f64, peak, 2 * second)).split_off(second)
}

/// Harmonics up to 5 kHz beside the note itself, in dB.
fn dirt(rate: f32, controls: [f32; 4], hertz: usize, peak: f32) -> f64 {
    let y = steady(rate, controls, hertz, peak);
    let harmonics: f64 = (2..=5_000 / hertz).map(|k| part(&y, k * hertz)).sum();
    decibels(harmonics / part(&y, hertz))
}

/// Four seconds of plucked notes and chords from low E to high E, hard and
/// soft in turn. Each has overtones that start at 1/k and fade faster the
/// higher they are. The loudest peak is at 1.
fn playing(rate: f32) -> Vec<f32> {
    const NOTES: [&[f64]; 8] = [
        &[82.41],
        &[110.0, 164.81, 220.0],
        &[196.0],
        &[246.94],
        &[82.41, 123.47, 164.81, 207.65, 246.94, 329.63],
        &[293.66],
        &[440.0],
        &[659.26],
    ];
    let frames = rate as usize / 4;
    let mut sound = Vec::new();
    for (index, strength) in (0..16).zip([1.0, 0.3, 0.6].into_iter().cycle()) {
        for i in 0..frames {
            let t = i as f64 / f64::from(rate);
            let note: f64 = NOTES[index % 8]
                .iter()
                .flat_map(|hertz| (1..=12).map(move |k| (hertz, f64::from(k))))
                .map(|(hertz, k)| (TAU * hertz * k * t).sin() / k * (-t * (1.5 + 0.8 * k)).exp())
                .sum();
            // Half a millisecond of pick, and no step between notes.
            let edge = (t / 0.0005).min((0.25 - t) / 0.01).min(1.0);
            sound.push((note * strength * edge) as f32);
        }
    }
    let peak = sound.iter().fold(0.0_f32, |peak, x| peak.max(x.abs()));
    sound.iter().map(|x| x / peak).collect()
}

#[test]
fn harmonics_grow_smoothly_with_drive() {
    for rate in RATES {
        let levels: Vec<f64> = (0..=10)
            .map(|step| dirt(rate, [step as f32 * 10.0, 50.0, 30.0, 0.0], 196, 0.04))
            .collect();
        println!("{rate}: dirt at Drive 0 to 100: {levels:.1?}");
        for pair in levels.windows(2) {
            let step = pair[1] - pair[0];
            assert!((0.5..12.0).contains(&step), "{rate}: {levels:?}");
        }
        assert!(levels[0] < -50.0 && levels[10] > -15.0);
    }
}

#[test]
fn soft_playing_stays_cleaner_than_hard_playing() {
    for rate in RATES {
        let levels = [0.01, 0.04, 0.2].map(|peak| dirt(rate, [35.0, 50.0, 30.0, 0.0], 196, peak));
        println!("{rate}: dirt at -40, -28 and -14 dB: {levels:.1?}");
        assert!(levels[1] > levels[0] + 15.0 && levels[2] > levels[1] + 10.0);
    }
}

/// Dirt comes up, but the loudness does not.
#[test]
fn drive_is_not_a_volume_knob() {
    for rate in RATES {
        let full = playing(rate);
        for (peak_db, most) in [(-28.0, 9.0), (-18.0, 4.5), (-10.0, 7.0)] {
            let sound: Vec<f32> = full.iter().map(|x| x * db_to_gain(peak_db)).collect();
            let levels: Vec<f64> = (0..=5)
                .map(|step| {
                    let y = play(rate, [step as f32 * 20.0, 50.0, 30.0, 0.0], &sound);
                    decibels(power(&y) / power(&sound))
                })
                .collect();
            let spread = levels.iter().copied().fold(f64::MIN, f64::max)
                - levels.iter().copied().fold(f64::MAX, f64::min);
            println!("{rate}: peak {peak_db}: {levels:.1?}, spread {spread:.1} dB");
            assert!(spread < most, "{rate}, {peak_db}: {levels:?}");
        }
    }
}

#[test]
fn low_body_keeps_the_low_end_cleaner() {
    for rate in RATES {
        let levels = [0.0, 50.0, 100.0].map(|body| dirt(rate, [50.0, 50.0, body, 0.0], 82, 0.1));
        println!("{rate}: dirt of low E at Body 0, 50, 100: {levels:.1?}");
        assert!(levels[2] > levels[0] + 10.0);
        assert!(levels.windows(2).all(|pair| pair[1] > pair[0] + 2.0));
    }
}

/// Everything that is not a harmonic of a high note: clipping noise that
/// folded back from above the sample rate's limit.
#[test]
fn stray_tones_stay_far_under_the_harmonics() {
    for (hertz, peak, drive, most) in [
        (1319, 0.1, 35.0, -110.0),
        (1319, 0.1, 100.0, -62.0),
        (3001, 0.1, 35.0, -88.0),
        (3001, 0.1, 100.0, -54.0),
    ] {
        for rate in RATES {
            let y = steady(rate, [drive, 50.0, 30.0, 0.0], hertz, peak);
            let wanted: f64 = (1..)
                .map(|k| k * hertz)
                .take_while(|hertz| *hertz < rate as usize / 2)
                .map(|hertz| part(&y, hertz))
                .sum();
            let stray = decibels((power(&y) - wanted).max(0.0) / wanted);
            println!("{hertz} Hz at {rate}, Drive {drive}: stray {stray:.1} dB");
            assert!(stray < most, "{hertz} Hz at {rate}: {stray}");
        }
    }
}

#[test]
fn tone_brightens_evenly_and_alike_at_every_rate() {
    let bright = RATES.map(|rate| {
        [0.0, 25.0, 50.0, 75.0, 100.0].map(|tone| {
            let y = steady(rate, [70.0, tone, 50.0, 0.0], 200, 0.1);
            let treble: f64 = (2_200..=6_000)
                .step_by(400)
                .map(|hertz| part(&y, hertz))
                .sum();
            decibels(treble / part(&y, 200))
        })
    });
    println!("harmonics from 2 to 6 kHz beside the note: {bright:.2?}");
    for tones in bright {
        for pair in tones.windows(2) {
            assert!((2.0..6.0).contains(&(pair[1] - pair[0])), "{tones:?}");
        }
        for (a, b) in tones.iter().zip(bright[1]) {
            assert!((a - b).abs() < 0.3, "{bright:?}");
        }
    }
}

/// A lopsided wave with an offset comes out centred.
#[test]
fn no_offset_comes_out() {
    for rate in RATES {
        for drive in [0.0, 100.0] {
            let second = rate as usize;
            let input: Vec<f32> = sine(rate, 110.0, 0.1, 2 * second)
                .iter()
                .map(|x| x + 8.0 * x * x + 0.05)
                .collect();
            let y = play(rate, [drive, 50.0, 100.0, 0.0], &input);
            let y = &y[second..];
            let offset = y.iter().map(|v| f64::from(*v)).sum::<f64>() / second as f64;
            assert!(offset.abs() < 2.0e-4, "{rate}, Drive {drive}: {offset}");
        }
    }
}

#[test]
fn a_control_that_jumps_does_not_click() {
    // Biggest change of slope from one sample to the next.
    let edge = |x: &[f32]| {
        x.windows(3)
            .map(|w| (w[2] - 2.0 * w[1] + w[0]).abs())
            .fold(0.0, f32::max)
    };
    for rate in RATES {
        let input = sine(rate, 110.0, 0.1, rate as usize);
        let start = rate as usize / 10;
        for (index, control) in CONTROLS.iter().enumerate() {
            let at = |value| {
                let mut controls = [50.0, 50.0, 50.0, 0.0];
                controls[index] = value;
                controls
            };
            let ends = [at(control.minimum), at(control.maximum)];
            let most = ends
                .map(|controls| edge(&play(rate, controls, &input)[start..]))
                .into_iter()
                .fold(0.0, f32::max);
            let mut plugin = OverdrivePlugin::<1>::new(rate);
            let mut output = vec![0.0; input.len()];
            // 1500 frames is no whole number of cycles, so the jumps land
            // all over the wave.
            for (turn, (x, y)) in input.chunks(1500).zip(output.chunks_mut(1500)).enumerate() {
                for (x, y) in x.chunks(500).zip(y.chunks_mut(500)) {
                    plugin.process(&ends[turn % 2], &[x], &mut [y]);
                }
            }
            let jumped = edge(&output[start..]);
            println!("{rate}: {} {jumped:.5} beside {most:.5}", control.symbol);
            assert!(jumped < 1.5 * most, "{} at {rate}", control.symbol);
        }
    }
}

#[test]
fn each_side_is_clipped_on_its_own() {
    let loud = sine(48_000.0, 220.0, 0.4, 9_600);
    let quiet = sine(48_000.0, 330.0, 0.01, 9_600);
    let controls = [70.0, 60.0, 40.0, 0.0];
    let (mut a, mut b) = (vec![0.0; 9_600], vec![0.0; 9_600]);
    let mut plugin = OverdrivePlugin::<2>::new(48_000.0);
    plugin.process(&controls, &[&quiet, &loud], &mut [&mut a, &mut b]);
    assert_eq!(a, play(48_000.0, controls, &quiet));
    assert_eq!(b, play(48_000.0, controls, &loud));
}

#[test]
fn block_size_does_not_change_the_sound() {
    let sound = &playing(48_000.0)[..48_000];
    let render = |frames| {
        let mut plugin = OverdrivePlugin::<1>::new(48_000.0);
        let mut output = vec![0.0; 48_000];
        for (x, y) in sound.chunks(frames).zip(output.chunks_mut(frames)) {
            plugin.process(&[60.0, 40.0, 20.0, 3.0], &[x], &mut [y]);
        }
        output
    };
    assert_eq!(render(1), render(1024));
    assert_eq!(render(48), render(1024));
}

#[test]
fn silence_gives_silence() {
    for rate in RATES {
        let quiet = play(rate, [100.0, 100.0, 100.0, 12.0], &vec![0.0; 9_600]);
        assert!(quiet.iter().all(|x| *x == 0.0));
        // A note leaves no tail.
        let mut sound = sine(rate, 220.0, 0.5, rate as usize / 10);
        sound.extend(vec![0.0; rate as usize / 2]);
        let y = play(rate, [100.0, 100.0, 100.0, 12.0], &sound);
        assert!(y[4 * rate as usize / 10..].iter().all(|x| x.abs() < 1.0e-6));
    }
}

/// The filters around the clip hold the sound back by about 0.1 ms.
#[test]
fn a_click_comes_out_almost_at_once() {
    for rate in RATES {
        let mut click = vec![0.0; 256];
        click[0] = 0.01;
        let y = play(rate, [0.0, 100.0, 50.0, 0.0], &click);
        let peak = (0..256).max_by(|a, b| y[*a].abs().total_cmp(&y[*b].abs()));
        let late = peak.expect("peak");
        println!("{rate}: {late} samples");
        assert!(late as f32 / rate < 0.000_15);
    }
}

#[test]
fn a_restart_forgets_the_sound_and_takes_the_newest_settings() {
    let sound = sine(48_000.0, 196.0, 0.2, 512);
    let mut plugin = OverdrivePlugin::<1>::new(48_000.0);
    let mut output = vec![0.0; 512];
    plugin.process(&[100.0, 0.0, 0.0, 12.0], &[&sound], &mut [&mut output]);
    plugin.reset();
    let controls = [20.0, 80.0, 60.0, -6.0];
    plugin.process(&controls, &[&sound], &mut [&mut output]);
    assert_eq!(output, play(48_000.0, controls, &sound));
}

#[test]
fn bad_input_and_settings_stay_finite_and_bounded() {
    for rate in RATES {
        let mut noise = Noise::new(5);
        let mut plugin = OverdrivePlugin::<1>::new(rate);
        let mut output = [0.0; 64];
        for step in 0..3000 {
            let mut input = [0.0; 64];
            for x in &mut input {
                *x = match step % 7 {
                    0 => f32::NAN,
                    1 => f32::INFINITY,
                    2 => f32::MIN,
                    3 => 1.0e-40,
                    _ => 100.0 * noise.next(),
                };
            }
            let mut controls = CONTROLS.map(|control| match (step / 5) % 4 {
                0 => control.maximum,
                1 => control.minimum,
                2 => 1.0e9,
                _ => f32::NEG_INFINITY,
            });
            controls[step % 4] = f32::NAN;
            plugin.process(&controls, &[&input], &mut [&mut output]);
            assert!(output.iter().all(|x| x.abs() <= LIMIT), "step {step}");
        }
        // It plays on as if nothing had happened.
        let sound = sine(rate, 196.0, 0.1, rate as usize);
        let mut after = vec![0.0; sound.len()];
        let controls = [35.0, 50.0, 30.0, 0.0];
        for (x, y) in sound.chunks(64).zip(after.chunks_mut(64)) {
            plugin.process(&controls, &[x], &mut [y]);
        }
        let fresh = play(rate, controls, &sound);
        let half = sound.len() / 2;
        assert!(
            after[half..]
                .iter()
                .zip(&fresh[half..])
                .all(|(a, b)| (a - b).abs() < 1.0e-4)
        );
    }
}

#[test]
fn the_control_table_matches_the_ttl_file() {
    for (kind, channels) in [("mono", 1), ("stereo", 2)] {
        let start = TTL
            .find(&format!(
                "<urn:oxidal:plugin:overdrive#{kind}> a lv2:Plugin"
            ))
            .expect("plugin");
        let text = &TTL[start..];
        let text = &text[..text.find(" .\n").expect("end")];
        let lines: Vec<&str> = text
            .lines()
            .filter(|line| line.contains("lv2:ControlPort"))
            .collect();
        assert_eq!(lines.len(), CONTROLS.len());
        for (index, (line, control)) in lines.iter().zip(CONTROLS).enumerate() {
            let wanted = format!("lv2:index {index} ; lv2:symbol \"{}\"", control.symbol);
            assert!(line.contains(&wanted), "{line}");
            let range = format!(
                "lv2:minimum {} ; lv2:maximum {} ; lv2:default {} ;",
                control.minimum, control.maximum, control.default
            );
            assert!(line.contains(&range), "{line}");
        }
        assert_eq!(text.matches("lv2:AudioPort").count(), 2 * channels);
    }
}
