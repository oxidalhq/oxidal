// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Every sound here is generated. Run with `-- --nocapture` for the numbers.
//! @see docs/native-hum.md

use core::f64::consts::TAU;

use oxidal_dsp::{Noise, db_to_gain};
use oxidal_hum::hum::{Hum, Mains, Settings};
use oxidal_hum::{CONTROLS, HumPlugin};
use oxidal_lv2_plugin::Plugin;

const RATES: [f32; 3] = [44_100.0, 48_000.0, 96_000.0];
const RATE: f32 = 48_000.0;
const TTL: &str = include_str!("../lv2/hum.ttl");
const USUAL: Settings = Settings {
    mains: Mains::Auto,
    amount: 1.0,
    harmonics: 16,
    threshold_db: -50.0,
};

/// Hum with 16 multiples that get weaker, each with its own phase. `hertz`
/// gives the mains frequency at a time in seconds.
fn hum_at(rate: f32, seconds: f32, db: f32, hertz: impl Fn(f64) -> f64) -> Vec<f32> {
    // One cycle, read with linear interpolation, keeps the tests quick.
    let wave: Vec<f64> = (0..=4096)
        .map(|i| {
            let phase = f64::from(i) / 4096.0;
            (1..=16)
                .map(f64::from)
                .map(|k| (TAU * (phase * k + 0.31 * k * k)).sin() / k.powf(0.7))
                .sum()
        })
        .collect();
    let rate = f64::from(rate);
    let mut phase = 0.37;
    (0..(rate * f64::from(seconds)) as usize)
        .map(|i| {
            phase += hertz(i as f64 / rate) / rate;
            phase -= phase.floor();
            let place = phase * 4096.0;
            let (at, part) = (place as usize, place.fract());
            let x = wave[at] + (wave[at + 1] - wave[at]) * part;
            (0.25 * x) as f32 * db_to_gain(db)
        })
        .collect()
}

fn steady_hum(rate: f32, seconds: f32, hertz: f64) -> Vec<f32> {
    hum_at(rate, seconds, -60.0, |_| hertz)
}

/// A string with eight partials that lose `fall` dB in each second.
fn note(rate: f32, seconds: f32, hertz: f64, db: f32, fall: f64) -> Vec<f32> {
    let rate = f64::from(rate);
    (0..(rate * f64::from(seconds)) as usize)
        .map(|i| {
            let t = i as f64 / rate;
            let sum: f64 = (1..=8)
                .map(f64::from)
                .map(|k| (TAU * (hertz * k * t).fract()).sin() / k)
                .sum();
            (0.6 * sum * 10.0_f64.powf(-fall * t / 20.0)) as f32 * db_to_gain(db)
        })
        .collect()
}

fn hiss(frames: usize, db: f32, seed: u32) -> Vec<f32> {
    let mut noise = Noise::new(seed);
    (0..frames).map(|_| db_to_gain(db) * noise.next()).collect()
}

fn silence(rate: f32, seconds: f32) -> Vec<f32> {
    vec![0.0; (rate * seconds) as usize]
}

fn mix(a: &[f32], b: &[f32]) -> Vec<f32> {
    a.iter().zip(b).map(|(a, b)| a + b).collect()
}

fn minus(a: &[f32], b: &[f32]) -> Vec<f32> {
    a.iter().zip(b).map(|(a, b)| a - b).collect()
}

/// Level of `a` against `b`, in dB.
fn against(a: &[f32], b: &[f32]) -> f64 {
    let power = |x: &[f32]| x.iter().map(|x| f64::from(*x).powi(2)).sum::<f64>();
    10.0 * (power(a).max(1.0e-30) / power(b).max(1.0e-30)).log10()
}

fn run(hum: &mut Hum<1>, sound: &[f32]) -> Vec<f32> {
    sound.iter().map(|x| hum.next([*x])[0]).collect()
}

