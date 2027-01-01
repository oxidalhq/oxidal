// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Run with `--nocapture` to see the measurements.
//! @see docs/native-eq.md

use core::f64::consts::{LN_2, PI, SQRT_2};

use oxidal_dsp::Noise;
use oxidal_eq::eq::WIDTH_OCTAVES;
use oxidal_eq::{
    CONTROLS, EqPlugin, HIGH, HIGH_FREQ, HIGH_MID, HIGH_MID_FREQ, LEVEL, LOW, LOW_FREQ, LOW_MID,
    LOW_MID_FREQ, WIDTH, WIDTHS,
};
use oxidal_lv2_plugin::Plugin;

const RATES: [f32; 3] = [44_100.0, 48_000.0, 96_000.0];
const TTL: &str = include_str!("../lv2/eq.ttl");
/// Gain and frequency control of each band, in signal order.
const BANDS: [(usize, usize); 4] = [
    (LOW, LOW_FREQ),
    (LOW_MID, LOW_MID_FREQ),
    (HIGH_MID, HIGH_MID_FREQ),
    (HIGH, HIGH_FREQ),
];

type Controls = [f32; CONTROLS.len()];

fn flat() -> Controls {
    CONTROLS.map(|control| control.default)
}

fn with(changes: &[(usize, f32)]) -> Controls {
    let mut controls = flat();
    for (index, value) in changes {
        controls[*index] = *value;
    }
    controls
}

fn sine(rate: f32, hertz: f32, frames: usize) -> Vec<f32> {
    (0..frames)
        .map(|i| (2.0 * PI * (i as f64 * f64::from(hertz / rate)).fract()).sin() as f32 * 0.25)
        .collect()
}

fn hiss(seed: u32, frames: usize) -> Vec<f32> {
    let mut noise = Noise::new(seed);
    (0..frames).map(|_| 0.25 * noise.next()).collect()
}

/// Plays a mono sound in blocks, asking for the settings of each block.
fn play(
    plugin: &mut EqPlugin<1>,
    sound: &[f32],
    frames: usize,
    settings: impl Fn(usize) -> Controls,
) -> Vec<f32> {
    let mut output = vec![0.0; sound.len()];
    for (index, (x, y)) in sound
        .chunks(frames)
        .zip(output.chunks_mut(frames))
        .enumerate()
    {
        plugin.process(&settings(index * frames), &[x], &mut [y]);
    }
    output
}

fn steady(rate: f32, controls: Controls, sound: &[f32]) -> Vec<f32> {
    play(&mut EqPlugin::new(rate), sound, sound.len(), |_| controls)
}

fn loudest(sound: &[f32]) -> f32 {
    sound.iter().fold(0.0, |peak, x| peak.max(x.abs()))
}

/// Gain in decibels at each frequency, from the Fourier sum of what comes out
/// for a single full-scale sample.
fn measured(rate: f32, controls: Controls, hertz: &[f64]) -> Vec<f64> {
    let mut click = vec![0.0; rate as usize / 4];
    click[0] = 1.0;
    let output = steady(rate, controls, &click);
    hertz
        .iter()
        .map(|hertz| {
            let (sin, cos) = (2.0 * PI * hertz / f64::from(rate)).sin_cos();
            let (mut re, mut im, mut x, mut y) = (0.0, 0.0, 1.0, 0.0);
            for sample in &output {
                re += f64::from(*sample) * x;
                im += f64::from(*sample) * y;
                (x, y) = (x * cos - y * sin, x * sin + y * cos);
            }
            10.0 * (re * re + im * im).log10()
        })
        .collect()
}

/// The squared size of `real + j imaginary`.
fn square(real: f64, imaginary: f64) -> f64 {
    real * real + imaginary * imaginary
}

