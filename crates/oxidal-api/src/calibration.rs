//! Even out all: plays the built-in reference riff through every TONE3000
//! preset and every scene of each preset with scenes, measures the loudness
//! the rig makes of it, and keeps an offset per preset or scene so they all
//! land at the same loudness. Measurements are cached by preset content, so a
//! later run measures only what is new or changed. The run is silent (the host
//! mutes its output while the riff plays) and puts back whatever was playing.
use crate::{Shared, failure};
use axum::{
    Json,
    extract::{State, rejection::JsonRejection},
    http::{StatusCode, header},
    response::{IntoResponse, Response},
};
use oxidal_audio::{
    lifecycle::{AudioAction, AudioCommand, AudioPhase, StartAudio},
    tools::HostUtility,
};
use oxidal_engine::protocol::{RigAudioAction, RigAudioCommand, SceneCommand, StartRig};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, BTreeSet},
    io::Write,
    path::PathBuf,
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, Ordering},
    },
    time::Duration,
};

/// Seconds of riff measured per preset or scene, after the host's settling second.
const MEASURE_SECONDS: f32 = 3.0;
/// Calibration uses the host's complete correction range. The target is moved
/// down when necessary so the whole measured library remains reachable instead
/// of leaving quiet sounds behind at a smaller arbitrary ceiling.
const MAX_OFFSET_DB: f32 = oxidal_audio::tools::HostLevels::OFFSET_RANGE.1;
/// Stable Oxidal factory riff level. It must not depend on one unit's guitar.
const FACTORY_REFERENCE_PEAK_DB: f32 = -12.0;
/// Changing the reference invalidates cached measurements without changing the file schema.
const FACTORY_REFERENCE_REVISION: &str = "oxidal-factory-riff-v2";

fn measurement_content(content: &str, mono: bool) -> String {
    let mode = if mono { "mono" } else { "stereo" };
    format!("{FACTORY_REFERENCE_REVISION}:{mode}:{content}")
}

fn correction(target: f32, lufs: f32) -> f32 {
    (((target - lufs) * 2.0).round() / 2.0 + 0.0).clamp(-MAX_OFFSET_DB, MAX_OFFSET_DB)
}

/// One measured preset or scene, keyed like boosts (`boosts.rs`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Measured {
    pub name: String,
    /// What was measured: the original's hash, the copy's hash or the scene
    /// preset's revision. A change means measuring again.
    pub content: String,
    pub lufs: f32,
}
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Calibration {
    pub measured: BTreeMap<String, Measured>,
}
impl Calibration {
    /// The loudness every preset is evened out to. Prefer the median, then move
    /// it into the range every measurement can reach with the host correction.
    /// This normally lowers the target instead of adding unsafe gain to a quiet
    /// outlier.
    /// See `docs/audio.md` for the user-visible calibration policy.
    pub fn target(&self) -> Option<f32> {
        let mut values: Vec<f32> = self.measured.values().map(|m| m.lufs).collect();
        if values.is_empty() {
            return None;
        }
        values.sort_by(f32::total_cmp);
        let middle = values.len() / 2;
        let median = if values.len().is_multiple_of(2) {
            (values[middle - 1] + values[middle]) / 2.0
        } else {
            values[middle]
        };
        let lowest_target = values
            .iter()
            .map(|lufs| lufs - MAX_OFFSET_DB)
            .fold(f32::NEG_INFINITY, f32::max);
        let highest_target = values
            .iter()
            .map(|lufs| lufs + MAX_OFFSET_DB)
            .fold(f32::INFINITY, f32::min);
        Some(if lowest_target <= highest_target {
            median.clamp(lowest_target, highest_target)
        } else {
            // A library wider than the complete host range cannot share one
            // reachable target. Centre the unavoidable residual error so Sound
            // Check can identify both sides truthfully.
            (lowest_target + highest_target) / 2.0
        })
    }
    pub fn offset(&self, key: &str) -> Option<f32> {
        let target = self.target()?;
        let lufs = self.measured.get(key)?.lufs;
        Some(correction(target, lufs))
    }
    /// Offsets for what is playing: the TONE3000 preset, or the sounding scene.
    pub fn total(&self, playing: &[String]) -> f32 {
        // A scene measurement already includes its complete preset signal.
        // Never add an older whole-preset correction a second time.
        playing
            .iter()
            .rev()
            .find_map(|key| self.offset(key))
            .unwrap_or(0.0)
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Progress {
    pub running: bool,
    pub done: usize,
    pub total: usize,
    /// Measured this run; the rest were already measured and unchanged.
    pub measured: usize,
    pub current: Option<String>,
    /// Presets or scenes that could not be measured this run, with why.
    #[serde(default)]
    pub failed: Vec<String>,
    pub error: Option<String>,
}
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct CalibrationEntry {
    pub key: String,
    pub name: String,
    pub lufs: f32,
    pub offset_db: f32,
}
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct CalibrationState {
    pub target_lufs: Option<f32>,
    pub entries: Vec<CalibrationEntry>,
    pub progress: Progress,
}
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct CalibrationCoverage {
    /// Visible presets and scenes currently eligible for measurement.
    pub total: usize,
    /// Cached measurements whose content still matches the visible item.
    pub measured: usize,
    /// Cached measurements whose preset or scene content has changed.
    pub stale: usize,
    /// Visible items that have never been measured.
    pub unmeasured: usize,
}
#[derive(Debug, Clone, Copy, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum CalibrationAction {
    /// Measure every preset and scene that is new or changed since last time.
    Run,
    /// Measure every preset and scene again.
    RunAll,
    /// Stop after the current measurement and put back what was playing.
    Cancel,
    /// Forget every measurement: all presets play at their own level again.
    Reset,
}
#[derive(Debug, Clone, Copy, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct CalibrationCommand {
    pub action: CalibrationAction,
}

