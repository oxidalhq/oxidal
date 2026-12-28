// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.
//! What Claude or Codex can do. Each tool gives facts or makes one safe change.
//! Nothing here deletes, overwrites, downloads or changes device settings.
use crate::{
    app,
    device::{Device, Setup, add_line, new_id},
    edit, guide, listen, morph, notes,
    recipe::{self, Capture, PREFIX, Shelf},
    songs,
};
use serde_json::{Value, json};
use std::{
    collections::BTreeMap,
    path::Path,
    time::{Duration, Instant},
};

#[derive(Clone, Copy, Debug, PartialEq, PartialOrd)]
pub enum Access {
    Look,
    Create,
    Play,
}
impl Access {
    pub fn from_env() -> Result<Self, String> {
        std::env::var("OXIDAL_ACCESS").map_or(Ok(Self::Create), |name| Self::named(&name))
    }
    pub fn named(name: &str) -> Result<Self, String> {
        match name {
            "look" => Ok(Self::Look),
            "create" => Ok(Self::Create),
            "play" => Ok(Self::Play),
            other => Err(format!("Access is look, create or play, not {other}")),
        }
    }
}

#[derive(Debug, Clone)]
struct Undo {
    session: String,
    target: Value,
    was: f64,
    label: String,
}
#[derive(Debug)]
pub struct Tools {
    setup: Setup,
    device: Option<Device>,
    pub access: Access,
    captures: Option<BTreeMap<String, Capture>>,
    /// Longer text for each capture, by the same ID.
    about: BTreeMap<String, String>,
    plugins: Option<Vec<Value>>,
    undo: Vec<Undo>,
    /// The session and the scene that was last seen playing in it.
    scene: Option<(String, String)>,
    /// Loaded rigs that wait while the player tries edits.
    aside: Vec<Value>,
    /// Sounds that were already played in the background, by their request.
    heard: listen::Heard,
    /// When the lists of captures and effects were read.
    read: Instant,
}

fn text<'v>(v: &'v Value, key: &str) -> &'v str {
    v[key].as_str().unwrap_or("")
}
fn list<'v>(v: &'v Value, key: &str) -> &'v [Value] {
    v[key].as_array().map(Vec::as_slice).unwrap_or(&[])
}
fn short(s: &str, most: usize) -> String {
    let flat = s.split_whitespace().collect::<Vec<_>>().join(" ");
    if flat.chars().count() <= most {
        flat
    } else {
        format!("{}…", flat.chars().take(most).collect::<String>())
    }
}
/// How many of the words appear, so one word that is missing does not hide a match.
fn score(haystack: &str, query: &str) -> usize {
    let hay = haystack.to_lowercase();
    query
        .to_lowercase()
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| w.len() > 1 && hay.contains(w))
        .count()
}
fn limit(args: &Value, usual: usize) -> usize {
    args["limit"]
        .as_u64()
        .map_or(usual, |n| (n as usize).clamp(1, 200))
}
impl Tools {
    pub fn new(access: Access, setup: Setup) -> Self {
        Self {
            setup,
            device: None,
            access,
            captures: None,
            about: BTreeMap::new(),
            plugins: None,
            undo: Vec::new(),
            scene: None,
            aside: Vec::new(),
            heard: listen::Heard::default(),
            read: Instant::now(),
        }
    }
    pub fn taste_file(&self) -> &Path {
        &self.setup.taste
    }
    fn device(&mut self) -> Result<&Device, String> {
        if self.device.is_none() {
            self.device = Some(Device::connect(&self.setup)?);
        }
        self.device.as_ref().ok_or_else(|| "Not connected".into())
    }
    fn load_plugins(&mut self) -> Result<(), String> {
        if self.plugins.is_none() {
            let catalog = self.device()?.get("plugins/lv2?sample_rate=48000")?;
            self.plugins = Some(list(&catalog, "plugins").to_vec());
        }
        Ok(())
    }
    fn load_captures(&mut self) -> Result<(), String> {
        if self.captures.is_some() {
            return Ok(());
        }
        let device = self.device()?;
        let voices = device.get("tone3000/voice")?;
        let files = device.pages("models/local?all=true", "data")?;
        let names = device.model_names();
        let mut captures = BTreeMap::new();
        let mut about = BTreeMap::new();
        let ready = list(&voices, "captures").iter().map(|v| (v, true));
        for (voice, ready) in ready.chain(list(&voices, "downloaded").iter().map(|v| (v, false))) {
            let (tone, model) = (&voice["tone_id"], &voice["model_id"]);
            let id = format!("{tone}:{model}");
            let file = files.iter().find(|f| &f["tone_id"] == tone);
            let own = names
                .iter()
                .find(|n| &n["tone_id"] == tone && &n["model_id"] == model);
            let title = file
                .map(|f| text(f, "title"))
                .filter(|t| !t.is_empty())
                .unwrap_or_else(|| text(&voice["source"]["preset"], "name"))
                .trim()
                .to_owned();
            let name = match own
                .map(|n| text(n, "name").trim())
                .filter(|n| !n.is_empty() && *n != title)
            {
                Some(own) => format!("{title} · {own}"),
                None => title,
            };
            let preset = &voice["source"]["preset"];
            captures.insert(
                id.clone(),
                Capture {
                    name,
                    gear: file.map(|f| text(f, "gear")).unwrap_or("").to_owned(),
                    sha256: if ready {
                        text(preset, "sha256").to_owned()
                    } else {
                        String::new()
                    },
                    bytes: preset["size_bytes"].as_u64().unwrap_or(0),
                    source: voice["source"]["source"].clone(),
                },
            );
            let details = file.map(|f| &f["provider_tone"]).unwrap_or(&Value::Null);
            about.insert(
                id,
                format!(
                    "{} by {}",
                    short(text(details, "description"), 400),
                    text(&details["user"], "username")
                ),
            );
        }
        self.captures = Some(captures);
        self.about = about;
        Ok(())
    }

    pub fn call(&mut self, name: &str, args: &Value) -> Result<Value, String> {
        let needs = LIST
            .iter()
            .find(|t| t.name == name)
            .ok_or_else(|| format!("No tool {name}"))?
            .access;
        if self.access < needs {
            return Err(format!(
                "{name} is off for this connection. The player can allow it with a higher access level."
            ));
        }
        // The player may have installed something since.
        if self.read.elapsed() > Duration::from_secs(300) {
            self.captures = None;
            self.plugins = None;
            self.read = Instant::now();
        }
        // The rig moved on between reading it and sending the change, for example
        // while a preset was starting or a scene was fading. Nothing was done, so try again.
        for _ in 0..4 {
            match self.dispatch(name, args) {
                Err(why)
                    if (why.starts_with("rig_audio_state_conflict")
                        || why.starts_with("Finish the current rig change"))
                        && ["play_scene", "adjust", "undo", "morph", "app"].contains(&name) =>
                {
                    std::thread::sleep(Duration::from_millis(300));
                }
                done => return done,
            }
        }
        self.dispatch(name, args)
    }
    fn dispatch(&mut self, name: &str, args: &Value) -> Result<Value, String> {
        match name {
            "look" => self.look(),
            "find_preset" => self.find_preset(args),
            "read_preset" => self.read_preset(args),
            "find_gear" => self.find_gear(args),
            "build_preset" => {
                let recipe = args["recipe"].clone();
                self.may_play(args)?;
                let saved = self.save(&recipe, args["only_check"] == true, None)?;
                Ok(self.then_play(args, saved))
            }
            "edit_preset" => {
                self.may_play(args)?;
                let saved = self.edit_preset(args)?;
                Ok(self.then_play(args, saved))
            }
            // Many programs offer tools only, not resources.
            "guide" if text(args, "topic") == "taste" => {
                let notes = std::fs::read_to_string(self.taste_file());
                Ok(
                    json!({"topic": "taste", "text": notes.unwrap_or_else(|_| "Nothing yet.".into())}),
                )
            }
            "guide" => guide::read(text(args, "topic"), text(args, "find")),
            "check_preset" => self.check_preset(args),
            "listen" if args["record"].is_string() && self.access < Access::Play => Err(
                "Recording needs Play. The player can record in Oxidal: Library, DI and reamps, Record DI.".into(),
            ),
            "listen"
                if self.access < Access::Create
                    && list(args, "sounds").iter().any(|s| s["keep"] == true) =>
            {
                Err("Keeping a take needs Create. Listening without keep works.".into())
            }
            "listen" => {
                let mut heard = std::mem::take(&mut self.heard);
                let result = self.device().and_then(|d| listen::listen(d, &mut heard, args));
                self.heard = heard;
                result
            }
            "remember_taste" => self.remember(args),
            "find_song" => songs::find(self.device()?, text(args, "query")),
            "add_note" => {
                let revision = revision(args)?;
                self.load_plugins()?;
                self.load_captures()?;
                let saved = self.device()?.get(&format!("presets/rigs/{revision}"))?;
                // The chain only decides how far down the note goes.
                let recipe = self
                    .open_recipe(&revision, &saved["manifest"])
                    .map_or(Value::Null, |(recipe, _)| recipe);
                notes::add(self.device()?, args, &recipe)
            }
            "prepare_song" => songs::prepare(self.device()?, args),
            "archive_preset" => self.archive(args),
            "load_preset" => self.load_preset(args),
            "play_scene" => self.play_scene(args),
            "adjust" => self.adjust(args),
            "undo" => self.undo(),
            "morph" => morph::run(self.device()?, args),
            "save_changes" => self.save_changes(args),
            "app" if app::is_change(args) && self.access < Access::Play => {
                Err("Reading is allowed for this connection, but changes need Play.".into())
            }
            "app" => app::run(self.device()?, args),
            _ => Err(format!("No tool {name}")),
        }
    }

