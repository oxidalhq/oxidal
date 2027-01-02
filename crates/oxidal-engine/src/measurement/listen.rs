// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Describes a sound in numbers: where its energy sits, how punchy and wide it
//! is, how it rings out and how noisy its pauses are. The sound is a guitar
//! recording played through a saved rig, or audio that is already recorded.
//! @see docs/ai-assistants.md#let-it-listen
use serde::{Deserialize, Serialize};
use std::f64::consts::TAU;
use std::path::PathBuf;

/// Raw little-endian float32 audio in the media store.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Clip {
    pub file: PathBuf,
    pub rate: u32,
    pub channels: u16,
    /// Without a start, the part with the most playing in it is used.
    pub start: Option<f32>,
    pub seconds: f32,
    pub gain_db: f32,
}
#[derive(Debug, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum Listen {
    Rig {
        target: super::Target,
        stream: Box<oxidal_audio::StreamConfig>,
        /// None plays the built-in test phrase.
        guitar: Option<Clip>,
        /// How hard the test phrase is played, as its peak in dBFS.
        phrase_peak_db: f32,
    },
    Audio {
        clip: Clip,
    },
}

/// Name, from and to in Hz.
const REGIONS: [(&str, f64, f64); 8] = [
    ("rumble", 20.0, 80.0),
    ("lows", 80.0, 200.0),
    ("low_mids", 200.0, 500.0),
    ("mids", 500.0, 1200.0),
    ("high_mids", 1200.0, 2500.0),
    ("presence", 2500.0, 5000.0),
    ("fizz", 5000.0, 10000.0),
    ("air", 10000.0, 20000.0),
];
const WINDOW: usize = 4096;
/// Echoes and reverbs are heard for this long after the last note.
#[cfg(feature = "native")]
const TAIL: f32 = 3.0;
const MOST: f32 = 20.0;

fn db(power: f64) -> f64 {
    10.0 * power.max(1e-14).log10()
}
fn tenth(x: f64) -> f64 {
    (x * 10.0).round() / 10.0
}

/// The hardest sample in dBFS.
#[cfg(any(feature = "native", test))]
fn peak_dbfs(samples: &[[f32; 2]]) -> f64 {
    let peak = samples
        .iter()
        .flatten()
        .fold(0.0f64, |m, x| m.max(f64::from(x.abs())));
    db(peak * peak)
}

/// In-place radix-2 transform of a power-of-two length.
pub fn transform(re: &mut [f64], im: &mut [f64]) {
    let n = re.len();
    let mut j = 0;
    for i in 1..n {
        let mut bit = n >> 1;
        while j & bit != 0 {
            j ^= bit;
            bit >>= 1;
        }
        j |= bit;
        if i < j {
            re.swap(i, j);
            im.swap(i, j);
        }
    }
    let mut size = 2;
    while size <= n {
        let step = -TAU / size as f64;
        for k in 0..size / 2 {
            let (sin, cos) = (step * k as f64).sin_cos();
            for a in (k..n).step_by(size) {
                let b = a + size / 2;
                let (x, y) = (re[b] * cos - im[b] * sin, re[b] * sin + im[b] * cos);
                (re[b], im[b]) = (re[a] - x, im[a] - y);
                re[a] += x;
                im[a] += y;
            }
        }
        size *= 2;
    }
}