#[derive(Debug)]
pub(crate) struct Store {
    path: PathBuf,
    value: Mutex<Calibration>,
    progress: Mutex<Progress>,
    command: tokio::sync::Mutex<()>,
    cancel: AtomicBool,
}
impl Store {
    pub(crate) fn load(path: PathBuf) -> Self {
        let value = std::fs::read(&path)
            .ok()
            .filter(|bytes| bytes.len() <= 1 << 20)
            .and_then(|bytes| serde_json::from_slice::<Calibration>(&bytes).ok())
            .unwrap_or_default();
        Self {
            path,
            value: Mutex::new(value),
            progress: Mutex::new(Progress::default()),
            command: tokio::sync::Mutex::new(()),
            cancel: AtomicBool::new(false),
        }
    }
    pub(crate) fn current(&self) -> Calibration {
        self.value.lock().map(|v| v.clone()).unwrap_or_default()
    }
    fn progress(&self) -> Progress {
        self.progress.lock().map(|p| p.clone()).unwrap_or_default()
    }
    pub(crate) fn running(&self) -> bool {
        self.progress().running
    }
    fn update(&self, change: impl FnOnce(&mut Progress)) {
        if let Ok(mut progress) = self.progress.lock() {
            change(&mut progress);
        }
    }
    fn save(&self, calibration: Calibration) -> Result<(), String> {
        let mut value = self.value.lock().map_err(|_| "Calibration unavailable")?;
        let parent = self
            .path
            .parent()
            .ok_or("Calibration file has no directory")?;
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        let temporary = self.path.with_extension("tmp");
        let bytes = serde_json::to_vec(&calibration).map_err(|e| e.to_string())?;
        let mut file = std::fs::File::create(&temporary).map_err(|e| e.to_string())?;
        file.write_all(&bytes)
            .and_then(|()| file.sync_all())
            .map_err(|e| e.to_string())?;
        std::fs::rename(&temporary, &self.path).map_err(|e| e.to_string())?;
        *value = calibration;
        Ok(())
    }
    /// Duplicate (Library): the copy sounds the same, so the source's
    /// measurements carry over to the copy's preset id and revision.
    pub(crate) fn copy_preset(&self, from: (&str, &str), to: (&str, &str)) -> Result<(), String> {
        let (from_id, from_revision) = from;
        let (to_id, to_revision) = to;
        let mut calibration = self.current();
        let prefix = format!("scenes:{from_id}");
        let copied = calibration
            .measured
            .iter()
            .filter_map(|(key, measured)| {
                let rest = key.strip_prefix(&prefix)?;
                let mono = [false, true]
                    .into_iter()
                    .find(|&mono| measured.content == measurement_content(from_revision, mono))?;
                (rest.is_empty() || rest.starts_with('#')).then(|| {
                    (
                        format!("scenes:{to_id}{rest}"),
                        Measured {
                            content: measurement_content(to_revision, mono),
                            ..measured.clone()
                        },
                    )
                })
            })
            .collect::<Vec<_>>();
        if copied.is_empty() {
            return Ok(());
        }
        calibration.measured.extend(copied);
        self.save(calibration)
    }
    /// Measurements from another output mode or an older reference must never
    /// contribute to the displayed target or the gain applied to a playing rig.
    pub(crate) fn for_output(&self, mono: bool) -> Calibration {
        let prefix = measurement_content("", mono);
        let mut calibration = self.current();
        calibration
            .measured
            .retain(|_, m| m.content.starts_with(&prefix));
        calibration
    }
    fn state(&self, mono: bool) -> CalibrationState {
        let calibration = self.for_output(mono);
        let target = calibration.target();
        CalibrationState {
            target_lufs: target,
            entries: calibration
                .measured
                .iter()
                .map(|(key, m)| CalibrationEntry {
                    key: key.clone(),
                    name: m.name.clone(),
                    lufs: m.lufs,
                    offset_db: target.map_or(0.0, |t| correction(t, m.lufs)),
                })
                .collect(),
            progress: self.progress(),
        }
    }
}

