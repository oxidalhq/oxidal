// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! The processed sound itself: small enough for an AI program that can hear,
//! as a picture for one that can only see, and in full quality for the Library.
use crate::media::{MediaKind, MediaManifest, MediaPlayback, MediaRender, SCHEMA, Store};
use oxidal_engine::measurement::listen::transform;
use std::f64::consts::TAU;

/// Holds everything up to 11 kHz, which is all that a guitar cabinet lets through.
const SMALL_RATE: u32 = 24_000;
const LEVEL: f64 = 0.1;
const CEILING: f64 = 0.9;

pub(super) fn parse(reply: &[u8]) -> Result<(serde_json::Value, Vec<[f32; 2]>), String> {
    let broken = || {
        "This preset could not be played in the background. Check for missing models.".to_owned()
    };
    let line = reply.iter().position(|b| *b == b'\n').ok_or_else(broken)?;
    let heard = serde_json::from_slice::<Result<serde_json::Value, String>>(&reply[..line])
        .map_err(|_| broken())??;
    let samples = reply[line + 1..]
        .as_chunks::<8>()
        .0
        .iter()
        .map(|b| {
            [
                f32::from_le_bytes([b[0], b[1], b[2], b[3]]),
                f32::from_le_bytes([b[4], b[5], b[6], b[7]]),
            ]
        })
        .collect();
    Ok((heard, samples))
}

fn mono(samples: &[[f32; 2]]) -> Vec<f64> {
    samples
        .iter()
        .map(|[l, r]| (f64::from(*l) + f64::from(*r)) * 0.5)
        .collect()
}

/// Mono, 24 kHz and 16-bit. Every clip gets the same average level, because the
/// louder of two sounds always seems better.
pub(super) fn wav(samples: &[[f32; 2]], rate: u32) -> Vec<u8> {
    let sound = mono(samples);
    let ratio = f64::from(rate) / f64::from(SMALL_RATE);
    // A windowed sinc below the new limit, so that nothing folds back.
    let cutoff = 0.46 / ratio.max(1.0);
    let half = (16.0 * ratio.max(1.0)).ceil() as isize;
    let small: Vec<f64> = (0..(sound.len() as f64 / ratio) as usize)
        .map(|i| {
            let centre = i as f64 * ratio;
            let middle = centre.floor() as isize;
            (middle - half + 1..=middle + half)
                .filter_map(|n| {
                    let x = *sound.get(usize::try_from(n).ok()?)?;
                    let t = n as f64 - centre;
                    let sinc = if t.abs() < 1e-9 {
                        2.0 * cutoff
                    } else {
                        (TAU * cutoff * t).sin() / (TAU * 0.5 * t)
                    };
                    Some(x * sinc * (0.5 + 0.5 * (TAU * 0.5 * t / half as f64).cos()))
                })
                .sum()
        })
        .collect();
    // Pauses do not count towards the level.
    let mut blocks: Vec<f64> = small
        .chunks(SMALL_RATE as usize / 10)
        .map(|b| b.iter().map(|x| x * x).sum::<f64>() / b.len() as f64)
        .collect();
    let loudest = blocks.iter().copied().fold(1e-12, f64::max);
    blocks.retain(|p| *p > loudest * 1e-3);
    let average = (blocks.iter().sum::<f64>() / blocks.len().max(1) as f64).sqrt();
    let peak = small.iter().fold(1e-6, |m: f64, x| m.max(x.abs()));
    let gain = (LEVEL / average.max(1e-6)).min(CEILING / peak);
    let bytes = small.len() as u32 * 2;
    let mut out = Vec::with_capacity(44 + bytes as usize);
    out.extend(b"RIFF");
    out.extend((36 + bytes).to_le_bytes());
    out.extend(b"WAVEfmt ");
    out.extend(16u32.to_le_bytes());
    out.extend(1u16.to_le_bytes());
    out.extend(1u16.to_le_bytes());
    out.extend(SMALL_RATE.to_le_bytes());
    out.extend((SMALL_RATE * 2).to_le_bytes());
    out.extend(2u16.to_le_bytes());
    out.extend(16u16.to_le_bytes());
    out.extend(b"data");
    out.extend(bytes.to_le_bytes());
    for x in small {
        out.extend(((x * gain * 32767.0).round() as i16).to_le_bytes());
    }
    out
}

