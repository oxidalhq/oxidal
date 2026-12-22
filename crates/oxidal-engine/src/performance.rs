// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Offline processing-time screen for one rig's scenes or a set of prepared
//! rigs. It never opens an audio or MIDI device and never writes a bundle, so it
//! cannot observe xruns or confirm that a rig plays cleanly on hardware.
//! @see docs/performance.md
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

#[cfg(feature = "native")]
mod screen;
#[cfg(feature = "native")]
pub use screen::measure;

#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Request {
    /// The stream supplies the rate, period and mono mode. MIDI is ignored.
    pub settings: crate::protocol::StartRig,
    /// Replaces the saved processing choices in memory, for a single rig only.
    #[serde(default)]
    pub processing: Option<oxidal_presets::manifest::RigProcessing>,
    /// One choice for the starting rig, then one for each prepared rig in the
    /// same order. Empty for a single rig.
    #[serde(default)]
    pub bank: Vec<BankChoice>,
}

/// How the Gapless Bank recalls one rig.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct BankChoice {
    pub revision: String,
    /// None keeps the scene the rig already has.
    pub scene: Option<String>,
    pub fade_ms: u16,
}

/// Refuses a set of rigs whose recall choices are missing, extra or invalid.
#[cfg(any(test, feature = "native"))]
fn check_bank(bank: &[BankChoice], first: &str, prepared: &[String]) -> Result<(), String> {
    let complete = if prepared.is_empty() {
        bank.is_empty()
    } else {
        bank.iter()
            .map(|choice| choice.revision.as_str())
            .eq(std::iter::once(first).chain(prepared.iter().map(String::as_str)))
    };
    if !complete {
        return Err("The bank choices do not match the prepared rigs".into());
    }
    if bank
        .iter()
        .any(|choice| !(1..=250).contains(&choice.fade_ms))
    {
        return Err("Invalid bank fade length".into());
    }
    Ok(())
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
#[schemars(rename = "PerformanceReport")]
pub struct Report {
    pub rows: Vec<Row>,
}

/// One sound, measured from the request that selected it. The timing and peak
/// include the transition. The loudness starts after the sound has settled.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
#[schemars(rename = "PerformanceRow")]
pub struct Row {
    pub revision: String,
    pub scene: Option<String>,
    /// The previous rig revision, when this row is a rig switch.
    pub from: Option<String>,
    pub blocks: u64,
    pub p95_us: f64,
    pub peak_us: f64,
    /// Blocks that took at least one period to process.
    pub late: u64,
    /// Output samples that were not finite.
    pub invalid: u64,
    /// Rig output before preset boost and master level, floored at -120.
    pub peak_dbfs: f32,
    /// Gated loudness of the settled sound. None when it stays silent.
    pub lufs: Option<f32>,
}

/// Every scene once, starting after the one playing now, then back to the first.
#[cfg(any(test, feature = "native"))]
fn scene_tour(mut scenes: Vec<String>, playing: Option<&str>) -> Vec<String> {
    let start = playing.and_then(|id| scenes.iter().position(|scene| scene == id));
    scenes.rotate_left(start.unwrap_or(0));
    if scenes.len() > 1 {
        scenes.push(scenes[0].clone());
    }
    if start.is_some() {
        scenes.remove(0);
    }
    scenes
}

/// Through the prepared rigs and back to the first, then the same in reverse.
#[cfg(any(test, feature = "native"))]
fn switch_tour(first: &str, prepared: &[String]) -> Vec<String> {
    let first = || std::iter::once(first.to_owned());
    prepared
        .iter()
        .cloned()
        .chain(first())
        .chain(prepared.iter().rev().cloned())
        .chain(first())
        .collect()
}

/// Counters for one row. The storage is reserved once and reused.
#[cfg(any(test, feature = "native"))]
#[derive(Debug)]
struct Tally {
    budget_us: f64,
    mono: bool,
    times: Vec<f64>,
    late: u64,
    invalid: u64,
    peak: f32,
}

#[cfg(any(test, feature = "native"))]
impl Tally {
    fn new(budget_us: f64, mono: bool, blocks: usize) -> Self {
        Self {
            budget_us,
            mono,
            times: Vec::with_capacity(blocks),
            late: 0,
            invalid: 0,
            peak: 0.0,
        }
    }

    /// Silences invalid samples so they cannot spoil the loudness filters.
    fn add(&mut self, us: f64, left: &mut [f32], right: &mut [f32]) {
        self.times.push(us);
        self.late += u64::from(us >= self.budget_us);
        for (l, r) in left.iter_mut().zip(right) {
            for sample in [&mut *l, &mut *r] {
                if !sample.is_finite() {
                    self.invalid += 1;
                    *sample = 0.0;
                }
            }
            let level = if self.mono {
                (*l * 0.5 + *r * 0.5).abs()
            } else {
                l.abs().max(r.abs())
            };
            self.peak = self.peak.max(level);
        }
    }

    /// Reports the counts so far and starts again from zero.
    fn finish(
        &mut self,
        revision: String,
        scene: Option<String>,
        from: Option<String>,
        lufs: Option<f32>,
    ) -> Row {
        self.times.sort_unstable_by(f64::total_cmp);
        // The same rank as the live meter's p95.
        let rank = self.times.len().saturating_sub(1) * 95 / 100;
        let row = Row {
            revision,
            scene,
            from,
            blocks: self.times.len() as u64,
            p95_us: self.times.get(rank).copied().unwrap_or(0.0),
            peak_us: self.times.last().copied().unwrap_or(0.0),
            late: std::mem::take(&mut self.late),
            invalid: std::mem::take(&mut self.invalid),
            peak_dbfs: 20.0 * std::mem::take(&mut self.peak).max(1e-6).log10(),
            lufs: lufs.filter(|value| value.is_finite()),
        };
        self.times.clear();
        row
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn names(ids: &[&str]) -> Vec<String> {
        ids.iter().map(|id| (*id).to_owned()).collect()
    }

    #[test]
    fn tours_visit_everything_and_return() {
        let scenes = names(&["a", "b", "c"]);
        assert_eq!(
            scene_tour(scenes.clone(), Some("b")),
            names(&["c", "a", "b"])
        );
        assert_eq!(scene_tour(scenes, None), names(&["a", "b", "c", "a"]));
        assert_eq!(scene_tour(names(&["a"]), None), names(&["a"]));
        assert!(scene_tour(names(&["a"]), Some("a")).is_empty());
        assert!(scene_tour(vec![], None).is_empty());
        assert_eq!(
            switch_tour("a", &names(&["b", "c"])),
            names(&["b", "c", "a", "c", "b", "a"])
        );
    }

    #[test]
    fn bank_choices_must_cover_every_rig_in_order() {
        let choice = |revision: &str, fade_ms| BankChoice {
            revision: revision.into(),
            scene: None,
            fade_ms,
        };
        let prepared = names(&["b"]);
        let check = |bank: &[BankChoice]| check_bank(bank, "a", &prepared);
        assert!(check(&[choice("a", 1), choice("b", 250)]).is_ok());
        for bad in [
            &[choice("a", 10)][..],
            &[],
            &[choice("b", 10), choice("a", 10)],
            &[choice("a", 10), choice("b", 10), choice("c", 10)],
            &[choice("a", 10), choice("b", 0)],
            &[choice("a", 251), choice("b", 10)],
        ] {
            assert!(check(bad).is_err(), "{bad:?}");
        }
        assert!(check_bank(&[], "a", &[]).is_ok());
        assert!(check_bank(&[choice("a", 10)], "a", &[]).is_err());
    }

    #[test]
    fn rows_count_late_and_invalid_blocks_and_start_again() {
        let mut tally = Tally::new(100.0, false, 102);
        let storage = tally.times.as_ptr();
        for us in 0..=100 {
            tally.add(f64::from(us), &mut [0.0, 0.5], &mut [0.25, 0.0]);
        }
        let (mut left, mut right) = ([f32::NAN, 0.1], [0.1, f32::INFINITY]);
        tally.add(20.0, &mut left, &mut right);
        assert_eq!((left, right), ([0.0, 0.1], [0.1, 0.0]));
        let row = tally.finish("rig".into(), None, None, Some(f32::NEG_INFINITY));
        assert_eq!((row.blocks, row.late, row.invalid), (102, 1, 2));
        assert_eq!((row.p95_us, row.peak_us), (94.0, 100.0));
        assert!((row.peak_dbfs + 6.0206).abs() < 0.001);
        assert_eq!(row.lufs, None);

        tally.add(1.0, &mut [0.0], &mut [0.0]);
        let next = tally.finish("rig".into(), None, None, None);
        assert_eq!((next.blocks, next.late, next.invalid), (1, 0, 0));
        assert_eq!(next.peak_dbfs, -120.0);
        let json = serde_json::to_vec(&next).unwrap();
        assert_eq!(serde_json::from_slice::<Row>(&json).unwrap(), next);
        assert_eq!(tally.times.as_ptr(), storage, "rows reuse one buffer");
    }

    #[test]
    fn mono_peak_follows_the_folded_output() {
        let mut tally = Tally::new(100.0, true, 1);
        tally.add(1.0, &mut [0.5, 0.5], &mut [-0.5, 0.0]);
        let row = tally.finish("rig".into(), None, None, None);
        assert!((row.peak_dbfs + 12.0412).abs() < 0.001, "{row:?}");
    }
}
