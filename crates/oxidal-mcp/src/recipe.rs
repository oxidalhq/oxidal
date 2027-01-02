// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Turns a short recipe into the rig that Oxidal saves. The recipe names gear
//! by ID and says what each scene plays; this file writes every node and wire,
//! and the same list of settings for every scene, so an AI cannot break either.
//! It follows the layout of Oxidal's own scene presets (buildFactoryRecipe).
use crate::drive::Interface;
use serde_json::{Map, Value, json};
use std::collections::{BTreeMap, BTreeSet};

/// Where a preset keeps the recipe it was built from.
pub const RECIPE: &str = "urn:oxidal:recipe:1";
/// Kept beside the recipe of a preset that a program made, so that a program
/// can archive its own work and never what the player made.
pub const BUILT: &str = "built_by_assistant";
/// Whether a program made this preset. Oxidal once put "AI - " before the names.
pub fn is_built(manifest: &Value) -> bool {
    manifest["extensions"][RECIPE][BUILT] == true || text(manifest, "name").starts_with("AI - ")
}

/// A capture that is ready to be a block.
#[derive(Clone, Debug)]
pub struct Capture {
    pub name: String,
    /// amp, amp-cab, pedal, cab or space; empty when unknown.
    pub gear: String,
    pub sha256: String,
    pub bytes: u64,
    pub source: Value,
}
pub struct Shelf<'a> {
    pub captures: &'a BTreeMap<String, Capture>,
    pub plugins: &'a [Value],
    pub profile: String,
    /// The player's interface, for a capture that is driven as recorded.
    pub interface: Interface,
}
type Port = (String, u64);
/// The publish request, the lift of each scene in dB, and notes for the player.
pub type Built = (Value, Vec<(String, f64)>, Vec<String>);
type Stereo = [Port; 2];

/// Cabinets and rooms are impulse responses; everything else is a NAM model.
pub fn is_model(capture: &Capture) -> bool {
    !["cab", "space"].contains(&capture.gear.as_str())
}
/// A keyed block keeps its ID wherever it moves, so that foot switches and
/// scenes of the player still find it.
fn block_id(block: &Value) -> Option<String> {
    let plain = |s: &str| {
        !s.is_empty()
            && s.len() <= 100
            && s.bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"-_".contains(&b))
    };
    if let Some(id) = block["id"].as_str().filter(|id| plain(id)) {
        return Some(id.to_owned());
    }
    let key = block["key"].as_str()?;
    plain(key).then(|| format!("fx-{key}"))
}
/// Lanes that play side by side and come back together.
struct Section {
    key: String,
    node: String,
    lanes: Vec<Lane>,
}
struct Lane {
    name: String,
    level: f64,
    /// How much of the level reaches the left and right. Below 0 is upside down.
    sides: [f64; 2],
    most: f64,
}
/// The longest a path can be held back, as the preset format allows.
const DELAY_MOST: f64 = 10.0;
const PATH_DELAYS: &str = "urn:oxidal:path-delays:1";
/// The highest level of a path, and of a level control. Oxidal plays no level
/// above 4, which is 12 dB.
pub const PATH_MOST: f64 = 1.5;
pub const LEVEL_MOST: f64 = 4.0;
/// A parallel block with one empty lane sets the level at its place in the
/// chain. Before an amp, that is how hard the amp is driven.
pub fn is_level(block: &Value) -> bool {
    block["parallel"].as_object().is_some_and(|lanes| {
        lanes.len() == 1
            && lanes.values().all(|lane| {
                let blocks = lane.as_array().or_else(|| lane["blocks"].as_array());
                blocks.is_some_and(Vec::is_empty)
            })
    })
}
struct Rig<'a> {
    shelf: &'a Shelf<'a>,
    nodes: Vec<Value>,
    edges: Vec<Value>,
    lv2: Vec<Value>,
    instances: Vec<Value>,
    files: Vec<Value>,
    sources: Map<String, Value>,
    labels: Map<String, Value>,
    /// Recipe key to node ID, for scene settings.
    keys: BTreeMap<String, String>,
    count: usize,
    sections: Vec<Section>,
    /// The NAM size of each capture: 0 is Lite and 1 is Full.
    sizes: BTreeMap<String, u8>,
    usual_size: u8,
    /// The capture that is driven at the level it was recorded at.
    matched: Option<String>,
}

fn text<'v>(v: &'v Value, key: &str) -> &'v str {
    v[key].as_str().unwrap_or("")
}
fn list<'v>(v: &'v Value, key: &str) -> &'v [Value] {
    v[key].as_array().map(Vec::as_slice).unwrap_or(&[])
}