    fn look(&mut self) -> Result<Value, String> {
        let device = self.device()?;
        let rig = device.get("rig-audio")?;
        let control = &rig["control"];
        let playing = text(&rig["configured"], "revision").to_owned();
        let name = device
            .get(&format!("presets/rigs/{playing}"))
            .map(|d| text(&d["manifest"], "name").to_owned())
            .unwrap_or_default();
        let controls: Vec<_> = list(control, "controls").iter().map(|c| json!({
            "id": target_id(&c["target"]), "label": c["label"], "value": c["value"], "from": c["minimum"], "to": c["maximum"],
            "shown": c["display"], "saved": c.get("saved")})).collect();
        Ok(json!({
            "state": rig["phase"], "error": rig["error"], "preset": name, "revision": playing, "unsaved_changes": unsaved(&rig, &Value::Null).is_err(),
            "scene": control["scene"], "scenes": scene_names(control), "morph": control["morph"], "loaded_rigs": list(control, "prepared").len(),
            "protect": device.get("protect")?["on"], "telemetry": brief(&rig["telemetry"]),
            "access": format!("{:?}", self.access).to_lowercase(),
            "access_note": if self.access == Access::Play { "" } else { "The player chooses Look, Create or Play in Oxidal under Settings, AI assistants, when adding a program. To change it, they add the program again there." },
            "controls": controls}))
    }

    fn find_preset(&mut self, args: &Value) -> Result<Value, String> {
        let device = self.device()?;
        let details = device.get("presets/details")?;
        let catalog = device.get("presets/catalog")?;
        // What the player archived is out of sight, here too.
        let hidden: std::collections::BTreeSet<&str> = list(&catalog, "items")
            .iter()
            .filter(|i| i["archived"] == true || i["superseded"] == true)
            .map(|i| text(i, "id"))
            .collect();
        let mut rigs = device.pages("presets/rigs", "presets")?;
        rigs.retain(|r| {
            !hidden.contains(text(r, "revision")) && (args["mine"] != true || r["origin"] == "mine")
        });
        let query = text(args, "query");
        let wanted = |key: &str, held: &Value| {
            args[key].as_str().is_none_or(|w| {
                held.as_array().is_some_and(|h| {
                    h.iter()
                        .any(|v| v.as_str().is_some_and(|v| v.eq_ignore_ascii_case(w)))
                })
            })
        };
        let mut genres: BTreeMap<String, u32> = BTreeMap::new();
        let mut found = Vec::new();
        for rig in &rigs {
            let entry = list(&details, "entries")
                .iter()
                .find(|e| e["entry"]["id"] == rig["revision"]);
            let held = entry.map_or(&Value::Null, |e| &e["details"]);
            let more = &held["metadata"];
            for genre in list(more, "genres").iter().filter_map(Value::as_str) {
                *genres.entry(genre.into()).or_default() += 1;
            }
            if !wanted("genre", &more["genres"]) || !wanted("technique", &more["techniques"]) {
                continue;
            }
            let all = format!(
                "{} {} {} {}",
                text(rig, "name"),
                rig["scenes"],
                held,
                rig["blocks"]
            );
            let points = score(&all, query) + 3 * score(text(rig, "name"), query);
            if !query.is_empty() && points == 0 {
                continue;
            }
            found.push((points, json!({
                "revision": rig["revision"], "name": rig["name"], "mine": rig["origin"] == "mine", "scenes": rig["scenes"], "genres": more["genres"], "era": more["era"],
                "techniques": more["techniques"], "inspiration": short(text(more, "inspiration"), 260),
                "description": short(text(held, "description"), 260)})));
        }
        found.sort_by_key(|(points, _)| std::cmp::Reverse(*points));
        let total = found.len();
        Ok(
            json!({"matches": total, "presets": found.into_iter().take(limit(args, 12)).map(|(_, p)| p).collect::<Vec<_>>(),
            "genres_on_this_device": genres}),
        )
    }

    fn read_preset(&mut self, args: &Value) -> Result<Value, String> {
        let revision = revision(args)?;
        self.load_plugins()?;
        self.load_captures()?;
        let device = self.device()?;
        let saved = device.get(&format!("presets/rigs/{revision}"))?;
        if args["raw"] != true
            && let Ok((recipe, notes)) = self.open_recipe(&revision, &saved["manifest"])
        {
            let chain = recipe::sketch(&recipe, &self.shelf(String::new()));
            let player_notes = notes::read(self.device()?, &revision, &saved["manifest"]);
            return Ok(
                json!({"name": saved["manifest"]["name"], "chain": chain, "recipe": recipe, "notes": notes, "player_notes": player_notes}),
            );
        }
        let device = self.device()?;
        let captures = device
            .get(&format!("presets/rigs/{revision}/blocks"))
            .unwrap_or(Value::Null);
        let manifest = &saved["manifest"];
        let host = &manifest["oxidal"];
        let labels = &manifest["extensions"]["urn:oxidal:authoring"]["labels"];
        let blocks: Vec<_> = list(&host["graph"], "nodes").iter().filter(|n| ["tone3000", "lv2"].contains(&text(n, "kind"))).map(|n| {
            let id = text(n, "id");
            let effect = list(host, "lv2").iter().find(|l| l["id"] == n["instance"]);
            let file = list(&manifest["tone3000"], "instances").iter().find(|i| i["id"] == n["instance"])
                .and_then(|i| list(manifest, "resources").iter().find(|r| r["id"] == i["preset"])).map(|r| text(r, "sha256"));
            json!({"id": id, "name": labels[id], "bypassed": n["bypassed"], "effect": effect.map(|e| &e["pluginUri"]),
                "settings": effect.map(|e| &e["controls"]), "captures": file.map(|f| &captures[f])})
        }).collect();
        let scenes = manifest["extensions"]
            .as_object()
            .into_iter()
            .flatten()
            .find(|(key, _)| key.starts_with("urn:oxidal:scenes:"))
            .map(|(_, v)| list(v, "scenes").to_vec())
            .unwrap_or_default();
        let wires: Vec<_> = list(&host["graph"], "edges")
            .iter()
            .map(|e| format!("{} > {}", text(&e["from"], "node"), text(&e["to"], "node")))
            .collect();
        let mut wires = wires;
        wires.dedup();
        Ok(json!({"name": manifest["name"], "blocks": blocks, "scenes": scenes, "wires": wires}))
    }

    fn find_gear(&mut self, args: &Value) -> Result<Value, String> {
        let (kind, query) = (text(args, "kind"), text(args, "query"));
        let most = limit(args, 20);
        // Two words for one thing: an amp captured with its cabinet.
        let kind = if kind == "full-rig" { "amp-cab" } else { kind };
        const KINDS: [&str; 7] = ["", "amp", "amp-cab", "pedal", "cab", "space", "effect"];
        if !KINDS.contains(&kind) {
            return Err(format!(
                "No kind is called \"{kind}\". Use {}, or leave it out.",
                KINDS[1..].join(", ")
            ));
        }
        if kind == "effect" {
            self.load_plugins()?;
            let mut found: Vec<_> = self
                .plugins
                .iter()
                .flatten()
                .filter_map(|p| {
                    let all = format!(
                        "{} {} {} {}",
                        text(p, "name"),
                        text(p, "category"),
                        text(p, "author"),
                        text(p, "comment")
                    );
                    // The name and type say more than a mention in the description.
                    let points = score(&all, query)
                        + 3 * score(
                            &format!("{} {}", text(p, "name"), text(p, "category")),
                            query,
                        );
                    if (!query.is_empty() && points == 0) || recipe::plugin_problem(p).is_some() {
                        return None;
                    }
                    Some((points, p))
                })
                .collect();
            found.sort_by_key(|(points, p)| {
                (
                    std::cmp::Reverse(*points),
                    !text(p, "uri").starts_with("urn:oxidal:"),
                    text(p, "uri").ends_with("#mono"),
                )
            });
            let total = found.len();
            let full = args["controls"] != false && most <= 20;
            return Ok(
                json!({"matches": total, "effects": found.into_iter().take(most).map(|(_, p)| {
                let controls: Vec<_> = list(p, "ports").iter().filter(|c| full && c["control"] == true && c["input"] == true).map(|c| {
                    let choices: Vec<_> = list(c, "scale_points").iter().map(|s| s["label"].clone()).collect();
                    let mut entry = json!({"symbol": c["symbol"], "name": c["name"], "from": c["minimum"], "to": c["maximum"], "usual": c["default"]});
                    if !c["unit"].is_null() { entry["unit"] = c["unit"].clone(); }
                    if !choices.is_empty() { entry["choices"] = json!(choices); }
                    entry
                }).collect();
                json!({"effect": p["uri"], "name": p["name"], "type": p["category"], "maker": p["author"], "about": short(text(p, "comment"), 200), "in_oxidal_presets": guide::EFFECTS[text(p, "uri")], "controls": controls})
            }).collect::<Vec<_>>()}),
            );
        }
        self.load_captures()?;
        let mut found: Vec<_> = self.captures.iter().flatten().filter_map(|(id, c)| {
            if id.starts_with("rig:") || !kind.is_empty() && c.gear.replace("full-rig", "amp-cab") != kind { return None; }
            let about = self.about.get(id).map_or("", String::as_str);
            // The title says more about the sound than a long description.
            let known = &guide::CAPTURES[id];
            let points = 3 * score(&c.name, query) + 2 * score(text(known, "character"), query) + score(about, query);
            if !query.is_empty() && points == 0 { return None; }
            Some((points, json!({"gear": id, "name": c.name, "type": c.gear, "cabinet": match c.gear.as_str() {
                "amp" => "needs one after it", "amp-cab" | "full-rig" => "included, do not add one", "cab" => "this is one", _ => "" },
                "sound": known["character"], "gain": known["gain"], "used_in_presets": known["presets"], "about": short(about, 160)})))
        }).collect();
        found.sort_by_key(|(points, _)| std::cmp::Reverse(*points));
        let total = found.len();
        let mut answer = json!({"matches": total, "gear": found.into_iter().take(most).map(|(_, g)| g).collect::<Vec<_>>()});
        // A search for a rotary or a delay must not read as "nothing here"
        // because the match is an effect and not a capture.
        if kind.is_empty() && !query.is_empty() {
            self.load_plugins()?;
            let mut effects: Vec<_> = self
                .plugins
                .iter()
                .flatten()
                .filter(|p| recipe::plugin_problem(p).is_none())
                .map(|p| {
                    let named = format!("{} {}", text(p, "name"), text(p, "category"));
                    (score(&named, query), p)
                })
                .filter(|(points, _)| *points > 0)
                .collect();
            effects.sort_by_key(|(points, p)| {
                (
                    std::cmp::Reverse(*points),
                    !text(p, "uri").starts_with("urn:oxidal:"),
                )
            });
            effects.truncate(8);
            answer["effects"] = effects
                .iter()
                .map(|(_, p)| json!({"effect": p["uri"], "name": p["name"], "type": p["category"]}))
                .collect();
            answer["effects_note"] =
                json!("Use kind \"effect\" for more effects and their controls.");
        }
        Ok(answer)
    }

