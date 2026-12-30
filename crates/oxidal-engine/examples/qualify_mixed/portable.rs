// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Persisted native payload plus explicit scalar split/merge and installed mono
//! LV2 processors. This is an offline core qualification, not a live Save flow.
use oxidal_engine::{PreparedPorts, Processor};
use oxidal_lv2::{Plugin, World};
use oxidal_presets::{Bundle, BundleStore, inspect};
use serde_json::{Value, json};
use std::{collections::BTreeMap, error::Error, path::Path};
const AMP: &str = "http://plugin.org.uk/swh-plugins/amp";
fn node(id: &str, kind: &str, input: u8, output: u8) -> Value {
    json!({"id":id,"kind":kind,"audioInputs":input,"audioOutputs":output})
}
fn edge(from: &str, output: u8, to: &str, input: u8) -> Value {
    json!({"from":{"node":from,"port":output},"to":{"node":to,"port":input}})
}
fn declaration(bytes: &[u8]) -> Result<Value, Box<dyn Error>> {
    let inspection = inspect(bytes)?;
    let mut nodes = vec![node("out", "output", 2, 0), node("in", "input", 0, 2)];
    let mut native = node("tone", "tone3000", 2, 2);
    native["instance"] = json!("native");
    native["bypassed"] = json!(false);
    nodes.push(native);
    let mut edges = vec![edge("in", 0, "tone", 0), edge("in", 1, "tone", 1)];
    let mut lv2 = vec![];
    for (port, side, gain) in [(0, "l", -6.0206), (1, "r", 6.0206)] {
        let (split, fx, merge) = (
            format!("split_{side}"),
            format!("fx_{side}"),
            format!("merge_{side}"),
        );
        nodes.push(node(&split, "split", 1, 2));
        let mut n = node(&fx, "lv2", 1, 1);
        n["instance"] = json!(fx);
        n["bypassed"] = json!(side == "r");
        nodes.push(n);
        let mut n = node(&merge, "merge", 2, 1);
        n["inputGains"] = json!([0.25, 0.75]);
        nodes.push(n);
        edges.extend([
            edge("tone", port, &split, 0),
            edge(&split, 0, &fx, 0),
            edge(&split, 1, &merge, 1),
            edge(&fx, 0, &merge, 0),
            edge(&merge, 0, "out", port),
        ]);
        lv2.push(json!({"id":fx,"pluginUri":AMP,"controls":{"gain":gain},"assets":[],"requiredFeatures":[]}));
    }
    Ok(json!({
        "format":"oxidal.preset","formatVersion":1,"id":"68448a6d-0168-4fc8-b337-c12959165271","name":"Authored mixed qualification",
        "tone3000":{"instances":[{"id":"native","preset":"current","profile":oxidal_engine::native_profile_id()?}]},
        "oxidal":{"graph":{"nodes":nodes,"edges":edges},"lv2":lv2,"recall":{"tails":"cut"}},
        "resources":[{"id":"current","path":"native/current.t3kpreset","kind":"tone3000-preset","bytes":bytes.len(),"sha256":inspection.sha256}],
        "extensions":{},"requiredExtensions":[]
    }))
}
fn processors(
    world: &World,
    bundle: &Bundle,
) -> Result<BTreeMap<String, Processor>, Box<dyn Error>> {
    let bytes = bundle.resource("current").ok_or("missing native payload")?;
    Ok(BTreeMap::from([
        (
            "native".into(),
            Processor::Native(super::native(bytes, 128)?),
        ),
        (
            "fx_l".into(),
            Processor::Lv2(Plugin::new_ports(world, AMP, 48000.0, 128)?),
        ),
        (
            "fx_r".into(),
            Processor::Lv2(Plugin::new_ports(world, AMP, 48000.0, 128)?),
        ),
    ]))
}
pub fn qualify(world: &World, original: &[u8], root: &Path) -> Result<(), Box<dyn Error>> {
    qualify_routing()?;
    qualify_lv2_admission(world)?;
    qualify_latency(world, original)?;
    let mut author = super::native(original, 128)?;
    let current = author.save_preset("Portable authored fixture")?;
    drop(author);
    let source = root.join("portable-working.t3kpreset");
    std::fs::write(&source, &current)?;
    // Exercise a portable rig saved before the Pitch Mix update.
    let mut saved = declaration(&current)?;
    saved["tone3000"]["instances"][0]["profile"] =
        json!("tone3000-plugin:ab5e5ae4388753184687d67816815aa481f2cea9");
    let bundle = Bundle::from_parts(
        serde_json::to_vec(&saved)?,
        BTreeMap::from([("current".into(), std::fs::read(&source)?)]),
    )?;
    let store = BundleStore::new(root.join("portable-rigs"));
    let id = store.save(&bundle)?;
    std::fs::remove_file(source)?;
    drop(bundle);
    let bundle = BundleStore::new(root.join("portable-rigs")).read(&id)?;
    assert!(PreparedPorts::new(&bundle, processors(world, &bundle)?, 48000.0, 128, 1).is_err());
    let mut changed = bundle.manifest().clone();
    changed.oxidal.as_mut().unwrap().recall.tails = oxidal_presets::manifest::Tails::Preserve;
    let preserved = Bundle::from_parts(
        changed.encode()?,
        BTreeMap::from([(
            "current".into(),
            bundle.resource("current").unwrap().to_vec(),
        )]),
    )?;
    assert!(
        PreparedPorts::new(
            &preserved,
            processors(world, &bundle)?,
            48000.0,
            128,
            1024 * 1024
        )
        .is_ok()
    );
    for role in [false, true] {
        let mut invalid = bundle.manifest().clone();
        if role {
            invalid.tone3000.instances[0].processing_role =
                Some(oxidal_presets::manifest::ProcessingRole::Amp);
        } else {
            invalid.tone3000.instances[0].profile = "tone3000-plugin:unsupported".into();
        }
        let invalid = Bundle::from_parts(
            invalid.encode()?,
            BTreeMap::from([(
                "current".into(),
                bundle.resource("current").unwrap().to_vec(),
            )]),
        )?;
        assert!(PreparedPorts::from_bundle(&invalid, world, 48000.0, 128, 1024 * 1024).is_err());
    }
    let mut graph = PreparedPorts::from_bundle(&bundle, world, 48000.0, 128, 1024 * 1024)?;
    assert_eq!(graph.channels(), (2, 2));
    let mut reference = super::native(bundle.resource("current").unwrap(), 128)?;
    reference.set_input_mode(oxidal_tone3000::InputMode::Stereo)?;
    let mut amp = Plugin::new_ports(world, AMP, 48000.0, 128)?;
    amp.set(0, -6.0206)?;
    let mut peak = 0.0_f32;
    let mut difference = 0.0_f32;
    let mut stable_difference = 0.0_f32;
    let mut worst_block = 0;
    // Native wait_ready feeds a variable number of silent blocks while loaders
    // settle. Measure routing after the existing qualification prewarm window;
    // retain startup difference separately for the prepared-transition gate.
    for block in 0..650 {
        let Some(Processor::Native(p)) = graph.processor_mut("tone") else {
            panic!("native processor")
        };
        p.pump()?;
        reference.pump()?;
        let left: Vec<_> = (0..128)
            .map(|i| {
                if block < 400 {
                    0.0
                } else {
                    ((block * 128 + i) as f32 * 0.013).sin() * 0.03 + 0.002
                }
            })
            .collect();
        let right: Vec<_> = left.iter().map(|v| -*v * 0.4).collect();
        let (mut a, mut b) = (left.clone(), right.clone());
        reference.process(&mut a, &mut b)?;
        let mut wet = a.clone();
        amp.process_mono(&mut wet)?;
        for (dry, wet) in a.iter_mut().zip(wet) {
            *dry = wet * 0.25 + *dry * 0.75;
        }
        // Right LV2 is retained but bypassed: explicit merge is 0.25+0.75 dry.
        for sample in &mut b {
            *sample = *sample * 0.25 + *sample * 0.75;
        }
        let (mut actual_l, mut actual_r) = ([0.0; 128], [0.0; 128]);
        graph.process(&[&left, &right], &mut [&mut actual_l, &mut actual_r])?;
        for (actual, expected) in actual_l.iter().chain(&actual_r).zip(a.iter().chain(&b)) {
            peak = peak.max(actual.abs());
            let error = (actual - expected).abs();
            if error > difference {
                difference = error;
                worst_block = block;
            }
            if block >= 400 {
                stable_difference = stable_difference.max(error);
            }
        }
    }
    println!(
        "portable render diagnostic: max={difference}, worst_block={worst_block}, after_prewarm={stable_difference}"
    );
    assert!(peak > 1e-4, "silent persisted comparison");
    assert!(
        stable_difference < 1e-5,
        "settled persisted scalar-port graph differs: {stable_difference}"
    );
    let (mut left, mut right) = ([1.0; 128], [1.0; 128]);
    assert!(
        graph
            .process(
                &[&[f32::NAN; 128], &[0.0; 128]],
                &mut [&mut left, &mut right]
            )
            .is_err()
    );
    assert_eq!(left, [0.0; 128]);
    assert_eq!(right, [0.0; 128]);
    graph.process(&[&[0.0; 128], &[0.0; 128]], &mut [&mut left, &mut right])?;
    println!(
        "portable mixed recall: exact embedded native payload, two explicit mono LV2 declarations, weighted split/merge, bypass retained, cache-independent disk recall; settled_max_error={stable_difference}; startup_max_error={difference}; host_buffers={} bytes",
        graph.buffer_bytes()
    );
    super::worker::qualify(world, &bundle, root)?;
    qualify_scenes(world, &current, root)?;
    Ok(())
}