/// Finds an installed effect by its URI or name. `Oxidal Echo` is enough for
/// `Oxidal Echo (Stereo)`, and stereo comes before mono.
pub fn plugin<'p>(plugins: &'p [Value], wanted: &str) -> Result<&'p Value, String> {
    let exact =
        |p: &&Value| text(p, "uri") == wanted || text(p, "name").eq_ignore_ascii_case(wanted);
    if let Some(found) = plugins.iter().find(exact) {
        return Ok(found);
    }
    let asked = wanted.trim().to_lowercase();
    let near: Vec<&Value> = plugins
        .iter()
        .filter(|p| !asked.is_empty() && text(p, "name").to_lowercase().contains(&asked))
        .collect();
    let channels = |p: &Value| {
        let name = text(p, "name").to_lowercase();
        let rest = name.replacen(&asked, "", 1);
        matches!(rest.trim(), "(stereo)" | "(mono)" | "stereo" | "mono")
    };
    if !near.is_empty() && near.iter().all(|p| channels(p)) {
        let stereo = near
            .iter()
            .find(|p| text(p, "name").to_lowercase().contains("stereo"));
        return Ok(stereo.unwrap_or(&near[0]));
    }
    let names: Vec<_> = near.iter().take(5).map(|p| text(p, "name")).collect();
    Err(if names.is_empty() {
        format!("No effect \"{wanted}\" is installed. Use find_gear with kind effect.")
    } else {
        format!(
            "No effect is called exactly \"{wanted}\". Did you mean {}?",
            names.join(", ")
        )
    })
}
fn control_ports(plugin: &Value) -> impl Iterator<Item = &Value> {
    list(plugin, "ports")
        .iter()
        .filter(|p| p["control"] == true && p["input"] == true)
}
/// Why a block cannot use this effect, or None.
pub fn plugin_problem(plugin: &Value) -> Option<String> {
    let audio = |side: &str| {
        list(plugin, "ports")
            .iter()
            .filter(|p| p["audio"] == true && p[side] == true)
            .count()
    };
    if let Some(why) = plugin["unsupported"].as_str() {
        return Some(why.into());
    }
    if !(1..=2).contains(&audio("input")) || audio("input") != audio("output") {
        return Some("it is not a plain mono or stereo effect".into());
    }
    if !scalar_state_complete(plugin) {
        return Some(
            "it keeps part of its sound outside its knobs, which a preset cannot store yet".into(),
        );
    }
    control_ports(plugin)
        .any(|p| !p["default"].is_number())
        .then(|| "a control has no starting value".into())
}
/// The same rule as the audio engine: an effect with message ports runs only
/// when its knobs are known to hold its whole sound.
/// @see crates/oxidal-lv2/src/lib.rs
fn scalar_state_complete(plugin: &Value) -> bool {
    static LAYOUTS: std::sync::LazyLock<Value> = std::sync::LazyLock::new(|| {
        serde_json::from_str(include_str!("../../oxidal-lv2/scalar-state.json"))
            .unwrap_or(Value::Null)
    });
    let symbols = |wanted: &dyn Fn(&&Value) -> bool| {
        let mut all: Vec<_> = list(plugin, "ports")
            .iter()
            .filter(wanted)
            .map(|p| text(p, "symbol"))
            .collect();
        all.sort_unstable();
        json!(all)
    };
    let atoms = symbols(&|p| p["atom"] == true);
    if atoms == json!([]) {
        return true;
    }
    let layout = &LAYOUTS[text(plugin, "uri")];
    layout["atoms"] == atoms
        && layout["controls"] == symbols(&|p| p["control"] == true && p["input"] == true)
}
/// Accepts a number, or the name of a mode such as "Tape".
/// Some effects have control symbols such as `fslider1_`. A recipe may use the
/// name that the player sees instead, and the saved recipe holds the symbol.
fn with_symbols(recipe: &Value, shelf: &Shelf) -> Value {
    fn rename(set: &mut Value, effect: &Value) {
        let Some(set) = set.as_object_mut() else {
            return;
        };
        let given: Vec<_> = set.keys().cloned().collect();
        for given in given {
            if control_ports(effect).any(|p| text(p, "symbol") == given) {
                continue;
            }
            let mut named =
                control_ports(effect).filter(|p| text(p, "name").eq_ignore_ascii_case(&given));
            if let (Some(port), None) = (named.next(), named.next())
                && !set.contains_key(text(port, "symbol"))
                && let Some(value) = set.remove(&given)
            {
                set.insert(text(port, "symbol").into(), value);
            }
        }
    }
    fn walk(value: &mut Value, shelf: &Shelf, effects: &mut BTreeMap<String, Value>) {
        if let Some(uri) = value["effect"].as_str()
            && let Ok(effect) = plugin(shelf.plugins, uri).cloned()
        {
            effects.insert(text(value, "key").to_owned(), effect.clone());
            if let Some(set) = value.get_mut("set") {
                rename(set, &effect);
            }
            return;
        }
        match value {
            Value::Array(all) => all.iter_mut().for_each(|v| walk(v, shelf, effects)),
            Value::Object(all) => all.values_mut().for_each(|v| walk(v, shelf, effects)),
            _ => {}
        }
    }
    let mut recipe = recipe.clone();
    let mut effects = BTreeMap::new();
    for part in ["before", "paths", "after"] {
        if let Some(part) = recipe.get_mut(part) {
            walk(part, shelf, &mut effects);
        }
    }
    for scene in recipe["scenes"].as_array_mut().into_iter().flatten() {
        // Indexing would write an empty `set` into a scene that has none.
        let set = scene.get_mut("set").and_then(Value::as_object_mut);
        for (key, set) in set.into_iter().flatten() {
            if let Some(effect) = effects.get(key) {
                rename(set, effect);
            }
        }
    }
    recipe
}
fn no_control(plugin: &Value, symbol: &str) -> String {
    let known: Vec<_> = control_ports(plugin)
        .map(|p| match (text(p, "symbol"), text(p, "name")) {
            (symbol, name) if symbol.eq_ignore_ascii_case(name) => symbol.to_owned(),
            (symbol, name) => format!("{symbol} ({name})"),
        })
        .collect();
    format!(
        "{} has no control \"{symbol}\". It has: {}",
        text(plugin, "name"),
        known.join(", ")
    )
}
fn setting(plugin: &Value, symbol: &str, value: &Value) -> Result<f64, String> {
    let name = text(plugin, "name");
    let port = control_ports(plugin)
        .find(|p| text(p, "symbol") == symbol)
        .ok_or_else(|| no_control(plugin, symbol))?;
    let number = match value {
        Value::String(label) => list(port, "scale_points")
            .iter()
            .find(|s| text(s, "label").eq_ignore_ascii_case(label))
            .and_then(|s| s["value"].as_f64())
            .ok_or_else(|| {
                let labels: Vec<_> = list(port, "scale_points")
                    .iter()
                    .map(|s| text(s, "label"))
                    .collect();
                if labels.is_empty() {
                    format!("{name} {symbol} needs a number, not \"{label}\"")
                } else {
                    format!(
                        "{name} {symbol} has no choice \"{label}\". It has: {}",
                        labels.join(", ")
                    )
                }
            })?,
        Value::Bool(on) => f64::from(u8::from(*on)),
        other => other
            .as_f64()
            .ok_or_else(|| format!("{name} {symbol} needs a number"))?,
    };
    let (low, high) = (port["minimum"].as_f64(), port["maximum"].as_f64());
    if low.is_some_and(|m| number < m) || high.is_some_and(|m| number > m) {
        return Err(format!(
            "{name} {symbol} is {number}, but goes from {} to {}",
            low.unwrap_or(f64::NEG_INFINITY),
            high.unwrap_or(f64::INFINITY)
        ));
    }
    if (port["integer"] == true || port["toggled"] == true) && number.fract() != 0.0 {
        return Err(format!("{name} {symbol} only takes whole numbers"));
    }
    Ok(number)
}