    /// Opens any preset as a recipe, changes it and saves the result. A preset
    /// in Mine gets a new version; any other is copied to Mine first.
    fn edit_preset(&mut self, args: &Value) -> Result<Value, String> {
        let revision = revision(args)?;
        let saved = self.device()?.get(&format!("presets/rigs/{revision}"))?;
        let manifest = &saved["manifest"];
        let (mut recipe, lost) = self.open_recipe(&revision, manifest)?;
        edit::patch(&mut recipe, list(args, "changes"))?;
        let mine = edit::is_mine(manifest);
        // Saving over a preset must not lose a setting of the player's.
        let in_place = mine && lost.is_empty() && args["as_copy"] != true;
        if in_place {
            recipe["replaces"] = json!(revision);
        } else {
            self.without_ids(&mut recipe);
        }
        if let Some(name) = args["name"].as_str() {
            recipe["name"] = json!(name);
        }
        let only_check = args["only_check"] == true;
        let mut result = self.save(
            &recipe,
            only_check,
            (!in_place).then_some(revision.as_str()),
        )?;
        if let Some(notes) = result["notes"].as_array_mut() {
            if mine && !lost.is_empty() {
                notes.push(json!("This became a copy, because saving over the original would lose what is named below."));
            }
            notes.extend(lost.into_iter().map(Value::from));
        }
        if let Some(recipe) = recipe.as_object_mut() {
            recipe.remove("replaces");
        }
        result["recipe"] = recipe;
        result["changed"] = json!(if in_place {
            "The player's own preset. The version before is kept."
        } else {
            "A new copy in Mine. The original is unchanged."
        });
        result["before"] = json!(revision);
        Ok(result)
    }
    /// A copy is a preset of its own, with IDs of its own.
    fn without_ids(&self, recipe: &mut Value) {
        fn clear(value: &mut Value) {
            match value {
                Value::Array(all) => all.iter_mut().for_each(clear),
                Value::Object(all) => {
                    if all.contains_key("gear") || all.contains_key("effect") {
                        all.remove("id");
                    } else {
                        all.values_mut().for_each(clear);
                    }
                }
                _ => {}
            }
        }
        clear(recipe);
    }
    /// The version of a preset that the Library shows now.
    fn current(&mut self, id: &str) -> Result<Option<String>, String> {
        let rows = self.device()?.pages("presets/rigs", "presets")?;
        Ok(rows
            .iter()
            .find(|r| r["id"] == id)
            .map(|r| text(r, "revision").to_owned()))
    }
    /// Presets hold captures that are not in the Library. They get an ID of
    /// their own, `rig:<revision>:<file>`, so that a copy can use them too.
    fn adopt(&mut self, revision: &str, manifest: &Value) -> Result<(), String> {
        let known = |c: &BTreeMap<String, Capture>, sha: &str| c.values().any(|k| k.sha256 == sha);
        let new: Vec<_> = list(manifest, "resources")
            .iter()
            .filter(|f| f["kind"] == "tone3000-preset")
            .filter(|f| {
                !self
                    .captures
                    .as_ref()
                    .is_some_and(|c| known(c, text(f, "sha256")))
            })
            .cloned()
            .collect();
        if new.is_empty() {
            return Ok(());
        }
        let parts = self
            .device()?
            .get(&format!("presets/rigs/{revision}/blocks"))?;
        for file in new {
            let id = text(&file, "id");
            // The blocks are listed by capture file.
            let inside = parts
                .as_object()
                .into_iter()
                .flatten()
                .find(|(k, _)| *k == text(&file, "sha256") || *k == id)
                .map(|(_, v)| v.as_array().cloned().unwrap_or_default())
                .unwrap_or_default();
            let has = |g: &str| inside.iter().any(|b| b["gear"] == g);
            let model = inside.iter().any(|b| b["kind"] == "nam");
            let gear = if !model && !inside.is_empty() {
                if has("cab") { "cab" } else { "space" }
            } else if has("amp-cab") || has("full-rig") || has("amp") && has("cab") {
                "amp-cab"
            } else if has("amp") {
                "amp"
            } else if has("pedal") {
                "pedal"
            } else {
                ""
            };
            let name = inside
                .iter()
                .map(|b| text(b, "title"))
                .collect::<Vec<_>>()
                .join(" + ");
            if let Some(all) = self.captures.as_mut() {
                all.insert(
                    format!("rig:{revision}:{id}"),
                    Capture {
                        name: if name.is_empty() {
                            "Capture from a preset".into()
                        } else {
                            short(&name, 160)
                        },
                        gear: gear.into(),
                        sha256: text(&file, "sha256").into(),
                        bytes: file["bytes"].as_u64().unwrap_or(0),
                        source: json!({"kind": "bundle", "revision": revision, "resource": id}),
                    },
                );
            }
        }
        Ok(())
    }
    /// Finds the captures that a recipe takes from presets.
    fn adopt_used(&mut self, recipe: &Value) -> Result<(), String> {
        let used: std::collections::BTreeSet<String> = recipe::blocks(recipe)
            .iter()
            .filter_map(|b| b["gear"].as_str())
            .filter(|id| !self.captures.as_ref().is_some_and(|c| c.contains_key(*id)))
            .filter_map(|id| id.strip_prefix("rig:")?.split(':').next())
            .filter(|r| r.len() == 64 && r.bytes().all(|b| b.is_ascii_hexdigit()))
            .map(str::to_owned)
            .collect();
        for revision in used {
            let saved = self.device()?.get(&format!("presets/rigs/{revision}"))?;
            let manifest = &saved["manifest"];
            // Listed under this preset even when another one has the same file.
            self.adopt(&revision, manifest)?;
            if let Some(all) = self.captures.as_mut() {
                for file in list(manifest, "resources") {
                    let same = all
                        .values()
                        .find(|c| c.sha256 == text(file, "sha256"))
                        .cloned();
                    if let Some(same) = same {
                        all.entry(format!("rig:{revision}:{}", text(file, "id")))
                            .or_insert(same);
                    }
                }
            }
        }
        Ok(())
    }
    fn open_recipe(
        &mut self,
        revision: &str,
        manifest: &Value,
    ) -> Result<(Value, Vec<String>), String> {
        self.load_plugins()?;
        self.load_captures()?;
        self.adopt(revision, manifest)?;
        self.adopt_used(&manifest["extensions"][recipe::RECIPE]["recipe"])?;
        edit::open(manifest, &self.shelf(String::new()))
    }
    fn shelf(&self, profile: String) -> Shelf<'_> {
        static EMPTY: BTreeMap<String, Capture> = BTreeMap::new();
        Shelf {
            captures: self.captures.as_ref().unwrap_or(&EMPTY),
            plugins: self.plugins.as_deref().unwrap_or(&[]),
            profile,
        }
    }
    fn save(
        &mut self,
        recipe: &Value,
        only_check: bool,
        copied: Option<&str>,
    ) -> Result<Value, String> {
        self.load_plugins()?;
        self.load_captures()?;
        self.adopt_used(recipe)?;
        let used: Vec<String> = recipe::blocks(recipe)
            .iter()
            .filter_map(|b| b["gear"].as_str().map(str::to_owned))
            .collect();
        // A capture that is on the device but was never a block becomes one.
        for id in used {
            let waiting = self
                .captures
                .as_ref()
                .and_then(|c| c.get(&id))
                .filter(|c| c.sha256.is_empty())
                .map(|c| c.name.clone());
            let Some(name) = waiting else { continue };
            let numbers: Vec<u64> = id.split(':').filter_map(|n| n.parse().ok()).collect();
            let [tone, model] = numbers[..] else { continue };
            let made = self.device()?.post("tone3000/voice", &json!({"tone_id": tone, "model_id": model, "name": name.chars().take(80).collect::<String>()}))?;
            let source = &made["capture"]["source"];
            if let Some(capture) = self.captures.as_mut().and_then(|c| c.get_mut(&id)) {
                capture.sha256 = text(&source["preset"], "sha256").into();
                capture.bytes = source["preset"]["size_bytes"].as_u64().unwrap_or(0);
                capture.source = source["source"].clone();
            }
        }
        let old = match recipe["replaces"].as_str() {
            Some(old) => {
                let manifest = self.own_preset(old)?;
                // An older version was given: carry on from the newest one.
                let now = self.current(text(&manifest, "id"))?;
                Some((now.unwrap_or_else(|| old.to_owned()), manifest))
            }
            None => None,
        };
        let profile = text(&self.device()?.get("presets/rigs")?, "native_profile").to_owned();
        let shelf = self.shelf(profile);
        let id = match &old {
            Some((_, manifest)) => text(manifest, "id").to_owned(),
            None => new_id()?,
        };
        let (mut request, lifts, mut notes) = recipe::build(recipe, &shelf, &id)?;
        let chain = recipe::sketch(recipe, &shelf);
        // The player's own preset keeps its name.
        if let Some((_, manifest)) = &old
            && !text(manifest, "name").starts_with(PREFIX)
        {
            let mut new: Value = serde_json::from_str(text(&request, "manifest_json"))
                .map_err(|why| why.to_string())?;
            new["name"] = manifest["name"].clone();
            request["manifest_json"] = json!(new.to_string());
        }
        // Oxidal then keeps the place in set lists, the foot switches and the
        // version before, and refuses when another screen saved in between.
        if let Some(from) = old.as_ref().map(|(old, _)| old.as_str()).or(copied) {
            request["source"] = json!({"kind": "rig", "id": from});
        }
        if only_check {
            return Ok(json!({"valid": true, "saved": false, "chain": chain, "notes": notes}));
        }
        let device = self.device()?;
        // Paths that a scene does not play can sleep, which saves processing.
        // Oxidal cannot yet measure scenes whose paths start asleep, so only
        // presets that need the saving use it.
        let captures = recipe::blocks(recipe)
            .iter()
            .filter(|b| b["gear"].is_string())
            .count();
        let sleeps = captures > 10 && recipe["paths"].as_object().is_some_and(|p| p.len() > 1);
        request["prepare_sleep_branches"] = json!(sleeps);
        if sleeps {
            notes.push(format!("{captures} captures, so unused paths sleep to save processing. check_preset can then only measure the first scene."));
        }
        let saved = match device.post("presets/rigs", &request) {
            Ok(saved) => saved,
            Err(why) if sleeps => {
                request["prepare_sleep_branches"] = json!(false);
                let saved = device.post("presets/rigs", &request)?;
                notes.push(format!("Unused paths stay awake: {why}"));
                saved
            }
            Err(why) => return Err(why),
        };
        let revision = text(&saved, "revision").to_owned();
        if old.is_none()
            && let Err(why) = leave_out_of_set(device, &revision)
        {
            notes.push(format!("It is in the set list: {why}"));
        }
        for (key, db) in lifts {
            if let Err(why) = device.post("boosts", &json!({"key": key, "boost_db": db})) {
                notes.push(format!("A scene's level_db was not saved: {why}"));
            }
        }
        // Without words of its own, a preset keeps those of its source.
        if !text(recipe, "why").is_empty() {
            let details = device.get("presets/details")?;
            if let Err(why) = device.post(
                "presets/details",
                &json!({"expected_revision": details["revision"], "entry_kind": "rig", "id": revision,
                "description": short(text(recipe, "why"), 600), "categories": list(recipe, "genres")}),
            ) {
                notes.push(format!("Saved without its description: {why}"));
            }
        }
        Ok(
            json!({"saved": true, "revision": revision, "name": saved["manifest"]["name"], "chain": chain, "notes": notes,
            "next": "Use check_preset. Measuring also makes the scenes equally loud, apart from their level_db."}),
        )
    }

    /// Only presets that this program made can be replaced or archived.
    fn own_preset(&mut self, revision: &str) -> Result<Value, String> {
        let saved = self.device()?.get(&format!("presets/rigs/{revision}"))?;
        let manifest = saved["manifest"].clone();
        if !edit::is_mine(&manifest) {
            return Err(format!(
                "{} is not the player's own preset, so it never changes. Use edit_preset, which copies it to Mine.",
                text(&manifest, "name")
            ));
        }
        Ok(manifest)
    }
    fn set_hidden(&mut self, revision: &str) -> Result<(), String> {
        let device = self.device()?;
        let catalog = device.get("presets/catalog")?;
        device.post("presets/catalog", &json!({"expected_revision": catalog["revision"], "entry_kind": "rig", "id": revision,
            "action": {"kind": "visibility", "archived": true}})).map(|_| ())
    }
    fn archive(&mut self, args: &Value) -> Result<Value, String> {
        let revision = revision(args)?;
        let manifest = self.own_preset(&revision)?;
        if !text(&manifest, "name").starts_with(PREFIX) {
            return Err(format!(
                "Only presets named \"{PREFIX}…\" can be archived here. The player can archive others in Oxidal."
            ));
        }
        if self.device()?.get("rig-audio")?["configured"]["revision"] == revision.as_str() {
            return Err("That preset is playing. Load another one first.".into());
        }
        self.set_hidden(&revision)?;
        Ok(
            json!({"archived": manifest["name"], "note": "It is not deleted. The player can bring it back from the Library archive."}),
        )
    }

    /// Measuring takes about half a minute for each scene, so this answers
    /// before a client gives up and carries on when it is called again.
    fn check_preset(&mut self, args: &Value) -> Result<Value, String> {
        let revision = revision(args)?;
        let device = self.device()?;
        let saved = device.get(&format!("presets/rigs/{revision}"))?;
        let manifest = &saved["manifest"];
        let id = text(manifest, "id");
        let names: BTreeMap<String, String> = manifest["extensions"]
            .as_object()
            .into_iter()
            .flatten()
            .filter(|(key, _)| key.starts_with("urn:oxidal:scenes:"))
            .flat_map(|(_, v)| list(v, "scenes"))
            .map(|s| {
                (
                    format!("scenes:{id}#{}", text(s, "id")),
                    text(s, "name").to_owned(),
                )
            })
            .collect();
        let measured = |state: &Value| -> Vec<Value> {
            list(state, "entries")
                .iter()
                .filter(|e| e["verified_rig"]["revision"] == revision.as_str())
                .filter_map(|e| {
                    let name = names.get(text(e, "key"))?;
                    let lufs = (e["lufs"].as_f64()? * 10.0).round() / 10.0;
                    Some(json!({"scene": name, "lufs": lufs, "correction_db": e["offset_db"]}))
                })
                .collect()
        };
        let mut state = device.get("calibration")?;
        let ours = |state: &Value| {
            state["progress"]["running"] == true
                && text(&state["progress"], "current").starts_with(text(manifest, "name"))
        };
        // Several presets can wait their turn. The whole call stays well under
        // the minute after which some programs give up.
        let start = Instant::now();
        while state["progress"]["running"] == true && !ours(&state) {
            if start.elapsed() > Duration::from_secs(30) {
                return Ok(json!({"name": manifest["name"], "finished": false,
                    "next": "Oxidal is measuring another preset first. It also measures new presets by itself when it is free, so nothing is wrong. Do other work and call check_preset again, or tell the player that the scenes will be evened out a little later."}));
            }
            std::thread::sleep(Duration::from_millis(700));
            state = device.get("calibration")?;
        }
        if !ours(&state) && (names.is_empty() || measured(&state).len() < names.len()) {
            device.post(
                "calibration",
                &json!({"action": {"run_preset": {"kind": "rig", "id": revision}}}),
            )?;
            state = device.get("calibration")?;
        }
        while state["progress"]["running"] == true && start.elapsed() < Duration::from_secs(40) {
            std::thread::sleep(Duration::from_millis(700));
            state = device.get("calibration")?;
        }
        let running = state["progress"]["running"] == true;
        let scenes = measured(&state);
        // A run for an earlier version of the same preset can end first.
        let finished = !running
            && (scenes.len() >= names.len() || !list(&state["progress"], "failed").is_empty());
        let nodes = list(&manifest["oxidal"]["graph"], "nodes");
        let count = |kind: &str| nodes.iter().filter(|n| text(n, "kind") == kind).count();
        Ok(json!({
            "name": manifest["name"],
            "finished": finished,
            "next": if !finished { "Still measuring. Call check_preset again." } else { "" },
            "scenes": scenes,
            "failed": state["progress"]["failed"],
            "error": state["progress"]["error"],
            "target_lufs": state["target_lufs"],
            "captures": count("tone3000"),
            "effects": count("lv2"),
            "cpu": "Not measured. Oxidal can only time a preset that is playing, so look at the telemetry after load_preset."
        }))
    }

    fn remember(&mut self, args: &Value) -> Result<Value, String> {
        let note = short(text(args, "note"), 300);
        if note.is_empty() {
            return Err("Say what the player liked or disliked.".into());
        }
        add_line(self.taste_file(), &format!("- {note}")).map_err(|e| e.to_string())?;
        Ok(json!({"remembered": note}))
    }

    /// Plays a saved preset. If it cannot start, the rig from before comes back.
    /// Refuses before anything is saved, so that a refusal leaves no preset behind.
    fn may_play(&mut self, args: &Value) -> Result<(), String> {
        if args["play"] != true {
            return Ok(());
        }
        if self.access < Access::Play {
            return Err("play is off for this connection. Save without it, and the player can open the preset from Mine.".into());
        }
        let rig = self.device()?.get("rig-audio")?;
        unsaved(&rig, args)
    }
    /// The preset is saved by now, so a failure to play it is only reported.
    fn then_play(&mut self, args: &Value, mut saved: Value) -> Value {
        if args["play"] == true && saved["saved"] == true {
            let load = json!({"revision": saved["revision"], "discard_unsaved": args["discard_unsaved"], "quick": true});
            saved["playing"] = match self.load_preset(&load) {
                Ok(playing) => playing,
                Err(why) => json!({"failed": why}),
            };
        }
        saved
    }

    fn load_preset(&mut self, args: &Value) -> Result<Value, String> {
        let revision = revision(args)?;
        let quick = args["quick"] == true;
        let mut aside = std::mem::take(&mut self.aside);
        let device = self.device()?;
        let manifest = device.get(&format!("presets/rigs/{revision}"))?["manifest"].clone();
        let name = manifest["name"].clone();
        let rig = device.get("rig-audio")?;
        let before = rig["configured"].clone();
        // Rigs that were loaded since then are the player's newer choice.
        if !list(&before, "prepared").is_empty() {
            aside.clear();
        }
        let same = before["revision"] == revision.as_str();
        if same && rig["phase"] == "running" && (quick || aside.is_empty()) {
            self.aside = aside;
            return Ok(json!({"playing": name, "note": "It was already playing."}));
        }
        if let Err(why) = unsaved(&rig, args) {
            self.aside = aside;
            return Err(why);
        }
        // A new version takes the place of the one that is playing, on the same scene.
        let newer = device
            .get(&format!("presets/rigs/{}", text(&before, "revision")))
            .is_ok_and(|old| old["manifest"]["id"] == manifest["id"]);
        let scene = list(&rig["control"]["scenes"], "scenes")
            .iter()
            .find(|s| newer && s["id"] == rig["control"]["scene"])
            .map(|s| text(s, "name").to_owned());
        if !before["stream"].is_object() {
            return Err("Choose the input and output in Settings → Audio first.".into());
        }
        if list(&rig["control"], "prepared")
            .iter()
            .any(|p| p["revision"] == revision.as_str() && p["error"].is_null())
            && rig["phase"] == "running"
        {
            let control = &rig["control"];
            let rate = before["stream"]["input"]["sample_rate"]
                .as_u64()
                .unwrap_or(48000);
            device.post("rig-audio", &json!({"session": rig["session"], "expected_revision": rig["revision"], "action": {"kind": "switch", "command": {
                "session": control["session"], "expected_revision": control["revision"], "revision": revision, "fade_frames": rate / 100}}}))?;
            return Ok(json!({"playing": name, "switched": "without a gap"}));
        }
        // The other loaded rigs stay loaded, and the one that was playing joins them.
        let mut settings = before.clone();
        let mut others = list(&before, "prepared").to_vec();
        let mut place = before["active_position"].as_u64().unwrap_or(0) as usize;
        let returning = aside.iter().any(|p| p["revision"] == revision.as_str());
        if !aside.is_empty() {
            place = aside
                .iter()
                .position(|p| p["revision"] == revision.as_str())
                .unwrap_or(aside.len());
            others = aside;
        }
        others.retain(|p| p["revision"] != revision.as_str());
        place = place.min(others.len());
        if !newer && !same {
            let was = json!({"revision": before["revision"], "recall": before["recall"]});
            if returning {
                // Back in its own place, with the tried preset after the rest.
                others.push(was);
            } else {
                others.insert(place, was);
                place = others.len();
            }
        }
        settings["revision"] = json!(revision);
        settings["recall"] = Value::Null;
        // One rig starts in about a second and a full set can take half a
        // minute, so the others wait while the player tries a sound.
        settings["active_position"] = json!(if quick { 0 } else { place });
        settings["prepared"] = if quick { json!([]) } else { json!(others) };
        let stopped = device.post("rig-audio", &json!({"session": rig["session"], "expected_revision": rig["revision"], "action": {"kind": "stop"}}))?;
        let started = start(device, &stopped, &settings);
        match started {
            Ok(state) => {
                let mut result = json!({"playing": name, "scene": state["control"]["scene"], "scenes": scene_names(&state["control"]),
                    "loaded_rigs": list(&state["control"], "prepared").len(), "telemetry": brief(&state["telemetry"])});
                // The edit may have removed or renamed the scene: then the first one plays.
                if let Some(scene) = scene
                    && self.play_scene(&json!({"scene": scene})).is_ok()
                {
                    result["scene"] = json!(scene);
                }
                if quick && !others.is_empty() {
                    result["set_aside"] = json!(format!(
                        "{} other loaded rigs wait, so that edits are heard quickly. When the player is done, load the preset they want without quick to bring them back. That can take half a minute of silence, so ask first.",
                        others.len()
                    ));
                    self.aside = others;
                }
                Ok(result)
            }
            Err(why) => {
                let now = device.get("rig-audio")?;
                let back = start(device, &now, &before);
                if list(&before, "prepared").is_empty() {
                    self.aside = others;
                }
                Err(format!(
                    "{} did not start: {why}. {}",
                    name.as_str().unwrap_or("It"),
                    match back {
                        Ok(_) => "The earlier preset is playing again.".to_owned(),
                        Err(why) => format!(
                            "The earlier preset did not come back either: {why}. Press Start in Oxidal."
                        ),
                    }
                ))
            }
        }
    }

    fn play_scene(&mut self, args: &Value) -> Result<Value, String> {
        let wanted = text(args, "scene");
        let device = self.device()?;
        let rig = device.get("rig-audio")?;
        let control = &rig["control"];
        let scene = list(&control["scenes"], "scenes")
            .iter()
            .find(|s| text(s, "name").eq_ignore_ascii_case(wanted) || text(s, "id") == wanted)
            .ok_or_else(|| format!("The playing preset has no scene \"{wanted}\""))?
            .clone();
        device.post("rig-audio", &json!({"session": rig["session"], "expected_revision": rig["revision"], "action": {"kind": "scene", "command": {
            "session": control["session"], "expected_revision": control["revision"], "scene": scene["id"]}}}))?;
        let lost = unsaved(&rig, &Value::Null).is_err();
        self.scene = Some((text(control, "session").into(), text(&scene, "id").into()));
        Ok(json!({"scene": scene["name"], "note": if lost {
            "There were unsaved knob changes. Those that this scene sets are back at its saved values, and the others stay as they were turned. Tell the player."
        } else { "" }}))
    }

    fn set(&mut self, target: &Value, value: f64) -> Result<Value, String> {
        let device = self.device()?;
        let rig = device.get("rig-audio")?;
        let control = &rig["control"];
        device.post("rig-audio", &json!({"session": rig["session"], "expected_revision": rig["revision"], "action": {"kind": "control", "command": {
            "session": control["session"], "expected_revision": control["revision"], "target": target, "value": value}}}))
    }
    fn adjust(&mut self, args: &Value) -> Result<Value, String> {
        let wanted = text(args, "control").to_owned();
        let rig = self.device()?.get("rig-audio")?;
        if let Some(scene) = rig["control"]["scene"].as_str() {
            self.scene = Some((text(&rig["control"], "session").into(), scene.into()));
        }
        let held = list(&rig["control"], "controls")
            .iter()
            .find(|c| target_id(&c["target"]) == wanted)
            .ok_or("No control has that ID. Use look for the list.")?
            .clone();
        let session = text(&rig["control"], "session");
        self.undo.retain(|u| u.session == session);
        let was = held["value"].as_f64().ok_or("That control has no value")?;
        let value = match (args["value"].as_f64(), args["change"].as_f64()) {
            (Some(v), None) => v,
            (None, Some(by)) => was + by,
            _ => return Err("Send either value or change.".into()),
        };
        let (low, high) = (
            held["minimum"].as_f64().unwrap_or(f64::MIN),
            held["maximum"].as_f64().unwrap_or(f64::MAX),
        );
        if !(low..=high).contains(&value) {
            return Err(format!(
                "{} goes from {low} to {high}. It is {was} now.",
                text(&held, "label")
            ));
        }
        let after = self.set(&held["target"], value)?;
        let now = list(&after["control"], "controls")
            .iter()
            .find(|c| c["target"] == held["target"])
            .cloned()
            .unwrap_or(Value::Null);
        self.undo.push(Undo {
            session: text(&rig["control"], "session").into(),
            target: held["target"].clone(),
            was,
            label: text(&held, "label").into(),
        });
        Ok(
            json!({"control": held["label"], "was": was, "was_shown": held["display"], "now": now["value"], "now_shown": now["display"],
            "note": "Playing now, not saved. undo puts it back."}),
        )
    }
    /// Keeps what plays now, as the app's Save does.
    fn save_changes(&mut self, args: &Value) -> Result<Value, String> {
        let seen = self.scene.clone();
        let device = self.device()?;
        let rig = device.get("rig-audio")?;
        let control = &rig["control"];
        let source = text(control, "source_revision").to_owned();
        if source.is_empty() {
            return Err("Nothing is playing. Load a preset first.".into());
        }
        if control["morph"]["position"].as_f64().unwrap_or(0.0) != 0.0 {
            return Err("Morph is between two scenes. Move it to base first, because a save keeps the base scene's settings.".into());
        }
        // Saved before in this session: the rig still plays from the version it
        // started with, and the Library holds the newer one.
        let last = &rig["save"];
        let latest = match last["saved_revision"].as_str() {
            Some(saved)
                if last["replaces"].is_string() && last["source_session"] == control["session"] =>
            {
                saved
            }
            _ => source.as_str(),
        };
        let manifest = device.get(&format!("presets/rigs/{latest}"))?["manifest"].clone();
        let copy = !edit::is_mine(&manifest) || args["copy"] == true;
        let name = args["name"]
            .as_str()
            .unwrap_or(text(&manifest, "name"))
            .to_owned();
        if copy && name == text(&manifest, "name") {
            return Err("This makes a new preset in Mine, so send a new name for it.".into());
        }
        let action = if copy {
            json!({"kind": "save", "name": name})
        } else {
            let view = device.get(&format!("presets/catalog/rig/{latest}/versions"))?;
            let family = &view["preset"];
            let version = list(family, "versions")
                .iter()
                .filter(|v| v["content"] == latest)
                .max_by_key(|v| v["id"] == family["default_version"])
                .ok_or("This preset was changed somewhere else since it was loaded. Load it again, or send copy and a new name.")?;
            json!({"kind": "save_version", "name": name, "target": {
                "first": text(family, "logical_id").trim_start_matches("rig:"), "version": version["id"],
                "expected_content": version["content"], "expected_revision": view["catalog_revision"], "request_id": crate::device::new_id()?}})
        };
        let mut after = device.post("rig-audio", &json!({"session": rig["session"], "expected_revision": rig["revision"], "action": action}))?;
        // The device saves in the background while the sound goes on.
        for _ in 0..60 {
            if after["save"]["running"] != true {
                break;
            }
            std::thread::sleep(Duration::from_millis(250));
            after = device.get("rig-audio")?;
        }
        let save = &after["save"];
        if let Some(why) = save["error"].as_str() {
            return Err(format!("Not saved: {why}"));
        }
        if save["running"] == true || !save["saved_revision"].is_string() {
            return Err(
                "The save has not finished. Look for the preset in a moment before saving again."
                    .into(),
            );
        }
        let revision = text(save, "saved_revision").to_owned();
        let mut result =
            json!({"saved": true, "name": name, "revision": revision, "new_preset": copy});
        if copy && let Err(why) = leave_out_of_set(device, &revision) {
            result["set_list"] = json!(format!("It is in the set list: {why}"));
        }
        // A scene brings its own values back whenever it is pressed, so what
        // was turned while it played belongs in that scene.
        let mut manifest = device.get(&format!("presets/rigs/{revision}"))?["manifest"].clone();
        // Turning a knob makes the device forget the scene, so take the one that
        // was named, the last one that was seen, or the closest match.
        let scenes = list(&control["scenes"], "scenes");
        let scene = match args["scene"].as_str() {
            Some(wanted) => scenes
                .iter()
                .find(|s| text(s, "name").eq_ignore_ascii_case(wanted) || s["id"] == wanted)
                .map(|s| text(s, "id").to_owned())
                .unwrap_or_default(),
            None => control["scene"]
                .as_str()
                .map(str::to_owned)
                .or_else(|| {
                    seen.filter(|(held, _)| held == text(control, "session"))
                        .map(|(_, scene)| scene)
                })
                .or_else(|| closest(&manifest, list(control, "controls")))
                .unwrap_or_default(),
        };
        if scene.is_empty() && !scenes.is_empty() {
            result["note"] = json!(
                "The change was not put into a scene, because it is unclear which one was playing. Pressing a scene brings its own values back. Ask the player and send scene to keep it there."
            );
        }
        let turned = into_scene(&mut manifest, &scene, list(control, "controls"));
        // Every capture stays the file that was just saved.
        let files: serde_json::Map<_, _> = list(&manifest, "resources")
            .iter()
            .map(|r| {
                let id = text(r, "id").to_owned();
                let from = json!({"kind": "bundle", "revision": revision, "resource": id});
                (id, from)
            })
            .collect();
        let kept = if turned.is_empty() {
            Value::Null
        } else {
            device
                .post("presets/rigs", &json!({"manifest_json": manifest.to_string(), "resources": files, "source": {"kind": "rig", "id": revision}}))
                .map_err(|why| format!("The sound is saved, but its scene still has the earlier values: {why}"))?
        };
        self.undo.clear();
        if kept.is_null() {
            return Ok(result);
        }
        result["revision"] = kept["revision"].clone();
        result["kept_in_scene"] = json!({"scene": scene, "controls": turned});
        // Only the new version knows the scene's new values.
        let load = json!({"revision": kept["revision"], "discard_unsaved": true, "quick": true});
        result["playing"] = match self.load_preset(&load) {
            Ok(playing) => {
                let _ = self.dispatch("play_scene", &json!({"scene": scene}));
                playing
            }
            Err(why) => json!({"failed": why}),
        };
        Ok(result)
    }
    fn undo(&mut self) -> Result<Value, String> {
        let last = self.undo.last().ok_or("There is nothing to undo.")?.clone();
        let rig = self.device()?.get("rig-audio")?;
        if text(&rig["control"], "session") != last.session {
            self.undo.clear();
            return Err(
                "Another preset or session is playing now, so the earlier changes are gone.".into(),
            );
        }
        self.set(&last.target, last.was)?;
        self.undo.pop();
        Ok(json!({"undone": last.label, "now": last.was, "more_to_undo": self.undo.len()}))
    }
}

