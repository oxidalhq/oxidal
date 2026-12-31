// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! A stem split never takes the time that the playing sound needs. Idle
//! priority alone cannot promise that: all cores share memory and a cache, so
//! a split on every core makes each audio block take longer. While anything
//! plays the split keeps to one core, and it waits when the sound runs short.
//! @see docs/media.md#splitter-runtime
use oxidal_audio::{lifecycle::AudioPhase, meter::Snapshot};
use std::time::{Duration, Instant};

/// The first wait after the sound ran short. Each one that follows for the
/// same sound is twice as long, so a sound that leaves no room is left alone.
const FIRST_WAIT: Duration = Duration::from_secs(10);
const LONGEST_WAIT: Duration = Duration::from_secs(640);
/// Shares of the time for one audio block, for nearly every block.
const FULL: f64 = 0.75;
const ROOM: f64 = 0.5;

/// How the playing sound keeps up with its audio interface.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Load {
    /// Another sound starts the waits afresh.
    sound: String,
    /// Dropouts and late blocks since this sound's audio started.
    late: u64,
    /// The part of its time that nearly every block needs, 0 to 1.
    share: f64,
}

impl Load {
    fn new(sound: String, meter: Option<Snapshot>) -> Self {
        let meter = meter.filter(Snapshot::valid);
        Self {
            sound,
            late: meter.map_or(0, |m| m.xruns.unwrap_or(0) + m.deadline_misses.unwrap_or(0)),
            share: meter
                .filter(|m| m.deadline_us > 0.0)
                .map_or(0.0, |m| m.process_us_p95 / m.deadline_us),
        }
    }

    /// The sound that plays now, or none while audio is stopped.
    pub(crate) fn read(shared: &crate::Shared) -> Option<Self> {
        let active = |phase| !matches!(phase, AudioPhase::Stopped | AudioPhase::Failed);
        let rig = shared.rig_playback.snapshot();
        if active(rig.phase) {
            let revision = rig.control.map(|c| c.source_revision).unwrap_or_default();
            return Some(Self::new(rig.session + &revision, rig.telemetry));
        }
        let native = shared.playback.snapshot();
        if active(native.phase) {
            let meter = shared.playback.telemetry().map(|(meter, _)| meter);
            return Some(Self::new(native.session, meter));
        }
        let graph = shared.graph_playback.snapshot();
        active(graph.phase).then(|| Self::new(graph.session, graph.telemetry))
    }
}

/// What the split may do now.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Pace {
    /// Nothing plays: every core.
    Full,
    /// Something plays: one core.
    Beside,
    /// The sound needs the processor.
    Wait,
}

#[derive(Debug)]
pub(crate) struct Pacer {
    last: Option<Load>,
    wait: Duration,
    until: Option<Instant>,
}

impl Default for Pacer {
    fn default() -> Self {
        Self {
            last: None,
            wait: FIRST_WAIT,
            until: None,
        }
    }
}

impl Pacer {
    pub(crate) fn next(&mut self, now: Instant, load: Option<Load>) -> Pace {
        let Some(load) = load else {
            *self = Self::default();
            return Pace::Full;
        };
        let known = self.last.as_ref().filter(|last| last.sound == load.sound);
        if known.is_none() {
            self.wait = FIRST_WAIT;
            self.until = None;
        }
        // A counter that went back belongs to audio that restarted.
        let late = known.is_some_and(|last| load.late > last.late);
        let (share, waiting) = (load.share, self.until.is_some());
        self.last = Some(load);
        if late || (!waiting && share > FULL) {
            // Late audio during a wait was not the split's doing.
            if !waiting {
                self.until = Some(now + self.wait);
                self.wait = (self.wait * 2).min(LONGEST_WAIT);
            }
            return Pace::Wait;
        }
        if self.until.is_some_and(|until| now < until || share > ROOM) {
            return Pace::Wait;
        }
        self.until = None;
        Pace::Beside
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn load(sound: &str, late: u64, share: f64) -> Option<Load> {
        Some(Load {
            sound: sound.into(),
            late,
            share,
        })
    }

    #[test]
    fn a_split_uses_every_core_only_while_nothing_plays() {
        let (mut pacer, now) = (Pacer::default(), Instant::now());
        assert_eq!(pacer.next(now, None), Pace::Full);
        assert_eq!(pacer.next(now, load("a", 0, 0.2)), Pace::Beside);
        assert_eq!(pacer.next(now, None), Pace::Full);
    }

    #[test]
    fn late_audio_stops_the_split_for_longer_each_time() {
        let (mut pacer, start) = (Pacer::default(), Instant::now());
        let at = |seconds| start + Duration::from_secs(seconds);
        // Late audio from before the split started is not held against it.
        assert_eq!(pacer.next(at(0), load("a", 7, 0.2)), Pace::Beside);
        assert_eq!(pacer.next(at(1), load("a", 8, 0.2)), Pace::Wait);
        assert_eq!(pacer.next(at(10), load("a", 8, 0.2)), Pace::Wait);
        assert_eq!(pacer.next(at(11), load("a", 8, 0.2)), Pace::Beside);
        assert_eq!(pacer.next(at(12), load("a", 9, 0.2)), Pace::Wait);
        assert_eq!(pacer.next(at(31), load("a", 9, 0.2)), Pace::Wait);
        assert_eq!(pacer.next(at(32), load("a", 9, 0.2)), Pace::Beside);
        // Another preset may leave more room.
        assert_eq!(pacer.next(at(33), load("a", 10, 0.2)), Pace::Wait);
        assert_eq!(pacer.next(at(34), load("b", 0, 0.2)), Pace::Beside);
        assert_eq!(pacer.next(at(35), load("b", 1, 0.2)), Pace::Wait);
        assert_eq!(pacer.next(at(45), load("b", 1, 0.2)), Pace::Beside);
    }

    #[test]
    fn a_nearly_full_processor_stops_the_split_before_audio_is_late() {
        let (mut pacer, start) = (Pacer::default(), Instant::now());
        let at = |seconds| start + Duration::from_secs(seconds);
        assert_eq!(pacer.next(at(0), load("a", 0, 0.6)), Pace::Beside);
        assert_eq!(pacer.next(at(1), load("a", 0, 0.8)), Pace::Wait);
        // The wait is over, but the sound alone leaves too little room.
        assert_eq!(pacer.next(at(20), load("a", 0, 0.6)), Pace::Wait);
        assert_eq!(pacer.next(at(21), load("a", 0, 0.4)), Pace::Beside);
    }

    #[test]
    fn late_audio_during_a_wait_does_not_lengthen_it() {
        let (mut pacer, start) = (Pacer::default(), Instant::now());
        let at = |seconds| start + Duration::from_secs(seconds);
        pacer.next(at(0), load("a", 0, 0.2));
        assert_eq!(pacer.next(at(1), load("a", 1, 0.2)), Pace::Wait);
        assert_eq!(pacer.next(at(5), load("a", 2, 0.2)), Pace::Wait);
        assert_eq!(pacer.next(at(11), load("a", 2, 0.2)), Pace::Beside);
    }
}
