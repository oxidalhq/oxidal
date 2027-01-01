// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Points out what is worth a second look in a recipe that is allowed. It
//! reads the layout and settings only, so it never says how a rig sounds.
//! Chains that cannot work are refused in recipe.rs instead.
use crate::edit;
use crate::guide::{self, own};
use crate::recipe::{self, Shelf};
use serde_json::{Value, json};
use std::collections::BTreeSet;

/// What one path has been through so far.
#[derive(Clone, Default)]
struct Path {
    /// Blocks whose sound rings on, in order.
    ringing: BTreeSet<String>,
    /// Oxidal's delays and reverbs before any amp.
    unamped: BTreeSet<String>,
    reverbs: BTreeSet<String>,
    /// Blocks that remove or change the hum, so Hum cannot work well after them.
    before_hum: BTreeSet<String>,
    compressors: BTreeSet<String>,
    amp: bool,
}

struct Review<'a> {
    shelf: &'a Shelf<'a>,
    found: Vec<Value>,
    gate: bool,
    /// The names of captures and effects that add a lot of gain.
    loud: BTreeSet<String>,
}

fn list<'v>(v: &'v Value, key: &str) -> &'v [Value] {
    v[key].as_array().map_or(&[], Vec::as_slice)
}

fn lanes(block: &Value) -> Vec<&[Value]> {
    block
        .as_object()
        .into_iter()
        .flatten()
        .filter_map(|(_, lane)| lane.as_array().or_else(|| lane["blocks"].as_array()))
        .map(Vec::as_slice)
        .collect()
}