const WIDE: usize = 900;
const HIGH: usize = 420;
const LOWEST: f64 = 60.0;
const HIGHEST: f64 = 12_000.0;
/// Lines that the caller explains in words.
const LINES: [f64; 7] = [100.0, 200.0, 500.0, 1000.0, 2000.0, 5000.0, 10_000.0];

/// Time from left to right, 60 Hz at the bottom to 12 kHz at the top, brighter
/// for more energy. Every picture shows 70 dB below its own loudest point.
pub(super) fn picture(samples: &[[f32; 2]], rate: u32) -> Result<Vec<u8>, String> {
    const WINDOW: usize = 4096;
    let sound = mono(samples);
    let octaves = (HIGHEST / LOWEST).log2();
    let row_hz = |row: f64| LOWEST * (octaves * (1.0 - row / HIGH as f64)).exp2();
    let bin = |hz: f64| hz * WINDOW as f64 / f64::from(rate);
    let mut levels = vec![0.0f64; WIDE * HIGH];
    for x in 0..WIDE {
        let centre = x * sound.len() / WIDE;
        let mut re: Vec<f64> = (0..WINDOW)
            .map(|i| {
                let at = (centre + i).checked_sub(WINDOW / 2);
                at.and_then(|n| sound.get(n)).copied().unwrap_or(0.0)
                    * (0.5 - 0.5 * (TAU * i as f64 / WINDOW as f64).cos())
            })
            .collect();
        let mut im = vec![0.0; WINDOW];
        transform(&mut re, &mut im);
        for y in 0..HIGH {
            let (from, to) = (bin(row_hz(y as f64 + 1.0)), bin(row_hz(y as f64)));
            let last = (to as usize).clamp(from as usize, WINDOW / 2 - 1);
            levels[y * WIDE + x] = (from as usize..=last)
                .map(|b| re[b].powi(2) + im[b].powi(2))
                .fold(0.0, f64::max);
        }
    }
    let top = levels.iter().copied().fold(1e-12, f64::max);
    let lines =
        LINES.map(|hz| ((1.0 - (hz / LOWEST).log2() / octaves) * HIGH as f64).round() as usize);
    let image = image::RgbImage::from_fn(WIDE as u32, HIGH as u32, |x, y| {
        let power = levels[y as usize * WIDE + x as usize] / top;
        let v = (1.0 + 10.0 * power.max(1e-14).log10() / 70.0).clamp(0.0, 1.0);
        if lines.contains(&(y as usize)) && x % 12 < 4 {
            return image::Rgb([90, 150, 170]);
        }
        // Black, violet, orange, white.
        let part = |from: f64, to: f64| ((v - from) / (to - from)).clamp(0.0, 1.0);
        let red = 255.0 * part(0.1, 0.65);
        let green = 255.0 * part(0.45, 1.0);
        let blue = 130.0 * part(0.0, 0.35) * (1.0 - part(0.4, 0.7)) + 255.0 * part(0.8, 1.0);
        image::Rgb([red as u8, green as u8, blue.min(255.0) as u8])
    });
    let mut out = std::io::Cursor::new(Vec::new());
    image
        .write_to(&mut out, image::ImageFormat::Png)
        .map_err(|e| e.to_string())?;
    Ok(out.into_inner())
}

pub(super) fn base64(bytes: &[u8]) -> String {
    const LETTERS: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for part in bytes.chunks(3) {
        let word = part
            .iter()
            .enumerate()
            .fold(0u32, |w, (i, b)| w | u32::from(*b) << (16 - 8 * i));
        for i in 0..4 {
            out.push(if i <= part.len() {
                char::from(LETTERS[(word >> (18 - 6 * i) & 63) as usize])
            } else {
                '='
            });
        }
    }
    out
}