/// Something to measure: a TONE3000 preset, or one scene of a preset with scenes.
#[derive(Debug, Clone)]
enum Target {
    Tone3000 {
        id: String,
        owned: bool,
    },
    /// A preset with effects or scenes; `scene` is none for one without scenes.
    Scene {
        revision: String,
        scene: Option<String>,
    },
}
#[derive(Debug, Clone)]
struct Item {
    key: String,
    name: String,
    content: String,
    target: Target,
}

/// Every visible preset and scene, in library order.
fn inventory(root: &std::path::Path) -> Result<Vec<Item>, String> {
    use oxidal_presets::LibraryKind;
    let text = |e: oxidal_presets::Error| e.to_string();
    let mut items = Vec::new();
    let originals = oxidal_presets::Store::new(root.to_path_buf())
        .list()
        .map_err(text)?
        .presets;
    for preset in
        crate::presets::visible_native(root, LibraryKind::Original, originals).map_err(text)?
    {
        items.push(Item {
            key: crate::boosts::key_tone3000(&preset.sha256, false),
            name: preset.name.clone(),
            content: preset.sha256.clone(),
            target: Target::Tone3000 {
                id: preset.sha256,
                owned: false,
            },
        });
    }
    let catalog = oxidal_presets::CatalogStore::open(root.to_path_buf()).map_err(text)?;
    for copy in oxidal_presets::OwnedStore::new(root.join("owned"))
        .list()
        .map_err(text)?
    {
        if !catalog
            .visible(LibraryKind::Owned, &copy.id)
            .map_err(text)?
        {
            continue;
        }
        items.push(Item {
            key: crate::boosts::key_tone3000(&copy.id, true),
            name: catalog
                .label(LibraryKind::Owned, &copy.id, &copy.preset.name)
                .map_err(text)?
                .into(),
            content: copy.preset.sha256.clone(),
            target: Target::Tone3000 {
                id: copy.id,
                owned: true,
            },
        });
    }
    let bundles = oxidal_presets::BundleStore::new(root.join("bundles"));
    for revision in bundles.list().map_err(text)? {
        if !catalog.visible(LibraryKind::Rig, &revision).map_err(text)? {
            continue;
        }
        let manifest = bundles.manifest(&revision).map_err(text)?;
        let draft = manifest
            .extensions
            .get("urn:oxidal:authoring")
            .and_then(|a| a.get("draft"))
            == Some(&serde_json::Value::Bool(true));
        if draft {
            continue;
        }
        let preset = catalog
            .label(LibraryKind::Rig, &revision, &manifest.name)
            .map_err(text)?
            .to_owned();
        let Some(scenes) = manifest.scenes().ok().flatten() else {
            // A preset with effects and no scenes is measured as a whole.
            items.push(Item {
                key: format!("scenes:{}", manifest.id),
                name: preset,
                content: revision.clone(),
                target: Target::Scene {
                    revision: revision.clone(),
                    scene: None,
                },
            });
            continue;
        };
        for scene in scenes.scenes {
            items.push(Item {
                key: crate::boosts::key_scene(&manifest.id, &scene.id),
                name: format!("{preset} · {}", scene.name),
                content: revision.clone(),
                target: Target::Scene {
                    revision: revision.clone(),
                    scene: Some(scene.id),
                },
            });
        }
    }
    Ok(items)
}

fn coverage_for(calibration: &Calibration, items: &[Item], mono: bool) -> CalibrationCoverage {
    let mut coverage = CalibrationCoverage {
        total: items.len(),
        measured: 0,
        stale: 0,
        unmeasured: 0,
    };
    for item in items {
        match calibration.measured.get(&item.key) {
            Some(measured) if measured.content == measurement_content(&item.content, mono) => {
                coverage.measured += 1;
            }
            Some(_) => coverage.stale += 1,
            None => coverage.unmeasured += 1,
        }
    }
    coverage
}