fn qualify_routing() -> Result<(), Box<dyn Error>> {
    let mut nodes = vec![node("input", "input", 0, 1)];
    let mut edges = vec![];
    let mut previous = "input".to_owned();
    // More than the old 64-node ceiling, with explicit multi-level branches.
    for i in 0..80 {
        let split = format!("split{i}");
        let merge = format!("merge{i}");
        nodes.push(node(&split, "split", 1, 2));
        let mut sum = node(&merge, "merge", 2, 1);
        sum["inputGains"] = json!([0.25, 0.75]);
        nodes.push(sum);
        edges.extend([
            edge(&previous, 0, &split, 0),
            edge(&split, 0, &merge, 0),
            edge(&split, 1, &merge, 1),
        ]);
        previous = merge;
    }
    nodes.push(node("output", "output", 1, 0));
    edges.push(edge(&previous, 0, "output", 0));
    nodes.reverse();
    let mut value = json!({"format":"oxidal.preset","formatVersion":1,"id":"923d6592-d2ab-4833-9008-35bb8423aebd","name":"Explicit routing fixture",
        "tone3000":{"instances":[]},"oxidal":{"graph":{"nodes":nodes,"edges":edges},"lv2":[],"recall":{"tails":"cut"}},"resources":[],"extensions":{},"requiredExtensions":[]});
    let bundle = Bundle::from_parts(serde_json::to_vec(&value)?, BTreeMap::new())?;
    let mut graph = PreparedPorts::new(&bundle, BTreeMap::new(), 48000.0, 128, 1024 * 1024)?;
    let input = [0.125; 128];
    let mut output = [0.0; 128];
    graph.process(&[&input], &mut [&mut output])?;
    assert_eq!(output, input);
    value["oxidal"]["graph"]["nodes"][1]["inputGains"] = json!([4.0, 4.0]);
    let loud = Bundle::from_parts(serde_json::to_vec(&value)?, BTreeMap::new())?;
    let mut graph = PreparedPorts::new(&loud, BTreeMap::new(), 48000.0, 128, 1024 * 1024)?;
    assert!(
        graph
            .process(&[&[f32::MAX; 128]], &mut [&mut output])
            .is_err()
    );
    assert_eq!(output, [0.0; 128]);
    assert!(graph.process(&[&input], &mut [&mut output]).is_err());
    println!(
        "explicit port routing: 162 nodes, 80 split/merge pairs, reversed declaration order, buffer budget and overflow failure latching pass"
    );
    Ok(())
}

