// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! The wah that moves by itself, and the still one it must not change.
//! @see docs/native-wah.md

use core::f32::consts::{PI, TAU};

use oxidal_lv2_plugin::Plugin;
use oxidal_wah::{ADDED_CONTROLS, CONTROLS, DEFAULTS, Wah};

const RATE: f32 = 48_000.0;
const TTL: &str = include_str!("../lv2/wah.ttl");

/// The defaults with some controls changed by name.
fn settings(changes: &[(&str, f32)]) -> [f32; 14] {
    let mut controls = DEFAULTS;
    for (symbol, value) in changes {
        controls[index(symbol)] = *value;
    }
    controls
}

fn index(symbol: &str) -> usize {
    CONTROLS
        .iter()
        .chain(&ADDED_CONTROLS)
        .position(|name| *name == symbol)
        .unwrap()
}

/// Decaying plucks of a low and a high string, twice a second.
fn plucks(rate: f32, seconds: f32) -> Vec<f32> {
    let period = (0.5 * rate) as usize;
    (0..(rate * seconds) as usize)
        .map(|i| {
            let note = [82.4_f32, 196.0, 110.0, 329.6][i / period % 4];
            let t = (i % period) as f32 / rate;
            (1..=12)
                .map(|h| {
                    let h = h as f32;
                    0.15 / h * (-t * (3.0 + 0.8 * h)).exp() * (TAU * (note * h * t).fract()).sin()
                })
                .sum::<f32>()
                * (t * 500.0).min(1.0)
        })
        .collect()
}

/// Plays `input` in blocks of `block`, asking for the controls of each block.
fn play(
    rate: f32,
    input: &[f32],
    block: usize,
    mut controls: impl FnMut(usize) -> [f32; 14],
) -> Vec<f32> {
    let mut wah = Wah::<1>::new(rate);
    let mut output = vec![0.0; input.len()];
    for (at, (input, output)) in input
        .chunks(block)
        .zip(output.chunks_mut(block))
        .enumerate()
    {
        wah.process(&controls(at * block), &[input], &mut [output]);
    }
    output
}

/// The first release of the wah, written out again.
fn first_release(
    rate: f32,
    input: &[f32],
    block: usize,
    controls: &dyn Fn(usize) -> [f32; 14],
) -> Vec<f32> {
    let (mut low_state, mut band_state) = (0.0_f32, 0.0_f32);
    let mut output = Vec::with_capacity(input.len());
    for (at, input) in input.chunks(block).enumerate() {
        let [position, resonance, range, mix] =
            core::array::from_fn(|i| controls(at * block)[i] * 0.01);
        let hz = 350.0 * (2200.0_f32 / 350.0).powf(position * (0.4 + 0.8 * range));
        let g = (PI * hz.min(0.4 * rate) / rate).tan();
        let q = 0.7 + 4.3 * resonance;
        let a = 1.0 / (1.0 + g * (g + 1.0 / q));
        for x in input {
            let band = a * band_state + g * a * (x - low_state);
            let low = low_state + g * band;
            band_state = 2.0 * band - band_state;
            low_state = 2.0 * low - low_state;
            let wet = band * q.sqrt().recip();
            output.push((x * (1.0 - mix) + wet * mix).clamp(-8.0, 8.0));
        }
    }
    output
}

fn scene(at: usize) -> [f32; 14] {
    let [position, resonance, range, mix] = [
        [50.0, 50.0, 75.0, 0.0],
        [35.0, 55.0, 75.0, 100.0],
        [80.0, 45.0, 60.0, 58.0],
    ][at / 9000 % 3];
    settings(&[
        ("position", position),
        ("resonance", resonance),
        ("range", range),
        ("mix", mix),
    ])
}

#[test]
fn a_still_classic_wah_plays_exactly_as_first_released() {
    for rate in [44_100.0, 48_000.0, 96_000.0] {
        let input = plucks(rate, 2.0);
        for block in [37, 64, 128] {
            let old = first_release(rate, &input, block, &scene);
            assert_eq!(play(rate, &input, block, scene), old, "{rate} Hz, {block}");
        }
    }
}

#[test]
fn a_wah_that_stops_moving_ends_up_exactly_as_first_released() {
    let input = vec![0.0; 48_000]
        .into_iter()
        .chain(plucks(RATE, 1.0))
        .collect::<Vec<_>>();
    let still = settings(&[("position", 35.0)]);
    let moving = settings(&[("position", 15.0), ("movement", 2.0), ("voice", 1.0)]);
    let output = play(
        RATE,
        &input,
        64,
        |at| if at < 24_000 { moving } else { still },
    );
    assert_eq!(output, play(RATE, &input, 64, |_| still));
}

