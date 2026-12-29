// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.
//! A bounded sequence of blind comparisons, checkpointed with the audition.
//! @see docs/ai-assistants.md
use super::{LABELS, Result, Shared, audio, prepare, stale};
use serde_json::{Value, json};
use std::time::{SystemTime, UNIX_EPOCH};

fn now() -> Result<u64> {
    Ok(SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|_| "Check the device clock.")?
        .as_millis() as u64)
}

pub(super) fn available(shared: &Shared, q: &Value) -> Result<()> {
    if q.is_null() {
        return Ok(());
    }
    if now()? >= q["deadline_ms"].as_u64().unwrap_or_default() {
        return Err("Experiment time budget exhausted.".into());
    }
    availability([
        shared.rig_playback.snapshot().phase,
        shared.playback.snapshot().phase,
        shared.graph_playback.snapshot().phase,
    ])
}
fn availability(phases: [oxidal_audio::lifecycle::AudioPhase; 3]) -> Result<()> {
    use oxidal_audio::lifecycle::AudioPhase::{Running, Starting, Stopping};
    if phases
        .into_iter()
        .any(|x| matches!(x, Running | Starting | Stopping))
    {
        return Err("Experiment suspended for playback. Resume when stopped.".into());
    }
    Ok(())
}

// Native renders include an analysis tail and block padding. Keep the worker's
// decay measurements, but loop and level-match only the reserved DI passage.
pub(super) fn limit_preview(render: &mut audio::Rendered, input: &Value) -> Result<()> {
    let frames = input["frames"]
        .as_u64()
        .and_then(|n| usize::try_from(n).ok())
        .filter(|&n| n > 0 && n <= render.samples.len())
        .ok_or("Missing or incomplete experiment passage.")?;
    render.samples.truncate(frames);
    Ok(())
}

