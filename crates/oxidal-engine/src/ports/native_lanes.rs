// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

use super::*;
use crate::{ResidentSet, protocol::StartRig, render::SharedRig};
use oxidal_tone3000::Engine;
use serde_json::json;

fn graph(swap: bool) -> Result<ResidentSet, Box<dyn std::error::Error>> {
    let mut files = BTreeMap::new();

    let mut nodes = vec![
        json!({"id":"in","kind":"input","audioInputs":0,"audioOutputs":2}),
        json!({"id":"out","kind":"output","audioInputs":2,"audioOutputs":0}),
    ];
    let mut edges = Vec::new();
    let mut instances = Vec::new();
    let mut resources = Vec::new();
    for id in ["combo", "head", "cab"] {
        let mut engine = Engine::new(48000.0, 64)?;
        engine.load_local_model(std::path::Path::new(&std::env::var(
            "OXIDAL_TONE3000_TEST_MODEL",
        )?))?;
        engine.wait_ready()?;
        let bytes = engine.save_preset(id)?;
        let preset = format!("preset-{id}");
        resources.push(json!({"id":preset,"path":format!("native/{id}.t3kpreset"),"kind":"tone3000-preset","bytes":bytes.len(),"sha256":oxidal_presets::inspect(&bytes)?.sha256}));
        files.insert(preset.clone(), bytes);
        instances.push(json!({"id":id,"preset":preset,"profile":crate::native_profile_id()?}));
        nodes.push(json!({"id":id,"kind":"tone3000","instance":id,"audioInputs":2,"audioOutputs":2,"bypassed":false}));
    }
    let edge = |a: &str, ap: usize, b: &str, bp: usize| json!({"from":{"node":a,"port":ap},"to":{"node":b,"port":bp}});
    for port in 0..2 {
        let split = format!("split-{port}");
        let mix = format!("mix-{port}");
        nodes.push(json!({"id":split,"kind":"split","audioInputs":1,"audioOutputs":2}));
        nodes.push(json!({"id":mix,"kind":"merge","audioInputs":2,"audioOutputs":1,"inputGains":[0.25,0.75]}));
        edges.extend([
            edge("in", port, &split, 0),
            edge(&split, 0, "combo", port),
            edge(&split, 1, "head", port),
            edge("head", port, "cab", if swap { 1 - port } else { port }),
            edge("combo", port, &mix, 0),
            edge("cab", port, &mix, 1),
            edge(&mix, 0, "out", port),
        ]);
    }
    let value = json!({"format":"oxidal.preset","formatVersion":1,"id":"68448a6d-0168-4fc8-b337-c12959165271","name":"Native lanes",
        "tone3000":{"instances":instances},"resources":resources,"extensions":{},"requiredExtensions":[],
        "oxidal":{"graph":{"nodes":nodes,"edges":edges},"lv2":[],"recall":{"tails":"preserve"}}});
    let bundle = Bundle::from_parts(serde_json::to_vec(&value)?, files)?;
    let path = std::env::temp_dir().join(format!("native-lanes-{}", std::process::id()));
    let store = oxidal_presets::BundleStore::new(path.clone());
    let revision = store.save(&bundle)?;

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
        revision,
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
    let set = ResidentSet::new(&store, &world, &settings, 1 << 24)?;
    std::fs::remove_dir_all(path)?;
    Ok(set)
}

#[test]
#[ignore = "requires the native adapter and OXIDAL_TONE3000_TEST_MODEL"]
fn native_lanes_match_serial_graph_through_bypass() -> Result<(), Box<dyn std::error::Error>> {
    // Render mode is process-wide. Do not alter other qualification tests.
    const CHILD: &str = "OXIDAL_NATIVE_LANES_TEST";
    if std::env::var_os(CHILD).is_none() {
        assert!(
            std::process::Command::new(std::env::current_exe()?)
                .env(CHILD, "1")
                .args([
                    "native_lanes_match_serial_graph_through_bypass",
                    "--ignored"
                ])
                .status()?
                .success()
        );
        return Ok(());
    }
    let serial = graph(false)?;
    crate::render::enable_render_thread();
    let mut parallel = graph(false)?;
    assert!(
        parallel
            .active_mut()
            .graph
            .links
            .iter()
            .any(|link| matches!(link, LaneLink::FollowedBy(_)))
    );
    assert!(
        graph(true)?
            .active_mut()
            .graph
            .links
            .iter()
            .all(|link| matches!(link, LaneLink::Single))
    );
    let serial = SharedRig::new(serial);
    let parallel = SharedRig::new(parallel);
    // The native adapter requires one permanent audio thread distinct
    // from the owner that loaded the models and changes the bypass bits.
    std::thread::scope(|scope| {
        let (tx, rx) = std::sync::mpsc::sync_channel::<usize>(0);
        let (done, ready) = std::sync::mpsc::sync_channel(0);
        let pair = [&serial, &parallel];
        let render = scope.spawn(move || {
            for block in rx {
                let left = std::array::from_fn::<_, 64, _>(|i| {
                    ((block * 64 + i) as f32 * 0.01).sin() * 0.1
                });
                let right = left.map(|v| -0.5 * v);
                let [a, b] = pair.map(|rig| {
                    let mut l = [0.; 64];
                    let mut r = [0.; 64];
                    rig.render(&[&left, &right], &mut [&mut l, &mut r]).unwrap();
                    [l, r]
                });
                assert_eq!(a, b, "block {block}");
                if block == 63 {
                    assert!(a[0].iter().any(|sample| sample.abs() > 0.001));
                }
                done.send(()).unwrap();
            }
        });
        for block in 0..128 {
            for rig in pair {
                let mut guard = rig.lock("bypass");
                for (node, mask) in [("head", 1), ("cab", 2)] {
                    guard
                        .active_mut()
                        .graph
                        .host_value(
                            &crate::protocol::Target::Bypass { node: node.into() },
                            if (block / 16) & mask != 0 { 1.0 } else { 0.0 },
                            0,
                        )
                        .unwrap();
                }
            }
            tx.send(block).unwrap();
            ready.recv().unwrap();
        }
        drop(tx);
        render.join().unwrap();
    });
    Ok(())
}
