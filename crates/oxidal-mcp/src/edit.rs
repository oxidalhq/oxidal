// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Opens a saved preset as a recipe and changes it step by step. Presets built
//! here keep their recipe. For any other, the recipe is read from its wiring.
use crate::recipe::{RECIPE, Shelf, blocks, build, is_model, plugin};
use serde_json::{Map, Value, json};
use std::collections::BTreeMap;

fn text<'v>(v: &'v Value, key: &str) -> &'v str {
    v[key].as_str().unwrap_or("")
}
fn list<'v>(v: &'v Value, key: &str) -> &'v [Value] {
    v[key].as_array().map(Vec::as_slice).unwrap_or(&[])
}

/// The recipe of a preset, and what could not be carried over.
pub fn open(manifest: &Value, shelf: &Shelf) -> Result<(Value, Vec<String>), String> {
    let kept = &manifest["extensions"][RECIPE]["recipe"];
    if kept.is_object()
        && let Ok((request, _, _)) = build(kept, shelf, "x")
        && let Ok(mut again) = serde_json::from_str::<Value>(text(&request, "manifest_json"))
        && {
            leave_out_new_controls(&mut again, manifest, shelf);
            same(&sound(&again), &sound(manifest))
        }
    {
        return Ok((kept.clone(), vec![]));
    }
    // The player may have changed it in Oxidal since, so the wiring decides.
    Reader {
        manifest,
        shelf,
        keys: BTreeMap::new(),
        names: BTreeMap::new(),
        returns: vec![],
        notes: vec![],
        count: 0,
        sections: 0,
    }
    .read()
}
/// A copy of one of Oxidal's sounds is the player's, so it does not carry
/// Oxidal's name. A new version keeps the name as the player has it.
pub fn name_for(shown: &str, in_place: bool) -> &str {
    if in_place {
        shown
    } else {
        shown.trim_start_matches("Oxidal · ")
    }
}
/// An effect can gain a control after a preset was saved. The preset then plays
/// it at its usual value, so that alone does not make the preset a changed one.
fn leave_out_new_controls(again: &mut Value, saved: &Value, shelf: &Shelf) {
    for effect in again["oxidal"]["lv2"].as_array_mut().into_iter().flatten() {
        let held = list(&saved["oxidal"], "lv2")
            .iter()
            .find(|l| l["id"] == effect["id"] && l["pluginUri"] == effect["pluginUri"]);
        let ports = plugin(shelf.plugins, text(effect, "pluginUri")).map(|p| list(p, "ports"));
        let (Some(held), Ok(ports)) = (held, ports) else {
            continue;
        };
        if let Some(controls) = effect["controls"].as_object_mut() {
            controls.retain(|symbol, value| {
                !held["controls"][symbol].is_null()
                    || !ports
                        .iter()
                        .any(|p| text(p, "symbol") == symbol && same(&p["default"], value))
            });
        }
    }
}
/// Gives every scene the level the device plays it at. The player may have
/// moved it since the recipe was written.
pub fn scene_levels(recipe: &mut Value, preset: &str, boosts: &Value) {
    for scene in recipe["scenes"].as_array_mut().into_iter().flatten() {
        let Some(id) = scene["id"].as_str() else {
            continue;
        };
        let db = boosts[format!("scenes:{preset}#{id}")]
            .as_f64()
            .unwrap_or(0.0);
        let Some(scene) = scene.as_object_mut() else {
            continue;
        };
        if db == 0.0 {
            scene.remove("level_db");
        } else {
            scene.insert("level_db".into(), json!(db.clamp(-12.0, 12.0)));
        }
    }
}
/// Whether the player owns this preset. Oxidal's and TONE3000's never change.
pub fn is_mine(manifest: &Value) -> bool {
    manifest["extensions"]["urn:oxidal:authoring"]["origin"] == "mine"
}
pub(crate) fn scenes(manifest: &Value) -> &Value {
    manifest["extensions"]
        .as_object()
        .into_iter()
        .flatten()
        .find(|(k, _)| k.starts_with("urn:oxidal:scenes:"))
        .map_or(&Value::Null, |(_, v)| v)
}
fn sizes(manifest: &Value) -> Value {
    let held = &manifest["extensions"]["urn:oxidal:native-settings:1"]["instances"];
    held.as_object()
        .into_iter()
        .flatten()
        .map(|(id, s)| json!([id, s["nam_size"], calibrated(s)]))
        .collect()
}
fn calibrated(settings: &Value) -> bool {
    settings["parameters"]["calibrateInput"]
        .as_f64()
        .unwrap_or(0.0)
        != 0.0
}
/// The preset's only capture, when it is driven at the level it was recorded
/// at. With several captures a recipe has no place for that.
fn matched<'m>(manifest: &'m Value, shelf: &Shelf) -> Option<&'m str> {
    let mut models = list(&manifest["tone3000"], "instances").iter().filter(|i| {
        let file = list(manifest, "resources")
            .iter()
            .find(|r| r["id"] == i["preset"]);
        let sha = file.map_or("", |f| text(f, "sha256"));
        shelf
            .captures
            .values()
            .find(|c| c.sha256 == sha)
            .is_none_or(crate::recipe::is_model)
    });
    let one = text(models.next()?, "id");
    let settings = &manifest["extensions"]["urn:oxidal:native-settings:1"]["instances"][one];
    (models.next().is_none() && calibrated(settings)).then_some(one)
}
/// The parts of a preset that decide its sound.
fn sound(manifest: &Value) -> Value {
    let host = &manifest["oxidal"];
    let effects: Vec<_> = list(host, "lv2")
        .iter()
        .map(|l| json!([l["id"], l["pluginUri"], l["controls"]]))
        .collect();
    json!([
        host["graph"]["nodes"],
        host["graph"]["edges"],
        effects,
        scenes(manifest)["scenes"],
        sizes(manifest)
    ])
}
/// Equal, where 1 and 1.0 are the same number and sleep sends are ignored.
fn same(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Number(a), Value::Number(b)) => {
            (a.as_f64().unwrap_or(0.0) - b.as_f64().unwrap_or(0.0)).abs() < 1e-5
        }
        (Value::Array(a), Value::Array(b)) => {
            a.len() == b.len() && a.iter().zip(b).all(|(a, b)| same(a, b))
        }
        (Value::Object(a), Value::Object(b)) => {
            a.iter()
                .all(|(k, v)| same(v, b.get(k).unwrap_or(&Value::Null)))
                && b.iter().all(|(k, v)| a.contains_key(k) || v.is_null())
        }
        _ => a == b,
    }
}

