// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.
//! One comparison owns up to three stereo renders. Only preview samples are scaled.
use super::*;
use ebur128::{EbuR128, Mode};
use sha2::{Digest, Sha256};

const MAX_BYTES: usize = 32 * 1024 * 1024;
fn path(dir: &Path, key: &str) -> PathBuf {
    dir.join(format!("{:x}.pcm", Sha256::digest(key)))
}

pub(super) fn present(dir: &Path, item: &Value) -> bool {
    item["key"]
        .as_str()
        .is_some_and(|key| path(dir, key).is_file())
}
pub(super) fn prune(dir: &Path, items: &[Value]) -> Result<()> {
    let keep: Vec<_> = items
        .iter()
        .filter_map(|t| t["key"].as_str().map(|s| path(dir, s)))
        .collect();
    for entry in fs::read_dir(dir).map_err(io)? {
        let file = entry.map_err(io)?.path();
        if file.extension().is_some_and(|v| v == "pcm" || v == "tmp") && !keep.contains(&file) {
            fs::remove_file(file).map_err(io)?;
        }
    }
    Ok(())
}

fn bytes(dir: &Path, item: &Value) -> Result<Vec<u8>> {
    let file = path(dir, item["key"].as_str().ok_or("Render has no key")?);
    if fs::metadata(&file).map_err(io)?.len() > MAX_BYTES as u64 {
        return Err("Preview exceeds storage limit".into());
    }
    let pcm = fs::read(file).map_err(io)?;
    if item["digest"] != format!("{:x}", Sha256::digest(&pcm))
        || pcm.len() % 8 != 0
        || pcm.is_empty()
    {
        return Err("Damaged preview. Render again.".into());
    }
    Ok(pcm)
}

pub(super) fn measure(dir: &Path, key: &str, render: audio::Rendered) -> Result<Value> {
    let audio::Rendered {
        rate,
        samples,
        measurements,
    } = render;
    if samples.len() > MAX_BYTES / 8 || samples.is_empty() || !(8000..=192000).contains(&rate) {
        return Err("Unsupported render length or rate".into());
    }
    let flat = samples.as_flattened();
    if !flat.iter().all(|x| x.is_finite()) {
        return Err("Invalid audio samples".into());
    }
    let mut meter = EbuR128::new(2, rate, Mode::I).map_err(|e| e.to_string())?;
    meter.add_frames_f32(flat).map_err(|e| e.to_string())?;
    let raw = meter.loudness_global().map_err(|e| e.to_string())?;
    let peak = flat.iter().map(|v| v.abs()).fold(0.0f32, f32::max) as f64;
    if !raw.is_finite() || peak == 0.0 {
        return Err("This take is too quiet to match.".into());
    }
    let pcm: Vec<u8> = flat.iter().flat_map(|v| v.to_le_bytes()).collect();
    let digest = format!("{:x}", Sha256::digest(&pcm));
    media::write_atomic(&path(dir, key), &pcm).map_err(io)?;
    Ok(
        json!({"key":key,"digest":digest,"rate":rate,"frames":samples.len(),"raw_lufs":raw,"peak_dbfs":20.0*peak.log10(),"measurements":measurements,"measured_at":media::now_iso(),"method":"EBU R128 integrated stereo v1"}),
    )
}

pub(super) fn reused(dir: &Path, old: &[Value], key: &str) -> Option<Value> {
    old.iter()
        .find(|t| t["key"] == key && bytes(dir, t).is_ok())
        .cloned()
}

pub(super) fn match_levels(takes: &mut [Value]) -> Result<()> {
    if takes.len() != 3
        || takes
            .iter()
            .any(|t| t["frames"] != takes[0]["frames"] || t["rate"] != takes[0]["rate"])
    {
        return Err("Takes have different lengths or rates".into());
    }
    let mut target = -20.0f64;
    for t in takes.iter() {
        let loud = t["raw_lufs"].as_f64().ok_or("Unknown take level")?;
        let peak = t["peak_dbfs"].as_f64().ok_or("Unknown peak level")?;
        target = target.min(loud - peak - 1.0);
    }
    for t in takes {
        t["gain_db"] = json!(target - t["raw_lufs"].as_f64().unwrap());
    }
    Ok(())
}

pub(super) fn wav(dir: &Path, take: &Value) -> Result<Vec<u8>> {
    let pcm = bytes(dir, take)?;
    let gain = 10.0_f64.powf(take["gain_db"].as_f64().ok_or("Unmatched preview")? / 20.0);
    let rate = take["rate"]
        .as_u64()
        .filter(|n| (8000..=192000).contains(n))
        .ok_or("Invalid rate")? as u32;
    let len = (pcm.len() / 2) as u32;
    let mut out = Vec::with_capacity(len as usize + 44);
    out.extend(b"RIFF");
    out.extend((len + 36).to_le_bytes());
    out.extend(b"WAVEfmt ");
    out.extend(16u32.to_le_bytes());
    out.extend(1u16.to_le_bytes());
    out.extend(2u16.to_le_bytes());
    out.extend(rate.to_le_bytes());
    out.extend((rate * 4).to_le_bytes());
    out.extend(4u16.to_le_bytes());
    out.extend(16u16.to_le_bytes());
    out.extend(b"data");
    out.extend(len.to_le_bytes());
    for sample in pcm.chunks_exact(4) {
        let value = f32::from_le_bytes(sample.try_into().unwrap()) as f64;
        out.extend(((value * gain * 32767.0).round() as i16).to_le_bytes());
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn audition_matches_without_clipping_or_rewriting_source_levels() {
        let mut takes = [
            json!({"rate":48000,"frames":480000,"peak_dbfs":-1,"raw_lufs":-27}),
            json!({"rate":48000,"frames":480000,"peak_dbfs":-4,"raw_lufs":-12}),
            json!({"rate":48000,"frames":480000,"peak_dbfs":-18,"raw_lufs":-31}),
        ];
        let raw = takes.clone();
        match_levels(&mut takes).unwrap();
        for (t, source) in takes.iter().zip(raw) {
            assert_eq!(source["raw_lufs"], t["raw_lufs"]);
            let gain = t["gain_db"].as_f64().unwrap();
            assert!(t["peak_dbfs"].as_f64().unwrap() + gain <= -1.0);
            assert_eq!(t["raw_lufs"].as_f64().unwrap() + gain, -27.0);
        }
        takes[2]["frames"] = json!(400);
        assert!(match_levels(&mut takes).is_err());
    }
}
