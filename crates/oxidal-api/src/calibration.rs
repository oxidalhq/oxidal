// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Background reference rendering measures saved presets without changing live playback.
mod bank;
pub(crate) mod performance;
pub(crate) mod survey;
use crate::{Shared, failure};
use axum::{
    Json,
    extract::{State, rejection::JsonRejection},
    http::{StatusCode, header},
    response::{IntoResponse, Response},
};
use oxidal_engine::measurement::{
    Request, Target,
    paths::{PathReading, Paths},
};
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

/// One whole reference phrase is measured, after the host's settling second.
const MEASURE_SECONDS: f32 = 8.0;
/// The host's complete correction range, used for turning a sound down.
const MAX_OFFSET_DB: f32 = oxidal_audio::tools::HostLevels::OFFSET_RANGE.1;
/// Even out never turns a sound up by more than this. A sound that reads far
/// too quiet usually did not react to the phrase; a larger boost would be
/// dangerous the moment it is played for real.
const MAX_BOOST_DB: f32 = 12.0;
/// Leave transient headroom after the reference phrase. @see docs/audio.md
pub const TARGET_LUFS: f32 = -25.0;
const LEAD_LIFT: f32 = 1.5;
/// The Oxidal input level: the peak of the reference phrase, and the level a
/// guitar profile's trim brings a hard strum to. It must not depend on one
/// unit's guitar.
pub const INPUT_LEVEL_PEAK_DB: f32 = -18.0;
/// Changing the reference invalidates cached measurements without changing the file schema.
const FACTORY_REFERENCE_REVISION: &str = "oxidal-factory-phrase-v3";

