// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Time processing choices for the playing rig, or its Gapless Bank, in a
//! background worker. Nothing is saved or applied. @see docs/performance.md
use super::run_worker;
use crate::{Shared, failure};
use axum::{
    Json,
    extract::{State, rejection::JsonRejection},
    http::{StatusCode, header},
    response::{IntoResponse, Response},
};
use oxidal_audio::lifecycle::AudioPhase;
use oxidal_engine::{
    performance::{BankChoice, Report, Request, Row},
    protocol::{PreparedRecall, RigAudioState, Snapshot, StartRig},
};
use oxidal_presets::{
    BankEntry, BundleStore, CatalogStore,
    manifest::{
        Manifest, ProcessingRole, RigProcessing,
        optimise::{LoadedInstance, Locks, Strategy, candidates},
    },
};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use std::{
    collections::BTreeSet,
    path::Path,
    sync::{Arc, atomic::AtomicBool},
    time::Duration,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
#[schemars(rename = "PerformanceKind")]
pub enum Kind {
    Rig,
    /// The saved Gapless Bank, starting from the playing rig.
    Bank,
}

/// A cursor and a choice of trial. The device works out the trial's settings.
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
#[schemars(rename = "PerformanceScreen")]
pub struct Screen {
    /// Session and revision of the rig's control state, not of the audio owner.
    pub session: String,
    pub revision: u64,
    pub source_revision: String,
    pub kind: Kind,
    pub strategy: Strategy,
    pub locks: Locks,
    pub target_frames: u16,
    /// Index into the device's plan. Index 0 always exists when a test is possible.
    pub candidate: usize,
}

#[derive(Debug, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
#[schemars(rename = "PerformanceResult")]
pub struct ResultRows {
    pub candidate: usize,
    pub total: usize,
    /// The tested choice. A bank test reports the playing rig's saved choice.
    pub processing: RigProcessing,
    pub rows: Vec<Row>,
}

type Refusal = (StatusCode, &'static str);
fn conflict(reason: &'static str) -> Refusal {
    (StatusCode::CONFLICT, reason)
}

struct Plan {
    request: Request,
    processing: RigProcessing,
    total: usize,
}

/// The saved source and confirmed stream, without live edits or MIDI ownership.
fn live(state: RigAudioState, screen: &Screen) -> Result<(StartRig, Snapshot), Refusal> {
    let (AudioPhase::Running, Some(mut settings), Some(control)) =
        (state.phase, state.configured, state.control)
    else {
        return Err(conflict("Start a mixed rig first"));
    };
    if control.session != screen.session
        || control.revision != screen.revision
        || control.source_revision != screen.source_revision
        || settings.revision != screen.source_revision
    {
        return Err(conflict("Rig changed. Try again."));
    }
    if control.modified && !control.matches_saved_scene {
        return Err(conflict("Save or undo your changes before testing"));
    }
    settings.midi = None;
    settings.recall = None;
    settings.active_position = 0;
    settings.prepared.clear();
    settings
        .validate()
        .map_err(|_| conflict("The active audio settings cannot be tested"))?;
    Ok((settings, control))
}

/// Every whole native instance, including those whose settings are unknown.
fn loaded(manifest: &Manifest, control: &Snapshot) -> Vec<LoadedInstance> {
    let nodes = manifest
        .oxidal
        .as_ref()
        .map(|host| host.graph.nodes.as_slice())
        .unwrap_or_default();
    manifest
        .tone3000
        .instances
        .iter()
        .filter(|i| i.role() == ProcessingRole::Whole && i.partition.is_none())
        .map(|instance| {
            let settings = nodes
                .iter()
                .find(|node| node.instance.as_ref() == Some(&instance.id))
                .and_then(|node| control.authoring.iter().find(|row| row.node == node.id))
                .map(|row| row.status.settings.as_slice())
                .unwrap_or_default();
            let value = |target: &str| {
                settings
                    .iter()
                    .find(|p| p.target == target)
                    .map(|p| p.value)
            };
            LoadedInstance {
                id: instance.id.clone(),
                oversampling: match (value("osEnabled"), value("osFactor")) {
                    (Some(1.0), Some(0.0)) => Some(2),
                    (Some(1.0), Some(0.5)) => Some(4),
                    (Some(1.0), Some(1.0)) => Some(8),
                    _ => None,
                },
                blocks: settings
                    .iter()
                    .filter_map(|p| {
                        let id = p.target.strip_prefix("block:")?.strip_suffix(":slimSize")?;
                        (!id.is_empty()).then(|| (id.to_owned(), p.value))
                    })
                    .collect(),
            }
        })
        .collect()
}

fn rig(
    settings: StartRig,
    control: &Snapshot,
    manifest: &Manifest,
    current: RigProcessing,
    screen: &Screen,
) -> Result<Plan, Refusal> {
    // Only the running period is known to work, and nothing here probes others.
    let active = u16::try_from(settings.stream.input.period_frames).unwrap_or(0);
    if screen.target_frames != active {
        return Err(conflict("Change to this buffer in Audio settings first"));
    }
    let mut plan = candidates(
        &current,
        &loaded(manifest, control),
        screen.target_frames,
        &[active],
        screen.strategy,
        screen.locks,
    );
    let total = plan.len();
    if total == 0 {
        return Err(conflict("Change to this buffer in Audio settings first"));
    }
    if screen.candidate >= total {
        return Err(conflict("This test is no longer in the plan. Start again."));
    }
    let processing = plan.swap_remove(screen.candidate).processing;
    // A target is only a preference, so it does not make a different trial.
    let baseline = RigProcessing {
        target_frames: current.target_frames,
        ..processing.clone()
    } == current;
    Ok(Plan {
        request: Request {
            settings,
            processing: (!baseline).then(|| processing.clone()),
            bank: Vec::new(),
        },
        processing,
        total,
    })
}

/// The playing rig first, then the rest of the bank in its saved order.
fn bank(
    mut settings: StartRig,
    control: &Snapshot,
    entries: &[BankEntry],
    current: RigProcessing,
    screen: &Screen,
) -> Result<Plan, Refusal> {
    if u32::from(screen.target_frames) != settings.stream.input.period_frames {
        return Err(conflict("Change to this buffer in Audio settings first"));
    }
    if screen.candidate != 0 {
        return Err(conflict("A bank has one test, using its saved settings"));
    }
    let Some(active) = entries.iter().position(|e| e.revision == settings.revision) else {
        return Err(conflict("Play a rig from the Gapless Bank first"));
    };
    if entries.len() < 2 {
        return Err(conflict("Add another rig to the Gapless Bank first"));
    }
    let bank: Vec<_> = entries[active..]
        .iter()
        .chain(&entries[..active])
        .map(|entry| BankChoice {
            revision: entry.revision.clone(),
            scene: entry.scene.clone(),
            // The same default as a live bank recall.
            fade_ms: entry.fade_ms.unwrap_or(10),
        })
        .collect();
    let standby = &bank[1..];
    if !standby.iter().all(|choice| {
        control
            .prepared
            .iter()
            .any(|p| p.revision == choice.revision && p.error.is_none() && !p.modified)
    }) {
        return Err(conflict(
            "Prepare every Gapless Bank rig without unsaved changes first",
        ));
    }
    settings.active_position = 0;
    settings.prepared = standby
        .iter()
        .map(|choice| PreparedRecall {
            revision: choice.revision.clone(),
            recall: None,
        })
        .collect();
    settings
        .validate()
        .map_err(|_| conflict("This Gapless Bank cannot be tested"))?;
    Ok(Plan {
        request: Request {
            settings,
            processing: None,
            bank,
        },
        processing: current,
        total: 1,
    })
}

fn plan(root: &Path, state: RigAudioState, screen: &Screen) -> Result<Plan, Refusal> {
    let (settings, control) = live(state, screen)?;
    let manifest = BundleStore::new(root.join("bundles"))
        .manifest(&settings.revision)
        .map_err(|_| conflict("Could not read the saved rig"))?;
    let current = manifest
        .rig_processing()
        .map_err(|_| conflict("Could not read the saved rig"))?;
    match screen.kind {
        Kind::Rig => rig(settings, &control, &manifest, current, screen),
        Kind::Bank => {
            let saved = CatalogStore::open(root.to_path_buf())
                .and_then(|catalog| catalog.keep_ready())
                .map_err(|_| conflict("Could not read the Gapless Bank"))?;
            bank(settings, &control, &saved.entries, current, screen)
        }
    }
}

async fn prepare(shared: &Shared, screen: &Screen) -> Result<Plan, Refusal> {
    let root = shared.config.preset_dir.clone();
    let state = shared.rig_playback.snapshot();
    let screen = screen.clone();
    tokio::task::spawn_blocking(move || plan(&root, state, &screen))
        .await
        .unwrap_or(Err((
            StatusCode::INTERNAL_SERVER_ERROR,
            "Could not prepare the test",
        )))
}

/// Accept complete timings for exactly the requested rigs.
fn rows(reply: &[u8], settings: &StartRig) -> Option<Vec<Row>> {
    let report = serde_json::from_slice::<Result<Report, String>>(reply)
        .ok()?
        .ok()?;
    let wanted: BTreeSet<&str> = std::iter::once(&settings.revision)
        .chain(settings.prepared.iter().map(|p| &p.revision))
        .map(String::as_str)
        .collect();
    let found: BTreeSet<&str> = report.rows.iter().map(|r| r.revision.as_str()).collect();
    let valid = found == wanted
        && report.rows.iter().all(|r| {
            r.blocks > 0
                && r.late <= r.blocks
                && r.p95_us.is_finite()
                && r.p95_us > 0.0
                && r.peak_us.is_finite()
                && r.peak_us >= r.p95_us
                && r.peak_dbfs.is_finite()
                && r.lufs.is_none_or(f32::is_finite)
        });
    valid.then_some(report.rows)
}

/// Run one trial. Dropping the request also stops its worker.
pub(crate) async fn screen(
    State(shared): State<Arc<Shared>>,
    body: Result<Json<Screen>, JsonRejection>,
) -> Response {
    if let Some(reason) = shared.protect.refuse(false) {
        return crate::protect::locked(reason);
    }
    let Ok(Json(screen)) = body else {
        return failure(StatusCode::BAD_REQUEST, "Invalid performance test");
    };
    match run(&shared, &screen).await {
        Ok(result) => ([(header::CACHE_CONTROL, "no-store")], Json(result)).into_response(),
        Err((status, reason)) => failure(status, reason),
    }
}

async fn run(shared: &Shared, screen: &Screen) -> Result<ResultRows, Refusal> {
    let store = &shared.calibration;
    store.yield_survey.notify_waiters();
    let _command = tokio::time::timeout(Duration::from_millis(500), store.command.lock())
        .await
        .map_err(|_| conflict("Another measurement is active"))?;
    if store.progress().running {
        return Err(conflict("Wait for Even out to finish"));
    }
    let worker = shared
        .config
        .rig_worker
        .as_ref()
        .ok_or(conflict("Performance tests are unavailable"))?;
    let _library = shared.library_access.read().await;
    let plan = prepare(shared, screen).await?;
    let encode = |request: &Request| serde_json::to_vec(request).ok();
    let bytes = encode(&plan.request).ok_or((
        StatusCode::INTERNAL_SERVER_ERROR,
        "Could not prepare the test",
    ))?;
    let reply = run_worker(
        worker,
        &shared.config.preset_dir,
        bytes.clone(),
        &AtomicBool::new(false),
        "--measure-performance",
    )
    .await;
    // Planning again covers the cursor, unsaved changes, stream and bank.
    let latest = prepare(shared, screen).await.ok();
    if latest.and_then(|p| encode(&p.request)) != Some(bytes) {
        return Err(conflict("The rig changed during the test. Try again."));
    }
    let rows = reply
        .ok()
        .and_then(|reply| rows(&reply, &plan.request.settings))
        .ok_or((
            StatusCode::UNPROCESSABLE_ENTITY,
            "Could not test this setup. Check for missing models.",
        ))?;
    Ok(ResultRows {
        candidate: screen.candidate,
        total: plan.total,
        processing: plan.processing,
        rows,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{Value, json};

    fn id(digit: &str) -> String {
        digit.repeat(64)
    }

    fn state() -> RigAudioState {
        let probe = |direction: &str| {
            json!({"endpoint":"test","direction":direction,"sample_rate":48000,"channels":2,
                "format":"float","period_frames":64,"periods":3})
        };
        let setting = |target: &str, value: f32| json!({"target":target,"label":target,"value":value,"display":"","toggle":false});
        let ready =
            |digit: &str| json!({"revision":id(digit),"name":digit,"modified":false,"error":null});
        serde_json::from_value(json!({
            "start_on_boot":false,"session":"owner","revision":9,"phase":"running",
            "processed_frames":1,"device_owned":true,
            "configured":{"revision":id("b"),"prepared":[{"revision":id("d"),"recall":null}],
                "recall":{"source_revision":id("b"),"values":[]},
                "stream":{"input":probe("capture"),"output":probe("playback"),
                    "input_map":[0,1],"output_map":[0,1]}},
            "control":{"modified":false,"session":"live","revision":3,"source_revision":id("b"),
                "controls":[],"buffer_bytes":0,"latency_frames":0,
                "prepared":[ready("a"),ready("c"),ready("d")],
                "authoring":[{"node":"node-a","status":{
                    "layout":{"stereo":false,"left":[],"right":[]},
                    "can_undo":false,"can_redo":false,
                    "settings":[setting("osEnabled",1.0),setting("osFactor",1.0),
                        setting("block:drive:slimSize",1.0),setting("block:drive:gain",0.5)]}}]}
        }))
        .unwrap()
    }

    fn cursor() -> Value {
        json!({"session":"live","revision":3,"source_revision":id("b"),"kind":"rig",
            "strategy":"low_latency","locks":{},"target_frames":64,"candidate":0})
    }

    fn request(change: impl FnOnce(&mut Screen)) -> Screen {
        let mut screen = serde_json::from_value(cursor()).unwrap();
        change(&mut screen);
        screen
    }

    fn manifest() -> Manifest {
        let native = |id: &str, role: &str| json!({"id":id,"preset":"p","profile":"test","processingRole":role});
        let node = |id: &str, instance: &str| json!({"id":id,"kind":"tone3000","instance":instance,"audioInputs":2,"audioOutputs":2});
        serde_json::from_value(json!({
            "format":"oxidal.preset","formatVersion":1,"id":"rig","name":"Rig",
            "tone3000":{"instances":[native("a","whole"),native("unknown","whole"),native("cab","cab")]},
            "resources":[],"extensions":{},"requiredExtensions":[],
            "oxidal":{"graph":{"nodes":[node("node-a","a"),node("node-u","unknown"),node("node-c","cab")],
                "edges":[]},"lv2":[],"recall":{"tails":"cut"}}
        }))
        .unwrap()
    }

    fn rig_plan(screen: &Screen) -> Result<Plan, Refusal> {
        let (settings, control) = live(state(), screen)?;
        let current = RigProcessing::default();
        rig(settings, &control, &manifest(), current, screen)
    }

    fn entries(digits: &[&str]) -> Vec<BankEntry> {
        digits
            .iter()
            .map(|d| serde_json::from_value(json!({"id":id(d),"revision":id(d)})).unwrap())
            .collect()
    }

    fn entry_plan(
        state: RigAudioState,
        entries: &[BankEntry],
        screen: &Screen,
    ) -> Result<Plan, Refusal> {
        let (settings, control) = live(state, screen)?;
        bank(
            settings,
            &control,
            entries,
            RigProcessing::default(),
            screen,
        )
    }

    fn bank_plan(state: RigAudioState, digits: &[&str], screen: &Screen) -> Result<Plan, Refusal> {
        entry_plan(state, &entries(digits), screen)
    }

    #[test]
    fn whole_instances_follow_their_nodes_and_unknown_ones_stay_listed() {
        let mut control = state().control.unwrap();
        let rows = loaded(&manifest(), &control);
        assert_eq!(rows.len(), 2);
        assert_eq!((rows[0].id.as_str(), rows[0].oversampling), ("a", Some(8)));
        assert_eq!(rows[0].blocks.len(), 1);
        assert_eq!(rows[0].blocks["drive"], 1.0);
        assert_eq!(rows[1].id, "unknown");
        assert_eq!(rows[1].oversampling, None);
        assert!(rows[1].blocks.is_empty());
        for (factor, rate) in [(0.0, Some(2)), (0.5, Some(4)), (0.7, None)] {
            control.authoring[0].status.settings[1].value = factor;
            assert_eq!(loaded(&manifest(), &control)[0].oversampling, rate);
        }
        control.authoring[0].status.settings[0].value = 0.0;
        assert_eq!(loaded(&manifest(), &control)[0].oversampling, None);
    }

    #[test]
    fn the_device_generates_trials_within_the_locks() {
        let baseline = rig_plan(&request(|_| ())).unwrap();
        assert_eq!(baseline.total, 4);
        assert!(baseline.request.processing.is_none());
        let sent = baseline.request.settings;
        assert!(sent.recall.is_none() && sent.midi.is_none() && sent.prepared.is_empty());

        // The unknown instance prevents rig-wide values.
        let last = rig_plan(&request(|s| s.candidate = 3)).unwrap();
        assert_eq!(last.request.processing.as_ref(), Some(&last.processing));
        assert_eq!(last.processing.oversampling, None);
        assert_eq!(last.processing.instances.len(), 1);
        assert_eq!(last.processing.instances["a"].oversampling, Some(2));
        assert_eq!(last.processing.instances["a"].blocks["drive"], 0.0);

        let rate = rig_plan(&request(|s| {
            s.locks.rate = true;
            s.candidate = 1;
        }))
        .unwrap();
        assert_eq!(rate.total, 2);
        assert_eq!(rate.processing.instances["a"].oversampling, None);
        let locked = request(|s| {
            s.locks = Locks {
                buffer: true,
                size: true,
                rate: true,
            };
            s.candidate = 1;
        });
        assert!(rig_plan(&locked).is_err());

        let mut injected = cursor();
        injected["processing"] = json!({"enabled":true,"nam_size":0});
        assert!(serde_json::from_value::<Screen>(injected).is_err());
    }

    #[test]
    fn stale_unsaved_and_unsupported_requests_are_refused() {
        for screen in [
            request(|s| s.session = "owner".into()),
            request(|s| s.revision = 9),
            request(|s| s.source_revision = id("a")),
            request(|s| s.target_frames = 128),
            request(|s| s.target_frames = 32),
            request(|s| s.candidate = 4),
        ] {
            assert_eq!(rig_plan(&screen).err().unwrap().0, StatusCode::CONFLICT);
        }
        // A passing result must always describe the buffer the player asked for.
        assert!(
            rig_plan(&request(|s| {
                s.strategy = Strategy::Balanced;
                s.target_frames = 32;
            }))
            .is_err()
        );

        let mut stopped = state();
        stopped.phase = AudioPhase::Failed;
        assert!(live(stopped, &request(|_| ())).is_err());
        let mut edited = state();
        edited.control.as_mut().unwrap().modified = true;
        assert!(live(edited.clone(), &request(|_| ())).is_err());
        edited.control.as_mut().unwrap().matches_saved_scene = true;
        assert!(live(edited, &request(|_| ())).is_ok());
    }

    #[test]
    fn a_bank_starts_with_the_playing_rig_and_needs_every_member_ready() {
        let bank_request = |candidate| {
            request(|s| {
                s.kind = Kind::Bank;
                s.candidate = candidate;
            })
        };
        let screen = bank_request(0);
        let plan = bank_plan(state(), &["a", "b", "c"], &screen).unwrap();
        assert_eq!(plan.total, 1);
        assert!(plan.request.processing.is_none());
        assert_eq!(plan.request.settings.revision, id("b"));
        // "d" is prepared but does not belong to the bank.
        let prepared = &plan.request.settings.prepared;
        assert!(prepared.iter().all(|p| p.recall.is_none()));
        assert_eq!(
            prepared.iter().map(|p| &p.revision).collect::<Vec<_>>(),
            [&id("c"), &id("a")]
        );
        for members in [&["b"][..], &["a", "c"], &["a", "b", "e"], &[]] {
            assert!(bank_plan(state(), members, &screen).is_err());
        }
        assert!(bank_plan(state(), &["a", "b"], &bank_request(1)).is_err());
        let mut other = screen.clone();
        other.target_frames = 128;
        assert!(bank_plan(state(), &["a", "b"], &other).is_err());
        let mut changed = state();
        changed.control.as_mut().unwrap().prepared[0].modified = true;
        assert!(bank_plan(changed, &["a", "b"], &screen).is_err());
        let mut failed = state();
        failed.control.as_mut().unwrap().prepared[0].error = Some("Missing".into());
        assert!(bank_plan(failed, &["a", "b"], &screen).is_err());
    }

    #[test]
    fn bank_scenes_and_fades_reach_the_worker_and_edits_make_a_test_stale() {
        let screen = request(|s| s.kind = Kind::Bank);
        let encode = |entries: &[BankEntry]| {
            serde_json::to_vec(&entry_plan(state(), entries, &screen).unwrap().request).unwrap()
        };
        let mut saved = entries(&["a", "b", "c"]);
        saved[0].scene = Some("lead".into());
        saved[2].fade_ms = Some(120);
        let choice = |digit: &str, scene: Option<&str>, fade_ms| BankChoice {
            revision: id(digit),
            scene: scene.map(Into::into),
            fade_ms,
        };
        assert_eq!(
            entry_plan(state(), &saved, &screen).unwrap().request.bank,
            [
                choice("b", None, 10),
                choice("c", None, 120),
                choice("a", Some("lead"), 10),
            ]
        );
        assert!(rig_plan(&request(|_| ())).unwrap().request.bank.is_empty());

        let before = encode(&saved);
        // Naming the default fade or pinning a rig does not change the sound.
        let mut same = saved.clone();
        same[1].fade_ms = Some(10);
        same[1].pinned = true;
        assert_eq!(encode(&same), before);
        let edits: [fn(&mut [BankEntry]); 5] = [
            |e| e[0].scene = None,
            |e| e[0].scene = Some("clean".into()),
            |e| e[1].scene = Some("lead".into()),
            |e| e[2].fade_ms = None,
            |e| e.swap(0, 2),
        ];
        for edit in edits {
            let mut changed = saved.clone();
            edit(&mut changed);
            assert_ne!(encode(&changed), before);
        }
    }

    #[test]
    fn older_banks_use_the_defaults_and_bad_entries_are_refused() {
        let root = std::env::temp_dir().join(format!("oxidal-bank-screen-{}", std::process::id()));
        std::fs::create_dir_all(&root).unwrap();
        let read = |bank: Value| {
            std::fs::write(root.join("keep-ready.json"), bank.to_string()).unwrap();
            CatalogStore::open(root.clone()).unwrap().keep_ready()
        };
        let older = read(json!({"revisions":[id("a"),id("b")]})).unwrap();
        let bad = [json!({"fade_ms":0}), json!({"scene":""})].map(|change| {
            let mut entry = json!({"id":id("b"),"revision":id("b")});
            entry
                .as_object_mut()
                .unwrap()
                .extend(change.as_object().unwrap().clone());
            read(json!({"revisions":[id("b")],"entries":[entry]})).is_err()
        });
        std::fs::remove_dir_all(&root).unwrap();
        assert_eq!(bad, [true, true]);
        let screen = request(|s| s.kind = Kind::Bank);
        let plan = entry_plan(state(), &older.entries, &screen).unwrap();
        assert_eq!(plan.request.bank.len(), 2);
        assert!(
            plan.request
                .bank
                .iter()
                .all(|c| c.scene.is_none() && c.fade_ms == 10)
        );
    }

    #[test]
    fn incomplete_or_malformed_reports_are_refused() {
        let screen = request(|s| s.kind = Kind::Bank);
        let settings = bank_plan(state(), &["a", "b"], &screen)
            .unwrap()
            .request
            .settings;
        let row = |digit: &str| {
            json!({"revision":id(digit),"scene":null,"from":null,"blocks":10,"p95_us":5.0,
                "peak_us":6.0,"late":0,"invalid":0,"peak_dbfs":-12.0,"lufs":null})
        };
        let read = |rows_json: Value| {
            let reply = serde_json::to_vec(&json!({"Ok":{"rows":rows_json}})).unwrap();
            rows(&reply, &settings)
        };
        assert_eq!(read(json!([row("a"), row("b")])).unwrap().len(), 2);
        assert!(read(json!([])).is_none());
        assert!(read(json!([row("b")])).is_none());
        assert!(read(json!([row("a"), row("b"), row("d")])).is_none());
        for (key, value) in [
            ("blocks", json!(0)),
            ("late", json!(11)),
            ("p95_us", json!(0)),
            ("peak_us", json!(1)),
            ("peak_dbfs", Value::Null),
        ] {
            let mut bad = row("a");
            bad[key] = value;
            assert!(read(json!([bad, row("b")])).is_none(), "{key}");
        }
        assert!(rows(br#"{"Err":"/private/path"}"#, &settings).is_none());
        assert!(rows(b"", &settings).is_none());
    }
}
