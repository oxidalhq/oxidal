// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Checks a finished preset the way a player hears it. Every function asks one
//! question about the sound that came out and answers with a number in dB.
//! Nothing here needs an amp engine, so the checks and the faults that they
//! must find run with every code change.
//! @see docs/audio-tests.md
use super::listen::transform;
use std::f64::consts::TAU;

pub type Frame = [f32; 2];
/// Nothing below this is heard next to normal playing.
const SILENCE: f64 = -140.0;

fn db(power: f64) -> f64 {
    (10.0 * power.max(1e-14).log10()).max(SILENCE)
}
fn power(part: &[Frame]) -> f64 {
    part.iter()
        .map(|[l, r]| (f64::from(*l).powi(2) + f64::from(*r).powi(2)) * 0.5)
        .sum::<f64>()
        / part.len().max(1) as f64
}
/// Average level in dB, of both sides together.
pub fn level(part: &[Frame]) -> f64 {
    db(power(part))
}
/// The level that playing reaches: the loudest tenth of 50 ms parts.
pub fn playing_level(part: &[Frame], rate: usize) -> f64 {
    let mut levels: Vec<f64> = part.chunks_exact(rate / 20).map(power).collect();
    levels.sort_by(f64::total_cmp);
    levels
        .get(levels.len() * 9 / 10)
        .map_or(SILENCE, |&p| db(p))
}

/// How sharp the sharpest corner is in each millisecond. A third difference
/// leaves almost nothing of a low note but keeps a step or a gap.
fn corners(part: &[Frame], rate: usize) -> Vec<f64> {
    let window = rate / 1000;
    let mut out = vec![0.0f64; part.len() / window + 1];
    for (i, w) in part.windows(4).enumerate() {
        for side in 0..2 {
            let [a, b, c, d] = [w[0], w[1], w[2], w[3]].map(|f| f64::from(f[side]));
            let corner = (d - 3.0 * c + 3.0 * b - a).abs();
            let slot = &mut out[(i + 3) / window];
            *slot = slot.max(corner);
        }
    }
    out
}

/// **Can I hear the change as a click?** The sharpest corner around a change,
/// against the sharpest one that either scene makes there by itself. A pick
/// attack is in both, so it does not count. 0 means no sharper than before.
///
/// `take`, `before` and `after` start at the same moment of one recording.
/// Only `during` counts, which is the fade and a little after it: later, an echo
/// may rightly repeat a sharp note that was played in the scene before.
pub fn click(
    take: &[Frame],
    before: &[Frame],
    after: &[Frame],
    rate: usize,
    during: std::ops::Range<usize>,
) -> f64 {
    let [take, before, after] =
        [take, before, after].map(|s| (corners(s, rate), playing_level(s, rate)));
    // A corner 50 dB below the playing cannot be heard under it.
    let floor = 10f64.powf((before.1.max(after.1) - 50.0) / 20.0);
    take.0
        .iter()
        .enumerate()
        .filter(|(ms, _)| during.contains(&(ms * rate / 1000)))
        .map(|(ms, corner)| {
            let near = ms.saturating_sub(12)..(ms + 13).min(before.0.len()).min(after.0.len());
            let usual = before.0[near.clone()]
                .iter()
                .chain(&after.0[near])
                .copied()
                .fold(floor, f64::max);
            20.0 * (corner / usual).max(1e-7).log10()
        })
        .fold(0.0, f64::max)
}

