// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

use super::*;
use alsa::{
    Ctl, PCM, ValueOr, card,
    ctl::DeviceIter,
    pcm::{Access, Format, HwParams},
};

fn direction(value: Direction) -> alsa::Direction {
    match value {
        Direction::Capture => alsa::Direction::Capture,
        Direction::Playback => alsa::Direction::Playback,
    }
}
fn format(value: SampleFormat) -> Format {
    match value {
        SampleFormat::S16 => Format::s16(),
        SampleFormat::S24 => Format::s24(),
        SampleFormat::S24Packed => Format::s24_3(),
        SampleFormat::S32 => Format::s32(),
        SampleFormat::Float => Format::float(),
    }
}

pub fn devices() -> Result<AudioDevices, String> {
    let mut result = AudioDevices {
        backend_available: true,
        streaming_available: false,
        endpoints: vec![],
        warnings: vec![],
    };
    // Bound malformed driver enumeration; partial results retain explicit warnings.
    for item in card::Iter::new().take(64) {
        let card = item.map_err(|e| e.to_string())?;
        let ctl = match Ctl::from_card(&card, true) {
            Ok(ctl) => ctl,
            Err(e) => {
                result
                    .warnings
                    .push(format!("Card {}: {e}", card.get_index()));
                continue;
            }
        };
        let info = ctl.card_info().map_err(|e| e.to_string())?;
        let id = info.get_id().map_err(|e| e.to_string())?;
        let name = info.get_name().map_err(|e| e.to_string())?;
        // IDs are used in ALSA's hardware-only name syntax, not accepted as arbitrary PCM expressions.
        if id.is_empty()
            || !id
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
        {
            result.warnings.push(format!(
                "Card {} has an unsupported ALSA ID",
                card.get_index()
            ));
            continue;
        }
        for device in DeviceIter::new(&ctl).take(64) {
            for d in [Direction::Capture, Direction::Playback] {
                match ctl.pcm_info(device as u32, 0, direction(d)) {
                    Ok(pcm) => result.endpoints.push(AudioEndpoint {
                        id: format!("hw:CARD={id},DEV={device}"),
                        name: format!("{name} — {}", pcm.get_name().unwrap_or("PCM")),
                        direction: d,
                    }),
                    // ENOENT: no stream in this direction. All other errors remain visible.
                    Err(e) if e.errno() == 2 => (),
                    Err(e) => result.warnings.push(format!("{id}/{device} {d:?}: {e}")),
                }
            }
        }
    }
    Ok(result)
}

pub fn probe(request: &AudioProbe) -> Result<AudioProbeResult, String> {
    let _pcm = configured(request).map_err(|e| {
        format!("Audio probe failed (device busy, disconnected or unsupported settings): {e}")
    })?;
    Ok(AudioProbeResult {
        configuration: request.clone(),
        buffer_frames: request.period_frames * request.periods,
        streaming_available: false,
    })
}
pub(crate) fn configured(request: &AudioProbe) -> Result<PCM, Box<dyn std::error::Error>> {
    let pcm = PCM::new(&request.endpoint, direction(request.direction), true)?;
    let hw = HwParams::any(&pcm)?;
    hw.set_rate_resample(false)?;
    hw.set_access(Access::RWInterleaved)?;
    hw.set_format(format(request.format))?;
    hw.set_channels(request.channels)?;
    hw.set_rate(request.sample_rate, ValueOr::Nearest)?;
    hw.set_period_size(request.period_frames.into(), ValueOr::Nearest)?;
    hw.set_periods(request.periods, ValueOr::Nearest)?;
    let expected_buffer = request.period_frames * request.periods;
    hw.set_buffer_size(expected_buffer.into())?;
    pcm.hw_params(&hw)?;
    let actual = pcm.hw_params_current()?;
    if actual.get_rate()? != request.sample_rate
        || actual.get_channels()? != request.channels
        || actual.get_period_size()? != i64::from(request.period_frames)
        || actual.get_periods()? != request.periods
        || actual.get_buffer_size()? != i64::from(expected_buffer)
        || actual.get_format()? != format(request.format)
        || actual.get_access()? != Access::RWInterleaved
    {
        return Err("ALSA changed the requested configuration; no settings were retained".into());
    }
    drop(actual);
    drop(hw);
    Ok(pcm)
}