/// Level of one sine in a sound that holds a whole number of its cycles.
fn level_at(sound: &[f32], rate: f32, hertz: f64) -> f64 {
    let (mut c, mut s) = (0.0, 0.0);
    for (i, x) in sound.iter().enumerate() {
        let (sin, cos) = (TAU * hertz * i as f64 / f64::from(rate)).sin_cos();
        c += f64::from(*x) * cos;
        s += f64::from(*x) * sin;
    }
    20.0 * (c.hypot(s) * 2.0 / sound.len() as f64).log10()
}

/// Seconds from the start until every later 50 ms piece is 20 dB quieter.
fn learning_time(rate: f32, output: &[f32], hum: &[f32]) -> f32 {
    let piece = (rate * 0.05) as usize;
    let loud = |(y, x): &(&[f32], &[f32])| against(y, x) > -20.0;
    let pieces = output.chunks_exact(piece).zip(hum.chunks_exact(piece));
    let last = pieces.enumerate().rfind(|(_, pair)| loud(pair));
    last.map_or(0.0, |(index, _)| (index + 1) as f32 * 0.05)
}

#[test]
fn quiet_hum_is_learned_at_every_rate() {
    for (rate, hertz) in [
        (44_100.0, 50.0),
        (48_000.0, 50.0),
        (96_000.0, 50.0),
        (44_100.0, 60.0),
        (48_000.0, 60.0),
        (96_000.0, 60.0),
    ] {
        let hum = steady_hum(rate, 2.0, hertz);
        let mut remover = Hum::new(rate, USUAL);
        let output = run(&mut remover, &hum);
        let from = (1.5 * rate) as usize;
        let left = against(&output[from..], &hum[from..]);
        let time = learning_time(rate, &output, &hum);
        println!("{rate} Hz rate, {hertz} Hz hum: {left:.1} dB, learned in {time:.2} s");
        assert!(left < -50.0, "{left}");
        assert!(time < 0.8, "{time}");
        let found = remover.mains_hz().expect("hum");
        assert!((found - hertz).abs() < 0.001, "{found}");
    }
}

#[test]
fn mains_that_is_not_exact_is_followed() {
    for (rate, hertz, longest) in [
        (48_000.0, 49.9, 1.6),
        (48_000.0, 50.05, 1.5),
        (48_000.0, 60.03, 1.3),
        (48_000.0, 50.3, 2.3),
    ] {
        let hum = steady_hum(rate, 4.0, hertz);
        let mut remover = Hum::new(rate, USUAL);
        let output = run(&mut remover, &hum);
        let from = 3 * rate as usize;
        let left = against(&output[from..], &hum[from..]);
        let time = learning_time(rate, &output, &hum);
        println!("{rate} Hz rate, {hertz} Hz hum: {left:.1} dB, learned in {time:.2} s");
        assert!(left < -40.0, "{left}");
        assert!(time < longest, "{time}");
        let found = remover.mains_hz().expect("hum");
        assert!((found - hertz).abs() < 0.002, "{found}");
    }
    for speed in [0.002, -0.005] {
        let hum = hum_at(RATE, 5.0, -60.0, |t| 50.0 + speed * t);
        let output = run(&mut Hum::new(RATE, USUAL), &hum);
        let from = 4 * RATE as usize;
        let left = against(&output[from..], &hum[from..]);
        println!("moving {speed} Hz/s: {left:.1} dB");
        assert!(left < -28.0, "{left}");
    }
}

/// Two quiet seconds, then a loud note that does not stop. Returns how much
/// hum is left in each second of the note.
fn under_a_note(rate: f32, seconds: f32, hertz: impl Fn(f64) -> f64) -> Vec<f64> {
    let hum = hum_at(rate, 2.0 + seconds, -60.0, hertz);
    let mut clean = silence(rate, 2.0);
    clean.extend(note(rate, seconds + 1.0, 98.0, -12.0, 0.0));
    let output = run(&mut Hum::new(rate, USUAL), &mix(&hum, &clean));
    let left = minus(&output, &clean);
    let second = rate as usize;
    left.chunks_exact(second)
        .zip(hum.chunks_exact(second))
        .skip(2)
        .map(|(left, hum)| against(left, hum))
        .collect()
}

