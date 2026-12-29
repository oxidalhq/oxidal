// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Renders the reference phrase on a render thread, as live playback does. The
//! owner waits for each short run of blocks before its upkeep, so lock waits
//! never enter the timing.
use super::{BankChoice, Report, Request, Row, Tally, check_bank, scene_tour, switch_tour};
use crate::{ResidentSet, protocol::*, render::SharedRig};
use oxidal_audio::{
    StreamConfig,
    reference::{ReferenceReading, SETTLE_SECONDS},
    tools::{HostSignal, HostUtility},
};
use oxidal_lv2::World;
use oxidal_presets::BundleStore;
use std::{
    path::Path,
    sync::mpsc::{Receiver, SyncSender, sync_channel},
    time::{Duration, Instant},
};

const PEAK_DB: f32 = -18.0;
/// Metered after the reference meter's own settling second.
const SIGNAL_SECONDS: f32 = 1.0;
/// Longest wait for a change. Scene fades and rig switches last up to a second.
const CHANGE_SECONDS: usize = 5;
/// The live worker renders this many silent blocks before it opens the stream.
const WARM_BLOCKS: usize = 8;

type Rendered = Result<(Tally, ReferenceReading), String>;

/// Measure in a fresh worker process. The calling thread becomes the owner of
/// every native engine, and the render mode applies to the whole process.
pub fn measure(root: &Path, request: Request) -> Result<Report, String> {
    crate::render::enable_background_render();
    let world = World::discover()?;
    let store = BundleStore::new(root.join("bundles"));
    // Keep the period's pace, like the loudness worker, unless nothing is playing.
    let paced = std::env::var_os("OXIDAL_MEASURE_UNPACED").is_none();
    screen(&store, &world, Some(root), request, paced)
}

fn screen(
    store: &BundleStore,
    world: &World,
    root: Option<&Path>,
    request: Request,
    paced: bool,
) -> Result<Report, String> {
    let Request {
        mut settings,
        processing,
        bank,
    } = request;
    settings.midi = None;
    let prepared: Vec<_> = settings
        .prepared
        .iter()
        .map(|choice| choice.revision.clone())
        .collect();
    check_bank(&bank, &settings.revision, &prepared)?;
    let rig = SharedRig::new(ResidentSet::new_with_processing(
        store,
        world,
        &settings,
        BUFFER_BUDGET,
        root,
        processing.as_ref(),
        None,
    )?);
    let (task, tasks) = sync_channel(1);
    let (done, results) = sync_channel(1);
    std::thread::scope(|scope| {
        let (shared, stream) = (&rig, &settings.stream);
        scope.spawn(move || {
            if let Err(error) = render(shared, stream, paced, &tasks, &done) {
                let _ = done.send(Err(error));
            }
        });
        // Consumed here: dropping its sender ends the render thread.
        Bench {
            rig: shared,
            task,
            results,
        }
        .run(&settings, &prepared, &bank)
    })
}

/// About 10 ms of blocks, the live owner's upkeep interval.
fn run_blocks(stream: &StreamConfig) -> usize {
    let input = &stream.input;
    input
        .sample_rate
        .div_ceil(100)
        .div_ceil(input.period_frames) as usize
}

fn render(
    rig: &SharedRig,
    stream: &StreamConfig,
    paced: bool,
    tasks: &Receiver<(Tally, bool)>,
    done: &SyncSender<Rendered>,
) -> Result<(), String> {
    let rate = stream.input.sample_rate;
    let frames = stream.input.period_frames as usize;
    let period = Duration::from_secs_f64(frames as f64 / f64::from(rate));
    let reference = HostUtility::Reference {
        enabled: true,
        peak_db: PEAK_DB,
    };
    let mut host = HostSignal::new(rate, false, stream.levels);
    host.command(reference.clone());
    let (mut left, mut right) = (vec![0.0; frames], vec![0.0; frames]);
    let (mut out_left, mut out_right) = (left.clone(), left.clone());
    for _ in 0..WARM_BLOCKS {
        rig.render(&[&left, &right], &mut [&mut out_left, &mut out_right])?;
    }
    while let Ok((mut tally, restart)) = tasks.recv() {
        if restart {
            host.command(reference.clone());
        }
        for _ in 0..run_blocks(stream) {
            let began = Instant::now();
            host.input(&mut left, &mut right);
            let started = Instant::now();
            rig.render(&[&left, &right], &mut [&mut out_left, &mut out_right])?;
            let us = started.elapsed().as_secs_f64() * 1e6;
            tally.add(us, &mut out_left, &mut out_right);
            // Meters the output in the stream's own channel mode, then mutes it.
            host.output(&mut out_left, &mut out_right);
            if paced {
                std::thread::sleep(period.saturating_sub(began.elapsed()));
            }
        }
        let reading = host.state().reference.ok_or("Reference phrase stopped")?;
        if done.send(Ok((tally, reading))).is_err() {
            break;
        }
    }
    Ok(())
}