impl Rig<'_> {
    fn node(
        &mut self,
        id: &str,
        kind: &str,
        inputs: usize,
        outputs: usize,
        gains: Option<Vec<f64>>,
    ) {
        let mut node =
            json!({"id": id, "kind": kind, "audioInputs": inputs, "audioOutputs": outputs});
        if let Some(gains) = gains {
            node["inputGains"] = json!(gains);
        }
        self.nodes.push(node);
    }
    fn link(&mut self, from: &Port, to: &str, port: u64) {
        self.edges.push(
            json!({"from": {"node": from.0, "port": from.1}, "to": {"node": to, "port": port}}),
        );
    }
    fn block(&mut self, block: &Value, from: Stereo) -> Result<Stereo, String> {
        if block["parallel"].is_object() {
            let n = self.sections.len() + 1;
            let key = block["key"]
                .as_str()
                .map_or(format!("parallel-{n}"), str::to_owned);
            return self.section(&key, &format!("scene-p{n}"), &block["parallel"], from);
        }
        self.count += 1;
        let id = block_id(block).unwrap_or_else(|| format!("fx-{}", self.count));
        if self.nodes.iter().any(|n| text(n, "id") == id) {
            return Err(format!("Two blocks have the ID \"{id}\""));
        }
        if let Some(key) = block["key"].as_str()
            && self.keys.insert(key.into(), id.clone()).is_some()
        {
            return Err(format!("Two blocks have the key \"{key}\""));
        }
        if let Some(gear) = block["gear"].as_str() {
            let shelf = self.shelf;
            let capture = shelf.captures.get(gear).ok_or_else(|| {
                format!("No capture \"{gear}\" is on this device. Use find_gear.")
            })?;
            let file = match self
                .files
                .iter()
                .find(|f| text(f, "sha256") == capture.sha256)
            {
                Some(file) => text(file, "id").to_owned(),
                None => {
                    let file = format!("preset-{}", self.files.len());
                    self.files.push(json!({
                        "id": file, "path": format!("tone3000/{}.t3kpreset", capture.sha256),
                        "kind": "tone3000-preset", "sha256": capture.sha256, "bytes": capture.bytes}));
                    self.sources.insert(file.clone(), capture.source.clone());
                    file
                }
            };
            match &block["size"] {
                Value::Null if is_model(capture) => {
                    self.sizes.insert(id.clone(), self.usual_size);
                }
                Value::Null => {}
                _ if !is_model(capture) => {
                    return Err(format!(
                        "{} is an impulse response, so it has no size.",
                        capture.name
                    ));
                }
                size => {
                    let size = match size.as_str() {
                        Some("lite") => 0,
                        Some("full") => 1,
                        _ => return Err("size is lite or full".into()),
                    };
                    self.sizes.insert(id.clone(), size);
                }
            }
            match &block["match_drive"] {
                Value::Null | Value::Bool(false) => {}
                Value::Bool(true) if is_model(capture) => self.matched = Some(id.clone()),
                Value::Bool(true) => {
                    return Err(format!(
                        "{} is an impulse response, so match_drive does nothing to it.",
                        capture.name
                    ));
                }
                _ => return Err("match_drive is true or false".into()),
            }
            self.instances.push(json!({
                "id": id, "preset": file, "profile": shelf.profile, "processingRole": "whole"}));
            self.stage(&id, "tone3000", 2, &from);
            self.labels.insert(id.clone(), json!(capture.name));
            return Ok([(id.clone(), 0), (id, 1)]);
        }
        let effect = plugin(self.shelf.plugins, text(block, "effect"))?;
        if let Some(why) = plugin_problem(effect) {
            return Err(format!("{} cannot be used: {why}", text(effect, "name")));
        }
        let mut controls: Map<String, Value> = control_ports(effect)
            .map(|p| (text(p, "symbol").to_owned(), p["default"].clone()))
            .collect();
        for (symbol, value) in block["set"].as_object().into_iter().flatten() {
            controls.insert(symbol.clone(), json!(setting(effect, symbol, value)?));
        }
        self.lv2.push(json!({
            "id": id, "pluginUri": effect["uri"], "controls": controls, "assets": [], "requiredFeatures": []}));
        self.labels.insert(id.clone(), effect["name"].clone());
        let mono = list(effect, "ports")
            .iter()
            .filter(|p| p["audio"] == true && p["input"] == true)
            .count()
            == 1;
        if !mono {
            self.stage(&id, "lv2", 2, &from);
            return Ok([(id.clone(), 0), (id, 1)]);
        }
        let (sum, both) = (format!("{id}-mono"), format!("{id}-stereo"));
        self.node(&sum, "merge", 2, 1, Some(vec![0.5, 0.5]));
        self.labels.insert(sum.clone(), json!("L + R → Mono"));
        self.link(&from[0], &sum, 0);
        self.link(&from[1], &sum, 1);
        self.stage(&id, "lv2", 1, &[(sum, 0), (String::new(), 0)]);
        self.node(&both, "split", 1, 2, None);
        self.link(&(id, 0), &both, 0);
        Ok([(both.clone(), 0), (both, 1)])
    }
    fn stage(&mut self, id: &str, kind: &str, sides: usize, from: &Stereo) {
        self.node(id, kind, sides, sides, None);
        let node = self.nodes.last_mut().expect("just added");
        node["instance"] = json!(id);
        node["bypassed"] = json!(false);
        for (side, port) in from.iter().take(sides).enumerate() {
            self.link(port, id, side as u64);
        }
    }
    fn section(
        &mut self,
        key: &str,
        node: &str,
        lanes: &Value,
        from: Stereo,
    ) -> Result<Stereo, String> {
        let lanes = lanes_of(lanes)?;
        if self.sections.iter().any(|s| s.key == key) {
            return Err(format!("Two parallel sections have the key \"{key}\""));
        }
        let single = lanes.len() == 1;
        // A dry main path is still a path.
        let most = if key != "paths" && single && lanes[0].1.is_empty() {
            LEVEL_MOST
        } else {
            PATH_MOST
        };
        if let Some((name, ..)) = lanes.iter().find(|(_, _, level, ..)| *level > most) {
            return Err(format!("Path {name}: level must be 0 to {most}"));
        }
        self.sections.push(Section {
            key: key.into(),
            node: node.into(),
            lanes: lanes
                .iter()
                .map(|(name, _, level, sides, _)| Lane {
                    name: name.clone(),
                    level: *level,
                    sides: *sides,
                    most,
                })
                .collect(),
        });
        if !single {
            for (side, port) in from.iter().enumerate() {
                let id = format!("{node}-input-{side}");
                self.node(&id, "split", 1, lanes.len(), None);
                self.link(port, &id, 0);
            }
        }
        let mut ends = Vec::new();
        for (at, (_, blocks, ..)) in lanes.iter().enumerate() {
            let feed = if single {
                from.clone()
            } else {
                [0, 1].map(|side| (format!("{node}-input-{side}"), at as u64))
            };
            ends.push(self.chain(blocks, feed)?);
        }
        // Levels sit where the lanes come back, so a silent lane can sleep.
        Ok([0, 1].map(|side| {
            let id = format!("{node}-return-{side}");
            let gains = lanes
                .iter()
                .map(|(_, _, level, sides, _)| level * sides[side])
                .collect();
            self.node(
                &id,
                if single { "gain" } else { "merge" },
                ends.len(),
                1,
                Some(gains),
            );
            let delays: Vec<f64> = lanes.iter().map(|lane| lane.4).collect();
            if delays.iter().any(|delay| *delay > 0.0) {
                let node = self.nodes.last_mut().expect("just added");
                node["inputDelays"] = json!(delays);
            }
            for (at, end) in ends.iter().enumerate() {
                self.link(&end[side], &id, at as u64);
            }
            (id, 0)
        }))
    }
    fn chain(&mut self, blocks: &[Value], mut at: Stereo) -> Result<Stereo, String> {
        for block in blocks {
            at = self.block(block, at)?;
        }
        Ok(at)
    }
}

type LaneParts<'v> = (String, &'v [Value], f64, [f64; 2], f64);
/// A lane is a list of blocks, or `{"blocks": [...], "level": 1, "pan": 0}`.
/// `flip` turns its polarity over and `delay_ms` holds it back.
fn lanes_of(lanes: &Value) -> Result<Vec<LaneParts<'_>>, String> {
    let lanes = lanes
        .as_object()
        .filter(|l| !l.is_empty())
        .ok_or("A parallel section needs at least one path")?;
    if lanes.len() > 12 {
        return Err("Use up to 12 paths side by side.".into());
    }
    let single = lanes.len() == 1;
    lanes
        .iter()
        .map(|(name, lane)| {
            let blocks = lane
                .as_array()
                .or_else(|| lane["blocks"].as_array())
                .ok_or_else(|| format!("Path {name} must be a list of blocks"))?;
            let number = |key: &str, usual: f64, low: f64, high: f64| {
                lane.get(key)
                    .map_or(Some(usual), Value::as_f64)
                    .filter(|v| (low..=high).contains(v))
                    .ok_or_else(|| format!("Path {name}: {key} must be {low} to {high}"))
            };
            let most = if single && blocks.is_empty() {
                LEVEL_MOST
            } else {
                PATH_MOST
            };
            let level = number("level", 1.0, 0.0, most)?;
            let pan = number("pan", 0.0, -1.0, 1.0)?;
            let flip = match lane.get("flip") {
                None => false,
                Some(flip) => flip
                    .as_bool()
                    .ok_or_else(|| format!("Path {name}: flip must be true or false"))?,
            };
            let delay = number("delay_ms", 0.0, 0.0, DELAY_MOST)?;
            if single && (flip || delay > 0.0) {
                return Err(format!(
                    "Path {name}: flip and delay_ms need a second path beside it"
                ));
            }
            let way = if flip { -1.0 } else { 1.0 };
            Ok((
                name.clone(),
                blocks.as_slice(),
                level,
                [(1.0 - pan).min(1.0) * way, (1.0 + pan).min(1.0) * way],
                delay,
            ))
        })
        .collect()
}
/// The main paths. A recipe without them is one straight chain.
fn main_paths(recipe: &Value) -> Value {
    match &recipe["paths"] {
        Value::Object(paths) if !paths.is_empty() => recipe["paths"].clone(),
        _ => json!({"main": []}),
    }
}