/// Loudest of a few test tones, as a guess of where the filter sits.
fn brightness(output: &[f32]) -> f32 {
    let step = output
        .windows(2)
        .map(|w| (w[1] - w[0]).powi(2))
        .sum::<f32>();
    let size = output.iter().map(|x| x * x).sum::<f32>();
    (step / size.max(1.0e-12)).sqrt()
}

#[test]
fn each_pick_opens_the_wah_whatever_the_level_of_the_guitar() {
    let input = plucks(RATE, 4.0);
    let touch = settings(&[
        ("position", 15.0),
        ("depth", 70.0),
        ("movement", 1.0),
        ("voice", 1.0),
    ]);
    let opening = |gain: f32| {
        let input: Vec<_> = input.iter().map(|x| x * gain).collect();
        let output = play(RATE, &input, 64, |_| touch);
        // Compare 60 ms at the pick with 60 ms late in the same note.
        (2..8)
            .map(|note| {
                let at = note * 24_000;
                brightness(&output[at + 480..at + 3360])
                    / brightness(&output[at + 20_000..at + 22_880])
            })
            .fold(f32::MAX, f32::min)
    };
    let (quiet, loud) = (opening(0.25), opening(2.0));
    println!("pick against ringing note: {quiet:.2} quiet, {loud:.2} loud");
    assert!(quiet > 1.4 && loud > 1.4);
}

#[test]
fn a_sweep_starts_at_position_and_follows_rate_or_tempo() {
    // The size of steady noise-like tones through the filter tells the period.
    let input: Vec<f32> = (0..RATE as usize * 4)
        .map(|i| 0.2 * (TAU * (2200.0 * i as f32 / RATE).fract()).sin())
        .collect();
    let peaks = |changes: &[(&str, f32)]| {
        let mut controls = settings(&[("position", 0.0), ("depth", 100.0), ("movement", 2.0)]);
        for (symbol, value) in changes {
            controls[index(symbol)] = *value;
        }
        let output = play(RATE, &input, 64, |_| controls);
        let sizes: Vec<f32> = output
            .chunks(480)
            .map(|x| x.iter().map(|v| v * v).sum::<f32>())
            .collect();
        assert!(
            sizes[2] < 0.2 * sizes.iter().copied().fold(0.0, f32::max),
            "starts closed"
        );
        sizes
            .windows(3)
            .enumerate()
            .filter(|(_, w)| w[1] > w[0] && w[1] >= w[2] && w[1] > 0.5 * sizes[50])
            .map(|(i, _)| (i + 1) as f32 * 0.01)
            .collect::<Vec<_>>()
    };
    // One second there and back: open at 0.5 s, 1.5 s and so on.
    for (changes, first, period) in [
        (vec![("rate", 1.0)], 0.5, 1.0),
        (
            vec![("sync", 1.0), ("bpm", 90.0), ("division", 4.0)],
            2.0 / 3.0,
            4.0 / 3.0,
        ),
    ] {
        let found = peaks(&changes);
        println!("{changes:?}: open at {found:?}");
        assert!((found[0] - first).abs() < 0.03);
        assert!((found[1] - found[0] - period).abs() < 0.03);
    }
}

#[test]
fn the_vocal_peak_keeps_its_height_and_narrows_towards_the_heel() {
    for rate in [44_100.0, 48_000.0, 96_000.0] {
        let level = |hertz: f32, position: f32| {
            let input: Vec<f32> = (0..rate as usize / 2)
                .map(|i| 0.01 * (TAU * (hertz * i as f32 / rate).fract()).sin())
                .collect();
            let controls = settings(&[("voice", 1.0), ("position", position)]);
            let output = play(rate, &input, 64, |_| controls);
            let energy = |x: &[f32]| x[x.len() / 2..].iter().map(|v| v * v).sum::<f32>();
            10.0 * (energy(&output) / energy(&input)).log10()
        };
        for (position, centre) in [(0.0, 350.0), (50.0, 877.5), (100.0, 2200.0)] {
            let peak = level(centre, position);
            assert!((peak - 9.0).abs() < 0.3, "{rate} Hz, {position}: {peak} dB");
        }
        // A fifth above the centre: far down at the heel, near the peak at the toe.
        let heel = level(350.0, 0.0) - level(525.0, 0.0);
        let toe = level(2200.0, 100.0) - level(3300.0, 100.0);
        println!("{rate} Hz: a fifth away {heel:.1} dB down at the heel, {toe:.1} at the toe");
        assert!(heel > toe + 8.0);
    }
}