/// `played` is where the guitar stops; what follows is the ring-out.
pub fn describe(
    samples: &[[f32; 2]],
    rate: u32,
    played: usize,
) -> Result<serde_json::Value, String> {
    if !(8000..=192_000).contains(&rate) {
        return Err("Unsupported measurement sample rate".into());
    }
    if samples.iter().flatten().any(|x| !x.is_finite()) {
        return Err("The sound is not valid audio".into());
    }
    let block = rate as usize / 10;
    let power = |part: &[[f32; 2]]| {
        part.iter()
            .map(|[l, r]| (f64::from(*l).powi(2) + f64::from(*r).powi(2)) * 0.5)
            .sum::<f64>()
            / part.len().max(1) as f64
    };
    let played = played.min(samples.len());
    let blocks: Vec<f64> = samples[..played].chunks_exact(block).map(power).collect();
    let mut sorted = blocks.clone();
    sorted.sort_by(f64::total_cmp);
    let at = |share: f64| sorted[((sorted.len() - 1) as f64 * share) as usize];
    if sorted.len() < 10 || at(0.95) < 1e-9 {
        return Err("The sound is silent or shorter than a second".into());
    }
    // Pauses say nothing about tone, so only parts within 30 dB of the loud ones count.
    let active = |p: f64| p > at(0.95) * 1e-3;
    let heard: Vec<f64> = blocks.iter().copied().filter(|p| active(*p)).collect();
    let level = heard.iter().sum::<f64>() / heard.len() as f64;
    let quiet = heard.iter().copied().fold(f64::MAX, f64::min);

    let mut spectrum = vec![0.0; WINDOW / 2];
    let (mut middle, mut side, mut peak) = (0.0, 0.0, 0.0f64);
    let mut start = 0;
    while start + WINDOW <= played {
        let part = &samples[start..start + WINDOW];
        start += WINDOW / 2;
        if !active(power(part)) {
            continue;
        }
        // The sides are added as power, so a wide sound does not lose its highs.
        for channel in 0..2 {
            let mut re: Vec<f64> = part
                .iter()
                .enumerate()
                .map(|(i, x)| {
                    f64::from(x[channel]) * (0.5 - 0.5 * (TAU * i as f64 / WINDOW as f64).cos())
                })
                .collect();
            let mut im = vec![0.0; WINDOW];
            transform(&mut re, &mut im);
            for (bin, total) in spectrum.iter_mut().enumerate() {
                *total += re[bin].powi(2) + im[bin].powi(2);
            }
        }
        for [l, r] in part {
            let (l, r) = (f64::from(*l), f64::from(*r));
            middle += ((l + r) * 0.5).powi(2);
            side += ((l - r) * 0.5).powi(2);
            peak = peak.max(l.abs()).max(r.abs());
        }
    }
    let hz = |bin: usize| bin as f64 * f64::from(rate) / WINDOW as f64;
    let all: f64 = (0..WINDOW / 2)
        .filter(|&b| (20.0..20000.0).contains(&hz(b)))
        .map(|b| spectrum[b])
        .sum();
    if all <= 0.0 {
        return Err("No steady sound to describe".into());
    }
    let regions: serde_json::Map<_, _> = REGIONS
        .iter()
        .map(|(name, from, to)| {
            let part: f64 = (0..WINDOW / 2)
                .filter(|&b| (*from..*to).contains(&hz(b)))
                .map(|b| spectrum[b])
                .sum();
            ((*name).to_owned(), tenth(db(part / all)).into())
        })
        .collect();
    // The middle of the energy on a musical scale, not in plain Hz.
    let centre = (1..WINDOW / 2)
        .filter(|&b| (20.0..20000.0).contains(&hz(b)))
        .map(|b| spectrum[b] * hz(b).log2())
        .sum::<f64>()
        / all;
    let mut out = serde_json::json!({
        "seconds": tenth(played as f64 / f64::from(rate)),
        "regions_db": regions,
        "centre_hz": centre.exp2().round(),
        "punch_db": tenth(db(peak * peak / level)),
        "loud_to_soft_db": tenth(db(at(0.95) / quiet)),
        "width_percent": (side / (middle + side).max(1e-14) * 100.0).round(),
        "mono_loss_db": tenth(db((middle + side) / middle.max(1e-14)).min(60.0)),
    });
    // Compare the first strong onset on identical performances. Use 5 ms
    // stereo RMS windows. A clip starting in the middle of a note has no
    // observable rise. A second note can affect the sustain reading.
    let window = rate as usize / 200;
    let envelope: Vec<f64> = samples[..played].chunks_exact(window).map(power).collect();
    let strongest = envelope.iter().copied().fold(0.0, f64::max);
    if let Some(high) = envelope.iter().position(|v| *v >= 0.81 * strongest) {
        let ms = window as f64 * 1000.0 / f64::from(rate);
        if let Some(low) = envelope[..high]
            .iter()
            .rposition(|v| *v <= 0.01 * strongest)
            && (high - low) as f64 * ms <= 500.0
        {
            out["attack_ms"] = tenth((high - low) as f64 * ms).into();
            if let Some(hold) = envelope.get(high + 20..high + 60) {
                out["sustain_db"] = tenth(db(hold.iter().sum::<f64>() / 40.0 / strongest)).into();
            }
        }
    }
    // A pause is only there when some part is far below the playing.
    if at(0.02) < level * 1e-3 {
        out["pause_noise_db"] = tenth(db(at(0.02) / level)).into();
    }
    let rest: Vec<f64> = samples[played..].chunks_exact(block).map(power).collect();
    if !rest.is_empty() {
        let last = rest.iter().rposition(|p| *p > level * 1e-3);
        out["ring_out_seconds"] = tenth(last.map_or(0.0, |i| (i + 1) as f64 / 10.0)).into();
        out["still_ringing"] = (last == Some(rest.len() - 1)).into();
    }
    Ok(out)
}