fn qualify_lv2_admission(world: &World) -> Result<(), Box<dyn Error>> {
    let mut fx = node("fx", "lv2", 1, 1);
    fx["instance"] = json!("fx");
    fx["bypassed"] = json!(false);
    let value = json!({"format":"oxidal.preset","formatVersion":1,"id":"6306a58f-6a12-4e8b-96e0-af98e0fc1d9e","name":"Mono admission",
        "tone3000":{"instances":[]},"resources":[],"extensions":{},"requiredExtensions":[],
        "oxidal":{"graph":{"nodes":[node("in","input",0,1),fx,node("out","output",1,0)],"edges":[edge("in",0,"fx",0),edge("fx",0,"out",0)]},
            "lv2":[{"id":"fx","pluginUri":AMP,"controls":{"gain":-6.0206},"assets":[],"requiredFeatures":[]}],"recall":{"tails":"cut"}}});
    let bundle = Bundle::from_parts(serde_json::to_vec(&value)?, BTreeMap::new())?;
    let bindings = || -> Result<BTreeMap<String, Processor>, String> {
        Ok(BTreeMap::from([(
            "fx".into(),
            Processor::Lv2(Plugin::new_ports(world, AMP, 48000.0, 128)?),
        )]))
    };
    let wrong_layout = BTreeMap::from([(
        "fx".into(),
        Processor::Lv2(Plugin::new(world, AMP, 48000.0, 128)?),
    )]);
    assert!(PreparedPorts::new(&bundle, wrong_layout, 48000.0, 128, 1024 * 1024).is_err());
    assert!(PreparedPorts::new(&bundle, bindings()?, 44100.0, 128, 1024 * 1024).is_err());
    assert!(PreparedPorts::new(&bundle, bindings()?, 48000.0, 64, 1024 * 1024).is_err());
    for (key, replacement) in [
        ("pluginUri", json!("urn:unknown:plugin")),
        ("controls", json!({})),
        ("controls", json!({"wrong":0.0})),
        ("controls", json!({"gain":999.0})),
        ("requiredFeatures", json!(["urn:unknown:feature"])),
    ] {
        let mut invalid = value.clone();
        invalid["oxidal"]["lv2"][0][key] = replacement;
        let invalid = Bundle::from_parts(serde_json::to_vec(&invalid)?, BTreeMap::new())?;
        assert!(PreparedPorts::from_bundle(&invalid, world, 48000.0, 128, 1024 * 1024).is_err());
        assert!(
            PreparedPorts::new(&invalid, bindings()?, 48000.0, 128, 1024 * 1024).is_err(),
            "admitted invalid {key}"
        );
    }
    let mut graph = PreparedPorts::new(&bundle, bindings()?, 48000.0, 128, 1024 * 1024)?;
    let mut output = [0.0; 128];
    graph.process(&[&[0.5; 128]], &mut [&mut output])?;
    assert!(output.iter().all(|v| (*v - 0.25).abs() < 1e-5));
    println!(
        "portable LV2 admission: exact mono ports, full symbol controls, ranges, features and configuration checks pass"
    );
    Ok(())
}

