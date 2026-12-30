// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Capture edits on a rig that another thread is playing.
use super::*;
use crate::{
    ResidentSet,
    protocol::{AuthoringCommand, StartRig},
    render::SharedRig,
};
use oxidal_audio::lifecycle::{ModelAssignment, ModelOperation, ModelPhase};
use oxidal_audio::structure::{AuthoringAction, LiveGesture};
use serde_json::json;
use std::{
    path::Path,
    rc::Rc,
    sync::atomic::{AtomicBool, AtomicU64, Ordering},
    time::Duration,
};

type Fallible = Result<(), Box<dyn std::error::Error>>;

fn rig(root: &Path) -> Result<ResidentSet, Box<dyn std::error::Error>> {
    let mut engine = oxidal_tone3000::Engine::new(48000.0, 64)?;
    engine.load_local_model(Path::new(&std::env::var("OXIDAL_TONE3000_TEST_MODEL")?))?;
    engine.wait_ready()?;
    let bytes = engine.save_preset("amp")?;
    let edge = |a: &str, ap: usize, b: &str, bp: usize| json!({"from":{"node":a,"port":ap},"to":{"node":b,"port":bp}});
    let value = json!({"format":"oxidal.preset","formatVersion":1,"id":"68448a6d-0168-4fc8-b337-c12959165271","name":"Live edits",
        "tone3000":{"instances":[{"id":"amp","preset":"preset","profile":crate::native_profile_id()?}]},
        "resources":[{"id":"preset","path":"native/amp.t3kpreset","kind":"tone3000-preset","bytes":bytes.len(),"sha256":oxidal_presets::inspect(&bytes)?.sha256}],
        "extensions":{},"requiredExtensions":[],
        "oxidal":{"graph":{"nodes":[
            {"id":"in","kind":"input","audioInputs":0,"audioOutputs":2},
            {"id":"amp","kind":"tone3000","instance":"amp","audioInputs":2,"audioOutputs":2,"bypassed":false},
            {"id":"out","kind":"output","audioInputs":2,"audioOutputs":0}],
            "edges":[edge("in",0,"amp",0),edge("in",1,"amp",1),edge("amp",0,"out",0),edge("amp",1,"out",1)]},
            "lv2":[],"recall":{"tails":"cut"}}});
    let bundle = Bundle::from_parts(
        serde_json::to_vec(&value)?,
        [("preset".to_owned(), bytes)].into(),
    )?;
    let store = oxidal_presets::BundleStore::new(root.join("bundles"));
    let input = oxidal_audio::AudioProbe {
        endpoint: "hw:CARD=Qualification,DEV=0".into(),
        direction: oxidal_audio::Direction::Capture,
        sample_rate: 48000,
        channels: 2,
        format: oxidal_audio::SampleFormat::S16,
        period_frames: 64,
        periods: 4,
    };
    let mut output = input.clone();
    output.direction = oxidal_audio::Direction::Playback;
    let settings = StartRig {
        active_position: 0,
        midi: None,
        revision: store.save(&bundle)?,
        recall: None,
        prepared: vec![],
        stream: oxidal_audio::StreamConfig {
            levels: Default::default(),
            hear_yourself: true,
            input,
            output,
            input_map: [0, 1],
            output_map: [0, 1],
            venue: None,
        },
    };
    let world = oxidal_lv2::World::bundle(oxidal_lv2::qualification_bundle())?;
    Ok(ResidentSet::new(&store, &world, &settings, 1 << 24)?)
}