/// **Does the sound drop out or jump?** The deepest hole and the highest jump
/// in 10 ms parts. Up to the change the first scene counts, after the fade the
/// second one, and during the fade anything between them is right.
///
/// Only moments at which a string in `dry` sounds can show a hole. Between two
/// notes the new scene may ring by itself, and its echoes need time to build.
pub fn hole_and_jump(
    dry: &[f32],
    take: &[Frame],
    before: &[Frame],
    after: &[Frame],
    rate: usize,
    fade: std::ops::Range<usize>,
) -> (f64, f64) {
    let part = rate / 100;
    let of = |s: &[Frame]| s.chunks_exact(part).map(power).collect::<Vec<_>>();
    let (take, before, after) = (of(take), of(before), of(after));
    let strings: Vec<f64> = dry
        .chunks_exact(part)
        .map(|c| c.iter().map(|x| f64::from(*x).powi(2)).sum())
        .collect();
    let strongest = strings.iter().copied().fold(0.0, f64::max);
    let loudest = before.iter().chain(&after).copied().fold(0.0, f64::max);
    let (mut hole, mut jump) = (0.0f64, 0.0f64);
    let parts = before.len().min(after.len());
    for (i, &now) in take.iter().enumerate().take(parts) {
        // Notes may start a little earlier or later in the other scene.
        let near = i.saturating_sub(3)..(i + 4).min(parts);
        let first = &before[near.clone()];
        let second = &after[near];
        let frame = i * part;
        let expected = if frame + part <= fade.start {
            [first, &[]]
        } else if frame >= fade.end {
            [second, &[]]
        } else {
            [first, second]
        };
        let low = expected
            .iter()
            .copied()
            .flatten()
            .copied()
            .fold(f64::MAX, f64::min);
        // The first scene may still ring, so it can only add to the second.
        let high = [first, second]
            .into_iter()
            .flatten()
            .copied()
            .fold(0.0, f64::max);
        // A hole in a pause is no hole.
        let sounds = strings.get(i).is_some_and(|s| *s > strongest * 3e-3);
        if sounds && low > loudest * 1e-4 {
            hole = hole.max(db(low) - db(now));
        }
        if now > loudest * 1e-3 {
            jump = jump.max(db(now) - db(high));
        }
    }
    (hole, jump)
}

/// **Do echoes and reverb carry on?** What is left of the ringing after a
/// change, against the same ringing without one. Near 0 keeps all of it.
/// None when the first scene is dry, because then there is nothing to keep.
pub fn tail_kept(take: &[Frame], stayed: &[Frame], playing: f64) -> Option<f64> {
    (level(stayed) > playing - 45.0).then(|| level(take) - level(stayed))
}

/// **Is it silent when I stop?** The level of a pause against the playing.
pub fn pause_noise(pause: &[Frame], playing: f64) -> f64 {
    level(pause) - playing
}

/// **Does the gate cut my notes?** Counts sudden drops of the sound while the
/// string still rings at almost the same strength.
pub fn cut_notes(dry: &[f32], wet: &[Frame], rate: usize) -> usize {
    let part = rate / 200;
    let strings: Vec<f64> = dry
        .chunks_exact(part)
        .map(|c| db(c.iter().map(|x| f64::from(*x).powi(2)).sum::<f64>() / c.len() as f64))
        .collect();
    let heard: Vec<f64> = wet.chunks_exact(part).map(|c| db(power(c))).collect();
    let loud = heard.iter().copied().fold(SILENCE, f64::max);
    let strong = strings.iter().copied().fold(SILENCE, f64::max);
    let steps = 6;
    let (mut cuts, mut i) = (0, 20);
    while i + steps + 8 < heard.len().min(strings.len()) {
        let mean = |v: &[f64], from: usize| v[from..from + 4].iter().sum::<f64>() / 4.0;
        let fell = mean(&heard, i) - mean(&heard, i + steps);
        let string_fell = mean(&strings, i) - mean(&strings, i + steps);
        if fell > 18.0
            && fell > string_fell + 15.0
            && mean(&heard, i) > loud - 40.0
            && mean(&strings, i + steps) > strong - 45.0
        {
            cuts += 1;
            i += 40;
        } else {
            i += 1;
        }
    }
    cuts
}