/// What the signal has been through: an amp (true when it still needs a
/// cabinet) and whether it has met a cabinet.
type Passed = BTreeSet<(Option<bool>, bool)>;
fn pass(
    blocks: &[Value],
    mut passed: Passed,
    shelf: &Shelf,
    notes: &mut BTreeSet<String>,
) -> Result<Passed, String> {
    for block in blocks {
        if block["parallel"].is_object() {
            let mut out = Passed::new();
            for (_, lane, ..) in lanes_of(&block["parallel"])? {
                out.extend(pass(lane, passed.clone(), shelf, notes)?);
            }
            passed = out;
            continue;
        }
        let Some(capture) = block["gear"].as_str().and_then(|id| shelf.captures.get(id)) else {
            continue;
        };
        let title = &capture.name;
        passed = passed.into_iter().map(|(amp, cab)| match capture.gear.as_str() {
            "amp" | "amp-cab" | "full-rig" if amp.is_some() =>
                Err(format!("There are two amps in a row. {title} is the second. Put them side by side instead.")),
            "amp" => Ok((Some(true), cab)),
            "amp-cab" | "full-rig" if cab => Err(format!("There is a cabinet before {title}, which has its own.")),
            "amp-cab" | "full-rig" => Ok((Some(false), true)),
            "cab" if cab => Err(format!("There are two cabinets in a row. {title} is not needed.")),
            "cab" if amp.is_none() => Err(format!("The cabinet {title} has no amp before it.")),
            "cab" => Ok((amp, true)),
            "pedal" => {
                if amp.is_some() {
                    notes.insert(format!("{title} is after the amp. Pedals usually go before."));
                }
                Ok((amp, cab))
            }
            "" => {
                notes.insert(format!("The type of {title} is unknown. Check whether it has a cabinet."));
                Ok((amp, cab))
            }
            _ => Ok((amp, cab)),
        }).collect::<Result<_, _>>()?;
    }
    Ok(passed)
}
fn check_gear(recipe: &Value, shelf: &Shelf) -> Result<BTreeSet<String>, String> {
    let mut notes = BTreeSet::new();
    let whole = [
        list(recipe, "before"),
        &[json!({"parallel": main_paths(recipe)})],
        list(recipe, "after"),
    ]
    .concat();
    for (amp, cab) in pass(&whole, Passed::from([(None, false)]), shelf, &mut notes)? {
        if amp == Some(true) && !cab {
            return Err(
                "An amp has no cabinet after it. Add a cab, or use an amp-cab capture.".into(),
            );
        }
        if amp.is_none() {
            notes.insert(
                "Part of the sound does not pass an amp capture, so it may be thin.".into(),
            );
        }
    }
    Ok(notes)
}

/// Every block of a recipe, however deep.
pub fn blocks(recipe: &Value) -> Vec<&Value> {
    fn dig<'v>(blocks: &'v [Value], out: &mut Vec<&'v Value>) {
        for block in blocks {
            match block["parallel"].as_object() {
                Some(lanes) => {
                    for lane in lanes.values() {
                        dig(
                            lane.as_array()
                                .or_else(|| lane["blocks"].as_array())
                                .map_or(&[], Vec::as_slice),
                            out,
                        );
                    }
                }
                None => out.push(block),
            }
        }
    }
    let mut out = Vec::new();
    dig(list(recipe, "before"), &mut out);
    for lane in recipe["paths"]
        .as_object()
        .into_iter()
        .flatten()
        .map(|(_, l)| l)
    {
        dig(
            lane.as_array()
                .or_else(|| lane["blocks"].as_array())
                .map_or(&[], Vec::as_slice),
            &mut out,
        );
    }
    dig(list(recipe, "after"), &mut out);
    out
}

/// The chain in one line, such as `IN > [clean: dry | lead: TS9] > Amp > OUT`.
pub fn sketch(recipe: &Value, shelf: &Shelf) -> String {
    fn chain(blocks: &[Value], shelf: &Shelf) -> String {
        if blocks.is_empty() {
            return "dry".into();
        }
        blocks
            .iter()
            .map(|b| {
                if is_level(b) {
                    return b["key"]
                        .as_str()
                        .map_or_else(|| "Level".to_owned(), |key| format!("Level ({key})"));
                }
                if b["parallel"].is_object() {
                    return section(&b["parallel"], shelf);
                }
                let name = b["gear"]
                    .as_str()
                    .and_then(|id| shelf.captures.get(id))
                    .map(|c| c.name.as_str())
                    .or_else(|| {
                        b["effect"]
                            .as_str()
                            .and_then(|e| plugin(shelf.plugins, e).ok())
                            .map(|p| text(p, "name"))
                    })
                    .unwrap_or("?");
                b["key"]
                    .as_str()
                    .map_or_else(|| name.to_owned(), |key| format!("{name} ({key})"))
            })
            .collect::<Vec<_>>()
            .join(" > ")
    }
    fn section(lanes: &Value, shelf: &Shelf) -> String {
        let lanes = lanes_of(lanes).unwrap_or_default();
        format!(
            "[{}]",
            lanes
                .iter()
                .map(|(name, blocks, ..)| format!("{name}: {}", chain(blocks, shelf)))
                .collect::<Vec<_>>()
                .join(" | ")
        )
    }
    let mut parts = vec!["IN".to_owned()];
    for (key, middle) in [("before", false), ("paths", true), ("after", false)] {
        if middle {
            if recipe["paths"].is_object() {
                parts.push(section(&recipe["paths"], shelf));
            }
        } else if !list(recipe, key).is_empty() {
            parts.push(chain(list(recipe, key), shelf));
        }
    }
    parts.push("OUT".into());
    parts.join(" > ")
}

/// The name as it was given: the player decides what a preset is called.
pub fn preset_name(name: &str) -> Result<String, String> {
    let name = name.trim();
    if name.is_empty() || name.len() > 100 || name.chars().any(char::is_control) {
        return Err("Give the preset a name of up to 100 characters.".into());
    }
    Ok(name.into())
}

/// Levels of one section's lanes in one scene.
fn levels(
    section: &Section,
    wanted: Option<&Value>,
    silent: bool,
    title: &str,
) -> Result<Vec<f64>, String> {
    if let Some(name) = wanted
        .and_then(Value::as_object)
        .into_iter()
        .flatten()
        .map(|(k, _)| k)
        .find(|k| !section.lanes.iter().any(|l| &l.name == *k))
    {
        return Err(format!(
            "Scene {title} plays \"{name}\", which is not a path of {}",
            section.key
        ));
    }
    section
        .lanes
        .iter()
        .map(|lane| match wanted.and_then(|w| w.get(&lane.name)) {
            None if silent => Ok(0.0),
            None => Ok(lane.level),
            Some(v) => v
                .as_f64()
                .filter(|v| (0.0..=lane.most).contains(v))
                .ok_or_else(|| {
                    format!(
                        "Scene {title}: the level of {} must be 0 to {}",
                        lane.name, lane.most
                    )
                }),
        })
        .collect()
}

