// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.
//! Feedback for one clearly picked note per beat. Do not infer chord accuracy.
//! @see docs/ai-assistants.md
use super::{Shared, input, quality};
use serde_json::{Value, json};

fn score(raw: &[f32], rate: u32, channels: u16, bpm: f64, offset: f64) -> Value {
    let beat = 60000. / bpm;
    let hop = (rate / 200) as usize;
    let width = hop * usize::from(channels);
    let ms = 1000. * hop as f64 / f64::from(rate);
    let envelope: Vec<_> = raw
        .chunks(width)
        .map(|chunk| {
            (chunk.iter().map(|x| f64::from(*x).powi(2)).sum::<f64>() / chunk.len() as f64).sqrt()
        })
        .collect();
    let peak = envelope.iter().copied().fold(0., f64::max);
    let threshold = (peak * 0.06).max(0.0003);
    let expected = ((1000. * raw.len() as f64 / f64::from(rate) / f64::from(channels) - offset)
        / beat)
        .ceil()
        .max(0.) as usize;
    let mut strikes = vec![];
    let mut levels = vec![];
    let mut baseline = 0.;
    let mut last = -1000.;
    let mut previous = None;
    let mut extra = 0;
    for (i, &amplitude) in envelope.iter().enumerate() {
        let time = i as f64 * ms;
        if amplitude > threshold && amplitude > baseline * 2.2 && time - last > 75. {
            last = time;
            let n = ((time - offset) / beat).round();
            if n < 0. || n >= expected as f64 || previous == Some(n) {
                extra += 1;
            } else {
                previous = Some(n);
                let strength = envelope[i..(i + 8).min(envelope.len())]
                    .iter()
                    .copied()
                    .fold(0., f64::max);
                levels.push(20. * strength.log10());
                strikes.push(time - offset - n * beat);
            }
        }
        baseline = baseline * 0.6 + amplitude * 0.4;
    }
    let mut out = json!({"expected":expected,"matched":strikes.len(),"extra":extra,"offsets_ms":strikes,"attack_dbfs":levels,"resolution_ms":ms,"confidence":"low"});
    if strikes.len() >= 3 && strikes.len() * 4 >= expected * 3 && extra <= 1 {
        let n = strikes.len() as f64;
        let error = strikes.iter().map(|x| x.abs()).sum::<f64>() / n;
        let bias = strikes.iter().sum::<f64>() / n;
        let mean = levels.iter().sum::<f64>() / n;
        let variation = (levels.iter().map(|x| (x - mean).powi(2)).sum::<f64>() / n).sqrt();
        out["confidence"] = "regular attacks".into();
        out["mean_absolute_ms"] = error.into();
        out["mean_signed_ms"] = bias.into();
        out["dynamics_std_db"] = variation.into();
        out["steady_beat_cost"] = (error / beat
            + variation / 20.
            + (expected - strikes.len() + extra) as f64 / expected as f64)
            .into();
    }
    out
}
pub(in crate::audition) fn coach(shared: &Shared, args: &Value) -> Result<Value, String> {
    let bpm = args["bpm"]
        .as_f64()
        .filter(|v| (30.0..=300.).contains(v))
        .ok_or("Choose a tempo from 30 to 300 BPM.")?;
    let step = args
        .get("step")
        .map_or(Some(5.), Value::as_f64)
        .filter(|v| (0.0..=20.).contains(v))
        .ok_or("Choose a speed step from 0 to 20 BPM.")?;
    let count = args
        .get("count_in")
        .map_or(Some(4), Value::as_u64)
        .filter(|n| *n <= 16)
        .ok_or("Choose 0 to 16 count-in beats.")?;
    let beat = 60000. / bpm;
    let offset = args
        .get("offset_ms")
        .map_or(Some(0.), Value::as_f64)
        .filter(|v| (0.0..beat).contains(v))
        .ok_or("Choose a first beat offset within one beat.")?;
    let more = args
        .get("takes")
        .map_or(Some(&[][..]), |v| v.as_array().map(Vec::as_slice))
        .filter(|a| a.len() <= 8)
        .ok_or("Choose up to eight additional takes.")?;
    let mut results = vec![];
    for passage in std::iter::once(&args["passage"]).chain(more) {
        let plan = input(shared, passage)?;
        if passage["seconds"] != args["passage"]["seconds"] {
            return Err("Compare equal passage lengths.".into());
        }
        let raw = plan.raw()?;
        let signal = quality(&raw, plan.clip.rate, plan.clip.channels)?;
        let mut r = score(&raw, plan.clip.rate, plan.clip.channels, bpm, offset);
        r["signal"] = signal;
        r["recording"] = passage["recording"].clone();
        r["start"] = passage["start"].clone();
        r["sha256"] = plan.digest.into();
        results.push(r);
    }
    review(args, results, bpm, step, count)
}

