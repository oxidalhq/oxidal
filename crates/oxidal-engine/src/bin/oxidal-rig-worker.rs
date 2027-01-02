// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! One main-thread native/LV2 owner; EOF terminates PCM. Export runs separately.
#[cfg(target_os = "linux")]
fn main() -> Result<(), Box<dyn std::error::Error>> {
    // First, so the engine's own DSP threads started below inherit it.
    if matches!(
        std::env::args().nth(1).as_deref(),
        Some(
            "--check-built-rig"
                | "--check-rig"
                | "--check-occurrence"
                | "--measure-edit"
                | "--measure-loudness"
                | "--measure-paths"
                | "--measure-performance"
                | "--measure-tone"
                | "--compare-rig"
                | "--listen"
                | "--take"
                | "--measure-loudness-both"
        )
    ) {
        oxidal_audio::realtime::background_owner();
    } else {
        eprintln!("Hybrid audio {}", oxidal_audio::realtime::enter());
    }
    use std::io::Write;
    let result = run();
    // A refused save tells the server why, in place of the saved revision.
    if let Err(error) = &result
        && matches!(
            std::env::args().nth(1).as_deref(),
            Some("--save-revision" | "--copy-playing")
        )
    {
        let reason: String = error.to_string().chars().take(300).collect();
        let _ = serde_json::to_writer(
            std::io::stdout().lock(),
            &serde_json::json!({"error": reason}),
        );
        let _ = std::io::stdout().flush();
    }
    if let Err(error) = &result
        && std::env::args().len() == 1
    {
        // run() has dropped the response sender and all processor ownership.
        // The writer releases stdout before this terminal frame is emitted.
        // Preparation may fail before any valid control snapshot exists.
        let message: String = error
            .to_string()
            .chars()
            .filter(|c| !c.is_control())
            .take(1024)
            .collect();
        let failure = oxidal_engine::protocol::WorkerFailure {
            failure: if message.trim().is_empty() {
                "Mixed worker failed".into()
            } else {
                message
            },
            preset: error
                .downcast_ref::<oxidal_engine::protocol::WorkerFailure>()
                .and_then(|failure| failure.preset.clone()),
        };
        let mut stdout = std::io::stdout().lock();
        serde_json::to_writer(&mut stdout, &failure)?;
        stdout.write_all(b"\n")?;
        stdout.flush()?;
    }
    result
}
#[cfg(target_os = "linux")]
fn keep_audio_out(
    owned: &std::rc::Rc<oxidal_engine::render::SharedRig>,
) -> oxidal_tone3000::KeepAudioOut {
    let held = std::rc::Rc::clone(owned);
    std::rc::Rc::new(move |work| {
        let _rig = held.lock("silent load");
        work();
    })
}
/// Take the next step of each model change, while the rig plays.
#[cfg(target_os = "linux")]
fn change_models(owned: &std::rc::Rc<oxidal_engine::render::SharedRig>) -> Result<(), String> {
    let changing = owned.lock("tick").changing_models();
    for index in changing {
        let started = owned
            .lock("model")
            .continue_live_model(index, keep_audio_out(owned))?;
        if let Some(mut step) = started {
            step.run();
            owned.lock("model").finish_live_model(index, step)?;
        }
    }
    Ok(())
}
/// Read the captures whose controls just changed, while the rig plays.
#[cfg(target_os = "linux")]
fn read_back(owned: &std::rc::Rc<oxidal_engine::render::SharedRig>) -> Result<(), String> {
    loop {
        let started = owned
            .lock("read back")
            .active_mut()
            .start_read_back(keep_audio_out(owned));
        let Some(mut read) = started else {
            return Ok(());
        };
        read.run();
        let mut rig = owned.lock("read back");
        let session = read.session().to_owned();
        rig.session_mut(&session)
            .ok_or("The changed rig is gone")?
            .finish_read_back(read)?;
    }
}
#[cfg(target_os = "linux")]
fn run() -> Result<(), Box<dyn std::error::Error>> {
    use oxidal_audio::stream::{Duplex, Step};
    use oxidal_engine::{ResidentSet, protocol::*};
    use oxidal_lv2::World;
    use oxidal_presets::BundleStore;
    use std::{
        io::{BufRead, Read, Write},
        sync::{
            Arc,
            atomic::{AtomicBool, Ordering},
            mpsc,
        },
        time::{Duration, Instant},
    };
    fn frame<R: BufRead>(r: &mut R) -> Result<Vec<u8>, String> {
        let mut bytes = Vec::new();
        r.take((REQUEST_LIMIT + 1) as u64)
            .read_until(b'\n', &mut bytes)
            .map_err(|e| e.to_string())?;
        if bytes.len() > REQUEST_LIMIT || bytes.last() != Some(&b'\n') {
            return Err("Invalid rig request frame".into());
        }
        Ok(bytes)
    }
    let store = BundleStore::new(std::path::PathBuf::from(std::env::var(
        "OXIDAL_BUNDLE_STORE",
    )?));
    let model_root = std::env::var_os("OXIDAL_PRESET_DIR").map(std::path::PathBuf::from);
    let args: Vec<_> = std::env::args().skip(1).collect();
    if !args.is_empty() {
        // The factory level tool reads stereo and mono from one render.
        // @see scripts/factory-levels.mjs
        if args == ["--compare-rig"] {
            let request = serde_json::from_slice(&frame(&mut std::io::stdin().lock())?)?;
            let data = oxidal_engine::measurement::compare(
                model_root.as_deref().ok_or("Model store unavailable")?,
                request,
            )?;
            std::io::stdout().lock().write_all(&data)?;
            return Ok(());
        }
        if args == ["--listen"] {
            let request = serde_json::from_slice(&frame(&mut std::io::stdin().lock())?)?;
            let result = oxidal_engine::measurement::listen::listen(
                model_root.as_deref().ok_or("Model store unavailable")?,
                request,
            );
            // One line that describes the sound, then the sound as stereo float32.
            let (report, samples) = match result {
                Ok((report, samples)) => (Ok(report), samples),
                Err(why) => (Err(why), Vec::new()),
            };
            let mut reply = serde_json::to_vec::<Result<serde_json::Value, String>>(&report)?;
            reply.push(b'\n');
            reply.extend(samples.iter().flatten().flat_map(|x| x.to_le_bytes()));
            std::io::stdout().lock().write_all(&reply)?;
            std::io::stdout().flush()?;
            return Ok(());
        }
        if args == ["--take"] {
            let request = serde_json::from_slice(&frame(&mut std::io::stdin().lock())?)?;
            let (applied, samples) = oxidal_engine::measurement::take::play(
                model_root.as_deref().ok_or("Model store unavailable")?,
                &request,
            )?;
            // One line with the changes, then the sound as stereo float32.
            let mut reply = serde_json::to_vec(&applied)?;
            reply.push(b'\n');
            reply.extend(samples.iter().flatten().flat_map(|x| x.to_le_bytes()));
            std::io::stdout().lock().write_all(&reply)?;
            std::io::stdout().flush()?;
            return Ok(());
        }
        if args == ["--measure-tone"] {
            let request = serde_json::from_slice(&frame(&mut std::io::stdin().lock())?)?;
            let result = oxidal_engine::measurement::measure_tone(
                model_root.as_deref().ok_or("Model store unavailable")?,
                request,
            );
            serde_json::to_writer(std::io::stdout().lock(), &result)?;
            std::io::stdout().flush()?;
            return Ok(());
        }
        if args == ["--measure-loudness-both"] {
            let request = serde_json::from_slice(&frame(&mut std::io::stdin().lock())?)?;
            let result = oxidal_engine::measurement::measure_both(
                model_root.as_deref().ok_or("Model store unavailable")?,
                request,
            );
            serde_json::to_writer(std::io::stdout().lock(), &result)?;
            std::io::stdout().flush()?;
            return Ok(());
        }
        if args == ["--measure-edit"] {
            let request = serde_json::from_slice(&frame(&mut std::io::stdin().lock())?)?;
            let result = oxidal_engine::measurement::measure_edit(
                model_root.as_deref().ok_or("Model store unavailable")?,
                request,
            );
            serde_json::to_writer(std::io::stdout().lock(), &result)?;
            return Ok(());
        }
        if args == ["--measure-paths"] {
            let request = serde_json::from_slice(&frame(&mut std::io::stdin().lock())?)?;
            let result = oxidal_engine::measurement::paths::measure(
                model_root.as_deref().ok_or("Model store unavailable")?,
                request,
            );
            serde_json::to_writer(std::io::stdout().lock(), &result)?;
            std::io::stdout().flush()?;
            return Ok(());
        }
        if args == ["--measure-loudness"] {
            let request = serde_json::from_slice(&frame(&mut std::io::stdin().lock())?)?;
            let result = oxidal_engine::measurement::measure(
                model_root.as_deref().ok_or("Model store unavailable")?,
                request,
            );
            serde_json::to_writer(std::io::stdout().lock(), &result)?;
            std::io::stdout().flush()?;
            return Ok(());
        }
        if args == ["--measure-performance"] {
            let request = serde_json::from_slice(&frame(&mut std::io::stdin().lock())?)?;
            let result = oxidal_engine::performance::measure(
                model_root.as_deref().ok_or("Model store unavailable")?,
                request,
            );
            serde_json::to_writer(std::io::stdout().lock(), &result)?;
            std::io::stdout().flush()?;
            return Ok(());
        }
        if args == ["--check-built-rig"] {
            let settings: StartRig = serde_json::from_slice(&frame(&mut std::io::stdin().lock())?)?;
            let result: Result<(), String> = (|| {
                let world = World::discover().map_err(|error| error.to_string())?;
                let mut resident = ResidentSet::new_with_models(
                    &store,
                    &world,
                    &settings,
                    BUFFER_BUDGET,
                    model_root.as_deref(),
                )?;
                let scenes = resident.snapshot().scenes.ok_or("No built scenes")?;
                if scenes.scenes.len() != 4 {
                    return Err("Expected four built scenes".into());
                }
                let n = settings.stream.input.period_frames as usize;
                let mut input = vec![0.0; n];
                input[0] = 0.125;
                let mut left = vec![0.0; n];
                let mut right = left.clone();
                for scene in scenes.scenes {
                    resident.active_mut().prepare_initial_scene(scene.id)?;
                    resident.process(&[&input, &input], &mut [&mut left, &mut right])?;
                    resident.pump()?;
                }
                Ok(())
            })();
            serde_json::to_writer(std::io::stdout().lock(), &result)?;
            std::io::stdout().flush()?;
            return Ok(());
        }
        if args == ["--check-occurrence"] || args == ["--check-rig"] {
            let input = frame(&mut std::io::stdin().lock())?;
            let (mut settings, scene, history) = if args == ["--check-occurrence"] {
                let request: OccurrenceStart = serde_json::from_slice(&input)?;
                (request.settings, Some(request.scene), None)
            } else {
                let request: WorkingRigCheck = serde_json::from_slice(&input)?;
                (request.settings, None, request.history)
            };
            let result: Result<Option<Recall>, String> = (|| {
                let prepared_history = history
                    .map(|history| {
                        let receipt = oxidal_tone3000::working::copy_history(
                            model_root.as_deref().ok_or("Model store unavailable")?,
                            &history.receipt,
                            &format!("snapshot:{}", history.snapshot),
                            &oxidal_engine::native_working_origin(
                                &settings.revision,
                                &history.node,
                            ),
                            None,
                        )?
                        .ok_or("The prepared native history is empty")?;
                        Ok::<_, String>(Recall {
                            source_revision: settings.revision.clone(),
                            values: vec![],
                            eq: None,
                            models: vec![],
                            working: vec![NodeWorking {
                                node: history.node,
                                receipt,
                            }],
                            sleep_enabled: None,
                            scene_knobs: vec![],
                        })
                    })
                    .transpose()?;
                if let Some(recall) = &prepared_history {
                    settings.recall = Some(recall.clone());
                }
                let world = World::discover().map_err(|error| error.to_string())?;
                let mut resident = ResidentSet::new_with_models(
                    &store,
                    &world,
                    &settings,
                    BUFFER_BUDGET,
                    model_root.as_deref(),
                )?;
                if let Some(scene) = scene {
                    resident.active_mut().prepare_initial_scene(scene)?;
                }
                let n = settings.stream.input.period_frames as usize;
                let zeros = vec![0.0; n];
                resident.process(
                    &[&zeros, &zeros],
                    &mut [&mut vec![0.0; n], &mut vec![0.0; n]],
                )?;
                resident.pump()?;
                Ok(prepared_history)
            })();
            serde_json::to_writer(std::io::stdout().lock(), &result)?;
            std::io::stdout().flush()?;
            return Ok(());
        }
        if args == ["--prepare-native-edit"] {
            let request: PrepareNativeEdit =
                serde_json::from_slice(&frame(&mut std::io::stdin().lock())?)?;
            let world = World::discover()?;
            let recall = oxidal_engine::prepare_native_edit(
                &store,
                &world,
                request,
                model_root.as_deref().ok_or("Model store unavailable")?,
            )?;
            serde_json::to_writer(std::io::stdout().lock(), &recall)?;
            std::io::stdout().flush()?;
            return Ok(());
        }
        if let [mode, id] = args.as_slice()
            && mode == "--copy-playing"
        {
            let request: SaveRequest =
                serde_json::from_slice(&frame(&mut std::io::stdin().lock())?)?;
            let revision = oxidal_engine::copy_playing(
                &store,
                &World::discover()?,
                request,
                model_root.as_deref().ok_or("Model store unavailable")?,
                id,
            )?;
            serde_json::to_writer(std::io::stdout().lock(), &revision)?;
            std::io::stdout().flush()?;
            return Ok(());
        }
        if args != ["--save-revision"] {
            return Err("Unknown rig worker mode".into());
        }
        let (request, target) = serde_json::from_slice::<
            oxidal_audio::lifecycle::SaveInput<SaveRequest>,
        >(&frame(&mut std::io::stdin().lock())?)?
        .into_parts();
        let world = World::discover()?;
        let revision = if let Some(target) = target {
            oxidal_engine::save_named_version(
                &store,
                &world,
                request,
                model_root.as_deref().ok_or("Missing version store")?,
                target,
            )?
        } else if let Some(root) = &model_root {
            oxidal_engine::save_revision_with_models(&store, &world, request, root)?
        } else {
            oxidal_engine::save_revision(&store, &world, request)?
        };
        serde_json::to_writer(std::io::stdout().lock(), &revision)?;
        std::io::stdout().flush()?;
        return Ok(());
    }
    let bytes = frame(&mut std::io::stdin().lock())?;
    let (settings, starting_scene) = match serde_json::from_slice::<OccurrenceStart>(&bytes) {
        Ok(request) => (request.settings, Some(request.scene)),
        Err(_) => (serde_json::from_slice::<StartRig>(&bytes)?, None),
    };
    settings.validate()?;
    let defaults = model_root
        .as_deref()
        .map(oxidal_tone3000::preferences::read)
        .transpose()?
        .map(|snapshot| snapshot.settings)
        .unwrap_or_default();
    let cpus = defaults.render_cpus.as_slice();
    #[cfg(target_env = "gnu")]
    if defaults.compact_worker_stacks {
        let (before, after) = oxidal_audio::realtime::compact_worker_stacks()?;
        eprintln!("Rig default thread stacks {before} -> {after} bytes");
    }
    let stop = Arc::new(AtomicBool::new(false));
    let reader_stop = stop.clone();
    let (commands, received) = mpsc::sync_channel::<WorkerRequest>(1);
    std::thread::spawn(move || {
        oxidal_audio::realtime::leave();
        let mut input = std::io::stdin().lock();
        while let Ok(bytes) = frame(&mut input) {
            let Ok(request) = serde_json::from_slice(&bytes) else {
                break;
            };
            if commands.try_send(request).is_err() {
                break;
            }
        }
        reader_stop.store(true, Ordering::Release);
    });
    let opening = Instant::now();
    let world = World::discover()?;
    eprintln!("Rig plugins opened in {} ms", opening.elapsed().as_millis());
    // Before the rig is built, so its graphs create their lane helpers now on
    // this thread rather than later on the render thread.
    oxidal_engine::render::enable_render_thread();
    let info = oxidal_tone3000::engine_info()?;
    eprintln!(
        "Rig A2 engine {} {}",
        info["a2Engine"], info["a2InstructionSet"]
    );
    let report =
        !settings.prepared.is_empty() && std::env::var(BANK_PROGRESS_ENV).as_deref() == Ok("1");
    let started = Instant::now();
    let mut reading = None;
    let prepared = ResidentSet::new_with_progress(
        &store,
        &world,
        &settings,
        BUFFER_BUDGET,
        model_root.as_deref(),
        cpus.get(1..).unwrap_or_default(),
        |step| {
            match step {
                BankStep::Reading(revision) => reading = Some(revision.to_owned()),
                BankStep::Prepared(count) => {
                    reading = None;
                    if report {
                        let mut output = std::io::stdout().lock();
                        output
                            .write_all(bank_progress(count).as_bytes())
                            .and_then(|_| output.flush())
                            .map_err(|e| e.to_string())?;
                    }
                }
            }
            Ok(())
        },
    );
    let mut session = prepared.map_err(|failure| WorkerFailure {
        failure,
        preset: reading,
    })?;
    if report {
        eprintln!(
            "Prepared {} residents in {:?}",
            settings.prepared.len() + 1,
            started.elapsed()
        );
    }
    if let Some(scene) = starting_scene {
        session.active_mut().prepare_initial_scene(scene)?;
    }
    if stop.load(Ordering::Acquire) {
        return Ok(());
    }
    #[cfg(feature = "qualification")]
    let null = std::env::var("OXIDAL_RIG_QUALIFY_NULL").is_ok_and(|v| v == "1");
    #[cfg(not(feature = "qualification"))]
    let null = false;
    if let Some(settings) = &settings.midi {
        session.snapshot().validate_restored_midi(settings)?;
    }
    // This writer locks stdout for its lifetime. Start it only after the
    // last preparation message has been flushed by the owner.
    let (responses, output) = mpsc::sync_channel::<WorkerReply>(1);
    let writer_stop = stop.clone();
    std::thread::spawn(move || {
        oxidal_audio::realtime::leave();
        let result = (|| -> Result<(), Box<dyn std::error::Error>> {
            let mut stdout = std::io::stdout().lock();
            while let Ok(response) = output.recv() {
                let mut bytes = serde_json::to_vec(&response)?;
                if bytes.len() >= REPLY_LIMIT {
                    return Err("Rig reply too large".into());
                }
                bytes.push(b'\n');
                stdout.write_all(&bytes)?;
                stdout.flush()?;
            }
            Ok(())
        })();
        if result.is_err() {
            writer_stop.store(true, Ordering::Release);
        }
    });
    let mut morph_profiles: Vec<MorphProfile> = Vec::new();
    let mut midi = oxidal_audio::midi::Connection::new(settings.midi.clone());
    // Realtime handoff: a SCHED_RR render thread owns the duplex stream and only
    // processes the rig; this owner thread (JUCE's message thread, which built
    // the rig) does MIDI, JUCE pumping, switching and every request. They share
    // the rig under a short lock.
    let mut late = oxidal_engine::render::LateBlocks::new(&session);
    // Only the owner formats and writes these records. Keep both buffers
    // allocated, never wait for a reader, and count any omitted details.
    let misses = std::sync::Mutex::new(Vec::with_capacity(64));
    let omitted = std::sync::atomic::AtomicU64::new(0);
    let mut reporting = Vec::with_capacity(64);
    session.play_live();
    let owned = std::rc::Rc::new(oxidal_engine::render::SharedRig::new(session));
    let shared = &*owned;
    let frames = std::sync::atomic::AtomicU64::new(0);
    let ready = AtomicBool::new(false);
    let song = oxidal_engine::render::SongClock::default();
    let failure = std::sync::Mutex::new(None::<String>);
    let telemetry = std::sync::Mutex::new(oxidal_audio::meter::Snapshot::default());
    let (host_send, host_recv) = mpsc::sync_channel::<oxidal_audio::tools::HostUtility>(1);
    let period_frames = u64::from(settings.stream.input.period_frames);
    let prime_frames =
        u64::from(settings.stream.input.period_frames * (settings.stream.output.periods - 1));
    let result = std::thread::scope(|scope| -> Result<(), Box<dyn std::error::Error>> {
        let render = scope.spawn(|| {
            if let Some(&cpu) = cpus.first() {
                oxidal_audio::realtime::place_render_thread(cpu);
            }
            // Moved in: only the render thread receives host utilities.
            let host_recv = host_recv;
            let outcome = (|| -> Result<(), String> {
                let mut left = vec![0.0; settings.stream.input.period_frames as usize];
                let mut right = left.clone();
                let zero = left.clone();
                // Bind and warm the active graph on its permanent render thread
                // before ALSA starts. Complex NAM/convolution graphs can spend
                // several audio periods binding ports and filling cold internal
                // schedules; doing that after capture has started turns a graph
                // that fits at steady state into an immediate xrun burst.
                for _ in 0..8 {
                    shared.render(&[&zero, &zero], &mut [&mut left, &mut right])?;
                }
                left.fill(0.0);
                right.fill(0.0);
                let mut stream = {
                    #[cfg(feature = "qualification")]
                    if null {
                        Duplex::qualification_null(settings.stream.clone())?
                    } else {
                        Duplex::open(settings.stream.clone())?
                    }
                    #[cfg(not(feature = "qualification"))]
                    Duplex::open(settings.stream.clone())?
                };
                let mut progress = Instant::now();
                let mut published = Instant::now();
                #[cfg(feature = "qualification")]
                let mut qualification_clock = oxidal_audio::stream::QualificationClock::new(
                    settings.stream.input.period_frames,
                    settings.stream.input.sample_rate,
                );
                while !stop.load(Ordering::Acquire) {
                    let frame = frames.load(Ordering::Relaxed);
                    let mut wait = Duration::ZERO;
                    let step = stream.step(|l, r| {
                        left.copy_from_slice(l);
                        right.copy_from_slice(r);
                        wait = shared.render_live_timed(frame, &[&left, &right], &mut [l, r])?;
                        Ok(())
                    })?;
                    if let Some(block) = stream.take_late_block() {
                        if let Ok(mut buffer) = misses.try_lock()
                            && buffer.len() < buffer.capacity()
                        {
                            buffer.push((frame, block, wait));
                        } else {
                            omitted.fetch_add(1, Ordering::Relaxed);
                        }
                    }
                    song.publish(stream.song());
                    if step == Step::Processed {
                        let total =
                            frames.fetch_add(period_frames, Ordering::AcqRel) + period_frames;
                        progress = Instant::now();
                        if total >= prime_frames {
                            ready.store(true, Ordering::Release);
                        }
                        if published.elapsed() >= Duration::from_millis(50) {
                            if let Ok(mut slot) = telemetry.try_lock() {
                                *slot = stream.telemetry();
                            }
                            published = Instant::now();
                        }
                        if null {
                            #[cfg(feature = "qualification")]
                            qualification_clock.wait();
                        }
                    } else if progress.elapsed() > Duration::from_secs(2) {
                        return Err("Rig PCM made no progress for two seconds".into());
                    }
                    if let Ok(command) = host_recv.try_recv() {
                        stream.host_utility(command);
                        if let Ok(mut slot) = telemetry.lock() {
                            *slot = stream.telemetry();
                        }
                    }
                }
                drop(stream);
                Ok(())
            })();
            if let Err(error) = &outcome {
                eprintln!("Hybrid render stopped: {error}");
                if let Ok(mut slot) = failure.lock() {
                    *slot = Some(error.clone());
                }
            }
            stop.store(true, Ordering::Release);
            outcome
        });
        // Any early return stops the render thread before the scope joins it.
        let _stop_render = StopOnDrop(stop.clone());
        oxidal_audio::realtime::leave();
        let latest = || telemetry.lock().map(|t| *t).unwrap_or_default();
        let mut announced = false;
        let mut switch_reply = false;
        let mut switch_midi = None;
        let mut pump = Instant::now();
        // A change waiting for its moment in the song. MIDI still works.
        let mut timed: Option<(SongTime, usize, WorkerRequest, Instant)> = None;
        let mut reported = Instant::now();
        while !stop.load(Ordering::Acquire) {
            if reported.elapsed() >= Duration::from_secs(2) {
                if let Ok(mut buffer) = misses.lock() {
                    std::mem::swap(&mut reporting, &mut *buffer);
                }
                for (frame, block, wait) in reporting.drain(..) {
                    let total = block.input + block.process + block.output + block.guard;
                    eprintln!(
                        "Late audio frame {frame}: {} us total, input {}, rig {} (lock {}), output {}, guard {} us",
                        total.as_micros(),
                        block.input.as_micros(),
                        block.process.as_micros(),
                        wait.as_micros(),
                        block.output.as_micros(),
                        block.guard.as_micros()
                    );
                }
                let skipped = omitted.swap(0, Ordering::Relaxed);
                if skipped > 0 {
                    eprintln!("Late audio details omitted for {skipped} blocks");
                }
                // Evidence for dropouts: how long audio waited behind this thread.
                let waited = shared.take_render_report(&mut late);
                if late.has_misses() {
                    eprintln!("{late}");
                }
                if waited.elapsed >= Duration::from_micros(100) {
                    let ms = waited.elapsed.as_secs_f64() * 1000.0;
                    match waited.last_owner {
                        Some((what, held)) => eprintln!(
                            "Render waited up to {ms:.3} ms for the rig lock. Last overlapping operation: {what} ({:.3} ms total hold)",
                            held.as_secs_f64() * 1000.0
                        ),
                        None => eprintln!(
                            "Render waited up to {ms:.3} ms for the rig lock. No overlapping owner hold observed"
                        ),
                    }
                }
                reported = Instant::now();
            }
            if let Ok(slot) = failure.lock()
                && let Some(error) = slot.clone()
            {
                return Err(error.into());
            }
            let primed = ready.load(Ordering::Acquire);
            if primed && !announced {
                let rig = shared.lock("announce");
                if !rig.healthy() {
                    return Err("Rig failed before confirming startup".into());
                }
                let mut control = rig.into_snapshot();
                control.midi = midi.status.clone();
                responses.send(WorkerReply {
                    control,
                    telemetry: latest(),
                    processed_frames: frames.load(Ordering::Acquire),
                    error: None,
                })?;
                announced = true;
            }
            // Shared bounded, nonblocking reads outside PCM; failures stay in MIDI status.
            if primed && !switch_reply && !shared.lock("midi state").switching() {
                // Device enumeration/open on a disconnected MIDI input can
                // take several audio periods. Only dispatching a received
                // message needs the rig; retries must never hold its lock.
                let mut turned = false;
                midi.poll_routed(|port, settings, message, consumed| {
                    turned = true;
                    let mut rig = shared.lock("midi message");
                    let owner = rig.active_mut();
                    if !morph_profiles.is_empty()
                        && let Some(result) =
                            owner.morph_midi(&morph_profiles, port, settings, message)
                    {
                        *consumed = true;
                        return result;
                    }
                    owner.midi_message(settings, message)
                });
                if turned {
                    read_back(&owned)?;
                }
            }
            if pump.elapsed() >= Duration::from_millis(10) {
                // JUCE dispatch waits up to 1 ms: run it outside the rig lock so
                // the render thread never waits for it.
                let dispatcher = shared.lock("dispatcher").dispatcher();
                if let Some(dispatcher) = dispatcher {
                    dispatcher.pump().map_err(|e| e.to_string())?;
                }
                shared.tick()?;
                change_models(&owned)?;
                pump = Instant::now();
            }
            if switch_reply && !shared.lock("switch check").switching() {
                let mut rig = shared.lock("switch reply");
                if !rig.healthy() {
                    return Err("Rig failed before confirming the preset switch".into());
                }
                let error = rig.take_switch_error();
                let mut control = rig.into_snapshot();
                if error.is_none() {
                    midi.begin_rig_change();
                    if let Some(settings) = switch_midi.take() {
                        midi.configure(settings);
                    }
                } else {
                    switch_midi = None;
                }
                control.midi = midi.status.clone();
                responses.send(WorkerReply {
                    control,
                    telemetry: latest(),
                    processed_frames: frames.load(Ordering::Acquire),
                    error,
                })?;
                switch_reply = false;
            }
            if !announced || switch_reply {
                std::thread::sleep(Duration::from_millis(2));
                continue;
            }
            let request = if let Some((at, lead, request, limit)) = timed.take() {
                match song.reached(at, lead) {
                    Some(true) => request,
                    Some(false) if Instant::now() < limit => {
                        timed = Some((at, lead, request, limit));
                        std::thread::sleep(Duration::from_micros(500));
                        continue;
                    }
                    // Left wrapped, it is refused below.
                    _ => WorkerRequest::At {
                        song: at,
                        request: Box::new(request),
                    },
                }
            } else {
                let Ok(request) = received.recv_timeout(Duration::from_millis(2)) else {
                    continue;
                };
                if let WorkerRequest::At { song: at, request } = request {
                    let lead = match request.as_ref() {
                        WorkerRequest::Switch { command }
                        | WorkerRequest::RecallSwitch { command, .. } => {
                            shared.lock("switch check").switch_lead(&command.revision)
                        }
                        _ => 0,
                    };
                    timed = Some((at, lead, *request, Instant::now() + Duration::from_secs(1)));
                    continue;
                }
                request
            };
            let what = match &request {
                WorkerRequest::At { .. } => "timed change",
                WorkerRequest::Protect { .. } => "protect",
                WorkerRequest::HostUtility { .. } => "host utility",
                WorkerRequest::Status => "status",
                WorkerRequest::Tempo { .. } => "tempo",
                WorkerRequest::SettleAuthoring => "settle authoring",
                WorkerRequest::Authoring { .. } => "authoring",
                WorkerRequest::Midi { .. } => "midi settings",
                WorkerRequest::MidiTest { .. } => "midi test",
                WorkerRequest::MidiLearn { .. } => "midi learn",
                WorkerRequest::Control { .. } => "control",
                WorkerRequest::RestorePluginDefaults { .. } => "restore plugin defaults",
                WorkerRequest::ApplyBlockSettings { .. } => "apply block settings",
                WorkerRequest::MorphProfiles { .. } => "morph settings",
                WorkerRequest::Morph { .. } => "morph",
                WorkerRequest::Scene { .. } => "scene",
                WorkerRequest::StompGroup { .. } => "stomp group",
                WorkerRequest::Branch { .. } => "branch",
                WorkerRequest::BranchSleep { .. } => "sleeping branches",
                WorkerRequest::Eq { .. } => "eq",
                WorkerRequest::Model { .. } => "model",
                WorkerRequest::Switch { .. } | WorkerRequest::RecallSwitch { .. } => "switch",
            };
            let mut pending_midi = None;
            let mut rig = shared.lock(what);
            let error = match request {
                WorkerRequest::Protect { on } => {
                    midi.protect(on);
                    if on {
                        rig.active_mut().cancel_protected_scene_preview().err()
                    } else {
                        None
                    }
                }
                WorkerRequest::HostUtility { command } => {
                    drop(rig);
                    host_send.send(command)?;
                    // The render thread applies it between blocks.
                    std::thread::sleep(Duration::from_millis(5));
                    rig = shared.lock("host utility");
                    None
                }
                WorkerRequest::Status => None,
                WorkerRequest::At { .. } => Some(SONG_MOVED.into()),
                WorkerRequest::Tempo { bpm, tap_note } => {
                    rig.set_host_tempo(bpm, tap_note);
                    None
                }
                WorkerRequest::SettleAuthoring => {
                    let deadline = Instant::now() + Duration::from_secs(2);
                    loop {
                        match rig.active_mut().settle_authoring() {
                            Ok(true) => break None,
                            Ok(false) if Instant::now() < deadline => {
                                drop(rig);
                                std::thread::sleep(Duration::from_millis(2));
                                rig = shared.lock("settle authoring");
                            }
                            Ok(false) => break Some("Mixed history is still being saved".into()),
                            Err(error) => break Some(error),
                        }
                    }
                }
                WorkerRequest::Authoring { command } => match model_root.as_deref() {
                    Some(root) => {
                        let session = command.session.clone();
                        let started =
                            rig.active_mut()
                                .start_live_edit(command, root, keep_audio_out(&owned));
                        match started {
                            Ok(None) => None,
                            Ok(Some(mut edit)) => {
                                // The rig keeps playing while the edit runs.
                                drop(rig);
                                edit.run();
                                rig = shared.lock("authoring");
                                match rig.session_mut(&session) {
                                    Some(session) => session.finish_live_edit(edit).err(),
                                    None => return Err("The edited rig is gone".into()),
                                }
                            }
                            Err(error) => Some(error),
                        }
                    }
                    None => Some("Native working store unavailable".into()),
                },
                WorkerRequest::Midi { settings } => {
                    pending_midi = Some(settings);
                    None
                }
                WorkerRequest::MidiLearn { on } => {
                    midi.learn(on);
                    None
                }
                WorkerRequest::MidiTest { message } => midi
                    .test(message, |settings, message| {
                        rig.active_mut().midi_message(settings, message)
                    })
                    .and_then(|mapped| {
                        mapped.then_some(()).ok_or_else(|| {
                            "This message is not mapped in the playing preset".into()
                        })
                    })
                    .err(),
                WorkerRequest::Control { command } => {
                    let error = rig.active_mut().apply(command).err();
                    drop(rig);
                    let read = read_back(&owned);
                    rig = shared.lock("control");
                    error.or(read.err())
                }
                WorkerRequest::RestorePluginDefaults { command } => {
                    if rig.switching() {
                        Some("Wait for the prepared preset switch to finish".into())
                    } else {
                        rig.active_mut().restore_plugin_defaults(command).err()
                    }
                }

                WorkerRequest::ApplyBlockSettings {
                    command,
                    plugin,
                    controls,
                } => {
                    if rig.switching() {
                        Some("Wait for the prepared preset switch to finish".into())
                    } else {
                        rig.active_mut()
                            .apply_plugin_settings(command, Some((&plugin, &controls)))
                            .err()
                    }
                }
                WorkerRequest::MorphProfiles { profiles } => {
                    morph_profiles = profiles;
                    None
                }
                WorkerRequest::Morph { command } => rig.active_mut().morph(command).err(),
                WorkerRequest::Scene { command } => rig.active_mut().select_scene(command).err(),
                WorkerRequest::StompGroup { command } => {
                    if rig.switching() {
                        Some("Wait for the prepared preset switch to finish".into())
                    } else {
                        rig.active_mut().stomp_group(command).err()
                    }
                }
                WorkerRequest::Branch { command } => rig.active_mut().set_branch(command).err(),
                WorkerRequest::BranchSleep { command } => {
                    rig.active_mut().set_branch_sleep(command).err()
                }
                WorkerRequest::Eq { command } => rig.active_mut().apply_eq(command).err(),
                WorkerRequest::Model { command } => match model_root.as_deref() {
                    Some(root) => {
                        let started = rig.active_mut().start_live_model(
                            command,
                            root,
                            keep_audio_out(&owned),
                        );
                        match started {
                            Ok(mut step) => {
                                drop(rig);
                                step.run();
                                rig = shared.lock("model");
                                let session = step.session().to_owned();
                                match rig.session_mut(&session) {
                                    Some(session) => session.finish_live_model(step).err(),
                                    None => return Err("The changed rig is gone".into()),
                                }
                            }
                            Err(error) => Some(error),
                        }
                    }
                    None => Some("Model asset store is unavailable".into()),
                },
                request @ (WorkerRequest::Switch { .. } | WorkerRequest::RecallSwitch { .. }) => {
                    let (command, scene, settings) = match request {
                        WorkerRequest::Switch { command } => (command, None, None),
                        WorkerRequest::RecallSwitch {
                            command,
                            scene,
                            midi,
                        } => (command, Some(scene), midi),
                        _ => unreachable!(),
                    };
                    // RecallSwitch carries its mapping (including explicit MIDI off).
                    // Switch receives a separate Midi request after confirmation.
                    let includes_mapping = scene.is_some();
                    // Only this owner changes mappings or edits prepared rigs.
                    // PCM may advance while we validate. Recheck the playing
                    // session and revision under the lock before switching.
                    let valid = if let Some(settings) = settings.as_ref() {
                        let check = rig.capture_switch_midi(&command.revision);
                        drop(rig);
                        let result = check.and_then(|validate| validate(settings));
                        rig = shared.lock("switch");
                        result
                    } else {
                        Ok(())
                    };
                    match valid.and_then(|()| rig.switch_with_scene(command, scene)) {
                        Ok(()) => {
                            switch_midi = includes_mapping.then_some(settings);
                            switch_reply = true;
                            continue;
                        }
                        Err(error) => Some(error),
                    }
                }
            };
            if !rig.healthy() {
                return Err(error.unwrap_or_else(|| "Rig failed".into()).into());
            }
            let mut control = rig.into_snapshot();
            // Validate against the same captured controls we return. Building a
            // second full snapshot under the lock can cost an audio period.
            let error = if let Some(settings) = pending_midi {
                match settings
                    .as_ref()
                    .map(|s| control.validate_midi(s))
                    .transpose()
                {
                    Err(error) => {
                        midi.reject_mapping();
                        Some(error)
                    }
                    Ok(_) => {
                        midi.configure(settings);
                        None
                    }
                }
            } else {
                error
            };
            control.midi = midi.status.clone();
            responses.send(WorkerReply {
                control,
                telemetry: latest(),
                processed_frames: frames.load(Ordering::Acquire),
                error,
            })?;
        }
        stop.store(true, Ordering::Release);
        render
            .join()
            .map_err(|_| "Render thread panicked")?
            .map_err(Into::into)
    });
    // A render failure explains any later owner error (a failed session), so report it first.
    let result = match failure.lock().ok().and_then(|slot| slot.clone()) {
        Some(error) if result.is_err() => Err(error.into()),
        _ => result,
    };
    // The render thread is joined; the owner drops the rig and its engines.
    let rig = std::rc::Rc::into_inner(owned).ok_or("The rig is still in use")?;
    drop(rig.into_inner());
    result
}
#[cfg(target_os = "linux")]
#[derive(Debug)]
struct StopOnDrop(std::sync::Arc<std::sync::atomic::AtomicBool>);
#[cfg(target_os = "linux")]
impl Drop for StopOnDrop {
    fn drop(&mut self) {
        self.stop_flag();
    }
}
#[cfg(target_os = "linux")]
impl StopOnDrop {
    fn stop_flag(&self) {
        self.0.store(true, std::sync::atomic::Ordering::Release);
    }
}
#[cfg(not(target_os = "linux"))]
fn main() -> Result<(), Box<dyn std::error::Error>> {
    Err("Rig playback requires Linux".into())
}
