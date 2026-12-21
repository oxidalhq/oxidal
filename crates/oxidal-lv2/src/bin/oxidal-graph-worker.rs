// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Experimental single-owner graph process. EOF stops playback. IPC queues are bounded.
#[cfg(target_os = "linux")]
fn main() -> Result<(), Box<dyn std::error::Error>> {
    use oxidal_audio::stream::{Duplex, Step};
    use oxidal_lv2::{PreparedGraph, World, protocol::*};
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
        let mut bytes = vec![];
        r.take((REQUEST_LIMIT + 1) as u64)
            .read_until(b'\n', &mut bytes)
            .map_err(|e| e.to_string())?;
        if bytes.len() > REQUEST_LIMIT || bytes.last() != Some(&b'\n') {
            return Err("Invalid worker request frame".into());
        }
        Ok(bytes)
    }
    fn reply(
        g: &PreparedGraph,
        frames: u64,
        telemetry: oxidal_audio::meter::Snapshot,
        error: Option<String>,
    ) -> Result<WorkerReply, String> {
        let control = g.snapshot();
        let native_values = control
            .parameters
            .iter()
            .map(|p| {
                g.native_value(&p.id).map(|value| NativeValue {
                    target: p.id.clone(),
                    value,
                })
            })
            .collect::<Result<_, _>>()?;
        Ok(WorkerReply {
            midi: None,
            telemetry,
            control,
            native_values,
            processed_frames: frames,
            error,
        })
    }
    let args: Vec<String> = std::env::args().skip(1).collect();
    if let [mode, uri] = args.as_slice()
        && mode == "--artwork"
    {
        if let Some(bytes) = World::discover()?.artwork(uri)? {
            std::io::stdout().lock().write_all(&bytes)?;
        }
        return Ok(());
    }
    if !args.is_empty() {
        if args.len() != 2 || args[0] != "--catalog" {
            return Err("Expected --catalog <sample-rate> or --artwork <plugin-uri>".into());
        }
        let sample_rate: u32 = args[1].parse()?;
        if !(8000..=192000).contains(&sample_rate) {
            return Err("Invalid catalog sample rate".into());
        }
        // Metadata only: no plugin instances or audio device are opened.
        let world = World::discover()?;
        let owners = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .map(|runtime| runtime.block_on(oxidal_device::packs::ManifestOwners::scan()))
            .unwrap_or_default();
        let mut plugins = world.installed_catalog(f64::from(sample_rate), &owners)?;
        plugins.sort_by(|a, b| a.name.cmp(&b.name).then(a.uri.cmp(&b.uri)));
        let catalog = oxidal_lv2::PluginCatalog {
            sample_rate,
            plugins,
        };
        catalog.validate()?;
        let bytes = serde_json::to_vec(&catalog)?;
        if bytes.len() > oxidal_lv2::CATALOG_LIMIT {
            return Err("LV2 catalog exceeds response limit".into());
        }
        std::io::stdout().lock().write_all(&bytes)?;
        return Ok(());
    }
    // Only playback locks memory and raises priority. Metadata scans must work
    // under ordinary login limits and must not compete with the playing worker.
    // Enter before starting any DSP threads so they inherit the audio policy.
    eprintln!("Effects audio {}", oxidal_audio::realtime::enter());
    let settings: StartGraph = serde_json::from_slice(&frame(&mut std::io::stdin().lock())?)?;
    settings.validate()?;
    let stop = Arc::new(AtomicBool::new(false));
    let reader_stop = stop.clone();
    let (commands, received) = mpsc::sync_channel(1);
    std::thread::spawn(move || {
        oxidal_audio::realtime::leave();
        let mut input = std::io::stdin().lock();
        while let Ok(bytes) = frame(&mut input) {
            let Ok(request) = serde_json::from_slice::<WorkerRequest>(&bytes) else {
                break;
            };
            if commands.try_send(request).is_err() {
                break;
            }
        }
        reader_stop.store(true, Ordering::Release);
    });
    enum MidiUpdate {
        Configure(Option<oxidal_audio::midi::Settings>),
        Learn(bool),
    }
    let (responses, output) = mpsc::sync_channel::<(WorkerReply, Option<MidiUpdate>)>(1);
    let writer_stop = stop.clone();
    std::thread::spawn(move || {
        oxidal_audio::realtime::leave();
        let result = (|| -> Result<(), Box<dyn std::error::Error>> {
            let mut stdout = std::io::stdout().lock();
            // ALSA discovery, reconnect and MIDI reads belong to this non-realtime
            // thread. Only the process holding the audio reservation owns these ports.
            let mut midi = oxidal_audio::midi::Connection::new(None);
            let mut configured = None;
            loop {
                let (mut response, update) = match output.recv_timeout(Duration::from_millis(10)) {
                    Ok(item) => item,
                    Err(mpsc::RecvTimeoutError::Timeout) => {
                        midi.poll(|_, _| Ok(false));
                        continue;
                    }
                    Err(mpsc::RecvTimeoutError::Disconnected) => break,
                };
                match update {
                    Some(MidiUpdate::Configure(settings)) if configured != settings => {
                        let previous_events = midi.status.events;
                        midi.configure(settings.clone());
                        midi.status.events = previous_events;
                        configured = settings;
                    }
                    Some(MidiUpdate::Learn(on)) => midi.learn(on),
                    _ => (),
                }
                midi.poll(|_, _| Ok(false));
                response.midi = Some(midi.status.clone());
                let mut bytes = serde_json::to_vec(&response)?;
                if bytes.len() >= REPLY_LIMIT {
                    return Err("Worker reply too large".into());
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
    let world = World::discover()?;
    let mut graph = PreparedGraph::new(
        &world,
        settings.rig,
        &settings.bindings,
        settings.stream.input.sample_rate.into(),
        settings.stream.input.period_frames as usize,
    )?;
    if let Some(recall) = &settings.recall {
        graph.restore(recall)?;
    }
    #[cfg(feature = "qualification")]
    let null = std::env::var("OXIDAL_GRAPH_QUALIFY_NULL").is_ok_and(|v| v == "1");
    #[cfg(not(feature = "qualification"))]
    let null = false;
    if stop.load(Ordering::Acquire) {
        return Ok(());
    }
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
    let mut processed = 0u64;
    let mut ready = false;
    let mut last_block = Instant::now();
    let mut expiry = Instant::now();
    #[cfg(feature = "qualification")]
    let mut qualification_clock = oxidal_audio::stream::QualificationClock::new(
        settings.stream.input.period_frames,
        settings.stream.input.sample_rate,
    );
    while !stop.load(Ordering::Acquire) {
        if stream.step(|l, r| graph.process(l, r))? == Step::Processed {
            processed += u64::from(settings.stream.input.period_frames);
            last_block = Instant::now();
            if !ready
                && processed
                    >= u64::from(
                        settings.stream.input.period_frames * (settings.stream.output.periods - 1),
                    )
            {
                responses.try_send((reply(&graph, processed, stream.telemetry(), None)?, None))?;
                ready = true;
            }
            if null {
                #[cfg(feature = "qualification")]
                qualification_clock.wait();
            }
        } else if last_block.elapsed() > Duration::from_secs(2) {
            return Err("Graph PCM made no progress for two seconds".into());
        }
        if ready {
            // Control work is serialized between transport steps, never inside the DSP callback.
            // It can allocate; this experimental owner loop is not real-time qualified.
            if expiry.elapsed() >= Duration::from_millis(100) {
                graph.expire_edit(Instant::now())?;
                expiry = Instant::now();
            }
            if let Ok(request) = received.try_recv() {
                let mut midi_update = None;
                let error = match request {
                    WorkerRequest::MidiInput { settings } => {
                        midi_update = Some(MidiUpdate::Configure(settings));
                        None
                    }
                    WorkerRequest::MidiLearn { on } => {
                        midi_update = Some(MidiUpdate::Learn(on));
                        None
                    }
                    WorkerRequest::HostUtility { command } => {
                        stream.host_utility(command);
                        None
                    }
                    WorkerRequest::Status => None,
                    WorkerRequest::Tempo { bpm, tap_note } => {
                        graph.set_host_tempo(bpm, tap_note);
                        None
                    }
                    WorkerRequest::Control { command } => graph.apply(*command, true).err(),
                    WorkerRequest::ApplyBlockSettings {
                        command,
                        plugin,
                        controls,
                    } => graph
                        .apply_plugin_settings(command, Some((&plugin, &controls)))
                        .err(),
                    WorkerRequest::RestorePluginDefaults { command } => {
                        graph.restore_plugin_defaults(command).err()
                    }
                };
                if !graph.healthy() {
                    return Err(error
                        .unwrap_or_else(|| "Effects graph failed".into())
                        .into());
                }
                responses.try_send((
                    reply(&graph, processed, stream.telemetry(), error)?,
                    midi_update,
                ))?;
            }
        }
    }
    drop(stream);
    Ok(())
}
#[cfg(not(target_os = "linux"))]
fn main() -> Result<(), Box<dyn std::error::Error>> {
    Err("Graph playback requires Linux".into())
}