/// First exact settings the endpoint accepts, preferring 48 kHz, stereo and a
/// short buffer. Only combinations the driver lists are opened.
fn accepted(endpoint: &str, direction_: Direction) -> Result<AudioProbe, String> {
    let candidates = {
        let pcm = PCM::new(endpoint, direction(direction_), true)
            .map_err(|e| format!("The interface is busy or was disconnected: {e}"))?;
        let mut found = vec![];
        for sample_rate in [48_000, 44_100, 96_000] {
            for channels in [2, 1, 4, 6, 8, 10, 12, 14, 16, 18, 20, 24, 32] {
                for sample_format in [
                    SampleFormat::S32,
                    SampleFormat::S24,
                    SampleFormat::S24Packed,
                    SampleFormat::S16,
                    SampleFormat::Float,
                ] {
                    let Ok(hw) = HwParams::any(&pcm) else {
                        continue;
                    };
                    if hw.set_rate_resample(false).is_ok()
                        && hw.set_access(Access::RWInterleaved).is_ok()
                        && hw.set_format(format(sample_format)).is_ok()
                        && hw.set_channels(channels).is_ok()
                        && hw.set_rate(sample_rate, ValueOr::Nearest).is_ok()
                    {
                        found.push((sample_rate, channels, sample_format));
                    }
                }
            }
        }
        found
    };
    for (sample_rate, channels, sample_format) in candidates {
        for (period_frames, periods) in [(128, 3), (128, 4), (256, 3), (256, 2), (512, 2)] {
            let request = AudioProbe {
                endpoint: endpoint.into(),
                direction: direction_,
                sample_rate,
                channels,
                format: sample_format,
                period_frames,
                periods,
            };
            if configured(&request).is_ok() {
                return Ok(request);
            }
        }
    }
    Err("This interface did not accept any settings Oxidal can use".into())
}

pub(crate) fn test_sound(endpoint: &str) -> Result<crate::test_sound::TestSoundResult, String> {
    let has = |wanted| {
        devices().map(|all| {
            all.endpoints
                .iter()
                .any(|e| e.id == endpoint && e.direction == wanted)
        })
    };
    if !has(Direction::Playback)? {
        return Err("This interface has no output, or was disconnected".into());
    }
    let output = accepted(endpoint, Direction::Playback)?;
    let input = if has(Direction::Capture)? {
        // One session needs the same rate and block size both ways.
        let same = AudioProbe {
            direction: Direction::Capture,
            ..output.clone()
        };
        let found = if configured(&same).is_ok() {
            same
        } else {
            let mut other = accepted(endpoint, Direction::Capture)?;
            other.period_frames = output.period_frames;
            other.periods = output.periods;
            other
        };
        if found.sample_rate != output.sample_rate || configured(&found).is_err() {
            return Err("The input and output of this interface need different settings. Set it up in Settings, under Audio".into());
        }
        Some(found)
    } else {
        None
    };
    play_test_sound(&output)?;
    Ok(crate::test_sound::TestSoundResult { input, output })
}

/// Writes the sound with a longer buffer than live playing uses, because this
/// thread has no real-time priority. It gives up rather than hold the device.
fn play_test_sound(output: &AudioProbe) -> Result<(), String> {
    let failed = |e: Box<dyn std::error::Error>| format!("The test sound did not play: {e}");
    let relaxed = AudioProbe {
        period_frames: 1024,
        periods: 4,
        ..output.clone()
    };
    let (pcm, buffer) = match configured(&relaxed) {
        Ok(pcm) => (pcm, 4096),
        Err(_) => (
            configured(output).map_err(failed)?,
            output.period_frames * output.periods,
        ),
    };
    let width = crate::samples::width(output.format);
    let frame = width * output.channels as usize;
    let mut sound = crate::test_sound::samples(output.sample_rate);
    // Silence after the notes lets the last of them leave the buffer.
    sound.extend(std::iter::repeat_n(0.0, buffer as usize));
    let mut bytes = vec![0; sound.len() * frame];
    for (value, frame) in sound.iter().zip(bytes.chunks_exact_mut(frame)) {
        for sample in frame.chunks_exact_mut(width) {
            crate::samples::encode(*value, output.format, sample)?;
        }
    }
    let io = pcm.io_bytes();
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(4);
    let mut written = 0;
    while written < bytes.len() {
        if std::time::Instant::now() > deadline {
            return Err("The interface stopped accepting sound".into());
        }
        match io.writei(&bytes[written..]) {
            Ok(frames) => written += frames * frame,
            Err(e) if e.errno() == 11 => {
                pcm.wait(Some(100)).map_err(|e| failed(e.into()))?;
            }
            // The buffer ran dry: restart it and carry on.
            Err(e) if e.errno() == 32 => pcm.prepare().map_err(|e| failed(e.into()))?,
            Err(e) => return Err(failed(e.into())),
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn real_alsa_null_pcm_configures_both_directions_and_releases() {
        // ALSA's own null plugin exercises real libasound without pretending to be a physical device.
        // It is deliberately unreachable through the public hardware-only probe API.
        for direction in [Direction::Capture, Direction::Playback] {
            for format in [
                SampleFormat::S16,
                SampleFormat::S24,
                SampleFormat::S24Packed,
                SampleFormat::S32,
                SampleFormat::Float,
            ] {
                let request = AudioProbe {
                    endpoint: "null".into(),
                    direction,
                    sample_rate: 48000,
                    channels: 2,
                    format,
                    period_frames: 128,
                    periods: 3,
                };
                for _ in 0..2 {
                    let result = probe(&request).unwrap();
                    assert_eq!(result.buffer_frames, 384);
                    assert!(!result.streaming_available);
                }
            }
        }
    }
    #[test]
    fn missing_pcm_is_a_real_failure() {
        let request = AudioProbe {
            endpoint: "hw:CARD=OXIDAL_MISSING,DEV=0".into(),
            direction: Direction::Capture,
            sample_rate: 48000,
            channels: 2,
            format: SampleFormat::S16,
            period_frames: 128,
            periods: 3,
        };
        assert!(probe(&request).is_err());
    }
}
