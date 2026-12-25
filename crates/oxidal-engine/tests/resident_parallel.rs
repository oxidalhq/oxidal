// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

#![cfg(feature = "qualification")]
//! Serial/parallel signal equivalence over real LV2 histories and rapid recalls.
use oxidal_engine::{
    ResidentSet,
    protocol::{PreparedRecall, StartRig, SwitchCommand},
};
use oxidal_lv2::World;
use oxidal_presets::{Bundle, BundleStore};
use serde_json::json;
use std::collections::BTreeMap;

fn echo(name: &str, preserve: bool) -> Bundle {
    let edge = |a, ap, b, bp| json!({"from":{"node":a,"port":ap},"to":{"node":b,"port":bp}});
    let value = json!({"format":"oxidal.preset","formatVersion":1,
        "id":"68448a6d-0168-4fc8-b337-c12959165271","name":name,
        "tone3000":{"instances":[]},"resources":[],"extensions":{},"requiredExtensions":[],
        "oxidal":{"graph":{"nodes":[
            {"id":"in","kind":"input","audioInputs":0,"audioOutputs":2},
            {"id":"fx","kind":"lv2","audioInputs":2,"audioOutputs":2,"instance":"fx","bypassed":false},
            {"id":"out","kind":"output","audioInputs":2,"audioOutputs":0}],
            "edges":[edge("in",0,"fx",0),edge("in",1,"fx",1),edge("fx",0,"out",0),edge("fx",1,"out",1)]},
        "lv2":[{"id":"fx","pluginUri":"urn:oxidal:test:contract","controls":{"gain":1,"feedback":0.9},"assets":[],"requiredFeatures":[]}],
        "recall":{"tails":if preserve {"preserve"} else {"cut"}}}});
    Bundle::from_parts(serde_json::to_vec(&value).unwrap(), BTreeMap::new()).unwrap()
}
fn settings(revisions: &[String]) -> StartRig {
    let input = oxidal_audio::AudioProbe {
        endpoint: "hw:CARD=Qualification,DEV=0".into(),
        direction: oxidal_audio::Direction::Capture,
        sample_rate: 48000,
        channels: 2,
        format: oxidal_audio::SampleFormat::S16,
        period_frames: 64,
        periods: 3,
    };
    let mut output = input.clone();
    output.direction = oxidal_audio::Direction::Playback;
    StartRig {
        active_position: 0,
        midi: None,
        revision: revisions[0].clone(),
        recall: None,
        prepared: revisions[1..]
            .iter()
            .map(|revision| PreparedRecall {
                revision: revision.clone(),
                recall: None,
            })
            .collect(),
        stream: oxidal_audio::StreamConfig {
            levels: Default::default(),
            hear_yourself: true,
            input,
            output,
            input_map: [0, 1],
            output_map: [0, 1],
            venue: None,
        },
    }
}
fn switch(rig: &mut ResidentSet, revision: &str, fade_frames: u32) {
    let state = rig.snapshot();
    rig.switch(SwitchCommand {
        session: state.session,
        expected_revision: state.revision,
        revision: revision.into(),
        fade_frames,
    })
    .unwrap();
}

#[test]
fn five_parallel_residents_match_serial_pcm_through_mixed_recalls() {
    let world = World::bundle(oxidal_lv2::qualification_bundle()).unwrap();
    let root = std::env::temp_dir().join(format!("oxidal-parallel-{}", std::process::id()));
    let store = BundleStore::new(root.clone());
    let revisions: Vec<_> = (0..5)
        .map(|i| {
            store
                .save(&echo(&format!("Voice {i}"), i % 2 == 0))
                .unwrap()
        })
        .collect();
    // This integration binary contains only this test, so the serial graph is
    // constructed before the process-wide render-thread mode is enabled.
    let mut serial =
        ResidentSet::new(&store, &world, &settings(&revisions), 32 * 1024 * 1024).unwrap();
    oxidal_engine::render::enable_render_thread();
    let mut parallel =
        ResidentSet::new(&store, &world, &settings(&revisions), 32 * 1024 * 1024).unwrap();
    let mut cursor = 0;
    for block in 0..10_000 {
        // Include both sub-block fades and the 10 ms bank default, crossing
        // callback boundaries while previous returns are still rendering.
        let (every, fade) = if block < 5000 { (3, 17) } else { (9, 480) };
        if block % every == every - 1 && !serial.switching() {
            cursor = (cursor + 1) % revisions.len();
            switch(&mut serial, &revisions[cursor], fade);
            switch(&mut parallel, &revisions[cursor], fade);
        }
        let input: Vec<f32> = (0..64)
            .map(|i| {
                if block % 11 < 5 {
                    ((block * 64 + i) as f32 * 0.013).sin() * 0.1
                } else {
                    0.0
                }
            })
            .collect();
        let (mut sl, mut sr, mut pl, mut pr) = ([0.0; 64], [0.0; 64], [0.0; 64], [0.0; 64]);
        serial
            .process(&[&input, &input], &mut [&mut sl, &mut sr])
            .unwrap();
        parallel
            .process(&[&input, &input], &mut [&mut pl, &mut pr])
            .unwrap();
        assert_eq!(sl, pl, "left PCM differed at block {block}");
        assert_eq!(sr, pr, "right PCM differed at block {block}");
        assert_eq!(serial.switching(), parallel.switching());
    }
    drop((serial, parallel));
    // Keep this in the same test because enabling the render thread is
    // process-wide and the serial comparison must run first.
    check_failed_switch(&store, &world);
    check_bank_status(&store, &world);
    std::fs::remove_dir_all(root).unwrap();
}

