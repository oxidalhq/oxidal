// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Check that converting the pinned TONE3000 factory presets to stereo bank
//! rigs preserves level, tone and dynamics. @see docs/audio.md#even-out
use super::*;
use oxidal_presets::{Bundle, BundleStore, Store};
use serde_json::json;

#[test]
fn factory_bank_level_parity() {
    let Some(dir) = std::env::var_os("OXIDAL_TONE3000_FACTORY_DIR") else {
        return;
    };
    let dir = std::path::PathBuf::from(dir);
    let root = std::env::temp_dir().join(format!("oxidal-bank-parity-{}", std::process::id()));
    let probe = |direction| oxidal_audio::AudioProbe {
        endpoint: "offline".into(),
        direction,
        sample_rate: 48000,
        channels: 2,
        format: oxidal_audio::SampleFormat::Float,
        period_frames: 256,
        periods: 3,
    };
    #[derive(serde::Deserialize)]
    struct Reading {
        lufs: [f32; 2],
        hz: [u32; 7],
        bands_db: [f64; 7],
        crest_db: f64,
    }
    let read = |target| -> Reading {
        serde_json::from_value(
            measure_tone(
                &root,
                Request {
                    target,
                    peak_db: -18.0,
                    seconds: 8.0,
                    stream: oxidal_audio::StreamConfig {
                        hear_yourself: false,
                        levels: Default::default(),
                        input: probe(oxidal_audio::Direction::Capture),
                        output: probe(oxidal_audio::Direction::Playback),
                        input_map: [0, 0],
                        output_map: [0, 1],
                        venue: None,
                    },
                },
            )
            .unwrap(),
        )
        .unwrap()
    };
    for name in [
        "Mesa Pitch Shift",
        "Ampeg Bass Drive",
        "Bogner Fullstack",
        "Dual Orange Merge",
        "Dumble Spread",
        "Marshall Bluesbreaker",
        "Matchless Crunch",
        "Stereo Crunch Verb",
        "Stereo Fuzz",
    ] {
        let bytes = std::fs::read(dir.join(format!("{name}.t3kpreset"))).unwrap();
        let id = Store::new(root.clone()).import(&bytes).unwrap().sha256;
        let original = read(Target::Tone3000 {
            id: id.clone(),
            owned: false,
        });
        let mut edges = Vec::new();
        for (from, to) in [("in", "amp"), ("amp", "out")] {
            for port in 0..2 {
                edges.push(json!({"from":{"node":from,"port":port},"to":{"node":to,"port":port}}));
            }
        }
        let manifest = json!({
            "format":"oxidal.preset","formatVersion":1,"id":"0b8f8d4e-9a39-4a43-a0f2-3c8f3b6d9a12","name":name,
            "tone3000":{"instances":[{"id":"amp","preset":"tone","profile":crate::native_profile_id().unwrap(),"processingRole":"whole"}]},
            "resources":[{"id":"tone","path":format!("tone3000/{id}.t3kpreset"),"kind":"tone3000-preset","bytes":bytes.len(),"sha256":id}],
            "requiredExtensions":[],"extensions":{},
            "oxidal":{"graph":{"nodes":[
                {"id":"in","kind":"input","audioInputs":0,"audioOutputs":2},
                {"id":"amp","kind":"tone3000","instance":"amp","audioInputs":2,"audioOutputs":2,"bypassed":false},
                {"id":"out","kind":"output","audioInputs":2,"audioOutputs":0}],"edges":edges},
                "lv2":[],"recall":{"tails":"cut"}}
        });
        let bundle = Bundle::from_parts(
            serde_json::to_vec(&manifest).unwrap(),
            [("tone".into(), bytes)].into(),
        )
        .unwrap();
        let revision = BundleStore::new(root.join("bundles"))
            .save(&bundle)
            .unwrap();
        let copy = read(Target::Scene {
            revision,
            scene: None,
        });
        println!("{name} stereo/mono {:?} -> {:?}", original.lufs, copy.lufs);
        // Modulated delays and reverbs can vary between independent renders.
        for (before, after) in original.lufs.into_iter().zip(copy.lufs) {
            assert!(
                before > -70.0 && (before - after).abs() < 1.0,
                "{name}: {before} vs {after}"
            );
        }
        // Equal loudness alone can hide a changed cabinet or lost transients.
        assert_eq!(original.hz, copy.hz);
        let changes =
            std::array::from_fn::<_, 7, _>(|i| (original.bands_db[i] - copy.bands_db[i]).abs());
        let crest = (original.crest_db - copy.crest_db).abs();
        println!("{name} absolute band differences {changes:.3?}, crest {crest:.3} dB");
        for (hz, change) in original.hz.into_iter().zip(changes) {
            assert!(change < 1.0, "{name}: {hz} Hz band changed by {change} dB");
        }
        assert!(crest < 2.0, "{name}: crest factor changed by {crest} dB");
    }
    std::fs::remove_dir_all(root).unwrap();
}
