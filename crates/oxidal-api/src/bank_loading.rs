// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! How far the presets of the playing rig have loaded. The playback owner
//! writes it from the frames its worker already sends, never from the audio
//! callback. It has its own endpoint and event, so progress neither changes
//! the rig's revision nor resends its settings.
//! @see docs/gapless-audio.md#loading-progress
use axum::{Json, extract::State};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use tokio::sync::watch;

/// Readers hear about at most four changes a second.
const PACE: Duration = Duration::from_millis(250);

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum BankLoadState {
    /// Nothing is loaded.
    #[default]
    Idle,
    Preparing,
    /// Every preset is loaded and audio is playing.
    Ready,
    /// The bank did not load. Its active preset may still be playing alone.
    Failed,
}
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum BankPresetState {
    Waiting,
    Preparing,
    Ready,
    Failed,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct BankPreset {
    pub revision: String,
    /// Left out until the saved preset has been read.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    pub state: BankPresetState,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct BankFailure {
    pub reason: String,
    /// The saved revision that did not load, when one is to blame.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub preset: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
}
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct BankLoading {
    pub state: BankLoadState,
    pub ready: usize,
    /// The active preset is one of them.
    pub total: usize,
    /// The saved revision being prepared. None while audio opens.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub current: Option<String>,
    /// In the order they load.
    pub presets: Vec<BankPreset>,
    /// Milliseconds since 1970 on the device's clock.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub started_at: Option<u64>,
    /// Time spent so far, then the whole time once loading has ended.
    pub elapsed_ms: u64,
    /// Why the last load failed. Kept while the previous presets load again.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub failure: Option<BankFailure>,
}

#[derive(Debug, Default)]
struct Memory {
    started: Option<Instant>,
    /// A saved revision never changes, so its name is read once.
    names: HashMap<String, String>,
}
#[derive(Debug, Clone)]
pub(super) struct Progress {
    value: Arc<watch::Sender<BankLoading>>,
    memory: Arc<Mutex<Memory>>,
}
impl Progress {
    /// Must be called inside the async runtime.
    pub(super) fn new() -> (Self, watch::Receiver<BankLoading>) {
        let (value, latest) = watch::channel(BankLoading::default());
        let progress = Self {
            value: Arc::new(value),
            memory: Default::default(),
        };
        (progress, paced(latest))
    }
    fn change(&self, change: impl FnOnce(&mut BankLoading, &mut Memory)) {
        let mut memory = self
            .memory
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        self.value.send_modify(|value| change(value, &mut memory));
    }
    /// A new load. `keep_failure` is for going back to the previous presets.
    pub(super) fn begin(&self, order: &[String], keep_failure: bool) {
        self.change(|value, memory| {
            memory.started = Some(Instant::now());
            *value = BankLoading {
                state: BankLoadState::Preparing,
                total: order.len(),
                presets: order
                    .iter()
                    .map(|revision| BankPreset {
                        revision: revision.clone(),
                        name: memory.names.get(revision).cloned(),
                        state: BankPresetState::Waiting,
                    })
                    .collect(),
                started_at: SystemTime::now()
                    .duration_since(UNIX_EPOCH)
                    .ok()
                    .and_then(|time| u64::try_from(time.as_millis()).ok()),
                failure: value.failure.take().filter(|_| keep_failure),
                ..BankLoading::default()
            };
            settle(value, memory);
        });
    }
    pub(super) fn prepared(&self, count: usize) {
        self.change(|value, memory| {
            if value.state == BankLoadState::Preparing {
                value.ready = count.min(value.total);
                settle(value, memory);
            }
        });
    }
    pub(super) fn ready(&self) {
        self.change(|value, memory| {
            value.state = BankLoadState::Ready;
            value.ready = value.total;
            settle(value, memory);
        });
    }
    /// A later reason, such as the active preset also failing alone, keeps the
    /// preset that was named first.
    pub(super) fn failed(&self, reason: &str, preset: Option<&str>) {
        self.change(|value, memory| {
            let first = value.state != BankLoadState::Failed;
            let preset = preset
                .map(str::to_owned)
                .or_else(|| {
                    value
                        .failure
                        .take()
                        .filter(|_| !first)
                        .and_then(|failure| failure.preset)
                })
                .filter(|id| value.presets.iter().any(|p| p.revision == *id));
            value.failure = Some(BankFailure {
                reason: reason.to_owned(),
                name: preset.as_ref().and_then(|id| memory.names.get(id)).cloned(),
                preset,
            });
            if first {
                value.state = BankLoadState::Failed;
                settle(value, memory);
            }
        });
    }
    /// A load that ended without its own report, such as a worker that could
    /// not be started.
    pub(super) fn failed_if_preparing(&self, reason: &str) {
        if self.value.borrow().state == BankLoadState::Preparing {
            self.failed(reason, None);
        }
    }
    pub(super) fn idle(&self) {
        self.value.send_replace(BankLoading::default());
    }
    /// The presets whose names have not been read yet.
    pub(super) fn unnamed(&self) -> Vec<String> {
        self.value
            .borrow()
            .presets
            .iter()
            .filter(|preset| preset.name.is_none())
            .map(|preset| preset.revision.clone())
            .collect()
    }
    pub(super) fn named(&self, names: impl IntoIterator<Item = (String, String)>) {
        self.change(|value, memory| {
            memory.names.extend(names);
            for preset in &mut value.presets {
                preset.name = memory.names.get(&preset.revision).cloned();
            }
            if let Some(failure) = &mut value.failure
                && let Some(id) = &failure.preset
            {
                failure.name = memory.names.get(id).cloned();
            }
        });
    }
}
/// Works out each preset's state, the one being prepared and the time spent.
fn settle(value: &mut BankLoading, memory: &Memory) {
    let to_blame = value.failure.as_ref().and_then(|f| f.preset.as_deref());
    let (state, ready) = (value.state, value.ready);
    value.current = None;
    for (index, preset) in value.presets.iter_mut().enumerate() {
        preset.state = if index < ready {
            BankPresetState::Ready
        } else if state == BankLoadState::Preparing && index == ready {
            value.current = Some(preset.revision.clone());
            BankPresetState::Preparing
        } else if state == BankLoadState::Failed && to_blame == Some(preset.revision.as_str()) {
            BankPresetState::Failed
        } else {
            BankPresetState::Waiting
        };
    }
    value.elapsed_ms = memory.started.map_or(0, |started| {
        u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX)
    });
}
/// Passes on the newest value at once, then waits before the next. The last
/// change always arrives.
fn paced(mut latest: watch::Receiver<BankLoading>) -> watch::Receiver<BankLoading> {
    let (send, receive) = watch::channel(latest.borrow().clone());
    tokio::spawn(async move {
        while latest.changed().await.is_ok() {
            let next = latest.borrow_and_update().clone();
            if next != *send.borrow() {
                send.send_replace(next);
                tokio::time::sleep(PACE).await;
            }
        }
    });
    receive
}

