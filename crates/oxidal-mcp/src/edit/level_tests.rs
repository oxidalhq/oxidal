// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Opens presets wired like Oxidal's own, edits them and builds them again. The
//! test follows the signal through both graphs, so a level on the wrong side of
//! an amp counts as another sound.
use super::*;
use crate::recipe::{Capture, sketch};

const CAPTURES: [(&str, &str); 4] = [
    ("1:1", "amp-cab"),
    ("1:2", "amp-cab"),
    ("1:3", "amp-cab"),
    ("3:1", "pedal"),
];
fn with_shelf<T>(run: impl FnOnce(&Shelf) -> T) -> T {
    let captures = CAPTURES
        .map(|(id, gear)| {
            let capture = Capture {
                name: id.into(),
                gear: gear.into(),
                sha256: id.into(),
                bytes: 1,
                source: Value::Null,
            };
            (id.to_owned(), capture)
        })
        .into();
    let plugins: Vec<Value> = ["eq", "echo", "pitch"].map(effect).into();
    run(&Shelf {
        captures: &captures,
        plugins: &plugins,
        profile: "p".into(),
        interface: Default::default(),
    })
}
fn effect(name: &str) -> Value {
    let audio = |side: &str| json!({"audio": true, side: true});
    json!({"uri": format!("urn:oxidal:plugin:{name}#stereo"), "name": name, "ports": [
        audio("input"), audio("input"), audio("output"), audio("output"),
        {"symbol": "mix", "control": true, "input": true, "minimum": 0, "maximum": 100, "default": 20}]})
}

/// A preset as Oxidal's own are wired: a level before each path, for the scene
/// mix, and one at the end.
struct Factory {
    rig: Value,
    count: usize,
}
type Pair = [(String, u64); 2];
impl Factory {
    fn node(&mut self, id: &str, kind: &str, inputs: usize, outputs: usize, gains: Option<Value>) {
        let mut node =
            json!({"id": id, "kind": kind, "audioInputs": inputs, "audioOutputs": outputs});
        if let Some(gains) = gains {
            node["inputGains"] = gains;
        }
        let nodes = &mut self.rig["oxidal"]["graph"]["nodes"];
        nodes.as_array_mut().unwrap().push(node);
    }
    fn link(&mut self, from: &(String, u64), to: &str, port: u64) {
        let edge =
            json!({"from": {"node": from.0, "port": from.1}, "to": {"node": to, "port": port}});
        let edges = &mut self.rig["oxidal"]["graph"]["edges"];
        edges.as_array_mut().unwrap().push(edge);
    }
    fn chain(&mut self, names: &[&str], mut at: Pair) -> Pair {
        for name in names {
            self.count += 1;
            let id = format!("fx-{}", self.count);
            let capture = name.contains(':');
            self.node(&id, if capture { "tone3000" } else { "lv2" }, 2, 2, None);
            let nodes = self.rig["oxidal"]["graph"]["nodes"].as_array_mut().unwrap();
            let node = nodes.last_mut().unwrap();
            node["instance"] = json!(id);
            node["bypassed"] = json!(false);
            if capture {
                let file = format!("file-{id}");
                self.rig["tone3000"]["instances"]
                    .as_array_mut()
                    .unwrap()
                    .push(json!({"id": id, "preset": file}));
                let resource = json!({"id": file, "kind": "tone3000-preset", "sha256": name});
                self.rig["resources"].as_array_mut().unwrap().push(resource);
            } else {
                let held = json!({"id": id, "pluginUri": effect(name)["uri"], "controls": {"mix": 20}, "assets": []});
                self.rig["oxidal"]["lv2"].as_array_mut().unwrap().push(held);
            }
            self.link(&at[0], &id, 0);
            self.link(&at[1], &id, 1);
            at = [(id.clone(), 0), (id, 1)];
        }
        at
    }
    fn level(&mut self, name: &str, value: f64, from: &Pair) -> Pair {
        [0, 1].map(|side| {
            let id = format!("{name}-{side}");
            self.node(&id, "gain", 1, 1, Some(json!([value])));
            self.link(&from[side], &id, 0);
            (id, 0)
        })
    }
}
/// `scenes` holds a name, the level into each path and the level at the end.
fn factory(
    before: &[&str],
    paths: &[(&str, &[&str])],
    after: &[&str],
    scenes: &[(&str, &[f64], f64)],
) -> Value {
    let mut made = Factory {
        rig: json!({"name": "Oxidal · Test", "id": "x", "resources": [], "tone3000": {"instances": []},
            "oxidal": {"graph": {"nodes": [{"id": "in", "kind": "input", "audioInputs": 0, "audioOutputs": 2}], "edges": []}, "lv2": []},
            "extensions": {"urn:oxidal:authoring": {"origin": "oxidal_example", "labels": {}}}}),
        count: 0,
    };
    let (_, opening, last) = scenes[0];
    let single = paths.len() == 1;
    let mut at = made.chain(before, [("in".into(), 0), ("in".into(), 1)]);
    if !single {
        at = [0, 1].map(|side: usize| {
            let id = format!("scene-input-{side}");
            made.node(&id, "split", 1, paths.len(), None);
            made.link(&at[side], &id, 0);
            (id, 0)
        });
    }
    let mut ends = Vec::new();
    for (n, (name, blocks)) in paths.iter().enumerate() {
        let from = at
            .clone()
            .map(|(id, port)| (id, if single { port } else { n as u64 }));
        let feed = made.level(&format!("scene-feed-{n}"), opening[n], &from);
        for (id, _) in &feed {
            made.rig["extensions"]["urn:oxidal:authoring"]["labels"][id] =
                json!(format!("{name} send"));
        }
        ends.push(made.chain(blocks, feed));
    }
    at = if single {
        ends.remove(0)
    } else {
        [0, 1].map(|side: usize| {
            let id = format!("scene-return-{side}");
            let gains = json!(vec![1.0; ends.len()]);
            made.node(&id, "merge", ends.len(), 1, Some(gains));
            for (port, end) in ends.iter().enumerate() {
                made.link(&end[side], &id, port as u64);
            }
            (id, 0)
        })
    };
    at = made.chain(after, at);
    at = made.level("scene-level", last, &at);
    made.node("out", "output", 2, 0, None);
    made.link(&at[0], "out", 0);
    made.link(&at[1], "out", 1);
    let gain = |node: String, value: f64| json!({"node": node, "port": 0, "value": value});
    let all: Vec<_> = scenes
        .iter()
        .enumerate()
        .map(|(n, (name, mix, level))| {
            let mut gains = Vec::new();
            for side in 0..2 {
                for (path, value) in mix.iter().enumerate() {
                    gains.push(gain(format!("scene-feed-{path}-{side}"), *value));
                }
                gains.push(gain(format!("scene-level-{side}"), *level));
            }
            json!({"id": format!("scene-{}", n + 1), "name": name, "gains": gains})
        })
        .collect();
    made.rig["extensions"]["urn:oxidal:scenes:1"] = json!({"fade_ms": 15, "scenes": all});
    made.rig
}

