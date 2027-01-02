// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Offline reference rendering. Never opens an audio or MIDI device.
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum Target {
    Tone3000 {
        id: String,
        owned: bool,
    },
    Scene {
        revision: String,
        scene: Option<String>,
    },
}
#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Request {
    pub target: Target,
    pub stream: oxidal_audio::StreamConfig,
    pub peak_db: f32,
    pub seconds: f32,
}

/// Loudness for the stream's own channel mode.
#[cfg(feature = "native")]
pub fn measure(root: &std::path::Path, request: Request) -> Result<f32, String> {
    let mono = request.stream.levels.mono;
    measure_both(root, request).map(|[stereo, folded]| if mono { folded } else { stereo })
}

/// Inspect the current control snapshot without saving or opening an audio device.
/// @see docs/audio.md#even-out
#[cfg(feature = "native")]
pub fn measure_edit(
    root: &std::path::Path,
    (request, recall): (Request, crate::protocol::Recall),
) -> Result<f32, String> {
    let index = usize::from(request.stream.levels.mono);
    render(root, request, None, Some(recall), None, None, None).map(|levels| levels[index])
}

/// One render read both ways: `[stereo, mono fold]` in LUFS. The factory level
/// tool records both, so a sound is right in either output mode.
#[cfg(feature = "native")]
pub fn measure_both(root: &std::path::Path, request: Request) -> Result<[f32; 2], String> {
    render(root, request, None, None, None, None, None)
}

pub mod listen;
pub mod paths;
pub mod sound_check;
pub mod take;
#[cfg(feature = "native")]
mod tone;

#[cfg(feature = "native")]
pub fn compare(
    root: &std::path::Path,
    pair: (Request, crate::protocol::Recall),
) -> Result<Vec<u8>, String> {
    let (request, recall) = pair;
    let rate = request.stream.input.sample_rate;
    if rate > 96000 || request.seconds > 8.0 {
        return Err("Comparison needs up to 96 kHz and eight seconds".into());
    }
    let mono = usize::from(request.stream.levels.mono);
    let mut original = request.target.clone();
    if let Target::Scene { revision, .. } = &mut original {
        use oxidal_presets::{BundleStore, CatalogStore, LibraryKind};
        let catalog = CatalogStore::open(root.to_owned()).map_err(|e| e.to_string())?;
        if let Some(source) = catalog
            .working_source(LibraryKind::Rig, revision)
            .map_err(|e| e.to_string())?
        {
            if BundleStore::new(root.join("bundles"))
                .manifest(source)
                .is_ok()
            {
                *revision = source.to_owned();
            } else {
                original = Target::Tone3000 {
                    id: source.to_owned(),
                    owned: false,
                };
            }
        }
    }
    let phrase = |target, edit| {
        let mut samples = Vec::new();
        let levels = render(
            root,
            Request {
                target,
                stream: request.stream.clone(),
                peak_db: request.peak_db,
                seconds: request.seconds,
            },
            None,
            edit,
            Some(&mut samples),
            None,
            None,
        )?;
        // Skip the same settling second as the loudness meter.
        samples.drain(..(rate as usize).min(samples.len()));
        Ok::<_, String>((levels[mono], samples))
    };
    let saved = phrase(original, None)?;
    let edited = phrase(request.target, Some(recall))?;
    matched_pcm(rate, [saved, edited])
}

/// Rate (u32 LE), then interleaved saved L/R and edited L/R (i16 LE).
/// Attenuate only, including a common peak margin. @see docs/audio.md
#[cfg(any(test, feature = "native"))]
fn matched_pcm(rate: u32, pair: [(f32, Vec<[f32; 2]>); 2]) -> Result<Vec<u8>, String> {
    let frames = pair[0].1.len();
    if frames == 0
        || frames != pair[1].1.len()
        || pair.iter().any(|(db, samples)| {
            !db.is_finite() || *db <= -70.0 || samples.iter().flatten().any(|x| !x.is_finite())
        })
    {
        return Err("Cannot match these readings".into());
    }
    let target = pair[0].0.min(pair[1].0).min(-25.0);
    let gains = pair
        .each_ref()
        .map(|(db, _)| 10f32.powf((target - db) / 20.0));
    let mut peak = 0.8f32;
    for ((_, samples), gain) in pair.iter().zip(gains) {
        for x in samples.iter().flatten() {
            peak = peak.max(x.abs() * gain);
        }
    }
    let mut data = Vec::with_capacity(4 + frames * 8);
    data.extend(rate.to_le_bytes());
    for i in 0..frames {
        for ((_, samples), gain) in pair.iter().zip(gains) {
            for x in samples[i] {
                data.extend(((x * gain * (0.8 / peak) * 32767.0).round() as i16).to_le_bytes());
            }
        }
    }
    Ok(data)
}