#[test]
fn hum_stays_away_under_a_playing_note() {
    for rate in RATES {
        for hertz in [50.0, 60.03] {
            let left = under_a_note(rate, 3.0, |_| hertz);
            println!("{rate} Hz rate, {hertz} Hz hum, under a note: {left:.1?} dB");
            for (left, limit) in left.iter().zip([-30.0, -20.0, -12.0]) {
                assert!(*left < limit, "{left}");
            }
        }
    }
}

/// The mains moves as fast as in the published measurements. What was learned
/// fades before it could add hum, and then the sound passes untouched.
#[test]
fn an_old_estimate_fades_before_it_adds_hum() {
    for speed in [0.0, 0.002] {
        let moving = |t: f64| 50.0 + speed * (t - 2.0).max(0.0);
        let left = under_a_note(RATE, 20.0, moving);
        println!("mains moving {speed} Hz/s: {left:.1?} dB");
        assert!(left.iter().all(|left| *left < 0.1), "adds hum: {left:?}");
        assert!(left[2] < -6.0, "{}", left[2]);
        let last = left.last().expect("seconds");
        assert!(last.abs() < 1.0e-3, "still changes the sound: {last}");
    }
}

/// Short pauses are enough to keep the hum away through a whole song.
#[test]
fn pauses_between_phrases_refresh_it() {
    for pause in [0.3, 1.0] {
        let hum = hum_at(RATE, 12.0, -60.0, |t| 50.01 + 0.01 * (0.2 * t).sin());
        let mut clean = silence(RATE, 2.0);
        for hertz in [98.0, 110.0, 146.83, 82.41, 123.47, 196.0, 98.0, 110.0] {
            let mut played = note(RATE, 1.5, hertz, -12.0, 8.0);
            let frames = played.len();
            for (i, x) in played.iter_mut().rev().take(2400).enumerate() {
                *x *= i as f32 / 2400.0;
            }
            assert_eq!(frames, played.len());
            clean.extend(played);
            clean.extend(silence(RATE, pause));
        }
        let frames = hum.len().min(clean.len());
        let (hum, clean) = (&hum[..frames], &clean[..frames]);
        let output = run(&mut Hum::new(RATE, USUAL), &mix(hum, clean));
        let from = 2 * RATE as usize;
        let left = against(&minus(&output, clean)[from..], &hum[from..]);
        println!("pauses of {pause} s: {left:.1} dB");
        assert!(left < -16.0, "{left}");
    }
}

/// The paper's single-frequency canceller as a fixed notch, equation 64.
fn notch(sound: &[f32], rate: f32, hertz: f64, width: f64) -> Vec<f32> {
    let rate = f64::from(rate);
    // Equation 68 in hertz: width = mu * rate / pi, with C = 1.
    let mu = width * core::f64::consts::PI / rate;
    let turn = (TAU * hertz / rate).cos();
    let (mut x1, mut x2, mut y1, mut y2) = (0.0, 0.0, 0.0, 0.0);
    sound
        .iter()
        .map(|x| {
            let x = f64::from(*x);
            let y = x - 2.0 * turn * x1 + x2 + 2.0 * (1.0 - mu) * turn * y1 - (1.0 - 2.0 * mu) * y2;
            (x2, x1, y2, y1) = (x1, x, y1, y);
            y as f32
        })
        .collect()
}