/// What reaches one input in a scene: every block that feeds it, what that block
/// gets itself, and the level between them. Silence feeds nothing.
fn heard(rig: &Value, scene: &Value, node: &str, port: u64) -> Vec<(Value, f64)> {
    let graph = &rig["oxidal"]["graph"];
    let mut out: Vec<(Value, f64)> = Vec::new();
    for edge in list(graph, "edges") {
        if edge["to"]["node"] != node || edge["to"]["port"] != port {
            continue;
        }
        let from = list(graph, "nodes")
            .iter()
            .find(|n| n["id"] == edge["from"]["node"])
            .unwrap();
        let (id, side) = (text(from, "id"), edge["from"]["port"].as_u64().unwrap());
        match text(from, "kind") {
            "input" => out.push((json!(["guitar", side]), 1.0)),
            "split" => out.extend(heard(rig, scene, id, 0)),
            "gain" | "merge" => {
                for (at, saved) in list(from, "inputGains").iter().enumerate() {
                    let level =
                        gain_in(scene, id, at as u64).unwrap_or_else(|| saved.as_f64().unwrap());
                    let feeds = heard(rig, scene, id, at as u64);
                    out.extend(feeds.into_iter().map(|(what, by)| (what, by * level)));
                }
            }
            _ => {
                let instance = &from["instance"];
                let effect = list(&rig["oxidal"], "lv2")
                    .iter()
                    .find(|l| &l["id"] == instance);
                let name = effect.map_or_else(
                    || {
                        let held = list(&rig["tone3000"], "instances")
                            .iter()
                            .find(|i| &i["id"] == instance)
                            .unwrap();
                        list(rig, "resources")
                            .iter()
                            .find(|r| r["id"] == held["preset"])
                            .unwrap()["sha256"]
                            .clone()
                    },
                    |effect| {
                        let knobs = effect["controls"].as_object().unwrap().iter();
                        let knobs = knobs.map(|(symbol, saved)| {
                            let moved = list(scene, "controls")
                                .iter()
                                .find(|c| c["node"] == id && c["symbol"] == symbol.as_str());
                            let value = moved.map_or(saved, |c| &c["value"]).as_f64().unwrap();
                            format!(" {symbol} {value}")
                        });
                        let uri = text(effect, "pluginUri").to_owned();
                        json!([uri, knobs.collect::<String>()].concat())
                    },
                );
                let fed = [0, 1].map(|side| heard(rig, scene, id, side));
                if fed.iter().any(|f| !f.is_empty()) {
                    out.push((json!([name, side, fed]), 1.0));
                }
            }
        }
    }
    out.retain(|(_, level)| level.abs() > 1e-9);
    // Paths can come back in another order.
    out.sort_by_key(|(what, _)| names(what));
    out
}
fn names(what: &Value) -> String {
    match what {
        Value::Array(all) => all.iter().map(names).collect(),
        Value::Number(_) => String::new(),
        other => other.to_string(),
    }
}
fn close(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Array(a), Value::Array(b)) => {
            a.len() == b.len() && a.iter().zip(b).all(|(a, b)| close(a, b))
        }
        (Value::Number(a), Value::Number(b)) => {
            (a.as_f64().unwrap() - b.as_f64().unwrap()).abs() < 6e-4
        }
        _ => a == b,
    }
}
fn assert_same_sound(a: &Value, b: &Value) {
    let none = [Value::Null];
    let all = |rig| match list(scenes(rig), "scenes") {
        [] => none.to_vec(),
        all => all.to_vec(),
    };
    let (first, second) = (all(a), all(b));
    assert!(first.len() == second.len() || first == none);
    for (one, two) in first.iter().zip(&second) {
        let [one, two] = [(a, one), (b, two)]
            .map(|(rig, scene)| json!([heard(rig, scene, "out", 0), heard(rig, scene, "out", 1)]));
        assert!(close(&one, &two), "\n{one}\n{two}");
    }
}
/// Opens, changes and builds, and gives the recipe, the notes and the result.
fn edited(rig: &Value, changes: &[Value]) -> (Value, Vec<String>, Value) {
    with_shelf(|shelf| {
        let (mut recipe, notes) = open(rig, shelf).unwrap();
        patch(&mut recipe, changes).unwrap();
        let made = build(&recipe, shelf, "y").unwrap().0;
        let made: Value = serde_json::from_str(text(&made, "manifest_json")).unwrap();
        // What was built opens as the same sound, with and without its recipe.
        for forget in [false, true] {
            let mut saved = made.clone();
            if forget {
                saved["extensions"].as_object_mut().unwrap().remove(RECIPE);
            }
            let (again, lost) = open(&saved, shelf).unwrap();
            assert_eq!(lost, Vec::<String>::new());
            let again = build(&again, shelf, "z").unwrap().0;
            let again = serde_json::from_str(text(&again, "manifest_json")).unwrap();
            assert_same_sound(&made, &again);
        }
        (recipe, notes, made)
    })
}

