// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! One durable boot choice for all audio owners; confirmed recovery is separate.
use crate::{playback_recovery, rig_recovery};
use oxidal_audio::eq::BlockEqState;
use oxidal_audio::lifecycle::{LiveControl, ModelAssignment, StartAudio};
use oxidal_engine::protocol::{REQUEST_LIMIT, StartRig};
use oxidal_lv2::protocol::StartGraph;
use serde::{Deserialize, Serialize};
use std::{
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::Mutex,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Role {
    Native,
    Mixed,
    Effects,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub(crate) enum Choice {
    Native {
        settings: StartAudio,
        controls: Option<Vec<LiveControl>>,
        models: Vec<ModelAssignment>,
        #[serde(default)]
        eq: Option<Vec<BlockEqState>>,
    },
    Mixed {
        settings: StartRig,
        // Existing records without a scene keep the preset's initial scene.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        scene: Option<String>,
    },
    Effects {
        settings: StartGraph,
    },
}
impl Choice {
    fn role(&self) -> Role {
        match self {
            Self::Native { .. } => Role::Native,
            Self::Mixed { .. } => Role::Mixed,
            Self::Effects { .. } => Role::Effects,
        }
    }
    fn validate(&self) -> Result<(), String> {
        match self {
            Self::Native {
                settings,
                controls,
                models,
                eq,
            } => {
                if settings.draft {
                    return Err("Save and recall the new rig before enabling boot playback".into());
                }
                playback_recovery::Recovery::new(
                    settings.clone(),
                    controls.clone(),
                    models.clone(),
                    eq.clone(),
                )
                .validate()
            }
            Self::Mixed { settings, .. } => {
                rig_recovery::Recovery::new(settings.clone()).validate()
            }
            Self::Effects { settings } => {
                settings.validate()?;
                settings
                    .recall
                    .as_ref()
                    .ok_or("No confirmed effects session")?
                    .validate()
            }
        }
    }
}
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Record {
    schema: u32,
    choice: Choice,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    follow: Option<bool>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Legacy {
    schema: u32,
    settings: StartAudio,
}
fn read(path: &Path) -> Result<Option<Choice>, String> {
    let file = match std::fs::File::open(path) {
        Ok(f) => f,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(format!("Cannot read boot audio configuration: {e}")),
    };
    let mut bytes = Vec::new();
    file.take((REQUEST_LIMIT + 1) as u64)
        .read_to_end(&mut bytes)
        .map_err(|e| e.to_string())?;
    if bytes.len() >= REQUEST_LIMIT {
        return Err("Boot audio configuration exceeds byte limit".into());
    }
    let value: serde_json::Value = serde_json::from_slice(&bytes)
        .map_err(|e| format!("Invalid boot audio configuration: {e}"))?;
    let choice = match value.get("schema").and_then(|v| v.as_u64()) {
        Some(1) => {
            let legacy: Legacy = serde_json::from_slice(&bytes).map_err(|e| e.to_string())?;
            debug_assert_eq!(legacy.schema, 1);
            Choice::Native {
                settings: legacy.settings,
                controls: None,
                eq: None,
                models: vec![],
            }
        }
        Some(2) => {
            serde_json::from_slice::<Record>(&bytes)
                .map_err(|e| e.to_string())?
                .choice
        }
        _ => return Err("Unsupported boot audio configuration".into()),
    };
    choice.validate()?;
    Ok(Some(choice))
}
fn follow_path(path: &Path) -> PathBuf {
    path.with_file_name("boot-follow.json")
}
fn write(path: &Path, choice: Option<&Choice>, follow: bool) -> Result<(), String> {
    // Validate before creating files or replacing the preceding boot choice.
    let bytes = choice
        .map(|choice| -> Result<Vec<u8>, String> {
            choice.validate()?;
            let bytes = serde_json::to_vec(&Record {
                schema: 2,
                choice: choice.clone(),
                follow: Some(follow),
            })
            .map_err(|e| e.to_string())?;
            if bytes.len() >= REQUEST_LIMIT {
                return Err("Boot audio configuration exceeds byte limit".into());
            }
            Ok(bytes)
        })
        .transpose()?;
    let parent = path
        .parent()
        .ok_or("Boot audio configuration has no directory")?;
    std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    if let Some(bytes) = bytes {
        let temporary = path.with_extension("tmp");
        let mut file = std::fs::File::create(&temporary).map_err(|e| e.to_string())?;
        file.write_all(&bytes)
            .and_then(|()| file.sync_all())
            .map_err(|e| e.to_string())?;
        std::fs::rename(&temporary, path).map_err(|e| e.to_string())?;
    } else {
        match std::fs::remove_file(path) {
            Ok(()) => (),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => (),
            Err(e) => return Err(e.to_string()),
        }
    }
    std::fs::File::open(parent)
        .and_then(|f| f.sync_all())
        .map_err(|e| e.to_string())
}

/// What starts when Oxidal starts (7.25). `Pinned` keeps the exact saved
/// session; `Follow` replaces it with each preset the player explicitly plays.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum StartupPolicy {
    Off,
    Follow,
    Pinned,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct StartupState {
    pub policy: StartupPolicy,
    /// The library entry that will start, when one is chosen.
    pub target: Option<oxidal_presets::LibraryReference>,
    pub error: Option<String>,
}
#[derive(Debug, Clone, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct StartupUpdate {
    pub follow: bool,
    #[serde(default)]
    pub capture: Option<StartupCapture>,
    #[serde(default)]
    pub expected: Option<StartupState>,
}
/// Session cursor of the saved sound reviewed in the browser.
/// @see docs/audio.md
#[derive(Debug, Clone, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct StartupCapture {
    pub owner: StartupOwner,
    pub session: String,
    pub revision: u64,
}
#[derive(Debug, Clone, Copy, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum StartupOwner {
    Native,
    Mixed,
    Effects,
}
fn read_follow(path: &Path) -> bool {
    std::fs::read(path)
        .ok()
        .and_then(|b| serde_json::from_slice::<Record>(&b).ok())
        .and_then(|r| r.follow)
        .unwrap_or_else(|| {
            std::fs::read(follow_path(path))
                .ok()
                .and_then(|b| serde_json::from_slice::<StartupUpdate>(&b).ok())
                .is_some_and(|f| f.follow)
        })
}