/// Where one lane comes back: its return node on each side, its port, and the
/// gain nodes on its way.
struct Return {
    section: String,
    lane: String,
    gains: [Vec<(String, u64)>; 2],
}
struct Reader<'a> {
    manifest: &'a Value,
    shelf: &'a Shelf<'a>,
    /// Node ID to the key of its block.
    keys: BTreeMap<String, String>,
    names: BTreeMap<String, usize>,
    returns: Vec<Return>,
    notes: Vec<String>,
    count: usize,
    sections: usize,
}
impl Reader<'_> {
    fn graph(&self) -> &Value {
        &self.manifest["oxidal"]["graph"]
    }
    fn node(&self, id: &str) -> &Value {
        list(self.graph(), "nodes")
            .iter()
            .find(|n| text(n, "id") == id)
            .unwrap_or(&Value::Null)
    }
    fn next(&self, id: &str, port: u64) -> Option<(String, u64)> {
        let mut out = list(self.graph(), "edges")
            .iter()
            .filter(|e| e["from"]["node"] == id && e["from"]["port"] == port);
        let to = &out.next()?["to"];
        // One output feeding two blocks is a split without a split node.
        if out.next().is_some() {
            return None;
        }
        Some((text(to, "node").to_owned(), to["port"].as_u64()?))
    }
    fn read(mut self) -> Result<(Value, Vec<String>), String> {
        let odd = || {
            "This chain is wired in a way that a recipe cannot describe. Edit it in Oxidal, or build a new one like it.".to_owned()
        };
        let input = list(self.graph(), "nodes")
            .iter()
            .find(|n| text(n, "kind") == "input")
            .ok_or_else(odd)?;
        let start = text(input, "id").to_owned();
        let (mut chain, end, _) = self.chain((start, 0), 0).ok_or_else(odd)?;
        if text(self.node(&end), "kind") != "output" {
            return Err(odd());
        }
        let held = list(&self.manifest["oxidal"], "lv2").len()
            + list(&self.manifest["tone3000"], "instances").len();
        if self.count != held {
            return Err(odd());
        }
        // The section that scenes change becomes the main paths.
        let changed = |key: &str| {
            self.returns
                .iter()
                .any(|r| r.section == key && r.gains[0].iter().any(|(n, p)| self.moves(n, *p)))
        };
        let at = chain
            .iter()
            .position(|b| b["parallel"].is_object() && changed(text(b, "key")))
            .or_else(|| chain.iter().position(|b| b["parallel"].is_object()));
        let mut recipe = json!({"name": self.manifest["name"].as_str().unwrap_or("Copy").trim_start_matches("Oxidal · ")});
        let main = match at {
            Some(at) => {
                let after = chain.split_off(at + 1);
                let section = chain.pop().ok_or_else(odd)?;
                recipe["before"] = json!(chain);
                recipe["paths"] = section["parallel"].clone();
                recipe["after"] = json!(after);
                text(&section, "key").to_owned()
            }
            None => {
                recipe["after"] = json!(chain);
                String::new()
            }
        };
        recipe["scenes"] = json!(self.scenes(&main));
        if let Some(fade) = scenes(self.manifest)["fade_ms"]
            .as_u64()
            .filter(|f| *f != 15)
        {
            recipe["fade_ms"] = json!(fade);
        }
        self.look_for_losses();
        // Nothing may go missing without a word.
        if blocks(&recipe).len() != held {
            return Err(odd());
        }
        if build(&recipe, self.shelf, "x").is_err() {
            let mut free = recipe.clone();
            free["any_order"] = json!(true);
            if build(&free, self.shelf, "x").is_ok() {
                recipe = free;
            }
        }
        Ok((recipe, self.notes))
    }
    /// Settings that a recipe has no place for.
    fn look_for_losses(&mut self) {
        let kept = ["authoring", "native-settings:1", "gain:1", "recipe:1"];
        for (name, value) in self.manifest["extensions"]
            .as_object()
            .into_iter()
            .flatten()
        {
            let short = name.trim_start_matches("urn:oxidal:");
            if short == "native-settings:1" {
                let one = matched(self.manifest, self.shelf);
                let special =
                    value["instances"]
                        .as_object()
                        .into_iter()
                        .flatten()
                        .any(|(id, i)| {
                            i["parameters"]["pitchEnabled"].as_f64().unwrap_or(0.0) != 0.0
                                || calibrated(i) && one != Some(id.as_str())
                        });
                if special {
                    self.notes.push(
                        "Pitch or input calibration inside a capture is not carried over.".into(),
                    );
                }
            } else if !kept.contains(&short) && !short.starts_with("scenes:") {
                self.notes.push(match short {
                    "processing:1" => {
                        "Its own Rig performance choices are not carried over.".into()
                    }
                    _ => format!("{name} is not carried over."),
                });
            }
        }
    }
    /// Whether scenes set this gain to different values.
    fn moves(&self, node: &str, port: u64) -> bool {
        let values: Vec<_> = list(scenes(self.manifest), "scenes")
            .iter()
            .filter_map(|s| gain_in(s, node, port))
            .collect();
        values.windows(2).any(|w| (w[0] - w[1]).abs() > 1e-6)
    }
    /// Reads blocks until lanes come back together or the output is reached.
    /// Follows one side; the other must mirror it, which the count checks.
    #[allow(clippy::type_complexity)]
    fn chain(
        &mut self,
        mut at: (String, u64),
        depth: usize,
    ) -> Option<(Vec<Value>, String, (u64, Vec<(String, u64)>))> {
        let mut blocks = Vec::new();
        let mut gains = Vec::new();
        for _ in 0..500 {
            let (id, port) = self.next(&at.0, at.1)?;
            let node = self.node(&id).clone();
            let outputs = node["audioOutputs"].as_u64()?;
            match text(&node, "kind") {
                "lv2" | "tone3000" => {
                    blocks.push(self.block(&node)?);
                    self.count += 1;
                    at = (id, 0);
                    if outputs == 1 {
                        // A mono effect is followed by a split back to stereo.
                        let (split, _) = self.next(&at.0, 0)?;
                        if text(self.node(&split), "kind") == "split" {
                            at = (split, 0);
                        }
                    }
                }
                "gain" => {
                    gains.push((id.clone(), port));
                    at = (id, 0);
                }
                "merge" => {
                    let next = self.next(&id, 0).map(|(n, _)| self.node(&n).clone());
                    let to_mono = next.is_some_and(|n| {
                        ["lv2", "tone3000"].contains(&text(&n, "kind")) && n["audioInputs"] == 1
                    });
                    if !to_mono {
                        return Some((blocks, id, (port, gains)));
                    }
                    at = (id, 0);
                }
                "split" if depth < 6 => {
                    let mut lanes = Map::new();
                    let mut back: Option<String> = None;
                    self.sections += 1;
                    let key = format!("section-{}", self.sections);
                    for lane in 0..outputs {
                        let (inner, end, (port, mut through)) =
                            self.chain((id.clone(), lane), depth + 1)?;
                        if back.as_ref().is_some_and(|b| *b != end)
                            || text(self.node(&end), "kind") != "merge"
                        {
                            return None;
                        }
                        through.push((end.clone(), port));
                        let mirrored = through.iter().map(|(n, p)| (other_side(n), *p)).collect();
                        let sides = [through, mirrored];
                        let level = |s: usize| {
                            sides[s]
                                .iter()
                                .map(|(n, p)| self.saved_gain(n, *p))
                                .product::<f64>()
                        };
                        let (left, right) = (level(0), level(1));
                        // A path that the first scene leaves out says nothing
                        // about its place, so a scene that plays it does.
                        let place = |s: usize, scene: &Value| {
                            sides[s]
                                .iter()
                                .map(|(n, p)| {
                                    gain_in(scene, n, *p).unwrap_or_else(|| self.saved_gain(n, *p))
                                })
                                .product::<f64>()
                        };
                        let played = list(scenes(self.manifest), "scenes")
                            .iter()
                            .map(|scene| (place(0, scene), place(1, scene)))
                            .find(|(l, r)| left.max(right) == 0.0 && l.max(*r) > 0.0);
                        if left < 0.0 || right < 0.0 {
                            // A flipped polarity has no place in a recipe.
                            return None;
                        }
                        let name = self.lane_name(&sides[0], &inner);
                        let name = (1..)
                            .map(|n| {
                                if n == 1 {
                                    name.clone()
                                } else {
                                    format!("{name} {n}")
                                }
                            })
                            .find(|n| !lanes.contains_key(n))?;
                        let most = left.max(right);
                        lanes.insert(name.clone(), if let Some((l, r)) = played.filter(|(l, r)| l.min(*r) >= 0.0 && (l - r).abs() > 1e-6) {
                            json!({"blocks": inner, "pan": pan(l, r)})
                        } else if most == 0.0 || (left - right).abs() < 1e-6 {
                            if (most - 1.0).abs() < 1e-6 || most == 0.0 { json!(inner) } else { json!({"blocks": inner, "level": most.min(1.5)}) }
                        } else {
                            json!({"blocks": inner, "level": most.min(1.5), "pan": pan(left, right)})
                        });
                        self.returns.push(Return {
                            section: key.clone(),
                            lane: name,
                            gains: sides,
                        });
                        back = Some(end);
                    }
                    blocks.push(json!({"parallel": lanes, "key": key}));
                    at = (back?, 0);
                }
                "output" => return Some((blocks, id, (0, gains))),
                _ => return None,
            }
        }
        None
    }
    fn saved_gain(&self, node: &str, port: u64) -> f64 {
        self.node(node)["inputGains"][port as usize]
            .as_f64()
            .unwrap_or(1.0)
    }
    fn lane_name(&self, gains: &[(String, u64)], blocks: &[Value]) -> String {
        let plan = scenes(self.manifest);
        let labels = &self.manifest["extensions"]["urn:oxidal:authoring"]["labels"];
        list(plan, "branches")
            .iter()
            .find(|b| {
                list(b, "gains").iter().any(|g| {
                    gains
                        .iter()
                        .any(|(n, p)| g["node"] == n.as_str() && g["port"] == *p)
                })
            })
            .map(|b| text(b, "name").to_owned())
            .or_else(|| {
                gains.iter().find_map(|(n, _)| {
                    if text(self.node(n), "kind") != "gain" {
                        return None;
                    }
                    labels[n]
                        .as_str()
                        .filter(|l| !l.is_empty())
                        .map(|l| l.trim_end_matches(" send").to_owned())
                })
            })
            .unwrap_or_else(|| {
                blocks
                    .iter()
                    .find_map(|b| b["key"].as_str())
                    .unwrap_or("dry")
                    .to_owned()
            })
    }
    fn block(&mut self, node: &Value) -> Option<Value> {
        let instance = &node["instance"];
        let mut block = if let Some(effect) = list(&self.manifest["oxidal"], "lv2")
            .iter()
            .find(|l| &l["id"] == instance)
        {
            let uri = text(effect, "pluginUri");
            // Only what differs from the plug-in's own starting values.
            let ports = plugin(self.shelf.plugins, uri)
                .map(|p| list(p, "ports").to_vec())
                .unwrap_or_default();
            let set: Map<String, Value> = effect["controls"]
                .as_object()
                .into_iter()
                .flatten()
                .filter(|(k, v)| {
                    !ports
                        .iter()
                        .any(|p| text(p, "symbol") == *k && same(&p["default"], v))
                })
                .map(|(k, v)| (k.clone(), v.clone()))
                .collect();
            if !list(effect, "assets").is_empty() {
                self.notes
                    .push(format!("The files of {uri} are not carried over."));
            }
            json!({"effect": uri, "set": set})
        } else {
            let file = list(&self.manifest["tone3000"], "instances")
                .iter()
                .find(|i| &i["id"] == instance)?["preset"]
                .clone();
            let resource = list(self.manifest, "resources")
                .iter()
                .find(|r| r["id"] == file)?;
            let sha = text(resource, "sha256");
            match self.shelf.captures.iter().find(|(_, c)| c.sha256 == sha) {
                Some((id, _)) => {
                    let instance = text(node, "instance");
                    let size = &self.manifest["extensions"]["urn:oxidal:native-settings:1"]["instances"]
                        [instance]["nam_size"];
                    let mut block =
                        match size.as_f64().filter(|_| is_model(&self.shelf.captures[id])) {
                            Some(0.0) => json!({"gear": id, "size": "lite"}),
                            Some(1.0) => json!({"gear": id, "size": "full"}),
                            _ => json!({"gear": id}),
                        };
                    if matched(self.manifest, self.shelf) == Some(instance) {
                        block["match_drive"] = json!(true);
                    }
                    block
                }
                None => {
                    let name = self.manifest["extensions"]["urn:oxidal:authoring"]["labels"]
                        [text(node, "id")]
                    .as_str()
                    .unwrap_or("A capture");
                    self.notes.push(format!("{name} is not a single capture from this device's list. Choose a replacement with find_gear."));
                    json!({"gear": format!("missing: {name}")})
                }
            }
        };
        let base = block["effect"]
            .as_str()
            .map_or("capture", |uri| {
                uri.rsplit([':', '/'])
                    .next()
                    .unwrap_or(uri)
                    .split('#')
                    .next()
                    .unwrap_or(uri)
            })
            .to_lowercase();
        let n = self.names.entry(base.clone()).or_default();
        *n += 1;
        let key = if *n == 1 { base } else { format!("{base}-{n}") };
        block["key"] = json!(key);
        if is_mine(self.manifest) {
            block["id"] = node["id"].clone();
        }
        if node["bypassed"] == true {
            block["off"] = json!(true);
        }
        self.keys.insert(text(node, "id").to_owned(), key);
        Some(block)
    }
    fn scenes(&mut self, main: &str) -> Vec<Value> {
        let saved = list(scenes(self.manifest), "scenes").to_vec();
        if saved
            .iter()
            .any(|s| !list(s, "native_controls").is_empty() || !list(s, "native_bypass").is_empty())
        {
            self.notes.push(
                "Scene changes inside captures, such as their gain, are not carried over.".into(),
            );
        }
        if saved.is_empty() {
            let mix: Map<_, _> = self
                .returns
                .iter()
                .filter(|r| r.section == main)
                .map(|r| (r.lane.clone(), json!(1)))
                .collect();
            return vec![if mix.is_empty() {
                json!({"name": "Main"})
            } else {
                json!({"name": "Main", "mix": mix})
            }];
        }
        saved
            .iter()
            .map(|scene| {
                let mut out = json!({"name": scene["name"], "id": scene["id"]});
                for back in &self.returns {
                    let moves = back
                        .gains
                        .iter()
                        .flatten()
                        .any(|(n, p)| gain_in(scene, n, *p).is_some());
                    if !moves && back.section != main {
                        continue;
                    }
                    let side = |s: usize| {
                        back.gains[s]
                            .iter()
                            .map(|(n, p)| {
                                gain_in(scene, n, *p).unwrap_or_else(|| self.saved_gain(n, *p))
                            })
                            .product::<f64>()
                    };
                    let level = (side(0).max(side(1)).clamp(0.0, 1.5) * 1000.0).round() / 1000.0;
                    if level == 0.0 {
                        continue;
                    }
                    if back.section == main {
                        out["mix"][&back.lane] = json!(level);
                    } else {
                        out["blend"][&back.section][&back.lane] = json!(level);
                    }
                }
                for control in list(scene, "controls") {
                    if let Some(key) = self.keys.get(text(control, "node")) {
                        out["set"][key][text(control, "symbol")] = control["value"].clone();
                    }
                }
                if !list(scene, "bypass").is_empty() {
                    out["off"] = list(scene, "bypass")
                        .iter()
                        .filter(|b| b["value"] == true)
                        .filter_map(|b| self.keys.get(text(b, "node")))
                        .map(|k| json!(k))
                        .collect();
                }
                if ["lead", "solo"]
                    .iter()
                    .any(|w| text(scene, "name").to_lowercase().contains(w))
                {
                    out["level_db"] = json!(1.5);
                }
                out
            })
            .collect()
    }
}
/// Where a path sits between left (-1) and right (1).
fn pan(left: f64, right: f64) -> f64 {
    let place = if left > right {
        right / left - 1.0
    } else {
        1.0 - left / right
    };
    (place * 1e6).round() / 1e6
}
fn gain_in(scene: &Value, node: &str, port: u64) -> Option<f64> {
    list(scene, "gains")
        .iter()
        .find(|g| g["node"] == node && g["port"] == port)?["value"]
        .as_f64()
}
/// `scene-return-0` belongs to the left and `scene-return-1` to the right.
fn other_side(node: &str) -> String {
    node.strip_suffix("-0")
        .map_or_else(|| node.to_owned(), |n| format!("{n}-1"))
}

