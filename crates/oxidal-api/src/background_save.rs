// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Saves the newest value of one small file on its own thread.
//! An SD card can take seconds to confirm a write. The task that changes the
//! sound must not wait for that, or the next footswitch press waits too.
//! @see docs/audio.md
use std::{
    sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError},
    thread::JoinHandle,
};

struct Queue<T> {
    next: Option<T>,
    writing: bool,
    failed: Option<String>,
    closed: bool,
}
type Shared<T> = Arc<(Mutex<Queue<T>>, Condvar)>;
fn lock<T>(shared: &Shared<T>) -> MutexGuard<'_, Queue<T>> {
    shared.0.lock().unwrap_or_else(PoisonError::into_inner)
}

pub(crate) struct Saver<T: Send + 'static> {
    shared: Shared<T>,
    thread: Option<JoinHandle<()>>,
}
impl<T: Send + 'static> std::fmt::Debug for Saver<T> {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("Saver")
    }
}
impl<T: Send + 'static> Saver<T> {
    pub(crate) fn new(save: impl Fn(T) -> Result<(), String> + Send + 'static) -> Self {
        let shared: Shared<T> = Arc::new((
            Mutex::new(Queue {
                next: None,
                writing: false,
                failed: None,
                closed: false,
            }),
            Condvar::new(),
        ));
        let queue = shared.clone();
        let thread = std::thread::spawn(move || {
            let mut state = lock(&queue);
            loop {
                if let Some(value) = state.next.take() {
                    state.writing = true;
                    drop(state);
                    let result = save(value);
                    state = lock(&queue);
                    state.writing = false;
                    // A later good save replaces what the failed one held.
                    state.failed = result.err();
                    queue.1.notify_all();
                } else if state.closed {
                    return;
                } else {
                    state = queue.1.wait(state).unwrap_or_else(PoisonError::into_inner);
                }
            }
        });
        Self {
            shared,
            thread: Some(thread),
        }
    }
    /// Save this value soon. It replaces one that is still waiting.
    pub(crate) fn put(&self, value: T) {
        lock(&self.shared).next = Some(value);
        self.shared.1.notify_all();
    }
    /// How the last save ended, once. Nothing while one is still under way.
    pub(crate) fn finished(&self) -> Option<Result<(), String>> {
        let mut state = lock(&self.shared);
        (state.next.is_none() && !state.writing).then(|| state.failed.take().map_or(Ok(()), Err))
    }
    /// Wait until everything is on the card. Call this before reading, writing
    /// or removing the same file directly, so an older value cannot come back.
    pub(crate) fn settle(&self) -> Result<(), String> {
        let mut state = lock(&self.shared);
        while state.next.is_some() || state.writing {
            state = self
                .shared
                .1
                .wait(state)
                .unwrap_or_else(PoisonError::into_inner);
        }
        state.failed.take().map_or(Ok(()), Err)
    }
}
impl<T: Send + 'static> Drop for Saver<T> {
    fn drop(&mut self) {
        lock(&self.shared).closed = true;
        self.shared.1.notify_all();
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        sync::mpsc,
        time::{Duration, Instant},
    };
    #[test]
    fn a_slow_card_never_holds_the_caller_and_the_newest_value_wins() {
        let (started, wait_started) = mpsc::channel();
        let (release, wait_release) = mpsc::channel::<()>();
        let saved = Arc::new(Mutex::new(Vec::new()));
        let kept = saved.clone();
        let saver = Saver::new(move |value: u32| {
            started.send(()).unwrap();
            wait_release.recv().unwrap();
            kept.lock().unwrap().push(value);
            Ok(())
        });
        let begin = Instant::now();
        saver.put(1);
        wait_started.recv().unwrap();
        for value in 2..=9 {
            saver.put(value);
        }
        assert!(begin.elapsed() < Duration::from_secs(1));
        assert!(saver.finished().is_none());
        release.send(()).unwrap();
        release.send(()).unwrap();
        saver.settle().unwrap();
        assert_eq!(*saved.lock().unwrap(), [1, 9]);
        assert_eq!(saver.finished(), Some(Ok(())));
    }
    #[test]
    fn a_failure_is_reported_once_and_closing_writes_what_is_left() {
        let saved = Arc::new(Mutex::new(Vec::new()));
        let kept = saved.clone();
        let saver = Saver::new(move |value: u32| {
            if value == 1 {
                return Err("card full".into());
            }
            std::thread::sleep(Duration::from_millis(30));
            kept.lock().unwrap().push(value);
            Ok(())
        });
        saver.put(1);
        assert_eq!(saver.settle(), Err("card full".into()));
        assert_eq!(saver.settle(), Ok(()));
        saver.put(2);
        drop(saver);
        assert_eq!(*saved.lock().unwrap(), [2]);
    }
}