#[test]
fn notes_beside_the_mains_keep_their_level() {
    for rate in RATES {
        for hertz in [49.0, 98.0, 100.0, 110.0, 147.0] {
            let second = rate as usize;
            let mut clean = silence(rate, 1.0);
            clean.extend(note(rate, 1.2, hertz, -20.0, 0.0));
            let input = mix(&clean, &steady_hum(rate, 2.2, 50.0));
            let mut remover = Hum::new(rate, USUAL);
            let output = run(&mut remover, &input);
            assert!(remover.mains_hz().is_some());
            let start = second + second / 10;
            let part = start..start + second;
            let wanted = level_at(&clean[part.clone()], rate, hertz);
            let lost = wanted - level_at(&output[part.clone()], rate, hertz);
            let mut fixed = clean.clone();
            for k in 1..=3 {
                fixed = notch(&fixed, rate, 50.0 * f64::from(k), 4.0);
            }
            let notched = wanted - level_at(&fixed[part], rate, hertz);
            println!("{rate}: {hertz} Hz loses {lost:.4} dB, fixed 4 Hz notches {notched:.1} dB");
            assert!(lost.abs() < 0.05, "{lost}");
            if hertz != 110.0 {
                assert!(notched > 1.0, "{notched}");
            }
        }
    }
}

#[test]
fn auto_picks_the_right_mains_or_none() {
    for (hertz, wanted) in [(50.0, 50.0), (50.05, 50.0), (60.0, 60.0), (59.95, 60.0)] {
        let hum = steady_hum(RATE, 2.0, hertz);
        let sound = mix(&hum, &hiss(hum.len(), -70.0, 3));
        let mut remover = Hum::new(RATE, USUAL);
        run(&mut remover, &sound);
        let found = remover.mains_hz().expect("hum");
        assert!((found - wanted).abs() < 0.1, "{found}");
        // The other setting finds nothing to take away.
        let other = if wanted == 50.0 {
            Mains::Sixty
        } else {
            Mains::Fifty
        };
        let mut remover = Hum::new(
            RATE,
            Settings {
                mains: other,
                ..USUAL
            },
        );
        assert_eq!(run(&mut remover, &sound), sound);
    }
}

#[test]
fn a_guitar_without_hum_is_left_alone() {
    let mut sound = Vec::new();
    for hertz in [82.41, 98.0, 100.0, 110.0, 120.0, 146.83, 196.0, 246.94] {
        sound.extend(note(RATE, 1.5, hertz, -25.0, 20.0));
        sound.extend(silence(RATE, 0.2));
    }
    let sound = mix(&sound, &hiss(sound.len(), -75.0, 9));
    assert_eq!(run(&mut Hum::new(RATE, USUAL), &sound), sound);
}

/// Under the threshold: a steady note beside a multiple, and a fading note
/// exactly on one.
#[test]
fn a_quiet_note_is_not_cancelled() {
    for hertz in [49.0, 98.0, 110.0, 146.83, 246.94, 349.23] {
        let sound = note(RATE, 2.5, hertz, -54.0, 0.0);
        let output = run(&mut Hum::new(RATE, USUAL), &sound);
        assert_eq!(output, sound, "{hertz} Hz");
    }
    for hertz in [50.0, 100.0, 120.0, 150.0] {
        for fall in [4.0, 8.0] {
            let sound = note(RATE, 2.5, hertz, -54.0, fall);
            let output = run(&mut Hum::new(RATE, USUAL), &sound);
            assert_eq!(output, sound, "{hertz} Hz, {fall} dB/s");
        }
    }
}

/// The limit that the docs page states: a steady quiet tone that is exactly on
/// a low multiple cannot be told from hum.
#[test]
fn a_steady_quiet_tone_on_a_multiple_counts_as_hum() {
    let sound = note(RATE, 3.0, 100.0, -54.0, 0.0);
    let output = run(&mut Hum::new(RATE, USUAL), &sound);
    let from = 2 * RATE as usize;
    assert!(against(&output[from..], &sound[from..]) < -40.0);
}

