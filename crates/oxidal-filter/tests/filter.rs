// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! @see docs/native-filter.md

use core::f32::consts::TAU;

use oxidal_filter::{CONTROLS, Filter, SLOPES};
use oxidal_lv2_plugin::Plugin;

const RATES: [f32; 3] = [44_100.0, 48_000.0, 96_000.0];
const TTL: &str = include_str!("../lv2/filter.ttl");

fn sine(rate: f32, hertz: f32, frames: usize) -> Vec<f32> {
    (0..frames)
        .map(|i| 0.25 * (TAU * (i as f64 * f64::from(hertz / rate)).fract() as f32).sin())
        .collect()
}

/// Steady level change in decibels at one frequency.
fn response(rate: f32, hertz: f32, controls: [f32; 6]) -> f32 {
    let input = sine(rate, hertz, rate as usize);
    let mut output = vec![0.0; input.len()];
    Filter::<1>::new(rate).process(&controls, &[&input], &mut [&mut output]);
    let energy = |x: &[f32]| x[x.len() / 2..].iter().map(|v| v * v).sum::<f32>();
    10.0 * (energy(&output) / energy(&input)).log10()
}

fn near(found: f32, wanted: f32, within: f32, what: &str) {
    assert!(
        (found - wanted).abs() <= within,
        "{what}: {found:.2} dB, wanted {wanted:.2}"
    );
}

#[test]
fn neutral_settings_leave_the_signal_untouched() {
    let input = sine(48_000.0, 440.0, 4096);
    let defaults: Vec<f32> = CONTROLS.iter().map(|control| control.default).collect();
    let mut output = vec![0.0; input.len()];
    Filter::<1>::new(48_000.0).process(&defaults, &[&input], &mut [&mut output]);
    assert_eq!(output, input);
}

#[test]
fn both_corners_are_three_decibels_down_at_every_slope_and_rate() {
    for rate in RATES {
        for slope in [0.0, 1.0, 2.0] {
            for hertz in [35.0, 180.0, 1000.0] {
                let low = response(rate, hertz, [hertz, slope, 20_000.0, 1.0, 0.0, 0.0]);
                near(low, -3.0, 0.1, &format!("low cut {hertz} Hz, {rate}"));
            }
            for hertz in [180.0, 1800.0, 6800.0] {
                let high = response(rate, hertz, [20.0, 1.0, hertz, slope, 0.0, 0.0]);
                near(high, -3.0, 0.1, &format!("high cut {hertz} Hz, {rate}"));
            }
        }
    }
}

#[test]
fn slopes_match_their_names() {
    for rate in RATES {
        for (slope, wanted) in [(0.0, 12.3), (1.0, 24.1), (2.0, 48.2)] {
            let low = response(rate, 250.0, [1000.0, slope, 20_000.0, 1.0, 0.0, 0.0]);
            near(low, -wanted, 0.8, "two octaves under the low cut");
            let high = response(rate, 2000.0, [20.0, 1.0, 500.0, slope, 0.0, 0.0]);
            near(high, -wanted, 0.9, "two octaves over the high cut");
        }
    }
}

#[test]
fn the_passband_stays_flat_without_resonance() {
    for slope in [1.0, 2.0] {
        for hertz in [400.0, 800.0, 1600.0] {
            let level = response(48_000.0, hertz, [80.0, slope, 8000.0, slope, 0.0, 0.0]);
            near(level, 0.0, 0.1, "passband");
        }
    }
}

#[test]
fn resonance_lifts_only_the_corner() {
    for slope in [1.0, 2.0] {
        let at = |hertz, resonance| {
            response(48_000.0, hertz, [20.0, 1.0, 1000.0, slope, resonance, 0.0])
        };
        near(at(1000.0, 100.0) - at(1000.0, 0.0), 12.0, 0.2, "corner");
        near(at(100.0, 100.0), 0.0, 0.2, "far below the corner");
    }
}

#[test]
fn level_changes_the_output() {
    near(
        response(48_000.0, 440.0, [20.0, 1.0, 20_000.0, 1.0, 0.0, -6.0]),
        -6.0,
        0.05,
        "level",
    );
}