#[derive(Debug)]
pub(super) struct Policy {
    path: PathBuf,
    saver: crate::background_save::Saver<Choice>,
    choice: Mutex<Result<Option<Choice>, String>>,
    follow: std::sync::atomic::AtomicBool,
}
impl Policy {
    pub fn new(path: PathBuf) -> Self {
        let choice = Mutex::new(read(&path));
        let follow = read_follow(&path);
        let file = path.clone();
        Self {
            path,
            saver: crate::background_save::Saver::new(move |choice| {
                write(&file, Some(&choice), true)
            }),
            choice,
            follow: follow.into(),
        }
    }
    pub fn follows(&self) -> bool {
        self.follow.load(std::sync::atomic::Ordering::SeqCst)
    }
    /// Follow is stored beside the boot choice; it only matters while one is set.
    pub fn set_follow(&self, follow: bool) -> Result<(), String> {
        let mut current = self.choice.lock().map_err(|_| "Boot policy unavailable")?;
        let _ = self.saver.settle();
        if let Ok(Some(choice)) = &*current {
            let result = write(&self.path, Some(choice), follow);
            *current = read(&self.path);
            self.follow
                .store(read_follow(&self.path), std::sync::atomic::Ordering::SeqCst);
            return result;
        }
        let path = follow_path(&self.path);
        let bytes = serde_json::to_vec(&serde_json::json!({ "follow": follow }))
            .map_err(|e| e.to_string())?;
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        let temporary = path.with_extension("tmp");
        std::fs::write(&temporary, bytes).map_err(|e| e.to_string())?;
        std::fs::rename(&temporary, &path).map_err(|e| e.to_string())?;
        self.follow
            .store(follow, std::sync::atomic::Ordering::SeqCst);
        Ok(())
    }
    /// Publish the reviewed target and mode in one durable record.
    pub fn select(&self, choice: Choice, follow: bool) -> Result<(), String> {
        let mut current = self.choice.lock().map_err(|_| "Boot policy unavailable")?;
        let _ = self.saver.settle();
        let result = write(&self.path, Some(&choice), follow);
        *current = read(&self.path);
        self.follow
            .store(read_follow(&self.path), std::sync::atomic::Ordering::SeqCst);
        result
    }

