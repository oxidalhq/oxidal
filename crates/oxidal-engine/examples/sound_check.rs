// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Plays one saved preset the way a musician uses it and checks the sound:
//! every scene soft and hard, with pauses and with other guitars, and every
//! change between scenes. Opens no audio device.
//! `sound_check request.json` writes `<out>/<revision>.json`.
//! `sound_check --own <folder> <amp.t3kpreset>` builds its own small preset and
//! plays self-made strings, so every build on GitHub can run it.
//! @see docs/audio-tests.md
use oxidal_engine::measurement::{
    sound_check::{self as check, Finding, Frame},
    take::{self, Change, Step, Take},
};
use oxidal_presets::{Bundle, BundleStore, manifest::GAIN_EXTENSION};
use serde::Deserialize;
use serde_json::json;
use std::{
    collections::HashMap,
    error::Error,
    ops::Range,
    path::{Path, PathBuf},
    sync::Mutex,
};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Request {
    /// The folder with `bundles` and the captures.
    root: PathBuf,
    /// A folder that may be written to.
    out: PathBuf,
    stream: Box<oxidal_audio::StreamConfig>,
    revision: String,
    /// A dry guitar: mono float32 without a header, at the stream's rate.
    /// Without one, a made-up string plays.
    #[serde(default)]
    guitar: Option<PathBuf>,
    /// Where five seconds with playing start.
    start_seconds: f64,
    #[serde(default)]
    keep_audio: bool,
    /// Takes that play side by side, each in its own process.
    at_once: usize,
    /// Mix known faults into the takes and report what each check says.
    #[serde(default)]
    prove: bool,
}
const PHRASE: f64 = 5.0;
const TONES: [f64; 3] = [1318.5, 1975.5, 2637.0];