/// A note rings out through the threshold, over hum. Its tail must not be
/// learned as hum and then added to the next note.
#[test]
fn a_ringing_tail_is_not_learned() {
    for (hertz, fall) in [(98.0, 6.0), (100.0, 4.0), (100.0, 12.0), (150.0, 6.0)] {
        let hum = steady_hum(RATE, 7.0, 50.0);
        let mut clean = silence(RATE, 1.0);
        clean.extend(note(RATE, 4.0, hertz, -45.0, fall));
        clean.extend(note(RATE, 2.0, 131.0, -12.0, 0.0));
        let output = run(&mut Hum::new(RATE, USUAL), &mix(&hum, &clean));
        let left = minus(&output, &clean);
        let second = RATE as usize;
        for (index, (left, hum)) in left.chunks(second).zip(hum.chunks(second)).enumerate() {
            let left = against(left, hum);
            assert!(left < 1.0, "{hertz} Hz, {fall} dB/s, {index} s: {left} dB");
        }
    }
}

#[test]
fn hiss_is_not_treated() {
    for (seed, db) in [(1, -52.0), (2, -60.0), (3, -80.0)] {
        let sound = hiss(4 * RATE as usize, db, seed);
        assert_eq!(run(&mut Hum::new(RATE, USUAL), &sound), sound);
    }
}

/// Hum with loud hiss over it still falls, and the hiss stays as it was.
#[test]
fn hum_in_hiss_still_falls() {
    let hum = steady_hum(RATE, 4.0, 50.0);
    let noise = hiss(hum.len(), -60.0, 5);
    let settings = Settings {
        threshold_db: -45.0,
        ..USUAL
    };
    let output = run(&mut Hum::new(RATE, settings), &mix(&hum, &noise));
    let from = 2 * RATE as usize;
    let left = against(&minus(&output, &noise)[from..], &hum[from..]);
    println!("hum in hiss: {left:.1} dB");
    assert!(left < -15.0, "{left}");
}

#[test]
fn amount_and_harmonics_set_what_is_taken_away() {
    let hum = steady_hum(RATE, 2.5, 50.0);
    let from = 2 * RATE as usize;
    for (amount, wanted) in [(0.5, -6.02), (0.9, -20.0)] {
        let output = run(&mut Hum::new(RATE, Settings { amount, ..USUAL }), &hum);
        let left = against(&output[from..], &hum[from..]);
        assert!((left - wanted).abs() < 0.2, "{amount}: {left}");
    }
    let settings = Settings {
        harmonics: 4,
        ..USUAL
    };
    let output = run(&mut Hum::new(RATE, settings), &hum);
    for k in 1..=16 {
        let level = |sound: &[f32]| level_at(&sound[from..], RATE, 50.0 * f64::from(k));
        let change = level(&output) - level(&hum);
        if k <= 4 {
            assert!(change < -40.0, "{k}: {change}");
        } else {
            assert!(change.abs() < 0.1, "{k}: {change}");
        }
    }
}

#[test]
fn amount_zero_passes_every_sample_unchanged() {
    let sound = mix(
        &steady_hum(RATE, 2.0, 50.0),
        &hiss(2 * RATE as usize, -70.0, 2),
    );
    let mut output = vec![0.0; sound.len()];
    let controls = [0.0, 0.0, 16.0, -50.0];
    HumPlugin::<1>::new(RATE).process(&controls, &[&sound], &mut [&mut output]);
    assert_eq!(output, sound);
}

/// The largest step between two samples.
fn steepest(sound: &[f32]) -> f32 {
    let steps = sound.windows(2).map(|x| (x[1] - x[0]).abs());
    steps.fold(0.0, f32::max)
}

