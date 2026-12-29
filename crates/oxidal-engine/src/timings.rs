// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Where a rig's preparation time goes, for the worker's startup log.
//! Only the owner thread prepares rigs, so the totals live on that thread.
//! Nothing here runs in an audio callback.
use std::{
    cell::Cell,
    time::{Duration, Instant},
};

#[derive(Debug, Clone, Copy)]
pub(crate) enum Step {
    /// Read and verify the saved rig and its resources.
    Read,
    /// Describe the installed LV2 plugins.
    Scan,
    /// Create native engines.
    Engine,
    /// Load native presets and wait for their captures.
    Captures,
    /// Apply the saved capture size.
    Size,
    /// Create LV2 plugins.
    Plugins,
    /// Build the graph and warm its scenes.
    Graph,
    /// Settle native edits and reset every stream before audio.
    Stream,
}
const NAMES: [&str; 8] = [
    "read", "scan", "engines", "captures", "size", "plugins", "graph", "stream",
];
type Totals = [Duration; NAMES.len()];

thread_local! {
    static TOTALS: Cell<Totals> = const { Cell::new([Duration::ZERO; NAMES.len()]) };
}

/// Steps must not contain each other, or their time would count twice.
pub(crate) fn time<T>(step: Step, work: impl FnOnce() -> T) -> T {
    let started = Instant::now();
    let result = work();
    TOTALS.with(|totals| {
        let mut next = totals.get();
        next[step as usize] += started.elapsed();
        totals.set(next);
    });
    result
}

/// One rig's preparation, from `start` to `line`.
#[derive(Debug)]
pub(crate) struct Rig {
    started: Instant,
    cpu: Option<Duration>,
}
impl Rig {
    pub(crate) fn start() -> Self {
        TOTALS.take();
        Self {
            started: Instant::now(),
            cpu: thread_cpu(),
        }
    }
    /// `cpu` well below `total` means this thread was waiting, not working.
    pub(crate) fn line(&self) -> String {
        let cpu = thread_cpu()
            .zip(self.cpu)
            .map(|(now, before)| now.saturating_sub(before));
        describe(self.started.elapsed(), cpu, TOTALS.take())
    }
}

fn describe(total: Duration, cpu: Option<Duration>, steps: Totals) -> String {
    let mut line = format!("{} ms", total.as_millis());
    if let Some(cpu) = cpu {
        line += &format!(", cpu {}", cpu.as_millis());
    }
    for (name, time) in NAMES.iter().zip(steps) {
        line += &format!(", {name} {}", time.as_millis());
    }
    let other = total.saturating_sub(steps.iter().sum());
    line + &format!(", other {}", other.as_millis())
}

/// Linux reports this thread's time on a CPU as the first schedstat field.
fn thread_cpu() -> Option<Duration> {
    let text = std::fs::read_to_string("/proc/thread-self/schedstat").ok()?;
    Some(Duration::from_nanos(
        text.split_whitespace().next()?.parse().ok()?,
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_line_names_every_step_and_the_time_no_step_claimed() {
        let mut steps = [Duration::ZERO; NAMES.len()];
        steps[Step::Read as usize] = Duration::from_millis(5);
        steps[Step::Graph as usize] = Duration::from_millis(20);
        assert_eq!(
            describe(
                Duration::from_millis(40),
                Some(Duration::from_millis(30)),
                steps
            ),
            "40 ms, cpu 30, read 5, scan 0, engines 0, captures 0, size 0, plugins 0, graph 20, stream 0, other 15"
        );
    }

    #[test]
    fn each_rig_starts_from_zero_and_repeated_steps_add_up() {
        time(Step::Scan, || std::thread::sleep(Duration::from_millis(50)));
        let rig = Rig::start();
        for _ in 0..2 {
            time(Step::Size, || std::thread::sleep(Duration::from_millis(5)));
        }
        let line = rig.line();
        assert!(line.contains(", scan 0,"), "{line}");
        let size: u64 = line
            .split(", size ")
            .nth(1)
            .and_then(|rest| rest.split(',').next())
            .unwrap()
            .parse()
            .unwrap();
        assert!(size >= 10, "{line}");
        assert_eq!(TOTALS.take(), [Duration::ZERO; NAMES.len()]);
    }
}