    /// After an explicit, confirmed recall: Follow points startup at it.
    /// Never enables startup by itself and never picks a different sound.
    pub fn follow(&self, choice: Choice) -> Result<(), String> {
        let mut current = self.choice.lock().map_err(|_| "Boot policy unavailable")?;
        let _ = self.saver.settle();
        if !self.follows() || !matches!(&*current, Ok(Some(_))) {
            return Ok(());
        }
        let result = write(&self.path, Some(&choice), true);
        *current = read(&self.path);
        result
    }
    /// Follow for a change between ready sounds. The next one may come at any
    /// moment, so this does not wait for the card. It returns the reason an
    /// earlier save failed.
    pub fn follow_soon(&self, choice: Choice) -> Result<(), String> {
        let mut current = self.choice.lock().map_err(|_| "Boot policy unavailable")?;
        if !self.follows() || !matches!(&*current, Ok(Some(_))) {
            return Ok(());
        }
        choice.validate()?;
        let earlier = self.saver.finished().unwrap_or(Ok(()));
        *current = Ok(Some(choice.clone()));
        self.saver.put(choice);
        earlier
    }
    pub fn settle(&self) -> Result<(), String> {
        self.saver.settle()
    }
    pub fn startup(&self) -> StartupState {
        let snapshot = self.snapshot();
        let target = match &snapshot {
            Ok(Some(Choice::Mixed { settings, .. })) => Some(oxidal_presets::LibraryReference {
                kind: oxidal_presets::LibraryKind::Rig,
                id: settings.revision.clone(),
            }),
            Ok(Some(Choice::Native { settings, .. })) if !settings.draft => {
                Some(oxidal_presets::LibraryReference {
                    kind: if settings.owned {
                        oxidal_presets::LibraryKind::Owned
                    } else {
                        oxidal_presets::LibraryKind::Original
                    },
                    id: settings.preset_id.clone(),
                })
            }
            Ok(Some(Choice::Effects { settings })) => {
                settings
                    .library_id
                    .clone()
                    .map(|id| oxidal_presets::LibraryReference {
                        kind: oxidal_presets::LibraryKind::Graph,
                        id,
                    })
            }
            _ => None,
        };
        StartupState {
            policy: match &snapshot {
                Ok(Some(_)) if self.follows() => StartupPolicy::Follow,
                Ok(Some(_)) => StartupPolicy::Pinned,
                _ => StartupPolicy::Off,
            },
            target,
            error: snapshot.err(),
        }
    }
    /// Refresh memory after an exclusive library transaction removed its boot record.
    pub fn reload(&self) -> Result<(), String> {
        let mut choice = self.choice.lock().map_err(|_| "Boot policy unavailable")?;
        let _ = self.saver.settle();
        *choice = read(&self.path);
        choice.as_ref().map(|_| ()).map_err(Clone::clone)
    }
    pub fn snapshot(&self) -> Result<Option<Choice>, String> {
        self.choice
            .lock()
            .map_err(|_| "Boot audio policy unavailable".to_owned())?
            .clone()
    }
    pub fn error(&self) -> Option<String> {
        match self.choice.lock() {
            Ok(choice) => choice.as_ref().err().cloned(),
            Err(_) => Some("Boot audio policy unavailable".into()),
        }
    }
    pub fn enabled(&self, role: Role) -> bool {
        self.choice
            .lock()
            .is_ok_and(|c| matches!(&*c, Ok(Some(c)) if c.role() == role))
    }
    pub fn set(&self, choice: Choice) -> Result<(), String> {
        let mut current = self
            .choice
            .lock()
            .map_err(|_| "Boot audio policy unavailable".to_owned())?;
        let _ = self.saver.settle();
        let result = write(&self.path, Some(&choice), self.follows());
        // Even if directory fsync fails after rename, report what is actually published.
        *current = read(&self.path);
        result
    }
    pub fn clear(&self, role: Role) -> Result<(), String> {
        let mut current = self
            .choice
            .lock()
            .map_err(|_| "Boot audio policy unavailable".to_owned())?;
        let _ = self.saver.settle();
        if matches!(&*current, Ok(Some(c)) if c.role() != role) {
            return Ok(());
        }
        let result = write(&self.path, None, self.follows());
        *current = read(&self.path);
        result
    }
}