/// The middle of the energy on a musical scale, in Hz.
pub fn brightness(part: &[Frame], rate: usize) -> f64 {
    let (mut weighted, mut all) = (0.0, 0.0);
    spectrum(part, 4096)
        .iter()
        .enumerate()
        .skip(1)
        .for_each(|(bin, p)| {
            let hz = bin as f64 * rate as f64 / 4096.0;
            if (60.0..12000.0).contains(&hz) {
                weighted += p * hz.log2();
                all += p;
            }
        });
    if all > 0.0 {
        (weighted / all).exp2()
    } else {
        0.0
    }
}
/// Level between two frequencies, in dB. A phone plays about 400 to 8000 Hz.
pub fn band_level(part: &[Frame], rate: usize, from: f64, to: f64) -> f64 {
    let bins = spectrum(part, 4096);
    db(bins
        .iter()
        .enumerate()
        .filter(|(bin, _)| (from..to).contains(&(*bin as f64 * rate as f64 / 4096.0)))
        .map(|(_, p)| p)
        .sum())
}
fn spectrum(part: &[Frame], size: usize) -> Vec<f64> {
    let mut total = vec![0.0; size / 2];
    let mut blocks = 0.0f64;
    for start in (0..part.len().saturating_sub(size - 1)).step_by(size / 2) {
        for side in 0..2 {
            let mut re: Vec<f64> = part[start..start + size]
                .iter()
                .enumerate()
                .map(|(i, x)| {
                    f64::from(x[side]) * (0.5 - 0.5 * (TAU * i as f64 / size as f64).cos())
                })
                .collect();
            let mut im = vec![0.0; size];
            transform(&mut re, &mut im);
            for (bin, sum) in total.iter_mut().enumerate() {
                *sum += re[bin].powi(2) + im[bin].powi(2);
            }
        }
        blocks += 1.0;
    }
    let scale = (size as f64).powi(2) * blocks.max(1.0) * 0.1875;
    total.iter_mut().for_each(|p| *p /= scale);
    total
}

/// **Does it answer to my hands?** How many dB the sound moves when the same
/// phrase is played from soft to hard, and the smallest step between two
/// strengths. A negative step means that harder playing got quieter.
pub fn touch(levels_soft_to_hard: &[f64]) -> (f64, f64) {
    let range =
        levels_soft_to_hard.last().unwrap_or(&0.0) - levels_soft_to_hard.first().unwrap_or(&0.0);
    let step = levels_soft_to_hard
        .windows(2)
        .map(|w| w[1] - w[0])
        .fold(f64::MAX, f64::min);
    (range, step)
}

/// **Are there notes that I did not play?** One steady tone goes in. Every
/// harmonic of it may come out; anything else is a false note, and high tones
/// into a distortion make them by aliasing. In dB against the whole sound.
///
/// `earlier` tones may still ring in a long reverb. They were played, so they
/// are neither wanted nor false here.
///
/// A preset may tune the guitar down or add an octave on purpose. If hardly
/// anything fits the tone itself, the semitone within an octave that fits best
/// counts as the tone.
pub fn false_notes(part: &[Frame], rate: usize, tone_hz: f64, earlier: &[f64]) -> f64 {
    const SIZE: usize = 16384;
    let bins = spectrum(part, SIZE);
    let width = rate as f64 / SIZE as f64;
    let share = |steps: i32| {
        let moved = 2_f64.powf(f64::from(steps) / 12.0);
        let (mut wanted, mut other) = (0.0, 0.0);
        for (bin, p) in bins.iter().enumerate() {
            let hz = bin as f64 * width;
            if !(150.0..10000.0).contains(&hz) {
                continue;
            }
            // Leaves room for the slow pitch movement of a chorus.
            let part_of = |tone: f64| {
                let harmonic = (hz / tone).round().max(1.0) * tone;
                (hz - harmonic).abs() < 12.0 + hz * 0.012
            };
            if part_of(tone_hz * moved) {
                wanted += p;
            } else if !earlier.iter().any(|&tone| part_of(tone * moved)) {
                other += p;
            }
        }
        db(other) - db(wanted + other)
    };
    let as_played = share(0);
    if as_played < -6.0 {
        return as_played;
    }
    (-12..=12).map(share).fold(as_played, f64::min)
}