#[test]
fn changing_any_control_never_clicks() {
    let input: Vec<f32> = (0..RATE as usize)
        .map(|i| 0.3 * (TAU * (220.0 * i as f32 / RATE).fract()).sin())
        .collect();
    // The sharpest bend in the wave shows a click.
    let bend = |x: &[f32]| {
        x.windows(3)
            .map(|w| (w[2] - 2.0 * w[1] + w[0]).abs())
            .fold(0.0, f32::max)
    };
    let base = settings(&[("movement", 1.0), ("voice", 1.0), ("position", 20.0)]);
    let mut sharpest = 0.0_f32;
    for symbol in [
        "mix",
        "movement",
        "voice",
        "depth",
        "position",
        "resonance",
        "range",
    ] {
        for (from, to) in [
            (0.0, 1.0),
            (1.0, 0.0),
            (2.0, 0.0),
            (0.0, 2.0),
            (0.0, 100.0),
            (100.0, 0.0),
        ] {
            let mut first = base;
            let mut second = base;
            first[index(symbol)] = from;
            second[index(symbol)] = to;
            let output = play(
                RATE,
                &input,
                64,
                |at| if at < 24_000 { first } else { second },
            );
            // The input bends by 0.00025. Cutting in or out would bend by 0.1.
            let found = bend(&output[23_000..]);
            sharpest = sharpest.max(found);
            assert!(found < 0.003, "{symbol} {from} to {to}: {found}");
        }
    }
    println!("sharpest bend {sharpest}");
}

#[test]
fn a_dry_mix_is_exact_and_wild_settings_stay_bounded() {
    let input = plucks(RATE, 1.0);
    let dry = settings(&[("mix", 0.0), ("movement", 1.0), ("voice", 1.0)]);
    assert_eq!(play(RATE, &input, 64, |_| dry), input);
    let silent = settings(&[("movement", 1.0), ("voice", 1.0)]);
    assert!(
        play(RATE, &[0.0; 4800], 64, |_| silent)
            .iter()
            .all(|x| *x == 0.0)
    );
    let mut noise = 1_u32;
    let mut wild = || {
        noise ^= noise << 13;
        noise ^= noise >> 17;
        noise ^= noise << 5;
        (noise as i32) as f32 * 1.0e-6
    };
    let input: Vec<f32> = (0..48_000)
        .map(|i| {
            if i % 997 == 0 {
                f32::NAN
            } else {
                wild() * 0.01
            }
        })
        .collect();
    let output = play(RATE, &input, 33, |at| {
        core::array::from_fn(|i| if at % 7 == i { f32::INFINITY } else { wild() })
    });
    assert!(output.iter().all(|x| x.is_finite() && x.abs() <= 8.0));
}

#[test]
fn the_size_of_a_block_does_not_change_a_moving_wah() {
    let input = plucks(RATE, 2.0);
    let touch = settings(&[("movement", 1.0), ("voice", 1.0)]);
    assert_eq!(
        play(RATE, &input, 64, |_| touch),
        play(RATE, &input, 1000, |_| touch)
    );
}

#[test]
fn both_sides_move_together() {
    let left = plucks(RATE, 1.0);
    let right: Vec<f32> = left.iter().map(|x| 0.5 * x).collect();
    let mut outputs = [vec![0.0; left.len()], vec![0.0; left.len()]];
    let [out_left, out_right] = &mut outputs;
    let controls = settings(&[("movement", 1.0)]);
    Wah::<2>::new(RATE).process(&controls, &[&left, &right], &mut [out_left, out_right]);
    for (left, right) in outputs[0].iter().zip(&outputs[1]) {
        assert!((0.5 * left - right).abs() < 1.0e-6);
    }
}

#[test]
fn the_port_list_matches_the_code_and_keeps_the_first_ports_in_place() {
    for (kind, channels) in [("mono", 1), ("stereo", 2)] {
        let text = TTL
            .split(&format!("<urn:oxidal:plugin:wah#{kind}> a lv2:Plugin"))
            .nth(1)
            .and_then(|rest| rest.split("\n\n").next())
            .unwrap();
        let field = |line: &str, key: &str| {
            line.split(key)
                .nth(1)
                .and_then(|rest| rest.split_whitespace().next())
                .map(|value| value.trim_matches('"').to_string())
                .unwrap_or_else(|| panic!("no {key} in {line}"))
        };
        let ports: Vec<&str> = text
            .lines()
            .filter(|line| line.contains("lv2:index"))
            .collect();
        for (at, line) in ports.iter().enumerate() {
            assert_eq!(field(line, "lv2:index "), at.to_string());
        }
        let controls: Vec<&&str> = ports
            .iter()
            .filter(|line| line.contains("ControlPort"))
            .collect();
        let names = CONTROLS.iter().chain(&ADDED_CONTROLS);
        assert_eq!(controls.len(), DEFAULTS.len());
        for ((line, name), default) in controls.iter().zip(names).zip(DEFAULTS) {
            assert_eq!(field(line, "lv2:symbol "), **name);
            assert_eq!(field(line, "lv2:default ").parse::<f32>(), Ok(default));
        }
        assert!(ports[..4].iter().all(|line| line.contains("ControlPort")));
        assert!(
            ports[4..4 + 2 * channels]
                .iter()
                .all(|line| line.contains("AudioPort"))
        );
    }
}