async fn until(
    what: &str,
    timeout: Duration,
    mut ready: impl FnMut() -> bool,
) -> Result<(), String> {
    let deadline = tokio::time::Instant::now() + timeout;
    while !ready() {
        if tokio::time::Instant::now() > deadline {
            return Err(format!("{what} took too long"));
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    Ok(())
}
async fn stop_native(shared: &Shared) -> Result<(), String> {
    let s = shared.playback.snapshot();
    if s.device_owned {
        shared
            .playback
            .dispatch(AudioCommand {
                session: s.session,
                expected_revision: s.revision,
                action: AudioAction::Stop,
            })
            .await?;
        until(
            "Stopping the TONE3000 preset",
            Duration::from_secs(10),
            || !shared.playback.snapshot().device_owned,
        )
        .await?;
    }
    Ok(())
}
async fn stop_rig(shared: &Shared) -> Result<(), String> {
    let s = shared.rig_playback.snapshot();
    if s.device_owned {
        shared
            .rig_playback
            .dispatch(RigAudioCommand {
                session: s.session,
                expected_revision: s.revision,
                action: RigAudioAction::Stop,
            })
            .await?;
        until(
            "Stopping the preset with scenes",
            Duration::from_secs(10),
            || !shared.rig_playback.snapshot().device_owned,
        )
        .await?;
    }
    Ok(())
}
async fn play_tone3000(
    shared: &Shared,
    id: &str,
    owned: bool,
    stream: &oxidal_audio::StreamConfig,
) -> Result<(), String> {
    stop_rig(shared).await?;
    let s = shared.playback.snapshot();
    let action = if s.configured.is_some() {
        AudioAction::LoadPreset {
            preset_id: id.into(),
            owned,
        }
    } else {
        AudioAction::Start {
            settings: StartAudio {
                midi: None,
                stream: stream.clone(),
                preset_id: id.into(),
                owned,
                draft: false,
                working: None,
            },
        }
    };
    shared
        .playback
        .dispatch(AudioCommand {
            session: s.session,
            expected_revision: s.revision,
            action,
        })
        .await?;
    until("Loading the preset", Duration::from_secs(20), || {
        let s = shared.playback.snapshot();
        s.phase == AudioPhase::Running
            && s.configured
                .as_ref()
                .is_some_and(|c| c.preset_id == id && c.owned == owned)
    })
    .await
}
async fn play_scene(
    shared: &Shared,
    revision: &str,
    scene: Option<&str>,
    stream: &oxidal_audio::StreamConfig,
) -> Result<(), String> {
    let s = shared.rig_playback.snapshot();
    let loaded = s.phase == AudioPhase::Running
        && s.configured
            .as_ref()
            .is_some_and(|c| c.revision == revision);
    if !loaded {
        stop_native(shared).await?;
        stop_rig(shared).await?;
        let s = shared.rig_playback.snapshot();
        shared
            .rig_playback
            .dispatch(RigAudioCommand {
                session: s.session,
                expected_revision: s.revision,
                action: RigAudioAction::Start {
                    settings: Box::new(StartRig {
                        revision: revision.into(),
                        stream: stream.clone(),
                        recall: None,
                        prepared: Vec::new(),
                        midi: None,
                    }),
                },
            })
            .await?;
        until(
            "Loading the preset with scenes",
            Duration::from_secs(30),
            || {
                let s = shared.rig_playback.snapshot();
                s.phase == AudioPhase::Running && s.control.is_some()
            },
        )
        .await?;
    }
    match scene {
        Some(scene) => select_scene(shared, scene).await,
        None => Ok(()),
    }
}
async fn select_scene(shared: &Shared, scene: &str) -> Result<(), String> {
    let s = shared.rig_playback.snapshot();
    let control = s.control.ok_or("The preset with scenes is not running")?;
    if control.scene.as_deref() != Some(scene) {
        shared
            .rig_playback
            .dispatch(RigAudioCommand {
                session: s.session,
                expected_revision: s.revision,
                action: RigAudioAction::Scene {
                    command: SceneCommand {
                        session: control.session,
                        expected_revision: control.revision,
                        scene: scene.into(),
                        release_ms: None,
                        native_bypass_preview: None,
                    },
                },
            })
            .await?;
    }
    until("Switching scene", Duration::from_secs(10), || {
        shared
            .rig_playback
            .snapshot()
            .control
            .is_some_and(|c| c.scene.as_deref() == Some(scene) && !c.scene_transitioning)
    })
    .await
}
/// Sends a host utility to whichever engine plays.
async fn host(shared: &Shared, command: HostUtility) -> Result<(), String> {
    let native = shared.playback.snapshot();
    if native.phase == AudioPhase::Running {
        return shared
            .playback
            .dispatch(AudioCommand {
                session: native.session,
                expected_revision: native.revision,
                action: AudioAction::HostUtility { command },
            })
            .await
            .map(|_| ());
    }
    let rig = shared.rig_playback.snapshot();
    shared
        .rig_playback
        .dispatch(RigAudioCommand {
            session: rig.session,
            expected_revision: rig.revision,
            action: RigAudioAction::HostUtility { command },
        })
        .await
        .map(|_| ())
}
fn reading(shared: &Shared) -> Option<oxidal_audio::reference::ReferenceReading> {
    let native = shared.playback.snapshot();
    let telemetry = if native.phase == AudioPhase::Running {
        shared.playback.telemetry().map(|t| t.0)
    } else {
        shared.rig_playback.snapshot().telemetry
    };
    telemetry?.monitoring?.reference
}
async fn check_transport(shared: &Shared) -> Result<(), String> {
    // The riff is measured at the outputs; a playing track would be mixed in.
    if shared.player.playing().await {
        return Err("Pause the backing track to calibrate".into());
    }
    if shared.captures.busy().await {
        return Err("Finish the recording or reamp to calibrate".into());
    }
    Ok(())
}

/// Plays the riff into whatever is loaded and returns its loudness.
async fn measure(shared: &Shared, peak_db: f32) -> Result<f32, String> {
    check_transport(shared).await?;
    host(
        shared,
        HostUtility::Reference {
            enabled: true,
            peak_db,
        },
    )
    .await?;
    let measured = until("Measuring", Duration::from_secs(15), || {
        reading(shared).is_some_and(|r| r.seconds >= MEASURE_SECONDS)
    })
    .await
    .and_then(|()| {
        reading(shared)
            .and_then(|r| r.lufs)
            .filter(|v| v.is_finite())
            .ok_or_else(|| "The preset made no sound from the reference riff".to_string())
    });
    // Always back to the guitar, even when the measurement failed.
    let stopped = host(
        shared,
        HostUtility::Reference {
            enabled: false,
            peak_db,
        },
    )
    .await;
    let lufs = measured?;
    stopped?;
    Ok(lufs)
}

/// What was playing before the run, to put back afterwards.
#[derive(Debug)]
enum Playing {
    Nothing,
    Tone3000 {
        id: String,
        owned: bool,
    },
    Scenes {
        start: Box<StartRig>,
        scene: Option<String>,
    },
}
async fn restore(shared: &Shared, playing: Playing, stream: &oxidal_audio::StreamConfig) {
    let result = match playing {
        Playing::Nothing => {
            async {
                stop_native(shared).await?;
                stop_rig(shared).await
            }
            .await
        }
        Playing::Tone3000 { id, owned } => play_tone3000(shared, &id, owned, stream).await,
        Playing::Scenes { start, scene } => {
            async {
                stop_native(shared).await?;
                stop_rig(shared).await?;
                let s = shared.rig_playback.snapshot();
                // The saved settings carry unsaved edits (`recall`), so they come back.
                shared
                    .rig_playback
                    .dispatch(RigAudioCommand {
                        session: s.session,
                        expected_revision: s.revision,
                        action: RigAudioAction::Start { settings: start },
                    })
                    .await?;
                until(
                    "Restoring the preset with scenes",
                    Duration::from_secs(30),
                    || {
                        let s = shared.rig_playback.snapshot();
                        s.phase == AudioPhase::Running && s.control.is_some()
                    },
                )
                .await?;
                match scene {
                    Some(scene) => select_scene(shared, &scene).await,
                    None => Ok(()),
                }
            }
            .await
        }
    };
    if let Err(e) = result {
        shared.calibration.update(|p| {
            p.error
                .get_or_insert(format!("Could not restore what was playing: {e}"));
        });
    }
}

/// After this many presets in a row fail, audio itself is not starting (a
/// buffer the interface cannot keep up with, a missing interface), so the run
/// stops instead of reopening the device for every preset in the library.
const FAILURES_IN_A_ROW: usize = 4;

fn stopped_after_failures(output: &oxidal_audio::AudioProbe) -> String {
    format!(
        "Stopped after {FAILURES_IN_A_ROW} presets in a row would not play: audio is not \
         starting with this interface and buffer ({} × {}, {:.1} ms). Try a larger buffer \
         in Settings › Audio, then run Even out again; presets already measured are kept.",
        output.period_frames,
        output.periods,
        1000.0 * f64::from(output.period_frames * output.periods) / f64::from(output.sample_rate),
    )
}

async fn run(shared: Arc<Shared>, all: bool) {
    let result = run_inner(&shared, all).await;
    shared.calibration.update(|p| {
        p.running = false;
        p.current = None;
        if let Err(e) = result {
            p.error = Some(e);
        }
    });
    // The original sound is restored at a neutral offset. Resume its saved
    // calibration and deliberate boost only after the run no longer owns the
    // output, so status polling cannot alter a measurement in flight.
    crate::boosts::follow(&shared).await;
}
async fn run_inner(shared: &Shared, all: bool) -> Result<(), String> {
    let root = shared.config.preset_dir.clone();
    let items = tokio::task::spawn_blocking(move || inventory(&root))
        .await
        .map_err(|_| "Preset inventory failed")??;
    // Both playback owners replace stored stream levels with current unit levels.
    // A stopped owner may still carry an older channel mode in its configuration.
    let mono = shared.levels.current().mono;
    let visible: BTreeSet<&str> = items.iter().map(|item| item.key.as_str()).collect();
    let mut cached = shared.calibration.current();
    let cached_len = cached.measured.len();
    cached
        .measured
        .retain(|key, _| visible.contains(key.as_str()));
    if cached.measured.len() != cached_len {
        let store = shared.calibration.clone();
        let retained = cached.clone();
        tokio::task::spawn_blocking(move || store.save(retained))
            .await
            .map_err(|_| "Calibration cleanup failed")??;
    }
    let todo: Vec<Item> = items
        .into_iter()
        .filter(|item| {
            all || cached
                .measured
                .get(&item.key)
                .is_none_or(|m| m.content != measurement_content(&item.content, mono))
        })
        .collect();
    shared.calibration.update(|p| p.total = todo.len());
    if todo.is_empty() {
        return Ok(());
    }
    check_transport(shared).await?;
    if shared.graph_playback.snapshot().device_owned {
        return Err("Stop the effects preset before evening out".into());
    }
    let native = shared.playback.snapshot();
    let rig = shared.rig_playback.snapshot();
    let native_stream = native.configured.as_ref().map(|c| &c.stream);
    let rig_stream = rig.configured.as_ref().map(|c| &c.stream);
    let mut stream = if rig.phase == AudioPhase::Running {
        rig_stream.or(native_stream)
    } else {
        native_stream.or(rig_stream)
    }
    .cloned()
    .ok_or("Choose the input, output and buffer in Settings → Audio first")?;
    let playing = if native.phase == AudioPhase::Running
        && let Some(c) = native.configured.as_ref().filter(|c| !c.draft)
    {
        Playing::Tone3000 {
            id: c.preset_id.clone(),
            owned: c.owned,
        }
    } else if rig.phase == AudioPhase::Running
        && let Some(c) = rig.configured.clone()
    {
        Playing::Scenes {
            start: Box::new(c),
            scene: rig.control.as_ref().and_then(|c| c.scene.clone()),
        }
    } else {
        Playing::Nothing
    };
    if (native.phase == AudioPhase::Running
        && (native.modified || native.configured.as_ref().is_some_and(|c| c.draft)))
        || (rig.phase == AudioPhase::Running && rig.control.as_ref().is_some_and(|c| c.modified))
    {
        return Err("Save your rig edits before measuring loudness".into());
    }
    // Measure preset content, not a previously stored calibration offset or
    // intentional scene boost. Starts during this run inherit the same neutral
    // value. The store is restored from boost/calibration state after playback
    // itself has been restored.
    stream.levels.boost_db = 0.0;
    let neutral = oxidal_audio::tools::HostLevels {
        boost_db: 0.0,
        ..shared.levels.current()
    };
    crate::levels::apply_running(shared, neutral).await?;
    // Factory loudness must reproduce across units and guitar profiles.
    let peak_db = FACTORY_REFERENCE_PEAK_DB;
    let mut outcome = Ok(());
    let mut in_a_row = 0;
    for item in todo {
        if shared.calibration.cancel.load(Ordering::Acquire) {
            outcome = Err("Cancelled".to_string());
            break;
        }
        if let Err(error) = check_transport(shared).await {
            outcome = Err(error);
            break;
        }
        shared
            .calibration
            .update(|p| p.current = Some(item.name.clone()));
        let measured = async {
            match &item.target {
                Target::Tone3000 { id, owned } => {
                    play_tone3000(shared, id, *owned, &stream).await?
                }
                Target::Scene { revision, scene } => {
                    play_scene(shared, revision, scene.as_deref(), &stream).await?
                }
            }
            measure(shared, peak_db).await
        }
        .await;
        match measured {
            Ok(lufs) => {
                in_a_row = 0;
                let mut next = shared.calibration.current();
                next.measured.insert(
                    item.key.clone(),
                    Measured {
                        name: item.name.clone(),
                        content: measurement_content(&item.content, mono),
                        lufs,
                    },
                );
                let store = shared.calibration.clone();
                if let Ok(Err(e)) = tokio::task::spawn_blocking(move || store.save(next)).await {
                    outcome = Err(e);
                    break;
                }
                shared.calibration.update(|p| p.measured += 1);
            }
            // One preset that will not load or play is skipped, not fatal.
            Err(e) => {
                in_a_row += 1;
                shared.calibration.update(|p| {
                    p.failed.push(format!("{}: {e}", item.name));
                });
            }
        }
        shared.calibration.update(|p| p.done += 1);
        if in_a_row >= FAILURES_IN_A_ROW {
            outcome = Err(stopped_after_failures(&stream.output));
            break;
        }
    }
    restore(shared, playing, &stream).await;
    outcome
}

pub(super) async fn state(State(shared): State<Arc<Shared>>) -> Response {
    (
        [(header::CACHE_CONTROL, "no-store")],
        Json(shared.calibration.state(shared.levels.current().mono)),
    )
        .into_response()
}
pub(super) async fn coverage(State(shared): State<Arc<Shared>>) -> Response {
    let root = shared.config.preset_dir.clone();
    let calibration = shared.calibration.current();
    let mono = shared.levels.current().mono;
    match tokio::task::spawn_blocking(move || {
        inventory(&root).map(|items| coverage_for(&calibration, &items, mono))
    })
    .await
    {
        Ok(Ok(coverage)) => ([(header::CACHE_CONTROL, "no-store")], Json(coverage)).into_response(),
        Ok(Err(error)) => failure(StatusCode::INTERNAL_SERVER_ERROR, &error),
        Err(_) => failure(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Calibration coverage unavailable",
        ),
    }
}
pub(super) async fn command(
    State(shared): State<Arc<Shared>>,
    body: Result<Json<CalibrationCommand>, JsonRejection>,
) -> Response {
    let Ok(Json(command)) = body else {
        return failure(StatusCode::BAD_REQUEST, "Invalid calibration command");
    };
    // Cancel releases the audio device even if Protect was enabled during a run.
    if !matches!(command.action, CalibrationAction::Cancel)
        && let Some(reason) = shared.protect.refuse(false)
    {
        return crate::protect::locked(reason).into_response();
    }
    let _command = shared.calibration.command.lock().await;
    let running = shared.calibration.progress().running;
    match command.action {
        CalibrationAction::Run | CalibrationAction::RunAll => {
            if running {
                return failure(StatusCode::CONFLICT, "Already evening out");
            }
            shared.calibration.cancel.store(false, Ordering::Release);
            shared.calibration.update(|p| {
                *p = Progress {
                    running: true,
                    ..Progress::default()
                }
            });
            let all = matches!(command.action, CalibrationAction::RunAll);
            tokio::spawn(run(shared.clone(), all));
        }
        CalibrationAction::Cancel => shared.calibration.cancel.store(true, Ordering::Release),
        CalibrationAction::Reset => {
            if running {
                return failure(StatusCode::CONFLICT, "Cancel evening out first");
            }
            let store = shared.calibration.clone();
            match tokio::task::spawn_blocking(move || store.save(Calibration::default())).await {
                Ok(Ok(())) => {
                    crate::boosts::follow(&shared).await;
                }
                Ok(Err(e)) => return failure(StatusCode::CONFLICT, &e),
                Err(_) => return failure(StatusCode::INTERNAL_SERVER_ERROR, "Reset failed"),
            }
        }
    }
    (
        [(header::CACHE_CONTROL, "no-store")],
        Json(shared.calibration.state(shared.levels.current().mono)),
    )
        .into_response()
}

#[cfg(test)]
mod tests {
    use super::*;
    fn measured(lufs: &[(&str, f32)]) -> Calibration {
        Calibration {
            measured: lufs
                .iter()
                .map(|(k, v)| {
                    (
                        (*k).to_string(),
                        Measured {
                            name: (*k).into(),
                            content: "c".into(),
                            lufs: *v,
                        },
                    )
                })
                .collect(),
        }
    }
    #[test]
    fn playback_and_levels_exclude_old_reference_and_other_output_measurements() {
        let store = Store::load(PathBuf::new());
        let mut data = measured(&[("old", -2.0), ("stereo", -8.0), ("mono", -20.0)]);
        data.measured.get_mut("mono").unwrap().content = measurement_content("a", true);
        data.measured.get_mut("stereo").unwrap().content = measurement_content("a", false);
        *store.value.lock().unwrap() = data;
        for (mono, key, expected) in [(true, "mono", -20.0), (false, "stereo", -8.0)] {
            let state = store.state(mono);
            assert_eq!(state.target_lufs, Some(expected));
            assert_eq!(state.entries.len(), 1);
            assert_eq!(state.entries[0].key, key);
            assert_eq!(store.for_output(mono).offset("old"), None);
        }
        assert_eq!(store.current().measured.len(), 3);
    }

    #[test]
    fn a_run_that_cannot_start_audio_names_the_buffer() {
        let output = oxidal_audio::AudioProbe {
            endpoint: "hw:CARD=Audio,DEV=0".into(),
            direction: oxidal_audio::Direction::Playback,
            sample_rate: 48_000,
            channels: 2,
            format: oxidal_audio::SampleFormat::S24Packed,
            period_frames: 48,
            periods: 2,
        };
        let message = stopped_after_failures(&output);
        assert!(message.contains("4 presets in a row"), "{message}");
        assert!(message.contains("48 × 2, 2.0 ms"), "{message}");
    }

    #[test]
    fn offsets_use_the_median_when_every_sound_can_reach_it() {
        let c = measured(&[("clean", -26.0), ("crunch", -20.0), ("heavy", -14.0)]);
        assert_eq!(c.target(), Some(-20.0));
        assert_eq!(c.offset("clean"), Some(6.0));
        assert_eq!(c.offset("crunch"), Some(0.0));
        assert_eq!(c.offset("heavy"), Some(-6.0));
        assert_eq!(c.offset("unknown"), None);
        assert_eq!(c.total(&["heavy".into(), "missing".into()]), -6.0);
        let even = measured(&[("a", -30.0), ("b", -20.0)]);
        assert_eq!(even.target(), Some(-25.0));
        // A wild outlier moves the target down and uses the full bounded host
        // correction rather than claiming that the median was reached.
        let wild = measured(&[("quiet", -60.0), ("a", -20.0), ("b", -20.0)]);
        assert_eq!(wild.target(), Some(-36.0));
        assert_eq!(wild.offset("quiet"), Some(MAX_OFFSET_DB));
        assert_eq!(wild.offset("a"), Some(-16.0));
        assert_eq!(Calibration::default().target(), None);
        assert!(c.offset("crunch").unwrap().is_sign_positive());
    }

    #[test]
    fn reachable_target_evens_a_wide_library_inside_the_host_range() {
        let c = measured(&[
            ("broken-radio", -46.5),
            ("median", -17.9),
            ("studio-glass", -8.6),
        ]);
        assert_eq!(c.target(), Some(-22.5));
        for key in ["broken-radio", "median", "studio-glass"] {
            let corrected = c.measured[key].lufs + c.offset(key).unwrap();
            assert!((corrected + 22.5).abs() <= 0.25, "{key}: {corrected}");
        }
    }

    #[test]
    fn reference_revision_invalidates_personalized_measurements() {
        assert_eq!(
            measurement_content("preset-revision", false),
            "oxidal-factory-riff-v2:stereo:preset-revision"
        );
    }

    #[test]
    fn coverage_distinguishes_current_stale_and_unmeasured_items() {
        let mut calibration = measured(&[("current", -20.0), ("stale", -21.0)]);
        calibration.measured.get_mut("current").unwrap().content = measurement_content("c", false);
        let item = |key: &str, content: &str| Item {
            key: key.into(),
            name: key.into(),
            content: content.into(),
            target: Target::Tone3000 {
                id: key.into(),
                owned: false,
            },
        };
        assert_eq!(
            coverage_for(
                &calibration,
                &[
                    item("current", "c"),
                    item("stale", "changed"),
                    item("new", "new"),
                ],
                false,
            ),
            CalibrationCoverage {
                total: 3,
                measured: 1,
                stale: 1,
                unmeasured: 1,
            }
        );
    }
    #[test]
    fn scene_correction_replaces_an_older_whole_preset_correction() {
        let c = measured(&[("preset", -15.0), ("preset#scene", -25.0), ("other", -20.0)]);
        assert_eq!(c.total(&["preset".into(), "preset#scene".into()]), 5.0);
        assert_eq!(c.total(&["preset".into(), "unknown".into()]), -5.0);
        assert_ne!(
            measurement_content("same", true),
            measurement_content("same", false)
        );
    }
}