/// The owner's side: every control, readback and upkeep call.
struct Bench<'a> {
    rig: &'a SharedRig,
    task: SyncSender<(Tally, bool)>,
    results: Receiver<Rendered>,
}

impl Bench<'_> {
    fn run(
        self,
        settings: &StartRig,
        prepared: &[String],
        bank: &[BankChoice],
    ) -> Result<Report, String> {
        let stream = &settings.stream;
        let rate = stream.input.sample_rate as usize;
        let period = stream.input.period_frames as usize;
        let run = run_blocks(stream);
        let change_runs = (CHANGE_SECONDS * rate).div_ceil(run * period);
        // One spare second covers the runs that straddle each boundary.
        let measured = SETTLE_SECONDS as usize + SIGNAL_SECONDS as usize + 1;
        let tally = Tally::new(
            period as f64 * 1e6 / rate as f64,
            stream.levels.mono,
            change_runs * run + (measured * rate).div_ceil(period),
        );
        let mut rows = Vec::new();
        // Recalling the playing rig's own bank entry selects its scene, so every
        // later return to this rig finds the same sound, even in its tail.
        let start = bank.first();
        if let Some(scene) = start.and_then(|choice| choice.scene.as_ref()) {
            self.rig
                .lock("scene")
                .active_mut()
                .select_starting_scene(scene.clone())
                .map_err(|error| format!("Scene {scene}: {error}"))?;
        }
        let mut tally = self.row(tally, change_runs, None, &mut rows, &|rig| {
            start.map_or(Ok(true), |choice| arrived(rig, choice))
        })?;
        if prepared.is_empty() {
            let state = self.rig.lock("scene list").snapshot();
            let scenes = state
                .scenes
                .map(|all| all.scenes.into_iter().map(|scene| scene.id).collect())
                .unwrap_or_default();
            for scene in scene_tour(scenes, state.scene.as_deref()) {
                let named = |error: String| format!("Scene {scene}: {error}");
                self.rig
                    .lock("scene")
                    .active_mut()
                    .select_starting_scene(scene.clone())
                    .map_err(named)?;
                tally = self
                    .row(tally, change_runs, None, &mut rows, &|rig| {
                        rig.active_mut().starting_scene_ready(&scene)
                    })
                    .map_err(named)?;
            }
        } else {
            let mut from = settings.revision.clone();
            for target in switch_tour(&settings.revision, prepared) {
                let named = |error: String| format!("Switch to {target}: {error}");
                let choice = bank
                    .iter()
                    .find(|choice| choice.revision == target)
                    .ok_or_else(|| named("No bank choice".into()))?;
                self.switch(choice, stream.input.sample_rate)
                    .map_err(named)?;
                tally = self
                    .row(tally, change_runs, Some(from), &mut rows, &|rig| {
                        arrived(rig, choice)
                    })
                    .map_err(named)?;
                from = target;
            }
        }
        Ok(Report { rows })
    }

    /// The live bank recall between the actual prepared rigs.
    fn switch(&self, choice: &BankChoice, rate: u32) -> Result<(), String> {
        let mut rig = self.rig.lock("switch");
        let state = rig.snapshot();
        let command = SwitchCommand {
            session: state.session,
            expected_revision: state.revision,
            revision: choice.revision.clone(),
            fade_frames: (rate * u32::from(choice.fade_ms) / 1000).max(2),
        };
        rig.switch_with_scene(command, choice.scene.clone())
    }

    /// Follow a requested change until it is `ready`, then meter the settled sound.
    fn row(
        &self,
        mut tally: Tally,
        change_runs: usize,
        from: Option<String>,
        rows: &mut Vec<Row>,
        ready: &dyn Fn(&mut ResidentSet) -> Result<bool, String>,
    ) -> Result<Tally, String> {
        let mut waited = 0;
        while !self.check(ready)? {
            if waited == change_runs {
                return Err(format!(
                    "The change did not finish in {CHANGE_SECONDS} seconds"
                ));
            }
            (tally, _) = self.advance(tally, false)?;
            waited += 1;
        }
        let mut reading;
        (tally, reading) = self.advance(tally, true)?;
        while reading.seconds < SIGNAL_SECONDS {
            (tally, reading) = self.advance(tally, false)?;
        }
        if !self.check(ready)? {
            return Err("The selected sound did not hold".into());
        }
        let state = self.rig.lock("readback").snapshot();
        // A failure in a tail or sleeping branch leaves the output playing.
        if let Some(error) = state.prepared.iter().find_map(|rig| rig.error.as_ref()) {
            return Err(format!("A prepared rig failed: {error}"));
        }
        if state.branch_sleep.is_some_and(|sleep| {
            sleep
                .branches
                .iter()
                .any(|branch| branch.phase == BranchSleepPhase::Failed)
        }) {
            return Err("A sleeping branch failed".into());
        }
        rows.push(tally.finish(state.source_revision, state.scene, from, reading.lufs));
        Ok(tally)
    }

    fn check(
        &self,
        ready: &dyn Fn(&mut ResidentSet) -> Result<bool, String>,
    ) -> Result<bool, String> {
        let mut rig = self.rig.lock("readiness");
        ready(&mut rig)
    }

    /// One run of blocks, then the live owner's upkeep. `restart` plays the
    /// phrase from the top with a fresh loudness reading.
    fn advance(&self, tally: Tally, restart: bool) -> Rendered {
        // A stopped render thread leaves its reason in the results.
        let _ = self.task.send((tally, restart));
        let rendered = self
            .results
            .recv()
            .map_err(|_| "Performance render stopped")??;
        let dispatcher = self.rig.lock("dispatcher").dispatcher();
        if let Some(dispatcher) = dispatcher {
            dispatcher.pump().map_err(|e| e.to_string())?;
        }
        self.rig.tick()?;
        Ok(rendered)
    }
}

