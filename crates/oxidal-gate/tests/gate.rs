// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! @see docs/native-gate.md

use core::f32::consts::TAU;

use oxidal_dsp::{Noise, db_to_gain, gain_to_db};
use oxidal_gate::gate::{CLOSE_BELOW_DB, Gate, Settings, WINDOW_MS};
use oxidal_gate::{CONTROLS, GatePlugin};
use oxidal_lv2_plugin::Plugin;

const RATES: [f32; 3] = [44_100.0, 48_000.0, 96_000.0];
const TTL: &str = include_str!("../lv2/gate.ttl");
const USUAL: Settings = Settings {
    threshold_db: -60.0,
    depth_db: 60.0,
    hold_ms: 40.0,
    release_ms: 120.0,
};

fn sine(rate: f32, hertz: f32, db: f32, frames: usize) -> Vec<f32> {
    (0..frames)
        .map(|i| db_to_gain(db) * (TAU * (i as f64 * f64::from(hertz / rate)).fract() as f32).sin())
        .collect()
}

/// Gains for a mono sound, and how often the gate opened and closed.
fn run(gate: &mut Gate<1>, sound: &[f32]) -> (Vec<f32>, usize) {
    let (mut changes, mut open) = (0, gate.is_open());
    let gains = sound
        .iter()
        .map(|x| {
            let gain = gate.next([*x]);
            changes += usize::from(gate.is_open() != open);
            open = gate.is_open();
            gain
        })
        .collect();
    (gains, changes)
}

#[test]
fn hiss_under_the_threshold_drops_by_the_depth() {
    for rate in RATES {
        for depth_db in [12.0, 60.0, 90.0] {
            let mut noise = Noise::new(3);
            let hiss: Vec<f32> = (0..rate as usize)
                .map(|_| db_to_gain(-66.0) * noise.next())
                .collect();
            let mut gate = Gate::new(rate, Settings { depth_db, ..USUAL });
            let (gains, changes) = run(&mut gate, &hiss);
            assert_eq!(changes, 0);
            assert!(
                gains
                    .iter()
                    .all(|g| (gain_to_db(*g) + depth_db).abs() < 0.01)
            );
        }
    }
}

#[test]
fn a_note_passes_untouched_once_the_gate_is_open() {
    let note = sine(48_000.0, 196.0, -20.0, 48_000);
    let (gains, changes) = run(&mut Gate::new(48_000.0, USUAL), &note);
    assert_eq!(changes, 1);
    assert!(gains[480..].iter().all(|g| *g == 1.0));
}

#[test]
fn it_opens_within_a_millisecond_from_the_deepest_setting() {
    for rate in RATES {
        let settings = Settings {
            depth_db: 90.0,
            ..USUAL
        };
        let mut gate = Gate::<1>::new(rate, settings);
        let frames = (rate * 0.001) as usize;
        let (gains, _) = run(&mut gate, &vec![0.1; frames]);
        let end = gain_to_db(gains[frames - 1]);
        assert!(end > -1.0, "{rate}: {end} dB after 1 ms");
        assert!(gains.windows(2).all(|g| g[1] >= g[0]));
    }
}

/// With no hold at all, a steady note one decibel above the closing level
/// keeps the gate open, down to the low B of a seven-string guitar.
#[test]
fn a_steady_low_note_never_closes_the_gate() {
    for rate in RATES {
        for hertz in [61.74, 82.41, 110.0, 440.0] {
            let settings = Settings {
                hold_ms: 0.0,
                release_ms: 5.0,
                ..USUAL
            };
            let mut gate = Gate::<1>::new(rate, settings);
            run(&mut gate, &sine(rate, hertz, -30.0, rate as usize / 10));
            // The detector hears a little less of the lowest notes.
            let heard = -10.0 * (1.0 + (40.0 / hertz).powi(2)).log10();
            let level = USUAL.threshold_db - CLOSE_BELOW_DB + 1.0 - heard;
            let (_, changes) = run(&mut gate, &sine(rate, hertz, level, rate as usize));
            assert_eq!(changes, 0, "{hertz} Hz at {rate}");
        }
    }
}

/// A note that fades into hiss closes the gate once. It never flutters.
#[test]
fn a_fading_note_closes_the_gate_once() {
    for hold_ms in [0.0, 40.0] {
        for hertz in [82.41, 196.0, 659.3] {
            let rate = 48_000.0;
            let mut noise = Noise::new(11);
            let sound: Vec<f32> = sine(rate, hertz, -12.0, 48_000 * 8)
                .iter()
                .enumerate()
                .map(|(i, x)| {
                    x * db_to_gain(-10.0 * i as f32 / rate) + db_to_gain(-68.0) * noise.next()
                })
                .collect();
            let mut gate = Gate::<1>::new(rate, Settings { hold_ms, ..USUAL });
            let (_, changes) = run(&mut gate, &sound);
            assert_eq!(changes, 2, "{hertz} Hz, hold {hold_ms}");
            assert!(!gate.is_open());
        }
    }
}

