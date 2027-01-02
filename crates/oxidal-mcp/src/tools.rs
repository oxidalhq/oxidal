// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.
//! What a connected AI program can do. Each tool gives facts or makes one safe change.
//! See docs/ai-assistants.md for live edits and their limits.
use crate::drive::{self, Interface};
use crate::{
    app,
    device::{Device, Setup, add_line, new_id},
    edit, guide, listen, morph, notes,
    recipe::{self, Capture, Shelf},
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
    checkpoint: String,
    revision: u64,
    session: String,
    source: String,
    scene: Option<String>,
    applied: f64,
    target: Value,
    was: f64,
    label: String,
}
impl Undo {
    // Editing different scenes can produce the same unnamed scene. Only
    // continue the history across writes that we confirmed ourselves.
    fn matches(&self, control: &Value) -> bool {
        control["revision"].as_u64() == Some(self.revision)
            && text(control, "session") == self.session
            && text(control, "source_revision") == self.source
            && control["scene"].as_str() == self.scene.as_deref()
            && control["scene_transitioning"] != true
    }
}

#[derive(Debug)]
pub struct Tools {
    setup: Setup,
    connection: String,
    upload_code: Option<crate::send_song::UploadCode>,
    device: Option<Device>,
    pub access: Access,
    captures: Option<BTreeMap<String, Capture>>,
    /// Longer text for each capture, by the same ID.
    about: BTreeMap<String, String>,
    /// The downloaded NAM file of each capture, by the same ID.
    files: BTreeMap<String, String>,
    /// Input levels that were read from those files.
    levels: BTreeMap<String, Option<f64>>,
    interface: Interface,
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
/// Words that say nothing about what is looked for.
const FILLER: [&str; 30] = [
    "a", "an", "and", "are", "at", "be", "can", "for", "from", "get", "guitar", "in", "is", "it",
    "like", "make", "me", "my", "of", "on", "or", "some", "sound", "that", "the", "to", "too",
    "want", "when", "with",
];
/// A short word such as "od" is inside many others, so it must start one.
fn has_word(hay: &str, word: &str) -> bool {
    word.chars().count() > 3 && hay.contains(word)
        || hay
            .split(|c: char| !c.is_alphanumeric())
            .any(|w| w.starts_with(word) || word.len() == 3 && w.ends_with(word))
}
/// How many of the words appear, so one word that is missing does not hide a match.
fn score(haystack: &str, query: &str) -> usize {
    let hay = haystack.to_lowercase();
    let query = query.to_lowercase();
    let words: Vec<&str> = query
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| w.len() > 1)
        .collect();
    let telling = words.iter().any(|w| !FILLER.contains(w));
    words
        .into_iter()
        .filter(|w| !(telling && FILLER.contains(w)) && has_word(&hay, w))
        .count()
}
/// How well an effect fits the words. Its name and type say more than a mention
/// in the description. Oxidal's own effects also have the words players use.
fn effect_score(plugin: &Value, query: &str) -> usize {
    let about = |words: &str| {
        let parts = [text(plugin, "name"), text(plugin, "category"), words];
        score(&parts.join(" "), query)
    };
    let named = 3 * about("");
    let said = guide::own(text(plugin, "uri")).and_then(|n| guide::PEDALS[n]["words"].as_str());
    // The description of a stereo version is often the shorter one, so it must
    // not decide between the two when the words already fit.
    match said.map(|words| (about(words), score(words, query))) {
        Some((fits, said)) if fits > 0 => fits + named + 2 * said,
        _ => {
            about(&format!(
                "{} {}",
                text(plugin, "author"),
                text(plugin, "comment")
            )) + named
        }
    }
}
/// Best first, then Oxidal's own, then the stereo version.
fn effect_order(points: usize, plugin: &Value) -> impl Ord + use<> {
    let uri = text(plugin, "uri");
    (
        std::cmp::Reverse(points),
        !uri.starts_with("urn:oxidal:"),
        uri.ends_with("#mono"),
    )
}
/// Best first. An exact name stands alone, and results that match only a word or
/// two of a longer question are left out.
fn best(found: &mut Vec<(usize, Value)>, query: &str) -> bool {
    found.sort_by_key(|(points, _)| std::cmp::Reverse(*points));
    let query = query.trim();
    let named = |(_, v): &(usize, Value)| text(v, "name").eq_ignore_ascii_case(query);
    if !query.is_empty() && found.iter().any(named) {
        found.retain(named);
        return true;
    }
    let most = found.first().map_or(0, |(points, _)| *points);
    found.retain(|(points, _)| points * 2 >= most);
    false
}
fn limit(args: &Value, usual: usize) -> usize {
    args["limit"]
        .as_u64()
        .map_or(usual, |n| (n as usize).clamp(1, 200))
}
/// The device's own words for a change that came too late.
fn plain(why: String) -> String {
    if why.starts_with("rig_audio_state_conflict") || why.starts_with("rig_control_conflict") {
        return "Someone changed the rig at the same moment, on the screen, by footswitch or from another program. This change was not made. Use look to see what plays now, then try again.".into();
    }
    why
}
impl Tools {
    pub fn new(access: Access, setup: Setup) -> Self {
        Self {
            setup,
            connection: format!("local-{access:?}"),
            upload_code: None,
            device: None,
            access,
            captures: None,
            about: BTreeMap::new(),
            files: BTreeMap::new(),
            levels: BTreeMap::new(),
            interface: Interface::default(),
            plugins: None,
            undo: Vec::new(),
            scene: None,
            aside: Vec::new(),
            heard: listen::Heard::default(),
            read: Instant::now(),
        }
    }
    /// Bind the journal to the stable device-side assistant ID, never the key.
    pub fn for_assistant(access: Access, setup: Setup, id: u64) -> Self {
        let mut tools = Self::new(access, setup);
        tools.connection = format!("assistant-{id:016x}");
        tools
    }
    /// Lets this connection hand out codes that fill one upload each.
    #[must_use]
    pub fn with_upload_codes(mut self, code: crate::send_song::UploadCode) -> Self {
        self.upload_code = Some(code);
        self
    }
    pub fn taste_file(&self) -> &Path {
        &self.setup.taste
    }
    pub(crate) fn device(&mut self) -> Result<&Device, String> {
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
        let mut held = BTreeMap::new();
        let ready = list(&voices, "captures").iter().map(|v| (v, true));
        for (voice, ready) in ready.chain(list(&voices, "downloaded").iter().map(|v| (v, false))) {
            let (tone, model) = (&voice["tone_id"], &voice["model_id"]);
            let id = format!("{tone}:{model}");
            let file = files.iter().find(|f| &f["tone_id"] == tone);
            let own = names
                .iter()
                .find(|n| &n["tone_id"] == tone && &n["model_id"] == model);
            let model = own.map(|n| text(n, "sha256")).filter(|s| !s.is_empty());
            if let Some(model) = files.iter().find(|f| model == Some(text(f, "sha256"))) {
                held.insert(id.clone(), text(model, "id").to_owned());
            }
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
        self.files = held;
        Ok(())
    }
    /// Read every time: the player may have entered the level since.
    fn load_interface(&mut self) {
        let read = self
            .device()
            .and_then(|d| d.get("native/defaults"))
            .map(|d| Interface::read(&d));
        self.interface = read.unwrap_or_default();
    }
    /// The level that a capture's file stores. None when the file was not read,
    /// and Some(None) when it was read and does not say.
    fn recorded(&mut self, gear: &str) -> Option<Option<f64>> {
        if let Some(known) = self.levels.get(gear) {
            return Some(*known);
        }
        let path = match self.files.get(gear) {
            Some(file) => format!("models/local/{file}/levels"),
            None => {
                // Most captures are kept inside a preset of their own.
                let source = &self.captures.as_ref()?.get(gear)?.source;
                match text(source, "kind") {
                    "owned" => format!("presets/{}/layout?owned=true", text(source, "preset")),
                    "original" => format!("presets/{}/layout", text(source, "preset")),
                    "bundle" => format!("presets/rigs/{}/blocks", text(source, "revision")),
                    _ => return None,
                }
            }
        };
        let sha256 = self
            .captures
            .as_ref()
            .and_then(|c| c.get(gear))
            .map(|c| c.sha256.clone())
            .unwrap_or_default();
        let read = self.device().ok()?.get(&path).ok()?;
        let level = match read.as_array().or_else(|| read[&sha256].as_array()) {
            None => read["input_dbu"].as_f64(),
            Some(blocks) => {
                let mut models = blocks.iter().filter(|b| b["kind"] == "nam");
                let one = models.next();
                // A preset of several captures has no level of its own.
                match models.next() {
                    None => one.and_then(|b| b["input_dbu"].as_f64()),
                    Some(_) => None,
                }
            }
        };
        self.levels.insert(gear.to_owned(), level);
        Some(level)
    }

    pub fn call(&mut self, name: &str, args: &Value) -> Result<Value, String> {
        let tool = LIST
            .iter()
            .find(|t| t.name == name)
            .ok_or_else(|| format!("No tool {name}"))?;
        if self.access < tool.access {
            return Err(format!(
                "{name} is off for this connection. The player can allow it with a higher access level."
            ));
        }
        // Described for Play, so that a tool can still say what needs more access.
        let input = tool.describe(Access::Play)["inputSchema"].take();
        crate::options::check(name, &input, args)?;
        if name == "session" {
            let begin = args["action"] == "begin";
            let Some(mut session) =
                crate::session::Session::open(&self.setup, &self.connection, begin)?
            else {
                if args["action"] == "status" {
                    return Ok(json!({"state":"none"}));
                }
                return Err("Start a session first.".into());
            };
            return session.run(&self.setup, args);
        }
        if name == "timeline" && args.get("save").is_some() && self.access < Access::Play {
            return Err("Changing the timeline requires Play.".into());
        }
        if name == "audition"
            && matches!(
                text(args, "action"),
                "experiment" | "next" | "resume" | "coach"
            )
        {
            return Err("Use practice for this action.".into());
        }
        if name == "audition"
            && matches!(
                text(args, "action"),
                "reveal"
                    | "vote"
                    | "keep"
                    | "discard"
                    | "reset"
                    | "correct"
                    | "forget"
                    | "save_preference"
            )
            && args["confirm"] != true
        {
            return Err("Explain the audition action, ask the player and pass confirm:true only after agreement.".into());
        }
        let read_only = matches!(
            name,
            "tone"
                | "arrange"
                | "gig"
                | "guide"
                | "find_preset"
                | "find_song"
                | "read_preset"
                | "find_gear"
                | "look"
                | "check_preset"
        ) || (name == "practice"
            && matches!(text(args, "action"), "coach" | "status" | "cancel"))
            || (name == "audition"
                && matches!(text(args, "action"), "status" | "inspect" | "cancel"))
            || (name == "timeline" && args.get("save").is_none())
            || (name == "app" && !app::is_change(args));
        if read_only
            || self.access == Access::Look
            || (name == "listen" && args["record"] == "cancel")
        {
            return self.perform(name, args);
        }
        let Some(session) = crate::session::Session::open(&self.setup, &self.connection, false)?
        else {
            return self.perform(name, args);
        };
        let Some(path) = session.recording()? else {
            return self.perform(name, args);
        };
        let consequence = match name {
            "practice" => {
                Some("Practice experiments and their temporary previews are outside session Undo.")
            }
            "audition" => Some(
                "Auditions, kept Mine copies and taste notes are separate from session Undo. Discard only removes the comparison.",
            ),
            "send_song" if list(args, "uploads").is_empty() || args["copy"] == true => {
                Some("Songs sent to Oxidal stay in its Player after restore.")
            }
            "prepare_song" => {
                Some("New sheets, split stems and mixes remain in the library after restore.")
            }
            "listen" if args["record"].is_string() => {
                Some("A recording of the player's guitar stays in the library after restore.")
            }
            "listen" if !list(args, "sounds").is_empty() => {
                Some("Clips sent to this program and takes kept in the library stay after restore.")
            }
            "remember_taste" => Some("Saved taste notes remain in the file after restore."),
            // The session records these itself and can put them back.
            "app"
                if args["feature"] == "preset_details"
                    || args["feature"] == "library"
                        && matches!(
                            text(&args["request"]["action"], "kind"),
                            "rename" | "visibility" | "set_list"
                        ) =>
            {
                None
            }
            "app" | "morph" | "load_preset" | "play_scene" => {
                Some("Live playback and settings cannot be restored by the session.")
            }
            "save_changes" => {
                Some("The live rig and any exported files remain after restoring saved versions.")
            }
            "adjust" | "undo" if name == "adjust" || args["preview"] != true => {
                Some("A live adjustment requires separate Undo before a rig change or restart.")
            }
            "build_preset" | "edit_preset"
                if args["play"] == true || args["only_check"] != true =>
            {
                Some(
                    "Rendered captures, level settings and live playback may remain. New presets are archived, never deleted.",
                )
            }
            _ => None,
        };
        // These only add something new and leave the player's sound alone, so asking
        // for the change itself is enough. The answer says what a restore leaves.
        let adds_only = match name {
            "build_preset" | "edit_preset" => args["play"] != true,
            "listen" => !args["record"].is_string(),
            "send_song" | "prepare_song" => true,
            _ => false,
        };
        let pending = if let Some(reason) = consequence {
            if !adds_only && args["confirm_consequences"] != true {
                return Err(format!(
                    "{reason} Explain this to the player and ask before sending confirm_consequences."
                ));
            }
            Some(crate::session::intent(
                &path,
                json!({"kind":"effect","target":name,"consequence":reason}),
            )?)
        } else {
            None
        };
        self.device()?;
        if let Some(d) = &mut self.device {
            d.recording = Some(path.clone())
        }
        let result = self.perform(name, args);
        if let Some(d) = &mut self.device {
            d.recording = None
        }
        if let Some(index) = pending {
            let mut outcome = json!({"completed":result.is_ok()});
            if let Ok(value) = &result {
                for key in [
                    "revision",
                    "checkpoint",
                    "now",
                    "was",
                    "control",
                    "sheet",
                    "finished",
                    "recording_now",
                ] {
                    if let Some(v) = value.get(key) {
                        outcome[key] = v.clone()
                    }
                }
            }
            crate::session::receipt(&path, index, outcome)?;
        }
        result.map(|mut value| {
            if let (true, Some(reason), Some(told)) =
                (adds_only, consequence, value.as_object_mut())
            {
                told.insert("after_undo".into(), json!(reason));
            }
            value
        })
    }

    fn perform(&mut self, name: &str, args: &Value) -> Result<Value, String> {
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
                        && ["play_scene", "morph", "app"].contains(&name) =>
                {
                    std::thread::sleep(Duration::from_millis(300));
                }
                done => return done.map_err(plain),
            }
        }
        self.dispatch(name, args).map_err(plain)
    }
    fn dispatch(&mut self, name: &str, args: &Value) -> Result<Value, String> {
        match name {
            "tone"=>crate::tone::run(self,args),
            "arrange"=>crate::arrange::run(self.device()?,args),
            "gig"=>crate::gig::run(self.device()?,args),
            "practice"=>crate::practice::run(self.device()?,args),
            "audition"=>{
                if text(args,"action")=="reveal" {
                    let status=self.device()?.post("audition",&json!({"action":"status"}))?;
                    if status["comparison"]["vote"].is_null() {
                        return Err("Ask the player to choose first: A, B, C, Tie or None. Send the choice with vote, then reveal. A blind test tells nothing once the names are known.".into());
                    }
                }
                let mut result=self.device()?.post("audition",args)?;
                // Previews only play in the local comparison. Keep playback local to the browser.
                if let Some(takes)=result.get_mut("comparison").and_then(|c|c.get_mut("takes")).and_then(Value::as_array_mut){
                    for take in takes {
                        if let Some(fields)=take.as_object_mut(){fields.remove("url");}
                    }
                }
                if let Some(obj)=result.as_object_mut(){
                    obj.remove("gear");
                    if text(args,"action")!="status"{
                        obj.remove("sounds");obj.remove("recordings");obj.remove("phrases");
                    }
                }
                Ok(result)
            }
            "look" => self.look(args),
            "timeline" => crate::session::timeline(self.device()?,args),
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
                let saved = self.device()?.get(&format!("presets/rigs/{revision}"))?;
                // The chain only decides how far down the note goes.
                let recipe = if args["scene"].is_string(){Value::Null}else{
                    self.open_recipe(&revision, &saved["manifest"])
                        .map_or(Value::Null, |(recipe, _)| recipe)
                };
                notes::add(self.device()?, args, &recipe)
            }
            "send_song" => {
                let code = self.upload_code.clone();
                crate::send_song::run(self.device()?, code.as_ref(), args)
            }
            "prepare_song" => songs::prepare(self.device()?, args),
            "archive_preset" => self.archive(args),
            "load_preset" => self.load_preset(args),
            "play_scene" => self.play_scene(args),
            "adjust" => self.adjust(args),
            "undo" => self.undo(args),
            "morph" => morph::run(self.device()?, args),
            "save_changes" => self.save_changes(args),
            "app" if app::is_change(args) && self.access < Access::Play => {
                Err("Reading is allowed for this connection, but changes need Play.".into())
            }
            "app" => app::run(self.device()?, args),
            _ => Err(format!("No tool {name}")),
        }
    }

    fn look(&mut self, args: &Value) -> Result<Value, String> {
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
        let interface = device
            .get("native/defaults")
            .map(|d| Interface::read(&d))
            .unwrap_or_default();
        // A rig has hundreds of them, and most questions need none.
        let controls = if args["controls"] == true || controls.is_empty() {
            json!(controls)
        } else {
            json!(format!(
                "{} live controls. Send controls: true for their IDs and values, before adjust.",
                controls.len()
            ))
        };
        Ok(json!({
            "state": rig["phase"], "error": rig["error"], "preset": name, "revision": playing, "unsaved_changes": unsaved(&rig, &Value::Null).is_err(),
            "scene": control["scene"], "scenes": scene_names(control), "morph": control["morph"], "loaded_rigs": list(control, "prepared").len(),
            "bank": loading(device), "captures": drive::playing(control), "interface": interface.describe(),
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
        // The Library may show another title than the preset's own file.
        for rig in &mut rigs {
            let shown = list(&catalog, "items")
                .iter()
                .find(|i| i["kind"] == "rig" && i["id"] == rig["revision"]);
            if let Some(name) = shown.and_then(|i| i["name"].as_str()) {
                rig["name"] = json!(name);
            }
        }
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
        let exact = best(&mut found, query);
        let total = found.len();
        Ok(
            json!({"matches": total, "exact_name": exact, "presets": found.into_iter().take(limit(args, 12)).map(|(_, p)| p).collect::<Vec<_>>(),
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
            && let Ok((mut recipe, notes)) = self.open_recipe(&revision, &saved["manifest"])
        {
            let name = self.shown_name(&revision, &saved["manifest"])?;
            recipe["name"] = json!(name);
            let chain = recipe::sketch(&recipe, &self.shelf(String::new()));
            let review =
                crate::review::review(&recipe, &saved["manifest"], &self.shelf(String::new()));
            let player_notes = notes::read(self.device()?, &revision, &saved["manifest"]);
            return Ok(
                json!({"name": name, "chain": chain, "recipe": recipe, "notes": notes, "review": review, "player_notes": player_notes}),
            );
        }
        let name = self.shown_name(&revision, &saved["manifest"])?;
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
        Ok(json!({"name": name, "blocks": blocks, "scenes": scenes, "wires": wires}))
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
                    let points = effect_score(p, query);
                    if (!query.is_empty() && points == 0) || recipe::plugin_problem(p).is_some() {
                        return None;
                    }
                    Some((points, p))
                })
                .collect();
            found.sort_by_key(|(points, p)| effect_order(*points, p));
            let most_points = found.first().map_or(0, |(points, _)| *points);
            found.retain(|(points, _)| points * 2 >= most_points);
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
                let own = guide::own(text(p, "uri"));
                // Oxidal's own descriptions say how to set the effect, so they stay whole.
                let about = short(text(p, "comment"), if own.is_some() { 900 } else { 200 });
                let mut entry = json!({"effect": p["uri"], "name": p["name"], "type": p["category"], "maker": p["author"], "about": about, "in_oxidal_presets": guide::EFFECTS[text(p, "uri")], "controls": controls});
                if let Some(facts) = own.and_then(|name| guide::PEDALS.get(name)) {
                    entry["facts"] = facts.clone();
                    // Only for the search.
                    entry["facts"].as_object_mut().map(|all| all.remove("words"));
                }
                entry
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
        best(&mut found, query);
        let total = found.len();
        let mut gear: Vec<Value> = found.into_iter().take(most).map(|(_, g)| g).collect();
        self.load_interface();
        // Each level is read from its file, so a long list leaves them out.
        if total <= 20 || most <= 20 {
            for g in &mut gear {
                if ["cab", "space"].contains(&text(g, "type")) {
                    continue;
                }
                let id = text(g, "gear").to_owned();
                if let Some(level) = self.recorded(&id) {
                    g["recorded_at_dbu"] = drive::recorded(level);
                    if let Some(level) = level {
                        g["match_drive_db"] = json!(self.interface.change(level));
                    }
                }
            }
        }
        let mut answer =
            json!({"matches": total, "gear": gear, "interface": self.interface.describe()});
        // A search for a rotary or a delay must not read as "nothing here"
        // because the match is an effect and not a capture.
        if kind.is_empty() && !query.is_empty() {
            self.load_plugins()?;
            let mut effects: Vec<_> = self
                .plugins
                .iter()
                .flatten()
                .filter(|p| recipe::plugin_problem(p).is_none())
                .map(|p| (effect_score(p, query), p))
                .filter(|(points, _)| *points > 0)
                .collect();
            effects.sort_by_key(|(points, p)| effect_order(*points, p));
            let most_points = effects.first().map_or(0, |(points, _)| *points);
            effects.retain(|(points, _)| points * 2 >= most_points);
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
        let mine = edit::is_mine(manifest);
        // Changes to an older version would silently drop what was saved since,
        // also by the player. Without changes, it goes back to that version.
        let changes = list(args, "changes");
        let goes_back = changes.is_empty() && args["name"].is_null();
        let newest = match mine && args["as_copy"] != true {
            true if goes_back => self.current(text(manifest, "id"))?,
            true => {
                self.still_newest(&revision, manifest)?;
                None
            }
            false => None,
        }
        .unwrap_or_else(|| revision.clone());
        let (mut recipe, lost) = self.open_recipe(&revision, manifest)?;
        let shown = self.shown_name(&revision, manifest)?;
        // Saving over a preset must not lose a setting of the player's.
        let in_place = mine && lost.is_empty() && args["as_copy"] != true;
        recipe["name"] = json!(edit::name_for(&shown, in_place));
        edit::patch(&mut recipe, changes)?;
        if in_place {
            recipe["replaces"] = json!(newest);
        } else {
            self.without_ids(&mut recipe);
        }
        if let Some(name) = args["name"].as_str() {
            recipe["name"] = json!(name);
        } else if !in_place && recipe["name"] == shown.as_str() {
            // Two presets with one name cannot be told apart in the Library.
            recipe["name"] = json!(format!("{shown} copy"));
        }
        let only_check = args["only_check"] == true;
        let mut result = self.save(
            &recipe,
            only_check,
            (!in_place).then_some(revision.as_str()),
        )?;
        let wanted = text(&recipe, "name").trim().to_owned();
        if in_place && result["saved"] == true {
            let new = text(&result, "revision").to_owned();
            self.retitle(&new, &wanted)?;
        }
        if let Some(notes) = result["notes"].as_array_mut() {
            if mine && !lost.is_empty() {
                notes.push(json!("This became a copy, because saving over the original would lose what is named below."));
            }
            notes.extend(lost.into_iter().map(Value::from));
            notes.extend(edit::opening_note(manifest, &recipe).map(Value::from));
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
        result["before"] = json!(if in_place { newest } else { revision });
        Ok(result)
    }
    /// Another program or the player can save a preset while an assistant still
    /// works from the version it read.
    fn still_newest(&mut self, revision: &str, manifest: &Value) -> Result<(), String> {
        match self.current(text(manifest, "id"))? {
            Some(newest) if newest != revision => Err(format!(
                "{} was saved again after the version you gave, so nothing was changed. Read the newest one, {newest}, with read_preset and make the change there. To go back to the older version instead, call edit_preset with it and with no changes.",
                text(manifest, "name")
            )),
            _ => Ok(()),
        }
    }
    /// The name in the Library. A rename there leaves the preset's file as it was.
    fn shown_name(&mut self, revision: &str, manifest: &Value) -> Result<String, String> {
        let catalog = self.device()?.get("presets/catalog")?;
        let item = list(&catalog, "items")
            .iter()
            .find(|item| item["kind"] == "rig" && item["id"] == revision);
        Ok(item
            .map(|item| text(item, "name"))
            .filter(|name| !name.is_empty())
            .unwrap_or(text(manifest, "name"))
            .to_owned())
    }
    /// A title that was given in the Library stays with the next version, so a new
    /// one must be set there too.
    fn retitle(&mut self, revision: &str, wanted: &str) -> Result<(), String> {
        let device = self.device()?;
        let catalog = device.get("presets/catalog")?;
        let shows = list(&catalog, "items")
            .iter()
            .any(|item| item["kind"] == "rig" && item["id"] == revision && item["name"] != wanted);
        if !shows {
            return Ok(());
        }
        device.post(
            "presets/catalog",
            &json!({"expected_revision": catalog["revision"], "entry_kind": "rig", "id": revision,
                "action": {"kind": "rename", "name": wanted}}),
        )?;
        Ok(())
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
        let boosts = self.device()?.get("boosts")?;
        let (mut recipe, notes) = edit::open(manifest, &self.shelf(String::new()))?;
        edit::scene_levels(&mut recipe, text(manifest, "id"), &boosts["boosts"]);
        Ok((recipe, notes))
    }
    pub(crate) fn shelf(&self, profile: String) -> Shelf<'_> {
        static EMPTY: BTreeMap<String, Capture> = BTreeMap::new();
        Shelf {
            captures: self.captures.as_ref().unwrap_or(&EMPTY),
            plugins: self.plugins.as_deref().unwrap_or(&[]),
            profile,
            interface: self.interface,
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
                self.still_newest(old, &manifest)?;
                Some((old.to_owned(), manifest))
            }
            None => None,
        };
        let profile = text(&self.device()?.get("presets/rigs")?, "native_profile").to_owned();
        self.load_interface();
        let matched: Vec<String> = recipe::blocks(recipe)
            .iter()
            .filter(|b| b["match_drive"] == true)
            .filter_map(|b| b["gear"].as_str().map(str::to_owned))
            .collect();
        let said: Vec<String> = matched
            .iter()
            .filter_map(|gear| match self.recorded(gear)? {
                Some(level) => Some(format!(
                    "match_drive changes the level into {gear} by {} dB, for an interface at {} dBu{}.",
                    self.interface.change(level),
                    drive::dbu(self.interface.value),
                    if self.interface.set { "" } else { ", which is assumed" }
                )),
                None => Some(format!(
                    "{gear} doesn't store the level it was recorded at, so match_drive changes nothing."
                )),
            })
            .collect();
        let shelf = self.shelf(profile);
        let id = match &old {
            Some((_, manifest)) => text(manifest, "id").to_owned(),
            None => new_id()?,
        };
        let (mut request, lifts, mut notes) = recipe::build(recipe, &shelf, &id)?;
        notes.extend(said);
        let chain = recipe::sketch(recipe, &shelf);
        let review = crate::review::review(recipe, &Value::Null, &shelf);
        // An edit does not turn the player's own preset into a program's.
        if old.as_ref().is_none_or(|(_, m)| recipe::is_built(m)) {
            let mut new: Value = serde_json::from_str(text(&request, "manifest_json"))
                .map_err(|why| why.to_string())?;
            new["extensions"][recipe::RECIPE][recipe::BUILT] = json!(true);
            request["manifest_json"] = json!(new.to_string());
        }
        // Oxidal then keeps the place in set lists, the foot switches and the
        // version before, and refuses when another screen saved in between.
        if let Some(from) = old.as_ref().map(|(old, _)| old.as_str()).or(copied) {
            request["source"] = json!({"kind": "rig", "id": from});
        }
        if only_check {
            return Ok(
                json!({"valid": true, "saved": false, "chain": chain, "notes": notes, "review": review}),
            );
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
            json!({"saved": true, "revision": revision, "name": saved["manifest"]["name"], "chain": chain, "notes": notes, "review": review,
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
        if !recipe::is_built(&manifest) {
            return Err("Only presets that a program made can be archived here. The player can archive others in Oxidal.".into());
        }
        if self.device()?.get("rig-audio")?["configured"]["revision"] == revision.as_str() {
            return Err("That preset is playing. Load another one first.".into());
        }
        let name = self.shown_name(&revision, &manifest)?;
        self.set_hidden(&revision)?;
        Ok(
            json!({"archived": name, "note": "It is not deleted. The player can bring it back from the Library archive."}),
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
        let stuck = state["progress"]["error"]
            .as_str()
            .filter(|_| !running && scenes.is_empty());
        let finished = !running
            && stuck.is_none()
            && (scenes.len() >= names.len() || !list(&state["progress"], "failed").is_empty());
        let next = match stuck {
            Some(why) => format!(
                "Oxidal cannot measure this preset now: {why}. Tell the player. Calling check_preset again does not help until that is solved."
            ),
            None if finished => String::new(),
            None => "Still measuring. Call check_preset again now. It waits by itself, so do not sleep first.".into(),
        };
        let nodes = list(&manifest["oxidal"]["graph"], "nodes");
        let count = |kind: &str| nodes.iter().filter(|n| text(n, "kind") == kind).count();
        Ok(json!({
            "name": manifest["name"],
            "finished": finished,
            "next": next,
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
        // Taste notes are written here, outside the preset API's Protect check.
        match self.device()?.get("protect")?["on"].as_bool() {
            Some(false) => {}
            Some(true) => return Err("Protect is on. The taste note was not saved.".into()),
            None => return Err("Could not check Protect. The taste note was not saved.".into()),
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
        unsaved(&rig, args)?;
        unsaved_waiting(&rig, args, |_| true)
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
        // Forgotten only once another preset plays, so that a failure keeps them.
        let mut aside = self.aside.clone();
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
        unsaved(&rig, args)?;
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
            self.aside.clear();
            return Ok(json!({"playing": name, "switched": "without a gap"}));
        }
        // Without quick, the daemon keeps the changes of all but the preset that
        // starts again from its saved version.
        unsaved_waiting(&rig, args, |waiting| quick || waiting == revision)?;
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
                self.aside.clear();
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
                if !list(&before, "prepared").is_empty() {
                    self.aside.clear();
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
        let scenes = list(&control["scenes"], "scenes");
        if scenes.is_empty() {
            return Err("Nothing with scenes is playing. Use load_preset first.".into());
        }
        let scene = scenes
            .iter()
            .find(|s| text(s, "name").eq_ignore_ascii_case(wanted) || text(s, "id") == wanted)
            .ok_or_else(|| {
                let names: Vec<_> = scenes.iter().map(|s| text(s, "name")).collect();
                format!(
                    "The playing preset has no scene \"{wanted}\". It has: {}",
                    names.join(", ")
                )
            })?
            .clone();
        device.post("rig-audio", &json!({"session": rig["session"], "expected_revision": rig["revision"], "action": {"kind": "scene", "command": {
            "session": control["session"], "expected_revision": control["revision"], "scene": scene["id"]}}}))?;
        let lost = unsaved(&rig, &Value::Null).is_err();
        self.scene = Some((text(control, "session").into(), text(&scene, "id").into()));
        Ok(json!({"scene": scene["name"], "note": if lost {
            "There were unsaved knob changes. Those that this scene sets are back at its saved values, and the others stay as they were turned. Tell the player."
        } else { "" }}))
    }

    // Use the revisions of the exact snapshot we checked. A fresh read here
    // could silently replace a newer edit with our old value.
    fn set(&mut self, rig: &Value, target: &Value, value: f64) -> Result<(Value, u64), String> {
        let control = &rig["control"];
        if control["scene_transitioning"] == true {
            return Err("Wait for the scene change to finish before adjusting a control.".into());
        }
        let revision = control["revision"]
            .as_u64()
            .and_then(|r| r.checked_add(1))
            .ok_or("Cannot confirm the current control revision. Check the rig.")?;
        let after = self.device()?.post("rig-audio", &json!({"session": rig["session"], "expected_revision": rig["revision"], "action": {"kind": "control", "command": {
            "session": control["session"], "expected_revision": control["revision"], "target": target, "value": value}}}))?;
        // The API reads the rig again after the write. Another edit may
        // already have landed, or a sleeping branch may still be waking.
        let read = &after["control"];
        let actual = list(read, "controls")
            .iter()
            .find(|c| c["target"] == *target)
            .and_then(|c| c["value"].as_f64());
        if after["session"] != rig["session"]
            || read["session"] != control["session"]
            || read["source_revision"] != control["source_revision"]
            || read["revision"].as_u64() != Some(revision)
            || read["scene_transitioning"] == true
            || !(actual == Some(value) || actual == Some(f64::from(value as f32)))
        {
            return Err("The device accepted the command but the change could not be confirmed. Check the rig before trying again.".into());
        }
        Ok((after, revision))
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
        let checkpoint = new_id()?;
        let (after, revision) = self.set(&rig, &held["target"], value)?;
        if self
            .undo
            .last()
            .is_some_and(|entry| !entry.matches(&rig["control"]))
        {
            self.undo.clear();
        }
        let now = list(&after["control"], "controls")
            .iter()
            .find(|c| c["target"] == held["target"])
            .cloned()
            .unwrap_or(Value::Null);
        let applied = now["value"].as_f64().ok_or(
            "The device accepted the change but did not report the new value. Check the rig before trying again."
        )?;
        self.undo.push(Undo {
            checkpoint: checkpoint.clone(),
            revision,
            session: session.to_owned(),
            source: text(&rig["control"], "source_revision").to_owned(),
            scene: after["control"]["scene"].as_str().map(str::to_owned),
            applied,
            target: held["target"].clone(),
            was,
            label: text(&held, "label").into(),
        });
        Ok(
            json!({"control": held["label"], "was": was, "was_shown": held["display"], "now": now["value"], "now_shown": now["display"],
            "checkpoint": checkpoint, "note": "Live change only. Pass this checkpoint to undo to put it back."}),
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
        // A live export finishes asynchronously. Capture its old version before
        // requesting the export and confirm only the worker's completed save.
        let export = if let Some(file) = &device.recording {
            let mut next = manifest.clone();
            next["name"] = json!(name);
            let from = if copy {
                Value::Null
            } else {
                json!({"kind":"rig","id":latest})
            };
            let entry = crate::session_presets::capture(
                device,
                "presets/rigs",
                &json!({"source":from,"manifest_json":next.to_string(),"version_target":action["target"]}),
            )?;
            let index = crate::session::intent(file, entry.clone())?;
            Some((file, index, entry))
        } else {
            None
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
        if let Some((file, index, mut entry)) = export {
            if save["source_session"] != control["session"] {
                return Err(
                    "The export belongs to another live session. Review the saved version.".into(),
                );
            }
            let document = device.get(&format!("presets/rigs/{revision}"))?;
            if copy {
                let id = document["manifest"]["id"]
                    .as_str()
                    .ok_or("Missing saved preset ID.")?;
                if id == text(&manifest, "id") {
                    return Err("Cannot confirm the new copy. Review it in Mine.".into());
                }
                entry["request"]["id"] = json!(id);
                entry["target"] = json!(format!("preset:{id}"));
            }
            let saved = crate::session_presets::confirm(device, &entry, &document)?;
            crate::session::complete_export(file, index, entry, saved)?;
        }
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
    fn undo(&mut self, args: &Value) -> Result<Value, String> {
        let last = self.undo.last().ok_or("There is nothing to undo.")?.clone();
        if let Some(id) = args.get("checkpoint")
            && id.as_str() != Some(&last.checkpoint)
        {
            return Err(
                "That checkpoint is no longer the latest adjustment. Preview undo first.".into(),
            );
        }
        let preview = match args.get("preview") {
            None => false,
            Some(flag) => flag.as_bool().ok_or("Use true or false for preview.")?,
        };
        let rig = self.device()?.get("rig-audio")?;
        let control = &rig["control"];
        if text(control, "session") != last.session {
            return Err("Another preset or session is playing. No control changed.".into());
        }
        if !last.matches(control) {
            return Err(
                "The playing sound changed. Check the preset and scene before undoing.".into(),
            );
        }
        let current = list(control, "controls")
            .iter()
            .find(|c| c["target"] == last.target)
            .and_then(|c| c["value"].as_f64());
        if current != Some(last.applied) {
            return Err(
                "That control changed after the adjustment. Its current value was left alone."
                    .into(),
            );
        }
        if preview {
            return Ok(json!({"checkpoint": last.checkpoint, "control": last.label,
                "from": last.applied, "to": last.was, "scope": "One live adjustment only"}));
        }
        let (response, revision) = self.set(&rig, &last.target, last.was)?;
        let restored = list(&response["control"], "controls")
            .iter()
            .find(|c| c["target"] == last.target)
            .and_then(|c| c["value"].as_f64());
        if restored != Some(last.was) {
            return Err("The device did not confirm the restored value. Check the rig.".into());
        }
        self.undo.pop();
        if let Some(previous) = self.undo.last_mut() {
            previous.revision = revision;
        }
        Ok(json!({"undone": last.label, "checkpoint": last.checkpoint,
            "now": last.was, "more_to_undo": self.undo.len()}))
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
    let changed = control["modified"] == true
        && control["matches_saved_scene"] != true
        && rig["save"]["holds_playing"] != true;
    if changed && args["discard_unsaved"] != true {
        return Err("The playing preset has unsaved changes. Put the ones to keep in the preset with edit_preset, or ask the player whether to lose them, then send discard_unsaved.".into());
    }
    Ok(())
}
/// The other loaded presets can hold changes too. Once set aside, those are only
/// in the memory of this program.
fn unsaved_waiting(rig: &Value, args: &Value, leaves: impl Fn(&str) -> bool) -> Result<(), String> {
    let changed: Vec<_> = list(&rig["control"], "prepared")
        .iter()
        .filter(|p| p["modified"] == true && leaves(text(p, "revision")))
        .map(|p| text(p, "name"))
        .collect();
    if changed.is_empty() || args["discard_unsaved"] == true {
        return Ok(());
    }
    Err(format!(
        "Other loaded presets have unsaved changes: {}. This would take them out of the loaded presets, and the changes could be lost. Ask the player to save them in Oxidal first, or whether to lose them, then send discard_unsaved.",
        changed.join(", ")
    ))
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
/// How far the presets have loaded. The list of presets only matters while
/// they load or after one failed. Empty on an Oxidal that does not report it.
fn loading(device: &Device) -> Value {
    let mut bank = device.get("rig-audio/bank").unwrap_or_default();
    if matches!(text(&bank, "state"), "ready" | "idle")
        && let Some(fields) = bank.as_object_mut()
    {
        fields.remove("presets");
    }
    bank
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
    pub fn describe(&self, access: Access) -> Value {
        let mut input: Value = match self.name {
            "tone" => crate::tone::schema(),
            "arrange" => crate::arrange::schema(),
            "gig" => crate::gig::schema(),
            "practice" => crate::practice::schema(),
            _ => serde_json::from_str(self.input).unwrap_or(json!({"type": "object"})),
        };
        // A listed tool can mix reads and writes. Describe only the arguments
        // available on this connection. Dispatch still checks every call.
        if access < Access::Play
            && let Some(fields) = input["properties"].as_object_mut()
        {
            match self.name {
                "timeline" => {
                    fields.remove("save");
                }
                "app" => {
                    fields.remove("request");
                }
                "listen" => {
                    fields.remove("record");
                    if access == Access::Look
                        && let Some(sound) = fields.get_mut("sounds")
                        && let Some(options) = sound["items"]["properties"].as_object_mut()
                    {
                        options.remove("keep");
                    }
                }
                "build_preset" | "edit_preset" => {
                    fields.remove("play");
                    fields.remove("discard_unsaved");
                }
                _ => {}
            }
        }
        if access >= Access::Create
            && matches!(
                self.name,
                "send_song"
                    | "prepare_song"
                    | "practice"
                    | "audition"
                    | "listen"
                    | "remember_taste"
                    | "app"
                    | "morph"
                    | "load_preset"
                    | "play_scene"
                    | "save_changes"
                    | "adjust"
                    | "undo"
                    | "build_preset"
                    | "edit_preset"
            )
        {
            input["properties"]["confirm_consequences"] = json!({"type":"boolean","description":"Only after the player agrees to the effect that a refusal named, in an open session. Saving a preset without play, listening to presets and adding a song need no confirmation."});
        }
        let read_only = match self.name {
            "tone" | "arrange" | "gig" => true,
            "timeline" => access < Access::Play,
            "listen" => access == Access::Look,
            "app" => access < Access::Play,
            _ => self.access == Access::Look,
        };
        let destructive = self.access == Access::Play
            || matches!(
                self.name,
                "archive_preset" | "session" | "audition" | "practice"
            )
            || (self.name == "timeline" && access == Access::Play)
            || (access == Access::Play
                && matches!(self.name, "app" | "listen" | "build_preset" | "edit_preset"));
        json!({"name": self.name, "description": self.about, "inputSchema": input, "annotations": {
            "readOnlyHint": read_only, "destructiveHint": destructive, "openWorldHint": false}})
    }
}
const BY_REVISION: &str = r##"{"type":"object","properties":{"revision":{"type":"string","description":"The preset's 64 character revision"}},"required":["revision"]}"##;
const NOTHING: &str = r##"{"type":"object","properties":{}}"##;
pub const LIST: &[Tool] = &[
    Tool {
        name: "practice",
        access: Access::Create,
        about: "Review timing, pick a take and tempo for the next exercise, or compare a queue of three-sound rounds locally. Use audition to vote and reveal each round. Review before advancing or discarding.",
        input: NOTHING,
    },
    Tool {
        name: "gig",
        access: Access::Create,
        about: "Check a set for rehearsal, inspect a soundcheck interval, review recorded changes or preview library maintenance. No changes or playback.",
        input: NOTHING,
    },
    Tool {
        name: "arrange",
        access: Access::Create,
        about: "Inspect a song and plan changes by time or beat, including scene morphs. Preview transitions and review timeline_args before saving separately with timeline and Play access.",
        input: NOTHING,
    },
    Tool {
        name: "tone",
        access: Access::Create,
        about: "Explore measured sounds after reveal, compare revisions, plan repairs, check a backing mix, match reference sections, translate photo observations or export recipes. Review proposals before building.",
        input: NOTHING,
    },
    Tool {
        name: "audition",
        access: Access::Create,
        about: "Use status to list saved sounds, dry recordings, taste notes and the current comparison. Inspect a labelled passage, then start three matched anonymous takes. Poll status. Play locally in DI and reamps. Use the comparison id to vote before reveal, keep a new Mine copy, retry or discard. Only save_preference turns a vote into a taste note. Use preference IDs to correct or forget. Reset removes all taste notes.",
        input: r##"{"type":"object","properties":{"id":{"type":"string"},"name":{"type":"string"},"preference":{"type":"string"},"choice":{"type":"string"},"context":{"type":"string"},"guitar":{"type":"string"},"reason":{"type":"string"},"text":{"type":"string"},"action":{"type":"string","enum":["status","inspect","start","cancel","retry","vote","reveal","keep","discard","save_preference","correct","forget","reset"]},"label":{"type":"string","enum":["A","B","C","Tie","None"]},"confirm":{"type":"boolean","description":"Required for vote, reveal, keep, discard, and all saved taste changes. Ask first."},"scenes":{"type":"array","items":{"type":"string"},"description":"IDs of scenes to copy. Omit for the entire preset."},"sounds":{"type":"array","minItems":3,"maxItems":3,"description":"Original first, then two alternatives. Use status IDs.","items":{"type":"object","required":["revision"],"properties":{"revision":{"type":"string"},"family":{"type":"string"},"version":{"type":"string"},"scene":{"type":"string"}}}},"passage":{"type":"object","required":["recording","guitar","pickup","tuning","level","passage","start","seconds"],"properties":{"recording":{"type":"string"},"guitar":{"type":"string"},"pickup":{"type":"string"},"tuning":{"type":"string"},"level":{"type":"string"},"passage":{"type":"string"},"start":{"type":"number","minimum":0},"seconds":{"type":"number","minimum":2,"maximum":20}}}},"required":["action"]}"##,
    },
    Tool {
        name: "session",
        access: Access::Create,
        about: "Begin a durable session before editing. Checkpoint before a group of changes. Preview all changes for keep or discard, or preview a checkpoint ID to undo changes since it. Show conflicts and permanent effects to the player. Only after confirmation pass the returned review ID. After interruption use status, preview, then resume. Live control Undo is separate.",
        input: r##"{"type":"object","required":["action"],"properties":{"action":{"type":"string","enum":["begin","status","checkpoint","preview","undo","discard","resume","keep"]},"name":{"type":"string"},"checkpoint":{"type":"string"},"review":{"type":"string"}}}"##,
    },
    Tool {
        name: "timeline",
        access: Access::Create,
        about: "Read the saved song timeline from a song or mix ID. With Play and an open session, save a reviewed replacement only if the player requests it. Use expected equal to the read revision and preserve all unaffected changes.",
        input: r##"{"type":"object","required":["source"],"properties":{"source":{"type":"string"},"save":{"type":"object","required":["expected","following","changes"],"properties":{"expected":{"type":"integer"},"following":{"type":"boolean"},"changes":{"type":"array","items":{"type":"object"}}}}}}"##,
    },
    Tool {
        name: "guide",
        access: Access::Look,
        about: "Oxidal's own reference, for choosing and explaining: NAM files and settings, what every capture and effect in Oxidal's presets sounds like and the values they use, chain and scene patterns, the preset format, each Oxidal effect, CPU, MIDI and the Library. Call it without a topic for the list. Read chains before a complex rig and nam before choosing sizes or levels.",
        input: r##"{"type":"object","properties":{"topic":{"type":"string"},"find":{"type":"string","description":"Only the parts with these words"}}}"##,
    },
    Tool {
        name: "look",
        access: Access::Look,
        input: r##"{"type":"object","properties":{"controls":{"type":"boolean","description":"Also every live control with its ID, value and range. adjust needs these IDs"}}}"##,
        about: "What is playing on the Oxidal device now: preset, scenes, load, and how far the Gapless Bank has loaded. captures says how hard each one is driven. Send controls: true for the live controls too.",
    },
    Tool {
        name: "find_preset",
        access: Access::Look,
        about: "Searches the presets on the device. Results are ranked by how many of your words match, across names, genres, techniques, gear and written notes on what inspired each one. A player or band is rarely named, so describe the sound and gear instead, then judge the inspiration text yourself. A full title finds that preset alone, and exact_name says whether there is one. Presets that AI programs made are in Mine.",
        input: r##"{"type":"object","properties":{"query":{"type":"string"},"mine":{"type":"boolean","description":"Only the player's own presets"},"genre":{"type":"string"},"technique":{"type":"string"},"limit":{"type":"integer"}}}"##,
    },
    Tool {
        name: "read_preset",
        access: Access::Look,
        input: r##"{"type":"object","properties":{"revision":{"type":"string","description":"The preset's 64 character revision"},"raw":{"type":"boolean","description":"The stored wiring instead of the recipe"}},"required":["revision"]}"##,
        about: "Opens one preset as a recipe, with a one-line drawing of its chain: every block, path, setting and scene. The recipe can be changed with edit_preset or sent to build_preset. Send raw for the stored wiring. Read a good preset before building something similar. review lists what is worth a second look in the layout and settings, such as a gate after a reverb or two scenes that are the same, with one thing to try. An empty list is not praise: only listening tells how it sounds.",
    },
    Tool {
        name: "find_gear",
        access: Access::Look,
        about: "Lists amps, cabinets, pedals and effects that are on the device. Captures are fixed snapshots of real gear at one setting. Effects have knobs that scenes can change. Oxidal's own effects come with facts: where each belongs, latency, tails, stereo, what to watch for and the controls to try first. If something is missing, tell the player what to look for; nothing is downloaded. recorded_at_dbu is the input level a capture's file stores, or unknown; never estimate it.",
        input: r##"{"type":"object","properties":{"kind":{"type":"string","enum":["amp","amp-cab","pedal","cab","space","effect"],"description":"amp needs a cab after it. amp-cab includes its cab."},"query":{"type":"string"},"limit":{"type":"integer"},"controls":{"type":"boolean","description":"false leaves out the knobs of effects, for a shorter list"}}}"##,
    },
    Tool {
        name: "build_preset",
        access: Access::Create,
        about: "Saves a new preset from a recipe. It never changes an existing preset, and changes what is playing only with play. The name is kept exactly as you send it. Sound goes through before, then the paths side by side, then after. Each scene says how loud each path is, so a scene can use one path or blend several. Put drives in paths and a shared amp, its cab, delay and reverb in after. To change amp between scenes, put each amp and its cab in its own path. The answer's review lists what is worth a second look; fix it, or say why it is meant. Use the title that the player asks for. Without one, name the preset for its sound, not for a player or band.",
        input: r##"{"type":"object","required":["recipe"],"properties":{"play":{"type":"boolean","description":"Also make it the current preset in the Rig view, on the same scene as before. Only when the player asked to hear it."},"discard_unsaved":{"type":"boolean","description":"With play: only after the player agreed to lose unsaved live changes"},"only_check":{"type":"boolean","description":"Check the recipe without saving"},"recipe":{"type":"object","required":["name","scenes"],"properties":{
"name":{"type":"string"},"why":{"type":"string","description":"One or two sentences on the choices, shown to the player"},"genres":{"type":"array","items":{"type":"string"}},
"before":{"type":"array","items":{"$ref":"#/$defs/block"}},"paths":{"type":"object","description":"Path name to its blocks in order, or to {blocks, level, pan, flip, delay_ms}. flip turns the polarity over and delay_ms holds the path back, 0 to 10: they line up two amps that thin out or cancel together. An empty list is a dry path. Leave out paths for one straight chain.","additionalProperties":true},"after":{"type":"array","items":{"$ref":"#/$defs/block"}},
"scenes":{"type":"array","items":{"type":"object","required":["name"],"properties":{"name":{"type":"string"},"mix":{"type":"object","description":"Path name to level, 0 to 1.5. Paths left out are silent. Needed when there are several paths.","additionalProperties":{"type":"number"}},"blend":{"type":"object","description":"Key of a parallel block to the levels of its lanes in this scene. Also sets level controls, such as {\"Lead-feed\": {\"level\": 0.75}}"},"off":{"type":"array","items":{"type":"string"},"description":"Keys of blocks that are off in this scene"},"level_db":{"type":"number","description":"Louder or quieter than the other scenes, -12 to 12, added after the amp. 1.5 to 3 suits a lead; leave it out elsewhere."},"set":{"type":"object","description":"Block key to control values for this scene, such as the block echo with mix 20"}}}},
"any_order":{"type":"boolean","description":"Allows chains that are usually a mistake, such as two cabinets, when the player wants to experiment. The reason is then a note."},"fade_ms":{"type":"integer","description":"How long a scene change takes, 1 to 1000. 15 is instant; 600 to 1000 lets a filter or level sweep."},"replaces":{"type":"string","description":"Revision of an earlier AI preset that this one improves. The old one is archived."}}}},
"$defs":{"block":{"type":"object","properties":{"gear":{"type":"string","description":"Capture ID from find_gear, such as 104093:858617, or one starting with rig: from another preset's recipe"},"size":{"type":"string","enum":["lite","full"],"description":"Size of a NAM capture. full is closest to the gear, lite costs less. Not for cab or space."},"match_drive":{"type":"boolean","description":"Drives the capture as hard as when it was recorded, from the level its file stores and the player's interface. Off unless the player asks for it. Only in a preset with one NAM capture. Shown in Oxidal as Match original drive."},"off":{"type":"boolean","description":"Starts switched off. Needs a key."},"parallel":{"type":"object","description":"Instead of gear or effect: lanes side by side at this point. Each is a list of blocks, or {blocks, level 0 to 1.5, pan -1 to 1, flip, delay_ms}. One lane with no blocks is a level control at that point, such as {\"level\": {\"blocks\": [], \"level\": 0.75}}, from 0 to 4, where 1 changes nothing. Before an amp it sets how hard the amp is driven. Scenes change it with blend, by the key of the block.","additionalProperties":true},"effect":{"type":"string","description":"Effect ID or exact name from find_gear"},"key":{"type":"string","description":"A short name so scenes can set this effect"},"set":{"type":"object","description":"Starting values by control symbol. Choices can be given by name."}}}}}"##,
    },
    Tool {
        name: "edit_preset",
        access: Access::Create,
        about: "Changes a preset step by step: add, remove, move or swap blocks, go from one path to parallel and back, change knobs, and add, reorder or edit scenes. The player's own presets, in Mine, get a new version under the same name unless you send another, and the version before is kept: to go back, call this with the revision in before and no changes. Oxidal's and TONE3000's presets never change: they are copied to Mine first. While the player is trying a preset, send play so that each edit is heard at once. Changes are a JSON Patch (RFC 6902) on the recipe from read_preset.",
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
        input: r##"{"type":"object","properties":{"sounds":{"type":"array","maxItems":6,"items":{"type":"object","properties":{"revision":{"type":"string","description":"A saved preset"},"scene":{"type":"string","description":"Scene name. Left out: the opening scene"},"song":{"type":"string","description":"Instead of a preset: ID from find_song"},"recording":{"type":"string","description":"Another dry recording for this sound only, such as chugs for a rhythm scene. It is then not compared with the first sound"},"part":{"type":"string","enum":["guitar","bass","vocals","drums","piano","other"],"description":"One part of a split song"},"start":{"type":"number","description":"Second in the song. Left out: the part with the most playing"},"keep":{"type":"boolean","description":"Presets only: saves the processed take in Library, DI and reamps, where the player can play and download it. Only when they want it."}}}},"include":{"type":"array","items":{"type":"string","enum":["audio","picture","song_audio"]},"description":"What comes with the numbers. Usually audio: the processed sound, evenly loud. picture: energy over time and frequency, for programs that see but do not hear. song_audio: also the song itself, only when the player asks you to compare with it. Send [] for numbers only."},"recording":{"type":"string","description":"ID of a dry recording. Left out: the newest one, or a built-in test phrase when there is none"},"seconds":{"type":"number","description":"How much to play, 2 to 20. Usually 10"},"playing_db":{"type":"number","minimum":-24,"maximum":6,"description":"Presets only: plays softer or harder, in dB. Left out: 0, as a hard strum on a calibrated guitar, or as the player really played their own take. Also listen at about -10 before you trust a gate or a compressor, because soft notes must still get through."},"record":{"type":"string","enum":["start","keep","cancel"],"description":"Records the dry guitar while the player plays. Only after they say they are ready. start, let them play 10 to 15 seconds, then keep."}}}"##,
    },
    Tool {
        name: "find_song",
        access: Access::Look,
        about: "Lists the songs in Oxidal's player: their stems, backing tracks, chord sheets and any split that is running.",
        input: r##"{"type":"object","properties":{"query":{"type":"string","description":"Part of the title"}}}"##,
    },
    Tool {
        name: "send_song",
        access: Access::Create,
        about: "Puts audio from the player's computer into Oxidal, as WAV or MP3: a song, backing track or stems for the Player, or a dry guitar take for listen, tone and audition. Use it for audio the player has or that this program made. No audio goes through the conversation: give each file's name and exact size, and this returns a command that sends it, to run on that computer. Then call it with the uploads to see when it is ready, or to continue one that stopped. For stems, send each part as a file with stem:true, then join them with stems and a title. It never replaces or removes audio.",
        input: r##"{"type":"object","properties":{"files":{"type":"array","maxItems":6,"description":"Files to start sending","items":{"type":"object","required":["name","bytes"],"properties":{"name":{"type":"string","description":"File name without folders, ending in .wav or .mp3. It becomes the title."},"bytes":{"type":"integer","description":"Exact size"},"stem":{"type":"boolean","description":"One separate part of a song"},"dry":{"type":"boolean","description":"A guitar recorded without any amp or effect. Its level is kept, so do not make it louder: peaks near -12 dBFS suit most amps."}}}},"uploads":{"type":"array","maxItems":6,"items":{"type":"string"},"description":"Upload IDs to look at"},"copy":{"type":"boolean","description":"With uploads: keep a second copy of a file that Oxidal already has. Only if the player wants it."},"stems":{"type":"array","maxItems":6,"description":"Received parts to join into one song","items":{"type":"object","required":["part","upload"],"properties":{"part":{"type":"string","enum":["vocals","drums","bass","other","guitar","piano"]},"upload":{"type":"string"}}}},"title":{"type":"string","description":"The song's title, with one file or with stems. Without it a file's name is the title."}}}"##,
    },
    Tool {
        name: "prepare_song",
        access: Access::Create,
        about: "Gets a song ready to play along with. Oxidal's own Splitter separates it on the device, then this makes a backing track without the player's part, saves the chord sheet and joins both to a preset. Splitting takes minutes: call it again with the same values until finished is true. The song must already be in Oxidal's player, see find_song. It also works with only a chord sheet and a preset. The player's own sheets, tracks and links are never replaced.",
        input: r##"{"type":"object","properties":{"song":{"type":"string","description":"Song ID from find_song"},"without":{"type":"array","items":{"type":"string","enum":["vocals","drums","bass","other","guitar","piano"]},"description":"Parts to leave out. Usually guitar, which is what it does without this. An empty list keeps the song whole and splits nothing: use it when the song has no guitar or the player wants all of it."},"preset":{"type":"string","description":"Revision of the preset to join them to"},"chord_sheet":{"type":"object","required":["title","text"],"properties":{"title":{"type":"string"},"text":{"type":"string","description":"ChordPro made from what the player gave you, such as {start_of_verse} and [Am]words. Never write out lyrics that the player did not give."}}}}}"##,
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
        about: "Moves one of the AI presets to the Library archive. It works only on presets that a program made and does not delete them.",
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
        input: r##"{"type":"object","properties":{"preview":{"type":"boolean","description":"Show the change without applying it"},"checkpoint":{"type":"string","description":"Only undo if this is the latest adjustment"}}}"##,
        about: "Puts back one live adjustment. Preview first or pass the checkpoint returned by adjust. Stops after any other live control edit. Saved edits are outside this history.",
    },
];

#[cfg(test)]
#[test]
fn taste_notes_need_an_explicitly_unlocked_device() {
    use std::sync::Arc;

    let path = std::env::temp_dir().join(format!("oxidal-taste-{}.md", new_id().unwrap()));
    std::fs::write(&path, "- Original\n").unwrap();
    for state in [json!({"on":true}), json!({}), json!({"on":false})] {
        let unlocked = state["on"] == false;
        let setup = Setup {
            direct: Some(Arc::new(move |method, route, _| {
                assert_eq!((method, route), ("GET", "/api/v1/protect"));
                Ok((200, state.to_string()))
            })),
            taste: path.clone(),
            models: None,
        };
        let mut tools = Tools::new(Access::Create, setup);
        let result = tools.call("remember_taste", &json!({"note":"New"}));
        if unlocked {
            result.unwrap();
            assert_eq!(
                std::fs::read_to_string(&path).unwrap(),
                "- Original\n- New\n"
            );
        } else {
            assert!(result.unwrap_err().contains("Protect"));
            assert_eq!(std::fs::read_to_string(&path).unwrap(), "- Original\n");
        }
    }
    std::fs::remove_file(path).unwrap();
}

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

#[cfg(test)]
mod checkpoint_tests {
    use super::*;
    use std::sync::{Arc, Mutex};

    struct Rig {
        state: Value,
        writes: u32,
        concurrent_edit: bool,
        after_write: Option<fn(&mut Value)>,
    }

    fn example() -> (Tools, Arc<Mutex<Rig>>) {
        let rig = Arc::new(Mutex::new(Rig {
            state: json!({
                "session":"device", "revision":1,
                "control":{
                    "session":"session-a", "revision":10, "source_revision":"preset-a", "scene":"clean",
                    "controls":[
                        {"label":"Mix", "target":{"kind":"lv2", "node":"echo","symbol":"mix"}, "value":30.0},
                        {"label":"Time", "target":{"kind":"lv2", "node":"echo","symbol":"time"}, "value":100.0}
                    ]
                }
            }),
            writes: 0,
            concurrent_edit: false,
            after_write: None,
        }));
        let shared = Arc::clone(&rig);
        let setup = Setup {
            direct: Some(Arc::new(move |method, path, body| {
                assert_eq!(path, "/api/v1/rig-audio");
                let mut rig = shared.lock().unwrap();
                if method == "GET" {
                    return Ok((200, rig.state.to_string()));
                }
                assert_eq!(method, "POST");
                let request: Value = serde_json::from_str(&body.unwrap()).unwrap();
                let command = &request["action"]["command"];
                rig.writes += 1;
                if rig.concurrent_edit {
                    rig.concurrent_edit = false;
                    rig.state["control"]["controls"][0]["value"] = json!(45.0);
                    rig.state["control"]["revision"] = json!(40);
                }
                let after_write = rig.after_write.take();
                let state = &mut rig.state;
                if request["expected_revision"] != state["revision"]
                    || command["expected_revision"] != state["control"]["revision"]
                {
                    return Ok((409, json!({"error":"rig_audio_state_conflict"}).to_string()));
                }
                assert_eq!(command["target"], state["control"]["controls"][0]["target"]);
                state["revision"] = json!(state["revision"].as_u64().unwrap() + 1);
                state["control"]["revision"] =
                    json!(state["control"]["revision"].as_u64().unwrap() + 1);
                state["control"]["controls"][0]["value"] = command["value"].clone();
                state["control"]["scene"] = if command["value"] == 30.0 {
                    json!("clean")
                } else {
                    Value::Null
                };
                if let Some(edit) = after_write {
                    edit(state);
                }
                Ok((200, state.to_string()))
            })),
            ..Default::default()
        };
        (Tools::new(Access::Play, setup), rig)
    }

    fn adjust(tools: &mut Tools) -> Value {
        tools
            .call("adjust", &json!({"control":"lv2:echo/mix","change":5}))
            .unwrap()["checkpoint"]
            .clone()
    }

    #[test]
    fn a_blind_test_stays_blind_until_the_player_has_chosen() {
        let voted = Arc::new(Mutex::new(false));
        let device = voted.clone();
        let setup = Setup {
            direct: Some(Arc::new(move |_, path, body| {
                if path != "/api/v1/audition" {
                    return Ok((200, r#"{"on":false}"#.into()));
                }
                let asked: Value = serde_json::from_str(&body.unwrap()).unwrap();
                let vote = device.lock().unwrap().then_some("A");
                assert!(asked["action"] == "status" || vote.is_some());
                Ok((200, json!({"comparison":{"vote":vote}}).to_string()))
            })),
            ..Default::default()
        };
        let mut tools = Tools::new(Access::Play, setup);
        let reveal = json!({"action":"reveal","confirm":true});
        let why = tools.call("audition", &reveal).unwrap_err();
        assert!(why.contains("Ask the player to choose first"), "{why}");
        *voted.lock().unwrap() = true;
        tools.call("audition", &reveal).unwrap();
    }

    /// A device that plays `one` and has the presets one to four.
    fn bank(rig: Value) -> (Tools, Arc<Mutex<Value>>) {
        let rig = Arc::new(Mutex::new(rig));
        let device = rig.clone();
        let setup = Setup {
            direct: Some(Arc::new(move |method, path, body| {
                if let Some(id) = path.strip_prefix("/api/v1/presets/rigs/") {
                    return Ok((200, json!({"manifest": {"id": id, "name": id}}).to_string()));
                }
                let mut rig = device.lock().unwrap();
                if path != "/api/v1/rig-audio" {
                    return Ok((200, r#"{"on":false}"#.into()));
                }
                if method == "POST" {
                    let action =
                        serde_json::from_str::<Value>(&body.unwrap()).unwrap()["action"].clone();
                    if action["kind"] == "start" {
                        let broken = action["settings"]["revision"] == rev('4').as_str();
                        rig["configured"] = action["settings"].clone();
                        rig["phase"] = json!(if broken { "failed" } else { "running" });
                        rig["control"] = json!({"scenes": {"scenes": []}});
                    }
                }
                Ok((200, rig.to_string()))
            })),
            ..Default::default()
        };
        (Tools::new(Access::Play, setup), rig)
    }
    fn rev(n: char) -> String {
        n.to_string().repeat(64)
    }
    fn playing_one() -> Value {
        json!({"session": "s", "revision": 1, "phase": "running", "control": {"scenes": {"scenes": []}},
            "configured": {"revision": rev('1'), "recall": null, "active_position": 0, "stream": {}, "prepared": []}})
    }

    #[test]
    fn a_load_that_fails_keeps_the_presets_that_were_set_aside() {
        let (mut tools, rig) = bank(playing_one());
        let waiting = vec![json!({"revision": rev('2'), "recall": null})];
        tools.aside = waiting.clone();
        // No sound card was chosen.
        rig.lock().unwrap()["configured"]["stream"] = Value::Null;
        let load = |n: char, quick: bool| json!({"revision": rev(n), "quick": quick});
        assert!(tools.load_preset(&load('3', false)).is_err());
        assert_eq!(tools.aside, waiting);
        // The preset does not start, and the one before comes back.
        rig.lock().unwrap()["configured"]["stream"] = json!({});
        let why = tools.load_preset(&load('4', true)).unwrap_err();
        assert!(why.contains("playing again"), "{why}");
        assert_eq!(tools.aside, waiting);
        // Loading without quick brings them back, and then none wait.
        tools.load_preset(&load('3', false)).unwrap();
        assert_eq!(tools.aside, Vec::<Value>::new());
        let loaded = rig.lock().unwrap()["configured"]["prepared"].to_string();
        assert!(loaded.contains(&rev('2')) && loaded.contains(&rev('1')));
    }

    #[test]
    fn changes_in_a_waiting_preset_are_not_set_aside_without_asking() {
        let mut state = playing_one();
        state["configured"]["prepared"] = json!([{"revision": rev('2'), "recall": {"edited": 1}}]);
        state["control"]["prepared"] =
            json!([{"revision": rev('2'), "name": "Two", "modified": true, "error": null}]);
        let (mut tools, rig) = bank(state.clone());
        let quick = json!({"revision": rev('3'), "quick": true});
        let why = tools.load_preset(&quick).unwrap_err();
        assert!(why.contains("unsaved changes: Two"), "{why}");
        // Nothing was stopped, and an edit with play is refused before it saves.
        assert_eq!(*rig.lock().unwrap(), state);
        assert!(tools.may_play(&json!({"play": true})).is_err());
        assert!(tools.may_play(&json!({"play": false})).is_ok());
        // Without quick, the changes stay with their loaded preset.
        tools.load_preset(&json!({"revision": rev('3')})).unwrap();
        let loaded = rig.lock().unwrap()["configured"]["prepared"].clone();
        assert!(
            list(&json!({"all": loaded}), "all")
                .contains(&json!({"revision": rev('2'), "recall": {"edited": 1}}))
        );
        // The player agreed to lose them.
        *rig.lock().unwrap() = state;
        let agreed = json!({"revision": rev('3'), "quick": true, "discard_unsaved": true});
        assert!(tools.load_preset(&agreed).is_ok());
    }

    #[test]
    fn a_change_that_came_too_late_is_explained() {
        let setup = Setup {
            direct: Some(Arc::new(|_, path, _| {
                Ok(if path == "/api/v1/protect" {
                    (200, r#"{"on":false}"#.into())
                } else {
                    let error = "rig_audio_state_conflict; refresh status";
                    (409, json!({"error": error}).to_string())
                })
            })),
            ..Default::default()
        };
        let mut tools = Tools::new(Access::Play, setup);
        let why = tools
            .call("timeline", &json!({"source":"song"}))
            .unwrap_err();
        assert!(
            !why.contains("conflict") && why.contains("was not made"),
            "{why}"
        );
    }

    #[test]
    fn look_reports_how_far_the_bank_has_loaded() {
        for (status, state, listed) in [
            (200, "preparing", true),
            (200, "failed", true),
            (200, "ready", false),
            (404, "", false),
        ] {
            let setup = Setup {
                direct: Some(Arc::new(move |_, path, _| {
                    Ok(match path {
                        "/api/v1/rig-audio" => (200, json!({"phase":"starting"}).to_string()),
                        "/api/v1/protect" => (200, json!({"on":false}).to_string()),
                        "/api/v1/rig-audio/bank" => (
                            status,
                            json!({"state":state,"ready":8,"total":33,"elapsed_ms":1200,
                                "presets":[{"revision":"a","state":"ready"}]})
                            .to_string(),
                        ),
                        _ => (404, "{}".into()),
                    })
                })),
                ..Default::default()
            };
            let seen = Tools::new(Access::Look, setup)
                .call("look", &json!({}))
                .unwrap();
            if status == 200 {
                assert_eq!(seen["bank"]["state"], state);
                assert_eq!(seen["bank"]["ready"], 8);
            } else {
                assert!(seen["bank"].is_null());
            }
            assert_eq!(seen["bank"]["presets"].is_array(), listed);
        }
    }

    #[test]
    fn a_measurement_that_cannot_start_is_not_still_running() {
        let setup = |progress: Value| Setup {
            direct: Some(Arc::new(move |_, path, _| {
                Ok(match path {
                    "/api/v1/calibration" => (
                        200,
                        json!({"progress": progress, "entries": {}}).to_string(),
                    ),
                    _ => (200, json!({"manifest": {"name": "Verse"}}).to_string()),
                })
            })),
            ..Setup::default()
        };
        let next = |progress| {
            Tools::new(Access::Create, setup(progress))
                .check_preset(&json!({"revision": "a".repeat(64)}))
                .unwrap()
        };
        let stuck = next(
            json!({"running": false, "failed": [], "error": "Choose the input, output and buffer in Settings → Audio first"}),
        );
        assert_eq!(stuck["finished"], false);
        let said = text(&stuck, "next");
        assert!(said.contains("Choose the input") && !said.contains("Still measuring"));
    }

    #[test]
    fn a_change_to_an_outdated_version_is_refused_and_names_the_newest() {
        let (old, new) = ("a".repeat(64), "b".repeat(64));
        let (is_old, rows) = (format!("/api/v1/presets/rigs/{old}"), new.clone());
        let mut tools = Tools::new(
            Access::Create,
            Setup {
                direct: Some(Arc::new(move |method, path, _| {
                    assert_eq!(method, "GET", "nothing may be saved: {path}");
                    let manifest = json!({"id": "one", "name": "Verse", "extensions": {"urn:oxidal:authoring": {"origin": "mine"}}});
                    Ok(match path {
                        "/api/v1/presets/rigs" => (
                            200,
                            json!({"presets": [{"id": "one", "revision": rows}]}).to_string(),
                        ),
                        path if path == is_old => (200, json!({"manifest": manifest}).to_string()),
                        _ => (404, json!({"error": "not reached"}).to_string()),
                    })
                })),
                ..Setup::default()
            },
        );
        let louder = json!([{"op": "add", "path": "/scenes/0/level_db", "value": 1}]);
        for args in [
            json!({"revision": old, "changes": louder}),
            json!({"revision": old, "changes": louder, "only_check": true}),
            json!({"revision": old, "changes": [], "name": "Chorus"}),
        ] {
            let why = tools.edit_preset(&args).unwrap_err();
            assert!(why.contains("saved again") && why.contains(&new), "{why}");
        }
        // Going back and making a copy are still possible, so they get further.
        for args in [
            json!({"revision": old, "changes": []}),
            json!({"revision": old, "changes": louder, "as_copy": true}),
        ] {
            let why = tools.edit_preset(&args).unwrap_err();
            assert!(!why.contains("saved again"), "{why}");
        }
    }

    #[test]
    fn effects_are_found_by_the_words_players_use() {
        // The real names, types and descriptions, as the device lists them.
        let all: Value = serde_json::from_str(include_str!(
            "../../../packages/ui/src/patterns/oxidal-effects.fixture.json"
        ))
        .unwrap();
        let first = |query: &str| {
            let mut found: Vec<_> = all
                .as_array()
                .unwrap()
                .iter()
                .map(|p| (effect_score(p, query), p))
                .filter(|(points, _)| *points > 0)
                .collect();
            found.sort_by_key(|(points, p)| effect_order(*points, p));
            found
                .first()
                .map_or("nothing", |(_, p)| text(p, "name"))
                .to_owned()
        };
        for (query, name) in [
            ("hiss between notes", "Oxidal Gate (Stereo)"),
            ("noise gate", "Oxidal Gate (Stereo)"),
            ("mains hum", "Oxidal Hum (Stereo)"),
            ("single coil buzz", "Oxidal Hum (Stereo)"),
            ("uneven picking", "Oxidal Compressor (Stereo)"),
            ("compression", "Oxidal Compressor (Stereo)"),
            ("squash", "Oxidal Compressor (Stereo)"),
            ("muddy", "Oxidal EQ (Stereo)"),
            ("equalizer", "Oxidal EQ (Stereo)"),
            ("lost in the band", "Oxidal EQ (Stereo)"),
            ("crunch", "Oxidal Overdrive (Stereo)"),
            ("od", "Oxidal Overdrive (Stereo)"),
            ("shimmer reverb", "Oxidal Bloom (Stereo)"),
            ("slapback delay", "Oxidal Echo (Stereo)"),
            ("chorus", "Oxidal Motion (Stereo)"),
            ("auto wah", "Oxidal Wah (Stereo)"),
        ] {
            assert_eq!(first(query), name, "{query}");
        }
        assert_eq!(score("A model of a good wood amp", "od"), 0);
        assert_eq!(score("Autowah", "wah"), 1);
    }

    #[test]
    fn a_search_puts_an_exact_name_alone_and_drops_weak_matches() {
        let found = || {
            vec![
                (1, json!({"name": "Mud"})),
                (4, json!({"name": "Slow Tide B"})),
                (4, json!({"name": "Slow Tide"})),
                (2, json!({"name": "Slow Funk"})),
            ]
        };
        let mut one = found();
        assert!(best(&mut one, " slow tide "));
        assert_eq!(one.len(), 1);
        let mut some = found();
        assert!(!best(&mut some, "slow wide tide swell"));
        assert_eq!(some.len(), 3);
        assert!(!best(&mut vec![], "slow"));
    }

    #[test]
    fn look_lists_the_live_controls_only_when_asked() {
        let setup = Setup {
            direct: Some(Arc::new(|_, path, _| {
                Ok(match path {
                    "/api/v1/rig-audio" => (
                        200,
                        json!({"control":{"controls":[{"target":{"kind":"lv2","node":"echo","symbol":"mix"},"value":30.0}]}}).to_string(),
                    ),
                    "/api/v1/protect" => (200, json!({"on":false}).to_string()),
                    _ => (404, "{}".into()),
                })
            })),
            ..Default::default()
        };
        let mut tools = Tools::new(Access::Look, setup);
        let brief = tools.call("look", &json!({})).unwrap();
        assert!(text(&brief, "controls").contains("controls: true"));
        let full = tools.call("look", &json!({"controls": true})).unwrap();
        assert!(!list(&full, "controls").is_empty());
    }

    #[test]
    fn preview_and_undo_leave_another_control_alone() {
        let (mut tools, rig) = example();
        rig.lock().unwrap().state["control"]["controls"][1]["value"] = json!(400.0);
        let id = adjust(&mut tools);
        assert!(id.is_string());
        let preview = tools
            .call("undo", &json!({"preview":true,"checkpoint":id}))
            .unwrap();
        assert_eq!(preview["from"], 35.0);
        assert_eq!(preview["to"], 30.0);
        assert_eq!(rig.lock().unwrap().writes, 1);
        let restored = tools.call("undo", &json!({"checkpoint": id})).unwrap();
        assert_eq!(restored["now"], 30.0);
        assert!(tools.call("undo", &json!({"checkpoint":id})).is_err());
        let rig = rig.lock().unwrap();
        assert_eq!(rig.writes, 2);
        assert_eq!(rig.state["control"]["controls"][0]["value"], 30.0);
        assert_eq!(rig.state["control"]["controls"][1]["value"], 400.0);
    }

    #[test]
    fn preview_of_an_older_adjustment_cannot_undo_a_newer_one() {
        let (mut tools, rig) = example();
        let id = adjust(&mut tools);
        let newer = adjust(&mut tools);
        assert_ne!(newer, id);
        assert!(tools.call("undo", &json!({"checkpoint":id})).is_err());
        assert!(tools.call("undo", &json!({"preview":"true"})).is_err());
        assert_eq!(rig.lock().unwrap().writes, 2);
        // Existing clients can still undo the top entry without a checkpoint.
        assert_eq!(tools.call("undo", &json!({})).unwrap()["now"], 35.0);
        assert_eq!(
            tools.call("undo", &json!({"checkpoint":id})).unwrap()["now"],
            30.0
        );
    }

    #[test]
    fn undo_refuses_a_changed_scene_preset_or_control() {
        let (mut tools, rig) = example();
        let id = adjust(&mut tools);
        for (key, changed) in [
            ("session", json!("session-b")),
            ("source_revision", json!("preset-b")),
            ("scene", json!("lead")),
            ("scene_transitioning", json!(true)),
        ] {
            let saved = rig.lock().unwrap().state["control"][key].clone();
            rig.lock().unwrap().state["control"][key] = changed;
            assert!(tools.call("undo", &json!({"checkpoint":id})).is_err());
            rig.lock().unwrap().state["control"][key] = saved;
        }
        rig.lock().unwrap().state["control"]["controls"][0]["value"] = json!(36.0);
        assert!(tools.call("undo", &json!({"checkpoint":id})).is_err());
        assert_eq!(rig.lock().unwrap().writes, 1);
    }

    #[test]
    fn another_edit_after_preview_stops_undo_even_when_both_scenes_are_unnamed() {
        let (mut tools, rig) = example();
        let id = adjust(&mut tools);
        tools
            .call("undo", &json!({"preview":true,"checkpoint":id}))
            .unwrap();
        {
            let mut rig = rig.lock().unwrap();
            assert!(rig.state["control"]["scene"].is_null());
            rig.state["control"]["controls"][1]["value"] = json!(400.0);
            rig.state["control"]["revision"] = json!(13);
        }
        assert!(tools.call("undo", &json!({"checkpoint":id})).is_err());
        // A later confirmed edit starts a new history.
        adjust(&mut tools);
        assert_eq!(tools.call("undo", &json!({})).unwrap()["more_to_undo"], 0);
        let rig = rig.lock().unwrap();
        assert_eq!(rig.writes, 3);
        assert_eq!(rig.state["control"]["controls"][0]["value"], 35.0);
        assert_eq!(rig.state["control"]["controls"][1]["value"], 400.0);
    }

    #[test]
    fn successful_post_with_a_later_edit_neither_adds_nor_consumes_history() {
        for undo in [true, false] {
            let (mut tools, rig) = example();
            let id = adjust(&mut tools);
            rig.lock().unwrap().after_write = Some(|state| {
                state["control"]["revision"] = json!(13);
                state["control"]["controls"][0]["value"] = json!(45.0);
            });
            let result = if undo {
                tools.call("undo", &json!({"checkpoint":id}))
            } else {
                tools.call("adjust", &json!({"control":"lv2:echo/mix","change":3}))
            };
            assert!(result.unwrap_err().contains("accepted"));
            assert_eq!(tools.undo.len(), 1);
            assert_eq!(tools.undo[0].checkpoint, id.as_str().unwrap());
            assert!(tools.call("undo", &json!({})).is_err());
            let rig = rig.lock().unwrap();
            assert_eq!(rig.writes, 2);
            assert_eq!(rig.state["control"]["controls"][0]["value"], 45.0);
        }
    }

    #[test]
    fn checkpoint_needs_a_settled_readback_of_the_same_edit() {
        let edits: [fn(&mut Value); 6] = [
            |state| state["control"]["revision"] = json!(12),
            |state| state["control"]["session"] = json!("other"),
            |state| state["control"]["source_revision"] = json!("preset-b"),
            |state| state["control"]["scene_transitioning"] = json!(true),
            |state| state["control"]["controls"][0]["value"] = json!(30.0),
            |state| state["session"] = json!("other-device"),
        ];
        for edit in edits {
            let (mut tools, rig) = example();
            rig.lock().unwrap().after_write = Some(edit);
            assert!(
                tools
                    .call("adjust", &json!({"control":"lv2:echo/mix","change":5}))
                    .is_err()
            );
            assert!(tools.undo.is_empty());
            assert_eq!(rig.lock().unwrap().writes, 1);
        }
        let (mut tools, rig) = example();
        rig.lock().unwrap().after_write = Some(|state| {
            state["control"]["controls"][0]["value"] = json!(f64::from(0.1_f32));
        });
        let result = tools
            .call("adjust", &json!({"control":"lv2:echo/mix","value":0.1}))
            .unwrap();
        assert_eq!(result["now"], f64::from(0.1_f32));
        assert_eq!(tools.call("undo", &json!({})).unwrap()["now"], 30.0);
    }

    #[test]
    fn concurrent_writes_never_replay_an_old_adjustment_or_undo() {
        for undo in [true, false] {
            let (mut tools, rig) = example();
            let id = adjust(&mut tools);
            rig.lock().unwrap().concurrent_edit = true;
            let result = if undo {
                tools.call("undo", &json!({"checkpoint":id}))
            } else {
                tools.call("adjust", &json!({"control":"lv2:echo/mix","change":3}))
            };
            assert!(result.is_err());
            let rig = rig.lock().unwrap();
            assert_eq!(rig.writes, 2);
            assert_eq!(rig.state["control"]["controls"][0]["value"], 45.0);
        }
    }
}