/// Send one edit as the worker does. Returns the blocks played while it ran,
/// or None if it was short enough to finish between two blocks.
fn send(
    owned: &Rc<SharedRig>,
    root: &Path,
    blocks: &AtomicU64,
    action: AuthoringAction,
) -> Result<Option<u64>, String> {
    let held = Rc::clone(owned);
    let mut rig = owned.lock("authoring");
    let snapshot = rig.active_mut().snapshot();
    let command = AuthoringCommand {
        session: snapshot.session.clone(),
        expected_revision: snapshot.revision,
        node: "amp".into(),
        action,
        scope: Default::default(),
    };
    let edit = rig.active_mut().start_live_edit(
        command,
        root,
        Rc::new(move |work| {
            let _rig = held.lock("silent load");
            work();
        }),
    )?;
    let Some(mut edit) = edit else {
        return Ok(None);
    };
    drop(rig);
    let before = blocks.load(Ordering::Acquire);
    edit.run();
    let played = blocks.load(Ordering::Acquire) - before;
    let mut rig = owned.lock("authoring");
    rig.session_mut(&snapshot.session)
        .ok_or("The edited rig is gone")?
        .finish_live_edit(edit)?;
    Ok(Some(played))
}
/// Turn one of the amp's own controls as the worker does. Returns what is
/// shown before and after the engine is read back.
fn turn(owned: &Rc<SharedRig>, parameter: &str, value: f64) -> Result<[(f64, String); 2], String> {
    let shown = |name: &str| {
        let snapshot = owned.lock("status").active_mut().snapshot();
        let control = snapshot
            .controls
            .iter()
            .find(|c| matches!(&c.target, Target::Native { parameter, .. } if parameter == name));
        control.map(|c| (c.value, c.display.clone())).unwrap()
    };
    let mut rig = owned.lock("control");
    let snapshot = rig.active_mut().snapshot();
    rig.active_mut().apply(ControlCommand {
        session: snapshot.session.clone(),
        expected_revision: snapshot.revision,
        target: Target::Native {
            node: "amp".into(),
            parameter: parameter.into(),
        },
        value,
        scope: Default::default(),
    })?;
    drop(rig);
    let before = shown(parameter);
    let mut reads = 0;
    loop {
        let keep_out = Rc::new(|_: &mut dyn FnMut()| panic!("reading renders nothing"));
        let started = owned
            .lock("read back")
            .active_mut()
            .start_read_back(keep_out);
        let Some(mut read) = started else { break };
        read.run();
        let session = read.session().to_owned();
        let mut rig = owned.lock("read back");
        rig.session_mut(&session)
            .ok_or("gone")?
            .finish_read_back(read)?;
        reads += 1;
    }
    assert_eq!(reads, 1, "one read for each change");
    Ok([before, shown(parameter)])
}
/// Choose another capture as the worker does. Returns the most blocks played
/// during one step.
fn swap(
    owned: &Rc<SharedRig>,
    root: &Path,
    blocks: &AtomicU64,
    operation: ModelOperation,
) -> Result<u64, String> {
    let keep_out = || -> oxidal_tone3000::KeepAudioOut {
        Rc::new(|_: &mut dyn FnMut()| panic!("a playing rig renders its own blocks"))
    };
    let mut rig = owned.lock("model");
    let snapshot = rig.active_mut().snapshot();
    let command = ModelCommand {
        session: snapshot.session.clone(),
        expected_revision: snapshot.revision,
        node: "amp".into(),
        operation,
    };
    let mut step = rig
        .active_mut()
        .start_live_model(command, root, keep_out())?;
    drop(rig);
    step.run();
    owned.lock("model").active_mut().finish_live_model(step)?;
    let (started, mut most) = (std::time::Instant::now(), 0);
    loop {
        // The regular tick must leave the change to the steps below.
        owned.tick()?;
        let changing = owned.lock("tick").changing_models();
        let Some(&index) = changing.first() else {
            return Ok(most);
        };
        let step = owned.lock("model").continue_live_model(index, keep_out())?;
        let mut step = step.ok_or("nothing to do")?;
        let before = blocks.load(Ordering::Acquire);
        step.run();
        most = most.max(blocks.load(Ordering::Acquire) - before);
        owned.lock("model").finish_live_model(index, step)?;
        if started.elapsed() > Duration::from_secs(20) {
            return Err("The swap never finished".into());
        }
        std::thread::sleep(Duration::from_millis(1));
    }
}
fn gain(owned: &SharedRig) -> (String, f64, String) {
    let snapshot = owned.lock("status").active_mut().snapshot();
    snapshot
        .controls
        .iter()
        .find_map(|c| match &c.target {
            Target::Native { parameter, .. } if parameter.ends_with(":inputGain") => {
                Some((parameter.clone(), c.value, c.display.clone()))
            }
            _ => None,
        })
        .expect("the capture has an input gain")
}