/// Gain in decibels from the Audio EQ Cookbook: the analog responses H(s) of
/// peakingEQ, lowShelf and highShelf, with s replaced by its bilinear
/// transform. On the unit circle that is s = j tan(w/2) / tan(w0/2).
fn cookbook_band(rate: f32, band: usize, gain_db: f64, center: f64, octaves: f64, at: f64) -> f64 {
    let rate = f64::from(rate);
    let a = 10.0_f64.powf(gain_db / 40.0);
    let w0 = 2.0 * PI * center / rate;
    let w = (PI * at / rate).tan() / (w0 / 2.0).tan();
    let (above, below) = match band {
        1 | 2 => {
            let one_over_q = 2.0 * (LN_2 / 2.0 * octaves * w0 / w0.sin()).sinh();
            (
                square(1.0 - w * w, w * a * one_over_q),
                square(1.0 - w * w, w * one_over_q / a),
            )
        }
        // Shelf slope S = 1, so 1/Q = sqrt(2).
        0 => (
            a * a * square(a - w * w, w * a.sqrt() * SQRT_2),
            square(1.0 - a * w * w, w * a.sqrt() * SQRT_2),
        ),
        _ => (
            a * a * square(1.0 - a * w * w, w * a.sqrt() * SQRT_2),
            square(a - w * w, w * a.sqrt() * SQRT_2),
        ),
    };
    10.0 * (above / below).log10()
}

fn cookbook(rate: f32, controls: Controls, at: f64) -> f64 {
    let octaves = f64::from(WIDTH_OCTAVES[controls[WIDTH] as usize]);
    BANDS
        .iter()
        .enumerate()
        .map(|(band, (gain, center))| {
            cookbook_band(
                rate,
                band,
                f64::from(controls[*gain]),
                f64::from(controls[*center]),
                octaves,
                at,
            )
        })
        .sum::<f64>()
        + f64::from(controls[LEVEL])
}

const HEARD: [f64; 13] = [
    20.0, 50.0, 82.4, 120.0, 250.0, 400.0, 800.0, 1600.0, 3000.0, 5000.0, 8000.0, 12_000.0,
    18_000.0,
];

#[test]
fn every_band_matches_the_cookbook_curve() {
    let (mut worst, mut largest) = (0.0_f64, 0.0_f64);
    for rate in RATES {
        for (gain, center) in BANDS {
            let range = CONTROLS[center];
            let bell = gain == LOW_MID || gain == HIGH_MID;
            for hertz in [range.minimum, range.default, range.maximum] {
                for gain_db in [-15.0, -6.0, 1.0, 6.0, 15.0] {
                    for width in if bell { 0..3 } else { 1..2 } {
                        let controls =
                            with(&[(gain, gain_db), (center, hertz), (WIDTH, width as f32)]);
                        for (at, found) in HEARD.iter().zip(measured(rate, controls, &HEARD)) {
                            let wanted = cookbook(rate, controls, *at);
                            worst = worst.max((found - wanted).abs());
                            largest = largest.max(wanted.abs());
                            assert!(
                                (found - wanted).abs() < 0.01,
                                "{controls:?} at {at} Hz, {rate}: {found:.4}, wanted {wanted:.4}"
                            );
                        }
                    }
                }
            }
        }
    }
    println!("largest response error {worst:.5} dB, over curves up to {largest:.1} dB");
}

#[test]
fn a_band_reaches_its_gain_where_the_controls_say() {
    for rate in RATES {
        for gain_db in [-15.0, 15.0] {
            for (gain, center) in [(LOW_MID, LOW_MID_FREQ), (HIGH_MID, HIGH_MID_FREQ)] {
                let found = measured(
                    rate,
                    with(&[(gain, gain_db)]),
                    &[f64::from(CONTROLS[center].default)],
                );
                assert!((found[0] - f64::from(gain_db)).abs() < 0.01, "{found:?}");
            }
            // A shelf is halfway, in decibels, at its frequency.
            for (gain, center, end) in [(LOW, LOW_FREQ, 2.0), (HIGH, HIGH_FREQ, 21_000.0)] {
                let middle = f64::from(CONTROLS[center].default);
                let found = measured(rate, with(&[(gain, gain_db)]), &[middle, end]);
                assert!(
                    (found[0] - 0.5 * f64::from(gain_db)).abs() < 0.01,
                    "{found:?}"
                );
                assert!((found[1] - f64::from(gain_db)).abs() < 0.05, "{found:?}");
            }
        }
    }
}