/// The session that every scene plays by itself, with the place of each part.
struct Session {
    input: Vec<f32>,
    parts: Vec<(&'static str, Range<usize>)>,
}
/// Pickup hiss and mains hum, as a real guitar has them also in a pause.
fn room_noise(input: &mut [f32], rate: f64) {
    let mut seed = 0x1357_9bdf_u32;
    for (i, x) in input.iter_mut().enumerate() {
        seed ^= seed << 13;
        seed ^= seed >> 17;
        seed ^= seed << 5;
        let hiss = (f64::from(seed) / f64::from(u32::MAX) * 2.0 - 1.0) * 1.732e-4;
        let turn = std::f64::consts::TAU * i as f64 / rate;
        let hum = (turn * 50.0).sin() * 3e-4 + (turn * 150.0).sin() * 1.5e-4;
        *x += (hiss + hum) as f32;
    }
}
fn one_pole(input: &[f32], rate: f64, hz: f64) -> Vec<f32> {
    let k = (1.0 - (-std::f64::consts::TAU * hz / rate).exp()) as f32;
    let mut y = 0.0;
    input
        .iter()
        .map(|x| {
            y += k * (x - y);
            y
        })
        .collect()
}
fn session(phrase: &[f32], rate: usize) -> Session {
    let (mut input, mut parts) = (Vec::new(), Vec::new());
    let mut add = |name, sound: Vec<f32>, pause: f64| {
        let start = input.len();
        input.extend(sound);
        parts.push((name, start..input.len()));
        input.extend(std::iter::repeat_n(0.0, (pause * rate as f64) as usize));
    };
    let peak = phrase.iter().fold(0.0f32, |p, x| p.max(x.abs()));
    let scaled = |gain: f32| phrase.iter().map(|x| x * gain).collect::<Vec<_>>();
    // A hand on the strings before the first note: only the pickup's noise.
    add("quiet", vec![0.0; rate * 3 / 2], 0.0);
    // The tones come before the guitar, so no long reverb of it rings in them.
    for (name, hz) in ["tone 1", "tone 2", "tone 3"].into_iter().zip(TONES) {
        let tone = (0..rate * 6 / 5)
            .map(|i| {
                let t = i as f64 / rate as f64;
                ((std::f64::consts::TAU * hz * t).sin() * 0.18 * (t * 200.0).min(1.0)) as f32
            })
            .collect();
        add(name, tone, if hz == TONES[2] { 2.0 } else { 0.5 });
    }
    // A real input cannot go over full scale.
    add("normal", phrase.to_vec(), 3.0);
    add("softest", scaled(0.25), 1.0);
    add("soft", scaled(0.5), 1.0);
    add("hard", scaled((0.98 / peak.max(1e-6)).min(2.0)), 1.0);
    // A darker and a brighter guitar: the highs 6 dB down or up.
    let low = one_pole(phrase, rate as f64, 900.0);
    let tilt = |high: f32| {
        low.iter()
            .zip(phrase)
            .map(|(l, x)| l + (x - l) * high)
            .collect::<Vec<_>>()
    };
    add("dark guitar", tilt(0.5), 1.0);
    add("bright guitar", tilt(2.0), 1.0);
    room_noise(&mut input, rate as f64);
    Session { input, parts }
}

/// The ID and name of every scene, and the fade between them in milliseconds.
type Scenes = (Vec<(String, String)>, f64);
fn scenes(root: &Path, revision: &str) -> Result<Scenes, Box<dyn Error>> {
    let bundle = BundleStore::new(root.join("bundles")).read(revision)?;
    let saved = bundle
        .manifest()
        .playback_scenes()?
        .ok_or("This preset has no scenes")?;
    let list = saved.scenes.into_iter().map(|s| (s.id, s.name)).collect();
    Ok((list, f64::from(saved.fade_ms)))
}

fn bytes(samples: &[f32]) -> Vec<u8> {
    samples.iter().flat_map(|x| x.to_le_bytes()).collect()
}
type Play<'a> = (String, &'a [f32], &'a str, Vec<Step>);
type Played = HashMap<String, (Vec<take::Applied>, Vec<Frame>)>;
/// One take in a process of its own. The amp engine allows one owner for each
/// process, and this way no take can affect another.
fn play_one(
    request: &Request,
    play: Play,
) -> Result<(Vec<take::Applied>, Vec<Frame>), Box<dyn Error>> {
    let (name, input, scene, steps) = play;
    let base = request.out.join(format!("{}-{name}", request.revision));
    let [file, dry, wet] = ["json", "dry", "f32"].map(|end| base.with_extension(end));
    let take = Take {
        stream: request.stream.clone(),
        revisions: vec![request.revision.clone()],
        scene: Some(scene.to_owned()),
        input: dry.clone(),
        steps,
    };
    std::fs::write(&dry, bytes(input))?;
    std::fs::write(&file, serde_json::to_vec(&(&request.root, take))?)?;
    let run = std::process::Command::new(std::env::current_exe()?)
        .arg("--take")
        .arg(&file)
        .output()?;
    if !run.status.success() {
        return Err(format!("{name}: {}", String::from_utf8_lossy(&run.stderr)).into());
    }
    let applied = serde_json::from_slice(&std::fs::read(&file)?)?;
    let sound = std::fs::read(&wet)?
        .as_chunks::<4>()
        .0
        .iter()
        .map(|b| f32::from_le_bytes(*b))
        .collect::<Vec<_>>()
        .as_chunks::<2>()
        .0
        .to_vec();
    if !request.keep_audio {
        std::fs::remove_file(wet)?;
    }
    std::fs::remove_file(dry)?;
    std::fs::remove_file(file)?;
    Ok((applied, sound))
}
fn play_all(request: &Request, plays: Vec<Play>) -> Result<Played, Box<dyn Error>> {
    let waiting = Mutex::new(plays.into_iter());
    let work = || -> Result<Vec<_>, String> {
        let mut done = vec![];
        loop {
            let Some(play) = waiting.lock().unwrap().next() else {
                return Ok(done);
            };
            let name = play.0.clone();
            done.push((name, play_one(request, play).map_err(|e| e.to_string())?));
        }
    };
    std::thread::scope(|threads| {
        let workers: Vec<_> = (0..request.at_once.clamp(1, 8))
            .map(|_| threads.spawn(work))
            .collect();
        let mut all = Played::new();
        for worker in workers {
            all.extend(worker.join().map_err(|_| "A take stopped")??);
        }
        Ok::<_, Box<dyn Error>>(all)
    })
}
fn write_take(file: &Path) -> Result<(), Box<dyn Error>> {
    let (root, request): (PathBuf, Take) = serde_json::from_slice(&std::fs::read(file)?)?;
    let (applied, sound) = take::play(&root, &request)?;
    std::fs::write(file.with_extension("f32"), bytes(sound.as_flattened()))?;
    Ok(std::fs::write(file, serde_json::to_vec(&applied)?)?)
}

/// Every change twice: while playing, and just after the strings stop. Gives
/// the recording and the moments, first all the playing ones.
fn changes(phrase: &[f32], rate: usize, count: usize, fade: f64) -> (Vec<f32>, Vec<usize>) {
    let seconds = |s: f64| (s * rate as f64) as usize;
    let (each, quiet, stroke) = (
        seconds(f64::max(2.4, fade + 1.4)),
        seconds(2.4),
        seconds(0.8),
    );
    let mut input: Vec<f32> = phrase.iter().copied().cycle().take(count * each).collect();
    let mut at: Vec<usize> = (0..count).map(|i| i * each + seconds(0.9)).collect();
    for i in 0..count {
        at.push(input.len() + stroke + seconds(0.05));
        input.extend(phrase.iter().copied().cycle().skip(i * 9973).take(stroke));
        input.extend(std::iter::repeat_n(0.0, quiet - stroke));
    }
    room_noise(&mut input, rate as f64);
    (input, at)
}

/// What the checks say when a known fault of falling strength is in the take.
fn prove_change(
    dry: &[f32],
    take: &[Frame],
    before: &[Frame],
    after: &[Frame],
    rate: usize,
    fade: Range<usize>,
) -> serde_json::Value {
    use check::faults;
    let playing = check::playing_level(take, rate);
    // Just after the fade, where a listener waits for the new sound.
    let at = fade.end + rate / 100;
    let with = |fault: &dyn Fn(&mut [Frame])| {
        let mut broken = take.to_vec();
        fault(&mut broken);
        let (hole, jump) = check::hole_and_jump(dry, &broken, before, after, rate, fade.clone());
        [
            check::click(&broken, before, after, rate, fade.start..at + rate / 50),
            hole,
            jump,
        ]
    };
    let click = [0.0, -10.0, -20.0, -30.0, -40.0, -50.0]
        .map(|s| with(&|x| faults::click(x, at, faults::at_db(playing + s))));
    let change = |db: f64| with(&|x| faults::gain(&mut x[at..at + rate / 10], faults::at_db(db)));
    let quieter = [-3.0, -6.0, -9.0, -12.0].map(change);
    let louder = [3.0, 6.0, 9.0, 12.0].map(change);
    let gap_64 = with(&|x| faults::gap(x, at, 64));
    let gap_10_ms = with(&|x| faults::gap(x, at, rate / 100));
    json!({
        "click": click, "gap_64": gap_64, "gap_10_ms": gap_10_ms,
        "quieter": quieter, "louder": louder,
    })
}
/// The same for a scene by itself.
fn prove_scene(session: &Session, sound: &[Frame], rate: usize) -> serde_json::Value {
    use check::faults;
    let at = session
        .parts
        .iter()
        .find(|(n, _)| *n == "normal")
        .unwrap()
        .1
        .clone();
    let normal = &sound[at.clone()];
    let with = |fault: &dyn Fn(&mut [Frame])| {
        let mut broken = normal.to_vec();
        fault(&mut broken);
        broken
    };
    // A gate that closes for 150 ms while the strings ring.
    let cuts: usize = (1..9)
        .map(|half| {
            let broken = with(&|x| faults::gap(x, half * rate / 2, rate * 3 / 20));
            check::cut_notes(&session.input[at.clone()], &broken, rate).min(1)
        })
        .sum();
    let tone = session
        .parts
        .iter()
        .find(|(n, _)| *n == "tone 1")
        .unwrap()
        .1
        .clone();
    let tone = &sound[tone.start + rate / 5..tone.end];
    let false_note = [-20.0, -30.0, -40.0, -50.0].map(|s| {
        let mut broken = tone.to_vec();
        let strength = faults::at_db(check::level(tone) + s);
        faults::tone(&mut broken, rate, 2100.0, strength);
        check::false_notes(&broken, rate, TONES[0], &[])
    });
    let upside_down =
        [0.25, 0.5, 1.0].map(|s| check::mono_loss(&with(&|x| faults::upside_down(x, s)), rate));
    let other_level = [0.1, 0.5, 1.0]
        .map(|g| check::difference(normal, &with(&|x| faults::gain(x, faults::at_db(g)))));
    json!({
        "cut_notes_found_of_8": cuts,
        "false_note": false_note,
        "side_upside_down": upside_down,
        "other_level": other_level,
    })
}

/// What one scene does by itself.
fn judge_scene(name: &str, session: &Session, sound: &[Frame], rate: usize) -> serde_json::Value {
    let at = |name: &str| {
        session
            .parts
            .iter()
            .find(|(n, _)| *n == name)
            .unwrap()
            .1
            .clone()
    };
    let part = |name: &str| &sound[at(name)];
    let normal = part("normal");
    let playing = check::playing_level(normal, rate);
    let end = at("normal").end;
    let strengths = ["softest", "soft", "normal", "hard"].map(part);
    let (range, step) = check::touch(&strengths.map(|s| check::playing_level(s, rate)));
    let others = ["dark guitar", "bright guitar"].map(part);
    let bright = |s: &[Frame]| check::brightness(s, rate).round();
    let phone = check::band_level(normal, rate, 400.0, 8000.0);
    let tones: Vec<f64> = ["tone 1", "tone 2", "tone 3"]
        .iter()
        .enumerate()
        .map(|(i, n)| check::false_notes(&part(n)[rate / 5..], rate, TONES[i], &TONES[..i]))
        .collect();
    let cuts = ["softest", "soft", "normal", "dark guitar"]
        .map(|n| check::cut_notes(&session.input[at(n)], part(n), rate));
    json!({
        "scene": name,
        "playing_db": playing,
        // Before the first note nothing can ring, so this is noise alone.
        "noise_db": check::pause_noise(&part("quiet")[rate..], playing),
        // What still sounds half a second and two seconds after the last note.
        "pause_early_db": check::pause_noise(&sound[end + rate / 2..end + rate], playing),
        "pause_db": check::pause_noise(&sound[end + rate * 2..end + rate * 29 / 10], playing),
        "cut_notes": cuts,
        "touch_range_db": range,
        "touch_smallest_step_db": step,
        "touch_brightness_hz": strengths.map(bright),
        "brightness_hz": bright(normal),
        "other_guitars_level_db": others.map(|s| check::playing_level(s, rate) - playing),
        "other_guitars_brightness_hz": others.map(bright),
        "false_notes_db": tones,
        "mono_loss_db": check::mono_loss(normal, rate),
        "phone_db": phone - check::band_level(normal, rate, 60.0, 12000.0),
    })
}

/// A preset with the things that changes go wrong with: an amp, echoes that
/// must ring on, and a level that moves. A filter stands in for the cabinet,
/// because the fizz of a bare amp would hide a click.
fn own_preset(root: &Path, amp: &[u8]) -> Result<String, Box<dyn Error>> {
    let edge = |from: &str, port: u8, to: &str| json!({"from":{"node":from,"port":port},"to":{"node":to,"port":port}});
    // The amp is driven gently, because its hiss would hide a small click.
    let mut edges = vec![
        json!({"from":{"node":"in","port":0},"to":{"node":"quiet-l","port":0}}),
        json!({"from":{"node":"in","port":1},"to":{"node":"quiet-r","port":0}}),
        json!({"from":{"node":"quiet-l","port":0},"to":{"node":"amp","port":0}}),
        json!({"from":{"node":"quiet-r","port":0},"to":{"node":"amp","port":1}}),
    ];
    for pair in ["amp", "cabinet", "echo", "out"].windows(2) {
        edges.extend([edge(pair[0], 0, pair[1]), edge(pair[0], 1, pair[1])]);
    }
    let manifest = json!({
        "format":"oxidal.preset","formatVersion":1,
        "id":"5f0b6a0e-2f0b-4b39-9a55-7f3f3c0a50e2","name":"Sound check",
        "tone3000":{"instances":[{"id":"amp","preset":"amp","profile":oxidal_engine::native_profile_id()?}]},
        "resources":[{"id":"amp","path":"amp.t3kpreset","kind":"tone3000-preset",
            "bytes":amp.len(),"sha256":oxidal_presets::inspect(amp)?.sha256}],
        "requiredExtensions":[GAIN_EXTENSION],"extensions":{GAIN_EXTENSION:{}},
        "oxidal":{"graph":{"nodes":[
            {"id":"in","kind":"input","audioInputs":0,"audioOutputs":2},
            {"id":"quiet-l","kind":"gain","audioInputs":1,"audioOutputs":1,"inputGains":[0.01]},
            {"id":"quiet-r","kind":"gain","audioInputs":1,"audioOutputs":1,"inputGains":[0.01]},
            {"id":"amp","kind":"tone3000","audioInputs":2,"audioOutputs":2,"instance":"amp","bypassed":false},
            {"id":"cabinet","kind":"lv2","audioInputs":2,"audioOutputs":2,"instance":"cabinet","bypassed":false},
            {"id":"echo","kind":"lv2","audioInputs":2,"audioOutputs":2,"instance":"echo","bypassed":false},
            {"id":"out","kind":"output","audioInputs":2,"audioOutputs":0}],"edges":edges},
            "lv2":[{"id":"cabinet","pluginUri":"urn:oxidal:plugin:filter#stereo",
                "controls":{"low_cut":80,"low_slope":1,"high_cut":4500,"high_slope":1,"resonance":0,"level":0},"assets":[],"requiredFeatures":[]},
                {"id":"echo","pluginUri":"urn:oxidal:plugin:echo#stereo",
                "controls":{"mode":0,"time":300,"sync":0,"bpm":120,"division":6,"feedback":40,"tone":50,"mod":20,"age":30,"heads":14,"spacing":0,"width":50,"mix":0,"hold":0},"assets":[],"requiredFeatures":[]}],
            "recall":{"tails":"cut"}}
    });
    let parts = || [("amp".to_owned(), amp.to_vec())].into();
    let mut manifest = Bundle::from_parts(serde_json::to_vec(&manifest)?, parts())?
        .manifest()
        .clone();
    let scene = |id: &str, name: &str, mix: f64| {
        json!({"id":id,"name":name,"gains":[],"controls":[{"node":"echo","symbol":"mix","value":mix}],
            "bypass":[{"node":"echo","value":false}]})
    };
    manifest.set_scenes(&serde_json::from_value(json!({"fade_ms":25,"scenes":[
        scene("scene-1", "Dry", 0.0), scene("scene-2", "Echo", 40.0)
    ]}))?)?;
    let bundle = Bundle::from_parts(serde_json::to_vec(&manifest)?, parts())?;
    Ok(BundleStore::new(root.join("bundles")).save(&bundle)?)
}
fn own(folder: &Path, amp: &Path) -> Result<Request, Box<dyn Error>> {
    let probe = |direction| oxidal_audio::AudioProbe {
        endpoint: "no-device".into(),
        direction,
        sample_rate: 48000,
        channels: 2,
        format: oxidal_audio::SampleFormat::Float,
        period_frames: 64,
        periods: 3,
    };
    let out = folder.join("sound-check");
    std::fs::create_dir_all(&out)?;
    Ok(Request {
        revision: own_preset(folder, &std::fs::read(amp)?)?,
        root: folder.to_owned(),
        out,
        stream: Box::new(oxidal_audio::StreamConfig {
            hear_yourself: false,
            levels: Default::default(),
            input: probe(oxidal_audio::Direction::Capture),
            output: probe(oxidal_audio::Direction::Playback),
            input_map: [0, 1],
            output_map: [0, 1],
            venue: None,
        }),
        guitar: None,
        start_seconds: 0.0,
        keep_audio: false,
        at_once: 4,
        prove: true,
    })
}
/// A test that finds nothing proves nothing, so the known faults count too.
fn all_found(report: &serde_json::Value) -> Result<(), String> {
    use check::limits::*;
    let number = |v: &serde_json::Value| v.as_f64().unwrap_or(f64::NAN);
    for change in report["changes"].as_array().into_iter().flatten() {
        let proof = &change["proof"];
        let place = format!("{} > {}", change["from"], change["to"]);
        for (fault, found) in [
            ("a click", number(&proof["click"][0][0]) > CLICK_DB),
            ("a missing block", number(&proof["gap_64"][0]) > CLICK_DB),
            ("a drop in level", number(&proof["quieter"][3][1]) > HOLE_DB),
            ("a jump in level", number(&proof["louder"][3][2]) > JUMP_DB),
        ] {
            if !found {
                return Err(format!("{place}: the check missed {fault}"));
            }
        }
    }
    for proof in report["proof"].as_array().into_iter().flatten() {
        if number(&proof["cut_notes_found_of_8"]) < 6.0
            || number(&proof["side_upside_down"][2]) < MONO_LOSS_DB
        {
            return Err("The check missed cut notes or a side that is upside down".into());
        }
    }
    Ok(())
}

fn main() -> Result<(), Box<dyn Error>> {
    let mut args = std::env::args().skip(1);
    let path = args.next().ok_or("sound_check request.json")?;
    if path == "--take" {
        return write_take(Path::new(&args.next().ok_or("--take take.json")?));
    }
    // Judge a report again, for example after a limit has changed.
    if path == "--judge" {
        let report = std::fs::read(args.next().ok_or("--judge report.json")?)?;
        let found = check::judge(&serde_json::from_slice(&report)?);
        println!("{}", serde_json::to_string(&found)?);
        return Ok(());
    }
    let is_own = path == "--own";
    let request = if is_own {
        let mut next = || args.next().ok_or("--own <folder> <amp.t3kpreset>");
        own(Path::new(&next()?), Path::new(&next()?))?
    } else {
        serde_json::from_slice(&std::fs::read(path)?)?
    };
    let rate = request.stream.input.sample_rate as usize;
    let seconds = |s: f64| (s * rate as f64) as usize;
    let guitar = match &request.guitar {
        Some(path) => take::read(path, rate as u32)?,
        None => check::strings(rate, request.start_seconds + PHRASE, 0.5),
    };
    let start = seconds(request.start_seconds);
    let phrase = guitar
        .get(start..start + seconds(PHRASE))
        .ok_or("The recording ends before five seconds of playing")?;
    let (scenes, fade_ms) = scenes(&request.root, &request.revision)?;
    let alone = session(phrase, rate);
    let order = check::every_change(scenes.len());
    let count = order.len() - 1;
    let (input, at) = changes(phrase, rate, count, fade_ms / 1000.0);
    // The second round starts where the first one ended: on the opening scene.
    let steps = at
        .iter()
        .enumerate()
        .map(|(i, &at_frame)| Step {
            at_frame,
            change: Change::Scene {
                scene: scenes[order[i % count + 1]].0.clone(),
            },
        })
        .collect();
    let first = scenes[order[0]].0.as_str();
    let mut plays = vec![
        ("changes".to_owned(), &input[..], first, steps),
        ("again".to_owned(), &alone.input[..], first, vec![]),
    ];
    for (index, (id, _)) in scenes.iter().enumerate() {
        plays.push((format!("stay-{index}"), &input, id, vec![]));
        plays.push((format!("alone-{index}"), &alone.input, id, vec![]));
    }
    let played = play_all(&request, plays)?;
    let sound = |name: &str| &played[name].1;

    let judged: Vec<_> = scenes
        .iter()
        .enumerate()
        .map(|(i, (_, name))| judge_scene(name, &alone, sound(&format!("alone-{i}")), rate))
        .collect();
    let (applied, changed) = &played["changes"];
    let fade = seconds(fade_ms / 1000.0 + 0.03);
    let before_change = seconds(0.2);
    let moved: Vec<_> = (0..count)
        .map(|i| {
            let (from, to) = (order[i], order[i + 1]);
            let [stayed, next] = [from, to].map(|s| sound(&format!("stay-{s}")));
            let now = applied[i].at_frame;
            let around = now - before_change..now + fade + seconds(0.45);
            let [take, before, after] = [changed, stayed, next].map(|s| &s[around.clone()]);
            let during = before_change..before_change + fade;
            let (hole, jump) = check::hole_and_jump(&input[around.clone()], take, before, after, rate, during);
            let quiet = applied[count + i].at_frame;
            let ringing = quiet + seconds(0.15)..quiet + seconds(0.9);
            let playing = check::playing_level(&stayed[quiet - seconds(0.8)..quiet], rate);
            json!({
                "proof": request.prove.then(|| prove_change(
&input[around.clone()], take, before, after, rate, before_change..before_change + fade)),
                "from": scenes[from].1,
                "to": scenes[to].1,
                "at_seconds": now as f64 / rate as f64,
                "click_db": check::click(take, before, after, rate, before_change..before_change + fade + seconds(0.03)),
                "hole_db": hole,
                "jump_db": jump,
                "tail_db": check::tail_kept(&changed[ringing.clone()], &stayed[ringing], playing),
                "refused": applied[i].error.as_ref().or(applied[count + i].error.as_ref()),
            })
        })
        .collect();
    let proof: Option<Vec<_>> = request.prove.then(|| {
        (0..scenes.len())
            .map(|i| prove_scene(&alone, sound(&format!("alone-{i}")), rate))
            .collect()
    });
    let mut report = json!({
        "proof": proof,
        "revision": request.revision,
        "fade_ms": fade_ms,
        "repeat_db": check::difference(sound("alone-0"), sound("again")),
        "scenes": judged,
        "changes": moved,
    });
    let found = check::judge(&report);
    report["findings"] = serde_json::to_value(&found)?;
    let file = request.out.join(format!("{}.json", request.revision));
    std::fs::write(file, serde_json::to_vec_pretty(&report)?)?;
    for Finding { fault, place, text } in &found {
        eprintln!("{} {place}: {text}", if *fault { "FAULT" } else { "note " });
    }
    if is_own {
        if found.iter().any(|f| f.fault) {
            return Err("The sound check found a fault".into());
        }
        all_found(&report)?;
        println!("Sound check: {count} changes are clean, and every known fault was found");
    }
    Ok(())
}
