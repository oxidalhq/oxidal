// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Run with `--nocapture` to see the measured values.
//! @see docs/native-compressor.md

use core::f32::consts::{PI, TAU};

use oxidal_compressor::compressor::{Compressor, Settings};
use oxidal_compressor::{AMOUNT, ATTACK, CONTROLS, CompressorPlugin, LEVEL, MIX, RATIO, RELEASE};
use oxidal_dsp::{Noise, db_to_gain, gain_to_db};
use oxidal_lv2_plugin::Plugin;

const RATES: [f32; 3] = [44_100.0, 48_000.0, 96_000.0];
const TTL: &str = include_str!("../lv2/compressor.ttl");
const USUAL: Settings = Settings {
    amount: 0.4,
    ratio: 4.0,
    attack_ms: 10.0,
    release_ms: 150.0,
    mix: 1.0,
    level_db: 0.0,
};

fn sine(rate: f32, hertz: f32, db: f32, frames: usize) -> Vec<f32> {
    (0..frames)
        .map(|i| db_to_gain(db) * (TAU * (i as f64 * f64::from(hertz / rate)).fract() as f32).sin())
        .collect()
}

/// The gain in dB for every sample of a mono sound.
fn gains(compressor: &mut Compressor<1>, sound: &[f32]) -> Vec<f32> {
    sound
        .iter()
        .map(|x| gain_to_db(compressor.next([*x])))
        .collect()
}

fn mean(values: &[f32]) -> f32 {
    (values.iter().map(|x| f64::from(*x)).sum::<f64>() / values.len() as f64) as f32
}

fn rms_db(sound: &[f32]) -> f32 {
    10.0 * mean(&sound.iter().map(|x| x * x).collect::<Vec<_>>()).log10()
}

fn defaults() -> [f32; 6] {
    CONTROLS.map(|control| control.default)
}

fn render(plugin: &mut CompressorPlugin<1>, controls: &[f32], sound: &[f32]) -> Vec<f32> {
    let mut output = vec![0.0; sound.len()];
    plugin.process(controls, &[sound], &mut [&mut output]);
    output
}

/// A decaying string: ten harmonics, the higher ones fading sooner. Its
/// highest peak is `db`, and the hand stops it in the last 10 ms.
fn pluck(rate: f32, hertz: f32, db: f32, seconds: f32) -> Vec<f32> {
    let frames = (rate * seconds) as usize;
    let ring = 1.6 * (110.0 / hertz).sqrt();
    let mut note: Vec<f32> = (0..frames)
        .map(|i| {
            let t = i as f64 / f64::from(rate);
            let string: f32 = (1..=10)
                .map(|k| k as f32)
                .filter(|k| k * hertz < 7000.0)
                .map(|k| {
                    let fade = (-t as f32 * (1.0 + 0.35 * (k - 1.0)) / ring).exp();
                    let phase = (t * f64::from(k * hertz)).fract() as f32;
                    (k * 0.22 * PI).sin() / k * fade * (TAU * phase).sin()
                })
                .sum();
            let start = (t as f32 / 0.001).min(1.0);
            let stop = ((frames - i) as f32 / (0.01 * rate)).min(1.0);
            string * start * stop
        })
        .collect();
    let peak = note.iter().fold(0.0_f32, |peak, x| peak.max(x.abs()));
    note.iter_mut().for_each(|x| *x *= db_to_gain(db) / peak);
    note
}

/// Single notes from low E to a high E, picked at seven strengths over 15 dB.
/// The hardest peaks at `top` dB.
fn melody(rate: f32, top: f32) -> Vec<f32> {
    [
        (82.41, 0.0, 0.8),
        (110.0, -6.0, 0.4),
        (146.8, -12.0, 0.4),
        (196.0, -3.0, 0.8),
        (246.9, -9.0, 0.25),
        (329.6, -6.0, 0.25),
        (440.0, 0.0, 1.0),
        (659.3, -4.0, 1.5),
        (98.0, -15.0, 0.6),
        (82.41, -3.0, 2.0),
    ]
    .iter()
    .flat_map(|(hertz, db, seconds)| pluck(rate, *hertz, top + db, *seconds))
    .collect()
}