/// Octaves between the two frequencies where a bell has half its decibels.
fn bell_octaves(rate: f32, gain: usize, center: usize, hertz: f32, width: usize) -> f64 {
    let controls = with(&[(gain, 12.0), (center, hertz), (WIDTH, width as f32)]);
    let steps: Vec<f64> = (1..=1200).map(|i| f64::from(i) / 400.0).collect();
    let edge = |sign: f64| {
        let hertz: Vec<f64> = steps
            .iter()
            .map(|octaves| f64::from(hertz) * (sign * octaves).exp2())
            .filter(|hertz| *hertz < 0.499 * f64::from(rate))
            .collect();
        measured(rate, controls, &hertz)
            .iter()
            .position(|db| *db < 6.0)
            .map(|index| steps[index])
    };
    edge(1.0).expect("upper edge") + edge(-1.0).expect("lower edge")
}

#[test]
fn width_is_what_its_name_says_in_octaves() {
    for (width, octaves) in WIDTH_OCTAVES.iter().enumerate() {
        for (gain, center, hertz) in [
            (LOW_MID, LOW_MID_FREQ, 400.0),
            (HIGH_MID, HIGH_MID_FREQ, 1600.0),
            (HIGH_MID, HIGH_MID_FREQ, 4000.0),
        ] {
            let found = bell_octaves(48_000.0, gain, center, hertz, width);
            println!("{} at {hertz} Hz: {found:.2} octaves", WIDTHS[width]);
            let within = if hertz > 2000.0 { 0.1 } else { 0.02 };
            let error = found / f64::from(*octaves) - 1.0;
            assert!(error.abs() < within, "{found} octaves, wanted {octaves}");
        }
    }
}

#[test]
fn a_cut_undoes_the_same_boost() {
    let mut worst = 0.0_f32;
    for rate in RATES {
        let sound = hiss(5, rate as usize / 2);
        for (gain, center) in BANDS {
            for hertz in [CONTROLS[center].minimum, CONTROLS[center].maximum] {
                for width in 0..3 {
                    let half = |db| with(&[(gain, db), (center, hertz), (WIDTH, width as f32)]);
                    let boosted = steady(rate, half(15.0), &sound);
                    let back = steady(rate, half(-15.0), &boosted);
                    for (x, y) in sound.iter().zip(&back) {
                        worst = worst.max((x - y).abs());
                    }
                }
            }
        }
    }
    println!("largest leftover {worst:.2e}, for a sound that peaks at 0.25");
    assert!(worst < 0.25e-3, "{worst}");
}

#[test]
fn flat_settings_pass_every_sample_unchanged() {
    for rate in RATES {
        let sound = hiss(9, 20_000);
        assert_eq!(steady(rate, flat(), &sound), sound);
        // The frequencies and the width do nothing by themselves.
        let moved = with(&[
            (LOW_FREQ, 300.0),
            (LOW_MID_FREQ, 150.0),
            (HIGH_MID_FREQ, 7000.0),
            (HIGH_FREQ, 2000.0),
            (WIDTH, 2.0),
        ]);
        let output = play(&mut EqPlugin::new(rate), &sound, 64, |frame| {
            if frame / 3200 % 2 == 0 { flat() } else { moved }
        });
        assert_eq!(output, sound);
    }
}