/// Applies the changes of a JSON Patch (RFC 6902) to a recipe.
pub fn patch(recipe: &mut Value, changes: &[Value]) -> Result<(), String> {
    for (n, change) in changes.iter().enumerate() {
        let step = || format!("Change {}", n + 1);
        let path = change["path"]
            .as_str()
            .ok_or_else(|| format!("{} needs a path", step()))?;
        let from = || {
            change["from"]
                .as_str()
                .ok_or_else(|| format!("{} needs from", step()))
        };
        let value = || {
            change
                .get("value")
                .cloned()
                .ok_or_else(|| format!("{} needs a value", step()))
        };
        let done = match text(change, "op") {
            "add" => insert(recipe, path, value()?),
            "remove" => take(recipe, path).map(|_| ()),
            "replace" => {
                // Setting a knob that was at its usual value is not a mistake,
                // but a position that does not exist is.
                let (parent, _) = split(path)?;
                if let Some(held) = recipe.pointer_mut(path) {
                    *held = value()?;
                    Ok(())
                } else if recipe.pointer(parent).is_some_and(Value::is_object) {
                    insert(recipe, path, value()?)
                } else {
                    Err(format!("nothing is at {path}"))
                }
            }
            "move" => {
                let from = from()?;
                if path.starts_with(&format!("{from}/")) {
                    Err("a block cannot move into itself".into())
                } else {
                    take(recipe, from).and_then(|v| insert(recipe, path, v))
                }
            }
            "copy" => {
                let from = from()?;
                recipe
                    .pointer(from)
                    .cloned()
                    .ok_or(format!("nothing is at {from}"))
                    .and_then(|v| insert(recipe, path, v))
            }
            other => Err(format!(
                "\"{other}\" is not add, remove, replace, move or copy"
            )),
        };
        done.map_err(|why| format!("{}: {why}", step()))?;
    }
    Ok(())
}
fn split(path: &str) -> Result<(&str, String), String> {
    let (parent, last) = path.rsplit_once('/').ok_or("a path starts with /")?;
    Ok((parent, last.replace("~1", "/").replace("~0", "~")))
}
fn insert(recipe: &mut Value, path: &str, value: Value) -> Result<(), String> {
    let (parent, last) = split(path)?;
    match recipe.pointer_mut(parent) {
        Some(Value::Object(held)) => {
            held.insert(last, value);
        }
        Some(Value::Array(held)) => {
            let at = if last == "-" {
                held.len()
            } else {
                last.parse()
                    .map_err(|_| format!("{last} is not a position"))?
            };
            if at > held.len() {
                return Err(format!("position {at} is past the end"));
            }
            held.insert(at, value);
        }
        _ => return Err(format!("nothing is at {parent}")),
    }
    Ok(())
}
fn take(recipe: &mut Value, path: &str) -> Result<Value, String> {
    let (parent, last) = split(path)?;
    match recipe.pointer_mut(parent) {
        Some(Value::Object(held)) => held.remove(&last),
        Some(Value::Array(held)) => last
            .parse()
            .ok()
            .filter(|at| *at < held.len())
            .map(|at: usize| held.remove(at)),
        _ => None,
    }
    .ok_or_else(|| format!("nothing is at {path}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::recipe::Capture;
    fn round_trip(recipe: &Value, forget: bool) -> (Value, Value) {
        let captures: BTreeMap<_, _> = [("1:1", "amp-cab"), ("3:1", "pedal")]
            .map(|(id, gear)| {
                (
                    id.to_owned(),
                    Capture {
                        name: id.into(),
                        gear: gear.into(),
                        sha256: id.into(),
                        bytes: 1,
                        source: Value::Null,
                    },
                )
            })
            .into();
        let audio = |side: &str| json!({"audio": true, side: true});
        let mix = json!({"symbol": "mix", "control": true, "input": true, "minimum": 0, "maximum": 100, "default": 20});
        let plugins = [
            json!({"uri": "x:echo", "name": "Echo", "ports": [audio("input"), audio("input"), audio("output"), audio("output"), mix]}),
            json!({"uri": "x:wah", "name": "Wah", "ports": [audio("input"), audio("output"), mix]}),
        ];
        let shelf = Shelf {
            captures: &captures,
            plugins: &plugins,
            profile: "p".into(),
            interface: Default::default(),
        };
        let made = |r: &Value| {
            serde_json::from_str::<Value>(text(&build(r, &shelf, "x").unwrap().0, "manifest_json"))
                .unwrap()
        };
        let mut first = made(recipe);
        if forget {
            first["extensions"].as_object_mut().unwrap().remove(RECIPE);
        }
        let opened = open(&first, &shelf).unwrap().0;
        (first, made(&opened))
    }
    #[test]
    fn match_drive_survives_an_edit_with_and_without_the_recipe() {
        let recipe =
            |blocks: Value| json!({"name": "A", "after": blocks, "scenes": [{"name": "One"}]});
        for forget in [false, true] {
            let (a, b) = round_trip(
                &recipe(json!([{"gear": "1:1", "match_drive": true}])),
                forget,
            );
            for made in [a, b] {
                let held = &made["extensions"]["urn:oxidal:native-settings:1"]["instances"];
                let (_, first) = held.as_object().unwrap().iter().next().unwrap();
                assert_eq!(first["parameters"]["calibrateInput"], 1);
                assert_eq!(first["parameters"]["inputCalibrationLevel"], 0.6);
            }
            let (off, _) = round_trip(&recipe(json!([{"gear": "1:1"}])), forget);
            assert!(
                !off["extensions"]
                    .to_string()
                    .contains("\"calibrateInput\":1")
            );
        }
    }
    #[test]
    fn a_preset_opened_from_its_wiring_sounds_the_same() {
        let recipe = json!({"name": "A", "before": [{"effect": "Wah", "key": "wah"}],
            "paths": {"clean": [], "lead": [{"gear": "3:1", "key": "drive"}, {"parallel": {"dry": [], "wet": {"blocks": [{"effect": "Echo"}], "level": 0.5, "pan": 0.5}}, "key": "side"}]},
            "after": [{"gear": "1:1"}, {"effect": "Echo", "key": "echo"}],
            "scenes": [{"name": "Clean", "mix": {"clean": 1}, "off": ["wah"], "set": {"echo": {"mix": 5}}},
                {"name": "Lead", "mix": {"lead": 0.8, "clean": 0.2}, "blend": {"side": {"dry": 1, "wet": 0.7}}, "set": {"echo": {"mix": 30}}}]});
        for forget in [false, true] {
            let (a, b) = round_trip(&recipe, forget);
            let kinds = |m: &Value| {
                list(&m["oxidal"]["graph"], "nodes")
                    .iter()
                    .map(|n| (text(n, "kind").to_owned(), n["bypassed"].clone()))
                    .collect::<Vec<_>>()
            };
            let gains = |m: &Value| {
                list(scenes(m), "scenes")
                    .iter()
                    .map(|s| {
                        list(s, "gains")
                            .iter()
                            .map(|g| g["value"].as_f64().unwrap())
                            .collect::<Vec<_>>()
                    })
                    .collect::<Vec<_>>()
            };
            assert_eq!(kinds(&a), kinds(&b));
            assert_eq!(gains(&a), gains(&b), "forget {forget}");
        }
    }
    #[test]
    fn a_new_control_does_not_make_a_saved_preset_a_changed_one() {
        let port = |s: &str| json!({"symbol": s, "control": true, "input": true, "minimum": 0, "maximum": 100, "default": 20});
        let audio = |side: &str| json!({"audio": true, side: true});
        let effect = |controls: &[&str]| {
            let mut ports = vec![
                audio("input"),
                audio("input"),
                audio("output"),
                audio("output"),
            ];
            ports.extend(controls.iter().map(|s| port(s)));
            [json!({"uri": "x:fuzz", "name": "Fuzz", "ports": ports})]
        };
        let captures = BTreeMap::new();
        fn shelf<'a>(captures: &'a BTreeMap<String, Capture>, plugins: &'a [Value]) -> Shelf<'a> {
            Shelf {
                captures,
                plugins,
                profile: "p".into(),
                interface: Default::default(),
            }
        }
        let (old, new) = (effect(&["mix"]), effect(&["mix", "bias"]));
        let recipe = json!({"name": "A", "why": "Kept", "after": [{"effect": "Fuzz", "key": "fuzz", "set": {"mix": 60}}], "scenes": [{"name": "One", "level_db": -3}]});
        let made = build(&recipe, &shelf(&captures, &old), "x").unwrap().0;
        let mut saved: Value = serde_json::from_str(text(&made, "manifest_json")).unwrap();
        assert_eq!(
            open(&saved, &shelf(&captures, &new)).unwrap().0["why"],
            "Kept"
        );
        // A knob that the player moved still counts.
        saved["oxidal"]["lv2"][0]["controls"]["mix"] = json!(75);
        let moved = open(&saved, &shelf(&captures, &new)).unwrap().0;
        assert_eq!(moved["why"], Value::Null);
        assert_eq!(moved["after"][0]["set"], json!({"mix": 75}));
    }
    #[test]
    fn a_path_keeps_its_place_when_the_first_scene_leaves_it_out() {
        let recipe = json!({"name": "A", "paths": {"clean": [], "left": {"blocks": [{"gear": "3:1"}], "pan": -0.25}, "right": {"blocks": [{"effect": "Echo"}], "pan": 1}},
            "after": [{"gear": "1:1"}],
            "scenes": [{"name": "Quiet", "mix": {"clean": 1}}, {"name": "Loud", "mix": {"clean": 0.2, "left": 0.9, "right": 1}}]});
        let (a, b) = round_trip(&recipe, true);
        // Paths without names come back in another order, so each path's
        // levels are compared, scene by scene.
        let paths = |m: &Value| {
            let mut all: Vec<_> = (0..3)
                .map(|port| {
                    list(scenes(m), "scenes")
                        .iter()
                        .flat_map(|s| {
                            ["scene-return-0", "scene-return-1"].map(|side| {
                                (gain_in(s, side, port).unwrap() * 1000.0).round() as i64
                            })
                        })
                        .collect::<Vec<_>>()
                })
                .collect();
            all.sort_unstable();
            all
        };
        assert_eq!(
            paths(&a),
            [[0, 0, 0, 1000], [0, 0, 900, 675], [1000, 1000, 200, 200]]
        );
        assert_eq!(paths(&a), paths(&b));
    }
    #[test]
    fn a_new_version_keeps_its_name() {
        assert_eq!(
            name_for("Oxidal · Lead · Live", true),
            "Oxidal · Lead · Live"
        );
        assert_eq!(name_for("Oxidal · Lead", false), "Lead");
    }
    #[test]
    fn scenes_take_the_level_that_the_device_plays() {
        let mut recipe = json!({"scenes": [{"id": "scene-1", "level_db": 1.5}, {"id": "scene-2"}, {"id": "scene-3", "level_db": -2}, {"level_db": 1}]});
        scene_levels(
            &mut recipe,
            "x",
            &json!({"scenes:x#scene-2": -11.0, "scenes:x#scene-3": 0.5, "scenes:y#scene-1": 4}),
        );
        assert_eq!(
            recipe["scenes"],
            json!([{"id": "scene-1"}, {"id": "scene-2", "level_db": -11.0}, {"id": "scene-3", "level_db": 0.5}, {"level_db": 1}])
        );
    }
    #[test]
    fn one_path_becomes_two_and_blocks_move() {
        let mut recipe = json!({"after": [{"gear": "amp"}, {"effect": "echo"}]});
        patch(
            &mut recipe,
            &[
                json!({"op": "add", "path": "/paths", "value": {"a": [], "b": []}}),
                json!({"op": "move", "from": "/after/0", "path": "/paths/a/0"}),
                json!({"op": "copy", "from": "/paths/a/0", "path": "/paths/b/-"}),
                json!({"op": "replace", "path": "/paths/b/0/gear", "value": "other"}),
            ],
        )
        .unwrap();
        assert_eq!(
            recipe,
            json!({"after": [{"effect": "echo"}], "paths": {"a": [{"gear": "amp"}], "b": [{"gear": "other"}]}})
        );
        assert!(
            patch(&mut recipe, &[json!({"op": "remove", "path": "/after/4"})])
                .unwrap_err()
                .contains("Change 1")
        );
    }
}