/// Open chords of six strings, strummed at four strengths over 9 dB.
fn chords(rate: f32, top: f32) -> Vec<f32> {
    let mut sound = Vec::new();
    for (db, seconds) in [(0.0, 1.0), (-6.0, 0.5), (-9.0, 0.5), (-3.0, 2.0)] {
        let strings: Vec<Vec<f32>> = [82.41, 123.5, 164.8, 207.7, 246.9, 329.6]
            .iter()
            .map(|hertz| pluck(rate, *hertz, 0.0, seconds))
            .collect();
        let late = (0.008 * rate) as usize;
        let strum: Vec<f32> = (0..strings[0].len())
            .map(|i| {
                let sounding = strings.iter().enumerate();
                sounding
                    .map(|(s, string)| {
                        if i < s * late {
                            0.0
                        } else {
                            string[i - s * late]
                        }
                    })
                    .sum()
            })
            .collect();
        let peak = strum.iter().fold(0.0_f32, |peak, x| peak.max(x.abs()));
        sound.extend(strum.iter().map(|x| x * db_to_gain(top + db) / peak));
    }
    sound
}

/// A steady 1 kHz tone, one setting and level at a time, beside the curve in
/// the docs: threshold -12 to -42 dB, knee 10 dB, even at -25 dB.
#[test]
fn the_curve_matches_ratio_and_knee() {
    let mut worst = 0.0_f32;
    for rate in RATES {
        for (amount, threshold) in [(0.1, -15.0), (0.4, -24.0), (1.0, -42.0)] {
            for ratio in [1.5, 4.0, 20.0] {
                let output = |level: f32| {
                    let over: f32 = level - threshold;
                    if over < -5.0 {
                        level
                    } else if over <= 5.0 {
                        level + (1.0 / ratio - 1.0) * (over + 5.0).powi(2) / 20.0
                    } else {
                        threshold + over / ratio
                    }
                };
                for step in 0..=20 {
                    let level = -60.0 + 3.0 * step as f32;
                    let settings = Settings {
                        amount,
                        ratio,
                        attack_ms: 1.0,
                        ..USUAL
                    };
                    let mut compressor = Compressor::new(rate, settings);
                    let tone = sine(rate, 1000.0, level, rate as usize / 10);
                    let gains = gains(&mut compressor, &tone);
                    let measured = level + mean(&gains[gains.len() / 2..]);
                    let wanted = output(level) - 25.0 - output(-25.0);
                    let error = measured - wanted;
                    assert!(
                        error.abs() < 0.15,
                        "{rate} Hz, amount {amount}, ratio {ratio}, in {level}: {error} dB off"
                    );
                    worst = worst.max(error.abs());
                }
            }
        }
    }
    println!("largest curve error {worst:.3} dB");
}

/// Time to cover 63.2 % of the way from the first gain to the last.
fn time_ms(rate: f32, gains: &[f32]) -> f32 {
    let (from, to) = (gains[0], gains[gains.len() - 1]);
    let after = gains
        .iter()
        .position(|gain| (gain - from) / (to - from) >= 0.632)
        .expect("arrives");
    after as f32 * 1000.0 / rate
}

#[test]
fn attack_and_release_take_the_time_they_say() {
    for rate in RATES {
        for (attack_ms, release_ms) in [(0.5, 30.0), (10.0, 150.0), (100.0, 1000.0), (100.0, 100.0)]
        {
            let settings = Settings {
                attack_ms,
                release_ms,
                ..USUAL
            };
            let mut compressor = Compressor::new(rate, settings);
            let tone = sine(rate, 5000.0, -6.0, rate as usize);
            let attack = time_ms(rate, &gains(&mut compressor, &tone));
            let quiet = vec![0.0; 8 * rate as usize];
            let release = time_ms(rate, &gains(&mut compressor, &quiet));
            println!(
                "{rate} Hz: attack {attack_ms} took {attack:.2} ms, release {release_ms} took {release:.1} ms"
            );
            assert!((attack - attack_ms).abs() < 0.1 + 0.03 * attack_ms);
            let wanted = release_ms + attack_ms;
            assert!((release / wanted - 1.0).abs() < 0.08);
        }
    }
}