impl Review<'_> {
    fn say(&mut self, blocks: &[&str], about: &str, next: String) {
        let finding = json!({"blocks": blocks, "about": about, "try": next});
        if !self.found.contains(&finding) {
            self.found.push(finding);
        }
    }

    fn sections(&mut self, lanes: &[&[Value]], from: &Path) -> Path {
        let mut out = Path::default();
        for lane in lanes {
            let path = self.chain(lane, from.clone());
            out.ringing.extend(path.ringing);
            out.unamped.extend(path.unamped);
            out.reverbs.extend(path.reverbs);
            out.before_hum.extend(path.before_hum);
            out.compressors.extend(path.compressors);
            out.amp |= path.amp;
        }
        out
    }

    fn chain(&mut self, blocks: &[Value], mut path: Path) -> Path {
        for block in blocks {
            if block["parallel"].is_object() {
                path = self.sections(&lanes(&block["parallel"]), &path);
            } else if let Some(id) = block["gear"].as_str() {
                self.capture(id, &mut path);
            } else if let Ok(plugin) = recipe::plugin(
                self.shelf.plugins,
                block["effect"].as_str().unwrap_or_default(),
            ) && let Some(name) = plugin["uri"].as_str().and_then(own)
            {
                let label = block["key"].as_str().unwrap_or(name).to_owned();
                self.effect(name, &label, &mut path);
            }
        }
        path
    }

    fn capture(&mut self, id: &str, path: &mut Path) {
        let Some(capture) = self.shelf.captures.get(id) else {
            return;
        };
        let gain = guide::CAPTURES[id]["gain"].as_str();
        if matches!(gain, Some("high" | "modern")) {
            self.loud.insert(capture.name.clone());
        }
        if !["amp", "amp-cab", "full-rig"].contains(&capture.gear.as_str()) {
            if capture.gear == "pedal" {
                path.before_hum.insert(capture.name.clone());
            }
            return;
        }
        path.amp = true;
        // A clean amp changes repeats and reverb little.
        for label in std::mem::take(&mut path.unamped) {
            if gain != Some("clean") {
                self.say(
                    &[&label, &capture.name],
                    "The repeats or reverb go through the amp, so they distort with the guitar.",
                    format!("Move {label} after the amp and cabinet, unless this is the effect you want."),
                );
            }
        }
    }

    fn effect(&mut self, name: &str, label: &str, path: &mut Path) {
        match name {
            "gate" => {
                self.gate = true;
                for tail in path.ringing.clone() {
                    self.say(
                        &[label, &tail],
                        "The gate comes after a sound that rings on, so it cuts the end of it.",
                        format!("Move {label} before {tail}."),
                    );
                }
                for first in path.compressors.clone() {
                    self.say(
                        &[label, &first],
                        "The gate comes after a compressor, which brings up noise and quiet notes alike, so the gate has less room between them.",
                        format!("Move {label} before {first}."),
                    );
                }
            }
            "compressor" => {
                for tail in path.ringing.clone() {
                    self.say(
                        &[label, &tail],
                        "The compressor comes after a sound that rings on, so it brings the tail up.",
                        format!("Move {label} before {tail}, unless this is the sound you want."),
                    );
                }
            }
            "hum" => {
                if path.amp {
                    path.before_hum.insert("the amp".to_owned());
                }
                for first in path.before_hum.clone() {
                    self.say(
                        &[label, &first],
                        "Hum works best on the steady hum of the guitar itself. After a gate it forgets the hum, and drive, compression, an amp or repeats change the hum.",
                        format!("Move {label} to the start of the chain."),
                    );
                }
            }
            "fuzz" | "wah" | "overdrive" if path.amp => self.say(
                &[label],
                "It is after the amp. It usually goes before it.",
                format!("Move {label} before the amp, unless this is the sound you want."),
            ),
            "fuzz" => {
                self.loud.insert(label.to_owned());
            }
            _ => {}
        }
        let changes_hum = ["gate", "fuzz", "overdrive", "compressor", "motion"];
        if changes_hum.contains(&name) || edit::RINGING.contains(&name) {
            path.before_hum.insert(label.to_owned());
        }
        if name == "compressor" {
            path.compressors.insert(label.to_owned());
        }
        if edit::RINGING.contains(&name) {
            path.ringing.insert(label.to_owned());
        }
        if ["echo", "bloom"].contains(&name) && !path.amp {
            path.unamped.insert(label.to_owned());
        }
        if name == "bloom" {
            for first in path.reverbs.clone() {
                self.say(
                    &[&first, label],
                    "One reverb feeds another on the same path.",
                    "Keep one, or put them side by side, unless the blur is the idea.".into(),
                );
            }
            path.reverbs.insert(label.to_owned());
        }
    }

    /// An effect turned fully wet on the only path takes the guitar away.
    fn dry(&mut self, recipe: &Value) {
        if lanes(&recipe["paths"]).len() > 1 {
            return;
        }
        let mut straight: Vec<&Value> = list(recipe, "before").iter().collect();
        straight.extend(lanes(&recipe["paths"]).into_iter().flatten());
        straight.extend(list(recipe, "after"));
        for block in straight {
            let Ok(plugin) = recipe::plugin(
                self.shelf.plugins,
                block["effect"].as_str().unwrap_or_default(),
            ) else {
                continue;
            };
            let Some(name) = plugin["uri"].as_str().and_then(own) else {
                continue;
            };
            if !["echo", "bloom", "moment"].contains(&name) {
                continue;
            }
            let key = block["key"].as_str();
            let label = key.unwrap_or(name);
            let full = |set: &Value| set["mix"].as_f64().is_some_and(|mix| mix >= 99.0);
            for scene in list(recipe, "scenes") {
                let here = key.map_or(&Value::Null, |key| &scene["set"][key]);
                let off = key.is_some_and(|key| list(scene, "off").iter().any(|k| k == key));
                let set = if here["mix"].is_null() {
                    &block["set"]
                } else {
                    here
                };
                if !off && full(set) {
                    let title = scene["name"].as_str().unwrap_or_default();
                    self.say(
                        &[label],
                        &format!(
                            "In {title}, mix is 100 on the only path, so the dry guitar is gone."
                        ),
                        format!("Lower the mix of {label}, or put it beside a dry path."),
                    );
                }
            }
        }
    }

    /// Hold captures when it switches on, and has heard nothing when a preset loads.
    /// @see native/hold/OxidalHold.cpp
    fn hold(&mut self, recipe: &Value) {
        let first = &recipe["scenes"][0];
        for block in recipe::blocks(recipe) {
            let held = recipe::plugin(
                self.shelf.plugins,
                block["effect"].as_str().unwrap_or_default(),
            )
            .is_ok_and(|plugin| plugin["uri"].as_str().and_then(own) == Some("hold"));
            let key = block["key"].as_str();
            let here = key.map_or(&Value::Null, |key| &first["set"][key]["hold"]);
            let set = if here.is_null() {
                &block["set"]["hold"]
            } else {
                here
            };
            if held && (set == &json!(true) || set.as_f64().is_some_and(|on| on >= 0.5)) {
                let label = key.unwrap_or("hold");
                self.say(
                    &[label],
                    "Hold is already on in the opening scene. It captures when it switches on, so it holds silence.",
                    format!("Start with hold off in {label}, and switch it on in a later scene or by foot."),
                );
            }
        }
    }

    /// A stored preset can hold scene changes that a recipe has no word for, such
    /// as the gain inside a capture. Those scenes are not the same.
    fn scenes(&mut self, recipe: &Value, stored: &Value) {
        let plays = |scene: &Value| {
            let mut off: Vec<_> = list(scene, "off").iter().map(Value::to_string).collect();
            off.sort();
            let given = |key: &str| match &scene[key] {
                Value::Object(all) if all.is_empty() => Value::Null,
                other => other.clone(),
            };
            let level = scene["level_db"].as_f64().unwrap_or(0.0).to_string();
            let held = list(edit::scenes(stored), "scenes")
                .iter()
                .find(|s| !scene["id"].is_null() && s["id"] == scene["id"]);
            let beyond = ["gains", "native_controls", "native_bypass"]
                .map(|key| held.map_or(Value::Null, |s| s[key].clone()));
            (
                [given("mix"), given("blend"), given("set")],
                off,
                level,
                beyond,
            )
        };
        let scenes = list(recipe, "scenes");
        for (index, scene) in scenes.iter().enumerate() {
            if let Some(same) = scenes[..index].iter().find(|s| plays(s) == plays(scene)) {
                let names = [same, scene].map(|s| s["name"].as_str().unwrap_or_default());
                self.say(
                    &names,
                    "These two scenes play exactly the same thing.",
                    "Change one of them, or leave it out.".into(),
                );
            }
        }
    }
}