#[test]
fn hold_and_release_take_the_time_they_say() {
    for rate in RATES {
        for (hold_ms, release_ms) in [(0.0, 20.0), (40.0, 120.0), (500.0, 1000.0)] {
            let settings = Settings {
                hold_ms,
                release_ms,
                ..USUAL
            };
            let mut gate = Gate::<1>::new(rate, settings);
            run(&mut gate, &sine(rate, 1000.0, -30.0, rate as usize));
            let (gains, _) = run(&mut gate, &vec![0.0; 3 * rate as usize]);
            let after = |db: f32| {
                gains
                    .iter()
                    .position(|g| gain_to_db(*g) < db)
                    .expect("closes") as f32
                    * 1000.0
                    / rate
            };
            let starts = after(-0.01);
            let wanted = WINDOW_MS + hold_ms;
            // The detector's rumble filter takes a few milliseconds to settle.
            assert!(
                (starts - wanted).abs() < 12.0,
                "waited {starts}, wanted {wanted}"
            );
            let fell = after(-60.0 * 0.632) - starts;
            assert!((fell / release_ms - 1.0).abs() < 0.02, "fell in {fell}");
        }
    }
}

#[test]
fn depth_zero_leaves_the_signal_untouched() {
    let sound = sine(48_000.0, 330.0, -70.0, 4096);
    let mut output = vec![0.0; sound.len()];
    let controls = [-20.0, 0.0, 0.0, 5.0];
    GatePlugin::<1>::new(48_000.0).process(&controls, &[&sound], &mut [&mut output]);
    assert_eq!(output, sound);
}

#[test]
fn offset_and_rumble_do_not_hold_the_gate_open() {
    let mut gate = Gate::<1>::new(48_000.0, USUAL);
    run(&mut gate, &vec![0.05; 48_000]);
    assert!(!gate.is_open(), "steady offset");
    run(&mut gate, &sine(48_000.0, 5.0, -48.0, 48_000));
    assert!(!gate.is_open(), "5 Hz, 12 dB over the threshold");
}

/// Changing every control while the gate moves never makes the gain jump.
#[test]
fn turning_the_controls_does_not_click() {
    let rate = 48_000.0;
    let sound = sine(rate, 110.0, -46.0, 96_000);
    let mut gate = Gate::<1>::new(rate, USUAL);
    let mut last = 0.0_f32;
    for (index, part) in sound.chunks(2400).enumerate() {
        gate.set(Settings {
            threshold_db: [-60.0, -30.0, -44.0][index % 3],
            depth_db: [60.0, 6.0, 90.0, 0.0][index % 4],
            hold_ms: 0.0,
            release_ms: [5.0, 50.0][index % 2],
        });
        for gain in run(&mut gate, part).0 {
            // The opening covers at most this share of full scale in a frame.
            assert!((gain - last).abs() < 0.1, "{last} to {gain}");
            last = gain;
        }
    }
}

#[test]
fn both_sides_share_one_gain() {
    let loud = sine(48_000.0, 220.0, -20.0, 9600);
    let quiet: Vec<f32> = loud.iter().map(|x| x * 0.001).collect();
    let controls: Vec<f32> = CONTROLS.iter().map(|control| control.default).collect();
    let (mut a, mut b) = (vec![0.0; 9600], vec![0.0; 9600]);
    GatePlugin::<2>::new(48_000.0).process(&controls, &[&quiet, &loud], &mut [&mut a, &mut b]);
    assert_eq!(a[960..], quiet[960..], "the loud side opens both");
    assert_eq!(b[960..], loud[960..]);
    let mut mono = vec![0.0; 9600];
    GatePlugin::<1>::new(48_000.0).process(&controls, &[&loud], &mut [&mut mono]);
    assert_eq!(b, mono);
}

#[test]
fn block_size_does_not_change_the_sound() {
    let mut sound = sine(48_000.0, 147.0, -30.0, 9600);
    sound.extend(vec![0.0002; 30_000]);
    let render = |frames| {
        let mut plugin = GatePlugin::<1>::new(48_000.0);
        let mut output = vec![0.0; sound.len()];
        for (x, y) in sound.chunks(frames).zip(output.chunks_mut(frames)) {
            plugin.process(&[-50.0, 40.0, 20.0, 80.0], &[x], &mut [y]);
        }
        output
    };
    assert_eq!(render(48), render(1024));
}

#[test]
fn a_restart_begins_closed_with_the_newest_settings() {
    let mut plugin = GatePlugin::<1>::new(48_000.0);
    let mut output = [0.0; 64];
    plugin.process(
        &[-60.0, 60.0, 500.0, 120.0],
        &[&[0.2; 64]],
        &mut [&mut output],
    );
    plugin.reset();
    plugin.process(
        &[-20.0, 20.0, 0.0, 120.0],
        &[&[0.05; 64]],
        &mut [&mut output],
    );
    assert!(output.iter().all(|x| (x - 0.005).abs() < 1.0e-5));
}

#[test]
fn bad_input_and_settings_stay_finite() {
    for rate in RATES {
        let mut plugin = GatePlugin::<1>::new(rate);
        let mut output = [0.0; 64];
        for step in 0..4000 {
            let mut input = [if step % 2 == 0 { 1.0 } else { -1.0 }; 64];
            if step % 50 > 25 {
                input = [0.0; 64];
            }
            if step == 100 {
                input = [f32::NAN; 64];
            }
            let controls = if step % 14 < 7 {
                [-90.0, 90.0, 0.0, 5.0]
            } else {
                [f32::NAN, f32::INFINITY, -5.0, 1.0e9]
            };
            plugin.process(&controls, &[&input], &mut [&mut output]);
            assert!(output.iter().all(|x| x.is_finite() && x.abs() <= 1.0));
        }
    }
}

#[test]
fn the_control_table_matches_the_ttl_file() {
    for (kind, channels) in [("mono", 1), ("stereo", 2)] {
        let start = TTL
            .find(&format!("<urn:oxidal:plugin:gate#{kind}> a lv2:Plugin"))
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
}