pub fn build(recipe: &Value, shelf: &Shelf, id: &str) -> Result<Built, String> {
    if !recipe.is_object() {
        return Err("The recipe must be an object".into());
    }
    if blocks(recipe).iter().any(|block| !block.is_object()) {
        return Err("A block must be an object".into());
    }
    crate::options::check_recipe(recipe)?;
    let recipe = &with_symbols(recipe, shelf);
    let name = preset_name(text(recipe, "name"))?;
    let scenes = list(recipe, "scenes");
    let fade = recipe
        .get("fade_ms")
        .map_or(Some(15), Value::as_u64)
        .filter(|v| (1..=1000).contains(v))
        .ok_or("fade_ms must be 1 to 1000")?;
    if !(1..=16).contains(&scenes.len()) {
        return Err("A recipe needs 1 to 16 scenes.".into());
    }
    let mut notes: Vec<String> = match check_gear(recipe, shelf) {
        Ok(notes) => notes.into_iter().collect(),
        // The player asked for it, or the preset it came from is built so.
        Err(why) if recipe["any_order"] == true => vec![why],
        Err(why) => return Err(why),
    };
    let count = blocks(recipe).len();
    if count == 0 {
        return Err("The chain is empty. Put at least one block in before, paths or after.".into());
    }
    if count > 24 {
        notes.push(format!("{count} blocks is far more than most presets use. Oxidal sets no limit, but the processor may not keep up. Measure it with look while it plays."));
    }
    // Full costs more than twice as much as Lite. Oxidal's guide for a Pi with
    // effects is three Full captures or four Lite.
    let models = blocks(recipe)
        .iter()
        .filter_map(|b| shelf.captures.get(b["gear"].as_str()?))
        .filter(|c| is_model(c))
        .count();
    let usual_size = u8::from(models <= 3);
    if models > 0 && blocks(recipe).iter().all(|b| b["size"].is_null()) {
        let size = if usual_size == 1 { "Full" } else { "Lite" };
        let noun = if models == 1 { "capture" } else { "captures" };
        notes.push(format!(
            "{models} NAM {noun} at size {size}. Give a block a size of lite or full to change it."
        ));
    }
    let mut rig = Rig {
        shelf,
        nodes: vec![json!({"id": "in", "kind": "input", "audioInputs": 0, "audioOutputs": 2})],
        edges: vec![],
        lv2: vec![],
        instances: vec![],
        files: vec![],
        sources: Map::new(),
        labels: Map::new(),
        keys: BTreeMap::new(),
        count: 0,
        sections: vec![],
        sizes: BTreeMap::new(),
        usual_size,
        matched: None,
    };
    let mut at = rig.chain(list(recipe, "before"), [("in".into(), 0), ("in".into(), 1)])?;
    at = rig.section("paths", "scene", &main_paths(recipe), at)?;
    at = rig.chain(list(recipe, "after"), at)?;
    if rig.matched.is_some() && models > 1 {
        return Err("match_drive is for a preset with one NAM capture. With several, each would change by a different amount and their balance would shift. Leave it out, or set inputGain on each with adjust.".into());
    }
    rig.node("out", "output", 2, 0, None);
    for (side, from) in at.iter().enumerate() {
        rig.link(from, "out", side as u64);
    }

    // What any scene changes, every scene sets. One that leaves something out
    // keeps the block's own value.
    let named = |scene: &Value, field: &str| -> Vec<String> {
        scene[field]
            .as_object()
            .into_iter()
            .flatten()
            .map(|(k, _)| k.clone())
            .chain(
                list(scene, field)
                    .iter()
                    .filter_map(Value::as_str)
                    .map(str::to_owned),
            )
            .collect()
    };
    let node_of = |key: &str, title: &str| {
        rig.keys
            .get(key)
            .cloned()
            .ok_or_else(|| format!("Scene {title} names \"{key}\", but no block has that key"))
    };
    // A scene keeps its ID when scenes are moved or renamed, for the same reason.
    let mut ids: Vec<String> = Vec::new();
    for scene in scenes {
        let given = scene["id"].as_str().map(str::to_owned);
        let taken = |id: &String| ids.contains(id) || scenes.iter().any(|s| s["id"] == id.as_str());
        let id = given.or_else(|| (1..).map(|n| format!("scene-{n}")).find(|id| !taken(id)));
        ids.push(
            id.filter(|id| !ids.contains(id))
                .ok_or("Two scenes have the same id")?,
        );
    }
    let mut wanted: Vec<(String, String, String)> = Vec::new();
    let mut switched: Vec<(String, String)> = Vec::new();
    let mut blended = BTreeSet::from(["paths".to_owned()]);
    let mut titles = BTreeSet::new();
    let mut lifts = Vec::new();
    for (n, scene) in scenes.iter().enumerate() {
        let title = text(scene, "name").trim();
        if title.is_empty() || !titles.insert(title.to_lowercase()) {
            return Err("Every scene needs its own name.".into());
        }
        for key in scene.as_object().into_iter().flatten().map(|(k, _)| k) {
            if !["name", "mix", "blend", "set", "off", "level_db", "id"].contains(&key.as_str()) {
                return Err(format!("Scene {title} has no \"{key}\""));
            }
        }
        let db = scene
            .get("level_db")
            .map_or(Some(0.0), Value::as_f64)
            .filter(|v| (-12.0..=12.0).contains(v))
            .ok_or_else(|| format!("Scene {title}: level_db must be -12 to 12"))?;
        lifts.push((format!("scenes:{id}#{}", ids[n]), (db * 2.0).round() / 2.0));
        for key in named(scene, "blend") {
            if !rig.sections.iter().any(|s| s.key == key) {
                return Err(format!(
                    "Scene {title} blends \"{key}\", but no parallel section has that key"
                ));
            }
            blended.insert(key);
        }
        for key in named(scene, "off") {
            let entry = (key.clone(), node_of(&key, title)?);
            if !switched.contains(&entry) {
                switched.push(entry);
            }
        }
        for (key, controls) in scene["set"].as_object().into_iter().flatten() {
            let node = node_of(key, title)?;
            for symbol in controls.as_object().into_iter().flatten().map(|(s, _)| s) {
                let entry = (key.clone(), node.clone(), symbol.clone());
                if !wanted.contains(&entry) {
                    wanted.push(entry);
                }
            }
        }
    }
    if wanted.len() > 32 {
        return Err("Scenes may change up to 32 controls in all.".into());
    }
    let off_by_itself: BTreeSet<String> = blocks(recipe)
        .iter()
        .filter(|b| b["off"] == true)
        .filter_map(|b| b["key"].as_str().map(str::to_owned))
        .collect();
    if blocks(recipe)
        .iter()
        .any(|b| b["off"] == true && !b["key"].is_string())
    {
        return Err("A block that starts off needs a key.".into());
    }
    let mut written = Vec::new();
    for (n, scene) in scenes.iter().enumerate() {
        let title = text(scene, "name").trim();
        let mut gains = Vec::new();
        for section in rig.sections.iter().filter(|s| blended.contains(&s.key)) {
            let main = section.key == "paths";
            let asked = if main {
                scene.get("mix")
            } else {
                scene["blend"].get(&section.key)
            };
            if main && section.lanes.len() > 1 && asked.is_none() {
                return Err(format!(
                    "Scene {title} needs a mix, such as {{\"clean\": 1}}"
                ));
            }
            let set = levels(section, asked, asked.is_some(), title)?;
            if main && set.iter().all(|v| *v == 0.0) {
                return Err(format!(
                    "Scene {title} plays no path, so it would be silent."
                ));
            }
            for side in 0..2 {
                for (port, level) in set.iter().enumerate() {
                    gains.push(
                        json!({"node": format!("{}-return-{side}", section.node), "port": port,
                        "value": level * section.lanes[port].sides[side]}),
                    );
                }
            }
        }
        let mut controls = Vec::new();
        for (key, node, symbol) in &wanted {
            let held = rig
                .lv2
                .iter()
                .find(|l| text(l, "id") == node)
                .ok_or_else(|| {
                    format!(
                        "\"{key}\" is a capture. Scenes can turn it off, but its knobs cannot move."
                    )
                })?;
            let effect = plugin(shelf.plugins, text(held, "pluginUri"))?;
            // The audio engine refuses these, so the preset would not play.
            // @see crates/oxidal-engine/src/ports.rs
            if list(effect, "ports").iter().any(|p| p["latency"] == true) {
                return Err(format!(
                    "{} adds latency, so a scene cannot move its knobs. Use one block for each setting, give each a key, and switch them with off.",
                    text(effect, "name")
                ));
            }
            let value = match scene["set"][key].get(symbol) {
                Some(value) => setting(effect, symbol, value)?,
                None => held["controls"][symbol]
                    .as_f64()
                    .ok_or_else(|| no_control(effect, symbol))?,
            };
            controls.push(json!({"node": node, "symbol": symbol, "value": value}));
        }
        let off = named(scene, "off");
        let bypass: Vec<_> = switched.iter()
            .map(|(key, node)| json!({"node": node, "value": off.contains(key) || (scene["off"].is_null() && off_by_itself.contains(key))}))
            .collect();
        let mut entry = json!({"id": ids[n], "name": title, "gains": gains});
        if !controls.is_empty() {
            entry["controls"] = json!(controls);
        }
        if !bypass.is_empty() {
            entry["bypass"] = json!(bypass);
        }
        written.push(entry);
    }
    // What is saved in the blocks matches the first scene.
    for control in list(&written[0], "controls") {
        if let Some(held) = rig.lv2.iter_mut().find(|l| l["id"] == control["node"]) {
            held["controls"][text(control, "symbol")] = control["value"].clone();
        }
    }
    for key in &off_by_itself {
        let node = &rig.keys[key];
        if let Some(n) = rig.nodes.iter_mut().find(|n| text(n, "id") == node) {
            n["bypassed"] = json!(true);
        }
    }
    for state in list(&written[0], "bypass") {
        if let Some(n) = rig.nodes.iter_mut().find(|n| n["id"] == state["node"]) {
            n["bypassed"] = state["value"].clone();
        }
    }
    for gain in list(&written[0], "gains") {
        let port = gain["port"].as_u64().unwrap_or(0) as usize;
        if let Some(n) = rig.nodes.iter_mut().find(|n| n["id"] == gain["node"]) {
            n["inputGains"][port] = gain["value"].clone();
        }
    }
    let format = if !switched.is_empty() {
        "urn:oxidal:scenes:3"
    } else if !wanted.is_empty() {
        "urn:oxidal:scenes:2"
    } else {
        "urn:oxidal:scenes:1"
    };
    let mut plan = json!({"fade_ms": fade, "scenes": written});
    // Naming each lane lets the player switch it by hand. A lane that is
    // silent on one side cannot be named.
    let lanes: Vec<_> = rig
        .sections
        .iter()
        .filter(|s| blended.contains(&s.key))
        .collect();
    if lanes
        .iter()
        .flat_map(|s| &s.lanes)
        .all(|l| l.sides.iter().all(|v| *v != 0.0))
    {
        plan["branches"] = lanes.iter().flat_map(|s| s.lanes.iter().enumerate().map(move |(port, lane)| {
            let gains: Vec<_> = (0..2).map(|side| json!({"node": format!("{}-return-{side}", s.node), "port": port, "value": lane.sides[side]})).collect();
            // The app lists these by name, and every level control has the same lane.
            let plain = !s.key.trim().is_empty() && s.key.len() <= 128 && !s.key.contains(char::is_control);
            let name = if lane.most > PATH_MOST && plain { &s.key } else { &lane.name };
            json!({"id": format!("{}-{}", s.node, port + 1), "name": name, "gains": gains})
        })).collect();
    }
    let mut kept = recipe.clone();
    if let Some(kept) = kept.as_object_mut() {
        kept.remove("replaces");
        for (scene, id) in kept["scenes"]
            .as_array_mut()
            .into_iter()
            .flatten()
            .zip(&ids)
        {
            scene["id"] = json!(id);
        }
    }
    let mut extensions = json!({
        "urn:oxidal:authoring": {
            "labels": rig.labels, "draft": false, "origin": "mine", "scene_tails": "preserve",
            "internal_nodes": rig.nodes.iter().map(|n| text(n, "id")).filter(|n| n.starts_with("scene-")).collect::<Vec<_>>(),
        },
        "urn:oxidal:gain:1": {},
    });
    extensions[RECIPE] = json!({"recipe": kept});
    extensions[format] = plan;
    let mut required = vec!["urn:oxidal:gain:1", format];
    if !rig.instances.is_empty() {
        // The same processing choices as Oxidal's own presets.
        let factor = if rig.instances.len() >= 3 { 0.0 } else { 0.5 };
        let each: Map<String, Value> = rig.instances.iter().map(|i| (text(i, "id").to_owned(), json!({
            "input_mode": "stereo",
            "parameters": {"osEnabled": 1, "osFactor": factor, "pitchEnabled": 0, "pitchWindow": 1.0 / 3.0,
                "inputCalibrationLevel": 0.6, "calibrateInput": 0, "targetLoudness": 0.7}}))).collect();
        extensions["urn:oxidal:native-settings:1"] = json!({"instances": each});
        for (id, size) in &rig.sizes {
            extensions["urn:oxidal:native-settings:1"]["instances"][id]["nam_size"] = json!(size);
        }
        if let Some(id) = &rig.matched {
            let held =
                &mut extensions["urn:oxidal:native-settings:1"]["instances"][id]["parameters"];
            held["calibrateInput"] = json!(1);
            held["inputCalibrationLevel"] = json!(shelf.interface.value);
        }
        required.insert(0, "urn:oxidal:native-settings:1");
    }
    if rig.nodes.iter().any(|n| n["inputDelays"].is_array()) {
        extensions[PATH_DELAYS] = json!({});
        required.push(PATH_DELAYS);
    }
    let manifest = json!({
        "format": "oxidal.preset", "formatVersion": 1, "id": id, "name": name,
        "tone3000": {"instances": rig.instances},
        "oxidal": {"graph": {"nodes": rig.nodes, "edges": rig.edges}, "lv2": rig.lv2, "recall": {"tails": "preserve"}},
        "resources": rig.files, "extensions": extensions, "requiredExtensions": required,
    });
    Ok((
        json!({"manifest_json": manifest.to_string(), "resources": rig.sources}),
        lifts,
        notes,
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    fn capture(name: &str, gear: &str) -> Capture {
        Capture {
            name: name.into(),
            gear: gear.into(),
            sha256: format!("{name:0>64}"),
            bytes: 9,
            source: json!({"kind": "owned", "preset": name}),
        }
    }
    fn shelf() -> (BTreeMap<String, Capture>, Vec<Value>) {
        let captures = [
            ("1:1", "amp"),
            ("2:1", "amp-cab"),
            ("3:1", "pedal"),
            ("4:1", "cab"),
        ]
        .map(|(id, gear)| (id.to_owned(), capture(&id.replace(':', ""), gear)));
        let port = |symbol: &str, high: f64| {
            json!({"symbol": symbol, "control": true, "input": true, "minimum": 0, "maximum": high, "default": 1,
            "scale_points": [{"value": 1, "label": "Tape"}]})
        };
        let audio = |side: &str| json!({"symbol": side, "audio": true, side: true});
        let echo = json!({"uri": "e", "name": "Echo", "ports": [audio("input"), audio("input"), audio("output"), audio("output"), port("mix", 100.0), port("mode", 7.0)]});
        let drive = json!({"uri": "d", "name": "Drive", "ports": [audio("input"), audio("output"), port("gain", 10.0)]});
        (captures.into(), vec![echo, drive])
    }
    #[test]
    fn a_control_can_be_set_by_the_name_that_the_player_sees() {
        let (captures, mut plugins) = shelf();
        plugins[1]["ports"][2]["symbol"] = json!("fslider1_");
        plugins[1]["ports"][2]["name"] = json!("Wah");
        let shelf = Shelf {
            captures: &captures,
            plugins: &plugins,
            profile: "p".into(),
            interface: Interface::default(),
        };
        let recipe = |set: Value| {
            json!({"name": "Glass", "before": [{"key": "cry", "effect": "d", "set": set}],
                "scenes": [{"name": "One"}, {"name": "Two", "set": {"cry": {"WAH": 4}}}]})
        };
        let named = with_symbols(&recipe(json!({"wah": 2})), &shelf);
        assert_eq!(named["before"][0]["set"], json!({"fslider1_": 2}));
        assert_eq!(named["scenes"][1]["set"]["cry"], json!({"fslider1_": 4}));
        assert_eq!(named["scenes"][0], json!({"name": "One"}));
        assert!(build(&recipe(json!({"wah": 2})), &shelf, "x").is_ok());
        let why = build(&recipe(json!({"speed": 2})), &shelf, "x").unwrap_err();
        assert!(why.contains("fslider1_ (Wah)"), "{why}");
        // Also when only a later scene names it.
        let mut later = recipe(json!({"wah": 2}));
        later["scenes"][1]["set"]["cry"] = json!({"speed": 2});
        let why = build(&later, &shelf, "x").unwrap_err();
        assert!(why.contains("fslider1_ (Wah)"), "{why}");
        let why = build(&recipe(json!({"wah": "loud"})), &shelf, "x").unwrap_err();
        assert!(why.contains("It has: Tape"), "{why}");
    }
    fn run(recipe: Value) -> Result<Built, String> {
        let (captures, plugins) = shelf();
        let shelf = Shelf {
            captures: &captures,
            plugins: &plugins,
            profile: "p".into(),
            interface: Interface::default(),
        };
        build(&recipe, &shelf, "id").map(|(request, lifts, notes)| {
            (
                serde_json::from_str(request["manifest_json"].as_str().unwrap()).unwrap(),
                lifts,
                notes,
            )
        })
    }
    fn two_scenes() -> Value {
        json!({"name": "Glass", "paths": {"clean": [], "dirt": [{"gear": "3:1"}, {"effect": "Drive"}]},
            "after": [{"gear": "2:1"}, {"effect": "Echo", "key": "echo", "set": {"mode": "tape"}}],
            "scenes": [{"name": "Clean", "mix": {"clean": 1}, "set": {"echo": {"mix": 5}}},
                {"name": "Dirt", "mix": {"dirt": 1}, "level_db": -6}]})
    }
    #[test]
    fn match_drive_is_off_unless_asked_and_only_for_one_capture() {
        let one = |extra: Value| {
            let mut block = json!({"gear": "2:1"});
            block["match_drive"] = extra;
            json!({"name": "Glass", "after": [block, {"gear": "4:1"}], "any_order": true, "scenes": [{"name": "One"}]})
        };
        let held = |rig: &Value| {
            let all = &rig["extensions"]["urn:oxidal:native-settings:1"]["instances"];
            all.as_object()
                .unwrap()
                .values()
                .filter(|i| i["parameters"]["calibrateInput"] == 1)
                .count()
        };
        assert_eq!(held(&run(one(Value::Null)).unwrap().0), 0);
        assert_eq!(held(&run(one(json!(false))).unwrap().0), 0);
        assert_eq!(held(&run(one(json!(true))).unwrap().0), 1);
        assert!(run(one(json!("yes"))).is_err());
        let two = json!({"name": "Glass", "before": [{"gear": "3:1"}],
            "after": [{"gear": "2:1", "match_drive": true}], "scenes": [{"name": "One"}]});
        assert!(run(two).unwrap_err().contains("one NAM capture"));
        let cab = json!({"name": "Glass", "after": [{"gear": "4:1", "match_drive": true}], "any_order": true, "scenes": [{"name": "One"}]});
        assert!(run(cab).unwrap_err().contains("impulse response"));
    }
    #[test]
    fn every_scene_sets_the_same_things_and_every_input_is_wired_once() {
        let (rig, lifts, _) = run(two_scenes()).unwrap();
        assert_eq!(lifts[1], ("scenes:id#scene-2".to_owned(), -6.0));
        assert_eq!(rig["name"], "Glass");
        let scenes = list(&rig["extensions"]["urn:oxidal:scenes:2"], "scenes");
        assert_eq!(scenes[0]["controls"][0]["value"], 5.0);
        assert_eq!(scenes[1]["controls"][0]["value"], 1.0);
        let targets = |s: &Value| {
            list(s, "gains")
                .iter()
                .map(|g| text(g, "node").to_owned())
                .collect::<Vec<_>>()
        };
        assert_eq!(targets(&scenes[0]), targets(&scenes[1]));
        // Oxidal lets paths sleep only if the branches name every scene level.
        let branches = list(&rig["extensions"]["urn:oxidal:scenes:2"], "branches");
        let mut named: Vec<_> = branches
            .iter()
            .flat_map(|b| list(b, "gains"))
            .map(|g| (text(g, "node"), g["port"].as_u64()))
            .collect();
        let mut set: Vec<_> = list(&scenes[0], "gains")
            .iter()
            .map(|g| (text(g, "node"), g["port"].as_u64()))
            .collect();
        named.sort();
        set.sort();
        assert_eq!(named, set);
        for node in list(&rig["oxidal"]["graph"], "nodes") {
            for port in 0..node["audioInputs"].as_u64().unwrap() {
                let wires = list(&rig["oxidal"]["graph"], "edges")
                    .iter()
                    .filter(|e| e["to"]["node"] == node["id"] && e["to"]["port"] == port)
                    .count();
                assert_eq!(wires, 1, "{} input {port}", node["id"]);
            }
        }
        // The saved knobs match the first scene, and a mode can be named.
        let echo = list(&rig["oxidal"], "lv2")
            .iter()
            .find(|l| l["pluginUri"] == "e")
            .unwrap();
        assert_eq!(
            (&echo["controls"]["mix"], &echo["controls"]["mode"]),
            (&json!(5.0), &json!(1.0))
        );
    }
    #[test]
    fn chains_that_make_no_sense_are_refused_with_the_reason() {
        let with = |after: Value| {
            let mut r = two_scenes();
            r["after"] = after;
            r["scenes"][0]["set"] = json!({});
            run(r).unwrap_err()
        };
        assert!(with(json!([{"gear": "1:1"}])).contains("no cabinet"));
        assert!(with(json!([{"gear": "2:1"}, {"gear": "4:1"}])).contains("two cabinets"));
        assert!(with(json!([{"gear": "1:1"}, {"gear": "2:1"}])).contains("two amps"));
        assert!(with(json!([{"gear": "9:9"}])).contains("find_gear"));
        let mut r = two_scenes();
        r["scenes"][0]["set"]["echo"]["mix"] = json!(101);
        assert!(run(r).unwrap_err().contains("from 0 to 100"));
        let mut r = two_scenes();
        r["scenes"][1]["mix"] = json!({"lead": 1});
        assert!(run(r).unwrap_err().contains("not a path"));
    }
    #[test]
    fn a_scene_cannot_move_a_knob_of_an_effect_that_adds_latency() {
        let (captures, mut plugins) = shelf();
        plugins[0]["ports"]
            .as_array_mut()
            .unwrap()
            .push(json!({"symbol": "latency", "control": true, "output": true, "latency": true}));
        let shelf = Shelf {
            captures: &captures,
            plugins: &plugins,
            profile: "p".into(),
            interface: Interface::default(),
        };
        let recipe = |scene: Value| {
            json!({"name": "Glass", "after": [{"effect": "Echo", "key": "echo", "set": {"mix": 20}}],
                "scenes": [{"name": "One"}, scene]})
        };
        let why = build(
            &recipe(json!({"name": "Two", "set": {"echo": {"mix": 5}}})),
            &shelf,
            "x",
        );
        assert!(why.unwrap_err().contains("adds latency"));
        assert!(
            build(
                &recipe(json!({"name": "Two", "off": ["echo"]})),
                &shelf,
                "x"
            )
            .is_ok()
        );
    }
    #[test]
    fn the_name_always_marks_a_test_preset() {
        assert_eq!(preset_name(" Glass ").unwrap(), "Glass");
        assert_eq!(preset_name("CDX - Glass").unwrap(), "CDX - Glass");
        assert!(preset_name("  ").is_err() && preset_name(&"a".repeat(101)).is_err());
        assert!(is_built(&json!({"name": "AI - Glass"})));
        assert!(is_built(
            &json!({"name": "Glass", "extensions": {RECIPE: {BUILT: true}}})
        ));
        assert!(!is_built(
            &json!({"name": "Glass", "extensions": {RECIPE: {"recipe": {}}}})
        ));
    }

    #[test]
    fn parallel_sections_nest_and_scenes_blend_pan_and_switch_them() {
        let recipe = json!({"name": "Wide", "before": [{"gear": "3:1", "key": "drive"}],
            "paths": {"main": [{"parallel": {"left": {"blocks": [{"gear": "2:1"}], "pan": -1}, "right": {"blocks": [{"gear": "1:1"}, {"gear": "4:1"}], "pan": 1}}, "key": "amps"}]},
            "after": [{"parallel": {"dry": [], "wet": {"blocks": [{"effect": "Echo"}], "level": 0.4}}}],
            "scenes": [{"name": "Both"}, {"name": "One", "off": ["drive"], "blend": {"amps": {"left": 1}}}]});
        let (rig, _, notes) = run(recipe).unwrap();
        assert!(notes[0].contains("size Full"), "{notes:?}");
        let scenes = list(&rig["extensions"]["urn:oxidal:scenes:3"], "scenes");
        let level = |scene: usize, node: &str, port: u64| {
            list(&scenes[scene], "gains")
                .iter()
                .find(|g| g["node"] == node && g["port"] == port)
                .unwrap()["value"]
                .as_f64()
                .unwrap()
        };
        // Hard left and hard right, then the right amp is silent.
        assert_eq!(
            (
                level(0, "scene-p2-return-0", 0),
                level(0, "scene-p2-return-1", 0)
            ),
            (1.0, 0.0)
        );
        assert_eq!(
            (
                level(0, "scene-p2-return-1", 1),
                level(1, "scene-p2-return-1", 1)
            ),
            (1.0, 0.0)
        );
        assert_eq!(
            (
                &scenes[0]["bypass"][0]["value"],
                &scenes[1]["bypass"][0]["value"]
            ),
            (&json!(false), &json!(true))
        );
    }

    #[test]
    fn finds_an_effect_without_its_channel_word() {
        let named = |uri: &str, name: &str| json!({"uri": uri, "name": name});
        let all = [
            named("e#mono", "Oxidal Echo (Mono)"),
            named("e#stereo", "Oxidal Echo (Stereo)"),
            named("t1", "Tape Delay"),
            named("t2", "Tape Echo"),
        ];
        let uri = |wanted: &str| plugin(&all, wanted).map(|p| text(p, "uri").to_owned());
        assert_eq!(uri("oxidal echo").unwrap(), "e#stereo");
        assert_eq!(uri("Oxidal Echo (Mono)").unwrap(), "e#mono");
        assert!(uri("tape").unwrap_err().contains("Tape Delay, Tape Echo"));
        assert!(uri("").is_err());
        assert!(uri("fuzz").unwrap_err().contains("is installed"));
    }
    #[test]
    fn a_level_control_sets_the_level_where_it_stands() {
        let recipe = json!({"name": "A", "after": [{"parallel": {"level": []}, "key": "push"}, {"gear": "2:1"}],
            "scenes": [{"name": "One"}, {"name": "Two", "blend": {"push": {"level": 0.5}}}]});
        let (rig, _, _) = run(recipe.clone()).unwrap();
        let graph = &rig["oxidal"]["graph"];
        let amp = list(graph, "nodes")
            .iter()
            .find(|n| n["kind"] == "tone3000")
            .unwrap();
        let wire = list(graph, "edges")
            .iter()
            .find(|e| e["to"]["node"] == amp["id"])
            .unwrap();
        let plan = &rig["extensions"]["urn:oxidal:scenes:1"];
        let level = |scene: &Value| {
            let gains = list(scene, "gains").iter();
            let mut here = gains.filter(|g| g["node"] == wire["from"]["node"]);
            here.next().unwrap()["value"].as_f64().unwrap()
        };
        let levels: Vec<_> = list(plan, "scenes").iter().map(level).collect();
        assert_eq!(levels, [1.0, 0.5]);
        // The app lists it under its own name.
        assert_eq!(plan["branches"][1]["name"], "push");
        let (captures, plugins) = shelf();
        let shelf = Shelf {
            captures: &captures,
            plugins: &plugins,
            profile: "p".into(),
            interface: Interface::default(),
        };
        assert!(sketch(&recipe, &shelf).starts_with("IN > Level (push) > "));
    }
    #[test]
    fn only_a_level_control_goes_above_the_limit_of_a_path() {
        let with = |lanes: Value, level: f64| {
            run(
                json!({"name": "A", "after": [{"gear": "2:1"}, {"parallel": lanes, "key": "side"}],
                "scenes": [{"name": "One"}, {"name": "Two", "blend": {"side": {"a": level}}}]}),
            )
        };
        assert!(with(json!({"a": []}), 4.0).is_ok());
        assert!(with(json!({"a": []}), 4.1).unwrap_err().contains("0 to 4"));
        for lanes in [
            json!({"a": [{"effect": "Echo"}]}),
            json!({"a": [], "b": []}),
        ] {
            assert!(with(lanes, 1.6).unwrap_err().contains("0 to 1.5"));
        }
        let main = |level: f64, mix: f64| {
            run(
                json!({"name": "A", "paths": {"main": {"blocks": [], "level": level}},
                "after": [{"gear": "2:1"}], "scenes": [{"name": "One", "mix": {"main": mix}}]}),
            )
        };
        let made = main(1.5, 1.5).unwrap().0;
        let plan = &made["extensions"]["urn:oxidal:scenes:1"];
        assert_eq!(plan["branches"][0]["name"], "main");
        assert!(main(1.6, 1.0).unwrap_err().contains("0 to 1.5"));
        assert!(main(1.0, 1.6).unwrap_err().contains("0 to 1.5"));
    }
}
