// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Serial mono and stereo gain with one optional short cabinet impulse.
//! The simulator refuses parallel paths and effects that require the native worker.
use super::check;
use oxidal_presets::manifest::{Host, Manifest, Node, NodeKind, Scene};
use std::sync::atomic::AtomicBool;

const UNSUPPORTED: &str = "This preset needs the native rig worker. The simulator supports serial mono or stereo gain and a short cabinet impulse.";
const CABINET: &str = "urn:oxidal:simulator:cabinet";

fn cabinet(host: &Host, node: &Node, scene: Option<&Scene>) -> Result<Vec<f32>, String> {
    let plugin = host
        .lv2
        .iter()
        .find(|p| Some(&p.id) == node.instance.as_ref())
        .ok_or(UNSUPPORTED)?;
    if plugin.plugin_uri != CABINET
        || !(1..=64).contains(&plugin.controls.len())
        || !plugin.required_features.is_empty()
        || scene.is_some_and(|s| {
            s.controls
                .iter()
                .any(|c| c.node == node.id && !plugin.controls.contains_key(&c.symbol))
        })
    {
        return Err(UNSUPPORTED.into());
    }
    let bypass = scene
        .and_then(|s| s.bypass.iter().find(|b| b.node == node.id))
        .map(|b| b.value)
        .or(node.bypassed)
        .ok_or(UNSUPPORTED)?;
    let mut taps = Vec::new();
    for n in 0..plugin.controls.len() {
        let name = format!("tap_{n}");
        let base = *plugin.controls.get(&name).ok_or(UNSUPPORTED)?;
        let value = scene
            .and_then(|s| {
                s.controls
                    .iter()
                    .find(|c| c.node == node.id && c.symbol == name)
            })
            .map_or(base, |c| c.value);
        if !(-4.0..=4.0).contains(&value) {
            return Err(UNSUPPORTED.into());
        }
        taps.push(value as f32);
    }

    Ok(if bypass { vec![1.] } else { taps })
}

// Follow each port separately. A stereo recipe surrounds its single-channel
// scene gains with stereo nodes, and node storage order need not be signal order.
fn route(
    host: &Host,
    scene: Option<&Scene>,
    width: u8,
    side: u8,
    used: &mut [bool],
) -> Result<f32, String> {
    let graph = &host.graph;
    let mut node = graph
        .nodes
        .iter()
        .find(|n| n.kind == NodeKind::Input)
        .ok_or(UNSUPPORTED)?;
    let mut port = side;
    let mut scale = 1.0;
    loop {
        let (index, edge) = graph
            .edges
            .iter()
            .enumerate()
            .find(|(_, e)| e.from.node == node.id && e.from.port == port)
            .ok_or(UNSUPPORTED)?;
        if std::mem::replace(&mut used[index], true) {
            return Err(UNSUPPORTED.into());
        }
        node = graph
            .nodes
            .iter()
            .find(|n| n.id == edge.to.node)
            .ok_or(UNSUPPORTED)?;
        port = edge.to.port;
        match node.kind {
            NodeKind::Output if port == side && node.audio_inputs == width => return Ok(scale),
            NodeKind::Gain if port == 0 && node.audio_inputs == 1 && node.audio_outputs == 1 => {
                let gain = scene
                    .and_then(|s| s.gains.iter().find(|g| g.node == node.id && g.port == 0))
                    .map(|g| g.value)
                    .or_else(|| node.input_gains.as_ref()?.first().copied())
                    .ok_or(UNSUPPORTED)?;
                scale *= gain as f32;
            }
            NodeKind::Lv2
                if port == side && node.audio_inputs == width && node.audio_outputs == width => {}
            _ => return Err(UNSUPPORTED.into()),
        }
    }
}