/// The chosen rig is playing alone, in its chosen scene.
fn arrived(rig: &mut ResidentSet, choice: &BankChoice) -> Result<bool, String> {
    if rig.switching() {
        return Ok(false);
    }
    if let Some(error) = rig.take_switch_error() {
        return Err(error);
    }
    let active = rig.active_mut();
    if active.source_revision() != choice.revision {
        return Err("The previous rig is still playing".into());
    }
    match &choice.scene {
        Some(scene) => active.starting_scene_ready(scene),
        None => Ok(true),
    }
}

#[cfg(all(test, feature = "qualification"))]
mod tests {
    use super::*;
    use serde_json::{Value, json};

    const FRAMES: u32 = 64;

    struct Library {
        root: std::path::PathBuf,
        store: BundleStore,
    }
    impl Library {
        fn new(name: &str) -> Self {
            let root = std::env::temp_dir()
                .join(format!("oxidal-performance-{name}-{}", std::process::id()));
            let store = BundleStore::new(root.clone());
            Self { root, store }
        }
        fn save(&self, manifest: &Value) -> String {
            let bytes = serde_json::to_vec(manifest).unwrap();
            let bundle = oxidal_presets::Bundle::from_parts(bytes, Default::default()).unwrap();
            self.store.save(&bundle).unwrap()
        }
        fn screen(&self, revisions: &[String], mono: bool) -> Result<Report, String> {
            self.screen_bank(revisions, mono, bank(revisions))
        }
        fn screen_bank(
            &self,
            revisions: &[String],
            mono: bool,
            bank: Vec<BankChoice>,
        ) -> Result<Report, String> {
            let world = World::bundle(oxidal_lv2::qualification_bundle()).unwrap();
            let request = Request {
                settings: settings(revisions, mono),
                processing: None,
                bank,
            };
            screen(&self.store, &world, None, request, false)
        }
    }
    impl Drop for Library {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.root);
        }
    }

    fn bank(revisions: &[String]) -> Vec<BankChoice> {
        let rigs = if revisions.len() > 1 { revisions } else { &[] };
        rigs.iter()
            .map(|revision| BankChoice {
                revision: revision.clone(),
                scene: None,
                fade_ms: 10,
            })
            .collect()
    }

    fn settings(revisions: &[String], mono: bool) -> StartRig {
        let probe = |direction| oxidal_audio::AudioProbe {
            endpoint: "nonexistent-performance-device".into(),
            direction,
            sample_rate: 48000,
            channels: 2,
            format: oxidal_audio::SampleFormat::Float,
            period_frames: FRAMES,
            periods: 3,
        };
        StartRig {
            active_position: 0,
            revision: revisions[0].clone(),
            recall: None,
            prepared: revisions[1..]
                .iter()
                .map(|revision| PreparedRecall {
                    revision: revision.clone(),
                    recall: None,
                })
                .collect(),
            midi: None,
            stream: StreamConfig {
                hear_yourself: false,
                levels: oxidal_audio::tools::HostLevels {
                    mono,
                    ..Default::default()
                },
                input: probe(oxidal_audio::Direction::Capture),
                output: probe(oxidal_audio::Direction::Playback),
                input_map: [0, 1],
                output_map: [0, 1],
                venue: None,
            },
        }
    }

    fn edge(from: &str, a: u8, to: &str, b: u8) -> Value {
        json!({"from":{"node":from,"port":a},"to":{"node":to,"port":b}})
    }

    fn rig(name: &str, plugin: &str, gain: f64) -> Value {
        json!({"format":"oxidal.preset","formatVersion":1,
            "id":"68448a6d-0168-4fc8-b337-c12959165271","name":name,
            "tone3000":{"instances":[]},"resources":[],"extensions":{},"requiredExtensions":[],
            "oxidal":{"graph":{"nodes":[
                {"id":"in","kind":"input","audioInputs":0,"audioOutputs":2},
                {"id":"fx","kind":"lv2","audioInputs":2,"audioOutputs":2,"instance":"fx","bypassed":false},
                {"id":"out","kind":"output","audioInputs":2,"audioOutputs":0}],
                "edges":[edge("in",0,"fx",0),edge("in",1,"fx",1),edge("fx",0,"out",0),edge("fx",1,"out",1)]},
            "lv2":[{"id":"fx","pluginUri":plugin,"controls":{"gain":gain,"feedback":0},
                "assets":[],"requiredFeatures":[]}],"recall":{"tails":"cut"}}})
    }

    fn scenes() -> Value {
        let key = oxidal_presets::manifest::SCENES_EXTENSION;
        let scene = |id: &str, a: f64, b: f64| {
            json!({"id":id,"name":id,"gains":[
                {"node":"merge","port":0,"value":a},{"node":"merge","port":1,"value":b}]})
        };
        json!({"format":"oxidal.preset","formatVersion":1,
            "id":"0b8f8d4e-9a39-4a43-a0f2-3c8f3b6d9a12","name":"Scenes",
            "tone3000":{"instances":[]},"resources":[],"requiredExtensions":[key],
            "extensions":{key:{"fade_ms":10,"scenes":[scene("a",1.0,0.0),scene("b",0.0,0.5)]}},
            "oxidal":{"graph":{"nodes":[
                {"id":"in","kind":"input","audioInputs":0,"audioOutputs":2},
                {"id":"split","kind":"split","audioInputs":1,"audioOutputs":2},
                {"id":"merge","kind":"merge","audioInputs":2,"audioOutputs":1,"inputGains":[1.0,0.0]},
                {"id":"out","kind":"output","audioInputs":2,"audioOutputs":0}],
                "edges":[edge("in",0,"split",0),edge("split",0,"merge",0),edge("split",1,"merge",1),
                    edge("merge",0,"out",0),edge("in",1,"out",1)]},
            "lv2":[],"recall":{"tails":"cut"}}})
    }

    fn check_row(row: &Row) {
        // Two seconds of 64-frame blocks, plus the transition.
        assert!((1500..2000).contains(&row.blocks), "{row:?}");
        assert!(0.0 < row.p95_us && row.p95_us <= row.peak_us, "{row:?}");
        assert!(row.late <= row.blocks && row.invalid == 0, "{row:?}");
        assert!((-40.0..0.0).contains(&row.peak_dbfs), "{row:?}");
    }

    fn drop_db(rows: &[Row], loud: usize, quiet: usize) -> f32 {
        rows[loud].lufs.unwrap() - rows[quiet].lufs.unwrap()
    }

    #[test]
    fn prepared_rigs_switch_both_ways_and_reach_every_target() {
        let library = Library::new("switch");
        let contract = "urn:oxidal:test:contract";
        let ids: Vec<String> = [("A", 1.0), ("B", 0.5), ("C", 0.25)]
            .map(|(name, gain)| library.save(&rig(name, contract, gain)))
            .into();
        let stored = library.store.list().unwrap();
        let rows = library.screen(&ids, false).unwrap().rows;
        let [a, b, c] = [&ids[0], &ids[1], &ids[2]];
        let path: Vec<_> = rows
            .iter()
            .map(|r| (r.from.as_ref(), &r.revision))
            .collect();
        assert_eq!(
            path,
            [
                (None, a),
                (Some(a), b),
                (Some(b), c),
                (Some(c), a),
                (Some(a), c),
                (Some(c), b),
                (Some(b), a),
            ]
        );
        rows.iter().for_each(check_row);
        assert!((drop_db(&rows, 0, 1) - 6.02).abs() < 0.05);
        assert!((drop_db(&rows, 0, 2) - 12.04).abs() < 0.05);
        assert!(drop_db(&rows, 0, 6).abs() < 0.05);
        assert_eq!(library.store.list().unwrap(), stored);
    }

    #[test]
    fn bank_switches_use_each_entrys_scene_and_fade() {
        let library = Library::new("bank");
        let plain = library.save(&rig("Plain", "urn:oxidal:test:contract", 1.0));
        let scened = library.save(&scenes());
        for ids in [
            [plain.clone(), scened.clone()],
            [scened.clone(), plain.clone()],
        ] {
            let mut choices = bank(&ids);
            // The rig saves scene "a" first. The bank asks for "b".
            for choice in choices.iter_mut().filter(|c| c.revision == scened) {
                choice.scene = Some("b".into());
                choice.fade_ms = 250;
            }
            let rows = library.screen_bank(&ids, false, choices).unwrap().rows;
            assert_eq!(rows.len(), 5);
            rows.iter().for_each(check_row);
            for row in &rows {
                let wanted = (row.revision == scened).then_some("b");
                assert_eq!(row.scene.as_deref(), wanted);
            }
            // 240 ms more fade is 180 blocks, less the rounding to whole runs.
            let blocks = |revision: &str| {
                let switch = |r: &&Row| r.from.is_some() && r.revision == revision;
                rows.iter().find(switch).unwrap().blocks
            };
            assert!(blocks(&scened) > blocks(&plain) + 150, "{rows:?}");
        }

        let ids = [plain, scened];
        for (index, scene, reason) in [(0, "b", "no scenes"), (1, "gone", "Unknown rig scene")] {
            let mut choices = bank(&ids);
            choices[index].scene = Some(scene.into());
            let error = library.screen_bank(&ids, false, choices).unwrap_err();
            assert!(error.contains(reason), "{error}");
        }
        let error = library.screen_bank(&ids, false, vec![]).unwrap_err();
        assert!(error.contains("do not match"), "{error}");
    }

    #[test]
    fn one_rig_plays_every_scene_in_mono_and_returns() {
        let library = Library::new("scenes");
        let id = library.save(&scenes());
        let rows = library.screen(&[id], true).unwrap().rows;
        let names: Vec<_> = rows.iter().map(|row| row.scene.as_deref()).collect();
        assert_eq!(names, [Some("a"), Some("b"), Some("a")]);
        assert!(rows.iter().all(|row| row.from.is_none()));
        rows.iter().for_each(check_row);
        // Halving one side lowers the mono fold to three quarters.
        assert!((drop_db(&rows, 0, 1) - 2.5).abs() < 0.05);
        assert!(drop_db(&rows, 0, 2).abs() < 0.05);
    }

    #[test]
    fn failed_output_and_processing_for_several_rigs_are_refused() {
        let library = Library::new("refused");
        // This fixture returns NaN at a gain of two.
        let bad = library.save(&rig("NaN", "urn:oxidal:test:sleep-tail", 2.0));
        let error = library
            .screen(std::slice::from_ref(&bad), false)
            .unwrap_err();
        assert!(error.contains("onfinite"), "{error}");

        let other = library.save(&rig("Other", "urn:oxidal:test:contract", 1.0));
        let world = World::bundle(oxidal_lv2::qualification_bundle()).unwrap();
        let ids = [bad, other];
        let request = Request {
            settings: settings(&ids, false),
            processing: Some(Default::default()),
            bank: bank(&ids),
        };
        let error = screen(&library.store, &world, None, request, false).unwrap_err();
        assert!(error.contains("single rig"), "{error}");
    }
}