// Different-length native/LV2 paths must converge at the same reported sample
// time. The oracle uses its own raw-input history, not the host delay primitive.
fn qualify_latency(world: &World, original: &[u8]) -> Result<(), Box<dyn Error>> {
    qualify_latency_at(world, original, 44100.0)?;
    let mut pitched = oxidal_tone3000::Engine::new(48000.0, 128)?;
    pitched.load_preset(original)?;
    pitched.wait_ready()?;
    pitched.set_normalized("pitchEnabled", 1.0)?;
    pitched.set_normalized("pitchWindow", 1.0)?;
    pitched.pump()?;
    let bytes = pitched.save_preset("Long reported delay")?;
    drop(pitched);
    qualify_latency_at(world, &bytes, 48000.0)
}
fn qualify_latency_at(world: &World, original: &[u8], rate: f64) -> Result<(), Box<dyn Error>> {
    use oxidal_engine::{
        Session,
        protocol::{ControlCommand, Target},
    };
    use std::collections::VecDeque;
    let mut value = declaration(original)?;
    let mut nodes = vec![node("in", "input", 0, 2), node("out", "output", 2, 0)];
    let mut native_node = node("tone", "tone3000", 2, 2);
    native_node["instance"] = json!("native");
    native_node["bypassed"] = json!(false);
    nodes.push(native_node);
    let mut edges = vec![];
    for (port, side) in [(0, "l"), (1, "r")] {
        let (split, fx, merge) = (
            format!("split_{side}"),
            format!("fx_{side}"),
            format!("merge_{side}"),
        );
        nodes.push(node(&split, "split", 1, 2));
        let mut effect = node(&fx, "lv2", 1, 1);
        effect["instance"] = json!(fx);
        effect["bypassed"] = json!(false);
        nodes.push(effect);
        let mut sum = node(&merge, "merge", 2, 1);
        sum["inputGains"] = json!([0.25, 0.75]);
        nodes.push(sum);
        edges.extend([
            edge("in", port, &split, 0),
            edge(&split, 0, "tone", port),
            edge(&split, 1, &fx, 0),
            edge("tone", port, &merge, 0),
            edge(&fx, 0, &merge, 1),
            edge(&merge, 0, "out", port),
        ]);
    }
    value["oxidal"]["graph"] = json!({"nodes":nodes,"edges":edges});
    let bundle = Bundle::from_parts(
        serde_json::to_vec(&value)?,
        BTreeMap::from([("current".into(), original.to_vec())]),
    )?;
    let mut session = Session::new(bundle.clone(), world, rate, 128, 1024 * 1024)?;
    let mut reference = oxidal_tone3000::Engine::new(rate, 128)?;
    reference.load_preset(original)?;
    reference.set_input_mode(oxidal_tone3000::InputMode::Stereo)?;
    reference.prepare_stream()?;
    let latency = reference.latency_samples()? as usize;
    assert!(latency > 0);
    if rate == 48000.0 {
        assert!(latency > 128, "exercise delay across multiple blocks");
    }
    assert_eq!(session.snapshot().latency_frames as usize, latency);
    let bare_bytes = nodes
        .iter()
        .map(|n| {
            n["audioInputs"]
                .as_u64()
                .unwrap()
                .max(n["audioOutputs"].as_u64().unwrap()) as usize
                * 128
                * 4
        })
        .sum::<usize>();
    assert!(session.snapshot().buffer_bytes > bare_bytes);
    assert!(PreparedPorts::from_bundle(&bundle, world, rate, 128, bare_bytes).is_err());
    let mut amps = [
        Plugin::new_ports(world, AMP, rate, 128)?,
        Plugin::new_ports(world, AMP, rate, 128)?,
    ];
    amps[0].set(0, -6.0206)?;
    amps[1].set(0, 6.0206)?;
    let mut dry = [
        VecDeque::from(vec![0.0f32; latency]),
        VecDeque::from(vec![0.0f32; latency]),
    ];
    let mut processed = dry.clone();
    let mut worst = 0.0f32;
    let mut worst_at = (0, 0, 0, 0.0f32, 0.0f32);
    let mut phases = [0.0f32; 3];
    let mut peak = 0.0f32;
    for block in 0..600 {
        if block == 460 || block == 510 {
            let state = session.snapshot();
            session.apply(ControlCommand {
                session: state.session,
                expected_revision: state.revision,
                target: Target::Bypass {
                    node: "tone".into(),
                },
                value: if block == 460 { 1.0 } else { 0.0 },
                scope: Default::default(),
            })?;
            assert_eq!(session.snapshot().latency_frames as usize, latency);
        }
        session.pump()?;
        reference.pump()?;
        let mut input = [[0.0f32; 128]; 2];
        let [input_l, input_r] = &mut input;
        for (i, (left, right)) in input_l.iter_mut().zip(input_r).enumerate() {
            if block >= 400 {
                let t = (block * 128 + i) as f32;
                *left = (t * 0.017).sin() * 0.02 + if i == 0 { 0.04 } else { 0.0 };
                *right = (t * 0.023).sin() * -0.013;
            }
        }
        let mut raw_delay = [[0.0f32; 128]; 2];
        let mut amp_delay = raw_delay;
        for channel in 0..2 {
            let mut samples = input[channel];
            amps[channel].process_mono(&mut samples)?;
            for i in 0..128 {
                raw_delay[channel][i] = dry[channel].pop_front().unwrap();
                dry[channel].push_back(input[channel][i]);
                amp_delay[channel][i] = processed[channel].pop_front().unwrap();
                processed[channel].push_back(samples[i]);
            }
        }
        let mut native = input;
        if (460..510).contains(&block) {
            native = raw_delay;
        } else {
            let (l, r) = native.split_at_mut(1);
            reference.process(&mut l[0], &mut r[0])?;
        }
        let mut actual = [[0.0f32; 128]; 2];
        let (l, r) = actual.split_at_mut(1);
        session.process(&[&input[0], &input[1]], &mut [&mut l[0], &mut r[0]])?;
        // Include the first prepared sample; do not hide startup phase errors.
        for channel in 0..2 {
            for i in 0..128 {
                let expected = 0.25 * native[channel][i] + 0.75 * amp_delay[channel][i];
                let error = (actual[channel][i] - expected).abs();
                let phase = if block < 460 {
                    0
                } else if block < 510 {
                    1
                } else {
                    2
                };
                phases[phase] = phases[phase].max(error);
                if error > worst {
                    worst = error;
                    worst_at = (block, channel, i, actual[channel][i], expected);
                }
                peak = peak.max(actual[channel][i].abs());
            }
        }
    }
    println!("alignment phase errors: {phases:?}; worst={worst_at:?}; rate={rate}");
    assert!(peak > 1e-4);
    assert!(
        worst < 1e-5,
        "aligned mixed render differs: {worst}, at {worst_at:?}, rate {rate}"
    );
    let mut graph = PreparedPorts::from_bundle(&bundle, world, rate, 128, 1024 * 1024)?;
    let Some(Processor::Native(p)) = graph.processor_mut("tone") else {
        panic!("native")
    };
    let pitch = p
        .catalog()?
        .as_array()
        .unwrap()
        .iter()
        .find(|p| p["id"] == "pitchEnabled")
        .unwrap()["normalized"]
        .as_f64()
        .unwrap();
    p.set_normalized("pitchEnabled", if pitch > 0.5 { 0.0 } else { 1.0 })?;
    p.pump()?;
    let mut l = [1.0; 128];
    let mut r = l;
    assert!(
        graph
            .process(&[&[0.0; 128], &[0.0; 128]], &mut [&mut l, &mut r])
            .is_err()
    );
    assert_eq!(l, [0.0; 128]);
    assert_eq!(r, [0.0; 128]);
    println!(
        "mixed latency: unequal native/LV2 path alignment, live bypass delay, budget rejection and changed-latency fail-closed passed; latency={latency}; max_error={worst}"
    );
    Ok(())
}