/// After a note, newly learned hum takes the place of the old without a step.
#[test]
fn learning_again_after_a_note_does_not_click() {
    let hum = steady_hum(RATE, 3.5, 50.03);
    let mut clean = silence(RATE, 1.5);
    clean.extend(note(RATE, 0.737, 110.0, -20.0, 0.0));
    clean.resize(hum.len(), 0.0);
    let output = run(&mut Hum::new(RATE, USUAL), &mix(&hum, &clean));
    let taken = minus(&mix(&hum, &clean), &output);
    let (limit, found) = (1.05 * steepest(&hum), steepest(&taken));
    assert!(found > 0.5 * limit && found <= limit, "{found} and {limit}");
}

/// What is subtracted never steps by more than the hum itself does.
#[test]
fn a_control_that_jumps_does_not_click() {
    let hum = steady_hum(RATE, 6.0, 50.0);
    let mut remover = Hum::new(RATE, USUAL);
    let mut taken = Vec::new();
    for (index, part) in hum.chunks(RATE as usize / 4).enumerate() {
        if index >= 8 {
            remover.set(Settings {
                mains: [Mains::Auto, Mains::Fifty, Mains::Auto, Mains::Sixty][index / 4 % 4],
                amount: [1.0, 0.0][index % 2],
                harmonics: [32, 1, 16][index % 3],
                threshold_db: [-50.0, -90.0, -20.0][index % 3],
            });
        }
        taken.extend(minus(part, &run(&mut remover, part)));
    }
    let (limit, found) = (1.05 * steepest(&hum), steepest(&taken));
    assert!(found > 0.0 && found <= limit, "{found} against {limit}");
}

/// The guitar is unplugged or moves: what was learned must go quickly.
#[test]
fn hum_that_changes_in_a_pause_is_learned_again() {
    let hum = steady_hum(RATE, 5.0, 50.0);
    let from = 3 * RATE as usize;
    for (change, limit) in [(0.0, 0.3), (0.2, 0.9), (-1.0, 0.9), (4.0, 0.9)] {
        let mut sound = hum.clone();
        for x in &mut sound[from..] {
            *x *= change;
        }
        let settings = Settings {
            threshold_db: -40.0,
            ..USUAL
        };
        let output = run(&mut Hum::new(RATE, settings), &sound);
        let after = from + (limit * RATE) as usize;
        let left = against(&output[after..], &hum[after..]);
        println!("hum times {change}: {left:.1} dB after {limit} s");
        assert!(left < -20.0, "{change}: {left}");
    }
}

#[test]
fn each_side_has_its_own_hum() {
    let left = steady_hum(RATE, 2.5, 60.0);
    let right: Vec<f32> = left.iter().skip(137).map(|x| x * -0.3).collect();
    let frames = right.len();
    let left = &left[..frames];
    let mut outputs = [vec![0.0; frames], vec![0.0; frames]];
    let [a, b] = &mut outputs;
    let controls = CONTROLS.map(|control| control.default);
    HumPlugin::<2>::new(RATE).process(&controls, &[left, &right], &mut [a, b]);
    let from = 2 * RATE as usize;
    for (output, input) in outputs.iter().zip([left, &right]) {
        let fell = against(&output[from..], &input[from..]);
        assert!(fell < -50.0, "{fell}");
    }
    // A silent side stays silent, and the other is as in mono.
    let silent = vec![0.0; frames];
    let [a, b] = &mut outputs;
    HumPlugin::<2>::new(RATE).process(&controls, &[left, &silent], &mut [a, b]);
    assert!(b.iter().all(|x| *x == 0.0));
    let mut mono = vec![0.0; frames];
    HumPlugin::<1>::new(RATE).process(&controls, &[left], &mut [&mut mono]);
    assert_eq!(*a, mono);
}

