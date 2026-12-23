// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! The incoming rig must succeed before the outgoing input is faded.
//! Other returns need only silence. Fit them around that dependency while
//! keeping each processor on the same render thread and mixing in bank order.

pub(super) const THREADS: usize = 4;

#[derive(Debug, Default)]
struct Batch {
    load: [u64; THREADS],
    longest: u64,
}

impl Batch {
    fn add(&mut self, thread: usize, cost: u64) {
        self.load[thread] += cost;
        self.longest = self.longest.max(self.load[thread]);
    }

    fn extra(&self, thread: usize, cost: u64) -> u64 {
        (self.load[thread] + cost).saturating_sub(self.longest)
    }
}

#[derive(Debug, Default)]
pub(super) struct Schedule {
    incoming: Batch,
    outgoing: Batch,
}

impl Schedule {
    pub(super) fn new(incoming: (usize, u64), outgoing: (usize, u64)) -> Self {
        let mut result = Self::default();
        result.incoming.add(incoming.0, incoming.1);
        result.outgoing.add(outgoing.0, outgoing.1);
        result
    }

    // Prefer a slot which does not lengthen either batch. Break ties by
    // using the less busy thread, then by keeping more room beside the send.
    pub(super) fn early(&mut self, thread: usize, cost: u64) -> bool {
        let rank = |batch: &Batch| (batch.extra(thread, cost), batch.load[thread]);
        let early = rank(&self.incoming) <= rank(&self.outgoing);
        if early {
            self.incoming.add(thread, cost);
        } else {
            self.outgoing.add(thread, cost);
        }
        early
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn overlapping_returns_fit_around_both_sends() {
        let mut schedule = Schedule::new((1, 600), (0, 400));
        assert!(schedule.early(0, 200));
        assert!(!schedule.early(1, 300));
        assert!(schedule.early(2, 350));
        assert!(!schedule.early(2, 300));
        assert!(schedule.early(3, 500));
        assert_eq!(schedule.incoming.longest + schedule.outgoing.longest, 1000);
    }

    #[test]
    fn same_thread_and_more_returns_than_threads() {
        let mut schedule = Schedule::new((1, 200), (1, 400));
        assert!(!schedule.early(2, 350));
        for _ in 0..32 {
            schedule.early(1, 100);
        }
        assert_eq!(schedule.incoming.load[1], 1900);
        assert_eq!(schedule.outgoing.load[1], 1900);
    }
}