pub fn qualify_scenes(world: &World, current: &[u8], root: &Path) -> Result<(), Box<dyn Error>> {
    use oxidal_engine::{
        Session,
        protocol::{ControlCommand, SceneCommand, Target},
    };
    let mut value = declaration(current)?;
    value["name"] = json!("Parallel NAM scenes");
    let mut second = value["tone3000"]["instances"][0].clone();
    second["id"] = json!("native2");
    value["tone3000"]["instances"]
        .as_array_mut()
        .unwrap()
        .push(second);
    let mut second = node("tone2", "tone3000", 2, 2);
    second["instance"] = json!("native2");
    second["bypassed"] = json!(false);
    value["oxidal"]["graph"]["nodes"]
        .as_array_mut()
        .unwrap()
        .push(second);
    let edges = value["oxidal"]["graph"]["edges"].as_array_mut().unwrap();
    edges.retain(|e| e["from"]["node"] != "in");
    for e in edges.iter_mut() {
        if e["from"]["node"] == "tone" {
            e["from"] =
                json!({"node":if e["from"]["port"] == 0 {"scene_l"} else {"scene_r"},"port":0});
        }
    }
    for (port, side) in [(0, "l"), (1, "r")] {
        let split = format!("input_{side}");
        let merge = format!("scene_{side}");
        let nodes = value["oxidal"]["graph"]["nodes"].as_array_mut().unwrap();
        nodes.push(node(&split, "split", 1, 2));
        let mut n = node(&merge, "merge", 2, 1);
        n["inputGains"] = json!([1.0, 0.0]);
        nodes.push(n);
        value["oxidal"]["graph"]["edges"]
            .as_array_mut()
            .unwrap()
            .extend([
                edge("in", port, &split, 0),
                edge(&split, 0, "tone", port),
                edge(&split, 1, "tone2", port),
                edge("tone", port, &merge, 0),
                edge("tone2", port, &merge, 1),
            ]);
    }
    value["requiredExtensions"] = json!(["urn:oxidal:scenes:1"]);
    value["extensions"]["urn:oxidal:scenes:1"] = json!({"fade_ms":10,"scenes": [
        {"id":"clean","name":"Clean","gains":[{"node":"scene_l","port":0,"value":1},{"node":"scene_l","port":1,"value":0},{"node":"scene_r","port":0,"value":1},{"node":"scene_r","port":1,"value":0}]},
        {"id":"lead","name":"Lead","gains":[{"node":"scene_l","port":0,"value":0},{"node":"scene_l","port":1,"value":1},{"node":"scene_r","port":0,"value":0},{"node":"scene_r","port":1,"value":1}]}]});
    value["extensions"]["urn:oxidal:scenes:1"]["branches"] = Value::Array(
        value["extensions"]["urn:oxidal:scenes:1"]["scenes"]
            .as_array()
            .unwrap()
            .iter()
            .map(|scene| {
                let mut branch = scene.clone();
                branch["gains"]
                    .as_array_mut()
                    .unwrap()
                    .retain(|g| g["value"].as_f64().unwrap() > 0.0);
                branch
            })
            .collect(),
    );
    let bundle = Bundle::from_parts(
        serde_json::to_vec(&value)?,
        BTreeMap::from([("current".into(), current.to_vec())]),
    )?;
    super::capture_scenes::qualify(
        bundle.clone(),
        world,
        root,
        &[("tone", "outputGain"), ("tone2", "outputGain")],
        true,
    )?;
    let store = BundleStore::new(root.join("worker-rigs"));
    let revision = store.save(&bundle)?;
    std::fs::write(root.join("scene-preset-revision"), &revision)?;
    let mut session = Session::new(bundle, world, 48000.0, 128, 1024 * 1024)?;
    let before = session.snapshot();
    session.apply(ControlCommand {
        session: before.session,
        expected_revision: before.revision,
        target: Target::Native {
            node: "tone2".into(),
            parameter: "inputLevel".into(),
        },
        value: 0.56,
        scope: Default::default(),
    })?;
    let mut peak = 0.0f32;
    for block in 0..350 {
        if block == 150 || block == 250 {
            let cursor = session.snapshot();
            session.select_scene(SceneCommand {
                session: cursor.session,
                expected_revision: cursor.revision,
                scene: if block == 150 { "lead" } else { "clean" }.into(),
                release_ms: None,
                native_bypass_preview: None,
            })?;
        }
        let input: Vec<_> = (0..128)
            .map(|i| ((block * 128 + i) as f32 * 0.025).sin() * 0.05)
            .collect();
        let (mut l, mut r) = ([0.0; 128], [0.0; 128]);
        session.pump()?;
        session.process(&[&input, &input], &mut [&mut l, &mut r])?;
        peak = peak.max(l.iter().chain(&r).map(|v| v.abs()).fold(0.0, f32::max));
        assert!(l.iter().chain(&r).all(|v| v.is_finite()));
    }
    assert!(peak > 0.001);
    assert_eq!(session.snapshot().scene.as_deref(), Some("clean"));
    assert!(!session.snapshot().scene_transitioning);
    super::worker::qualify_scenes(&store.read(&revision)?, root, world)?;
    // The same admitted scene controls can select input gates, preserving each
    // real NAM branch's own history as well as shared downstream effects.
    for side in ["l", "r"] {
        value["oxidal"]["graph"]["nodes"]
            .as_array_mut()
            .unwrap()
            .iter_mut()
            .find(|n| n["id"] == format!("scene_{side}"))
            .unwrap()["inputGains"] = json!([1, 1]);
        for (index, tone) in ["tone", "tone2"].into_iter().enumerate() {
            let gate = format!("feed_{side}_{index}");
            let mut n = node(&gate, "gain", 1, 1);
            n["inputGains"] = json!([if index == 0 { 1 } else { 0 }]);
            value["oxidal"]["graph"]["nodes"]
                .as_array_mut()
                .unwrap()
                .push(n);
            let input = value["oxidal"]["graph"]["edges"]
                .as_array_mut()
                .unwrap()
                .iter_mut()
                .find(|e| e["from"]["node"] == format!("input_{side}") && e["to"]["node"] == tone)
                .unwrap();
            let port = input["to"]["port"].as_u64().unwrap() as u8;
            input["to"] = json!({"node":gate,"port":0});
            value["oxidal"]["graph"]["edges"]
                .as_array_mut()
                .unwrap()
                .push(edge(&gate, 0, tone, port));
        }
    }
    for catalog in ["scenes", "branches"] {
        for scene in value["extensions"]["urn:oxidal:scenes:1"][catalog]
            .as_array_mut()
            .unwrap()
        {
            for gain in scene["gains"].as_array_mut().unwrap() {
                let side = if gain["node"] == "scene_l" { "l" } else { "r" };
                let index = gain["port"].as_u64().unwrap();
                gain["node"] = json!(format!("feed_{side}_{index}"));
                gain["port"] = json!(0);
            }
        }
    }
    value["requiredExtensions"]
        .as_array_mut()
        .unwrap()
        .push(json!("urn:oxidal:gain:1"));
    value["extensions"]["urn:oxidal:gain:1"] = json!({});
    let preserving = Bundle::from_parts(
        serde_json::to_vec(&value)?,
        BTreeMap::from([("current".into(), current.to_vec())]),
    )?;
    let preserving_revision = store.save(&preserving)?;
    std::fs::write(
        root.join("scene-trails-preset-revision"),
        preserving_revision,
    )?;
    super::worker::qualify_scenes(&preserving, root, world)?;
    println!(
        "parallel scenes: independent native A2 branches, shared LV2, finite PCM, worker selection and isolated offline recall pass; physical deadlines remain unqualified"
    );
    Ok(())
}