#[test]
fn comparison_attenuates_louder_side_and_preserves_channels() {
    let bytes = matched_pcm(
        48000,
        [(-26., vec![[0.4, -0.2]]), (-19.9794, vec![[0.8, -0.4]])],
    )
    .unwrap();
    assert_eq!(&bytes[0..4], &48000u32.to_le_bytes());
    assert_eq!(&bytes[4..8], &bytes[8..12]);
    assert!(matched_pcm(48000, [(-70., vec![[0., 0.]]), (-20., vec![[1., 1.]])]).is_err());
}

/// Offline mono comparison with the same reference as calibration.
/// @see docs/factory-collection.md
#[cfg(feature = "native")]
pub fn measure_tone(root: &std::path::Path, request: Request) -> Result<serde_json::Value, String> {
    request.stream.validate()?;
    let mut profile = tone::Profile::new(request.stream.input.sample_rate);
    let lufs = render(root, request, Some(&mut profile), None, None, None, None)?;
    profile.report(lufs)
}

#[cfg(feature = "native")]
type Watch<'a> = &'a mut dyn FnMut(&mut crate::ResidentSet);

#[cfg(feature = "native")]
fn render(
    root: &std::path::Path,
    request: Request,
    mut profile: Option<&mut tone::Profile>,
    recall: Option<crate::protocol::Recall>,
    mut preview: Option<&mut Vec<[f32; 2]>>,
    // Played in place of the reference phrase, then silence.
    guitar: Option<&[[f32; 2]]>,
    // Sees the rig after every measured block.
    mut watch: Option<Watch<'_>>,
) -> Result<[f32; 2], String> {
    use oxidal_audio::tools::{HostLevels, HostSignal, HostUtility};
    use oxidal_tone3000::Engine;
    request.stream.validate()?;
    if !request.peak_db.is_finite()
        || !(-60.0..=0.0).contains(&request.peak_db)
        || !request.seconds.is_finite()
        || !(1.0..=30.0).contains(&request.seconds)
    {
        return Err("Invalid measurement duration or reference level".into());
    }
    let rate = request.stream.input.sample_rate;
    let frames = request.stream.input.period_frames as usize;
    enum Renderer {
        Native(Engine),
        Mixed(Box<crate::ResidentSet>),
    }
    let mut renderer = match request.target {
        Target::Tone3000 { id, owned } => {
            let bytes = if owned {
                oxidal_presets::OwnedStore::new(root.join("owned"))
                    .read(&id)
                    .map_err(|e| e.to_string())?
                    .1
            } else {
                oxidal_presets::Store::new(root.to_path_buf())
                    .original(&id)
                    .map_err(|e| e.to_string())?
            };
            let mut engine = Engine::new(f64::from(rate), frames).map_err(|e| e.to_string())?;
            engine.load_preset(&bytes).map_err(|e| e.to_string())?;
            // Match the live worker's playable chain for linked presets.
            // It still rejects an empty chain and never edits the source.
            // @see docs/audio.md
            engine
                .wait_ready_without_missing()
                .map_err(|e| e.to_string())?;
            Renderer::Native(engine)
        }
        Target::Scene { revision, scene } => {
            let store = oxidal_presets::BundleStore::new(root.join("bundles"));
            let world = oxidal_lv2::World::discover().map_err(|e| e.to_string())?;
            let settings = crate::protocol::StartRig {
                active_position: 0,
                revision,
                stream: request.stream.clone(),
                recall,
                prepared: vec![],
                midi: None,
            };
            let mut rig = crate::ResidentSet::new_with_models(
                &store,
                &world,
                &settings,
                crate::protocol::BUFFER_BUDGET,
                Some(root),
            )?;
            if settings.recall.is_none()
                && let Some(scene) = scene
            {
                rig.active_mut().prepare_initial_scene(scene)?;
            }
            Renderer::Mixed(Box::new(rig))
        }
    };
    // Hold captures the preceding audio, so a fresh offline instance must hear
    // the riff before its saved Hold-on state is restored.
    // @see docs/native-hold.md
    let mut holds = Vec::new();
    if let Renderer::Mixed(rig) = &mut renderer {
        let session = rig.active_mut();
        for control in session.snapshot().controls {
            if let crate::protocol::Target::Lv2 { node, symbol } = &control.target
                && symbol == "hold"
                && control.value > 0.0
                && session
                    .bundle
                    .manifest()
                    .oxidal
                    .as_ref()
                    .is_some_and(|rig| {
                        rig.lv2.iter().any(|plugin| {
                            plugin.id == *node
                                && matches!(
                                    plugin.plugin_uri.as_str(),
                                    "urn:oxidal:plugin:hold#mono" | "urn:oxidal:plugin:hold#stereo"
                                )
                        })
                    })
            {
                holds.push((control.target, control.value));
            }
        }
        for (target, _) in &holds {
            let state = session.snapshot();
            session.apply(crate::protocol::ControlCommand {
                session: state.session,
                expected_revision: state.revision,
                target: target.clone(),
                value: 0.0,
                scope: crate::protocol::KnobScope::Shared,
            })?;
        }
    }
    let mut priming_frames = 0usize;
    // The first host plays the phrase and reads the stereo output; the second
    // only reads a copy of the same output through the mono fold.
    let hosts = |rate| {
        [false, true].map(|mono| {
            let mut host = HostSignal::new(
                rate,
                false,
                HostLevels {
                    mono,
                    ..request.stream.levels
                },
            );
            host.command(HostUtility::Reference {
                enabled: true,
                peak_db: request.peak_db,
            });
            host
        })
    };
    let [mut host, mut fold] = hosts(rate);
    let mut left = vec![0.0; frames];
    let mut fold_left = left.clone();
    let mut fold_right = left.clone();
    let mut right = left.clone();
    let mut out_left = left.clone();
    let mut out_right = left.clone();
    // Pace background work below realtime. Low-priority scheduling is established
    // before processors are constructed so their threads inherit it too.
    // The factory level tool measures a whole collection with nothing playing
    // and asks for full speed. See `scripts/factory-levels.mjs`.
    let pause = if std::env::var_os("OXIDAL_MEASURE_UNPACED").is_some() {
        std::time::Duration::ZERO
    } else {
        // Someone waits for a recording, so its pauses are shorter. It still
        // leaves more than half of one core free at a low priority.
        let share = if guitar.is_some() { 0.25 } else { 1.0 };
        std::time::Duration::from_secs_f64(share * frames as f64 / f64::from(rate))
    };
    let mut played = 0usize;
    loop {
        host.input(&mut left, &mut right);
        // A held sound is still primed with the phrase.
        if let Some(guitar) = guitar.filter(|_| holds.is_empty()) {
            for (l, r) in left.iter_mut().zip(&mut right) {
                [*l, *r] = guitar.get(played).copied().unwrap_or_default();
                played += 1;
            }
        }
        match &mut renderer {
            Renderer::Native(engine) => {
                engine.pump().map_err(|e| e.to_string())?;
                engine
                    .process(&mut left, &mut right)
                    .map_err(|e| e.to_string())?;
            }
            Renderer::Mixed(rig) => {
                rig.process(&[&left, &right], &mut [&mut out_left, &mut out_right])?;
                rig.pump()?;
                left.copy_from_slice(&out_left);
                right.copy_from_slice(&out_right);
            }
        }
        if !holds.is_empty() {
            priming_frames += frames;
            if priming_frames >= rate as usize * 2 {
                if let Renderer::Mixed(rig) = &mut renderer {
                    let session = rig.active_mut();
                    for (target, value) in holds.drain(..) {
                        let state = session.snapshot();
                        session.apply(crate::protocol::ControlCommand {
                            session: state.session,
                            expected_revision: state.revision,
                            target,
                            value,
                            scope: crate::protocol::KnobScope::Shared,
                        })?;
                    }
                }
                // Exclude the seed audio from the measured held scene.
                [host, fold] = hosts(rate);
            }
            std::thread::sleep(pause);
            continue;
        }
        if let (Some(watch), Renderer::Mixed(rig)) = (&mut watch, &mut renderer) {
            watch(rig);
        }
        if let Some(meter) = &mut profile {
            meter.feed(&left, &right);
        }
        // The reference meter clears its output to silence after measuring.
        // Keep only the isolated render and match the meter's channel fold.
        if let Some(samples) = &mut preview {
            samples.extend(left.iter().zip(&right).map(|(&l, &r)| {
                if request.stream.levels.mono {
                    [(l + r) * 0.5; 2]
                } else {
                    [l, r]
                }
            }));
        }
        fold_left.copy_from_slice(&left);
        fold_right.copy_from_slice(&right);
        host.output(&mut left, &mut right);
        fold.output(&mut fold_left, &mut fold_right);
        if let (Some(stereo), Some(folded)) = (host.state().reference, fold.state().reference)
            && stereo.seconds >= request.seconds
        {
            let heard = |lufs: Option<f32>| lufs.filter(|v| v.is_finite());
            // A sound whose sides cancel in mono still has a stereo reading.
            let stereo =
                heard(stereo.lufs).ok_or("The preset made no sound from the reference phrase")?;
            return Ok([stereo, heard(folded.lufs).unwrap_or(-70.0)]);
        }
        std::thread::sleep(pause);
    }
}