/// The playing preset's scenes by name, without their settings.
fn scene_names(control: &Value) -> Vec<Value> {
    list(&control["scenes"], "scenes")
        .iter()
        .map(|s| json!({"id": s["id"], "name": s["name"]}))
        .collect()
}
/// Loading a preset loses live changes, so the player decides first.
fn unsaved(rig: &Value, args: &Value) -> Result<(), String> {
    // A scene that plays as it was saved also counts as modified, but holds
    // nothing to lose.
    let control = &rig["control"];
    let changed = control["modified"] == true && control["matches_saved_scene"] != true;
    if changed && args["discard_unsaved"] != true {
        return Err("The playing preset has unsaved changes. Put the ones to keep in the preset with edit_preset, or ask the player whether to lose them, then send discard_unsaved.".into());
    }
    Ok(())
}
fn revision(args: &Value) -> Result<String, String> {
    let id = text(args, "revision");
    (id.len() == 64 && id.bytes().all(|b| b.is_ascii_hexdigit()))
        .then(|| id.to_owned())
        .ok_or_else(|| "Send the 64 character revision from find_preset or build_preset.".into())
}
/// One readable ID for a control, such as `fx-6/mix`.
/// Oxidal adds every new preset to the set list. One that is still being tried
/// does not belong in a gig, so it waits until the player asks for it.
fn leave_out_of_set(device: &Device, revision: &str) -> Result<(), String> {
    let catalog = device.get("presets/catalog")?;
    device
        .post(
            "presets/catalog",
            &json!({"expected_revision": catalog["revision"], "entry_kind": "rig", "id": revision,
            "action": {"kind": "set_list", "member": false}}),
        )
        .map(|_| ())
}
/// The scene whose values are nearest to what plays, unless two are as near.
fn closest(manifest: &Value, live: &[Value]) -> Option<String> {
    let all = manifest["extensions"].as_object()?;
    let (_, held) = all
        .iter()
        .find(|(key, _)| key.starts_with("urn:oxidal:scenes:"))?;
    let mut far: Vec<_> = list(held, "scenes")
        .iter()
        .map(|s| {
            let id = text(s, "id").to_owned();
            (into_scene(&mut manifest.clone(), &id, live).len(), id)
        })
        .collect();
    far.sort();
    match far.as_slice() {
        [(first, _), (second, _), ..] if first == second => None,
        [(_, id), ..] => Some(id.clone()),
        [] => None,
    }
}
/// Puts the live values of the controls that a scene sets into that scene, and
/// names the ones that changed.
fn into_scene(manifest: &mut Value, scene: &str, live: &[Value]) -> Vec<String> {
    let mut turned = Vec::new();
    let scenes = manifest["extensions"]
        .as_object_mut()
        .into_iter()
        .flatten()
        .filter(|(key, _)| key.starts_with("urn:oxidal:scenes:"))
        .filter_map(|(_, held)| held["scenes"].as_array_mut())
        .flatten()
        .filter(|s| s["id"] == scene);
    for scene in scenes {
        for (group, kind) in [
            ("controls", "lv2"),
            ("native_controls", "native"),
            ("bypass", "bypass"),
            ("gains", "merge"),
        ] {
            let Some(held) = scene.get_mut(group).and_then(Value::as_array_mut) else {
                continue;
            };
            for held in held {
                let mut target = held.clone();
                target["kind"] = json!(kind);
                if let Some(fields) = target.as_object_mut() {
                    fields.remove("value");
                }
                let id = target_id(&target);
                let Some(now) = live
                    .iter()
                    .find(|c| target_id(&c["target"]) == id)
                    .and_then(|c| c["value"].as_f64())
                else {
                    continue;
                };
                if let Some(off) = held["value"].as_bool() {
                    if off != (now != 0.0) {
                        held["value"] = json!(now != 0.0);
                        turned.push(id);
                    }
                } else if held["value"]
                    .as_f64()
                    .is_some_and(|was| (was - now).abs() > 1e-4)
                {
                    // The device keeps single precision: 2.3, not 2.299999952.
                    held["value"] = json!((now * 1e5).round() / 1e5);
                    turned.push(id);
                }
            }
        }
    }
    turned
}
fn target_id(target: &Value) -> String {
    let parts = ["node", "group", "symbol", "parameter", "block", "port"]
        .iter()
        .filter_map(|k| match &target[*k] {
            Value::Null => None,
            Value::String(s) => Some(s.clone()),
            other => Some(other.to_string()),
        })
        .collect::<Vec<_>>();
    format!("{}:{}", text(target, "kind"), parts.join("/"))
}
/// The small numbers from telemetry, without its long lists.
fn brief(telemetry: &Value) -> Value {
    telemetry
        .as_object()
        .into_iter()
        .flatten()
        .filter(|(_, v)| v.is_number() || v.is_boolean())
        .map(|(k, v)| (k.clone(), v.clone()))
        .collect::<serde_json::Map<_, _>>()
        .into()
}
fn start(device: &Device, state: &Value, settings: &Value) -> Result<Value, String> {
    device.post(
        "rig-audio",
        &json!({"session": state["session"], "expected_revision": state["revision"],
        "action": {"kind": "start", "settings": settings}}),
    )?;
    for _ in 0..240 {
        std::thread::sleep(Duration::from_millis(500));
        let now = device.get("rig-audio")?;
        match text(&now, "phase") {
            "running" if now["control"].is_object() => return Ok(now),
            "failed" | "stopped" => {
                return Err(now["error"]
                    .as_str()
                    .unwrap_or("the audio stopped")
                    .to_owned());
            }
            _ => {}
        }
    }
    Err("it took longer than two minutes".into())
}