pub(super) fn process(
    manifest: &Manifest,
    scene: Option<&Scene>,
    mut samples: Vec<f32>,
    channels: u16,
    trim_db: f32,
    cancelled: &AtomicBool,
) -> Result<Vec<[f32; 2]>, String> {
    check(cancelled)?;
    let host = manifest.oxidal.as_ref().ok_or(UNSUPPORTED)?;
    let graph = &host.graph;
    let width = graph
        .nodes
        .iter()
        .find(|n| n.kind == NodeKind::Input)
        .ok_or(UNSUPPORTED)?
        .audio_outputs;
    let stride = usize::from(channels);
    if !(1..=2).contains(&width)
        || !(1..=u16::from(width)).contains(&channels)
        || !samples.len().is_multiple_of(stride)
        || graph.nodes.len() > 34
        || !manifest.resources.is_empty()
        || !manifest.tone3000.instances.is_empty()
        || scene.is_some_and(|s| !s.native_controls.is_empty() || !s.native_bypass.is_empty())
    {
        return Err(UNSUPPORTED.into());
    }
    let mut used = vec![false; graph.edges.len()];
    let mut gains = [10f32.powf(trim_db / 20.); 2];
    for side in 0..width {
        gains[usize::from(side)] *= route(host, scene, width, side, &mut used)?;
    }
    if width == 1 {
        gains[1] = gains[0];
    }
    if used.iter().any(|v| !*v) {
        return Err(UNSUPPORTED.into());
    }
    let mut effects = graph.nodes.iter().filter(|n| n.kind == NodeKind::Lv2);
    if let Some(node) = effects.next() {
        if effects.next().is_some() {
            return Err(UNSUPPORTED.into());
        }
        let taps = cabinet(host, node, scene)?;
        // Both channels use the same linear filter. Traverse in reverse so each
        // tap sees original samples of its own channel. Constant gains commute
        // with the filter and can be applied after a mono source is duplicated.
        for frame in (0..samples.len() / stride).rev() {
            if frame % 1024 == 0 {
                check(cancelled)?;
            }
            for channel in 0..stride {
                let at = frame * stride + channel;
                samples[at] = taps
                    .iter()
                    .take(frame + 1)
                    .enumerate()
                    .map(|(k, t)| t * samples[at - k * stride])
                    .sum();
            }
        }
    }
    Ok(samples
        .chunks_exact(stride)
        .map(|frame| [frame[0] * gains[0], frame[stride - 1] * gains[1]])
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;
    use oxidal_presets::Bundle;
    use serde_json::json;
    fn bundle(second: f32, uri: &str) -> Bundle {
        let edge = |a: &str, b: &str| json!({"from":{"node":a,"port":0},"to":{"node":b,"port":0}});
        let m = json!({
            "format":"oxidal.preset","formatVersion":1,"name":"Dry path",
            "id":"68448a6d-0168-4fc8-b337-c12959165271",
            "tone3000":{"instances":[]},"resources":[],
            "extensions":{"urn:oxidal:gain:1":{},"urn:oxidal:scenes:1":{"fade_ms":10,
                "scenes":[{"id":"low","name":"Low","gains":[{"node":"gain","port":0,"value":0.5}]},
                    {"id":"high","name":"High","gains":[{"node":"gain","port":0,"value":1.0}]}]}},
            "requiredExtensions":["urn:oxidal:gain:1","urn:oxidal:scenes:1"],
            "oxidal":{"graph":{"nodes":[
                {"id":"in","kind":"input","audioInputs":0,"audioOutputs":1},
                {"id":"gain","kind":"gain","audioInputs":1,"audioOutputs":1,"inputGains":[1.0]},
                {"id":"cab","kind":"lv2","audioInputs":1,"audioOutputs":1,"instance":"cab","bypassed":false},
                {"id":"out","kind":"output","audioInputs":1,"audioOutputs":0}],
                "edges":[edge("in","gain"),edge("gain","cab"),edge("cab","out")]},
                "lv2":[{"id":"cab","pluginUri":uri,"controls":{"tap_0":0.5,"tap_1":second},"assets":[],"requiredFeatures":[]}],
                "recall":{"tails":"cut"}}});
        Bundle::from_parts(m.to_string().into_bytes(), Default::default()).unwrap()
    }

    #[test]
    fn changed_cabinet_alters_only_its_own_revision_and_impulse_response() {
        let a = bundle(0.25, CABINET);
        let b = bundle(-0.25, CABINET);
        let control = bundle(0.25, CABINET);
        assert_eq!(a.revision(), control.revision());
        assert_ne!(a.revision(), b.revision());
        let cancelled = AtomicBool::new(false);
        let run = |b: &Bundle, name: &str| {
            let scene = super::super::scene(b.manifest(), &json!({"scene":name}))?;
            process(
                b.manifest(),
                scene.as_ref(),
                vec![1., 0., 0.],
                1,
                0.,
                &cancelled,
            )
        };
        assert_eq!(run(&a, "low").unwrap(), [[0.25; 2], [0.125; 2], [0.; 2]]);
        assert_eq!(run(&b, "low").unwrap(), [[0.25; 2], [-0.125; 2], [0.; 2]]);
        assert_eq!(
            run(&control, "high").unwrap(),
            [[0.5; 2], [0.25; 2], [0.; 2]]
        );
        assert!(run(&control, "gone").is_err());
        assert!(run(&bundle(0.25, "urn:unsupported:effect"), "low").is_err());
        cancelled.store(true, std::sync::atomic::Ordering::Release);
        assert_eq!(run(&a, "high").unwrap_err(), "Cancelled");
    }

    #[test]
    fn stereo_recipe_preserves_channel_routing_and_the_selected_scene() {
        let edge = |a: &str, from: u8, b: &str, to: u8| json!({"from":{"node":a,"port":from},"to":{"node":b,"port":to}});
        let choice = |id: &str, name: &str, left: f64, right: f64, tap: f64| {
            json!({
                "id":id,"name":name,"gains":[
                    {"node":"scene-return-0","port":0,"value":left},{"node":"scene-return-1","port":0,"value":right}],
                "controls":[{"node":"fx-1","symbol":"tap_1","value":tap}]
            })
        };
        let m = json!({
            "format":"oxidal.preset","formatVersion":1,"name":"Two scenes",
            "id":"68448a6d-0168-4fc8-b337-c12959165271",
            "tone3000":{"instances":[]},"resources":[],
            "extensions":{"urn:oxidal:gain:1":{},"urn:oxidal:scenes:2":{"fade_ms":15,
                "scenes":[choice("scene-1","Clean",1.,1.,0.25),choice("scene-2","Lead",0.5,1.,-0.25)]}},
            "requiredExtensions":["urn:oxidal:gain:1","urn:oxidal:scenes:2"],
            "oxidal":{"graph":{"nodes":[
                {"id":"in","kind":"input","audioInputs":0,"audioOutputs":2},
                {"id":"fx-1","kind":"lv2","audioInputs":2,"audioOutputs":2,"instance":"fx-1","bypassed":false},
                {"id":"scene-return-0","kind":"gain","audioInputs":1,"audioOutputs":1,"inputGains":[1.0]},
                {"id":"scene-return-1","kind":"gain","audioInputs":1,"audioOutputs":1,"inputGains":[1.0]},
                {"id":"out","kind":"output","audioInputs":2,"audioOutputs":0}],
                "edges":[edge("in",0,"fx-1",0),edge("in",1,"fx-1",1),
                    edge("fx-1",0,"scene-return-0",0),edge("fx-1",1,"scene-return-1",0),
                    edge("scene-return-0",0,"out",0),edge("scene-return-1",0,"out",1)]},
                "lv2":[{"id":"fx-1","pluginUri":CABINET,"controls":{"tap_0":0.5,"tap_1":0.25,"tap_2":0.125},"assets":[],"requiredFeatures":[]}],
                "recall":{"tails":"preserve"}}});
        let mut manifest = Manifest::parse(m.to_string().as_bytes()).unwrap();
        let lead = super::super::scene(&manifest, &json!({"scene":"scene-2"})).unwrap();
        let cancelled = AtomicBool::new(false);
        let stereo = process(
            &manifest,
            lead.as_ref(),
            vec![1., 0., 0., 1., 0., 0.],
            2,
            0.,
            &cancelled,
        )
        .unwrap();
        assert_eq!(stereo, [[0.25, 0.], [-0.125, 0.5], [0.0625, -0.25]]);
        let mono = process(&manifest, None, vec![1., 0., 0.], 1, 0., &cancelled).unwrap();
        assert_eq!(mono, [[0.5; 2], [0.25; 2], [0.125; 2]]);
        let graph = &mut manifest.oxidal.as_mut().unwrap().graph;
        graph.edges[4].to.port = 1;
        graph.edges[5].to.port = 0;
        assert_eq!(
            process(&manifest, None, vec![1., 0., 0.], 1, 0., &cancelled).unwrap_err(),
            UNSUPPORTED
        );
    }
}