fn read(clip: &Clip) -> Result<Vec<[f32; 2]>, String> {
    use std::io::{BufReader, Read, Seek, SeekFrom};
    if !(1..=2).contains(&clip.channels)
        || !(8000..=192_000).contains(&clip.rate)
        || !(1.0..=MOST).contains(&clip.seconds)
        // The lowest guitar trim with very soft playing on top still fits.
        || !(-60.0..=40.0).contains(&clip.gain_db)
        || clip.start.is_some_and(|s| !s.is_finite() || s < 0.0)
    {
        return Err("Choose 1 to 20 seconds of mono or stereo audio".into());
    }
    let mut file = std::fs::File::open(&clip.file).map_err(|e| e.to_string())?;
    let frame = 4 * usize::from(clip.channels);
    let frames = file.metadata().map_err(|e| e.to_string())?.len() as usize / frame;
    let rate = clip.rate as usize;
    let wanted = ((clip.seconds * clip.rate as f32) as usize).min(frames);
    let start = match clip.start {
        Some(start) => (start * clip.rate as f32) as usize,
        None if wanted == frames => 0,
        None => {
            // One reading each 100 ms, without holding a whole song in memory.
            let mut source = BufReader::new(&mut file);
            let mut bytes = vec![0; rate / 10 * frame];
            let mut levels = Vec::new();
            while source.read_exact(&mut bytes).is_ok() {
                levels.push(
                    bytes
                        .as_chunks::<4>()
                        .0
                        .iter()
                        .map(|b| f64::from(f32::from_le_bytes(*b)).powi(2))
                        .sum::<f64>(),
                );
            }
            let size = (wanted / (rate / 10)).max(1);
            let mut sorted = levels.clone();
            sorted.sort_by(f64::total_cmp);
            let loud = sorted.get(levels.len() * 9 / 10).copied().unwrap_or(0.0);
            // Capped, so that one loud hit does not beat steady playing.
            let best = levels
                .windows(size)
                .map(|w| w.iter().map(|p| p.min(loud)).sum::<f64>())
                .enumerate()
                .max_by(|a, b| a.1.total_cmp(&b.1))
                .map_or(0, |(i, _)| i);
            best * (rate / 10)
        }
    };
    if start + rate > frames {
        return Err("That start leaves less than a second of audio".into());
    }
    file.seek(SeekFrom::Start((start * frame) as u64))
        .map_err(|e| e.to_string())?;
    let mut bytes = vec![0; wanted.min(frames - start) * frame];
    file.read_exact(&mut bytes).map_err(|e| e.to_string())?;
    let gain = 10f32.powf(clip.gain_db / 20.0);
    let values: Vec<f32> = bytes
        .as_chunks::<4>()
        .0
        .iter()
        .map(|b| f32::from_le_bytes(*b) * gain)
        .collect();
    Ok(if clip.channels == 2 {
        values.as_chunks::<2>().0.to_vec()
    } else {
        values.into_iter().map(|x| [x; 2]).collect()
    })
}