/// Loudness is the mean power over a whole phrase. The hardest pick peaks at
/// -18 dB, where Oxidal's own input setup puts a hard strum.
#[test]
fn amount_is_not_a_volume_knob() {
    for rate in RATES {
        for (name, sound) in [
            ("melody", melody(rate, -18.0)),
            ("chords", chords(rate, -18.0)),
        ] {
            for (ratio, limit) in [(2.0, 1.5), (4.0, 2.0), (20.0, 3.0)] {
                let change: Vec<f32> = (0..=10)
                    .map(|step| {
                        let mut controls = defaults();
                        controls[AMOUNT] = 10.0 * step as f32;
                        controls[RATIO] = ratio;
                        let mut plugin = CompressorPlugin::new(rate);
                        rms_db(&render(&mut plugin, &controls, &sound)) - rms_db(&sound)
                    })
                    .collect();
                let low = change.iter().copied().fold(0.0, f32::min);
                let high = change.iter().copied().fold(0.0, f32::max);
                println!("{rate} Hz {name}, ratio {ratio}: {low:+.2} to {high:+.2} dB");
                assert!(low > -limit && high < limit);
            }
        }
    }
}

/// The make-up gain suits a hard strum at -18 dB. A weaker signal comes up and
/// a hotter one goes down, and a pick after silence passes before the attack.
#[test]
fn the_input_level_decides_what_it_does() {
    let rate = 48_000.0;
    let peak = |sound: &[f32]| gain_to_db(sound.iter().fold(0.0_f32, |p, x| p.max(x.abs())));
    let mut change = Vec::new();
    for top in [-30.0, -18.0, -6.0] {
        let sound = melody(rate, top);
        for amount in [20.0, 40.0, 70.0, 100.0] {
            let mut controls = defaults();
            controls[AMOUNT] = amount;
            let output = render(&mut CompressorPlugin::new(rate), &controls, &sound);
            let (level, highest) = (rms_db(&output) - rms_db(&sound), peak(&output));
            println!("picks to {top}, amount {amount}: level {level:+.1}, peak {highest:.1} dB");
            change.push(level);
        }
    }
    assert!(change[3] > 5.0, "weak guitar: {}", change[3]);
    assert!(change[11] < -3.0, "hot signal: {}", change[11]);
}

#[test]
fn a_held_low_e_has_little_gain_ripple() {
    for rate in RATES {
        for (attack_ms, release_ms, limit) in [(10.0, 150.0, 0.15), (0.5, 30.0, 4.0)] {
            let settings = Settings {
                attack_ms,
                release_ms,
                ..USUAL
            };
            let mut compressor = Compressor::new(rate, settings);
            let tone = sine(rate, 82.41, -10.0, 3 * rate as usize);
            let gains = gains(&mut compressor, &tone);
            let held = &gains[2 * rate as usize..];
            let low = held.iter().copied().fold(f32::MAX, f32::min);
            let high = held.iter().copied().fold(f32::MIN, f32::max);
            println!(
                "{rate} Hz, attack {attack_ms}, release {release_ms}: gain {:.2} dB, ripple {:.3} dB",
                mean(held),
                high - low
            );
            assert!(high - low < limit);
        }
    }
}

/// The detector hears a low E 3.9 dB weaker than a high note.
#[test]
fn low_strings_are_turned_down_less() {
    for rate in RATES {
        let steady = |hertz| {
            let mut compressor = Compressor::new(rate, USUAL);
            let gains = gains(&mut compressor, &sine(rate, hertz, -10.0, rate as usize));
            mean(&gains[gains.len() / 2..])
        };
        let less = steady(82.41) - steady(1000.0);
        println!("{rate} Hz: low E is turned down {less:.2} dB less");
        assert!((less - 3.9 * 0.75).abs() < 0.4);
    }
}

#[test]
fn amount_zero_or_mix_zero_leaves_the_sound_untouched() {
    let mut noise = Noise::new(5);
    let sound: Vec<f32> = (0..48_000).map(|_| 1.5 * noise.next()).collect();
    for off in [AMOUNT, MIX] {
        let mut controls = [100.0, 20.0, 0.5, 30.0, 100.0, 0.0];
        controls[off] = 0.0;
        let mut plugin = CompressorPlugin::new(48_000.0);
        assert_eq!(render(&mut plugin, &controls, &sound), sound);
        // It also returns to exactly that after another setting.
        render(&mut plugin, &defaults(), &sound);
        render(&mut plugin, &controls, &sound);
        assert_eq!(render(&mut plugin, &controls, &sound), sound);
    }
}

