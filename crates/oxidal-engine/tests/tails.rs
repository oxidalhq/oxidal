// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

#![cfg(feature = "qualification")]
//! Signal-level regression for retained returns, not just transport continuity.
use oxidal_engine::{
    ResidentSet, Session,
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
fn switch(rig: &mut ResidentSet, revision: &str) {
    let state = rig.snapshot();
    rig.switch(SwitchCommand {
        session: state.session,
        expected_revision: state.revision,
        revision: revision.into(),
        fade_frames: 17,
    })
    .unwrap();
}

#[test]
fn outgoing_echo_matches_unswitched_decay_after_preset_recall() {
    let world = World::bundle(oxidal_lv2::qualification_bundle()).unwrap();
    for preserve in [false, true] {
        let root =
            std::env::temp_dir().join(format!("oxidal-tails-{}-{preserve}", std::process::id()));
        let store = BundleStore::new(root.clone());
        let a = store.save(&echo("Outgoing", preserve)).unwrap();
        let b = store.save(&echo("Incoming", true)).unwrap();
        let mut reference =
            Session::new(echo("Reference", true), &world, 48000.0, 64, 1 << 20).unwrap();
        let mut rig =
            ResidentSet::new(&store, &world, &settings(&[a, b.clone()]), 1 << 20).unwrap();
        for block in 0..40 {
            if block == 2 {
                switch(&mut rig, &b);
            }
            let mut input = [0.0; 64];
            if block == 0 {
                input[0] = 0.25;
            }
            let (mut l, mut r, mut expected, mut er) = ([0.0; 64], [0.0; 64], [0.0; 64], [0.0; 64]);
            reference
                .process(&[&input, &input], &mut [&mut expected, &mut er])
                .unwrap();
            rig.process(&[&input, &input], &mut [&mut l, &mut r])
                .unwrap();
            if preserve {
                for i in 0..64 {
                    assert!(
                        (l[i] - expected[i]).abs() < 1e-6,
                        "tail cut at block {block} sample {i}"
                    );
                    assert_eq!(l[i], r[i]);
                }
            } else if block > 4 {
                assert_eq!(l[0], 0.0);
                assert!(expected[0] > 0.0); // Negative control really distinguishes Cut.
            }
        }
        std::fs::remove_dir_all(root).unwrap();
    }
}

#[test]
fn rapid_a_b_c_and_return_to_a_do_not_duplicate_or_lose_tail_history() {
    let world = World::bundle(oxidal_lv2::qualification_bundle()).unwrap();
    let root = std::env::temp_dir().join(format!("oxidal-tails-rapid-{}", std::process::id()));
    let store = BundleStore::new(root.clone());
    let revisions: Vec<_> = ["A", "B", "C"]
        .iter()
        .map(|name| store.save(&echo(name, true)).unwrap())
        .collect();
    let mut rig = ResidentSet::new(&store, &world, &settings(&revisions), 1 << 20).unwrap();
    // Equal linear echo paths must sum to exactly one uninterrupted reference,
    // including when a still-ringing resident is selected again.
    let mut reference =
        Session::new(echo("Reference", true), &world, 48000.0, 64, 1 << 20).unwrap();
    for block in 0..2001 {
        if block > 0 {
            switch(&mut rig, &revisions[block % 3]);
        }
        let input: Vec<_> = (0..64)
            .map(|i| 0.01 * ((block * 64 + i) as f32 * 0.019).sin())
            .collect();
        let (mut l, mut r, mut e, mut er) = ([0.0; 64], [0.0; 64], [0.0; 64], [0.0; 64]);
        rig.process(&[&input, &input], &mut [&mut l, &mut r])
            .unwrap();
        reference
            .process(&[&input, &input], &mut [&mut e, &mut er])
            .unwrap();
        for i in 0..64 {
            assert!(
                (l[i] - e[i]).abs() < 2e-6,
                "recall {block} sample {i}: {} vs {}",
                l[i],
                e[i]
            );
        }
        assert!(!rig.switching());
    }
    std::fs::remove_dir_all(root).unwrap();
}

#[test]
fn returning_from_cut_preset_does_not_duck_an_already_ringing_target() {
    let world = World::bundle(oxidal_lv2::qualification_bundle()).unwrap();
    let root = std::env::temp_dir().join(format!("oxidal-tails-mixed-{}", std::process::id()));
    let store = BundleStore::new(root.clone());
    let a = store.save(&echo("Preserve", true)).unwrap();
    let b = store.save(&echo("Cut", false)).unwrap();
    let mut rig =
        ResidentSet::new(&store, &world, &settings(&[a.clone(), b.clone()]), 1 << 20).unwrap();
    let mut reference =
        Session::new(echo("Reference", true), &world, 48000.0, 64, 1 << 20).unwrap();
    for block in 0..40 {
        if block == 2 {
            switch(&mut rig, &b);
        }
        if block == 4 {
            switch(&mut rig, &a);
        }
        let mut input = [0.0; 64];
        if block == 0 {
            input[0] = 0.25;
        }
        let (mut l, mut r, mut e, mut er) = ([0.0; 64], [0.0; 64], [0.0; 64], [0.0; 64]);
        rig.process(&[&input, &input], &mut [&mut l, &mut r])
            .unwrap();
        reference
            .process(&[&input, &input], &mut [&mut e, &mut er])
            .unwrap();
        for i in 0..64 {
            assert!(
                (l[i] - e[i]).abs() < 1e-6,
                "mixed policy return cut at {block}:{i}"
            );
        }
    }
    std::fs::remove_dir_all(root).unwrap();
}

#[test]
fn inaudible_preserved_return_sleeps_but_remains_gapless_ready() {
    let world = World::bundle(oxidal_lv2::qualification_bundle()).unwrap();
    let root = std::env::temp_dir().join(format!("oxidal-tails-sleep-{}", std::process::id()));
    let store = BundleStore::new(root.clone());
    let a = store.save(&echo("Outgoing", true)).unwrap();
    let b = store.save(&echo("Incoming", true)).unwrap();
    let mut rig = ResidentSet::new(&store, &world, &settings(&[a, b.clone()]), 1 << 20).unwrap();
    for block in 0..1700 {
        if block == 2 {
            switch(&mut rig, &b);
        }
        let mut input = [0.0; 64];
        if block == 0 {
            input[0] = 0.25;
        }
        let (mut left, mut right) = ([0.0; 64], [0.0; 64]);
        rig.process(&[&input, &input], &mut [&mut left, &mut right])
            .unwrap();
    }
    let state = rig.snapshot();
    assert_eq!(state.source_revision, b);
    assert_eq!(state.prepared.len(), 1);
    assert!(!state.prepared[0].rendering);
    assert!(!state.prepared[0].tail);
    std::fs::remove_dir_all(root).unwrap();
}

/// Play one block into an effect that repeats it forever, switch away, then
/// report whether the outgoing rig still renders after three quiet seconds.
fn still_rendering_after_switch(name: &str, preserve: bool, first: [f32; 64]) -> bool {
    let world = World::bundle(oxidal_lv2::qualification_bundle()).unwrap();
    let root = std::env::temp_dir().join(format!(
        "oxidal-tails-{name}-{}-{preserve}",
        std::process::id()
    ));
    let store = BundleStore::new(root.clone());
    let mut held = echo("Outgoing", preserve).manifest().clone();
    let effect = &mut held.oxidal.as_mut().unwrap().lv2[0];
    effect.plugin_uri = "urn:oxidal:test:sleep-tail".into();
    effect.controls.insert("feedback".into(), 1.0);
    let held = Bundle::from_parts(serde_json::to_vec(&held).unwrap(), BTreeMap::new()).unwrap();
    let a = store.save(&held).unwrap();
    let b = store.save(&echo("Incoming", true)).unwrap();
    let mut rig = ResidentSet::new(&store, &world, &settings(&[a, b.clone()]), 1 << 20).unwrap();
    for block in 0..2300 {
        if block == 2 {
            switch(&mut rig, &b);
        }
        let input = if block == 0 { first } else { [0.0; 64] };
        let (mut left, mut right) = ([0.0; 64], [0.0; 64]);
        rig.process(&[&input, &input], &mut [&mut left, &mut right])
            .unwrap();
    }
    let state = rig.snapshot();
    assert_eq!(state.source_revision, b);
    std::fs::remove_dir_all(root).unwrap();
    state.prepared[0].tail
}

#[test]
fn a_capture_resting_on_a_tiny_constant_offset_ends_its_tail() {
    // Measured with two A2 captures after the reverb had died away: -1.38e-7,
    // about -137 dBFS, forever. It held up Prepare Bank until audio restarted.
    for preserve in [false, true] {
        assert!(
            !still_rendering_after_switch("offset", preserve, [-1.38e-7; 64]),
            "preserve {preserve}"
        );
    }
}

#[test]
fn a_held_sound_keeps_its_tail_even_when_very_quiet() {
    // One cycle per block at -110 dBFS: quiet, but moving, so still a sound.
    let tone = std::array::from_fn(|i| 3.0e-6 * (i as f32 * std::f32::consts::TAU / 64.0).sin());
    assert!(still_rendering_after_switch("tone", true, tone));
    // A held level well above any capture's offset.
    assert!(still_rendering_after_switch("level", true, [1.0e-4; 64]));
}

/// Every repeat of a preserved echo must arrive, however long the gap between
/// repeats. The second case takes its time from the device tempo.
#[test]
#[ignore = "requires the actual built stereo Echo LV2 bundle"]
fn a_long_echo_keeps_every_repeat_after_switching_away() {
    const URI: &str = "urn:oxidal:plugin:echo#stereo";
    let bundle = std::env::var_os("OXIDAL_ECHO_LV2_BUNDLE").expect("Echo test bundle");
    let world = World::bundle(std::path::Path::new(&bundle)).unwrap();
    let defaults: BTreeMap<String, f64> = world
        .plugins(48000.0)
        .unwrap()
        .into_iter()
        .find(|p| p.uri == URI)
        .unwrap()
        .ports
        .into_iter()
        .filter(|p| p.input && p.control)
        .map(|p| (p.symbol, f64::from(p.default.unwrap())))
        .collect();
    // Milliseconds, or one bar of four quarter notes at 60 BPM.
    for (name, changes, tempo) in [
        ("time", [("time", 2500.0), ("sync", 0.0)], None),
        ("tempo", [("division", 2.0), ("sync", 1.0)], Some(60.0)),
    ] {
        let root = std::env::temp_dir().join(format!("oxidal-echo-{name}-{}", std::process::id()));
        let store = BundleStore::new(root.clone());
        let mut manifest = echo("Long echo", true).manifest().clone();
        let effect = &mut manifest.oxidal.as_mut().unwrap().lv2[0];
        effect.plugin_uri = URI.into();
        effect.controls = defaults.clone();
        effect.controls.insert("mix".into(), 100.0);
        effect.controls.insert("feedback".into(), 60.0);
        for (symbol, value) in changes {
            effect.controls.insert(symbol.into(), value);
        }
        let long =
            Bundle::from_parts(serde_json::to_vec(&manifest).unwrap(), BTreeMap::new()).unwrap();
        // The next rig has no effects, so only the outgoing echo is heard.
        manifest.name = "Incoming".into();
        let rig = manifest.oxidal.as_mut().unwrap();
        rig.lv2.clear();
        rig.graph.nodes.retain(|node| node.id != "fx");
        rig.graph.edges.retain(|edge| edge.from.node == "in");
        for edge in &mut rig.graph.edges {
            edge.to.node = "out".into();
        }
        let plain =
            Bundle::from_parts(serde_json::to_vec(&manifest).unwrap(), BTreeMap::new()).unwrap();
        let a = store.save(&long).unwrap();
        let b = store.save(&plain).unwrap();
        let chosen = settings(&[a.clone(), b.clone()]);
        let mut rig = ResidentSet::new(&store, &world, &chosen, 1 << 24).unwrap();
        // The same echo, never switched away from.
        let mut reference = ResidentSet::new(&store, &world, &settings(&[a]), 1 << 24).unwrap();
        rig.set_host_tempo(Some(120.0), Some(oxidal_lv2::TapNote::Eighth));
        rig.set_host_tempo(tempo, None);
        rig.set_host_tempo(tempo, None);
        reference.set_host_tempo(tempo, None);
        let mut loudest = [0.0f32; 2];
        for block in 0..9000 {
            if block == 150 {
                switch(&mut rig, &b);
            }
            if matches!(block, 150 | 250 | 1000) {
                rig.set_host_tempo(tempo, None);
            }
            let input: [f32; 64] = std::array::from_fn(|i| {
                if block < 75 {
                    0.2 * ((block * 64 + i) as f32 * 0.03).sin()
                } else {
                    0.0
                }
            });
            let (mut l, mut r, mut e, mut er) = ([0.0; 64], [0.0; 64], [0.0; 64], [0.0; 64]);
            rig.process(&[&input, &input], &mut [&mut l, &mut r])
                .unwrap();
            reference
                .process(&[&input, &input], &mut [&mut e, &mut er])
                .unwrap();
            if block > 200 {
                for i in 0..64 {
                    assert!(
                        (l[i] - e[i]).abs() < 1e-6,
                        "{name}: repeat lost at block {block}: {} vs {}",
                        l[i],
                        e[i]
                    );
                }
                let half = usize::from(block > 5000);
                loudest[half] = e.iter().fold(loudest[half], |peak, v| peak.max(v.abs()));
            }
        }
        // Both halves of the wait really contained a repeat.
        assert!(loudest.iter().all(|peak| *peak > 1e-3), "{loudest:?}");
        std::fs::remove_dir_all(root).unwrap();
    }
}

#[test]
#[ignore = "Requires the Oxidal Pitch LV2 bundle"]
fn pitch_isolation_keeps_direct_audio_immediate_in_both_directions() {
    let path = std::env::var_os("OXIDAL_PITCH_LV2_BUNDLE").expect("Pitch bundle");
    let world = World::bundle(std::path::Path::new(&path)).unwrap();
    let root = std::env::temp_dir().join(format!("oxidal-pitch-bank-{}", std::process::id()));
    let store = BundleStore::new(root.clone());
    let make = |name: &str, enabled: bool, shift: i32, preserve: bool| {
        let mut host = echo(name, preserve).manifest().clone();
        let effect = &mut host.oxidal.as_mut().unwrap().lv2[0];
        effect.plugin_uri = "urn:oxidal:plugin:pitch#stereo".into();
        effect.controls = [
            ("enabled", i32::from(enabled)),
            ("semitones", shift),
            ("step", 1),
            ("tonality", 20000),
            ("window", 1),
            ("input_mode", 0),
            ("mix", 1),
        ]
        .into_iter()
        .map(|(k, v)| (k.into(), f64::from(v)))
        .collect();
        let rig = Bundle::from_parts(serde_json::to_vec(&host).unwrap(), BTreeMap::new()).unwrap();
        store.save(&rig).unwrap()
    };
    for (preserve, incoming_preserve, shift) in [
        (true, true, 0),
        (true, true, -1),
        (false, false, -1),
        (true, false, -1),
    ] {
        let direct = make("Direct", false, 0, preserve);
        let shifted = make("Pitch", true, shift, incoming_preserve);
        let mut start = settings(&[direct.clone(), shifted.clone()]);
        start.stream.input.periods = 4;
        start.stream.output.periods = 4;
        let mut rig = ResidentSet::new(&store, &world, &start, 1 << 24).unwrap();
        let process = |rig: &mut ResidentSet, input: &[f32; 64]| {
            let mut left = [0.; 64];
            let mut right = [0.; 64];
            rig.process(&[input, input], &mut [&mut left, &mut right])
                .unwrap();
            assert_eq!(left, right);
            left
        };
        let impulse = std::array::from_fn(|i| if i == 0 { 0.25 } else { 0. });
        assert_eq!(rig.snapshot().latency_frames, 0);
        assert_eq!(process(&mut rig, &impulse), impulse);
        let constant = [0.125; 64];
        for _ in 0..40 {
            assert_eq!(process(&mut rig, &constant), constant);
        }
        for (revision, delay) in [(&shifted, 768), (&direct, 0), (&shifted, 768), (&direct, 0)] {
            switch(&mut rig, revision);
            for block in 0..72 {
                let out = process(&mut rig, &constant);
                for sample in out {
                    assert!(
                        (0.05..0.20).contains(&sample),
                        "unexpected dip or swell at {block}: {sample}, target delay {delay}, shift {shift}, preserve {preserve}/{incoming_preserve}"
                    );
                }
            }
            assert!(!rig.switching());
            assert_eq!(rig.snapshot().latency_frames, delay);
        }
        assert_eq!(process(&mut rig, &impulse), impulse);
    }
    std::fs::remove_dir_all(root).unwrap();
}

/// A steady signal through each rig, so any jump in the fade shows.
struct Steady {
    rig: ResidentSet,
    revisions: Vec<String>,
    root: std::path::PathBuf,
    heard: Vec<f32>,
}
impl Steady {
    fn new(name: &str) -> Self {
        let world = World::bundle(oxidal_lv2::qualification_bundle()).unwrap();
        let root = std::env::temp_dir().join(format!("oxidal-fade-{name}-{}", std::process::id()));
        let store = BundleStore::new(root.clone());
        let revisions: Vec<_> = [1.0, 0.5, 0.25]
            .iter()
            .map(|gain| {
                let mut value = echo(&format!("Gain {gain}"), true).manifest().clone();
                let controls = &mut value.oxidal.as_mut().unwrap().lv2[0].controls;
                controls.insert("gain".into(), *gain);
                controls.insert("feedback".into(), 0.0);
                store
                    .save(
                        &Bundle::from_parts(serde_json::to_vec(&value).unwrap(), BTreeMap::new())
                            .unwrap(),
                    )
                    .unwrap()
            })
            .collect();
        let rig = ResidentSet::new(&store, &world, &settings(&revisions), 1 << 20).unwrap();
        Self {
            rig,
            revisions,
            root,
            heard: vec![],
        }
    }
    fn play(&mut self, blocks: usize) {
        for _ in 0..blocks {
            let (mut l, mut r) = ([0.0; 64], [0.0; 64]);
            self.rig
                .process(&[&[0.5; 64], &[0.5; 64]], &mut [&mut l, &mut r])
                .unwrap();
            assert_eq!(l, r);
            self.heard.extend(l);
        }
    }
    fn fade(&mut self, to: usize, fade_frames: u32) -> Result<(), String> {
        let state = self.rig.snapshot();
        self.rig.switch(SwitchCommand {
            session: state.session,
            expected_revision: state.revision,
            revision: self.revisions[to].clone(),
            fade_frames,
        })
    }
    fn largest_step(&self) -> f32 {
        // Skip the first block, where the test signal itself starts.
        self.heard[64..]
            .windows(2)
            .map(|w| (w[1] - w[0]).abs())
            .fold(0.0, f32::max)
    }
}
impl Drop for Steady {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.root);
    }
}