/// Saves the take beside the player's own reamps, exactly as the rig made it.
pub(super) fn keep(
    store: &Store,
    title: &str,
    samples: &[[f32; 2]],
    rate: u32,
    about: serde_json::Value,
) -> Result<String, String> {
    let said = |e: crate::media::MediaError| crate::capture::media_refusal(e).1;
    let bytes: Vec<u8> = samples
        .iter()
        .flatten()
        .flat_map(|x| x.to_le_bytes())
        .collect();
    store.admit(bytes.len() as u64).map_err(said)?;
    let staging = store.stage().map_err(said)?;
    let id = staging.id.clone();
    let file = format!("play-{rate}.f32");
    let write = || {
        let path = staging.file(&file)?;
        std::fs::write(&path, &bytes)?;
        crate::media_import::hash_file(&path)
    };
    let sha256 = match write() {
        Ok(sha256) => sha256,
        Err(error) => {
            let _ = store.abandon(staging);
            return Err(said(error));
        }
    };
    let manifest = MediaManifest {
        schema: SCHEMA,
        id: id.clone(),
        kind: MediaKind::Reamp,
        title: title.chars().take(80).collect::<String>().trim().to_owned(),
        created_at: crate::media::now_iso(),
        source: None,
        renders: vec![MediaRender {
            file,
            rate,
            channels: 2,
            frames: samples.len() as u64,
            sha256,
            resampler: None,
            peak_dbfs: None,
            loudness_lufs: None,
        }],
        playback: MediaPlayback { trim_db: 0.0 },
        provenance: Some(about),
    };
    store.finalize(staging, &manifest).map_err(said)?;
    Ok(id)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tone(hz: f64, gain: f64) -> Vec<[f32; 2]> {
        (0..96_000)
            .map(|i| [((TAU * hz * f64::from(i) / 48_000.0).sin() * gain) as f32; 2])
            .collect()
    }
    #[test]
    fn base64_matches_the_standard() {
        for (from, to) in [
            ("", ""),
            ("f", "Zg=="),
            ("fo", "Zm8="),
            ("foobar", "Zm9vYmFy"),
        ] {
            assert_eq!(base64(from.as_bytes()), to);
        }
    }
    #[test]
    fn a_clip_keeps_its_pitch_and_is_always_equally_loud() {
        let read = |wav: &[u8]| -> Vec<f64> {
            wav[44..]
                .as_chunks::<2>()
                .0
                .iter()
                .map(|b| f64::from(i16::from_le_bytes(*b)) / 32767.0)
                .collect()
        };
        for gain in [0.5, 0.005] {
            let clip = read(&wav(&tone(1000.0, gain), 48_000));
            assert_eq!(clip.len(), 48_000);
            let middle = &clip[2400..45_600];
            let level = (middle.iter().map(|x| x * x).sum::<f64>() / middle.len() as f64).sqrt();
            assert!((level - LEVEL).abs() < 0.002, "{level}");
            let turns = middle
                .windows(2)
                .filter(|w| w[0] < 0.0 && w[1] >= 0.0)
                .count();
            assert!((1799..=1801).contains(&turns));
        }
        // Above the small rate's limit nothing may fold back into hearing.
        let mut both = tone(1000.0, 0.1);
        for (x, y) in both.iter_mut().zip(tone(17_000.0, 0.5)) {
            x[0] += y[0];
            x[1] += y[1];
        }
        let clip = read(&wav(&both, 48_000));
        let peak = clip[2400..45_600]
            .iter()
            .fold(0.0f64, |m, x| m.max(x.abs()));
        assert!((peak - LEVEL * 2f64.sqrt()).abs() < 0.005, "{peak}");
    }
    #[test]
    fn a_picture_shows_the_note_at_its_height() {
        let png = picture(&tone(1000.0, 0.3), 48_000).unwrap();
        let image = image::load_from_memory(&png).unwrap().to_rgb8();
        let bright = |y: u32| u32::from(image.get_pixel(450, y)[1]);
        let row =
            ((1.0 - (1000.0f64 / LOWEST).log2() / (HIGHEST / LOWEST).log2()) * HIGH as f64) as u32;
        assert!((row - 4..row + 4).map(bright).max().unwrap() > 240);
        assert!(bright(20) < 10 && bright(HIGH as u32 - 20) < 10);
    }
}