pub(super) async fn startup(
    axum::extract::State(shared): axum::extract::State<std::sync::Arc<crate::Shared>>,
) -> axum::response::Response {
    use axum::response::IntoResponse;
    axum::Json(shared.boot.startup()).into_response()
}
/// Empty overrides load the immutable bundle defaults while retaining the required
/// recovery envelope. Live controls, external models and working receipts are excluded.
pub(super) fn saved_mixed(mut settings: StartRig) -> StartRig {
    settings.recall = Some(oxidal_engine::protocol::Recall {
        source_revision: settings.revision.clone(),
        values: vec![],
        eq: None,
        models: vec![],
        working: vec![],
        sleep_enabled: None,
        scene_knobs: vec![],
    });
    for prepared in &mut settings.prepared {
        prepared.recall = None;
    }
    settings
}
/// What an unsaved copy opens as. See [`reopen`].
pub(super) struct Reopened {
    pub settings: StartRig,
    pub scene: Option<String>,
    /// The copy is gone, so this is the saved preset it was made from.
    pub original: bool,
}
/// Only an unsaved copy differs from its start-up record: its knob changes are
/// in the recovery record alone, and its files may be gone.
pub(super) fn reopen(
    bundles: &Path,
    mut settings: StartRig,
    scene: Option<String>,
    recovered: Option<&StartRig>,
) -> Reopened {
    use oxidal_presets::{BundleStore, CatalogStore, LibraryKind::Rig};
    let source = bundles
        .parent()
        .and_then(|root| CatalogStore::open(root.to_owned()).ok())
        .and_then(|catalog| {
            let source = catalog.working_source(Rig, &settings.revision).ok()?;
            source.map(str::to_owned)
        });
    let Some(source) = source else {
        return Reopened {
            settings,
            scene,
            original: false,
        };
    };
    let store = BundleStore::new(bundles.to_owned());
    if store.read(&settings.revision).is_ok() {
        if let Some(recall) = recovered
            .filter(|last| last.revision == settings.revision)
            .and_then(|last| last.recall.clone())
        {
            settings.recall = Some(recall);
        }
        return Reopened {
            settings,
            scene,
            original: false,
        };
    }
    let Ok(original) = store.read(&source) else {
        // Neither can open. The worker reports what is missing.
        return Reopened {
            settings,
            scene,
            original: false,
        };
    };
    let scene = scene.filter(|id| {
        let scenes = original.manifest().scenes().ok().flatten();
        scenes.is_some_and(|set| set.scenes.iter().any(|scene| &scene.id == id))
    });
    if let Some(index) = settings.prepared.iter().position(|p| p.revision == source) {
        // The original may already be in the bank, which holds each preset once.
        settings.prepared.remove(index);
        settings.active_position -= usize::from(index < settings.active_position);
    }
    settings.revision = source;
    Reopened {
        settings: saved_mixed(settings),
        scene,
        original: true,
    }
}
fn capture_saved(shared: &crate::Shared, capture: StartupCapture) -> Result<Choice, String> {
    use oxidal_audio::lifecycle::AudioPhase;
    let check = |session: &str, revision, phase| {
        if session != capture.session
            || revision != capture.revision
            || phase != AudioPhase::Running
        {
            Err("The playing sound changed. Review startup again.".to_owned())
        } else {
            Ok(())
        }
    };
    let dirty = "Save your changes and play that saved version before choosing startup.";
    match capture.owner {
        StartupOwner::Mixed => {
            let state = shared.rig_playback.snapshot();
            check(&state.session, state.revision, state.phase)?;
            let control = state.control.as_ref().ok_or("No confirmed sound")?;
            if control.modified
                || !control.valid_model_state()
                || control
                    .model_change
                    .as_ref()
                    .is_some_and(|m| m.progress.phase.pending())
            {
                return Err(dirty.into());
            }
            let settings = state.configured.ok_or("No configured sound")?;
            oxidal_presets::BundleStore::new(shared.config.preset_dir.join("bundles"))
                .read(&settings.revision)
                .map_err(|e| e.to_string())?;
            Ok(Choice::Mixed {
                scene: None,
                settings: saved_mixed(settings),
            })
        }
        StartupOwner::Native => {
            let state = shared.playback.snapshot();
            check(&state.session, state.revision, state.phase)?;
            let mut settings = state.configured.ok_or("No configured sound")?;
            if state.modified
                || state.copy_on_edit.is_some()
                || settings.draft
                || state
                    .model_change
                    .as_ref()
                    .is_some_and(|m| m.phase.pending())
            {
                return Err(dirty.into());
            }
            if settings.owned {
                oxidal_presets::OwnedStore::new(shared.config.preset_dir.join("owned"))
                    .read(&settings.preset_id)
                    .map_err(|e| e.to_string())?;
            } else {
                oxidal_presets::Store::new(shared.config.preset_dir.clone())
                    .original(&settings.preset_id)
                    .map_err(|e| e.to_string())?;
            }
            // Pin the saved payload, never a session-local checkpoint.
            settings.working = None;
            Ok(Choice::Native {
                settings,
                controls: None,
                models: vec![],
                eq: None,
            })
        }
        StartupOwner::Effects => {
            let state = shared.graph_playback.snapshot();
            check(&state.session, state.revision, state.phase)?;
            let mut settings = state.configured.ok_or("No configured sound")?;
            let id = settings.library_id.as_ref().ok_or(dirty)?;
            let saved = oxidal_presets::GraphStore::new(shared.config.preset_dir.join("graphs"))
                .read(id)
                .map_err(|e| e.to_string())?
                .preset;
            let control = state.control.ok_or("No confirmed sound")?;
            let recall = oxidal_lv2::protocol::GraphRecall::from_snapshot(&control)?;
            if serde_json::to_value(&recall).ok() != serde_json::to_value(&saved.recall).ok()
                || serde_json::to_value(&control.rig).ok() != serde_json::to_value(&saved.rig).ok()
            {
                return Err(dirty.into());
            }
            settings.rig = saved.rig;
            settings.bindings = saved.bindings;
            settings.recall = Some(saved.recall);
            Ok(Choice::Effects { settings })
        }
    }
}