/// **Does it hold up on a mono speaker?** What is lost when both sides are
/// added together, in the worst second.
pub fn mono_loss(part: &[Frame], rate: usize) -> f64 {
    let loud = playing_level(part, rate);
    part.chunks_exact(rate)
        .filter(|second| level(second) > loud - 20.0)
        .map(|second| {
            let mono: Vec<Frame> = second.iter().map(|[l, r]| [(l + r) * 0.5; 2]).collect();
            level(second) - level(&mono)
        })
        .fold(0.0, f64::max)
}

/// **Is it the same as before?** What is left when one take is taken away from
/// another, against the sound itself. Identical takes give the floor.
pub fn difference(a: &[Frame], b: &[Frame]) -> f64 {
    let rest: Vec<Frame> = a
        .iter()
        .zip(b)
        .map(|(a, b)| [a[0] - b[0], a[1] - b[1]])
        .collect();
    level(&rest) - level(a)
}

/// An order of scenes that makes every change from one to another exactly once.
pub fn every_change(scenes: usize) -> Vec<usize> {
    // Walk unused changes, and splice in a detour where the walk gets stuck.
    let mut left: Vec<Vec<usize>> = (0..scenes)
        .map(|from| (0..scenes).rev().filter(|to| *to != from).collect())
        .collect();
    let (mut walk, mut order) = (vec![0], vec![]);
    while let Some(&at) = walk.last() {
        match left.get_mut(at).and_then(Vec::pop) {
            Some(next) => walk.push(next),
            None => order.extend(walk.pop()),
        }
    }
    order.reverse();
    order
}

