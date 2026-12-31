// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Saved-level observations are never consulted by playback. @see docs/audio.md#even-out
use super::*;
use oxidal_presets::{LibraryKind, LibraryReference};
use std::collections::VecDeque;
use tokio::sync::watch;

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub(crate) struct Survey {
    queue: VecDeque<LibraryReference>,
    readings: BTreeMap<String, f32>,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
pub struct RigLevel {
    pub lufs: Option<f32>,
    pub offset_db: f32,
    pub pending: bool,
    pub modified: bool,
    pub target: f32,
}

fn key(preset: &LibraryReference, scene: Option<&str>, mono: bool) -> String {
    format!(
        "{:?}:{}:{}",
        preset.kind,
        measurement_content(&preset.id, mono),
        scene.unwrap_or_default()
    )
}

impl Store {
    pub(crate) fn enqueue(&self, kind: LibraryKind, id: String) {
        let preset = LibraryReference { kind, id };
        if let Ok(mut survey) = self.survey.lock()
            && !survey.queue.contains(&preset)
        {
            survey.queue.push_back(preset);
        }
    }

    // The monitor samples this outside the audio thread. Never load a bundle
    // or wait for disk writes just to refresh a label.
    pub(crate) fn rig_level(
        &self,
        preset: &LibraryReference,
        scene: Option<&str>,
        mono: bool,
        modified: bool,
    ) -> Option<RigLevel> {
        if preset.kind == LibraryKind::Graph {
            return None;
        }
        let mut level = RigLevel {
            lufs: None,
            offset_db: 0.,
            pending: false,
            modified,
            target: TARGET_LUFS,
        };
        if modified {
            return Some(level);
        }
        let lock = self.playback.try_lock().ok()?;
        let value;
        let calibration = if let Some(snapshot) = lock.as_ref() {
            snapshot
        } else {
            value = self.value.try_lock().ok()?;
            &*value
        };
        let expected = measurement_content(&preset.id, mono);
        let native = crate::boosts::key_tone3000(&preset.id, preset.kind == LibraryKind::Owned);
        let matches = |k: &str, m: &Measured| {
            if m.content.split(':').nth(2) != Some(preset.id.as_str())
                || !m.content.starts_with(&expected)
            {
                return false;
            }
            if preset.kind != LibraryKind::Rig {
                return k == native;
            }
            k.starts_with("scenes:") && k.split_once('#').map(|(_, s)| s) == scene
        };
        if let Some((k, m)) = calibration.measured.iter().find(|(k, m)| matches(k, m)) {
            level.lufs = Some(m.lufs);
            level.offset_db = calibration.offset(k)?;
            if k.contains('#')
                && m.name.starts_with("Oxidal · ")
                && (m.name.ends_with(" · Lead") || m.name.ends_with(" · Solo"))
            {
                level.target += LEAD_LIFT;
            }
        } else {
            let survey = self.survey.try_lock().ok()?;
            let id = key(preset, scene, mono);
            level.lufs = survey.readings.get(&id).copied();
            level.pending = level.lufs.is_none() && survey.queue.contains(preset);
        }
        Some(level)
    }
}

fn available(m: &crate::monitor::Monitoring, previous: Option<u64>) -> bool {
    m.xruns == previous
        && m.host.cpu_percent.is_none_or(|v| v < 75.)
        && m.audio_age_ms.is_none_or(|age| age < 2000)
        && m.audio.as_ref().is_some_and(|a| {
            a.deadline_us > 0.
                && a.process_us_p95 < a.deadline_us * 0.65
                && a.input.iter().all(|i| i.peak_dbfs < -50.)
        })
}

fn defer(shared: &Shared, previous: Option<u64>) -> bool {
    shared.protect.refuse(false).is_some()
        || shared.calibration.progress().running
        || !available(&shared.monitor.borrow(), previous)
}

/// Resolves once Oxidal is shutting down.
async fn stopping(signal: Option<watch::Receiver<bool>>) {
    match signal {
        Some(mut signal) => {
            let _ = signal.wait_for(|stop| *stop).await;
        }
        None => std::future::pending().await,
    }
}

async fn observe(
    shared: &Shared,
    preset: &LibraryReference,
    previous: Option<u64>,
) -> Result<(), String> {
    let root = shared.config.preset_dir.clone();
    let items = tokio::task::spawn_blocking(move || inventory(&root))
        .await
        .map_err(|e| e.to_string())??;
    let mut stream = shared.monitor.borrow().stream.clone().ok_or("Busy")?;
    stream.levels = shared.levels.current();
    let mono = stream.levels.mono;
    let store = &shared.calibration;
    for item in items
        .into_iter()
        .filter(|item| matches_preset(&item.target, preset))
    {
        let scene = match &item.target {
            Target::Scene { scene, .. } => scene.as_deref(),
            _ => None,
        };
        let id = key(preset, scene, mono);
        if store
            .rig_level(preset, scene, mono, false)
            .is_some_and(|l| l.lufs.is_some())
        {
            continue;
        }
        if defer(shared, previous) {
            return Err("Busy".into());
        }
        let foreground = store.yield_survey.notified();
        tokio::pin!(foreground);
        let access = store.command.try_lock().map_err(|_| "Busy")?;
        if defer(shared, previous) {
            return Err("Busy".into());
        }
        let cancel = AtomicBool::new(false);
        let work = measure_with_cancel(shared, item.target, &stream, &cancel);
        tokio::pin!(work);
        let result = loop {
            tokio::select! {
                _=&mut foreground=>return Err("Busy".into()),
                _=stopping(shared.config.shutdown.clone())=>return Err("Busy".into()),
                result=&mut work=>break result,
                _=tokio::time::sleep(Duration::from_millis(250))=>{
                    if defer(shared,previous)||shared.levels.current().mono!=mono{return Err("Busy".into());}
                }
            }
        };
        drop(access);
        if let Err(error) = &result {
            eprintln!("Unable to measure saved sound: {error}");
        }
        if let Ok(lufs) = result
            && lufs.is_finite()
            && let Ok(mut survey) = store.survey.lock()
        {
            survey.readings.insert(id, lufs);
        }
    }
    Ok(())
}

async fn persist(store: &Store) {
    let Ok(data) = store.survey.lock().map(|s| s.clone()) else {
        return;
    };
    let path = store.path.with_file_name("level-survey.json");
    if let Ok(Err(error)) = tokio::task::spawn_blocking(move || {
        let bytes = serde_json::to_vec(&data)?;
        crate::media::write_atomic(&path, &bytes)
    })
    .await
    {
        eprintln!("Could not save level readings: {error}");
    }
}

/// Observe only new saves and imports. An idle queue never scans the library.
/// @see docs/audio.md#even-out
pub(crate) fn start(shared: &Arc<Shared>) {
    if shared.config.rig_worker.is_none() {
        return;
    }
    let mut native = shared.playback.subscribe();
    let mut rig = shared.rig_playback.subscribe();
    let weak = Arc::downgrade(shared);
    tokio::spawn(async move {
        let (mut last_native, mut last_rig) = (None, None);
        loop {
            tokio::select! {
                v=native.changed()=>if v.is_err(){break},
                v=rig.changed()=>if v.is_err(){break},
            }
            let Some(shared) = weak.upgrade() else { break };
            let saved = native.borrow().saved_copy.clone();
            let mixed = rig
                .borrow()
                .save
                .as_ref()
                .filter(|s| !s.working)
                .and_then(|s| s.saved_revision.clone());
            for (last, current, kind) in [
                (&mut last_native, saved, LibraryKind::Owned),
                (&mut last_rig, mixed, LibraryKind::Rig),
            ] {
                if *last != current {
                    if let Some(id) = current.clone() {
                        shared.calibration.enqueue(kind, id);
                    }
                    *last = current;
                }
            }
        }
    });
    // Measuring uses its own rig worker, which must not outlive the audio workers.
    let weak = Arc::downgrade(shared);
    let signal = shared.config.shutdown.clone();
    tokio::spawn(async move {
        stopping(signal).await;
        if let Some(shared) = weak.upgrade() {
            shared.calibration.cancel.store(true, Ordering::Release);
        }
    });
    let weak = Arc::downgrade(shared);
    let signal = shared.config.shutdown.clone();
    tokio::spawn(async move {
        let mut previous = None;
        let mut last_queue = VecDeque::new();
        loop {
            tokio::select! {
                biased;
                _ = stopping(signal.clone()) => break,
                _ = tokio::time::sleep(Duration::from_secs(8)) => (),
            }
            let Some(shared) = weak.upgrade() else { break };
            let store = &shared.calibration;
            let queue = store
                .survey
                .lock()
                .map(|s| s.queue.clone())
                .unwrap_or_default();
            if queue != last_queue {
                persist(store).await;
                last_queue = queue.clone();
            }
            let busy = defer(&shared, previous);
            previous = shared.monitor.borrow().xruns;
            let Some(preset) = queue.front() else {
                continue;
            };
            if busy || shared.monitor.borrow().stream.is_none() {
                continue;
            }
            match observe(&shared, preset, previous).await {
                Err(e) if e == "Busy" => continue,
                Err(e) => {
                    eprintln!("Could not read saved presets for loudness measurement: {e}");
                    continue;
                }
                _ => {
                    if let Ok(mut state) = store.survey.lock() {
                        state.queue.pop_front();
                        last_queue = state.queue.clone();
                    }
                }
            }
            persist(store).await;
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_preview_is_bound_to_the_source_scene_and_mode_and_never_sets_gain() {
        let store = Store::load(PathBuf::new());
        let reference = LibraryReference {
            kind: LibraryKind::Rig,
            id: "revision".into(),
        };
        store.enqueue(reference.kind, reference.id.clone());
        store.enqueue(reference.kind, reference.id.clone());
        assert_eq!(store.survey.lock().unwrap().queue.len(), 1);
        let scene = Some("solo");
        assert!(
            store
                .rig_level(&reference, scene, true, false)
                .unwrap()
                .pending
        );
        store
            .survey
            .lock()
            .unwrap()
            .readings
            .insert(key(&reference, scene, true), -19.5);
        let read = store.rig_level(&reference, scene, true, false).unwrap();
        assert_eq!(read.lufs, Some(-19.5));
        assert_eq!(read.offset_db, 0.);
        assert!(!read.pending);
        assert!(store.for_playback().measured.is_empty());
        for (s, mono, modified) in [
            (None, true, false),
            (scene, false, false),
            (scene, true, true),
        ] {
            assert_eq!(
                store.rig_level(&reference, s, mono, modified).unwrap().lufs,
                None
            );
        }
        let mut value = store.value.lock().unwrap();
        value.measured.insert(
            "scenes:a#solo".into(),
            Measured {
                name: "Oxidal · Example · Lead".into(),
                lufs: -19.5,
                content: measurement_content("revision", true),
            },
        );
        drop(value);
        let read = store.rig_level(&reference, scene, true, false).unwrap();
        assert_eq!(read.target, -23.5);
        assert_eq!(read.offset_db, -4.);
    }

    #[test]
    fn third_party_upload_and_its_copy_have_independent_readings() {
        let store = Store::load(PathBuf::new());
        let original = LibraryReference {
            kind: LibraryKind::Original,
            id: "abc".into(),
        };
        let copy = LibraryReference {
            kind: LibraryKind::Owned,
            ..original.clone()
        };
        store
            .survey
            .lock()
            .unwrap()
            .readings
            .insert(key(&original, None, false), -22.);
        assert_eq!(
            store.rig_level(&original, None, false, false).unwrap().lufs,
            Some(-22.)
        );
        assert_eq!(
            store.rig_level(&copy, None, false, false).unwrap().lufs,
            None
        );
        assert!(store.current().measured.is_empty());
    }

    #[tokio::test]
    async fn survey_restart_keeps_queue_and_observations_separate_from_gain() {
        let root = std::env::temp_dir().join(format!("oxidal-survey-{}", std::process::id()));
        std::fs::create_dir_all(&root).unwrap();
        let file = root.join("calibration.json");
        let store = Store::load(file.clone());
        let preset = LibraryReference {
            kind: LibraryKind::Original,
            id: "source".into(),
        };
        store.enqueue(preset.kind, preset.id.clone());
        store
            .survey
            .lock()
            .unwrap()
            .readings
            .insert(key(&preset, None, true), -32.);
        persist(&store).await;
        let reopened = Store::load(file);
        assert_eq!(
            reopened.rig_level(&preset, None, true, false).unwrap().lufs,
            Some(-32.)
        );
        assert_eq!(reopened.survey.lock().unwrap().queue.front(), Some(&preset));
        assert!(reopened.for_playback().measured.is_empty());
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn busy_audio_or_a_new_xrun_postpones_work() {
        let mut monitor = crate::monitor::Monitoring {
            xruns: Some(2),
            ..Default::default()
        };
        let mut sample = oxidal_audio::meter::Snapshot {
            deadline_us: 1000.,
            process_us_p95: 500.,
            ..Default::default()
        };
        for channel in &mut sample.input {
            channel.peak_dbfs = -90.;
        }
        monitor.audio = Some(sample);
        assert!(available(&monitor, Some(2)));
        assert!(!available(&monitor, Some(1)));
        monitor.audio.as_mut().unwrap().process_us_p95 = 720.;
        assert!(!available(&monitor, Some(2)));
        monitor.audio = Some(sample);
        monitor.audio.as_mut().unwrap().input[0].peak_dbfs = -12.;
        assert!(!available(&monitor, Some(2)));
    }
}