/// The largest second difference, relative to the steady signal. A click is
/// a jump that a smooth low sine never has.
#[test]
fn turning_cuts_on_and_changing_slopes_does_not_click() {
    let rate = 48_000.0;
    let input = sine(rate, 110.0, 48_000);
    let bend = |x: &[f32]| {
        x.windows(3)
            .map(|w| (w[2] - 2.0 * w[1] + w[0]).abs())
            .fold(0.0, f32::max)
    };
    let steady = bend(&input);
    let settings = [
        [20.0, 1.0, 20_000.0, 1.0, 0.0, 0.0],
        [300.0, 1.0, 20_000.0, 1.0, 0.0, 0.0],
        [300.0, 2.0, 900.0, 1.0, 0.0, 0.0],
        [45.0, 0.0, 900.0, 2.0, 60.0, -3.0],
        [20.0, 0.0, 20_000.0, 2.0, 0.0, 0.0],
    ];
    for frames in [48, 64, 100, 128] {
        let mut plugin = Filter::<1>::new(rate);
        let mut output = vec![0.0; input.len()];
        for (index, (x, y)) in input
            .chunks(frames)
            .zip(output.chunks_mut(frames))
            .enumerate()
        {
            let setting = settings[(index * frames / 4800) % settings.len()];
            plugin.process(&setting, &[x], &mut [y]);
        }
        let worst = bend(&output);
        assert!(
            worst < 6.0 * steady,
            "{frames} frames: {worst} against {steady}"
        );
    }
}

#[test]
fn block_size_does_not_change_a_steady_sound() {
    let input = sine(48_000.0, 330.0, 9600);
    let setting = [120.0, 2.0, 4200.0, 1.0, 40.0, 2.0];
    let run = |frames| {
        let mut plugin = Filter::<1>::new(48_000.0);
        let mut output = vec![0.0; input.len()];
        for (x, y) in input.chunks(frames).zip(output.chunks_mut(frames)) {
            plugin.process(&setting, &[x], &mut [y]);
        }
        output
    };
    assert_eq!(run(48), run(1024));
}

#[test]
fn channels_are_independent_and_match_mono() {
    let left = sine(48_000.0, 220.0, 4800);
    let right = vec![0.0; left.len()];
    let setting = [150.0, 1.0, 3000.0, 2.0, 30.0, 0.0];
    let (mut a, mut b, mut mono) = (left.clone(), left.clone(), left.clone());
    Filter::<2>::new(48_000.0).process(&setting, &[&left, &right], &mut [&mut a, &mut b]);
    Filter::<1>::new(48_000.0).process(&setting, &[&left], &mut [&mut mono]);
    assert_eq!(a, mono);
    assert!(b.iter().all(|x| *x == 0.0));
}

#[test]
fn bad_input_and_extreme_sweeps_stay_finite() {
    for rate in RATES {
        let mut plugin = Filter::<1>::new(rate);
        let mut output = [0.0; 64];
        for step in 0..4000 {
            let mut input = [if step % 2 == 0 { 1.0 } else { -1.0 }; 64];
            if step == 100 {
                input = [f32::NAN; 64];
            }
            let up = step % 14 < 7;
            let setting = if up {
                [2000.0, 2.0, 40.0, 2.0, 100.0, 12.0]
            } else {
                [20.0, f32::NAN, 20_000.0, 0.0, f32::INFINITY, -12.0]
            };
            plugin.process(&setting, &[&input], &mut [&mut output]);
            assert!(output.iter().all(|x| x.is_finite() && x.abs() < 64.0));
        }
    }
}

#[test]
fn the_control_table_matches_the_ttl_file() {
    for (kind, channels) in [("mono", 1), ("stereo", 2)] {
        let start = TTL
            .find(&format!("<urn:oxidal:plugin:filter#{kind}> a lv2:Plugin"))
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
        for (value, name) in SLOPES.iter().enumerate() {
            let point = format!(
                "\"{name}\" ; <http://www.w3.org/1999/02/22-rdf-syntax-ns#value> {value} ]"
            );
            assert_eq!(text.matches(&point).count(), 2, "{name}");
        }
    }
}