// A bank plus the user's modified rig gives an odd final maintenance batch.
// Finish each status after a switch so a stale index cannot leak into it.
fn check_bank_status(store: &BundleStore, world: &World) {
    use oxidal_engine::render::SharedRig;
    let revisions: Vec<_> = (0..33)
        .map(|i| store.save(&echo(&format!("Stage {i}"), true)).unwrap())
        .collect();
    let mut start = settings(&revisions);
    // Simulate restarting with the third rig sounding on a helper thread.
    start.select_prepared(1);
    assert_eq!(start.active_position, 2);
    start.stream.input.periods = 4;
    start.stream.output.periods = 4;
    let shared = SharedRig::new(ResidentSet::new(store, world, &start, 32 * 1024 * 1024).unwrap());
    for offset in 0..revisions.len() {
        let index = (start.active_position + offset) % revisions.len();
        let polled = shared.lock("status").into_snapshot();
        let captured = shared.lock("status").capture_snapshot();
        let next = (index + 1) % revisions.len();
        switch(&mut shared.lock("switch"), &revisions[next], 480);
        for block in 0..10 {
            shared
                .render_live(
                    block * 64,
                    &[&[0.1; 64], &[0.1; 64]],
                    &mut [&mut [0.; 64], &mut [0.; 64]],
                )
                .unwrap();
            if block % 8 == 0 {
                shared.tick().unwrap();
            }
        }
        let snapshot = captured();
        assert_eq!(
            serde_json::to_value(&polled).unwrap(),
            serde_json::to_value(&snapshot).unwrap()
        );
        assert_eq!(snapshot.source_revision, revisions[index]);
        assert_eq!(snapshot.prepared.len(), 32);
        assert!(
            snapshot
                .prepared
                .iter()
                .all(|r| !r.modified && r.error.is_none())
        );
        assert!(
            snapshot
                .prepared
                .iter()
                .map(|r| &r.revision)
                .eq(revisions.iter().filter(|r| **r != revisions[index]))
        );
        assert_eq!(
            shared.lock("status").snapshot().source_revision,
            revisions[next]
        );
    }
}

// Only the candidate overflows, on the last sample of its first live block.
// The previous send must not be faded and the older echo must advance once.
fn check_failed_switch(store: &BundleStore, world: &World) {
    let mut candidate: serde_json::Value =
        serde_json::from_slice(echo("Fail", true).manifest_bytes()).unwrap();
    candidate["oxidal"]["lv2"][0]["controls"]["gain"] = json!(2);
    let bad = Bundle::from_parts(serde_json::to_vec(&candidate).unwrap(), BTreeMap::new()).unwrap();
    let revisions = [
        store.save(&echo("Tail", true)).unwrap(),
        store.save(&echo("Active", true)).unwrap(),
        store.save(&bad).unwrap(),
    ];
    let prepare =
        || ResidentSet::new(store, world, &settings(&revisions), 32 * 1024 * 1024).unwrap();
    let (mut reference, mut test) = (prepare(), prepare());
    let block = |set: &mut ResidentSet, input: &[f32; 64]| {
        let (mut left, mut right) = ([0.0; 64], [0.0; 64]);
        set.process(&[input, &[0.1; 64]], &mut [&mut left, &mut right])
            .unwrap();
        (left, right)
    };
    for rig in [&mut reference, &mut test] {
        block(rig, &[0.25; 64]);
        switch(rig, &revisions[1], 64);
        block(rig, &[0.25; 64]);
        assert!(rig.snapshot().prepared.iter().any(|p| p.tail));
    }
    switch(&mut test, &revisions[2], 64);
    let mut trigger = [0.125; 64];
    trigger[63] = f32::MAX * 0.75;
    assert_eq!(block(&mut test, &trigger), block(&mut reference, &trigger));
    assert!(test.take_switch_error().is_some());
    assert_eq!(test.snapshot().source_revision, revisions[1]);
    assert_eq!(
        block(&mut test, &[0.0; 64]),
        block(&mut reference, &[0.0; 64])
    );
}