#[cfg(all(test, feature = "qualification"))]
mod tests {
    use super::*;
    use serde_json::json;

    /// A pad-only scene must capture reference audio before Hold is engaged.
    /// @see docs/native-hold.md
    #[test]
    fn measures_a_hold_only_pad_from_a_fresh_instance() {
        let root = std::env::temp_dir().join(format!("oxidal-hold-measure-{}", std::process::id()));
        let bundle = oxidal_presets::Bundle::from_parts(
            serde_json::to_vec(&json!({
                "format":"oxidal.preset","formatVersion":1,
                "id":"0b8f8d4e-9a39-4a43-a0f2-3c8f3b6d9a12","name":"Held pad measurement",
                "tone3000":{"instances":[]},"resources":[],"requiredExtensions":[],"extensions":{},
                "oxidal":{"graph":{"nodes":[
                    {"id":"in","kind":"input","audioInputs":0,"audioOutputs":2},
                    {"id":"hold","kind":"lv2","audioInputs":2,"audioOutputs":2,"instance":"hold","bypassed":false},
                    {"id":"out","kind":"output","audioInputs":2,"audioOutputs":0}],
                    "edges":[
                        {"from":{"node":"in","port":0},"to":{"node":"hold","port":0}},
                        {"from":{"node":"in","port":1},"to":{"node":"hold","port":1}},
                        {"from":{"node":"hold","port":0},"to":{"node":"out","port":0}},
                        {"from":{"node":"hold","port":1},"to":{"node":"out","port":1}}]},
                    "lv2":[{"id":"hold","pluginUri":"urn:oxidal:plugin:hold#stereo",
                        "controls":{"hold":1,"dry":0,"attack":10,"level":-6,"release":1500,"focus":80,"width":50},
                        "assets":[],"requiredFeatures":[]}],"recall":{"tails":"cut"}}
            }))
            .unwrap(),
            Default::default(),
        )
        .unwrap();
        let revision = oxidal_presets::BundleStore::new(root.join("bundles"))
            .save(&bundle)
            .unwrap();
        let probe = |direction| oxidal_audio::AudioProbe {
            endpoint: "nonexistent-measurement-device".into(),
            direction,
            sample_rate: 48000,
            channels: 2,
            format: oxidal_audio::SampleFormat::Float,
            period_frames: 256,
            periods: 3,
        };
        let lufs = measure(
            &root,
            Request {
                target: Target::Scene {
                    revision,
                    scene: None,
                },
                peak_db: -18.0,
                seconds: 1.0,
                stream: oxidal_audio::StreamConfig {
                    hear_yourself: false,
                    levels: Default::default(),
                    input: probe(oxidal_audio::Direction::Capture),
                    output: probe(oxidal_audio::Direction::Playback),
                    input_map: [0, 1],
                    output_map: [0, 1],
                    venue: None,
                },
            },
        )
        .unwrap();
        assert!((-60.0..0.0).contains(&lufs), "{lufs}");
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn renders_reference_without_an_audio_device_and_tracks_amplitude() {
        let root =
            std::env::temp_dir().join(format!("oxidal-offline-measure-{}", std::process::id()));
        let edge = |port| json!({"from":{"node":"in","port":port},"to":{"node":"out","port":port}});
        let bundle = oxidal_presets::Bundle::from_parts(
            serde_json::to_vec(&json!({
                "format":"oxidal.preset","formatVersion":1,
                "id":"0b8f8d4e-9a39-4a43-a0f2-3c8f3b6d9a12","name":"Dry measurement",
                "tone3000":{"instances":[]},"resources":[],"requiredExtensions":[],"extensions":{},
                "oxidal":{"graph":{"nodes":[
                    {"id":"in","kind":"input","audioInputs":0,"audioOutputs":2},
                    {"id":"out","kind":"output","audioInputs":2,"audioOutputs":0}],
                    "edges":[edge(0),edge(1)]},"lv2":[],"recall":{"tails":"cut"}}
            }))
            .unwrap(),
            Default::default(),
        )
        .unwrap();
        let revision = oxidal_presets::BundleStore::new(root.join("bundles"))
            .save(&bundle)
            .unwrap();
        let probe = |direction| oxidal_audio::AudioProbe {
            endpoint: "nonexistent-measurement-device".into(),
            direction,
            sample_rate: 48000,
            channels: 2,
            format: oxidal_audio::SampleFormat::Float,
            period_frames: 256,
            periods: 3,
        };
        let stream = oxidal_audio::StreamConfig {
            hear_yourself: false,
            levels: Default::default(),
            input: probe(oxidal_audio::Direction::Capture),
            output: probe(oxidal_audio::Direction::Playback),
            input_map: [0, 1],
            output_map: [0, 1],
            venue: None,
        };
        let render = |peak_db| {
            measure(
                &root,
                Request {
                    target: Target::Scene {
                        revision: revision.clone(),
                        scene: None,
                    },
                    stream: stream.clone(),
                    peak_db,
                    seconds: 1.0,
                },
            )
            .unwrap()
        };
        let quiet = render(-24.0);
        let loud = render(-18.0);
        // Listening plays the same phrase, or a recording, at the asked level.
        let file = root.join("note.f32");
        let note: Vec<u8> = (0..96_000)
            .map(|i| (std::f32::consts::TAU * 440.0 * i as f32 / 48_000.0).sin() * 0.5)
            .flat_map(f32::to_le_bytes)
            .collect();
        std::fs::write(&file, note).unwrap();
        let heard = |phrase_peak_db, gain_db: Option<f32>| {
            let request = listen::Listen::Rig {
                target: Target::Scene {
                    revision: revision.clone(),
                    scene: None,
                },
                stream: Box::new(stream.clone()),
                guitar: gain_db.map(|gain_db| listen::Clip {
                    file: file.clone(),
                    rate: 48_000,
                    channels: 1,
                    start: None,
                    seconds: 2.0,
                    gain_db,
                }),
                phrase_peak_db,
            };
            let (report, _) = listen::listen(&root, request).unwrap();
            ["input_peak_dbfs", "lufs"].map(|key| report[key].as_f64().unwrap())
        };
        let ([hard, hard_lufs], [soft, soft_lufs]) = (heard(-18.0, None), heard(-28.0, None));
        assert_eq!([hard, soft], [-18.0, -28.0]);
        assert!((hard_lufs - soft_lufs - 10.0).abs() < 0.2);
        let ([hard, hard_lufs], [soft, soft_lufs]) =
            (heard(-18.0, Some(-12.0)), heard(-18.0, Some(-22.0)));
        assert_eq!([hard, soft], [-18.0, -28.0]);
        assert!((hard_lufs - soft_lufs - 10.0).abs() < 0.2);
        let comparison = compare(
            &root,
            (
                Request {
                    target: Target::Scene {
                        revision: revision.clone(),
                        scene: None,
                    },
                    stream,
                    peak_db: -18.0,
                    seconds: 1.0,
                },
                crate::protocol::Recall {
                    source_revision: revision,
                    values: vec![],
                    eq: None,
                    working: vec![],
                    models: vec![],
                    sleep_enabled: None,
                    scene_knobs: vec![],
                },
            ),
        )
        .unwrap();
        assert!(comparison.len() >= 48000 * 8);
        assert!(comparison[4..].iter().any(|b| *b != 0));
        assert!(
            comparison[4..]
                .chunks_exact(8)
                .all(|frame| frame[0..4] == frame[4..])
        );
        assert!(quiet.is_finite());
        assert!((loud - quiet - 6.0).abs() < 0.1, "{quiet} -> {loud}");
        std::fs::remove_dir_all(root).unwrap();
    }
}

#[cfg(all(test, feature = "qualification"))]
mod factory_bank;