#[test]
fn level_and_mix_do_what_they_say() {
    let tone = sine(48_000.0, 1000.0, -12.0, 48_000);
    let steady = |mix, level_db| {
        let settings = Settings {
            mix,
            level_db,
            ..USUAL
        };
        mean(&gains(&mut Compressor::new(48_000.0, settings), &tone)[24_000..])
    };
    let full = steady(1.0, 0.0);
    assert!((steady(1.0, -24.0) - full + 24.0).abs() < 0.01);
    assert!((steady(1.0, 12.0) - full - 12.0).abs() < 0.01);
    let half = gain_to_db(0.5 + 0.5 * db_to_gain(full));
    assert!((steady(0.5, 0.0) - half).abs() < 0.01);
}

/// One control at a time jumps across its whole range under a steady tone.
#[test]
fn no_control_clicks() {
    for rate in RATES {
        for index in 0..CONTROLS.len() {
            let mut plugin = CompressorPlugin::<2>::new(rate);
            let part = rate as usize / 10;
            // The second side is a small steady value, so its output is the gain.
            let (tone, one) = (sine(rate, 1000.0, -18.0, part), vec![1.0e-3; part]);
            let (mut left, mut right) = (vec![0.0; part], vec![0.0; part]);
            let mut last = None;
            let mut largest = 0.0_f32;
            for turn in 0..12 {
                let mut controls = defaults();
                controls[index] = if turn % 2 == 0 {
                    CONTROLS[index].minimum
                } else {
                    CONTROLS[index].maximum
                };
                plugin.process(&controls, &[&tone, &one], &mut [&mut left, &mut right]);
                // Let the first note settle before looking.
                for gain in right.iter().map(|x| x * 1000.0).filter(|_| turn > 1) {
                    largest = largest.max((gain - last.unwrap_or(gain)).abs());
                    last = Some(gain);
                }
            }
            println!("{rate} Hz, {}: {largest:.5}", CONTROLS[index].symbol);
            // Level covers 3.92 in gain, a 20 ms glide: 1/960 of it each frame.
            assert!(largest < 0.0045 * 48_000.0 / rate, "{index}: {largest}");
        }
    }
}

/// The make-up gain moves with the reduction, so a scene that changes Amount
/// does not duck or jump while a note sounds.
#[test]
fn a_jump_in_amount_or_ratio_keeps_the_level() {
    let rate = 48_000.0;
    let tone = sine(rate, 1000.0, -25.0, 24_000);
    for index in [AMOUNT, RATIO] {
        let mut plugin = CompressorPlugin::new(rate);
        let mut controls = defaults();
        controls[ATTACK] = 30.0;
        controls[RELEASE] = 1000.0;
        for turn in 0..8 {
            controls[index] = if turn % 2 == 0 {
                CONTROLS[index].minimum
            } else {
                CONTROLS[index].maximum
            };
            let output = render(&mut plugin, &controls, &tone);
            for (wet, dry) in output.chunks(240).zip(tone.chunks(240)).skip(2) {
                let change = rms_db(wet) - rms_db(dry);
                assert!(change.abs() < 0.5, "{index}, turn {turn}: {change} dB");
            }
        }
    }
}

#[test]
fn both_sides_share_one_gain() {
    let loud = melody(48_000.0, -12.0);
    let quiet: Vec<f32> = loud.iter().map(|x| x / 1024.0).collect();
    let (mut a, mut b) = (vec![0.0; loud.len()], vec![0.0; loud.len()]);
    for swapped in [false, true] {
        let mut plugin = CompressorPlugin::<2>::new(48_000.0);
        if swapped {
            plugin.process(&defaults(), &[&loud, &quiet], &mut [&mut b, &mut a]);
        } else {
            plugin.process(&defaults(), &[&quiet, &loud], &mut [&mut a, &mut b]);
        }
        let scaled: Vec<f32> = a.iter().map(|x| x * 1024.0).collect();
        assert_eq!(scaled, b);
        assert_eq!(
            b,
            render(&mut CompressorPlugin::new(48_000.0), &defaults(), &loud)
        );
    }
}