#[test]
fn a_band_that_returns_to_zero_leaves_the_samples_unchanged_again() {
    for rate in RATES {
        let sound = hiss(2, rate as usize);
        for index in [LOW, LOW_MID, HIGH_MID, HIGH, LEVEL] {
            for db in [CONTROLS[index].minimum, CONTROLS[index].maximum] {
                let change = rate as usize / 128 * 64;
                let output = play(&mut EqPlugin::new(rate), &sound, 64, |frame| {
                    if frame < change {
                        with(&[(index, db)])
                    } else {
                        flat()
                    }
                });
                assert_ne!(output[..change], sound[..change]);
                let settled = change + (rate * 0.2) as usize;
                assert_eq!(output[settled..], sound[settled..], "{index}, {db} dB");
            }
        }
    }
}

/// Every control that changes while playing ends up where a fresh start with
/// the same settings would be.
#[test]
fn a_change_while_playing_arrives_at_the_new_setting() {
    for rate in RATES {
        let sound = hiss(6, rate as usize / 2);
        let base = with(&[(LOW, 6.0), (LOW_MID, 9.0), (HIGH_MID, -9.0), (HIGH, -6.0)]);
        for (index, control) in CONTROLS.iter().enumerate() {
            for value in [control.minimum, control.maximum] {
                let mut controls = base;
                controls[index] = value;
                let output = play(&mut EqPlugin::new(rate), &sound, 64, |frame| {
                    if frame == 0 { base } else { controls }
                });
                let wanted = steady(rate, controls, &sound);
                let settled = rate as usize / 4;
                for (x, y) in output.iter().zip(&wanted).skip(settled) {
                    assert!((x - y).abs() < 1.0e-5, "{} at {value}", control.symbol);
                }
            }
        }
    }
}

/// The highest point of the whole curve, in decibels, and where it is.
fn highest(rate: f32, controls: Controls) -> (f64, f64) {
    (0..=400)
        .map(|i| 20.0 * (f64::from(i) / 40.0).exp2())
        .filter(|hertz| *hertz < 0.499 * f64::from(rate))
        .map(|hertz| (cookbook(rate, controls, hertz), hertz))
        .fold((f64::MIN, 0.0), |a, b| if b.0 > a.0 { b } else { a })
}

#[test]
fn everything_at_full_boost_stays_finite_and_as_loud_as_the_curve_says() {
    let up = [(LOW, 15.0), (LOW_MID, 15.0), (HIGH_MID, 15.0), (HIGH, 15.0)];
    for rate in RATES {
        for (width, name) in WIDTHS.iter().enumerate() {
            let mut apart = with(&up);
            apart[WIDTH] = width as f32;
            // The frequencies that pile up the most, found by trying them all.
            let mut piled = (f64::MIN, 0.0, apart);
            for mid in 0..=16 {
                for high_mid in 0..=16 {
                    let mut controls = apart;
                    controls[LOW_FREQ] = 400.0;
                    controls[HIGH_FREQ] = 1500.0;
                    controls[LOW_MID_FREQ] = 100.0 * (20.0_f32).powf(mid as f32 / 16.0);
                    controls[HIGH_MID_FREQ] = 500.0 * (16.0_f32).powf(high_mid as f32 / 16.0);
                    let (db, hertz) = highest(rate, controls);
                    if db > piled.0 {
                        piled = (db, hertz, controls);
                    }
                }
            }
            let (db, hertz) = highest(rate, apart);
            for (place, db, hertz, controls) in [
                ("default frequencies", db, hertz, apart),
                ("closest frequencies", piled.0, piled.1, piled.2),
            ] {
                let found = measured(rate, controls, &[hertz])[0];
                println!("{rate} {name} {place}: +{found:.1} dB at {hertz:.0} Hz");
                assert!((found - db).abs() < 0.01);
                let mut loud = controls;
                loud[LEVEL] = 12.0;
                let square: Vec<f32> = sine(rate, hertz as f32, 48_000)
                    .iter()
                    .map(|x| x.signum())
                    .collect();
                // A full-scale square wave at the peak has a first harmonic of
                // 4/pi; the rest of it may at most double that here.
                let limit = 10.0_f64.powf((db + 12.0) / 20.0) * 4.0 / PI * 2.0;
                let output = steady(rate, loud, &square);
                assert!(output.iter().all(|x| x.is_finite()));
                assert!(f64::from(loudest(&output)) < limit);
            }
        }
    }
}