#[test]
fn a_long_fade_hands_over_at_once_and_moves_evenly() {
    let mut s = Steady::new("even");
    s.play(8);
    let first = *s.heard.last().unwrap();
    s.fade(1, 48_000).unwrap();
    s.play(20);
    // The controls belong to the new rig long before the fade ends.
    assert!(!s.rig.switching());
    assert_eq!(s.rig.snapshot().source_revision, s.revisions[1]);
    s.play(365);
    let middle = *s.heard.last().unwrap();
    s.play(600);
    let last = *s.heard.last().unwrap();
    assert!((last - first * 0.5).abs() < 1e-4, "{first} -> {last}");
    assert!((middle - first * 0.75).abs() < 0.02, "{middle}");
    assert!(s.largest_step() < 1e-3, "{}", s.largest_step());
}

#[test]
fn a_switch_during_a_long_fade_ends_it_without_a_click() {
    let mut s = Steady::new("again");
    s.play(8);
    let first = *s.heard.last().unwrap();
    s.fade(1, 4 * 48_000).unwrap();
    s.play(200);
    // To a third rig, then back to one that is still fading out.
    s.fade(2, 480).unwrap();
    s.play(40);
    assert_eq!(s.rig.snapshot().source_revision, s.revisions[2]);
    s.fade(0, 48_000).unwrap();
    s.play(100);
    s.fade(2, 48_000).unwrap();
    s.play(900);
    assert_eq!(s.rig.snapshot().source_revision, s.revisions[2]);
    assert!((s.heard.last().unwrap() - first * 0.25).abs() < 1e-4);
    assert!(s.largest_step() < 5e-3, "{}", s.largest_step());
    assert!(s.fade(0, 4 * 48_000 + 1).is_err());
}