#[test]
fn block_size_does_not_change_the_sound() {
    let sound = melody(48_000.0, -12.0);
    let run = |frames| -> Vec<f32> {
        let mut plugin = CompressorPlugin::new(48_000.0);
        let controls = [80.0, 8.0, 3.0, 90.0, 70.0, -3.0];
        sound
            .chunks(frames)
            .flat_map(|part| render(&mut plugin, &controls, part))
            .collect()
    };
    let whole = run(sound.len());
    for frames in [1, 48, 1024] {
        assert_eq!(run(frames), whole);
    }
}

#[test]
fn silence_gives_silence() {
    let controls = [100.0, 20.0, 0.5, 30.0, 100.0, 12.0];
    let mut plugin = CompressorPlugin::new(48_000.0);
    assert!(
        render(&mut plugin, &controls, &[0.0; 4800])
            .iter()
            .all(|x| *x == 0.0)
    );
    render(&mut plugin, &controls, &melody(48_000.0, -12.0));
    assert!(
        render(&mut plugin, &controls, &[0.0; 4800])
            .iter()
            .all(|x| *x == 0.0)
    );
}

#[test]
fn a_restart_takes_the_newest_settings_at_once() {
    let mut plugin = CompressorPlugin::new(48_000.0);
    render(&mut plugin, &defaults(), &[0.5; 4800]);
    plugin.reset();
    let controls = [0.0, 4.0, 10.0, 150.0, 100.0, -20.0];
    let output = render(&mut plugin, &controls, &[0.5; 64]);
    assert!(output.iter().all(|x| (x - 0.05).abs() < 1.0e-6));
}

#[test]
fn bad_input_and_settings_stay_finite() {
    let bad = [
        f32::NAN,
        f32::INFINITY,
        f32::NEG_INFINITY,
        f32::MAX,
        1.0e-42,
    ];
    // 40 dB over full scale, with 16.2 dB of make-up and 12 dB of Level.
    let largest = db_to_gain(40.0 + 16.15 + 12.0 + 0.01);
    for rate in RATES {
        let mut plugin = CompressorPlugin::new(rate);
        for step in 0..4000_usize {
            let mut input = [if step % 2 == 0 { 1.0 } else { -1.0 }; 64];
            if step % 50 > 25 {
                input = [0.0; 64];
            }
            if step % 100 == 30 {
                input = [bad[step / 100 % bad.len()]; 64];
            }
            let controls = match step % 21 / 7 {
                0 => [100.0, 20.0, 0.5, 30.0, 100.0, 12.0],
                1 => [
                    f32::NAN,
                    f32::INFINITY,
                    -5.0,
                    1.0e9,
                    f32::NEG_INFINITY,
                    1.0e9,
                ],
                _ => [-1.0e9, 0.0, 0.0, f32::NAN, 1.0e9, -1.0e9],
            };
            let output = render(&mut plugin, &controls, &input);
            assert!(output.iter().all(|x| x.is_finite() && x.abs() <= largest));
        }
        // It works as usual again afterwards.
        render(&mut plugin, &defaults(), &vec![0.0; 4 * rate as usize]);
        let tone = sine(rate, 1000.0, -25.0, rate as usize);
        let change = rms_db(&render(&mut plugin, &defaults(), &tone)) - rms_db(&tone);
        assert!(change.abs() < 0.2, "{change}");
    }
}

#[test]
fn the_control_table_matches_the_ttl_file() {
    for (kind, channels) in [("mono", 1), ("stereo", 2)] {
        let start = TTL
            .find(&format!(
                "<urn:oxidal:plugin:compressor#{kind}> a lv2:Plugin"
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
                "lv2:minimum {} ; lv2:maximum {} ; lv2:default {}",
                control.minimum, control.maximum, control.default
            );
            assert!(line.contains(&range), "{line}");
        }
        assert_eq!(text.matches("lv2:AudioPort").count(), 2 * channels);
    }
    for (index, symbol) in [
        (AMOUNT, "amount"),
        (RATIO, "ratio"),
        (ATTACK, "attack"),
        (RELEASE, "release"),
        (MIX, "mix"),
        (LEVEL, "level"),
    ] {
        assert_eq!(CONTROLS[index].symbol, symbol);
    }
}