/// How sharply the sound bends at its sharpest sample, as a share of its
/// loudest steady level. A step in the sound shows up at its full size.
fn bend(output: &[f32], level: f32) -> f32 {
    output
        .windows(3)
        .map(|w| (w[2] - 2.0 * w[1] + w[0]).abs())
        .fold(0.0, f32::max)
        / level
}

/// The sharpest bend when one control jumps between two values ten times a
/// second, like a scene, and when it is swept in 128 steps, like a pedal.
/// Returned with the sharpest bend of the same sound at rest.
fn moving(rate: f32, base: Controls, index: usize, values: (f32, f32)) -> (f32, f32) {
    let (mut worst, mut still) = (0.0_f32, 0.0_f32);
    let between = |share: f32| {
        let mut controls = base;
        controls[index] = if values.0 > 0.0 {
            values.0 * (values.1 / values.0).powf(share)
        } else {
            values.0 + (values.1 - values.0) * share
        };
        controls
    };
    // The start of a sound is a corner of its own, so it is left out.
    let start = rate as usize / 20;
    for hertz in [110.0, 440.0] {
        let sound = sine(rate, hertz, rate as usize);
        let at_rest: Vec<Vec<f32>> = (0..=8)
            .map(|i| steady(rate, between(i as f32 / 8.0), &sound[..4 * start])[start..].to_vec())
            .collect();
        let level = at_rest.iter().map(|x| loudest(x)).fold(0.0, f32::max);
        for sound in &at_rest {
            still = still.max(bend(sound, level));
        }
        let scene = (rate / 640.0) as usize * 64;
        let jumps = play(&mut EqPlugin::new(rate), &sound, 64, |frame| {
            between((frame / scene % 2) as f32)
        });
        let sweep = play(&mut EqPlugin::new(rate), &sound, 64, |frame| {
            let step = (frame / 64 % 256) as i32;
            between((128 - (step - 128).abs()) as f32 / 128.0)
        });
        for output in [jumps, sweep] {
            let loud = loudest(&output[start..]) / level;
            assert!(loud < 1.1, "{index} overshoots: {loud} at {rate}");
            worst = worst.max(bend(&output[start..], level));
        }
    }
    (worst, still)
}

#[test]
fn fast_sweeps_of_every_control_do_not_click() {
    let (mut sharpest, mut at_rest) = (0.0_f32, 0.0_f32);
    for rate in RATES {
        for (gain, center) in BANDS {
            let range = CONTROLS[center];
            let mut found = vec![];
            for hertz in [range.minimum, range.default, range.maximum] {
                found.push(moving(rate, with(&[(center, hertz)]), gain, (-15.0, 15.0)));
            }
            for db in [-15.0, 15.0] {
                let ends = (range.minimum, range.maximum);
                found.push(moving(rate, with(&[(gain, db)]), center, ends));
            }
            for (worst, still) in found {
                sharpest = sharpest.max(worst);
                at_rest = at_rest.max(still);
                assert!(worst < 0.02, "{gain} at {rate}: {worst}, at rest {still}");
            }
        }
        let (worst, _) = moving(rate, flat(), LEVEL, (-24.0, 12.0));
        sharpest = sharpest.max(worst);
        assert!(worst < 0.02, "level at {rate}: {worst}");
    }
    println!("sharpest bend {sharpest:.4} of the level, {at_rest:.4} at rest");
}