/// The description, and the sound it describes.
pub type Heard = (serde_json::Value, Vec<[f32; 2]>);

pub fn listen(root: &std::path::Path, request: Listen) -> Result<Heard, String> {
    match request {
        Listen::Audio { clip } => {
            let samples = read(&clip)?;
            let mut out = describe(&samples, clip.rate, samples.len())?;
            out["rate"] = clip.rate.into();
            Ok((out, samples))
        }
        #[cfg(feature = "native")]
        Listen::Rig {
            target,
            mut stream,
            guitar,
            phrase_peak_db,
        } => {
            let rate = stream.input.sample_rate;
            // A device set to mono would hide the width and what mono loses.
            stream.levels.mono = false;
            if let Some(guitar) = guitar.as_ref().filter(|g| g.rate != rate) {
                return Err(format!(
                    "The recording is at {} Hz and Oxidal runs at {rate} Hz",
                    guitar.rate
                ));
            }
            let dry = guitar.as_ref().map(read).transpose()?;
            let length = dry.as_ref().map(Vec::len);
            let mut samples = Vec::new();
            let levels = super::render(
                root,
                super::Request {
                    target,
                    stream: *stream,
                    peak_db: phrase_peak_db,
                    // The meter skips its settling second.
                    seconds: length.map_or(8.0, |frames| {
                        (frames as f32 / rate as f32 + TAIL - 1.0).max(1.0)
                    }),
                },
                None,
                None,
                Some(&mut samples),
                dry.as_deref(),
                None,
            )?;
            if dry.is_none() {
                samples.drain(..(rate as usize).min(samples.len()));
            }
            let mut out = describe(&samples, rate, length.unwrap_or(samples.len()))?;
            out["lufs"] = tenth(f64::from(levels[0])).into();
            out["rate"] = rate.into();
            // What really went in, so that runs at different levels can be compared.
            let input = dry.as_deref().map_or(f64::from(phrase_peak_db), peak_dbfs);
            out["input_peak_dbfs"] = tenth(input).into();
            if let Some(dry) = dry {
                // How much the rig evens out the playing: drive and compression.
                let punch = |v: &serde_json::Value| v["punch_db"].as_f64().unwrap_or(0.0);
                let before = describe(&dry, rate, dry.len())?;
                out["squash_db"] = tenth(punch(&before) - punch(&out)).into();
            }
            Ok((out, samples))
        }
        #[cfg(not(feature = "native"))]
        Listen::Rig { .. } => {
            let _ = root;
            Err("This build cannot play rigs".into())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    const RATE: u32 = 48000;

    fn tone(hz: f64, seconds: f64, gain: f64) -> Vec<[f32; 2]> {
        (0..(seconds * f64::from(RATE)) as usize)
            .map(|i| [((TAU * hz * i as f64 / f64::from(RATE)).sin() * gain) as f32; 2])
            .collect()
    }
    #[test]
    fn a_tone_lands_in_its_region_at_any_level() {
        for (name, from, to) in &REGIONS {
            for gain in [0.5, 0.01] {
                let sound = tone((from * to).sqrt(), 2.0, gain);
                let heard = describe(&sound, RATE, sound.len()).unwrap();
                assert!(heard["regions_db"][name].as_f64().unwrap() > -1.0, "{name}");
                assert!((heard["punch_db"].as_f64().unwrap() - 3.0).abs() < 0.2);
                assert_eq!(heard["width_percent"], 0.0);
            }
        }
        assert!(describe(&tone(440.0, 2.0, 0.0), RATE, 96000).is_err());
    }
    #[test]
    fn compares_attack_and_sustain_at_equal_pitch_and_different_levels() {
        for (rise, hold, gain) in [(0.025, 0.25, 0.5), (0.100, 0.8, 0.1)] {
            let mut sound = tone(1000., 2., gain);
            for (i, frame) in sound.iter_mut().enumerate() {
                let t = i as f64 / f64::from(RATE) - 0.1;
                let scale = if t > rise + 0.01 {
                    hold
                } else {
                    (t / rise).clamp(0., 1.)
                };
                for sample in frame {
                    *sample *= scale as f32;
                }
            }
            let heard = describe(&sound, RATE, sound.len()).unwrap();
            assert!((heard["attack_ms"].as_f64().unwrap() - rise * 800.).abs() <= 10.);
            assert!((heard["sustain_db"].as_f64().unwrap() - db(hold * hold)).abs() <= 0.2);
        }
        let held = describe(&tone(1000., 2., 0.5), RATE, 96000).unwrap();
        assert!(held["attack_ms"].is_null() && held["sustain_db"].is_null());
    }
    #[test]
    fn hears_width_pauses_and_the_ring_out() {
        let mut sound = tone(440.0, 2.0, 0.5);
        sound.extend(vec![[0.0001; 2]; 24000]);
        let played = sound.len();
        sound.extend(tone(440.0, 1.0, 0.1));
        sound.extend(vec![[0.0; 2]; 48000]);
        let heard = describe(&sound, RATE, played).unwrap();
        assert!(heard["pause_noise_db"].as_f64().unwrap() < -60.0);
        assert_eq!(heard["ring_out_seconds"], 1.0);
        assert_eq!(heard["still_ringing"], false);
        for frame in &mut sound {
            frame[1] = -frame[1];
        }
        let wide = describe(&sound, RATE, played).unwrap();
        assert_eq!(wide["width_percent"], 100.0);
        assert_eq!(
            wide["regions_db"]["low_mids"],
            heard["regions_db"]["low_mids"]
        );
    }
    #[test]
    fn finds_the_part_with_the_most_playing() {
        let file = std::env::temp_dir().join(format!("oxidal-listen-{}.f32", std::process::id()));
        let mut sound = tone(440.0, 4.0, 0.0);
        sound.extend(tone(3000.0, 3.0, 0.3));
        sound.extend(tone(440.0, 4.0, 0.0));
        let bytes: Vec<u8> = sound
            .iter()
            .flatten()
            .flat_map(|x| x.to_le_bytes())
            .collect();
        std::fs::write(&file, bytes).unwrap();
        let clip = |start| Clip {
            file: file.clone(),
            rate: RATE,
            channels: 2,
            start,
            seconds: 3.0,
            gain_db: 0.0,
        };
        let root = std::path::Path::new("/");
        let (heard, samples) = listen(root, Listen::Audio { clip: clip(None) }).unwrap();
        assert_eq!(samples.len(), 144_000);
        assert!(heard["regions_db"]["presence"].as_f64().unwrap() > -0.1);
        assert!(heard.get("pause_noise_db").is_none());
        // The gain is in the samples, so the reported level is what the rig gets.
        for (gain_db, peak) in [(0.0, -10.5), (-48.0, -58.5), (6.0, -4.5)] {
            let played = read(&Clip {
                gain_db,
                ..clip(None)
            })
            .unwrap();
            assert_eq!(tenth(peak_dbfs(&played)), peak);
        }
        assert!(
            listen(
                root,
                Listen::Audio {
                    clip: clip(Some(0.0))
                }
            )
            .is_err()
        );
        assert!(
            listen(
                root,
                Listen::Audio {
                    clip: clip(Some(60.0))
                }
            )
            .is_err()
        );
        std::fs::remove_file(file).unwrap();
    }
}