fn measurement_content(content: &str, mono: bool) -> String {
    let mode = if mono { "mono" } else { "stereo" };
    format!("{FACTORY_REFERENCE_REVISION}:{mode}:{content}")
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
fn correction(target: f32, lufs: f32) -> f32 {
    (((target - lufs) * 2.0).round() / 2.0 + 0.0).clamp(-MAX_OFFSET_DB, MAX_BOOST_DB)
}
impl Calibration {
    /// The loudness every preset is evened out to, once anything is measured.
    /// See `docs/audio.md` for the user-visible calibration policy.
    pub fn target(&self) -> Option<f32> {
        (!self.measured.is_empty()).then_some(TARGET_LUFS)
    }
    pub(crate) fn for_output(mut self, mono: bool) -> Self {
        let prefix = measurement_content("", mono);
        self.measured.retain(|_, m| m.content.starts_with(&prefix));
        self
    }
    pub fn offset(&self, key: &str) -> Option<f32> {
        let m = self.measured.get(key)?;
        Some(correction(self.scene_target(key, m), m.lufs))
    }
    // Existing factory measurements store the scene label in the display name.
    // Never infer a role for a standalone capture or an unrelated preset.
    fn scene_target(&self, key: &str, m: &Measured) -> f32 {
        // A saved opening without a selected scene has the bare preset key.
        // It must follow the same accompaniment target as its scenes.
        let (preset, scene) = key
            .split_once('#')
            .map_or((key, false), |(id, _)| (id, true));
        if !preset.starts_with("scenes:") || !m.name.starts_with("Oxidal · ") {
            return TARGET_LUFS;
        }
        let lead = |v: &Measured| {
            v.name.starts_with("Oxidal · ")
                && (v.name.ends_with(" · Lead") || v.name.ends_with(" · Solo"))
        };
        let prefix = format!("{preset}#");
        // Lower the accompaniment if a lead is already at the gain ceiling.
        // Ignore obsolete revisions and never pull the rig down by more than 9 LU.
        let base = self
            .measured
            .range(prefix.clone()..)
            .take_while(|(k, _)| k.starts_with(&prefix))
            .filter(|(_, v)| {
                v.content.trim_end_matches(WAH_VERSION) == m.content.trim_end_matches(WAH_VERSION)
                    && lead(v)
            })
            .map(|(_, v)| v.lufs + MAX_BOOST_DB - LEAD_LIFT)
            .fold(TARGET_LUFS, f32::min)
            .max(TARGET_LUFS - 9.0);
        base + if scene && lead(m) { LEAD_LIFT } else { 0.0 }
    }
    /// Offsets for what is playing: the TONE3000 preset, or the sounding scene.
    pub fn total(&self, playing: &[String], revision: Option<&str>) -> f32 {
        // A scene measurement already includes its complete preset signal.
        // Never add an older whole-preset correction a second time.
        playing
            .iter()
            .rev()
            .find_map(|key| {
                if let Some(revision) = revision {
                    if let Some(offset) = self.offset(&version_key(key, revision)) {
                        return Some(offset);
                    }
                    // Never inherit an offset from a different version of this rig.
                    let measured = self.measured.get(key)?;
                    if measured.content.split(':').nth(2) != Some(revision) {
                        return None;
                    }
                }
                self.offset(key)
            })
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
    /// Present only when this reading matches the current saved rig and output.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub verified_rig: Option<MeasuredRig>,
}
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct MeasuredRig {
    pub revision: String,
    pub scene: Option<String>,
    pub opening: bool,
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
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum CalibrationAction {
    /// Measure every preset and scene that is new or changed since last time.
    Run,
    /// Measure every preset and scene again.
    RunAll,
    /// Measure missing or stale readings for these saved bank revisions.
    RunBank(Vec<String>),
    /// Measure just this saved version, including every scene.
    RunPreset(oxidal_presets::LibraryReference),
    /// Stop the background measurement; live playback stays unchanged.
    Cancel,
    /// Forget every measurement: all presets play at their own level again.
    Reset,
}
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct CalibrationCommand {
    pub action: CalibrationAction,
}

#[derive(Debug)]
pub(crate) struct Store {
    path: PathBuf,
    value: Mutex<Calibration>,
    survey: Mutex<survey::Survey>,
    pub(super) yield_survey: tokio::sync::Notify,
    progress: Mutex<Progress>,
    playback: Mutex<Option<Calibration>>,
    pub(super) command: tokio::sync::Mutex<()>,
    cancel: AtomicBool,
}
impl Store {
    pub(crate) fn load(path: PathBuf) -> Self {
        let mut value = std::fs::read(&path)
            .ok()
            .filter(|bytes| bytes.len() <= 1 << 20)
            .and_then(|bytes| serde_json::from_slice::<Calibration>(&bytes).ok())
            .unwrap_or_default();
        // Old factory recipes were measured with attenuated nested captures.
        // Do not apply their large corrections to the repaired signal path.
        if let Some(root) = path.parent()
            && let Ok(items) = inventory(root)
        {
            for item in items
                .iter()
                .filter(|item| item.content.contains(":factory-gain-2"))
            {
                if value.measured.get(&item.key).is_some_and(|measured| {
                    ![false, true]
                        .into_iter()
                        .any(|mono| measured.content == measurement_content(&item.content, mono))
                }) {
                    value.measured.remove(&item.key);
                }
            }
        }
        let survey = std::fs::read(path.with_file_name("level-survey.json"))
            .ok()
            .and_then(|b| serde_json::from_slice(&b).ok())
            .unwrap_or_default();
        Self {
            path,
            value: Mutex::new(value),
            survey: Mutex::new(survey),
            yield_survey: tokio::sync::Notify::new(),
            progress: Mutex::new(Progress::default()),
            playback: Mutex::new(None),
            command: tokio::sync::Mutex::new(()),
            cancel: AtomicBool::new(false),
        }
    }
    pub(crate) fn current(&self) -> Calibration {
        self.value.lock().map(|v| v.clone()).unwrap_or_default()
    }
    pub(crate) fn for_playback(&self) -> Calibration {
        self.playback
            .lock()
            .ok()
            .and_then(|value| value.clone())
            .unwrap_or_else(|| self.current())
    }
    fn hold_playback(&self, hold: bool) {
        if let Ok(mut value) = self.playback.lock() {
            *value = hold.then(|| self.current());
        }
    }
    pub(super) fn progress(&self) -> Progress {
        self.progress.lock().map(|p| p.clone()).unwrap_or_default()
    }
    fn update(&self, change: impl FnOnce(&mut Progress)) {
        if let Ok(mut progress) = self.progress.lock() {
            change(&mut progress);
        }
    }
    /// Adds a backup's loudness measurements for presets that were not here.
    pub(crate) fn join(
        &self,
        other: &Self,
        here: &std::collections::BTreeSet<String>,
        apply: bool,
    ) -> Result<oxidal_presets::Joined, String> {
        let mut calibration = self.current();
        let joined =
            crate::boosts::join_new(&mut calibration.measured, &other.current().measured, here);
        if apply && joined.added > 0 {
            self.save(calibration)?;
        }
        Ok(joined)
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
    /// A factory sound saved exactly as Oxidal built it carries the loudness
    /// measured for each scene when the collection was made, so it plays at
    /// the target on first play without running Even out. The readings are
    /// tied to this revision: an edited copy is measured like any other sound.
    /// @see docs/factory-collection.md
    pub(crate) fn seed_factory(
        &self,
        manifest: &oxidal_presets::manifest::Manifest,
        revision: &str,
        mono: bool,
    ) -> Result<(), String> {
        let Some(author) = manifest.extensions.get("urn:oxidal:authoring") else {
            return Ok(());
        };
        if author.get("origin").and_then(|v| v.as_str()) != Some("oxidal_example") {
            return Ok(());
        }
        let Some(readings) = author.get("factory_loudness").and_then(|v| v.as_object()) else {
            return Ok(());
        };
        let scenes = manifest.scenes().ok().flatten();
        let plugins = manifest
            .oxidal
            .as_ref()
            .map(|host| host.lv2.as_slice())
            .unwrap_or_default();
        let current_wah = author.get("factory_wah_version").and_then(|n| n.as_u64()) == Some(2);
        let mut calibration = self.current();
        for (scene, reading) in readings.iter().take(64) {
            // Each reading is [stereo, mono] in LUFS.
            let Some(lufs) = reading
                .get(usize::from(mono))
                .and_then(|v| v.as_f64())
                .filter(|v| (-70.0..=10.0).contains(v))
            else {
                continue;
            };
            let (key, name, controls) = if scene.is_empty() {
                (
                    format!("scenes:{}", manifest.id),
                    manifest.name.clone(),
                    [].as_slice(),
                )
            } else {
                let Some(found) = scenes
                    .as_ref()
                    .and_then(|s| s.scenes.iter().find(|s| s.id == *scene))
                else {
                    continue;
                };
                (
                    crate::boosts::key_scene(&manifest.id, scene),
                    format!("{} · {}", manifest.name, found.name),
                    found.controls.as_slice(),
                )
            };
            let content = scene_content(revision, plugins, controls);
            if content != revision && !current_wah {
                continue;
            }
            calibration.measured.insert(
                key,
                Measured {
                    name,
                    content: measurement_content(&content, mono),
                    lufs: lufs as f32,
                },
            );
        }
        self.save(calibration)
    }
    fn state(&self, mono: bool, items: Option<Vec<Item>>) -> CalibrationState {
        let inventory = items.map(|rows| {
            rows.into_iter()
                .map(|item| (item.key.clone(), item))
                .collect::<BTreeMap<_, _>>()
        });
        let calibration = self.current().for_output(mono);
        let target = calibration.target();
        CalibrationState {
            target_lufs: target,
            entries: calibration
                .measured
                .iter()
                .filter(|(key, _)| {
                    inventory
                        .as_ref()
                        .is_none_or(|items| items.contains_key(*key))
                })
                .map(|(key, m)| CalibrationEntry {
                    verified_rig: inventory
                        .as_ref()
                        .and_then(|items| items.get(key))
                        .and_then(|item| item.verified_rig(m, mono)),
                    key: key.clone(),
                    name: m.name.clone(),
                    lufs: m.lufs,
                    offset_db: correction(calibration.scene_target(key, m), m.lufs),
                })
                .collect(),
            progress: self.progress(),
        }
    }
}

#[derive(Debug, Clone)]
struct Item {
    opening: bool,
    key: String,
    name: String,
    content: String,
    target: Target,
}

impl Item {
    fn verified_rig(&self, measured: &Measured, mono: bool) -> Option<MeasuredRig> {
        let Target::Scene { revision, scene } = &self.target else {
            return None;
        };
        (measured.content == measurement_content(&self.content, mono)).then(|| MeasuredRig {
            revision: revision.clone(),
            scene: scene.clone(),
            opening: self.opening,
        })
    }
}

// The new filter has a different frequency response. Only refresh readings
// where the wet signal is actually selected. @see docs/native-wah.md
const WAH_VERSION: &str = ":wah-2";
fn scene_content(
    content: &str,
    plugins: &[oxidal_presets::manifest::Lv2Instance],
    controls: &[oxidal_presets::manifest::SceneControl],
) -> String {
    let wet = plugins.iter().any(|fx| {
        matches!(
            fx.plugin_uri.as_str(),
            "urn:oxidal:plugin:wah#mono" | "urn:oxidal:plugin:wah#stereo"
        ) && controls
            .iter()
            .find(|c| c.node == fx.id && c.symbol == "mix")
            .map(|c| c.value)
            .or_else(|| fx.controls.get("mix").copied())
            .unwrap_or(100.0)
            > 0.0
    });
    if wet {
        format!("{content}{WAH_VERSION}")
    } else {
        content.into()
    }
}

// Manual boosts follow the preset ID. Automatic levels belong to the rendered version.
// @see docs/audio.md
fn version_key(key: &str, revision: &str) -> String {
    let (preset, suffix) = key.split_at(key.find('#').unwrap_or(key.len()));
    format!("{preset}@{revision}{suffix}")
}

fn separate_versions(items: &mut [Item]) {
    let mut seen = BTreeSet::new();
    let mut repeated = BTreeSet::new();
    for item in items.iter() {
        if matches!(item.target, Target::Scene { .. }) && !seen.insert(&item.key) {
            repeated.insert(item.key.clone());
        }
    }
    for item in items {
        if let Target::Scene { revision, .. } = &item.target
            && repeated.contains(&item.key)
        {
            item.key = version_key(&item.key, revision);
        }
    }
}

/// Every visible preset and scene, in library order.
fn inventory(root: &std::path::Path) -> Result<Vec<Item>, String> {
    use oxidal_presets::LibraryKind;
    let text = |e: oxidal_presets::Error| e.to_string();
    let mut items = Vec::new();
    let captures = crate::provider::voice::capture_ids(root);
    let catalog = oxidal_presets::CatalogStore::open(root.to_path_buf()).map_err(text)?;
    let library = catalog
        .view(crate::presets::catalog_items(root).map_err(text)?)
        .map_err(text)?;
    let included = |kind, id: &str| {
        library
            .items
            .iter()
            .any(|item| item.kind == kind && item.id == id && !item.archived && !item.superseded)
    };
    let originals = oxidal_presets::Store::new(root.to_path_buf())
        .list()
        .map_err(text)?
        .presets;
    for preset in
        crate::presets::visible_native(root, LibraryKind::Original, originals).map_err(text)?
    {
        if !included(LibraryKind::Original, &preset.sha256) {
            continue;
        }
        items.push(Item {
            opening: false,
            key: crate::boosts::key_tone3000(&preset.sha256, false),
            name: preset.name.clone(),
            content: preset.sha256.clone(),
            target: Target::Tone3000 {
                id: preset.sha256,
                owned: false,
            },
        });
    }
    for copy in oxidal_presets::OwnedStore::new(root.join("owned"))
        .list()
        .map_err(text)?
    {
        if captures.contains(&copy.id) || !included(LibraryKind::Owned, &copy.id) {
            continue;
        }
        items.push(Item {
            opening: false,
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
        if !included(LibraryKind::Rig, &revision) {
            continue;
        }
        let manifest = bundles.manifest(&revision).map_err(text)?;
        let content = if manifest.needs_factory_gain_repair() {
            format!("{revision}:factory-gain-2")
        } else {
            revision.clone()
        };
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
        let plugins = manifest
            .oxidal
            .as_ref()
            .map(|host| host.lv2.as_slice())
            .unwrap_or_default();
        let scenes = manifest.playback_scenes().map_err(text)?;
        // Some rigs open on their saved knob positions without selecting a
        // scene. Measure that state too, even when it resembles scene one.
        if scenes.as_ref().is_none_or(|s| s.initial_scene.is_none()) {
            items.push(Item {
                opening: true,
                key: format!("scenes:{}", manifest.id),
                name: preset.clone(),
                content: scene_content(&content, plugins, &[]),
                target: Target::Scene {
                    revision: revision.clone(),
                    scene: None,
                },
            });
        }
        let Some(scenes) = scenes else { continue };
        for scene in scenes.scenes {
            items.push(Item {
                opening: scenes.initial_scene.as_deref() == Some(scene.id.as_str()),
                key: crate::boosts::key_scene(&manifest.id, &scene.id),
                name: format!("{preset} · {}", scene.name),
                content: scene_content(&content, plugins, &scene.controls),
                target: Target::Scene {
                    revision: revision.clone(),
                    scene: Some(scene.id),
                },
            });
        }
    }
    separate_versions(&mut items);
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

/// A separate low-priority worker renders to memory, never the live audio device.
async fn measure(
    shared: &Shared,
    target: Target,
    stream: &oxidal_audio::StreamConfig,
) -> Result<f32, String> {
    measure_with_cancel(shared, target, stream, &shared.calibration.cancel).await
}
async fn measure_with_cancel(
    shared: &Shared,
    target: Target,
    stream: &oxidal_audio::StreamConfig,
    cancel: &AtomicBool,
) -> Result<f32, String> {
    let _library = shared.library_access.read().await;
    let executable = shared
        .config
        .rig_worker
        .as_ref()
        .ok_or("Background measurement worker unavailable")?;
    let request = Request {
        target,
        stream: stream.clone(),
        peak_db: INPUT_LEVEL_PEAK_DB,
        seconds: MEASURE_SECONDS,
    };
    render(executable, &shared.config.preset_dir, &request, cancel).await
}

async fn render(
    executable: &std::path::Path,
    root: &std::path::Path,
    request: &Request,
    cancel: &AtomicBool,
) -> Result<f32, String> {
    let reply = run_worker(
        executable,
        root,
        serde_json::to_vec(request).map_err(|e| e.to_string())?,
        cancel,
        "--measure-loudness",
    )
    .await?;
    serde_json::from_slice::<Result<f32, String>>(&reply)
        .map_err(|_| "Invalid measurement reply")?
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Comparison {
    session: String,
    revision: u64,
    source_revision: String,
}

/// Only a cursor comes from the browser. The audio owner supplies all the settings.
pub(super) async fn compare(
    State(shared): State<Arc<Shared>>,
    Json(cursor): Json<Comparison>,
) -> Response {
    render_cursor(shared, cursor, Job::Compare).await
}

/// Inspect a live mixed rig without changing its saved or sounding level.
/// @see docs/audio.md#even-out
pub(super) async fn preview(
    State(shared): State<Arc<Shared>>,
    Json(cursor): Json<Comparison>,
) -> Response {
    render_cursor(shared, cursor, Job::Loudness).await
}

/// The split whose paths to compare, in the rig that plays.
#[derive(Debug, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct PathsRequest {
    session: String,
    revision: u64,
    source_revision: String,
    /// The merge that joins the left sides of the paths.
    left: String,
    /// The merge that joins the right sides.
    right: String,
}

/// Compare the paths of a split where they join. It plays the reference phrase
/// in the background and changes nothing.
/// @see docs/interface.md
pub(super) async fn paths(
    State(shared): State<Arc<Shared>>,
    Json(request): Json<PathsRequest>,
) -> Response {
    let PathsRequest {
        session,
        revision,
        source_revision,
        left,
        right,
    } = request;
    let cursor = Comparison {
        session,
        revision,
        source_revision,
    };
    render_cursor(shared, cursor, Job::Paths { left, right }).await
}

enum Job {
    /// The saved and the edited sound, equally loud.
    Compare,
    /// The loudness of the edit.
    Loudness,
    /// Each path of one split.
    Paths { left: String, right: String },
}
async fn render_cursor(shared: Arc<Shared>, cursor: Comparison, job: Job) -> Response {
    if let Some(reason) = shared.protect.refuse(false) {
        return crate::protect::locked(reason).into_response();
    }
    shared.calibration.yield_survey.notify_waiters();
    let Ok(_command) = tokio::time::timeout(
        Duration::from_millis(500),
        shared.calibration.command.lock(),
    )
    .await
    else {
        return failure(StatusCode::CONFLICT, "Another measurement is active");
    };
    if shared.calibration.progress().running {
        return failure(StatusCode::CONFLICT, "Wait for Even out to finish");
    }
    let snapshot = shared.rig_playback.snapshot();
    let (Some(settings), Some(control), Some(worker)) = (
        snapshot.configured,
        snapshot.control,
        shared.config.rig_worker.as_ref(),
    ) else {
        return failure(StatusCode::CONFLICT, "Start a mixed rig first");
    };
    if snapshot.phase != oxidal_audio::lifecycle::AudioPhase::Running
        || control.session != cursor.session
        || control.revision != cursor.revision
        || control.source_revision != cursor.source_revision
        || settings.revision != cursor.source_revision
    {
        return failure(StatusCode::CONFLICT, "Rig changed. Try again.");
    }
    let request = Request {
        target: Target::Scene {
            revision: settings.revision,
            scene: control.scene.clone(),
        },
        stream: settings.stream,
        peak_db: INPUT_LEVEL_PEAK_DB,
        seconds: MEASURE_SECONDS,
    };
    let mode = match job {
        Job::Compare => "--compare-rig",
        Job::Loudness => "--measure-edit",
        Job::Paths { .. } => "--measure-paths",
    };
    let recall = control.recall();
    let bytes = match job {
        Job::Paths { left, right } => serde_json::to_vec(&Paths {
            request,
            recall,
            left,
            right,
        }),
        _ => serde_json::to_vec(&(request, recall)),
    };
    let Ok(bytes) = bytes else {
        return failure(StatusCode::INTERNAL_SERVER_ERROR, "Cannot read the edit");
    };
    let _library = shared.library_access.read().await;
    match run_worker(
        worker,
        &shared.config.preset_dir,
        bytes,
        &AtomicBool::new(false),
        mode,
    )
    .await
    {
        Ok(data) if mode != "--compare-rig" => {
            let latest = shared.rig_playback.snapshot();
            if latest.control.as_ref().is_none_or(|c| {
                c.session != cursor.session
                    || c.revision != cursor.revision
                    || c.source_revision != cursor.source_revision
            }) {
                return failure(
                    StatusCode::CONFLICT,
                    "The rig changed during measurement. Try again.",
                );
            }
            if mode == "--measure-paths" {
                return match serde_json::from_slice::<Result<Vec<PathReading>, String>>(&data) {
                    Ok(Ok(paths)) => Json(paths).into_response(),
                    _ => failure(
                        StatusCode::UNPROCESSABLE_ENTITY,
                        "Could not compare these paths. Check for silent paths or missing models.",
                    ),
                };
            }
            match serde_json::from_slice::<Result<f32, String>>(&data) {
                Ok(Ok(lufs)) if lufs.is_finite() && lufs > -70. => Json(lufs).into_response(),
                _ => failure(
                    StatusCode::UNPROCESSABLE_ENTITY,
                    "Could not measure this edit. Check for silent paths or missing models.",
                ),
            }
        }
        Ok(data) if data.len() > 4 && (data.len() - 4).is_multiple_of(8) => (
            [
                (header::CONTENT_TYPE, "application/octet-stream"),
                (header::CACHE_CONTROL, "no-store"),
            ],
            data,
        )
            .into_response(),
        _ => failure(
            StatusCode::UNPROCESSABLE_ENTITY,
            "Could not match the saved and edited sounds. Check for silent paths or missing models.",
        ),
    }
}

pub(super) async fn run_worker(
    executable: &std::path::Path,
    root: &std::path::Path,
    mut bytes: Vec<u8>,
    cancel: &AtomicBool,
    mode: &str,
) -> Result<Vec<u8>, String> {
    use std::process::Stdio;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    let limit = match mode {
        "--compare-rig" => 8 * 1024 * 1024,
        "--measure-performance" => 1024 * 1024,
        "--measure-paths" => 16 * 1024,
        // 23 seconds of stereo float32 at 192 kHz.
        "--listen" => 36 * 1024 * 1024,
        _ => 2048,
    };

    bytes.push(b'\n');
    let runtime = root.join("measurement-runtime");
    std::fs::create_dir_all(&runtime).map_err(|e| e.to_string())?;
    let runtime = std::fs::canonicalize(runtime).map_err(|e| e.to_string())?;
    let mut child = tokio::process::Command::new(executable)
        .arg(mode)
        .env("OXIDAL_QUALIFICATION_DATA", runtime)
        .env("OXIDAL_PRESET_DIR", root)
        .env("OXIDAL_BUNDLE_STORE", root.join("bundles"))
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true)
        .spawn()
        .map_err(|e| e.to_string())?;
    let mut input = child.stdin.take().ok_or("Measurement input unavailable")?;
    let mut output = child
        .stdout
        .take()
        .ok_or("Measurement output unavailable")?
        .take((limit + 1) as u64);
    let operation = async {
        input.write_all(&bytes).await.map_err(|e| e.to_string())?;
        drop(input);
        let mut reply = Vec::new();
        output
            .read_to_end(&mut reply)
            .await
            .map_err(|e| e.to_string())?;
        let status = child.wait().await.map_err(|e| e.to_string())?;
        if !status.success() || reply.len() > limit {
            return Err("Background measurement failed".into());
        }
        Ok(reply)
    };
    let result = tokio::select! {
        result = tokio::time::timeout(Duration::from_secs(120), operation) => result.unwrap_or_else(|_| Err("Background measurement timed out".into())),
        _ = async {
            while !cancel.load(Ordering::Acquire) {
                tokio::time::sleep(Duration::from_millis(50)).await;
            }
        } => Err("Cancelled".into()),
    };
    if child.id().is_some() {
        let _ = child.kill().await;
    }
    result
}
const FAILURES_IN_A_ROW: usize = 4;
fn stopped_after_failures() -> String {
    "Stopped after four background measurements failed. Check the listed presets; completed measurements are kept.".into()
}

fn matches_preset(target: &Target, preset: &oxidal_presets::LibraryReference) -> bool {
    use oxidal_presets::LibraryKind;
    match target {
        Target::Tone3000 { id, owned } => {
            *id == preset.id
                && preset.kind
                    == if *owned {
                        LibraryKind::Owned
                    } else {
                        LibraryKind::Original
                    }
        }
        Target::Scene { revision, .. } => preset.kind == LibraryKind::Rig && *revision == preset.id,
    }
}

async fn run(shared: Arc<Shared>, action: CalibrationAction) {
    let result = run_inner(&shared, action).await;
    shared.calibration.hold_playback(false);
    shared.calibration.update(|p| {
        p.running = false;
        p.current = None;
        if let Err(e) = result {
            p.error = Some(e);
        }
    });
    // Apply the updated correction only after the background run finishes.
    crate::boosts::follow(&shared).await;
}
fn select_bank(
    items: &mut Vec<Item>,
    requested: &[String],
    members: &[String],
) -> Result<(), String> {
    let wanted: BTreeSet<_> = requested.iter().collect();
    let available: BTreeSet<_> = members.iter().collect();
    if wanted.is_empty() || !wanted.is_subset(&available) {
        return Err("The bank changed. Review the rigs before evening out.".into());
    }
    items.retain(
        |item| matches!(&item.target,Target::Scene{revision,..} if wanted.contains(revision)),
    );
    let found: BTreeSet<_> = items
        .iter()
        .filter_map(|item| match &item.target {
            Target::Scene { revision, .. } => Some(revision),
            _ => None,
        })
        .collect();
    if found != wanted {
        return Err("A bank rig is unavailable. Check the saved presets.".into());
    }
    Ok(())
}

async fn run_inner(shared: &Shared, action: CalibrationAction) -> Result<(), String> {
    let native = shared.playback.snapshot();
    let rig = shared.rig_playback.snapshot();
    let mut stream = rig
        .configured
        .as_ref()
        .map(|c| c.stream.clone())
        .or_else(|| native.configured.as_ref().map(|c| c.stream.clone()))
        .ok_or("Choose the input, output and buffer in Settings → Audio first")?;
    stream.levels = shared.levels.current();
    let root = shared.config.preset_dir.clone();
    let bank = match &action {
        CalibrationAction::RunBank(ids) => Some(ids.clone()),
        _ => None,
    };
    let items = tokio::task::spawn_blocking(move || {
        let mut items = inventory(&root)?;
        // Resolve versioned keys against the entire library before filtering.
        if let Some(ids) = bank {
            let members = oxidal_presets::CatalogStore::open(root)
                .and_then(|catalog| catalog.keep_ready())
                .map_err(|e| e.to_string())?;
            select_bank(&mut items, &ids, &members.revisions)?;
        }
        Ok::<_, String>(items)
    })
    .await
    .map_err(|_| "Preset inventory failed")??;
    // Both playback owners replace stored stream levels with current unit levels.
    // A stopped owner may still carry an older channel mode in its configuration.
    let mono = stream.levels.mono;
    let selected = match &action {
        CalibrationAction::RunPreset(reference) => Some(reference),
        _ => None,
    };
    if selected.is_some_and(|reference| {
        !items
            .iter()
            .any(|item| matches_preset(&item.target, reference))
    }) {
        return Err("Save this preset in the Library before evening it out".into());
    }
    let visible: BTreeSet<&str> = items.iter().map(|item| item.key.as_str()).collect();
    let mut cached = shared.calibration.current();
    let cached_len = cached.measured.len();
    cached
        .measured
        .retain(|key, _| visible.contains(key.as_str()));
    if matches!(action, CalibrationAction::Run | CalibrationAction::RunAll)
        && cached.measured.len() != cached_len
    {
        let store = shared.calibration.clone();
        let retained = cached.clone();
        tokio::task::spawn_blocking(move || store.save(retained))
            .await
            .map_err(|_| "Calibration cleanup failed")??;
    }
    let mut todo: Vec<Item> = items
        .into_iter()
        .filter(|item| {
            if let Some(reference) = selected {
                return matches_preset(&item.target, reference);
            }
            matches!(action, CalibrationAction::RunAll)
                || cached
                    .measured
                    .get(&item.key)
                    .is_none_or(|m| m.content != measurement_content(&item.content, mono))
        })
        .collect();
    // Missing linked files must not starve the local rigs on each retry.
    todo.sort_by_key(|item| matches!(item.target, Target::Tone3000 { .. }));
    shared.calibration.update(|p| p.total = todo.len());
    if todo.is_empty() {
        return Ok(());
    }
    let mut outcome = Ok(());
    let mut in_a_row = 0;
    for item in todo {
        if outcome.is_err() {
            break;
        }
        if shared.calibration.cancel.load(Ordering::Acquire) {
            outcome = Err("Cancelled".to_string());
            break;
        }
        shared
            .calibration
            .update(|p| p.current = Some(item.name.clone()));
        let measured = measure(shared, item.target.clone(), &stream).await;
        if shared.calibration.cancel.load(Ordering::Acquire) {
            outcome = Err("Cancelled".into());
            break;
        }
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
                if let Err(e) = tokio::task::spawn_blocking(move || store.save(next))
                    .await
                    .map_err(|_| "Could not save the measured level")?
                {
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
            outcome = Err(stopped_after_failures());
            break;
        }
    }
    outcome
}

/// Show measurements for the current inventory while retaining stored history.
/// The target and offsets remain those actually applied to playback.
async fn visible_state(shared: &Shared) -> CalibrationState {
    let root = shared.config.preset_dir.clone();
    let items = tokio::task::spawn_blocking(move || inventory(&root))
        .await
        .ok()
        .and_then(Result::ok);
    shared
        .calibration
        .state(shared.levels.current().mono, items)
}

pub(super) async fn state(State(shared): State<Arc<Shared>>) -> Response {
    (
        [(header::CACHE_CONTROL, "no-store")],
        Json(visible_state(&shared).await),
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
    if let Some(reason) = shared.protect.refuse(false) {
        return crate::protect::locked(reason).into_response();
    }
    let Ok(Json(command)) = body else {
        return failure(StatusCode::BAD_REQUEST, "Invalid calibration command");
    };
    shared.calibration.yield_survey.notify_waiters();
    let _command = shared.calibration.command.lock().await;
    let running = shared.calibration.progress().running;
    match command.action {
        CalibrationAction::Run
        | CalibrationAction::RunAll
        | CalibrationAction::RunBank(_)
        | CalibrationAction::RunPreset(_) => {
            if running {
                return failure(StatusCode::CONFLICT, "Already evening out");
            }
            shared.calibration.hold_playback(true);
            shared.calibration.cancel.store(false, Ordering::Release);
            shared.calibration.update(|p| {
                *p = Progress {
                    running: true,
                    ..Progress::default()
                }
            });
            tokio::spawn(run(shared.clone(), command.action));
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
        Json(visible_state(&shared).await),
    )
        .into_response()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn one_preset_matches_exact_version_and_source() {
        let command: CalibrationCommand =
            serde_json::from_str(r#"{"action":{"run_preset":{"kind":"rig","id":"one"}}}"#).unwrap();
        let CalibrationAction::RunPreset(mut preset) = command.action else {
            panic!()
        };
        for scene in [None, Some("lead".to_string())] {
            assert!(matches_preset(
                &Target::Scene {
                    revision: "one".into(),
                    scene
                },
                &preset
            ));
        }
        assert!(!matches_preset(
            &Target::Scene {
                revision: "two".into(),
                scene: None
            },
            &preset
        ));
        let native = Target::Tone3000 {
            id: "one".into(),
            owned: false,
        };
        assert!(!matches_preset(&native, &preset));
        preset.kind = oxidal_presets::LibraryKind::Original;
        assert!(matches_preset(&native, &preset));
        assert!(!matches_preset(
            &Target::Tone3000 {
                id: "one".into(),
                owned: true
            },
            &preset
        ));
    }

    #[test]
    fn inventory_excludes_superseded_and_working_copies() {
        use oxidal_presets::{CatalogStore, LibraryKind, OwnedStore};
        let root = std::env::temp_dir().join(format!(
            "oxidal-calibration-inventory-{}",
            std::process::id()
        ));
        let owned = OwnedStore::new(root.join("owned"));
        let fixture =
            include_bytes!("../../oxidal-presets/tests/fixtures/authored-current.t3kpreset");
        let copy = |digit: u8| {
            let mut bytes = fixture.to_vec();
            let needle = b"oxidal-native-framing-fixture";
            for index in 0..bytes.len() - needle.len() {
                if &bytes[index..index + needle.len()] == needle {
                    bytes[index + needle.len() - 1] = digit;
                }
            }
            owned.save_created(&bytes).unwrap()
        };
        let old = copy(b'1');
        let current = copy(b'2');
        let working = copy(b'3');
        let mut catalog = CatalogStore::open(root.clone()).unwrap();
        catalog
            .supersede(LibraryKind::Owned, &old.id, &current.id)
            .unwrap();
        catalog
            .mark_working(LibraryKind::Owned, &working.id, &current.id)
            .unwrap();
        let items = inventory(&root).unwrap();
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].key, crate::boosts::key_tone3000(&current.id, true));
        std::fs::write(
            root.join("voice-captures.json"),
            format!(r#"{{"1:2":"{}"}}"#, current.id),
        )
        .unwrap();
        assert!(inventory(&root).unwrap().is_empty());
        assert!(owned.read(&current.id).is_ok());
        let store = Store::load(root.join("calibration.json"));
        store
            .save(Calibration {
                measured: [(
                    crate::boosts::key_tone3000(&current.id, true),
                    Measured {
                        name: "Capture".into(),
                        content: measurement_content(&current.id, false),
                        lufs: -20.0,
                    },
                )]
                .into_iter()
                .collect(),
            })
            .unwrap();
        let visible = store.state(false, None);
        assert_eq!(visible.entries.len(), 1);
        let visible = store.state(false, Some(inventory(&root).unwrap()));
        assert!(visible.entries.is_empty());
        assert_eq!(store.current().measured.len(), 1);
        std::fs::remove_dir_all(root).unwrap();
    }
    #[cfg(unix)]
    #[tokio::test]
    async fn background_reply_and_cancellation_reap_the_worker() {
        use std::os::unix::fs::PermissionsExt;
        let root =
            std::env::temp_dir().join(format!("oxidal-measure-process-{}", std::process::id()));
        std::fs::create_dir_all(&root).unwrap();
        let executable = root.join("worker");
        let probe = |direction| oxidal_audio::AudioProbe {
            endpoint: "unavailable".into(),
            direction,
            sample_rate: 48000,
            channels: 2,
            format: oxidal_audio::SampleFormat::Float,
            period_frames: 256,
            periods: 3,
        };
        let request = Request {
            target: Target::Tone3000 {
                id: "test".into(),
                owned: false,
            },
            peak_db: -18.0,
            seconds: 4.0,
            stream: oxidal_audio::StreamConfig {
                hear_yourself: false,
                levels: Default::default(),
                input: probe(oxidal_audio::Direction::Capture),
                output: probe(oxidal_audio::Direction::Playback),
                input_map: [0, 1],
                output_map: [0, 1],
                venue: None,
            },
        };
        std::fs::write(
            &executable,
            "#!/bin/sh\nread request\nprintf '{\"Ok\":-24.5}'\n",
        )
        .unwrap();
        std::fs::set_permissions(&executable, std::fs::Permissions::from_mode(0o700)).unwrap();
        let cancel = AtomicBool::new(false);
        assert_eq!(
            render(&executable, &root, &request, &cancel).await.unwrap(),
            -24.5
        );
        std::fs::write(
            &executable,
            "#!/bin/sh\necho $$ > \"$OXIDAL_PRESET_DIR/pid\"\nexec sleep 30\n",
        )
        .unwrap();
        let stop = async {
            while !root.join("pid").exists() {
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
            cancel.store(true, Ordering::Release);
        };
        let (result, ()) = tokio::time::timeout(Duration::from_secs(5), async {
            tokio::join!(render(&executable, &root, &request, &cancel), stop)
        })
        .await
        .unwrap();
        assert_eq!(result.unwrap_err(), "Cancelled");
        let pid = std::fs::read_to_string(root.join("pid")).unwrap();
        assert!(
            !std::process::Command::new("kill")
                .args(["-0", pid.trim()])
                .stderr(std::process::Stdio::null())
                .status()
                .unwrap()
                .success()
        );
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn playback_uses_previous_measurements_until_background_run_finishes() {
        let store = Store::load(std::env::temp_dir().join("oxidal-no-calibration-test.json"));
        let t = TARGET_LUFS;
        *store.value.lock().unwrap() = measured(&[("a", t - 3.0), ("b", t)]);
        store.hold_playback(true);
        *store.value.lock().unwrap() = measured(&[("a", t), ("b", t)]);
        assert_eq!(store.for_playback().offset("a"), Some(3.0));
        store.hold_playback(false);
        assert_eq!(store.for_playback().offset("a"), Some(0.0));
    }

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
    fn repeated_background_failures_explain_that_completed_results_are_kept() {
        let message = stopped_after_failures();
        assert!(message.contains("background measurements failed"));
        assert!(message.contains("completed measurements are kept"));
    }

    #[test]
    fn playback_and_levels_exclude_old_reference_and_other_output_measurements() {
        let store = Store::load(PathBuf::new());
        let mut data = measured(&[("old", -2.0), ("stereo", -8.0), ("mono", -20.0)]);
        data.measured.get_mut("mono").unwrap().content = measurement_content("a", true);
        data.measured.get_mut("stereo").unwrap().content = measurement_content("a", false);
        *store.value.lock().unwrap() = data;
        for (mono, key) in [(true, "mono"), (false, "stereo")] {
            let state = store.state(mono, None);
            assert_eq!(state.target_lufs, Some(TARGET_LUFS));
            assert_eq!(state.entries.len(), 1);
            assert_eq!(state.entries[0].key, key);
            assert_eq!(store.for_playback().for_output(mono).offset("old"), None);
        }
        assert_eq!(store.current().measured.len(), 3);
    }

    #[test]
    fn wah_remeasurement_respects_scene_mix_and_node() {
        use oxidal_presets::manifest::{Lv2Instance, SceneControl};
        let fx:Lv2Instance=serde_json::from_value(serde_json::json!({"id":"fx-1","pluginUri":"urn:oxidal:plugin:wah#stereo","controls":{"mix":0},"assets":[],"requiredFeatures":[]})).unwrap();
        let plugins = [fx];
        let mut controls = [SceneControl {
            node: "fx-2".into(),
            symbol: "mix".into(),
            value: 100.0,
        }];
        assert_eq!(scene_content("abc", &plugins, &controls), "abc");
        controls[0].node = "fx-1".into();
        assert_eq!(scene_content("abc", &plugins, &controls), "abc:wah-2");
        controls[0].value = 0.0;
        assert_eq!(scene_content("abc", &plugins, &controls), "abc");
    }
    #[test]
    fn factory_lead_keeps_its_lift_when_boost_is_capped() {
        let mut c = measured(&[
            ("scenes:a#1", -21.25),
            ("scenes:a#2", -44.26),
            ("scenes:ab#1", -18.0),
            ("tone3000:original:lead", -18.0),
        ]);
        for (k, m) in &mut c.measured {
            m.name = format!(
                "Oxidal · Example · {}",
                if k.ends_with("#1") { "Rhythm" } else { "Lead" }
            );
        }
        let level = |key: &str| c.measured[key].lufs + c.offset(key).unwrap();
        assert!((level("scenes:a#2") - level("scenes:a#1") - LEAD_LIFT).abs() <= 0.25);
        assert_eq!(level("scenes:ab#1"), TARGET_LUFS);
        assert_eq!(level("tone3000:original:lead"), TARGET_LUFS);
        assert_eq!(c.offset("scenes:a#2"), Some(MAX_BOOST_DB));
        c.measured.get_mut("scenes:a#2").unwrap().content = "obsolete".into();
        assert_eq!(c.offset("scenes:a#1"), Some(-4.0));
    }
    #[test]
    fn unselected_factory_opening_matches_its_first_scene_and_respects_revision() {
        let mut c = measured(&[
            ("scenes:a@v1", -21.251896),
            ("scenes:a@v1#sub", -21.251896),
            ("scenes:a@v1#lead", -44.26474),
            ("scenes:a@v2", -21.251896),
        ]);
        for (key, m) in &mut c.measured {
            m.name = if key.ends_with("#lead") {
                "Oxidal · Example · Lead"
            } else {
                "Oxidal · Example"
            }
            .into();
        }
        let opening = ["scenes:a".to_string()];
        let selected = ["scenes:a".to_string(), "scenes:a#sub".to_string()];
        assert_eq!(c.total(&opening, Some("v1")), -12.5);
        assert_eq!(
            c.total(&opening, Some("v1")),
            c.total(&selected, Some("v1"))
        );
        assert_eq!(c.total(&opening, Some("v2")), -3.5);
        c.measured.get_mut("scenes:a@v1").unwrap().name = "My version".into();
        assert_eq!(c.total(&opening, Some("v1")), -3.5);
    }
    #[test]
    fn every_sound_is_evened_out_to_the_fixed_target() {
        let t = TARGET_LUFS;
        let c = measured(&[("clean", t - 6.0), ("crunch", t), ("heavy", t + 6.0)]);
        assert_eq!(c.target(), Some(t));
        assert_eq!(c.offset("clean"), Some(6.0));
        assert_eq!(c.offset("crunch"), Some(0.0));
        assert_eq!(c.offset("heavy"), Some(-6.0));
        assert_eq!(c.offset("unknown"), None);
        assert_eq!(c.total(&["heavy".into(), "missing".into()], None), -6.0);
        // Adding or removing sounds never moves the others.
        let more = measured(&[("clean", t - 6.0), ("far", t + 20.0), ("further", t + 22.0)]);
        assert_eq!(more.offset("clean"), Some(6.0));
        assert_eq!(more.offset("further"), Some(-22.0));
        assert_eq!(Calibration::default().target(), None);
        assert!(c.offset("crunch").unwrap().is_sign_positive());
    }

    /// A sound that hardly reacted to the phrase reads very quiet. Turning it
    /// up by all of that would be far too loud once it is played for real.
    #[test]
    fn a_very_quiet_reading_is_turned_up_by_a_bounded_amount() {
        let c = measured(&[("pad", TARGET_LUFS - 30.0), ("loud", TARGET_LUFS + 40.0)]);
        assert_eq!(c.offset("pad"), Some(MAX_BOOST_DB));
        assert_eq!(c.offset("loud"), Some(-MAX_OFFSET_DB));
    }

    /// A factory sound saved as built brings its measured loudness, for the
    /// unit's channel mode, and plays at the target without a run.
    #[test]
    fn a_factory_sound_arrives_with_its_measured_loudness() {
        let manifest = |authoring: serde_json::Value| {
            oxidal_presets::manifest::Manifest::parse(
                &serde_json::to_vec(&serde_json::json!({
                    "format":"oxidal.preset","formatVersion":1,
                    "id":"00000000-0000-4000-8000-0000000000aa","name":"Oxidal · Seeded",
                    "tone3000":{"instances":[]},"resources":[],"requiredExtensions":[],
                    "extensions":{"urn:oxidal:authoring": authoring},
                    "oxidal":{"graph":{"nodes":[
                        {"id":"in","kind":"input","audioInputs":0,"audioOutputs":2},
                        {"id":"out","kind":"output","audioInputs":2,"audioOutputs":0}],
                        "edges":[
                            {"from":{"node":"in","port":0},"to":{"node":"out","port":0}},
                            {"from":{"node":"in","port":1},"to":{"node":"out","port":1}}]},
                        "lv2":[],"recall":{"tails":"cut"}}
                }))
                .unwrap(),
            )
            .unwrap()
        };
        let path = std::env::temp_dir().join(format!(
            "oxidal-calibration-seed-{}.json",
            std::process::id()
        ));
        let store = Store::load(path.clone());
        let key = "scenes:00000000-0000-4000-8000-0000000000aa";
        let factory = manifest(serde_json::json!({
            "origin":"oxidal_example","factory_loudness":{"":[-21.0,-23.5]}
        }));
        store.seed_factory(&factory, "revision-1", true).unwrap();
        let seeded = store.current();
        assert_eq!(seeded.measured[key].lufs, -23.5);
        assert_eq!(
            seeded.measured[key].content,
            measurement_content("revision-1", true)
        );
        assert_eq!(seeded.offset(key), Some(TARGET_LUFS + 23.5));
        let mut wet = factory.clone();
        wet.oxidal.as_mut().unwrap().lv2.push(
            serde_json::from_value(serde_json::json!({
                "id":"wah","pluginUri":"urn:oxidal:plugin:wah#stereo",
                "controls":{"mix":100},"assets":[],"requiredFeatures":[]
            }))
            .unwrap(),
        );
        store.seed_factory(&wet, "revision-2", true).unwrap();
        assert_eq!(store.current().measured, seeded.measured);
        wet.extensions
            .get_mut("urn:oxidal:authoring")
            .unwrap()
            .insert("factory_wah_version".into(), 2.into());
        store.seed_factory(&wet, "revision-2", true).unwrap();
        assert_eq!(
            store.current().measured[key].content,
            measurement_content("revision-2:wah-2", true)
        );
        // Someone else's preset cannot claim a loudness.
        let other = Store::load(path.with_extension("other"));
        let mine = manifest(serde_json::json!({"factory_loudness":{"":[-21.0,-23.5]}}));
        other.seed_factory(&mine, "revision-1", false).unwrap();
        assert!(other.current().measured.is_empty());
        let _ = std::fs::remove_file(path);
    }

    #[test]
    fn reference_revision_invalidates_personalized_measurements() {
        assert_eq!(
            measurement_content("preset-revision", false),
            "oxidal-factory-phrase-v3:stereo:preset-revision"
        );
    }

    #[test]
    fn two_saved_versions_can_share_a_boost_but_have_distinct_levels() {
        let key = "scenes:shared#lead";
        let mut items = ["first", "second"].map(|revision| Item {
            opening: false,
            key: key.into(),
            name: "Same".into(),
            content: revision.into(),
            target: Target::Scene {
                revision: revision.into(),
                scene: Some("lead".into()),
            },
        });
        separate_versions(&mut items);
        assert_ne!(items[0].key, items[1].key);
        let c = measured(&[(&items[0].key, -20.0), (&items[1].key, -30.0)]);
        let keys = [key.to_string()];
        assert_eq!(c.total(&keys, Some("first")), -5.0);
        assert_eq!(c.total(&keys, Some("second")), 5.0);
        assert_eq!(c.total(&keys, Some("other")), 0.0);
        let mut previous = measured(&[(key, -20.0)]);
        previous.measured.get_mut(key).unwrap().content = measurement_content("first:wah-2", true);
        assert_eq!(previous.total(&keys, Some("second")), 0.0);
        assert_eq!(previous.total(&keys, Some("first")), -5.0);
    }

    #[test]
    fn bank_preview_requires_exact_scene_content_and_output() {
        let item = Item {
            key: "scenes:rig#solo".into(),
            opening: true,
            name: "Rig · Solo".into(),
            content: "version:wah-2".into(),
            target: Target::Scene {
                revision: "version".into(),
                scene: Some("solo".into()),
            },
        };
        let mut reading = Measured {
            name: item.name.clone(),
            content: measurement_content("version", false),
            lufs: -26.0,
        };
        assert!(item.verified_rig(&reading, false).is_none());
        reading.content = measurement_content("version:wah-2", false);
        assert!(item.verified_rig(&reading, true).is_none());
        let verified = item.verified_rig(&reading, false).unwrap();
        assert_eq!(verified.revision, "version");
        assert_eq!(verified.scene.as_deref(), Some("solo"));
        assert!(verified.opening);
    }

    #[test]
    fn coverage_distinguishes_current_stale_and_unmeasured_items() {
        let mut calibration = measured(&[("current", -20.0), ("stale", -21.0)]);
        calibration.measured.get_mut("current").unwrap().content = measurement_content("c", false);
        let item = |key: &str, content: &str| Item {
            opening: false,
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
        let t = TARGET_LUFS;
        let c = measured(&[("preset", t + 5.0), ("preset#scene", t - 5.0), ("other", t)]);
        assert_eq!(
            c.total(&["preset".into(), "preset#scene".into()], None),
            5.0
        );
        assert_eq!(c.total(&["preset".into(), "unknown".into()], None), -5.0);
        assert_ne!(
            measurement_content("same", true),
            measurement_content("same", false)
        );
    }
}