fn edit_while(playing: bool) -> Fallible {
    let root = std::env::temp_dir().join(format!("live-edits-{}-{playing}", std::process::id()));
    std::fs::create_dir_all(&root)?;
    crate::render::enable_render_thread();
    let owned = Rc::new(SharedRig::new(rig(&root)?));
    let shared = &*owned;
    let (stop, blocks) = (AtomicBool::new(false), AtomicU64::new(0));
    std::thread::scope(|scope| -> Fallible {
        let audio = scope.spawn(|| {
            let mut finite = true;
            while playing && !stop.load(Ordering::Acquire) {
                let left = [0.05_f32; 64];
                let (mut l, mut r) = ([0.0; 64], [0.0; 64]);
                shared
                    .render(&[&left, &left], &mut [&mut l, &mut r])
                    .unwrap();
                finite &= l.iter().chain(&r).all(|v| v.is_finite());
                blocks.fetch_add(1, Ordering::Release);
                std::thread::sleep(Duration::from_micros(500));
            }
            finite
        });
        let work = || -> Fallible {
            let (target, original, shown) = gain(shared);
            let edit = |edit| AuthoringAction::Gesture { edit };
            let (owner, token) = ("knob".to_owned(), "turn-1".to_owned());
            send(
                &owned,
                &root,
                &blocks,
                edit(LiveGesture::Begin {
                    owner: owner.clone(),
                    token: token.clone(),
                    target,
                }),
            )?;
            // Each step of a turn only sets the value.
            for sequence in 1..=20 {
                let value = 0.5 + sequence as f32 * 0.01;
                let step = edit(LiveGesture::Preview {
                    owner: owner.clone(),
                    token: token.clone(),
                    sequence,
                    value,
                });
                assert_eq!(send(&owned, &root, &blocks, step)?, None);
                assert_eq!(gain(shared).1, f64::from(value));
            }
            send(
                &owned,
                &root,
                &blocks,
                edit(LiveGesture::Commit {
                    owner,
                    token,
                    sequence: 21,
                    value: 0.75,
                }),
            )?;
            // The engine's own reading, not the quick one.
            assert_eq!(gain(shared).1, 0.75);
            assert_eq!(gain(shared).2, "12.0 dB");
            // Undo rebuilds the chain and waits for its model.
            let played = send(&owned, &root, &blocks, AuthoringAction::Undo)?;
            assert_eq!((gain(shared).1, gain(shared).2), (original, shown));
            assert!(!playing || played.is_some_and(|blocks| blocks > 0));
            send(&owned, &root, &blocks, AuthoringAction::Redo)?;
            assert_eq!(gain(shared).1, 0.75);
            // The amp's own controls show their value at once, and the
            // engine's words for it after the read.
            owned.lock("control").play_live();
            let [now, read] = turn(&owned, "outputLevel", 0.75)?;
            assert_eq!((now.0, read), (0.75, (0.75, "12.0 dB".into())));
            turn(&owned, "chainPanLinked", 1.0)?;
            let [_, left] = turn(&owned, "chainPanLeft", 0.25)?;
            assert_eq!(left, (0.25, "50% L".into()));
            let [now, right] = turn(&owned, "chainPanRight", 0.75)?;
            assert_eq!((now.0, right), (0.75, (0.75, "50% R".into())));
            let snapshot = owned.lock("status").active_mut().snapshot();
            let left = snapshot.controls.iter().find(|c| {
                matches!(&c.target, Target::Native { parameter, .. } if parameter == "chainPanLeft")
            });
            assert_eq!(left.unwrap().value, 0.25, "linked pans mirror each other");
            if playing {
                let changed = |owned: &SharedRig| {
                    let snapshot = owned.lock("status").active_mut().snapshot();
                    (snapshot.model_change.clone(), snapshot.models.clone())
                };
                let bytes = std::fs::read(std::env::var("OXIDAL_TONE3000_TEST_MODEL")?)?;
                let (asset, _) = oxidal_presets::ModelStore::new(root.join("audition-models"))
                    .stage_local("Another amp.nam", &bytes)?;
                let block = gain(shared).0;
                let block = block.split(':').nth(1).ok_or("no block")?.to_owned();
                let prepare = |asset: &str| ModelOperation::Prepare {
                    assignment: ModelAssignment {
                        target: block.clone(),
                        asset: asset.to_owned(),
                        insertion: None,
                    },
                };
                let played = swap(&owned, &root, &blocks, prepare(&asset))?;
                assert!(played > 0, "the rig plays while a swap is finished");
                let (change, models) = changed(shared);
                assert_eq!(change.unwrap().progress.phase, ModelPhase::Applied);
                assert_eq!(models[0].assignments[0].asset, asset);
                // One Undo takes the swap back, and the knob stays as it was.
                send(&owned, &root, &blocks, AuthoringAction::Undo)?;
                assert!(changed(shared).1.is_empty());
                assert_eq!(gain(shared).1, 0.75);
                // A capture that is not there changes nothing.
                swap(&owned, &root, &blocks, prepare(&"0".repeat(64)))?;
                assert_eq!(
                    changed(shared).0.unwrap().progress.phase,
                    ModelPhase::Failed
                );
                assert_eq!(gain(shared).1, 0.75);
            }
            // A refused edit leaves the rig as it was.
            let missing = AuthoringAction::Remove {
                block_id: "missing".into(),
            };
            assert!(send(&owned, &root, &blocks, missing).is_err());
            assert!(owned.lock("status").healthy());
            assert_eq!(gain(shared).1, 0.75);
            Ok(())
        };
        // A failed check must also end the audio thread.
        let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(work));
        stop.store(true, Ordering::Release);
        assert!(audio.join().unwrap(), "every block is a real number");
        result.unwrap_or_else(|panic| std::panic::resume_unwind(panic))
    })?;
    drop(Rc::into_inner(owned).ok_or("the rig is still held")?);
    std::fs::remove_dir_all(root)?;
    Ok(())
}

/// Render mode and the native engine belong to a whole process.
fn alone(name: &str, test: impl FnOnce() -> Fallible) -> Fallible {
    const CHILD: &str = "OXIDAL_LIVE_EDIT_TEST";
    if std::env::var_os(CHILD).is_some() {
        return test();
    }
    assert!(
        std::process::Command::new(std::env::current_exe()?)
            .env(CHILD, "1")
            .args([name, "--ignored"])
            .status()?
            .success()
    );
    Ok(())
}
#[test]
#[ignore = "requires the native adapter and OXIDAL_TONE3000_TEST_MODEL"]
fn a_playing_rig_keeps_playing_through_capture_edits() -> Fallible {
    alone("a_playing_rig_keeps_playing_through_capture_edits", || {
        edit_while(true)
    })
}
#[test]
#[ignore = "requires the native adapter and OXIDAL_TONE3000_TEST_MODEL"]
fn a_silent_rig_still_finishes_capture_edits() -> Fallible {
    alone("a_silent_rig_still_finishes_capture_edits", || {
        edit_while(false)
    })
}