#[test]
fn width_switches_without_a_click() {
    let mut sharpest = 0.0_f32;
    for rate in RATES {
        for db in [-15.0, 15.0] {
            for hertz in [(300.0, 600.0), (100.0, 500.0), (1000.0, 1000.0)] {
                let base = with(&[
                    (LOW_MID, db),
                    (HIGH_MID, db),
                    (LOW_MID_FREQ, hertz.0),
                    (HIGH_MID_FREQ, hertz.1),
                ]);
                let (worst, still) = moving(rate, base, WIDTH, (0.0, 2.0));
                sharpest = sharpest.max(worst);
                assert!(worst < 0.03, "{db} dB at {rate}: {worst}, at rest {still}");
            }
        }
    }
    println!("sharpest bend {sharpest:.4} of the level");
}

/// Every control jumps to a random place again and again. The sound stays
/// under the most that all four bands and Level can add.
#[test]
fn random_jumps_of_every_control_stay_stable() {
    for rate in RATES {
        let sound = hiss(21, 4 * rate as usize);
        let mut noise = Noise::new(77);
        let settings: Vec<Controls> = (0..sound.len() / 32 + 1)
            .map(|_| {
                CONTROLS.map(|control| {
                    let share = 0.5 + 0.5 * noise.next();
                    control.minimum + (control.maximum - control.minimum) * share
                })
            })
            .collect();
        let output = play(&mut EqPlugin::new(rate), &sound, 32, |f| settings[f / 32]);
        let peak = loudest(&output);
        assert!(peak.is_finite() && peak < 0.25 * 10.0_f32.powf(72.0 / 20.0));
        // Silence after it dies away while the controls keep moving.
        let mut plugin = EqPlugin::new(rate);
        play(&mut plugin, &sound[..9600], 32, |f| settings[f / 32]);
        let tail = play(&mut plugin, &vec![0.0; rate as usize], 32, |f| {
            settings[f / 32]
        });
        assert!(loudest(&tail[rate as usize / 2..]) < 1.0e-6);
    }
}

#[test]
fn both_sides_get_the_same_filters_and_stay_apart() {
    let controls = with(&[
        (LOW, 9.0),
        (LOW_MID, -15.0),
        (HIGH_MID, 12.0),
        (HIGH, -7.0),
        (WIDTH, 0.0),
        (LEVEL, 3.0),
    ]);
    let (left, right) = (hiss(1, 9600), hiss(2, 9600));
    let (mut a, mut b) = (vec![0.0; 9600], vec![0.0; 9600]);
    let mut plugin = EqPlugin::<2>::new(48_000.0);
    // The second half is heard while the settings move.
    for (part, controls) in [flat(), controls].iter().enumerate() {
        let part = part * 4800..(part + 1) * 4800;
        plugin.process(
            controls,
            &[&left[part.clone()], &right[part.clone()]],
            &mut [&mut a[part.clone()], &mut b[part]],
        );
    }
    let mono = |sound: &[f32]| {
        play(&mut EqPlugin::new(48_000.0), sound, 4800, |frame| {
            if frame == 0 { flat() } else { controls }
        })
    };
    assert_eq!(a, mono(&left));
    assert_eq!(b, mono(&right));
}

/// Also while the controls move, and with blocks that do not line up.
#[test]
fn block_size_does_not_change_the_sound() {
    let sound = hiss(4, 9600);
    let settings = |frame: usize| {
        with(&[
            (LOW, [12.0, -15.0, 3.0][frame / 1200 % 3]),
            (LOW_MID_FREQ, [200.0, 1900.0][frame / 1200 % 2]),
            (LOW_MID, 10.0),
            (WIDTH, (frame / 1200 % 3) as f32),
            (LEVEL, [0.0, -12.0][frame / 1200 % 2]),
        ])
    };
    let whole = play(&mut EqPlugin::new(48_000.0), &sound, 1200, settings);
    for frames in [1, 5, 24, 48, 100, 400] {
        let parts = play(&mut EqPlugin::new(48_000.0), &sound, frames, settings);
        assert_eq!(parts, whole, "{frames} frames");
    }
}