/// Captures a reviewed saved version and policy together; a stale cursor cannot retarget boot.
pub(super) async fn set_startup(
    axum::extract::State(shared): axum::extract::State<std::sync::Arc<crate::Shared>>,
    body: Result<axum::Json<StartupUpdate>, axum::extract::rejection::JsonRejection>,
) -> axum::response::Response {
    use axum::response::IntoResponse;
    let Ok(axum::Json(update)) = body else {
        return crate::failure(
            axum::http::StatusCode::BAD_REQUEST,
            "Invalid startup policy",
        );
    };
    let result = tokio::spawn(async move {
        let _operation = shared
            .audio_change
            .operation()
            .map_err(|error| (axum::http::StatusCode::CONFLICT, error.into()))?;

        let _access = shared.library_access.clone().write_owned().await;
        if let Some(reason) = shared.protect.refuse(false) {
            return Err((axum::http::StatusCode::LOCKED, reason.to_owned()));
        }
        if update
            .expected
            .as_ref()
            .is_some_and(|expected| expected != &shared.boot.startup())
        {
            return Err((
                axum::http::StatusCode::CONFLICT,
                "Startup changed in another client. Review it again.".into(),
            ));
        }
        if let Some(capture) = update.capture {
            let choice = capture_saved(&shared, capture)
                .map_err(|e| (axum::http::StatusCode::CONFLICT, e))?;
            shared
                .boot
                .select(choice, update.follow)
                .map_err(|e| (axum::http::StatusCode::INTERNAL_SERVER_ERROR, e))?;
        } else {
            shared
                .boot
                .set_follow(update.follow)
                .map_err(|e| (axum::http::StatusCode::INTERNAL_SERVER_ERROR, e))?;
        }
        Ok(shared.boot.startup())
    })
    .await
    .unwrap_or_else(|_| {
        Err((
            axum::http::StatusCode::INTERNAL_SERVER_ERROR,
            "Startup update interrupted; refresh its state".into(),
        ))
    });
    match result {
        Ok(state) => axum::Json(state).into_response(),
        Err((status, e)) => crate::failure(status, &e),
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn follow_never_enables_startup_and_persists() {
        let root = std::env::temp_dir().join(format!("oxidal-follow-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();
        let path = root.join("boot-audio.json");
        let policy = Policy::new(path.clone());
        assert_eq!(policy.startup().policy, StartupPolicy::Off);
        policy.set_follow(true).unwrap();
        // Follow alone is not a startup sound: nothing plays at startup.
        assert_eq!(policy.startup().policy, StartupPolicy::Off);
        assert!(policy.startup().target.is_none());
        assert!(Policy::new(path.clone()).follows());
        policy.set_follow(false).unwrap();
        assert!(!Policy::new(path).follows());
        let _ = std::fs::remove_dir_all(root);
    }
    #[test]
    fn an_unsaved_copy_reopens_with_its_changes_or_as_its_original() {
        use oxidal_presets::{BundleStore, CatalogStore, LibraryKind::Rig};
        let root = std::env::temp_dir().join(format!("oxidal-reopen-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let bundles = root.join("bundles");
        let store = BundleStore::new(bundles.clone());
        let saved = |name: &str| {
            let manifest = json!({"format":"oxidal.preset","formatVersion":1,
                "id":"0b8f8d4e-9a39-4a43-a0f2-3c8f3b6d9a11","name":name,
                "tone3000":{"instances":[]},"resources":[],"requiredExtensions":[],"extensions":{},
                "oxidal":{"graph":{"nodes":[
                    {"id":"in","kind":"input","audioInputs":0,"audioOutputs":2},
                    {"id":"out","kind":"output","audioInputs":2,"audioOutputs":0}],"edges":[
                    {"from":{"node":"in","port":0},"to":{"node":"out","port":0}},
                    {"from":{"node":"in","port":1},"to":{"node":"out","port":1}}]},"lv2":[],"recall":{"tails":"cut"}}});
            let bytes = serde_json::to_vec(&manifest).unwrap();
            let bundle = oxidal_presets::Bundle::from_parts(bytes, Default::default()).unwrap();
            store.save(&bundle).unwrap()
        };
        let (original, copy) = (saved("Original"), saved("Copy"));
        let input = json!({"endpoint":"hw:CARD=USB,DEV=0","direction":"capture","sample_rate":48000,"channels":2,"format":"s16","period_frames":128,"periods":3});
        let mut output = input.clone();
        output["direction"] = json!("playback");
        let rig = |revision: &str, value: Option<f64>| -> StartRig {
            let values: Vec<_> = value
                .map(|value| json!({"target":{"kind":"lv2","node":"echo","symbol":"mix"},"value":value}))
                .into_iter()
                .collect();
            serde_json::from_value(json!({"revision":revision,
                "stream":{"input":input,"output":output,"input_map":[0,1],"output_map":[0,1]},
                "active_position":1,
                "prepared":[{"revision":original,"recall":null},{"revision":"c".repeat(64),"recall":null}],
                "recall":{"source_revision":revision,"values":values}}))
            .unwrap()
        };
        let turned = |opened: &Reopened| opened.settings.recall.as_ref().unwrap().values.len();
        let scene = Some("scene-2".to_owned());
        // A saved preset opens as it was saved, whatever was turned since.
        let last = rig(&copy, Some(0.7));
        let plain = reopen(&bundles, rig(&copy, None), scene.clone(), Some(&last));
        assert_eq!((turned(&plain), plain.original), (0, false));
        CatalogStore::open(root.clone())
            .unwrap()
            .mark_working(Rig, &copy, &original)
            .unwrap();
        let back = reopen(&bundles, rig(&copy, None), scene.clone(), Some(&last));
        assert_eq!(back.settings.revision, copy);
        assert_eq!((turned(&back), back.original), (1, false));
        assert_eq!(back.scene, scene);
        // Another preset's changes never reach it.
        let other = rig(&"d".repeat(64), Some(0.7));
        let back = reopen(&bundles, rig(&copy, None), None, Some(&other));
        assert_eq!(turned(&back), 0);
        // Without its files, the saved preset plays, and the bank stays valid.
        std::fs::remove_dir_all(bundles.join(&copy)).unwrap();
        let gone = reopen(&bundles, rig(&copy, None), scene, Some(&last));
        assert!(gone.original);
        assert_eq!(gone.settings.revision, original);
        assert_eq!(gone.scene, None);
        assert_eq!(gone.settings.prepared.len(), 1);
        assert_eq!(gone.settings.active_position, 0);
        gone.settings.validate().unwrap();
        let _ = std::fs::remove_dir_all(root);
    }
    #[test]
    fn a_background_follow_keeps_the_newest_sound_and_never_undoes_a_choice() {
        let root = std::env::temp_dir().join(format!("oxidal-follow-soon-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();
        let path = root.join("boot-audio.json");
        let input = json!({"endpoint":"hw:CARD=USB,DEV=0","direction":"capture","sample_rate":48000,"channels":2,"format":"s16","period_frames":128,"periods":3});
        let mut output = input.clone();
        output["direction"] = json!("playback");
        let stream = json!({"input":input,"output":output,"input_map":[0,1],"output_map":[0,1]});
        let sound = |letter: &str| Choice::Mixed {
            settings: serde_json::from_value(json!({"revision":letter.repeat(64),"stream":stream,
                "recall":{"source_revision":letter.repeat(64),"values":[]}}))
            .unwrap(),
            scene: None,
        };
        let stored = || match Policy::new(path.clone()).snapshot().unwrap() {
            Some(Choice::Mixed { settings, .. }) => settings.revision[..1].to_owned(),
            _ => "none".into(),
        };
        let policy = Policy::new(path.clone());
        policy.set_follow(true).unwrap();
        // Following never picks a startup sound by itself.
        policy.follow_soon(sound("a")).unwrap();
        policy.settle().unwrap();
        assert_eq!(stored(), "none");
        policy.select(sound("a"), true).unwrap();
        for letter in ["b", "c", "d", "e"] {
            policy.follow_soon(sound(letter)).unwrap();
        }
        assert!(matches!(
            policy.snapshot().unwrap(),
            Some(Choice::Mixed { settings, .. }) if settings.revision.starts_with('e')
        ));
        policy.settle().unwrap();
        assert_eq!(stored(), "e");
        policy.follow_soon(sound("b")).unwrap();
        policy.select(sound("f"), false).unwrap();
        policy.settle().unwrap();
        assert_eq!(stored(), "f");
        policy.follow_soon(sound("b")).unwrap();
        policy.settle().unwrap();
        assert_eq!(stored(), "f");
        // Closing Oxidal finishes the save that is still waiting.
        policy.set_follow(true).unwrap();
        policy.follow_soon(sound("c")).unwrap();
        drop(policy);
        assert_eq!(stored(), "c");
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn boot_selection_is_exclusive_atomic_and_backward_compatible() {
        let root = std::env::temp_dir().join(format!(
            "oxidal-boot-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let path = root.join("boot-audio.json");
        let p = Policy::new(path.clone());
        assert!(p.snapshot().unwrap().is_none());
        let input = json!({"endpoint":"hw:CARD=USB,DEV=0","direction":"capture","sample_rate":48000,"channels":2,"format":"s16","period_frames":128,"periods":3});
        let mut output = input.clone();
        output["direction"] = json!("playback");
        let stream = json!({"input":input,"output":output,"input_map":[0,1],"output_map":[0,1]});
        let settings: StartAudio = serde_json::from_value(
            json!({"stream":stream,"preset_id":"a".repeat(64),"owned":false}),
        )
        .unwrap();
        std::fs::create_dir_all(&root).unwrap();
        let legacy = serde_json::to_vec(&json!({"schema":1,"settings":settings})).unwrap();
        std::fs::write(&path, &legacy).unwrap();
        let duplicate = format!(
            "{{\"schema\":1,\"schema\":1,\"settings\":{}}}",
            serde_json::to_string(&settings).unwrap()
        );
        std::fs::write(&path, duplicate).unwrap();
        assert!(Policy::new(path.clone()).snapshot().is_err());
        std::fs::write(&path, &legacy).unwrap();
        let p = Policy::new(path.clone());
        assert!(p.enabled(Role::Native));
        assert!(!p.enabled(Role::Mixed));
        p.clear(Role::Mixed).unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), legacy);
        let mut mixed: StartRig=serde_json::from_value(json!({"revision":"b".repeat(64),"stream":stream,"recall":{"source_revision":"b".repeat(64),"values":[]}})).unwrap();
        mixed.midi = Some(oxidal_audio::midi::Settings {
            extra_inputs: vec![],
            branch_bindings: vec![],
            parameter_bindings: vec![oxidal_audio::midi::ParameterBinding {
                expression: None,
                target: oxidal_engine::protocol::Target::Native {
                    node: "amp".into(),
                    parameter: "toneBass".into(),
                },
                controller: 21,
                mode: oxidal_audio::midi::ControlMode::RelativeTwosComplement,
            }],
            input: "hw:Controller,0,0".into(),
            channel: 1,
            bindings: vec![oxidal_audio::midi::Binding {
                scene: "lead".into(),
                program: Some(1),
                controller: None,
            }],
        });
        p.set(Choice::Mixed {
            scene: None,
            settings: mixed.clone(),
        })
        .unwrap();
        assert!(p.enabled(Role::Mixed));
        let Some(Choice::Mixed {
            settings: restored, ..
        }) = Policy::new(path.clone()).snapshot().unwrap()
        else {
            panic!("Missing mixed boot choice")
        };
        assert_eq!(restored.midi, mixed.midi);
        // A -> B pin captures B and the mode together, including after restart.
        p.set_follow(true).unwrap();
        let mut pinned = mixed.clone();
        pinned.revision = "c".repeat(64);
        let pinned = saved_mixed(pinned);
        p.select(
            Choice::Mixed {
                scene: None,
                settings: pinned.clone(),
            },
            false,
        )
        .unwrap();
        let restarted = Policy::new(path.clone());
        assert_eq!(restarted.startup().policy, StartupPolicy::Pinned);
        assert_eq!(restarted.startup().target.unwrap().id, "c".repeat(64));
        let before = std::fs::read(&path).unwrap();
        std::fs::create_dir(path.with_extension("tmp")).unwrap();
        assert!(
            p.select(
                Choice::Mixed {
                    scene: None,
                    settings: mixed.clone()
                },
                true
            )
            .is_err()
        );
        assert_eq!(std::fs::read(&path).unwrap(), before);
        assert_eq!(p.startup().policy, StartupPolicy::Pinned);
        assert_eq!(p.startup().target.unwrap().id, "c".repeat(64));
        std::fs::remove_dir(path.with_extension("tmp")).unwrap();
        // Existing schema-2 records still read their separate Follow preference.
        let mut legacy_record: serde_json::Value = serde_json::from_slice(&before).unwrap();
        legacy_record.as_object_mut().unwrap().remove("follow");
        std::fs::write(&path, serde_json::to_vec(&legacy_record).unwrap()).unwrap();
        std::fs::write(follow_path(&path), br#"{"follow":true}"#).unwrap();
        assert_eq!(
            Policy::new(path.clone()).startup().policy,
            StartupPolicy::Follow
        );
        p.select(
            Choice::Mixed {
                scene: None,
                settings: mixed.clone(),
            },
            false,
        )
        .unwrap();
        assert_eq!(
            Policy::new(path.clone()).startup().policy,
            StartupPolicy::Pinned
        );

        assert!(!p.enabled(Role::Native));
        let original = std::fs::read(&path).unwrap();
        assert_eq!(
            serde_json::from_slice::<serde_json::Value>(&original).unwrap()["schema"],
            2
        );
        p.clear(Role::Native).unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), original);
        let effects: StartGraph = serde_json::from_value(json!({
            "stream":stream,
            "rig":{"nodes":[{"id":"in","kind":"input","level":1.0},{"id":"out","kind":"output","level":1.0}],"edges":[{"from":"in","to":"out"}]},
            "bindings":[],
            "recall":{"bypassed":false,"values":[],"mappings":{"version":1,"mappings":[]}}
        })).unwrap();
        p.set(Choice::Effects {
            settings: effects.clone(),
        })
        .unwrap();
        assert!(p.enabled(Role::Effects));
        assert!(!p.enabled(Role::Mixed));
        p.clear(Role::Native).unwrap();
        p.clear(Role::Mixed).unwrap();
        assert!(p.enabled(Role::Effects));
        let mut invalid_name = effects.clone();
        invalid_name.name = Some("bad\nname".into());
        assert!(
            p.set(Choice::Effects {
                settings: invalid_name
            })
            .is_err()
        );
        assert!(p.enabled(Role::Effects));
        let mut incomplete = effects;
        incomplete.recall = None;
        assert!(
            p.set(Choice::Effects {
                settings: incomplete
            })
            .is_err()
        );
        assert!(p.enabled(Role::Effects));
        mixed.midi = Some(oxidal_audio::midi::Settings {
            extra_inputs: vec![],
            branch_bindings: vec![],
            parameter_bindings: vec![oxidal_audio::midi::ParameterBinding {
                expression: None,
                target: oxidal_engine::protocol::Target::Native {
                    node: "amp".into(),
                    parameter: "toneBass".into(),
                },
                controller: 21,
                mode: oxidal_audio::midi::ControlMode::RelativeTwosComplement,
            }],
            input: "hw:Controller,0,0".into(),
            channel: 1,
            bindings: vec![oxidal_audio::midi::Binding {
                scene: "lead".into(),
                program: Some(1),
                controller: None,
            }],
        });
        p.set(Choice::Mixed {
            scene: None,
            settings: mixed.clone(),
        })
        .unwrap();
        let original = std::fs::read(&path).unwrap();
        let native = Choice::Native {
            settings: settings.clone(),
            controls: None,
            eq: None,
            models: vec![],
        };
        std::fs::create_dir(path.with_extension("tmp")).unwrap();
        assert!(p.set(native.clone()).is_err());
        assert!(p.enabled(Role::Mixed));
        assert_eq!(std::fs::read(&path).unwrap(), original);
        std::fs::remove_dir(path.with_extension("tmp")).unwrap();
        let mut invalid = mixed;
        invalid.recall = None;
        assert!(
            p.set(Choice::Mixed {
                settings: invalid,
                scene: None
            })
            .is_err()
        );
        let mut draft = settings;
        draft.draft = true;
        assert!(
            p.set(Choice::Native {
                settings: draft,
                controls: None,
                eq: None,
                models: vec![]
            })
            .is_err()
        );
        assert!(p.enabled(Role::Mixed));
        p.set(native).unwrap();
        assert!(Policy::new(path.clone()).enabled(Role::Native));
        p.clear(Role::Native).unwrap();
        assert!(!path.exists());
        for invalid in [
            b"partial".to_vec(),
            vec![b' '; REQUEST_LIMIT],
            serde_json::to_vec(&json!({"schema":3})).unwrap(),
        ] {
            std::fs::write(&path, invalid).unwrap();
            let p = Policy::new(path.clone());
            assert!(p.snapshot().is_err());
            assert!(!p.enabled(Role::Native));
            assert!(!p.enabled(Role::Mixed));
            p.clear(Role::Mixed).unwrap();
            assert!(!path.exists());
        }
        std::fs::remove_dir_all(root).unwrap();
    }
}