/// Three amps that take turns, and one scene that blends two at other levels.
fn three_amps() -> Value {
    factory(
        &[],
        &[("Blue", &["1:1"]), ("Green", &["1:2"]), ("Red", &["1:3"])],
        &["eq", "echo"],
        &[
            ("Blue", &[1.0, 0.0, 0.0], 0.868_847),
            ("Green", &[0.0, 1.0, 0.0], 0.937_368),
            ("Red", &[0.0, 0.0, 1.0], 0.942_363),
            ("Chug", &[0.0, 0.9, 0.35], 0.477_729),
        ],
    )
}
#[test]
fn amps_that_take_turns_keep_their_drive_and_their_scene_levels() {
    let rig = three_amps();
    let (recipe, notes, made) = edited(&rig, &[]);
    assert_eq!(notes, Vec::<String>::new());
    assert_same_sound(&rig, &made);
    // An amp that a scene leaves out is missing from its mix, as in any recipe.
    assert_eq!(recipe["scenes"][0]["mix"], json!({"Blue": 1.0}));
    assert_eq!(
        recipe["scenes"][3]["mix"],
        json!({"Green": 1.0, "Red": 1.0})
    );
    assert_eq!(
        recipe["scenes"][3]["blend"],
        json!({"Green-feed": {"level": 0.9}, "Red-feed": {"level": 0.35}, "output-level": {"level": 0.4777}})
    );
    assert_eq!(recipe["paths"]["Blue"].as_array().unwrap().len(), 1);
    with_shelf(|shelf| {
        let chain = sketch(&recipe, shelf);
        assert!(
            chain.contains("Green: Level (Green-feed) > 1:2")
                && chain.ends_with("Level (output-level) > OUT"),
            "{chain}"
        );
    });
}
#[test]
fn a_scene_that_drives_the_amp_less_still_does_after_an_edit() {
    let rig = factory(
        &["eq"],
        &[("Stack", &["1:1"]), ("Octave down", &["1:1", "pitch"])],
        &["echo"],
        &[
            ("Rhythm", &[0.75, 0.0], 0.868_847),
            ("Lead", &[1.0, 0.0], 0.748_545),
            ("Thick", &[1.0, 0.4], 0.625_445),
        ],
    );
    let (recipe, notes, made) = edited(&rig, &[]);
    assert_eq!(notes, Vec::<String>::new());
    assert_same_sound(&rig, &made);
    assert_eq!(recipe["scenes"][0]["mix"], json!({"Stack": 1.0}));
    assert_eq!(
        recipe["scenes"][0]["blend"]["Stack-feed"],
        json!({"level": 0.75})
    );
    // An edit elsewhere leaves the drive alone.
    let block = json!({"effect": "urn:oxidal:plugin:eq#stereo", "key": "new"});
    let add = json!({"op": "add", "path": "/before/0", "value": block});
    let (_, _, more) = edited(&rig, &[add]);
    let into_amp = |rig: &Value, n: usize| {
        let scene = &list(scenes(rig), "scenes")[n];
        let amp = list(&rig["oxidal"]["graph"], "nodes")
            .iter()
            .filter(|n| text(n, "kind") == "tone3000")
            .map(|n| heard(rig, scene, text(n, "id"), 0)[0].1);
        amp.fold(0.0, f64::max)
    };
    assert_eq!((into_amp(&more, 0), into_amp(&more, 1)), (0.75, 1.0));
}
#[test]
fn one_chain_keeps_its_drive_and_a_level_above_the_usual_limit() {
    let rig = factory(
        &[],
        &[("Main", &["3:1", "1:1"])],
        &["echo"],
        &[("Near", &[1.0], 4.0), ("Far", &[0.5], 2.818_383)],
    );
    let (recipe, notes, made) = edited(&rig, &[]);
    assert_eq!(notes, Vec::<String>::new());
    assert!(recipe["paths"].is_null(), "{recipe}");
    assert_same_sound(&rig, &made);
}
#[test]
fn a_path_whose_tail_rings_on_stays_open_while_nothing_feeds_it() {
    let rig = factory(
        &[],
        &[("Dry", &["1:1"]), ("Wet", &["1:2", "echo"])],
        &[],
        &[("One", &[1.0, 0.0], 1.0), ("Two", &[0.0, 1.0], 1.0)],
    );
    let (recipe, _, made) = edited(&rig, &[]);
    assert_same_sound(&rig, &made);
    assert_eq!(recipe["scenes"][0]["mix"], json!({"Dry": 1.0, "Wet": 1.0}));
    assert_eq!(
        recipe["scenes"][0]["blend"]["Wet-feed"],
        json!({"level": 0.0})
    );
    assert_eq!(recipe["scenes"][1]["mix"], json!({"Wet": 1.0}));
}
#[test]
fn a_level_between_two_blocks_stays_there() {
    let level = |v: f64| json!({"parallel": {"level": {"blocks": [], "level": v, "pan": 0.5}}, "key": "push"});
    let recipe = json!({"name": "A", "after": [{"gear": "3:1"}, level(2.0), {"gear": "1:1"}, {"effect": "echo"}],
        "scenes": [{"name": "One"}, {"name": "Two", "blend": {"push": {"level": 0.3}}}]});
    let mut made = with_shelf(|shelf| {
        let made = build(&recipe, shelf, "x").unwrap().0;
        serde_json::from_str::<Value>(text(&made, "manifest_json")).unwrap()
    });
    made["extensions"].as_object_mut().unwrap().remove(RECIPE);
    let (_, notes, again) = edited(&made, &[]);
    assert_eq!(notes, Vec::<String>::new());
    assert_same_sound(&made, &again);
}
#[test]
fn paths_drawn_in_the_app_keep_their_levels_without_any_scene() {
    // The app names the sides, and a preset without scenes has only saved levels.
    let mut rig = three_amps();
    rig["extensions"]
        .as_object_mut()
        .unwrap()
        .remove("urn:oxidal:scenes:1");
    let mut named = rig.to_string();
    for (side, word) in ["left", "right"].iter().enumerate() {
        for name in ["scene-input", "scene-return", "scene-level"] {
            named = named.replace(&format!("{name}-{side}\""), &format!("{name}-{word}\""));
        }
        for path in 0..3 {
            named = named.replace(
                &format!("scene-feed-{path}-{side}"),
                &format!("scene-feed-{word}-{path}"),
            );
        }
    }
    let mut rig: Value = serde_json::from_str(&named).unwrap();
    for node in rig["oxidal"]["graph"]["nodes"].as_array_mut().unwrap() {
        let gains = match text(node, "id") {
            "scene-return-left" => json!([0.5, 0.8, 0.0]),
            "scene-return-right" => json!([0.5, 0.2, 0.0]),
            "scene-feed-left-1" | "scene-feed-right-1" => json!([0.6]),
            _ => continue,
        };
        node["inputGains"] = gains;
    }
    let (_, notes, made) = edited(&rig, &[]);
    assert_eq!(notes, Vec::<String>::new());
    assert_same_sound(&rig, &made);
}
#[test]
fn what_cannot_be_carried_over_is_named() {
    let set = |rig: &mut Value, scene: usize, node: &str, value: f64| {
        let gains = &mut rig["extensions"]["urn:oxidal:scenes:1"]["scenes"][scene]["gains"];
        let gains = gains.as_array_mut().unwrap();
        gains.iter_mut().find(|g| g["node"] == node).unwrap()["value"] = json!(value);
    };
    // Each scene places the path somewhere else.
    let mut rig = three_amps();
    set(&mut rig, 3, "scene-feed-1-0", 0.2);
    let (_, notes, _) = edited(&rig, &[]);
    assert!(
        notes.len() == 1 && notes[0].contains("In scene Chug, Green-feed"),
        "{notes:?}"
    );
    // A flipped polarity is refused rather than saved as silence.
    let mut rig = three_amps();
    set(&mut rig, 3, "scene-level-0", -0.5);
    with_shelf(|shelf| assert!(open(&rig, shelf).unwrap_err().contains("cannot describe")));
    // A level on the right only, which the left does not show.
    let mut rig = three_amps();
    let graph = &mut rig["oxidal"]["graph"];
    let nodes = graph["nodes"].as_array_mut().unwrap();
    nodes.push(json!({"id": "odd", "kind": "gain", "audioInputs": 1, "audioOutputs": 1, "inputGains": [0.5]}));
    let edges = graph["edges"].as_array_mut().unwrap();
    let last = edges
        .iter_mut()
        .find(|e| e["to"] == json!({"node": "out", "port": 1}));
    let from = std::mem::replace(
        &mut last.unwrap()["from"],
        json!({"node": "odd", "port": 0}),
    );
    edges.push(json!({"from": from, "to": {"node": "odd", "port": 0}}));
    let notes = with_shelf(|shelf| open(&rig, shelf).unwrap().1);
    assert_eq!(notes, ["The level at odd is not carried over."]);
}
#[test]
fn a_path_above_its_limit_keeps_its_level_in_every_scene() {
    let mut rig = three_amps();
    let scenes = &mut rig["extensions"]["urn:oxidal:scenes:1"]["scenes"];
    for (n, scene) in scenes.as_array_mut().unwrap().iter_mut().enumerate() {
        let gains = scene["gains"].as_array_mut().unwrap();
        for side in 0..2 {
            for (port, level) in [[3.2, 1.0, 2.0][n % 3], 1.0, 0.7].iter().enumerate() {
                let node = format!("scene-return-{side}");
                gains.push(json!({"node": node, "port": port, "value": level}));
            }
        }
    }
    let (recipe, notes, made) = edited(&rig, &[]);
    assert_eq!(notes, Vec::<String>::new());
    assert_same_sound(&rig, &made);
    assert_eq!(recipe["scenes"][0]["mix"], json!({"Blue": 1.0}));
    assert_eq!(
        recipe["paths"]["Blue"][1],
        json!({"parallel": {"level": {"blocks": [], "level": 3.2}}, "key": "Blue-level"})
    );
}