#[derive(Debug)]
pub struct Tool {
    pub name: &'static str,
    pub access: Access,
    pub about: &'static str,
    input: &'static str,
}
impl Tool {
    pub fn describe(&self) -> Value {
        let input: Value = serde_json::from_str(self.input).unwrap_or(json!({"type": "object"}));
        json!({"name": self.name, "description": self.about, "inputSchema": input, "annotations": {
            "readOnlyHint": self.access == Access::Look, "destructiveHint": self.access == Access::Play, "openWorldHint": false}})
    }
}
const BY_REVISION: &str = r##"{"type":"object","properties":{"revision":{"type":"string","description":"The preset's 64 character revision"}},"required":["revision"]}"##;
const NOTHING: &str = r##"{"type":"object","properties":{}}"##;
pub const LIST: &[Tool] = &[
    Tool {
        name: "guide",
        access: Access::Look,
        about: "Oxidal's own reference, for choosing and explaining: NAM files and settings, what every capture and effect in Oxidal's presets sounds like and the values they use, chain and scene patterns, the preset format, each Oxidal effect, CPU, MIDI and the Library. Call it without a topic for the list. Read chains before a complex rig and nam before choosing sizes or levels.",
        input: r##"{"type":"object","properties":{"topic":{"type":"string"},"find":{"type":"string","description":"Only the parts with these words"}}}"##,
    },
    Tool {
        name: "look",
        access: Access::Look,
        input: NOTHING,
        about: "What is playing on the Oxidal device now: preset, scenes, every live control with its ID and range, and load.",
    },
    Tool {
        name: "find_preset",
        access: Access::Look,
        about: "Searches the presets on the device. Results are ranked by how many of your words match, across names, genres, techniques, gear and written notes on what inspired each one. A player or band is rarely named, so describe the sound and gear instead, then judge the inspiration text yourself. Presets that AI programs made are in Mine, with names that start with \"AI - \".",
        input: r##"{"type":"object","properties":{"query":{"type":"string"},"mine":{"type":"boolean","description":"Only the player's own presets"},"genre":{"type":"string"},"technique":{"type":"string"},"limit":{"type":"integer"}}}"##,
    },
    Tool {
        name: "read_preset",
        access: Access::Look,
        input: BY_REVISION,
        about: "Opens one preset as a recipe, with a one-line drawing of its chain: every block, path, setting and scene. The recipe can be changed with edit_preset or sent to build_preset. Send raw for the stored wiring. Read a good preset before building something similar.",
    },
    Tool {
        name: "find_gear",
        access: Access::Look,
        about: "Lists amps, cabinets, pedals and effects that are on the device. Captures are fixed snapshots of real gear at one setting. Effects have knobs that scenes can change. If something is missing, tell the player what to look for; nothing is downloaded.",
        input: r##"{"type":"object","properties":{"kind":{"type":"string","enum":["amp","amp-cab","pedal","cab","space","effect"],"description":"amp needs a cab after it. amp-cab includes its cab."},"query":{"type":"string"},"limit":{"type":"integer"}}}"##,
    },
    Tool {
        name: "build_preset",
        access: Access::Create,
        about: "Saves a new preset from a recipe. It never changes an existing preset, and changes what is playing only with play. The name always starts with \"AI - \". Sound goes through before, then the paths side by side, then after. Each scene says how loud each path is, so a scene can use one path or blend several. Put drives in paths and a shared amp, its cab, delay and reverb in after. To change amp between scenes, put each amp and its cab in its own path. Name the preset for its sound, not for a player or band.",
        input: r##"{"type":"object","required":["recipe"],"properties":{"play":{"type":"boolean","description":"Also make it the current preset in the Rig view, on the same scene as before. Only when the player asked to hear it."},"discard_unsaved":{"type":"boolean","description":"With play: only after the player agreed to lose unsaved live changes"},"only_check":{"type":"boolean","description":"Check the recipe without saving"},"recipe":{"type":"object","required":["name","scenes"],"properties":{
"name":{"type":"string"},"why":{"type":"string","description":"One or two sentences on the choices, shown to the player"},"genres":{"type":"array","items":{"type":"string"}},
"before":{"type":"array","items":{"$ref":"#/$defs/block"}},"paths":{"type":"object","description":"Path name to its blocks in order, or to {blocks, level, pan}. An empty list is a dry path. Leave out paths for one straight chain.","additionalProperties":true},"after":{"type":"array","items":{"$ref":"#/$defs/block"}},
"scenes":{"type":"array","items":{"type":"object","required":["name"],"properties":{"name":{"type":"string"},"mix":{"type":"object","description":"Path name to level, 0 to 1.5. Paths left out are silent. Needed when there are several paths.","additionalProperties":{"type":"number"}},"blend":{"type":"object","description":"Key of a parallel block to the levels of its lanes in this scene"},"off":{"type":"array","items":{"type":"string"},"description":"Keys of blocks that are off in this scene"},"level_db":{"type":"number","description":"Louder or quieter than the other scenes, -12 to 12, added after the amp. 1.5 to 3 suits a lead; leave it out elsewhere."},"set":{"type":"object","description":"Block key to control values for this scene, such as the block echo with mix 20"}}}},
"any_order":{"type":"boolean","description":"Allows chains that are usually a mistake, such as two cabinets, when the player wants to experiment. The reason is then a note."},"fade_ms":{"type":"integer","description":"How long a scene change takes, 1 to 1000. 15 is instant; 600 to 1000 lets a filter or level sweep."},"replaces":{"type":"string","description":"Revision of an earlier AI preset that this one improves. The old one is archived."}}}},
"$defs":{"block":{"type":"object","properties":{"gear":{"type":"string","description":"Capture ID from find_gear, such as 104093:858617, or one starting with rig: from another preset's recipe"},"size":{"type":"string","enum":["lite","full"],"description":"Size of a NAM capture. full is closest to the gear, lite costs less. Not for cab or space."},"off":{"type":"boolean","description":"Starts switched off. Needs a key."},"parallel":{"type":"object","description":"Instead of gear or effect: lanes side by side at this point. Each is a list of blocks, or {blocks, level 0 to 1.5, pan -1 to 1}.","additionalProperties":true},"effect":{"type":"string","description":"Effect ID or exact name from find_gear"},"key":{"type":"string","description":"A short name so scenes can set this effect"},"set":{"type":"object","description":"Starting values by control symbol. Choices can be given by name."}}}}}"##,
    },
    Tool {
        name: "edit_preset",
        access: Access::Create,
        about: "Changes a preset step by step: add, remove, move or swap blocks, go from one path to parallel and back, change knobs, and add, reorder or edit scenes. The player's own presets, in Mine, get a new version under the same name, and the version before is kept: to go back, call this with the revision in before and no changes. Oxidal's and TONE3000's presets never change: they are copied to Mine first. While the player is trying a preset, send play so that each edit is heard at once. Changes are a JSON Patch (RFC 6902) on the recipe from read_preset.",
        input: r##"{"type":"object","required":["revision","changes"],"properties":{"play":{"type":"boolean","description":"Also make it the current preset in the Rig view, on the same scene as before. Only when the player asked to hear it."},"discard_unsaved":{"type":"boolean","description":"With play: only after the player agreed to lose unsaved live changes"},"revision":{"type":"string"},"changes":{"type":"array","items":{"type":"object","required":["op","path"],"properties":{"op":{"type":"string","enum":["add","remove","replace","move","copy"]},"path":{"type":"string","description":"Such as /after/1, /paths/lead/-, /scenes/0/set/echo/mix"},"from":{"type":"string"},"value":{}}}},"name":{"type":"string"},"as_copy":{"type":"boolean","description":"Leave the player's preset as it is and save a copy"},"only_check":{"type":"boolean"}}}"##,
    },
    Tool {
        name: "check_preset",
        access: Access::Create,
        input: BY_REVISION,
        about: "Plays each scene silently in the background and measures it, about half a minute for each scene. Oxidal then plays every scene equally loud, so there is nothing to balance by hand; level_db is added on top. lufs is before that correction: a big difference means a scene drives the amp much harder. Playing is not interrupted. Call it again while finished is false.",
    },
    Tool {
        name: "listen",
        access: Access::Look,
        about: "Your ears. Plays the player's own dry guitar recording through saved presets, silently and without touching what is playing, and describes each result in numbers and returns the processed sound itself. If you can take in audio, judge by listening and use the numbers to be exact. If you cannot, say so, and ask for the picture. It can also describe a song or one part of a split song, such as its guitar. The first sound is the target: every other one gets its difference from it, so send the current preset first to check an improvement, or a song's guitar first to match it. Without sounds it lists the recordings. Takes about 20 seconds for each scene; call it again with the same values while finished is false. Read guide topic listening before you act on the numbers.",
        input: r##"{"type":"object","properties":{"sounds":{"type":"array","maxItems":6,"items":{"type":"object","properties":{"revision":{"type":"string","description":"A saved preset"},"scene":{"type":"string","description":"Scene name. Left out: the opening scene"},"song":{"type":"string","description":"Instead of a preset: ID from find_song"},"part":{"type":"string","enum":["guitar","bass","vocals","drums","piano","other"],"description":"One part of a split song"},"start":{"type":"number","description":"Second in the song. Left out: the part with the most playing"},"keep":{"type":"boolean","description":"Presets only: saves the processed take in Library, DI and reamps, where the player can play and download it. Only when they want it."}}}},"include":{"type":"array","items":{"type":"string","enum":["audio","picture","song_audio"]},"description":"What comes with the numbers. Usually audio: the processed sound, evenly loud. picture: energy over time and frequency, for programs that see but do not hear. song_audio: also the song itself, only when the player asks you to compare with it. Send [] for numbers only."},"recording":{"type":"string","description":"ID of a dry recording. Left out: the newest one, or a built-in test phrase when there is none"},"seconds":{"type":"number","description":"How much to play, 2 to 20. Usually 10"},"record":{"type":"string","enum":["start","keep","cancel"],"description":"Records the dry guitar while the player plays. Only after they say they are ready. start, let them play 10 to 15 seconds, then keep."}}}"##,
    },
    Tool {
        name: "find_song",
        access: Access::Look,
        about: "Lists the songs in Oxidal's player: their stems, backing tracks, chord sheets and any split that is running.",
        input: r##"{"type":"object","properties":{"query":{"type":"string","description":"Part of the title"}}}"##,
    },
    Tool {
        name: "prepare_song",
        access: Access::Create,
        about: "Gets a song ready to play along with. Oxidal's own Splitter separates it on the device, then this makes a backing track without the player's part, saves the chord sheet and joins both to a preset. Splitting takes minutes: call it again with the same values until finished is true. The song must already be in Oxidal's player, see find_song. It also works with only a chord sheet and a preset. The player's own sheets, tracks and links are never replaced.",
        input: r##"{"type":"object","properties":{"song":{"type":"string","description":"Song ID from find_song"},"without":{"type":"array","items":{"type":"string","enum":["vocals","drums","bass","other","guitar","piano"]},"description":"Parts to leave out. Usually guitar, which is what it does without this."},"preset":{"type":"string","description":"Revision of the preset to join them to"},"chord_sheet":{"type":"object","required":["title","text"],"properties":{"title":{"type":"string"},"text":{"type":"string","description":"ChordPro made from what the player gave you, such as {start_of_verse} and [Am]words. Never write out lyrics that the player did not give."}}}}}"##,
    },
    Tool {
        name: "add_note",
        access: Access::Create,
        about: "Adds a note to a preset without changing its sound. With scene: one line of up to 80 characters that Gig Mode shows below that scene's name, such as \"Neck pickup, palm mute\". Without scene: a card on the rig's map for anything longer. Notes the player already has stay. For a whole song's lyrics and chords use the chord_sheet of prepare_song.",
        input: r##"{"type":"object","required":["revision","text"],"properties":{"revision":{"type":"string"},"text":{"type":"string","description":"A map note can use **bold**, *italic* and line breaks"},"scene":{"type":"string","description":"Name of the scene"},"chords":{"type":"boolean","description":"Map note in fixed-width text, so chords stay above their words"},"gig":{"type":"boolean","description":"Show the map note in Perform too"},"replace":{"type":"boolean","description":"Replace a scene note that the player agreed to lose"}}}"##,
    },
    Tool {
        name: "remember_taste",
        access: Access::Create,
        about: "Writes one line about what the player likes or dislikes to a file they can read and edit. Only write what the player said.",
        input: r##"{"type":"object","properties":{"note":{"type":"string"}},"required":["note"]}"##,
    },
    Tool {
        name: "archive_preset",
        access: Access::Create,
        input: BY_REVISION,
        about: "Moves one of the AI presets to the Library archive. It works only on presets named \"AI - …\" and does not delete them.",
    },
    Tool {
        name: "load_preset",
        access: Access::Play,
        about: "Makes a saved preset the current one. This changes what the player hears and can stop the sound for a while. Do it only when the player asked for this preset to be loaded.",
        input: r##"{"type":"object","properties":{"revision":{"type":"string"},"quick":{"type":"boolean","description":"Starts in about a second by setting the other loaded rigs aside. For trying sounds, not for a gig."},"discard_unsaved":{"type":"boolean","description":"Only after the player agreed to lose unsaved changes"}},"required":["revision"]}"##,
    },
    Tool {
        name: "play_scene",
        access: Access::Play,
        about: "Switches the playing preset to one of its scenes. Unsaved knob changes that the scene also sets are lost, so save or mention them first; look shows if there are any.",
        input: r##"{"type":"object","properties":{"scene":{"type":"string"}},"required":["scene"]}"##,
    },
    Tool {
        name: "adjust",
        access: Access::Play,
        about: "Moves one live control, for requests such as \"a little less gain\". Use look for control IDs. Make small moves, say what you changed, and stop to let the player listen.",
        input: r##"{"type":"object","properties":{"control":{"type":"string"},"value":{"type":"number"},"change":{"type":"number","description":"Add to the present value instead of setting it"}},"required":["control"]}"##,
    },
    Tool {
        name: "morph",
        access: Access::Play,
        about: "Morph: moves the playing rig smoothly between two of its scenes, from the scene that plays (base) to target. Move to target, back to base, or hold at a percentage. save keeps the target, times and mode for this scene. Morph moves path levels and smooth effect settings only, so build both scenes on the same blocks with different settings. Read the guide topic oxidal/morph.",
        input: r##"{"type":"object","properties":{"target":{"type":"string","description":"Scene name. May be left out when a morph is saved"},"move":{"description":"\"target\", \"base\" or a percentage from 0 to 100"},"rise_ms":{"type":"integer","minimum":10,"maximum":10000},"fall_ms":{"type":"integer","minimum":10,"maximum":10000},"save":{"type":"boolean"},"mode":{"type":"string","enum":["toggle","step","freeze","momentary","expression","positions"],"description":"What a footswitch does"},"steps":{"type":"integer","minimum":2,"maximum":16}}}"##,
    },
    Tool {
        name: "save_changes",
        access: Access::Play,
        about: "Saves what plays now, including knobs turned by hand or with adjust. The player's own preset gets a new version. Knobs that the playing scene sets are kept in that scene, which reloads the preset: about two seconds of silence. A factory preset, or copy, becomes a new preset in Mine and needs a new name. Return Morph to base first.",
        input: r##"{"type":"object","properties":{"name":{"type":"string"},"copy":{"type":"boolean","description":"Make a new preset instead of a new version"},"scene":{"type":"string","description":"The scene that keeps the turned knobs. Left out: the one that was playing"}}}"##,
    },
    Tool {
        name: "app",
        access: Access::Look,
        about: "Everything else the Oxidal app does. Without feature: the list. With feature: what it is set to now and the request format. With request too: changes it, which needs Play. Features: tempo, metronome, player, backing_tracks, backing_order, set_list, library, preset_details, levels, transpose, preset_level, scene_blend, tuner, room_eq, guitars, switches, midi, bank, effect_settings, startup, rig. Read a feature before changing it, and change only what the player asked for.",
        input: r##"{"type":"object","properties":{"feature":{"type":"string"},"request":{"type":"object","description":"In the format that reading the feature shows"},"preset":{"type":"string","description":"Preset revision, for switches"},"find":{"type":"string","description":"Shows only the rows of long lists that contain this"}}}"##,
    },
    Tool {
        name: "undo",
        access: Access::Play,
        input: NOTHING,
        about: "Puts back the last change made with adjust.",
    },
];