/// A plucked string, for tests that may not carry a recording: harmonics that
/// fade at their own speed, a short pick noise, and a new note every 300 ms.
/// The harmonics do not start together, as that would be a sawtooth, which has
/// an edge in every wave that hides a click.
pub fn strings(rate: usize, seconds: f64, strength: f64) -> Vec<f32> {
    let notes = [82.4, 123.5, 164.8, 207.7, 246.9, 329.6];
    let gap = rate * 3 / 10;
    (0..(seconds * rate as f64) as usize)
        .map(|i| {
            let t = (i % gap) as f64 / rate as f64;
            let f = notes[(i / gap) % notes.len()];
            let body: f64 = (1..12)
                .map(|h| {
                    let h = f64::from(h);
                    (TAU * f * h * t + 0.7 * h * h).sin() / h * (-t * (2.0 + h)).exp()
                })
                .sum();
            let pick = (TAU * 3100.0 * t).sin() * (-t * 900.0).exp() * 0.5;
            ((body + pick) * (t * 2000.0).min(1.0) * strength * 0.2) as f32
        })
        .collect()
}
/// Where a reading stops being good. Each limit lies between what clean takes
/// of finished presets read and what the weakest fault reads that must be found.
/// @see docs/audio-tests.md
pub mod limits {
    /// Clean changes read up to 6 dB, because a compressor still settles at
    /// the first note. One missing block of 64 samples reads at least 8.8 dB.
    pub const CLICK_DB: f64 = 8.0;
    /// Clean changes read up to 3.6 dB, a drop of 9 dB at least 6.4 dB.
    pub const HOLE_DB: f64 = 5.0;
    /// Clean changes read up to 3.2 dB, a jump of 12 dB at least 6.7 dB.
    pub const JUMP_DB: f64 = 4.0;
    /// Hiss and hum between the notes, against the playing.
    pub const NOISE_DB: f64 = -40.0;
    /// The recording moves 18 dB from the softest to the hardest take.
    pub const TOUCH_DB: f64 = 3.0;
    pub const MONO_LOSS_DB: f64 = 6.0;
    /// A dark and a bright guitar may differ this much in level.
    pub const GUITAR_DB: f64 = 4.0;
    pub const FALSE_NOTES_DB: f64 = -25.0;
    /// A phone plays little below 400 Hz. Less than this is left there.
    pub const PHONE_DB: f64 = -8.0;
    /// Less than this is left of the echoes after a change.
    pub const TAIL_DB: f64 = -12.0;
    /// Two takes of the same scene may not differ more than this.
    pub const REPEAT_DB: f64 = -60.0;
}
/// A plain sentence about what a player would notice, and where.
#[derive(Debug, Clone, PartialEq, serde::Serialize)]
pub struct Finding {
    /// A fault can be heard as broken. The rest is for the maker to decide.
    pub fault: bool,
    pub place: String,
    pub text: String,
}
/// Reads a finished report. Missing readings are left out, never guessed.
pub fn judge(report: &serde_json::Value) -> Vec<Finding> {
    use limits::*;
    let mut found = Vec::new();
    let mut add = |fault, place: &str, text: String| {
        found.push(Finding {
            fault,
            place: place.to_owned(),
            text,
        });
    };
    if report["repeat_db"].as_f64().is_some_and(|v| v > REPEAT_DB) {
        add(
            true,
            "Preset",
            "Sounds different each time it is played".into(),
        );
    }
    let rows = |key: &str| report[key].as_array().cloned().unwrap_or_default();
    for scene in rows("scenes") {
        let place = scene["scene"].as_str().unwrap_or("Scene");
        let read = |key: &str| scene[key].as_f64();
        if let Some(v) = read("noise_db").filter(|v| *v > NOISE_DB) {
            add(
                false,
                place,
                format!("Hum and hiss are only {:.0} dB below the playing", -v),
            );
        }
        if let Some(v) = read("touch_range_db").filter(|v| *v < TOUCH_DB) {
            add(
                false,
                place,
                format!("Playing harder changes the level by only {v:.1} dB"),
            );
        }
        if read("touch_smallest_step_db").is_some_and(|v| v < -0.5) {
            add(true, place, "Gets quieter when you play harder".into());
        }
        if let Some(v) = read("mono_loss_db").filter(|v| *v > MONO_LOSS_DB) {
            add(true, place, format!("Loses {v:.0} dB on a mono speaker"));
        }
        if let Some(v) = read("phone_db").filter(|v| *v < PHONE_DB) {
            add(
                false,
                place,
                format!(
                    "Mostly low notes: a phone speaker plays it {:.0} dB softer",
                    -v
                ),
            );
        }
        let list = |key: &str| -> Vec<f64> {
            let values = scene[key].as_array();
            values.map_or(vec![], |v| v.iter().filter_map(|x| x.as_f64()).collect())
        };
        let cuts: f64 = list("cut_notes").iter().sum();
        if cuts > 0.0 {
            add(true, place, format!("Cuts {cuts:.0} ringing notes"));
        }
        for (guitar, v) in ["dark", "bright"]
            .iter()
            .zip(list("other_guitars_level_db"))
        {
            if v.abs() > GUITAR_DB {
                add(
                    false,
                    place,
                    format!("A {guitar} guitar plays {v:+.0} dB here"),
                );
            }
        }
        // Noise between the notes reads as false notes too, so it comes first.
        let worst = list("false_notes_db").into_iter().fold(SILENCE, f64::max);
        if worst > FALSE_NOTES_DB && read("noise_db").is_some_and(|v| v < NOISE_DB) {
            add(
                false,
                place,
                format!("High notes bring false notes, {:.0} dB below them", -worst),
            );
        }
    }
    for change in rows("changes") {
        let name = |key: &str| change[key].as_str().unwrap_or("?").to_owned();
        let place = format!("{} > {}", name("from"), name("to"));
        let read = |key: &str| change[key].as_f64();
        if let Some(why) = change["refused"].as_str() {
            add(true, &place, format!("The change was refused: {why}"));
        }
        if read("click_db").is_some_and(|v| v > CLICK_DB) {
            add(true, &place, "Clicks".into());
        }
        if let Some(v) = read("hole_db").filter(|v| *v > HOLE_DB) {
            add(true, &place, format!("Drops out by {v:.0} dB"));
        }
        if let Some(v) = read("jump_db").filter(|v| *v > JUMP_DB) {
            add(true, &place, format!("Jumps up by {v:.0} dB"));
        }
        if read("tail_db").is_some_and(|v| v < TAIL_DB) {
            add(
                false,
                &place,
                "Cuts the echoes that were still ringing".into(),
            );
        }
    }
    found
}