pub(super) async fn state(State(shared): State<Arc<crate::Shared>>) -> Json<BankLoading> {
    Json(shared.rig_playback.loading().borrow().clone())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn order(ids: &[&str]) -> Vec<String> {
        ids.iter().map(|id| (*id).to_owned()).collect()
    }
    fn states(value: &BankLoading) -> Vec<BankPresetState> {
        value.presets.iter().map(|p| p.state).collect()
    }

    #[tokio::test(start_paused = true)]
    async fn counts_each_preset_and_names_the_one_that_failed() {
        use BankPresetState::*;
        let (progress, _paced) = Progress::new();
        let now = || progress.value.borrow().clone();
        assert_eq!(now(), BankLoading::default());

        progress.begin(&order(&["a", "b", "c"]), false);
        assert_eq!(progress.unnamed(), ["a", "b", "c"]);
        progress.named([("b".into(), "Blue Hammer".into())]);
        assert_eq!(now().current.as_deref(), Some("a"));
        assert_eq!(states(&now()), [Preparing, Waiting, Waiting]);
        assert!(now().started_at.is_some());

        progress.prepared(1);
        assert_eq!((now().ready, now().total), (1, 3));
        assert_eq!(states(&now()), [Ready, Preparing, Waiting]);

        progress.failed("Capture is missing", Some("b"));
        let failed = now();
        assert_eq!(failed.state, BankLoadState::Failed);
        assert_eq!(states(&failed), [Ready, Failed, Waiting]);
        let failure = failed.failure.unwrap();
        assert_eq!(failure.name.as_deref(), Some("Blue Hammer"));

        // The active preset then fails alone: same preset, longer reason.
        progress.failed("Capture is missing. It then failed alone", None);
        assert_eq!(now().failure.unwrap().preset.as_deref(), Some("b"));

        // The previous presets come back with the reason still shown.
        progress.begin(&order(&["a", "c"]), true);
        progress.prepared(2);
        assert_eq!(now().current, None, "audio is opening");
        progress.ready();
        assert_eq!(states(&now()), [Ready, Ready]);
        assert!(now().failure.is_some());

        progress.begin(&order(&["a"]), false);
        assert_eq!(now().failure, None);
        progress.idle();
        assert_eq!(now(), BankLoading::default());
        // A late frame cannot revive a stopped load.
        progress.prepared(1);
        assert_eq!(now(), BankLoading::default());
    }

    #[test]
    fn a_failure_without_a_known_preset_blames_none() {
        let (value, _keep) = watch::channel(BankLoading::default());
        let progress = Progress {
            value: Arc::new(value),
            memory: Default::default(),
        };
        progress.begin(&order(&["a", "b"]), false);
        progress.failed("The plugins could not be read", Some("elsewhere"));
        let value = progress.value.borrow().clone();
        assert_eq!(value.failure.unwrap().preset, None);
        assert!(!states(&progress.value.borrow()).contains(&BankPresetState::Failed));
    }

    #[tokio::test(start_paused = true)]
    async fn readers_hear_of_four_changes_a_second_and_never_miss_the_last() {
        let (progress, mut paced) = Progress::new();
        let ids: Vec<String> = (0..33).map(|n| n.to_string()).collect();
        let heard = tokio::spawn(async move {
            let mut times = Vec::new();
            loop {
                paced.changed().await.unwrap();
                times.push(tokio::time::Instant::now());
                if paced.borrow_and_update().state == BankLoadState::Ready {
                    return times;
                }
            }
        });
        progress.begin(&ids, false);
        for count in 1..=33 {
            tokio::time::sleep(Duration::from_millis(40)).await;
            progress.prepared(count);
        }
        progress.ready();
        let times = heard.await.unwrap();
        assert!(times.len() >= 5, "{}", times.len());
        assert!(times.windows(2).all(|pair| pair[1] - pair[0] >= PACE));
    }
}