/// What is worth a second look, with the blocks or scenes it is about and one
/// thing to try. An empty list means that these checks found nothing. `stored`
/// is the saved preset that the recipe was read from, or null.
pub fn review(recipe: &Value, stored: &Value, shelf: &Shelf) -> Vec<Value> {
    let mut review = Review {
        shelf,
        found: vec![],
        gate: false,
        loud: BTreeSet::new(),
    };
    let path = review.chain(list(recipe, "before"), Path::default());
    let middle = lanes(&recipe["paths"]);
    let path = if middle.is_empty() {
        path
    } else {
        review.sections(&middle, &path)
    };
    review.chain(list(recipe, "after"), path);
    review.dry(recipe);
    review.hold(recipe);
    review.scenes(recipe, stored);
    // Only on a device that has the gate.
    let has_gate = shelf
        .plugins
        .iter()
        .any(|p| p["uri"].as_str().and_then(own) == Some("gate"));
    if has_gate && !review.gate && !review.loud.is_empty() {
        let loud: Vec<String> = review.loud.iter().cloned().collect();
        let loud: Vec<&str> = loud.iter().map(String::as_str).collect();
        review.say(
            &loud,
            "There is a lot of gain and no gate block. The gate of the guitar's profile may already be on.",
            "If the player hears noise between notes, put Oxidal Gate before the first drive or amp, after Hum if there is one.".into(),
        );
    }
    review.found
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::drive::Interface;
    use crate::recipe::Capture;
    use std::collections::BTreeMap;

    fn found(recipe: &Value) -> Vec<String> {
        found_in(recipe, &Value::Null)
    }
    fn found_in(recipe: &Value, stored: &Value) -> Vec<String> {
        // The second and third are in Oxidal's presets: a clean amp and a high gain one.
        let captures: BTreeMap<_, _> = [
            ("1:1", "pedal"),
            ("19:379727", "amp-cab"),
            ("87866:742072", "amp-cab"),
        ]
        .map(|(id, gear)| {
            let capture = Capture {
                name: id.into(),
                gear: gear.into(),
                sha256: String::new(),
                bytes: 1,
                source: Value::Null,
            };
            (id.to_owned(), capture)
        })
        .into();
        let plugins: Vec<Value> = [
            "echo",
            "bloom",
            "gate",
            "fuzz",
            "filter",
            "hold",
            "compressor",
            "overdrive",
            "hum",
        ]
        .map(|n| json!({"uri": format!("urn:oxidal:plugin:{n}#stereo"), "name": n, "ports": []}))
        .into();
        let shelf = Shelf {
            captures: &captures,
            plugins: &plugins,
            profile: String::new(),
            interface: Interface::default(),
        };
        review(recipe, stored, &shelf)
            .iter()
            .map(|f| format!("{} {}", f["blocks"], f["about"]))
            .collect()
    }
    fn fx(name: &str) -> Value {
        json!({"effect": format!("urn:oxidal:plugin:{name}#stereo"), "key": name})
    }
    const CLEAN: &str = "19:379727";
    const HIGH: &str = "87866:742072";

    #[test]
    fn a_usual_rig_has_nothing_to_say() {
        let rig = json!({"before": [fx("fuzz"), fx("gate")], "after": [{"gear": HIGH}, fx("filter"), fx("echo"), fx("bloom")],
            "scenes": [{"name": "A", "off": ["fuzz"]}, {"name": "B", "off": []}]});
        assert_eq!(found(&rig), Vec::<String>::new());
    }
    #[test]
    fn a_gate_after_a_tail_is_found_on_any_path() {
        let rig = json!({"paths": {"dry": [], "wet": [{"parallel": {"a": [fx("echo")], "b": []}}]},
            "after": [fx("gate")], "scenes": [{"name": "A"}]});
        let all = found(&rig);
        assert!(all.len() == 1 && all[0].contains("cuts the end"), "{all:?}");
    }
    #[test]
    fn reverb_before_an_amp_matters_only_when_the_amp_distorts() {
        let rig = |amp| json!({"after": [fx("bloom"), {"gear": amp}, fx("gate")], "scenes": [{"name": "A"}]});
        let distorts = |amp| found(&rig(amp)).iter().any(|f| f.contains("distort with"));
        assert!(distorts(HIGH) && !distorts(CLEAN));
    }
    #[test]
    fn misplaced_and_doubled_effects_are_found() {
        let rig = json!({"after": [{"gear": CLEAN}, fx("fuzz"), fx("gate"), fx("bloom"), {"effect": "urn:oxidal:plugin:bloom#stereo", "key": "hall"}],
            "scenes": [{"name": "A"}]});
        let all = found(&rig).join("\n");
        assert!(
            all.contains("after the amp") && all.contains("One reverb feeds another"),
            "{all}"
        );
    }
    #[test]
    fn a_gate_belongs_before_a_compressor() {
        let rig = |chain: Value| json!({"after": chain, "scenes": [{"name": "A"}]});
        let wrong = found(&rig(json!([fx("compressor"), fx("gate"), {"gear": CLEAN}])));
        assert!(
            wrong.len() == 1 && wrong[0].contains("less room"),
            "{wrong:?}"
        );
        let right = rig(json!([fx("gate"), fx("compressor"), {"gear": CLEAN}]));
        assert!(found(&right).is_empty(), "{:?}", found(&right));
    }
    #[test]
    fn hum_belongs_before_gates_and_distortion() {
        let rig = |chain: Value| json!({"after": chain, "scenes": [{"name": "A"}]});
        let good = rig(
            json!([fx("hum"), fx("gate"), fx("compressor"), fx("overdrive"), {"gear": CLEAN}, fx("echo")]),
        );
        assert!(found(&good).is_empty(), "{:?}", found(&good));
        for first in [
            fx("gate"),
            fx("overdrive"),
            fx("compressor"),
            fx("echo"),
            json!({"gear": "1:1"}),
            json!({"gear": CLEAN}),
        ] {
            let all = found(&rig(json!([first, fx("hum")])));
            assert!(
                all.len() == 1 && all[0].contains("forgets the hum"),
                "{all:?}"
            );
        }
    }
    #[test]
    fn a_compressor_after_a_tail_is_found() {
        let rig = json!({"after": [{"gear": CLEAN}, fx("echo"), fx("compressor")], "scenes": [{"name": "A"}]});
        let all = found(&rig);
        assert!(
            all.len() == 1 && all[0].contains("brings the tail up"),
            "{all:?}"
        );
    }
    #[test]
    fn a_lost_dry_sound_is_found_in_the_scene_that_loses_it() {
        let mut rig = json!({"after": [{"gear": CLEAN}, fx("echo")],
            "scenes": [{"name": "A", "set": {"echo": {"mix": 20}}}, {"name": "B", "set": {"echo": {"mix": 100}}}]});
        let all = found(&rig);
        assert!(all.len() == 1 && all[0].contains("In B,"), "{all:?}");
        rig["scenes"][1]["off"] = json!(["echo"]);
        assert!(found(&rig).is_empty());
        rig["scenes"][1]["off"] = json!([]);
        rig["paths"] = json!({"dry": [], "wet": []});
        assert!(found(&rig).is_empty());
    }
    #[test]
    fn scenes_that_drive_the_amp_differently_are_not_the_same() {
        let rig = json!({"after": [{"gear": CLEAN}],
            "scenes": [{"id": "a", "name": "Warm"}, {"id": "b", "name": "Solo"}]});
        let stored = |solo: f64| {
            let gain = |v: f64| json!([{"node": "scene-feed-0-0", "port": 0, "value": v}]);
            json!({"extensions": {"urn:oxidal:scenes:2": {"scenes": [
                {"id": "a", "gains": gain(0.4)}, {"id": "b", "gains": gain(solo)}]}}})
        };
        let same = |stored: &Value| {
            let all = found_in(&rig, stored);
            all.iter().any(|f| f.contains("exactly the same"))
        };
        assert!(!same(&stored(1.0)));
        assert!(same(&stored(0.4)));
        assert!(same(&Value::Null));
    }
    #[test]
    fn a_hold_that_opens_switched_on_is_found() {
        let rig = |first, second| {
            json!({"after": [{"gear": CLEAN}, fx("hold")],
            "scenes": [{"name": "A", "set": {"hold": {"hold": first}}}, {"name": "B", "set": {"hold": {"hold": second}}}]})
        };
        assert!(found(&rig(1, 0))[0].contains("holds silence"));
        assert!(found(&rig(0, 1)).is_empty());
    }
    #[test]
    fn scenes_that_play_the_same_are_found() {
        let rig = json!({"after": [{"gear": CLEAN}, fx("echo"), fx("bloom")], "scenes": [
            {"name": "A", "off": ["echo", "bloom"]}, {"name": "B", "off": ["bloom", "echo"], "set": {}, "level_db": 0},
            {"name": "C", "off": ["bloom", "echo"], "level_db": 2}]});
        let all = found(&rig);
        assert!(
            all.len() == 1 && all[0].starts_with("[\"A\",\"B\"]"),
            "{all:?}"
        );
    }
    #[test]
    fn a_gate_is_offered_for_high_gain_without_one() {
        let rig = json!({"after": [{"gear": HIGH}], "scenes": [{"name": "A"}]});
        assert!(found(&rig)[0].contains("no gate block"));
        let rig = json!({"after": [{"gear": CLEAN}], "scenes": [{"name": "A"}]});
        assert!(found(&rig).is_empty());
    }
}