#[test]
fn block_size_does_not_change_the_sound() {
    let mut clean = silence(RATE, 1.0);
    clean.extend(note(RATE, 0.5, 147.0, -20.0, 0.0));
    let sound = mix(&clean, &steady_hum(RATE, 1.5, 50.0));
    let render = |frames| {
        let mut plugin = HumPlugin::<1>::new(RATE);
        let mut output = vec![0.0; sound.len()];
        for (x, y) in sound.chunks(frames).zip(output.chunks_mut(frames)) {
            plugin.process(&[0.0, 90.0, 20.0, -50.0], &[x], &mut [y]);
        }
        output
    };
    let whole = render(1024);
    assert_eq!(render(1), whole);
    assert_eq!(render(48), whole);
}

#[test]
fn silence_gives_silence() {
    for rate in RATES {
        let output = run(&mut Hum::new(rate, USUAL), &silence(rate, 1.0));
        assert!(output.iter().all(|x| *x == 0.0));
        // Also after hum was learned, once it has let go.
        let mut remover = Hum::new(rate, USUAL);
        run(&mut remover, &steady_hum(rate, 1.0, 50.0));
        assert!(remover.mains_hz().is_some());
        let output = run(&mut remover, &silence(rate, 1.0));
        assert!(output[(0.5 * rate) as usize..].iter().all(|x| *x == 0.0));
    }
}

#[test]
fn a_restart_forgets_the_hum() {
    let sound = steady_hum(RATE, 1.0, 50.0);
    let controls = [1.0, 100.0, 8.0, -50.0];
    let mut plugin = HumPlugin::<1>::new(RATE);
    let (mut first, mut second) = (vec![0.0; sound.len()], vec![0.0; sound.len()]);
    plugin.process(&controls, &[&sound], &mut [&mut first]);
    plugin.reset();
    plugin.process(&controls, &[&sound], &mut [&mut second]);
    assert_ne!(first, sound);
    assert_eq!(first, second);
}

#[test]
fn bad_input_and_settings_stay_finite() {
    for rate in RATES {
        let mut plugin = HumPlugin::<1>::new(rate);
        let good = steady_hum(rate, 1.0, 50.0);
        let mut output = vec![0.0; good.len()];
        plugin.process(&[0.0, 100.0, 32.0, -20.0], &[&good], &mut [&mut output]);
        let mut noise = Noise::new(4);
        let mut output = [0.0; 64];
        for step in 0..1500 {
            let input = match step % 300 {
                0..50 => [0.0; 64],
                50 => [f32::NAN; 64],
                51 => [f32::INFINITY; 64],
                52 => [f32::MAX; 64],
                53 => [f32::MIN; 64],
                54..200 => core::array::from_fn(|_| 0.09 * noise.next()),
                _ => [0.5; 64],
            };
            let controls = if step % 14 < 7 {
                [2.0, 100.0, 32.0, -20.0]
            } else {
                [f32::NAN, f32::INFINITY, -5.0, 1.0e9]
            };
            plugin.process(&controls, &[&input], &mut [&mut output]);
            for (y, x) in output.iter().zip(input) {
                let x = if x.is_finite() { x } else { 0.0 };
                assert!(y.is_finite() && (y - x).abs() <= 0.2, "{x} became {y}");
            }
        }
    }
    for rate in [f32::NAN, f32::INFINITY, 0.0, -1.0] {
        let mut output = [0.0; 64];
        let mut plugin = HumPlugin::<1>::new(rate);
        plugin.process(&[], &[&[0.1; 64]], &mut [&mut output]);
        assert!(output.iter().all(|x| x.is_finite()));
    }
}

#[test]
fn the_control_table_matches_the_ttl_file() {
    for (kind, channels) in [("mono", 1), ("stereo", 2)] {
        let start = TTL
            .find(&format!("<urn:oxidal:plugin:hum#{kind}> a lv2:Plugin"))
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
        for (value, label) in ["Auto", "50 Hz", "60 Hz"].iter().enumerate() {
            let point = format!("[ rdfs:label \"{label}\" ; rdf:value {value} ]");
            assert!(text.contains(&point), "{label}");
        }
        assert_eq!(text.matches("lv2:AudioPort").count(), 2 * channels);
    }
}