pub fn qualify_authoring(world: &World, bytes: &[u8], root: &Path) -> Result<(), Box<dyn Error>> {
    use oxidal_audio::structure::{AuthoringAction as A, ChainLane as L, StructureEdit as E};
    use oxidal_engine::{Session, protocol::*};
    let directory = root.join(format!(
        "hybrid-native-authoring-{}",
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)?
            .as_nanos()
    ));
    std::fs::create_dir_all(&directory)?;
    let bundle = Bundle::from_parts(
        serde_json::to_vec(&declaration(bytes)?)?,
        BTreeMap::from([("current".into(), bytes.to_vec())]),
    )?;
    let store = BundleStore::new(directory.join("bundles"));
    let revision = store.save(&bundle)?;
    let mut session = Session::new(bundle.clone(), world, 48000.0, 128, BUFFER_BUDGET)?;
    let initial = session.snapshot();
    let block = initial.authoring[0]
        .status
        .layout
        .left
        .iter()
        .find(|b| !b.insert)
        .unwrap()
        .id
        .clone();
    let send = |session: &mut Session, action: A| -> Result<(), String> {
        let s = session.snapshot();
        session.authoring_command(
            AuthoringCommand {
                session: s.session,
                expected_revision: s.revision,
                node: "tone".into(),
                action,
                scope: Default::default(),
            },
            &directory,
        )
    };
    assert!(
        send(
            &mut session,
            A::Edit {
                edit: E::Paste {
                    lane: L::Left,
                    index: 0
                }
            }
        )
        .is_err()
    );
    assert_eq!(session.snapshot().revision, initial.revision);
    assert!(
        send(
            &mut session,
            A::Copy {
                block_id: "stale".into()
            }
        )
        .is_err()
    );
    send(
        &mut session,
        A::Copy {
            block_id: block.clone(),
        },
    )?;
    assert!(session.snapshot().authoring[0].status.can_paste);
    assert!(!session.snapshot().modified && session.snapshot().working.is_empty());
    // A different rig and fresh owner share the device clipboard without copying
    // source global/device settings into the target native instance.
    let mut target_manifest = declaration(bytes)?;
    target_manifest["name"] = json!("Different clipboard target");
    let target_bundle = Bundle::from_parts(
        serde_json::to_vec(&target_manifest)?,
        BTreeMap::from([("current".into(), bytes.to_vec())]),
    )?;
    store.save(&target_bundle)?;
    let mut target = Session::new_with_working(
        target_bundle,
        world,
        48000.0,
        128,
        BUFFER_BUDGET,
        Some((&directory, &[])),
    )?;
    assert!(target.snapshot().authoring[0].status.can_paste);
    let cursor = target.snapshot();
    target.apply(ControlCommand {
        session: cursor.session,
        expected_revision: cursor.revision,
        target: Target::Native {
            node: "tone".into(),
            parameter: "outputLevel".into(),
        },
        value: 0.3,
        scope: Default::default(),
    })?;
    send(
        &mut target,
        A::Edit {
            edit: E::Paste {
                lane: L::Left,
                index: 0,
            },
        },
    )?;
    assert_eq!(
        target.snapshot().authoring[0]
            .status
            .layout
            .left
            .iter()
            .filter(|b| !b.insert)
            .count(),
        2
    );
    assert!(
        (target
            .snapshot()
            .controls
            .iter()
            .find(|c| c.target
                == Target::Native {
                    node: "tone".into(),
                    parameter: "outputLevel".into()
                })
            .unwrap()
            .value
            - 0.3)
            .abs()
            < 1e-5
    );
    let pasted = target.snapshot();
    let clip_path = directory.join("native-clipboard.json");
    let original_clip = std::fs::read(&clip_path)?;
    let mut invalid: serde_json::Value = serde_json::from_slice(&original_clip)?;
    invalid["profile"] = json!("0".repeat(64));
    std::fs::write(&clip_path, serde_json::to_vec(&invalid)?)?;
    assert!(
        send(
            &mut target,
            A::Edit {
                edit: E::Paste {
                    lane: L::Left,
                    index: 0
                }
            }
        )
        .is_err()
    );
    assert_eq!(target.snapshot().revision, pasted.revision);
    assert_eq!(
        target.snapshot().authoring[0].status.layout,
        pasted.authoring[0].status.layout
    );
    assert!(target.healthy());
    send(&mut target, A::Inspect)?;
    assert!(!target.snapshot().authoring[0].status.can_paste);
    std::fs::write(&clip_path, &original_clip)?;
    // Whole-native hybrid knobs share the same one-gesture history owner.
    use oxidal_audio::structure::LiveGesture as G;
    send(
        &mut target,
        A::Gesture {
            edit: G::Begin {
                owner: "mixed".into(),
                token: "gain".into(),
                target: "outputLevel".into(),
            },
        },
    )?;
    for sequence in 1..=5 {
        send(
            &mut target,
            A::Gesture {
                edit: G::Preview {
                    owner: "mixed".into(),
                    token: "gain".into(),
                    sequence,
                    value: 0.4 + sequence as f32 * 0.01,
                },
            },
        )?;
    }
    send(
        &mut target,
        A::Gesture {
            edit: G::Commit {
                owner: "mixed".into(),
                token: "gain".into(),
                sequence: 6,
                value: 0.5,
            },
        },
    )?;
    assert!(
        (target
            .snapshot()
            .controls
            .iter()
            .find(|c| c.target
                == Target::Native {
                    node: "tone".into(),
                    parameter: "outputLevel".into()
                })
            .unwrap()
            .value
            - 0.5)
            .abs()
            < 1e-5
    );
    let captured = target.snapshot();
    target = Session::new_with_working(
        store.read(&captured.source_revision)?,
        world,
        48000.0,
        128,
        BUFFER_BUDGET,
        Some((&directory, &captured.working)),
    )?;
    target.restore(&captured.recall())?;
    assert!(target.snapshot().authoring[0].status.can_undo);
    assert!(
        target.snapshot().authoring[0]
            .status
            .history_error
            .is_none()
    );
    send(&mut target, A::Undo)?;
    assert!(
        (target
            .snapshot()
            .controls
            .iter()
            .find(|c| c.target
                == Target::Native {
                    node: "tone".into(),
                    parameter: "outputLevel".into()
                })
            .unwrap()
            .value
            - 0.3)
            .abs()
            < 1e-5
    );
    // Clipboard contains its own model bytes, so deleting its source cannot break Paste.
    send(
        &mut session,
        A::Remove {
            block_id: block.clone(),
        },
    )?;
    send(
        &mut session,
        A::Edit {
            edit: E::Paste {
                lane: L::Left,
                index: 0,
            },
        },
    )?;
    assert_eq!(
        session.snapshot().authoring[0]
            .status
            .layout
            .left
            .iter()
            .filter(|b| !b.insert)
            .count(),
        1
    );
    send(&mut session, A::Undo)?;
    send(&mut session, A::Undo)?;
    assert_eq!(
        session.snapshot().authoring[0].status.layout,
        initial.authoring[0].status.layout
    );
    send(
        &mut session,
        A::Edit {
            edit: E::Duplicate {
                block_id: block.clone(),
                lane: L::Left,
                index: 0,
            },
        },
    )?;
    let duplicated = session.snapshot();
    assert!(duplicated.modified && duplicated.working.len() == 1);
    assert_eq!(
        duplicated.authoring[0]
            .status
            .layout
            .left
            .iter()
            .filter(|b| !b.insert)
            .count(),
        2
    );
    assert!(
        session
            .authoring_command(
                AuthoringCommand {
                    session: initial.session,
                    expected_revision: initial.revision,
                    node: "tone".into(),
                    action: A::Remove {
                        block_id: block.clone()
                    },
                    scope: Default::default(),
                },
                &directory
            )
            .is_err()
    );
    assert_eq!(session.snapshot().revision, duplicated.revision);
    send(&mut session, A::Undo)?;
    assert_eq!(
        session.snapshot().authoring[0].status.layout,
        initial.authoring[0].status.layout
    );
    send(&mut session, A::Redo)?;
    assert_eq!(
        session.snapshot().authoring[0].status.layout,
        duplicated.authoring[0].status.layout
    );
    let current = session.snapshot();
    session.apply(ControlCommand {
        session: current.session,
        expected_revision: current.revision,
        target: Target::Lv2 {
            node: "fx_l".into(),
            symbol: "gain".into(),
        },
        value: -2.0,
        scope: Default::default(),
    })?;
    let confirmed = session.snapshot();
    let recall = confirmed.recall();
    let stream: oxidal_audio::StreamConfig = serde_json::from_value(
        json!({"input":{"endpoint":"hw:CARD=Qualification,DEV=0","direction":"capture","sample_rate":48000,"channels":2,"format":"s16","period_frames":128,"periods":3},"output":{"endpoint":"hw:CARD=Qualification,DEV=0","direction":"playback","sample_rate":48000,"channels":2,"format":"s16","period_frames":128,"periods":3},"input_map":[0,1],"output_map":[0,1]}),
    )?;
    let saved = oxidal_engine::save_revision_with_models(
        &store,
        world,
        SaveRequest {
            settings: StartRig {
                active_position: 0,
                revision: revision.clone(),
                stream,
                recall: Some(recall.clone()),
                prepared: vec![],
                midi: None,
            },
            recall: recall.clone(),
            name: "Hybrid authored native blocks".into(),
        },
        &directory,
    )?;
    let saved_bundle = store.read(&saved)?;
    assert!(saved_bundle.manifest().native_settings()?.is_some());
    let mut expected = Session::new_with_working(
        bundle.clone(),
        world,
        48000.0,
        128,
        BUFFER_BUDGET,
        Some((&directory, &recall.working)),
    )?;
    expected.restore(&recall)?;
    let mut fresh = Session::new(saved_bundle.clone(), world, 48000.0, 128, BUFFER_BUDGET)?;
    let fresh_recall = fresh.snapshot().recall();
    fresh.restore(&fresh_recall)?;
    assert_eq!(fresh.snapshot().controls.len(), confirmed.controls.len());
    assert_eq!(
        fresh.snapshot().authoring[0].status.layout,
        duplicated.authoring[0].status.layout
    );
    assert!(fresh.snapshot().working.is_empty() && !fresh.snapshot().modified);
    let mut error = 0.0_f32;
    for chunk in 0..32 {
        let left: Vec<f32> = (0..128)
            .map(|i| ((chunk * 128 + i) as f32 * 0.07).sin() * 0.02)
            .collect();
        let right = left.clone();
        let mut a = [0.0; 128];
        let mut b = a;
        let mut c = a;
        let mut d = a;
        expected.process(&[&left, &right], &mut [&mut a, &mut b])?;
        fresh.process(&[&left, &right], &mut [&mut c, &mut d])?;
        error = a
            .into_iter()
            .zip(c)
            .chain(b.into_iter().zip(d))
            .map(|(x, y)| (x - y).abs())
            .fold(error, f32::max);
    }
    assert!(
        error < 1e-5,
        "hybrid structural offline PCM differs: {error}"
    );
    std::fs::rename(
        directory.join("native-checkpoints"),
        directory.join("checkpoints-away"),
    )?;
    let offline = Session::new(saved_bundle, world, 48000.0, 128, BUFFER_BUDGET)?;
    assert_eq!(
        offline.snapshot().authoring[0].status.layout,
        duplicated.authoring[0].status.layout
    );
    assert_eq!(store.read(&revision)?.resource("current"), Some(bytes));
    send(
        &mut session,
        A::Edit {
            edit: E::Stereo { enabled: true },
        },
    )?;
    let before_swap = session.snapshot().authoring[0].status.layout.clone();
    send(&mut session, A::Edit { edit: E::Swap })?;
    let swapped = session.snapshot().authoring[0].status.layout.clone();
    assert_eq!(swapped.left, before_swap.right);
    assert_eq!(swapped.right, before_swap.left);
    send(&mut session, A::Edit { edit: E::Reset })?;
    assert!(
        session.snapshot().authoring[0]
            .status
            .layout
            .left
            .iter()
            .all(|b| b.insert)
    );
    send(&mut session, A::Undo)?;
    assert_eq!(session.snapshot().authoring[0].status.layout, swapped);
    eprintln!(
        "mixed: native clipboard deletion/paste, swap/reset/undo, duplicate/undo/redo, peer LV2 state, isolated Save, cache-free recall and deterministic PCM passed ({error})"
    );
    Ok(())
}

/// Focused selection of the same model gate also called by the full qualifier.
pub fn qualify_models(world: &World, bytes: &[u8], root: &Path) -> Result<(), Box<dyn Error>> {
    let bundle = Bundle::from_parts(
        serde_json::to_vec(&declaration(bytes)?)?,
        BTreeMap::from([("current".into(), bytes.to_vec())]),
    )?;
    super::worker::qualify_models(world, &bundle, root)
}
