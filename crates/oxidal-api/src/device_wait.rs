// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Starts audio once its interface is connected: after startup playback found
//! no interface, or after a playing session lost it (for example an unplugged
//! or late-powered USB interface). Presence is checked by enumeration only, so
//! waiting never opens or claims a device. Any command from a player cancels
//! the wait. Enumeration continues while the interface is absent.
//! @see docs/audio.md
use oxidal_audio::StreamConfig;
use std::time::{Duration, Instant};

const INTERVAL: Duration = Duration::from_secs(2);
const MAX_BACKOFF_SHIFT: u8 = 4;

/// A pending automatic start of `T` (the engine's own start arguments).
pub(crate) struct Wait<T> {
    pub start: T,
    endpoint: String,
    next: Instant,
    failures: u8,
    await_disconnect: bool,
    /// True while the interface was missing at the last check.
    pub missing: bool,
}

#[cfg(all(test, unix))]
thread_local! { pub(crate) static TEST_DEVICE_MISSING: std::cell::Cell<bool> = const { std::cell::Cell::new(false) }; }

/// Whether `endpoint` is listed by the audio backend now. Builds without
/// device discovery cannot tell, so they report it present and let the start
/// itself decide, as before.
pub(crate) fn present(endpoint: &str) -> bool {
    #[cfg(all(test, unix))]
    if endpoint == "hw:CARD=Test,DEV=0" && TEST_DEVICE_MISSING.get() {
        return false;
    }
    match oxidal_audio::devices() {
        Ok(found) if found.backend_available => found.endpoints.iter().any(|e| e.id == endpoint),
        _ => true,
    }
}

impl<T: Clone> Wait<T> {
    pub fn new(start: T, stream: &StreamConfig, missing: bool) -> Self {
        Self {
            start,
            endpoint: stream.output.endpoint.clone(),
            next: Instant::now() + INTERVAL,
            failures: 0,
            await_disconnect: false,
            missing,
        }
    }
    /// A worker fault may precede USB removal. Keep observing a still-listed
    /// endpoint without restarting a failed DSP chain on a healthy interface.
    pub fn after_fault(start: T, stream: &StreamConfig, missing: bool) -> Self {
        Self {
            await_disconnect: !missing,
            ..Self::new(start, stream, missing)
        }
    }
    /// The start arguments when an attempt is due and the interface is there.
    pub fn due(&mut self, now: Instant, present: impl Fn(&str) -> bool) -> Option<T> {
        if now < self.next {
            return None;
        }
        self.next = now + INTERVAL;
        self.missing = !present(&self.endpoint);
        if self.missing {
            self.await_disconnect = false;
            self.failures = 0;
            return None;
        }
        if self.await_disconnect {
            return None;
        }
        self.failures = self.failures.saturating_add(1);
        self.next = now + INTERVAL * (1 << self.failures.saturating_sub(1).min(MAX_BACKOFF_SHIFT));
        Some(self.start.clone())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn stream() -> StreamConfig {
        serde_json::from_value(serde_json::json!({
            "input": {"endpoint":"hw:CARD=Audio,DEV=0","direction":"capture","sample_rate":48000,"channels":2,"format":"s16","period_frames":128,"periods":3},
            "output": {"endpoint":"hw:CARD=Audio,DEV=0","direction":"playback","sample_rate":48000,"channels":2,"format":"s16","period_frames":128,"periods":3},
            "input_map": [0, 1],
            "output_map": [0, 1]
        }))
        .unwrap()
    }

    #[test]
    fn starts_only_when_the_interface_is_present_and_at_intervals() {
        let mut wait = Wait::new(7, &stream(), true);
        let start = Instant::now();
        assert_eq!(
            wait.due(start, |_| true),
            None,
            "not due before the interval"
        );
        let later = start + INTERVAL * 2;
        assert_eq!(wait.due(later, |_| false), None);
        assert!(wait.missing);
        assert_eq!(wait.due(later, |_| true), None, "one check per interval");
        assert_eq!(
            wait.due(later + INTERVAL, |e| e == "hw:CARD=Audio,DEV=0"),
            Some(7)
        );
        assert!(!wait.missing);
    }

    #[test]
    fn a_worker_fault_before_usb_removal_waits_until_reconnection() {
        let mut wait = Wait::after_fault(7, &stream(), false);
        let now = Instant::now() + INTERVAL;
        assert_eq!(wait.due(now, |_| true), None);
        assert_eq!(wait.due(now + INTERVAL, |_| false), None);
        assert_eq!(wait.due(now + INTERVAL * 2, |_| true), Some(7));
    }

    #[test]
    fn a_late_interface_resumes_even_after_several_failed_opens() {
        let mut wait = Wait::new(7, &stream(), false);
        let mut now = Instant::now();
        for _ in 0..10 {
            now += Duration::from_secs(60);
            assert_eq!(wait.due(now, |_| true), Some(7));
        }
        now += Duration::from_secs(60);
        assert_eq!(wait.due(now, |_| true), Some(7));
        now += Duration::from_secs(60);
        assert_eq!(wait.due(now, |_| false), None);
        for _ in 0..10 {
            now += Duration::from_secs(60);
            assert_eq!(wait.due(now, |_| true), Some(7));
        }
    }

    #[cfg(not(all(target_os = "linux", feature = "alsa")))]
    #[test]
    fn without_device_discovery_the_start_itself_decides() {
        assert!(present("hw:CARD=Audio,DEV=0"));
    }
}