fn review(
    args: &Value,
    results: Vec<Value>,
    bpm: f64,
    step: f64,
    count: u64,
) -> Result<Value, String> {
    let beat = 60000. / bpm;
    let best = results
        .iter()
        .enumerate()
        .filter_map(|(i, r)| r["steady_beat_cost"].as_f64().map(|v| (i, v)))
        .min_by(|a, b| a.1.total_cmp(&b.1))
        .map(|(i, _)| i);
    // The player's choice can differ from the most even performance. Keep
    // both so a manual choice never changes a measured score.
    let selected = match args.get("take_index") {
        Some(index) => index
            .as_u64()
            .and_then(|i| usize::try_from(i).ok())
            .filter(|i| *i < results.len())
            .ok_or("Choose a take from the supplied passages.")?,
        None => 0,
    };
    let take = &results[selected];
    let next = match take["mean_absolute_ms"].as_f64() {
        Some(e)
            if e <= beat * 0.06
                && take["matched"] == take["expected"]
                && take["extra"] == 0
                && take["dynamics_std_db"].as_f64().unwrap_or(100.) <= 3. =>
        {
            bpm + step
        }
        Some(e) if e > beat * 0.12 => bpm - step,
        _ => bpm,
    };
    let suggested = next.clamp(30., 300.);
    let chosen = args
        .get("next_bpm")
        .map_or(Some(suggested), Value::as_f64)
        .filter(|v| (30.0..=300.).contains(v))
        .ok_or("Choose a next tempo from 30 to 300 BPM.")?;
    let clicks = |tempo: f64| {
        (1..=count)
            .rev()
            .map(|i| -(i as f64) * (60000. / tempo))
            .collect::<Vec<_>>()
    };
    Ok(json!({
        "exercise":"One evenly picked note per beat. Sustains, accents and latency can distort this estimate.",
        "bpm":bpm,"count_in_ms":clicks(bpm),"suggested_bpm":suggested,"best_index":best,
        "next":{"take_index":selected,"bpm":chosen,"manual_tempo":args.get("next_bpm").is_some(),
                "count_in_ms":clicks(chosen),"recording":take["recording"],"start":take["start"]},
        "takes":results
    }))
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn late_soft_note_and_constant_input() {
        let mut frames = vec![0f32; 16000];
        for i in 0..4 {
            let at = i * 4000 + 160;
            frames[at..at + 160].fill(if i == 2 { 0.1 } else { 0.5 });
        }
        let r = score(&frames, 8000, 1, 120., 0.);
        assert_eq!(r["matched"], 4);
        assert_eq!(r["mean_signed_ms"], 20.);
        assert!(r["dynamics_std_db"].as_f64().unwrap() > 4.);
        assert_eq!(score(&frames, 8000, 1, 120., 20.)["mean_absolute_ms"], 0.);
        frames.fill(0.1);
        assert!(score(&frames, 8000, 1, 120., 0.)["steady_beat_cost"].is_null());
    }

    #[test]
    fn player_choice_does_not_relabel_the_best_take() {
        let takes = vec![
            json!({"expected":4,"matched":4,"extra":0,"mean_absolute_ms":4,"steady_beat_cost":0.01,"dynamics_std_db":1}),
            json!({"recording":"second","start":3,"confidence":"low"}),
        ];
        let auto = review(&json!({}), takes.clone(), 120., 4., 2).unwrap();
        assert_eq!(auto["next"]["bpm"], 124.);
        let choice = review(
            &json!({"take_index":1,"next_bpm":100}),
            takes.clone(),
            120.,
            4.,
            2,
        )
        .unwrap();
        assert_eq!(choice["best_index"], 0);
        assert_eq!(choice["takes"], json!(takes));
        assert_eq!(choice["next"]["recording"], "second");
        assert_eq!(choice["next"]["count_in_ms"], json!([-1200., -600.]));
        assert_eq!(choice["suggested_bpm"], 120.);
        for bad in [
            json!({"take_index":2}),
            json!({"take_index":-1}),
            json!({"next_bpm":301}),
            json!({"next_bpm":"fast"}),
        ] {
            assert!(review(&bad, takes.clone(), 120., 4., 2).is_err());
        }
    }
}