fn limit(args: &Value, name: &str, max: u64) -> Result<u64> {
    args[name]
        .as_u64()
        .filter(|n| *n > 0 && *n <= max)
        .ok_or_else(|| format!("Choose {name} from 1 to {max}."))
}
fn queue(args: &Value) -> Result<Value> {
    let count = limit(args, "max_candidates", 36)?;
    let bytes = limit(args, "max_bytes", 12 * 96 * 1024 * 1024)?;
    let seconds = limit(args, "max_seconds", 86400)?;
    let rounds = args["rounds"]
        .as_array()
        .filter(|a| !a.is_empty() && a.len() <= 12)
        .ok_or("Choose 1 to 12 rounds.")?;
    if rounds.len() as u64 * 3 > count {
        return Err("Candidate budget exceeded.".into());
    }
    let mut tasks = vec![];
    for r in rounds {
        let mut batch = vec![];
        for s in r
            .as_array()
            .filter(|r| r.len() == 3)
            .ok_or("Choose three sounds in each round.")?
        {
            let rev = s["revision"]
                .as_str()
                .filter(|s| s.len() == 64 && s.bytes().all(|b| b.is_ascii_hexdigit()))
                .ok_or("Choose a saved revision.")?;
            if !s["scene"].is_null() && s["scene"].as_str().is_none_or(|s| s.len() > 256) {
                return Err("Invalid scene.".into());
            }
            batch.push(json!({"revision":rev,"scene":s["scene"]}));
        }
        tasks.push(batch);
    }
    Ok(
        json!({"pending":tasks,"total":rounds.len(),"deadline_ms":now()?+seconds*1000,"max_bytes":bytes,"reserved_bytes":0,"shortlist":[]}),
    )
}
fn admit(q: &mut Value, frames: u64) -> Result<()> {
    let size = frames
        .checked_mul(24)
        .and_then(|n| n.checked_add(q["reserved_bytes"].as_u64()?))
        .ok_or("Invalid frame budget.")?;
    if size > q["max_bytes"].as_u64().unwrap_or_default() {
        return Err("Experiment PCM storage budget exhausted.".into());
    }
    q["reserved_bytes"] = size.into();
    Ok(())
}
pub(super) fn report(c: &Value) -> Value {
    let q = &c["queue"];
    let pending = q["pending"].as_array().map_or(0, Vec::len);
    let mut shortlist = q["shortlist"].clone();
    if c["revealed"] == true
        && let Some(list) = shortlist.as_array_mut()
    {
        list.push(selection(c));
    }
    json!({"remaining_rounds":pending,"rounds":q["total"],"deadline_ms":q["deadline_ms"],"reserved_bytes":q["reserved_bytes"],"max_bytes":q["max_bytes"],"shortlist":shortlist})
}
fn selection(c: &Value) -> Value {
    let mut row = json!({"comparison":c["id"],"vote":c["vote"],"kept":c["kept"]});
    if let Some(i) = LABELS.iter().position(|l| c["vote"] == *l) {
        row["sound"] = c["sounds"][i].clone();
        row["measurements"] = c["cache"][i]["measurements"].clone();
    }
    row
}
pub(super) fn begin(
    shared: &Shared,
    data: &mut Value,
    args: &Value,
    index: &Value,
    action: &str,
) -> Result<()> {
    let c = &data["comparison"];
    let mut q = if action == "experiment" {
        if !c.is_null() {
            return Err("Discard the previous comparison first.".into());
        }
        queue(args)?
    } else {
        if !c["queue"].is_object() {
            return Err("No experiment is open.".into());
        }
        c["queue"].clone()
    };
    available(shared, &q)?;
    let resume = action == "resume";
    if resume {
        if c["status"] != "failed" && c["status"] != "cancelled" {
            return Err("Resume only an interrupted experiment.".into());
        }
        let keys = q["keys"].as_array().ok_or("Missing experiment keys.")?;
        for (i, s) in c["sounds"]
            .as_array()
            .ok_or("Invalid comparison.")?
            .iter()
            .enumerate()
        {
            if keys.get(i) != Some(&json!(audio::fingerprint(shared, &c["passage"], s)?))
                || !super::library::current(shared, s)?
            {
                return Err("A sound or recording changed. Start a new experiment.".into());
            }
        }
        let c = &mut data["comparison"];
        c["reuse"] = c["cache"].take();
        c["cache"] = json!([]);
        c["progress"] = 0.into();
        c["status"] = "rendering".into();
        c.as_object_mut().unwrap().remove("error");
        return Ok(());
    }
    if action == "next" {
        if c["revealed"] != true || c["status"] != "ready" || c["vote"].is_null() {
            return Err("Vote and reveal before advancing.".into());
        }
        if c["kept"].is_null() && (0..3).any(|i| stale(shared, c, i)) {
            return Err("The reviewed round changed.".into());
        }
        q["shortlist"]
            .as_array_mut()
            .ok_or("Missing shortlist.")?
            .push(selection(c));
    }
    let pending = q["pending"]
        .as_array_mut()
        .filter(|p| !p.is_empty())
        .ok_or("All rounds completed.")?;
    let round = pending.remove(0);
    let p = if action == "next" {
        &c["passage"]
    } else {
        &args["passage"]
    };
    let request = json!({"passage":p,"sounds":round});
    let digest = c["input"]["sha256"].clone();
    let reuse = c["cache"].clone();
    data["comparison"] = Value::Null;
    prepare(shared, data, &request, index, false)?;
    let c = &mut data["comparison"];
    if action == "next" && digest != c["input"]["sha256"] {
        return Err("The recording changed.".into());
    }
    admit(
        &mut q,
        c["input"]["frames"]
            .as_u64()
            .ok_or("Missing passage length.")?,
    )?;
    let mut keys = vec![];
    for s in c["sounds"].as_array().ok_or("Missing candidates.")? {
        keys.push(audio::fingerprint(shared, &c["passage"], s)?);
    }
    q["keys"] = json!(keys);
    c["queue"] = q;
    c["reuse"] = reuse;
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn queued_preview_excludes_native_tail_and_padding_but_keeps_decay_measurements() {
        let mut render = audio::Rendered {
            rate: 48000,
            samples: vec![[0.2, 0.1]; 96000],
            measurements: json!({"decay_ms":2400}),
        };
        render.samples.resize(96000 + 3 * 48000 + 63, [0.05; 2]);
        limit_preview(&mut render, &json!({"frames":96000})).unwrap();
        assert_eq!(render.samples.len() * 8, 768000);
        assert_eq!(render.samples.last(), Some(&[0.2, 0.1]));
        assert_eq!(render.measurements["decay_ms"], 2400);
        assert!(limit_preview(&mut render, &json!({"frames":96001})).is_err());
        assert!(limit_preview(&mut render, &json!({"frames":0})).is_err());
    }

    #[test]
    fn play_takes_priority_on_every_engine() {
        use oxidal_audio::lifecycle::AudioPhase::{
            Running, Starting, Stopped, Stopping, Unavailable,
        };
        assert!(availability([Stopped, Unavailable, Stopped]).is_ok());
        for active in [Starting, Running, Stopping] {
            for engine in 0..3 {
                let mut states = [Stopped, Stopped, Stopped];
                states[engine] = active.clone();
                assert!(availability(states).is_err());
            }
        }
    }
    #[test]
    fn exact_allowance_survives_reopening() {
        let mut q = json!({"reserved_bytes":0,"max_bytes":2400});
        admit(&mut q, 100).unwrap();
        let mut loaded = serde_json::from_str(&q.to_string()).unwrap();
        assert!(admit(&mut loaded, 1).is_err());
        assert_eq!(q, loaded);
    }
    #[test]
    fn limits_and_blind_report() {
        let s = json!({"revision":"a".repeat(64)});
        let mut a = json!({"max_seconds":20,"max_bytes":100,"max_candidates":2,"rounds":[[s,s,s]]});
        assert!(queue(&a).is_err());
        a["max_candidates"] = 3.into();
        let q = queue(&a).unwrap();
        assert!(!report(&json!({"queue":q})).to_string().contains("revision"));
        a["max_seconds"] = 0.into();
        assert!(queue(&a).is_err());
    }
}
