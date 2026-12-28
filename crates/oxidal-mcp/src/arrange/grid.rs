// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! All positions are source time. Changing rehearsal speed never moves saved cues.
use super::{Result, array, number};
use serde_json::{Value, json};

struct Segment {
    beat: u64,
    start: f64,
    period: f64,
}

pub(super) struct Grid {
    meter: u64,
    beats: Vec<u64>,
    segments: Vec<Segment>,
}

fn period(bpm: &Value) -> Result<f64> {
    let bpm = bpm
        .as_f64()
        .filter(|n| (20.0..=400.0).contains(n))
        .ok_or("Use 20 to 400 beats per minute.")?;
    Ok(60_000.0 / bpm)
}

impl Grid {
    pub(super) fn new(args: &Value, timing: &Value) -> Result<Self> {
        let meter = number(args, "beats_per_bar", 4, 16)?;
        if meter == 0 {
            return Err("Use 1 to 16 beats per bar.".into());
        }
        let mut segments = Vec::new();
        let mut beats = Vec::new();
        let changes = array(args, "tempo_changes", 64)?;
        if let Some(bpm) = args.get("bpm") {
            let offset = number(args, "first_ms", 0, u32::MAX as u64)?;
            segments.push(Segment {
                beat: 0,
                start: offset as f64,
                period: period(bpm)?,
            });
            for change in changes {
                let bar = number(change, "bar", 0, 100_000)?;
                let beat = bar.saturating_sub(1) * meter;
                let prev = segments.last().ok_or("Missing initial tempo.")?;
                if beat <= prev.beat {
                    return Err("Add tempo changes in increasing bar order after bar 1.".into());
                }
                segments.push(Segment {
                    beat,
                    start: prev.start + (beat - prev.beat) as f64 * prev.period,
                    period: period(&change["bpm"])?,
                });
            }
        } else if !changes.is_empty() || args.get("first_ms").is_some() {
            return Err("Set bpm for a manual beat grid.".into());
        } else if let Some(rate) = timing["rate"].as_f64().filter(|v| *v > 0.0) {
            beats = timing["beats"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(Value::as_f64)
                .map(|frame| (frame * 1000.0 / rate).round() as u64)
                .collect();
            if !beats.windows(2).all(|w| w[0] < w[1]) {
                beats.clear()
            }
        }
        Ok(Self {
            meter,
            beats,
            segments,
        })
    }

    fn beat(&self, index: u64) -> Result<u64> {
        if let Some(seg) = self.segments.iter().rev().find(|s| s.beat <= index) {
            return Ok((seg.start + (index - seg.beat) as f64 * seg.period).round() as u64);
        }
        self.beats
            .get(index as usize)
            .copied()
            .ok_or_else(|| "Missing beat. Set bpm or use at_ms. Check the first downbeat.".into())
    }

    fn nearest(&self, ms: u64) -> Result<u64> {
        if !self.segments.is_empty() {
            let seg = self
                .segments
                .iter()
                .rev()
                .find(|s| s.start <= ms as f64)
                .unwrap_or(&self.segments[0]);
            let steps = ((ms as f64 - seg.start) / seg.period).round().max(0.0) as u64;
            return self.beat(seg.beat + steps);
        }
        self.beats
            .iter()
            .copied()
            .min_by_key(|b| b.abs_diff(ms))
            .ok_or_else(|| "No beat grid to snap to.".into())
    }

    pub(super) fn position(&self, section: &Value, snap: bool) -> Result<u64> {
        if section.get("at_ms").is_some() {
            if section.get("bar").is_some() || section.get("beat").is_some() {
                return Err("Choose at_ms or bar and beat.".into());
            }
            let ms = number(section, "at_ms", 0, u32::MAX as u64)?;
            if snap { self.nearest(ms) } else { Ok(ms) }
        } else {
            let bar = number(section, "bar", 0, 100_000)?;
            let beat = number(section, "beat", 1, self.meter)?;
            if bar == 0 || beat == 0 {
                return Err("Start bar and beat numbers at 1.".into());
            }
            self.beat((bar - 1) * self.meter + beat - 1)
        }
    }

    pub(super) fn summary(&self, count: u64) -> Result<Value> {
        let mut ticks = Vec::new();
        if count > 0 {
            let start = self.beat(0)? as i64;
            let step = if let Some(first) = self.segments.first() {
                first.period
            } else {
                (self.beat(1)? as i64 - start) as f64
            };
            for i in (1..=count).rev() {
                ticks.push(start - (step * i as f64).round() as i64);
            }
        }
        Ok(
            json!({"beats_per_bar":self.meter,"count_in_ms":ticks,"first_ms":self.beat(0).ok(),
            "source":if !self.segments.is_empty(){"manual"}else if !self.beats.is_empty(){"estimated, verify beat 1"}else{"unknown"}}),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn changes_tempo_on_boundary_and_snaps_across_it() {
        let grid = Grid::new(
            &json!({"bpm":120,"first_ms":50,"tempo_changes":[{"bar":3,"bpm":60}]}),
            &Value::Null,
        )
        .unwrap();
        assert_eq!(
            grid.position(&json!({"bar":3,"beat":2}), false).unwrap(),
            5050
        );
        assert_eq!(grid.position(&json!({"at_ms":3900}), true).unwrap(), 4050);
        assert_eq!(grid.summary(2).unwrap()["count_in_ms"], json!([-950, -450]));
        assert!(grid.position(&json!({"bar":1,"beat":5}), false).is_err());
    }
    #[test]
    fn uses_estimated_beat_frames_without_extrapolating() {
        let grid = Grid::new(&json!({}), &json!({"rate":48000,"beats":[480,24000,51000]})).unwrap();
        assert_eq!(grid.position(&json!({"at_ms":510}), true).unwrap(), 500);
        assert!(grid.position(&json!({"bar":2}), false).is_err());
    }
}
