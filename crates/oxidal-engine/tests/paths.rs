// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

#![cfg(feature = "native")]
//! Align paths and Match paths through the real engine. Path 2 is a copy of
//! path 1 that an inner split turns over, turns down and holds back.
//! @see docs/interface.md
use oxidal_engine::{
    measurement::{
        Request, Target,
        paths::{PathReading, Paths, measure},
    },
    protocol::Recall,
};
use oxidal_presets::{Bundle, BundleStore};
use serde_json::{Value, json};
use std::collections::BTreeMap;

const SAMPLE_MS: f64 = 1.0 / 48.0;

/// `held` is the saved delay of path 1, which a reading must not include.
fn hear(gain: f64, late: f64, held: f64) -> Vec<PathReading> {
    let mut nodes = vec![json!({"id":"in","kind":"input","audioInputs":0,"audioOutputs":2})];
    let mut edges = vec![];
    for (port, side) in ["left", "right"].into_iter().enumerate() {
        let name = |part: &str| format!("{part}-{side}");
        let mut link = |from: Value, to: Value| edges.push(json!({"from": from, "to": to}));
        let at = |node: String, port: usize| json!({"node": node, "port": port});
        for part in ["split", "inner"] {
            nodes.push(json!({"id":name(part),"kind":"split","audioInputs":1,"audioOutputs":2}));
        }
        nodes.push(
            json!({"id":name("copy"),"kind":"merge","audioInputs":2,"audioOutputs":1,
            "inputGains":[gain,0],"inputDelays":[late,0]}),
        );
        nodes.push(
            json!({"id":name("merge"),"kind":"merge","audioInputs":2,"audioOutputs":1,
            "inputGains":[1,1],"inputDelays":[held,0]}),
        );
        link(at("in".into(), port), at(name("split"), 0));
        link(at(name("split"), 0), at(name("merge"), 0));
        link(at(name("split"), 1), at(name("inner"), 0));
        link(at(name("inner"), 0), at(name("copy"), 0));
        link(at(name("inner"), 1), at(name("copy"), 1));
        link(at(name("copy"), 0), at(name("merge"), 1));
        link(at(name("merge"), 0), at("out".into(), port));
    }
    nodes.push(json!({"id":"out","kind":"output","audioInputs":2,"audioOutputs":0}));
    let manifest = json!({"format":"oxidal.preset","formatVersion":1,
        "id":"0b8e6a43-5f4e-4b9e-9a61-2a7b7f0c9d12","name":"Paths",
        "tone3000":{"instances":[]},"resources":[],
        "extensions":{"urn:oxidal:path-delays:1":{}},
        "requiredExtensions":["urn:oxidal:path-delays:1"],
        "oxidal":{"graph":{"nodes":nodes,"edges":edges},"lv2":[],"recall":{"tails":"cut"}}});
    let bundle =
        Bundle::from_parts(serde_json::to_vec(&manifest).unwrap(), BTreeMap::new()).unwrap();
    let root = std::env::temp_dir().join(format!(
        "oxidal-paths-{}-{}",
        std::process::id(),
        gain.to_bits()
    ));
    std::fs::create_dir_all(root.join("bundles")).unwrap();
    let revision = BundleStore::new(root.join("bundles"))
        .save(&bundle)
        .unwrap();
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
    let heard = measure(
        &root,
        Paths {
            request: Request {
                target: Target::Scene {
                    revision: revision.clone(),
                    scene: None,
                },
                stream: oxidal_audio::StreamConfig {
                    levels: Default::default(),
                    hear_yourself: true,
                    input,
                    output,
                    input_map: [0, 1],
                    output_map: [0, 1],
                    venue: None,
                },
                peak_db: -18.0,
                seconds: 8.0,
            },
            recall: Recall {
                source_revision: revision,
                values: vec![],
                eq: None,
                models: vec![],
                working: vec![],
                sleep_enabled: None,
                scene_knobs: vec![],
            },
            left: "merge-left".into(),
            right: "merge-right".into(),
        },
    );
    std::fs::remove_dir_all(root).unwrap();
    heard.unwrap()
}

#[test]
fn reads_a_path_that_is_late_upside_down_and_quieter() {
    let heard = hear(-0.5, 7.0 * SAMPLE_MS, 0.5);
    assert_eq!((heard[0].later_ms, heard[0].inverted), (0.0, false));
    assert!(
        (heard[1].later_ms - 7.0 * SAMPLE_MS).abs() < 1e-9,
        "{heard:?}"
    );
    assert!(heard[1].inverted && heard[1].alike > 0.999, "{heard:?}");
    let quieter = heard[0].lufs.unwrap() - heard[1].lufs.unwrap();
    assert!((quieter - 6.02).abs() < 0.1, "{heard:?}");
}

/// Mirror images cancel completely, so the rig itself is silent.
#[test]
fn still_hears_two_paths_that_cancel() {
    let heard = hear(-1.0, 0.0, 0.0);
    assert!(heard[1].inverted && heard[1].later_ms == 0.0, "{heard:?}");
    assert!(heard.iter().all(|path| path.lufs.is_some()), "{heard:?}");
}