/// Known faults, mixed into good sound to prove that the checks find them.
pub mod faults {
    use super::{Frame, TAU};

    pub fn at_db(strength: f64) -> f32 {
        10f64.powf(strength / 20.0) as f32
    }
    /// The speaker jumps to another position and returns within 2 ms.
    pub fn click(sound: &mut [Frame], at: usize, strength: f32) {
        for (i, frame) in sound[at..].iter_mut().take(96).enumerate() {
            let fade = 1.0 - i as f32 / 96.0;
            *frame = frame.map(|x| x + strength * fade);
        }
    }
    /// Blocks of audio are missing, as when the computer is late.
    pub fn gap(sound: &mut [Frame], at: usize, frames: usize) {
        sound[at..at + frames].fill([0.0; 2]);
    }
    /// A short part is louder or quieter.
    pub fn gain(sound: &mut [Frame], gain: f32) {
        let soft = (sound.len() / 4).clamp(1, 240);
        let length = sound.len();
        for (i, frame) in sound.iter_mut().enumerate() {
            let edge = (i.min(length - i) as f32 / soft as f32).min(1.0);
            *frame = frame.map(|x| x * (1.0 + (gain - 1.0) * edge));
        }
    }
    pub fn hiss(sound: &mut [Frame], strength: f32) {
        let mut seed = 0x2545_f491_u32;
        for frame in sound {
            for x in frame {
                seed ^= seed << 13;
                seed ^= seed >> 17;
                seed ^= seed << 5;
                *x += strength * 1.732 * (seed as f32 / u32::MAX as f32 * 2.0 - 1.0);
            }
        }
    }
    pub fn tone(sound: &mut [Frame], rate: usize, hz: f64, strength: f32) {
        for (i, frame) in sound.iter_mut().enumerate() {
            let x = (TAU * hz * i as f64 / rate as f64).sin() as f32 * strength * 1.414;
            *frame = frame.map(|y| y + x);
        }
    }
    /// One side is turned upside down by `share`: 1 is completely.
    pub fn upside_down(sound: &mut [Frame], share: f32) {
        for frame in sound {
            frame[1] *= 1.0 - 2.0 * share;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    const RATE: usize = 48000;
    fn strings(seconds: f64, strength: f64) -> Vec<f32> {
        super::strings(RATE, seconds, strength)
    }

    /// A small amp: some gain, a soft limit and a rounded top.
    fn amp(dry: &[f32], gain: f32) -> Vec<Frame> {
        let mut low = 0.0;
        dry.iter()
            .map(|x| {
                low += 0.45 * ((x * gain).tanh() - low);
                [low * 0.3, low * 0.3]
            })
            .collect()
    }
    /// Two scenes and a clean change between them in the middle.
    fn change() -> (Vec<Frame>, Vec<Frame>, Vec<Frame>) {
        let dry = strings(1.0, 1.0);
        let (a, b) = (amp(&dry, 1.5), amp(&dry, 9.0));
        let (start, fade) = (RATE / 2, RATE / 50);
        let take = (0..dry.len())
            .map(|i| {
                let t = (i.saturating_sub(start) as f32 / fade as f32).min(1.0);
                [0, 1].map(|s| a[i][s] * (1.0 - t) + b[i][s] * t)
            })
            .collect();
        (take, a, b)
    }

    #[test]
    fn a_clean_change_is_not_blamed() {
        let (take, a, b) = change();
        assert!(click(&take, &a, &b, RATE, RATE * 2 / 5..RATE * 3 / 5) < 3.0);
        let (hole, jump) = hole_and_jump(
            &strings(1.0, 1.0),
            &take,
            &a,
            &b,
            RATE,
            RATE / 2..RATE / 2 + RATE / 50,
        );
        assert!(hole < 2.0 && jump < 2.0, "{hole} {jump}");
    }
    #[test]
    fn a_click_during_a_change_is_found() {
        let (mut take, a, b) = change();
        faults::click(&mut take, RATE / 2 + 400, 0.1);
        assert!(click(&take, &a, &b, RATE, RATE * 2 / 5..RATE * 3 / 5) > 6.0);
    }
    #[test]
    fn one_missing_block_is_found() {
        let (mut take, a, b) = change();
        faults::gap(&mut take, RATE / 2 + 2000, 64);
        assert!(click(&take, &a, &b, RATE, RATE * 2 / 5..RATE * 3 / 5) > 6.0);
    }
    #[test]
    fn a_hole_and_a_jump_in_level_are_found() {
        let (clean, a, b) = change();
        for (gain, wanted) in [(-12.0, 0), (12.0, 1)] {
            let mut take = clean.clone();
            faults::gain(&mut take[RATE / 2..RATE / 2 + 4800], faults::at_db(gain));
            let (hole, jump) = hole_and_jump(
                &strings(1.0, 1.0),
                &take,
                &a,
                &b,
                RATE,
                RATE / 2..RATE / 2 + RATE / 50,
            );
            assert!([hole, jump][wanted] > 6.0, "{gain} {hole} {jump}");
        }
    }
    /// Found with a real preset: a change between two notes looked like a hole,
    /// because the new scene's echoes had not built up yet.
    #[test]
    fn echoes_that_still_have_to_build_up_are_not_a_hole() {
        let (_, a, mut b) = change();
        let mut take = b.clone();
        let mut dry = strings(1.0, 1.0);
        let rest = RATE * 11 / 20..RATE * 14 / 20;
        dry[rest.clone()].fill(0.0);
        for i in rest {
            (take[i], b[i]) = ([0.001; 2], [0.05; 2]);
        }
        let fade = RATE / 2..RATE / 2 + RATE / 50;
        let hole = |dry: &[f32]| hole_and_jump(dry, &take, &a, &b, RATE, fade.clone()).0;
        assert!(hole(&dry) < 2.0);
        assert!(hole(&vec![0.1; RATE]) > 10.0);
    }
    #[test]
    fn a_pause_shows_hiss_and_hum() {
        let playing = playing_level(&amp(&strings(1.0, 1.0), 9.0), RATE);
        let mut pause = vec![[0.0; 2]; RATE];
        assert!(pause_noise(&pause, playing) < -100.0);
        faults::hiss(&mut pause, faults::at_db(playing - 50.0));
        assert!((pause_noise(&pause, playing) + 50.0).abs() < 1.0);
        pause.fill([0.0; 2]);
        faults::tone(&mut pause, RATE, 50.0, faults::at_db(playing - 40.0));
        assert!((pause_noise(&pause, playing) + 40.0).abs() < 1.0);
    }
    #[test]
    fn a_gate_that_cuts_notes_is_found_and_a_natural_end_is_not() {
        let dry = strings(3.0, 1.0);
        let good = amp(&dry, 2.0);
        assert_eq!(cut_notes(&dry, &good, RATE), 0);
        let mut cut = good.clone();
        for note in [3, 6] {
            let at = note * RATE * 3 / 10 + RATE / 10;
            faults::gap(&mut cut, at, RATE / 6);
        }
        assert_eq!(cut_notes(&dry, &cut, RATE), 2);
    }
    #[test]
    fn touch_sees_a_preset_that_ignores_the_hands() {
        let at = |strength: f64| {
            let sound = amp(&strings(1.0, strength), 1.0);
            playing_level(&sound, RATE)
        };
        let (range, step) = touch(&[0.25, 0.5, 1.0].map(at));
        assert!(range > 9.0 && step > 4.0, "{range} {step}");
        assert_eq!(touch(&[-20.0, -20.0, -21.0]), (-1.0, -1.0));
    }
    #[test]
    fn false_notes_are_told_from_harmonics() {
        let f = 1318.5;
        let dry: Vec<f32> = (0..RATE)
            .map(|i| (TAU * f * i as f64 / RATE as f64).sin() as f32 * 0.5)
            .collect();
        let mut good: Vec<Frame> = dry.iter().map(|x| [(x * 1.5).tanh() * 0.3; 2]).collect();
        assert!(false_notes(&good, RATE, f, &[]) < -60.0);
        faults::tone(&mut good, RATE, 2100.0, 0.3 * faults::at_db(-30.0));
        assert!(false_notes(&good, RATE, f, &[]) > -35.0);
        // A preset that tunes down plays the same tone a semitone lower.
        let played = f * 2_f64.powf(1.0 / 12.0);
        let heard = false_notes(&good, RATE, played, &[]);
        assert!(
            (heard - false_notes(&good, RATE, f, &[])).abs() < 0.1,
            "{heard}"
        );
    }
    #[test]
    fn mono_shows_a_side_that_is_upside_down() {
        let mut sound = amp(&strings(2.0, 1.0), 4.0);
        assert!(mono_loss(&sound, RATE) < 0.1);
        faults::upside_down(&mut sound, 1.0);
        assert!(mono_loss(&sound, RATE) > 40.0);
    }
    #[test]
    fn a_tail_that_is_cut_is_found_and_a_dry_scene_is_left_out() {
        let ringing = vec![[0.01f32; 2]; RATE / 2];
        let quieter = vec![[0.001f32; 2]; RATE / 2];
        assert!(tail_kept(&ringing, &ringing, -20.0).unwrap().abs() < 0.01);
        assert!((tail_kept(&quieter, &ringing, -20.0).unwrap() + 20.0).abs() < 0.1);
        assert!(tail_kept(&quieter, &vec![[0.0; 2]; 100], -20.0).is_none());
    }
    #[test]
    fn two_takes_are_the_same_only_when_every_sample_is() {
        let a = amp(&strings(1.0, 1.0), 4.0);
        assert!(difference(&a, &a) < -100.0);
        let mut b = a.clone();
        faults::gain(&mut b, faults::at_db(0.1));
        assert!(difference(&a, &b) > -45.0);
    }
    #[test]
    fn every_change_happens_exactly_once() {
        for scenes in 1..=8 {
            let order = every_change(scenes);
            let mut pairs: Vec<_> = order.windows(2).map(|w| (w[0], w[1])).collect();
            pairs.sort_unstable();
            pairs.dedup();
            assert_eq!(pairs.len(), scenes * (scenes - 1));
            assert_eq!(order.len(), pairs.len() + 1);
            assert!(pairs.iter().all(|(a, b)| a != b));
        }
    }
    #[test]
    fn the_verdict_names_the_fault_and_leaves_a_good_preset_alone() {
        let mut report = serde_json::json!({
            "repeat_db": -115.0,
            "scenes": [{"scene": "Chop", "noise_db": -45.6, "touch_range_db": 7.7,
                "touch_smallest_step_db": 2.3, "mono_loss_db": 0.9, "cut_notes": [0, 0, 0, 0],
                "other_guitars_level_db": [0.0, 1.0], "false_notes_db": [-49.9, -54.1]}],
            "changes": [{"from": "Chop", "to": "Glass", "click_db": 6.1, "hole_db": 3.6,
                "jump_db": 2.0, "tail_db": -8.5, "refused": null}]
        });
        assert_eq!(judge(&report), []);
        report["changes"][0]["click_db"] = 8.8.into();
        report["scenes"][0]["cut_notes"] = serde_json::json!([0, 2, 0, 0]);
        report["scenes"][0]["noise_db"] = (-29.5).into();
        let found = judge(&report);
        assert_eq!(found.len(), 3);
        assert!(!found[0].fault && found[0].text.contains("30 dB below"));
        assert_eq!(
            (found[1].fault, found[1].text.as_str()),
            (true, "Cuts 2 ringing notes")
        );
        assert_eq!(
            (found[2].place.as_str(), found[2].text.as_str()),
            ("Chop > Glass", "Clicks")
        );
        assert_eq!(judge(&serde_json::json!({})), []);
    }
}