#[test]
fn silence_gives_silence() {
    let up = with(&[(LOW, 15.0), (LOW_MID, 15.0), (HIGH, 15.0), (LEVEL, 12.0)]);
    let output = play(
        &mut EqPlugin::new(48_000.0),
        &vec![0.0; 9600],
        64,
        |frame| {
            if frame / 640 % 2 == 0 { up } else { flat() }
        },
    );
    assert!(output.iter().all(|x| *x == 0.0));
}

#[test]
fn a_restart_forgets_the_sound_and_takes_the_newest_settings() {
    let up = with(&[(LOW, 15.0), (HIGH_MID, -15.0), (LEVEL, 6.0)]);
    let sound = hiss(8, 4800);
    let mut plugin = EqPlugin::new(48_000.0);
    play(&mut plugin, &sound[..777], 777, |_| flat());
    plugin.reset();
    let again = play(&mut plugin, &sound, 4800, |_| up);
    assert_eq!(again, steady(48_000.0, up, &sound));
}

#[test]
fn bad_input_and_settings_stay_finite() {
    for rate in [f32::NAN, 0.0, 8000.0, 44_100.0, 48_000.0, 96_000.0] {
        let mut plugin = EqPlugin::<1>::new(rate);
        let mut output = [0.0; 64];
        for step in 0..4000 {
            let mut input = [if step % 2 == 0 { 1.0 } else { -1.0 }; 64];
            match step {
                100 => input = [f32::NAN; 64],
                200 => input = [f32::INFINITY; 64],
                300..320 => input = [f32::MAX; 64],
                400..420 => input = [f32::MIN; 64],
                3900.. => input = [0.0; 64],
                _ => {}
            }
            let controls = if step % 14 < 7 {
                [
                    15.0, 400.0, 15.0, 400.0, 15.0, 500.0, 2.0, 15.0, 1500.0, 12.0,
                ]
            } else {
                [
                    f32::NAN,
                    f32::INFINITY,
                    -1.0e9,
                    0.0,
                    f32::NEG_INFINITY,
                    1.0e9,
                    f32::NAN,
                    -15.0,
                    -5.0,
                    f32::MAX,
                ]
            };
            plugin.process(&controls, &[&input], &mut [&mut output]);
            assert!(output.iter().all(|x| x.is_finite()), "step {step}, {rate}");
        }
        assert!(loudest(&output) < 1.0e-6, "{rate}");
        // Missing controls take their defaults.
        plugin.reset();
        plugin.process(&[], &[&[0.5; 64]], &mut [&mut output]);
        assert_eq!(output, [0.5; 64]);
    }
}

#[test]
fn the_control_table_matches_the_ttl_file() {
    for (kind, channels) in [("mono", 1), ("stereo", 2)] {
        let start = TTL
            .find(&format!("<urn:oxidal:plugin:eq#{kind}> a lv2:Plugin"))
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
                "lv2:minimum {} ; lv2:maximum {} ; lv2:default {}",
                control.minimum, control.maximum, control.default
            );
            assert!(line.contains(&range), "{line}");
            let logarithmic = control.symbol.ends_with("_freq");
            assert_eq!(line.contains("#logarithmic"), logarithmic, "{line}");
        }
        assert_eq!(text.matches("lv2:AudioPort").count(), 2 * channels);
        for (value, name) in WIDTHS.iter().enumerate() {
            let point = format!(
                "\"{name}\" ; <http://www.w3.org/1999/02/22-rdf-syntax-ns#value> {value} ]"
            );
            assert_eq!(text.matches(&point).count(), 1, "{name}");
        }
        let [narrow, normal, wide] = WIDTH_OCTAVES;
        let widths = format!("Narrow is {narrow} octave, Normal {normal} and Wide {wide}.");
        assert!(text.contains(&widths), "{widths}");
    }
}