#[cfg(test)]
mod scene_tests {
    use super::*;

    #[test]
    fn a_turned_knob_goes_into_the_playing_scene_only() {
        let scene = |id: &str| {
            json!({"id": id, "controls": [{"node": "r", "symbol": "decay", "value": 1.8}, {"node": "r", "symbol": "mix", "value": 14.0}],
                "bypass": [{"node": "r", "value": false}], "gains": [{"node": "m", "port": 0, "value": 1.0}]})
        };
        let mut manifest =
            json!({"extensions": {"urn:oxidal:scenes:3": {"scenes": [scene("a"), scene("b")]}}});
        let live = [
            json!({"target": {"kind": "lv2", "node": "r", "symbol": "decay"}, "value": 2.299999952316284}),
            json!({"target": {"kind": "lv2", "node": "r", "symbol": "mix"}, "value": 14.0}),
            json!({"target": {"kind": "bypass", "node": "r"}, "value": 1.0}),
            json!({"target": {"kind": "merge", "node": "m", "port": 0}, "value": 1.0}),
        ];
        let turned = into_scene(&mut manifest, "a", &live);
        assert_eq!(turned, ["lv2:r/decay", "bypass:r"]);
        let scenes = &manifest["extensions"]["urn:oxidal:scenes:3"]["scenes"];
        assert_eq!(scenes[0]["controls"][0]["value"], 2.3);
        assert_eq!(scenes[0]["bypass"][0]["value"], true);
        assert_eq!(scenes[1], scene("b"));
        assert!(into_scene(&mut manifest, "", &live).is_empty());
        // Now a is the only scene that matches, and two equal ones are unclear.
        assert_eq!(closest(&manifest, &live).as_deref(), Some("a"));
        let same =
            json!({"extensions": {"urn:oxidal:scenes:3": {"scenes": [scene("a"), scene("b")]}}});
        assert_eq!(closest(&same, &live), None);
    }
}
