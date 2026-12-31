// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

#![cfg(feature = "native")]
use oxidal_lv2::{Plugin, World};
use std::path::Path;
const URI: &str = "urn:oxidal:test:contract";
#[test]
fn contract_features_lifetime_bounds_readback_and_poison() {
    let world = World::bundle(Path::new(env!("OXIDAL_LV2_FIXTURE"))).unwrap();
    let catalog = world.plugins(48000.0).unwrap();
    assert_eq!(catalog.len(), 14);
    // Looking one plugin up gives the same description as listing them all.
    for listed in &catalog {
        let mut listed = listed.clone();
        listed.artwork = false;
        let found = world.plugin(&listed.uri, 48000.0).unwrap().unwrap();
        assert_eq!(
            serde_json::to_value(&found).unwrap(),
            serde_json::to_value(&listed).unwrap()
        );
    }
    assert!(
        world
            .plugin("urn:oxidal:test:absent", 48000.0)
            .unwrap()
            .is_none()
    );
    assert!(world.plugin(URI, 1.0).is_err());
    assert!(world.plugin("bad\0uri", 48000.0).is_err());
    assert!(Plugin::new(&world, "urn:oxidal:test:absent", 48000.0, 64).is_err());
    assert!(
        catalog
            .iter()
            .any(|p| p.uri == "urn:oxidal:test:sleep-tail")
    );
    let info = catalog.iter().find(|p| p.uri == URI).unwrap();
    assert!(!info.name.is_empty());
    assert!(info.unsupported.is_none());
    assert_eq!(info.ports.len(), 6);
    assert!(Plugin::new(&world, "urn:oxidal:test:unsupported", 48000.0, 64).is_err());
    assert!(Plugin::new(&world, URI, 48000.0, 63).is_err());
    let mut plugin = Plugin::new(&world, URI, 48000.0, 64).unwrap();
    drop(world); // Instance keeps metadata/library owner alive.
    assert!(plugin.set(0, 1.0).is_err());
    assert!(plugin.set(1000, 1.0).is_err());
    assert!(plugin.set(4, f32::NAN).is_err());
    assert!(plugin.set(4, 3.0).is_err());
    assert_eq!(plugin.set(4, 0.5).unwrap(), 0.5);
    let mut left = [0.5; 64];
    let mut right = [-0.25; 64];
    plugin.process(&mut left, &mut right).unwrap();
    assert_eq!(left, [0.25; 64]);
    assert_eq!(right, [-0.125; 64]);
    assert!(plugin.process(&mut [0.0; 32], &mut [0.0; 32]).is_err());
    plugin.set(4, 2.0).unwrap();
    assert!(plugin.process(&mut [f32::MAX; 64], &mut [0.0; 64]).is_err());
    let (mut failed_left, mut failed_right) = ([1.0; 64], [1.0; 64]);
    assert!(plugin.process(&mut failed_left, &mut failed_right).is_err());
    assert_eq!(failed_left, [0.0; 64]);
    assert_eq!(failed_right, [0.0; 64]);
    assert!(plugin.set(4, 1.0).is_err());
}
#[test]
fn independent_external_mono_amp_and_delay_preserve_stereo() {
    // Explicit qualification dependency: fail if the external corpus is absent.
    let root = std::env::var("OXIDAL_LV2_EXTERNAL_DIR")
        .expect("Use pnpm lv2:check with installed swh-lv2");
    let world = World::bundle(&Path::new(&root).join("amp-swh.lv2")).unwrap();
    let mut amp = Plugin::new(&world, "http://plugin.org.uk/swh-plugins/amp", 48000.0, 64).unwrap();
    amp.set(0, -6.0206).unwrap();
    let mut left = [0.5; 64];
    let mut right = [-0.25; 64];
    amp.process(&mut left, &mut right).unwrap();
    assert!(left.iter().all(|v| (*v - 0.25).abs() < 1e-5));
    assert!(right.iter().all(|v| (*v + 0.125).abs() < 1e-5));
    let defaults = amp.factory_defaults().unwrap();
    assert_eq!(defaults.values(), [(0, 0.0)]);
    amp.write_defaults(&defaults).unwrap();
    let (mut left, mut right) = ([0.5; 64], [-0.25; 64]);
    amp.process(&mut left, &mut right).unwrap();
    assert_eq!(left, [0.5; 64]);
    assert_eq!(right, [-0.25; 64]);
    let world = World::bundle(&Path::new(&root).join("delay-swh.lv2")).unwrap();
    let mut delay = Plugin::new(
        &world,
        "http://plugin.org.uk/swh-plugins/delay_n",
        48000.0,
        64,
    )
    .unwrap();
    delay.set(3, 128.0 / 48000.0).unwrap();
    let mut left = [0.0; 64];
    let mut right = [0.0; 64];
    left[0] = 0.5;
    right[0] = -0.25;
    delay.process(&mut left, &mut right).unwrap();
    assert_eq!(left, [0.0; 64]);
    assert_eq!(right, [0.0; 64]);
    delay.process(&mut left, &mut right).unwrap();
    assert_eq!(left, [0.0; 64]);
    delay.process(&mut left, &mut right).unwrap();
    assert!((left[0] - 0.5).abs() < 1e-6);
    assert!((right[0] + 0.25).abs() < 1e-6);
    assert!(left[1..].iter().chain(&right[1..]).all(|v| *v == 0.0));
    // Asymmetric routing is explicitly unsupported, not silently downmixed.
    let world = World::bundle(&Path::new(&root).join("gverb-swh.lv2")).unwrap();
    assert!(
        Plugin::new(
            &world,
            "http://plugin.org.uk/swh-plugins/gverb",
            48000.0,
            64
        )
        .is_err()
    );
}

#[test]
fn declared_mono_ports_process_one_signal_and_reject_stereo_calls() {
    let root = std::env::var("OXIDAL_LV2_EXTERNAL_DIR").expect("Use pnpm lv2:check");
    let world = World::bundle(&Path::new(&root).join("amp-swh.lv2")).unwrap();
    let mut amp =
        Plugin::new_ports(&world, "http://plugin.org.uk/swh-plugins/amp", 48000.0, 64).unwrap();
    assert_eq!(amp.channels(), 1);
    assert_eq!(
        amp.info()
            .ports
            .iter()
            .filter(|p| p.audio && p.input)
            .count(),
        1
    );
    amp.set(0, -6.0206).unwrap();
    let mut signal = [0.5; 64];
    amp.process_mono(&mut signal).unwrap();
    assert!(signal.iter().all(|v| (*v - 0.25).abs() < 1e-5));
    assert!(amp.process(&mut [1.0; 64], &mut [1.0; 64]).is_err());
    let mut invalid = [f32::NAN; 64];
    assert!(amp.process_mono(&mut invalid).is_err());
    assert_eq!(invalid, [0.0; 64]);
    amp.process_mono(&mut signal).unwrap(); // invalid input did not poison DSP
    amp.set(0, 24.0).unwrap();
    let mut overflow = [f32::MAX; 64];
    assert!(amp.process_mono(&mut overflow).is_err());
    assert_eq!(overflow, [0.0; 64]);
    assert!(amp.process_mono(&mut signal).is_err());
    assert!(amp.set(0, 0.0).is_err());
    let world = World::bundle(Path::new(env!("OXIDAL_LV2_FIXTURE"))).unwrap();
    let mut stereo = Plugin::new_ports(&world, URI, 48000.0, 64).unwrap();
    assert_eq!(stereo.channels(), 2);
    assert!(stereo.process_mono(&mut [1.0; 64]).is_err());
    let (mut left, mut right) = ([0.4; 64], [-0.2; 64]);
    stereo.set(4, 0.5).unwrap();
    stereo.process(&mut left, &mut right).unwrap();
    assert_eq!(left, [0.2; 64]);
    assert_eq!(right, [-0.1; 64]);
}

#[test]
fn reported_latency_prepares_without_audio_and_rejects_invalid_or_changing_values() {
    let world = World::bundle(Path::new(env!("OXIDAL_LV2_FIXTURE"))).unwrap();
    for uri in ["urn:oxidal:test:latency", "urn:oxidal:test:latency-legacy"] {
        let info = world
            .plugins(48000.0)
            .unwrap()
            .into_iter()
            .find(|p| p.uri == uri)
            .unwrap();
        assert!(info.unsupported.is_none());
        assert_eq!(info.ports.iter().filter(|p| p.latency).count(), 1);
        assert!(
            Plugin::new(&world, uri, 48000.0, 64)
                .unwrap_err()
                .contains("mixed-chain")
        );
        let mut p = Plugin::new_ports(&world, uri, 48000.0, 64).unwrap();
        assert!(p.latency_frames().is_err()); // Unwritten NaN is not zero.
        p.set(3, 137.0).unwrap();
        assert_eq!(p.prepare_latency().unwrap(), 137);
        assert!(p.set(2, 1.0).is_err()); // latency is read-only
        assert!(p.set(3, 12.0).unwrap_err().contains("prepare a new graph"));
        assert_eq!(p.value(3).unwrap(), 137.0);
        assert_eq!(p.latency_frames().unwrap(), 137);
        let mut rendered = Vec::new();
        for b in 0..4 {
            if b == 1 {
                // Rejected edits must not erase the impulse still in flight.
                assert!(p.set(3, 12.0).is_err());
            }
            let mut samples = [0.0; 64];
            if b == 0 {
                samples[0] = 0.75;
            }
            p.process_mono(&mut samples).unwrap();
            rendered.extend(samples);
        }
        assert_eq!(rendered.iter().filter(|v| **v != 0.0).count(), 1);
        assert_eq!(rendered[137], 0.75);
        // Zero-frame queries restore an invalid proposed scalar without consuming PCM.
        for mode in 1..=4 {
            assert!(p.set(4, mode as f32).is_err());
            assert_eq!(p.value(4).unwrap(), 0.0);
            assert_eq!(p.latency_frames().unwrap(), 137);
        }
        p.set(4, 5.0).unwrap();
        let mut samples = [1.0; 64];
        assert!(p.process_mono(&mut samples).is_err()); // spontaneous run-time latency
        assert_eq!(samples, [0.0; 64]);
        assert!(p.set(4, 0.0).is_err()); // poisoned instance cannot resume silently
    }
    for uri in [
        "urn:oxidal:test:latency-input",
        "urn:oxidal:test:latency-duplicate",
    ] {
        assert!(
            world
                .plugins(48000.0)
                .unwrap()
                .iter()
                .find(|p| p.uri == uri)
                .unwrap()
                .unsupported
                .is_some()
        );
        assert!(Plugin::new_ports(&world, uri, 48000.0, 64).is_err());
    }
    for mode in 1..=4 {
        let mut p = Plugin::new_ports(&world, "urn:oxidal:test:latency", 48000.0, 64).unwrap();
        p.set(4, mode as f32).unwrap();
        assert!(p.prepare_latency().is_err());
    }
}

#[test]
fn plugin_defaults_validate_combined_latency_and_leave_hidden_state_and_history_intact() {
    let world = World::bundle(Path::new(env!("OXIDAL_LV2_FIXTURE"))).unwrap();
    let mut latency = Plugin::new_ports(&world, "urn:oxidal:test:latency", 48000.0, 64).unwrap();
    latency.set(3, 12.0).unwrap();
    latency.set(4, 7.0).unwrap();
    assert_eq!(latency.prepare_latency().unwrap(), 13);
    // Neither scalar can be set alone without changing the reported delay.
    assert!(latency.set(3, 13.0).is_err());
    assert!(latency.set(4, 0.0).is_err());
    let defaults = latency.factory_defaults().unwrap();
    assert_eq!(defaults.values(), [(3, 13.0), (4, 0.0)]);
    latency.write_defaults(&defaults).unwrap();
    assert_eq!(latency.latency_frames().unwrap(), 13);
    assert_eq!(latency.value(3).unwrap(), 13.0);
    assert_eq!(latency.value(4).unwrap(), 0.0);

    // Authored fixture overwrites the proposed mode on the final zero-frame query.
    assert!(matches!(
        latency.set_control(4, 8.0),
        Err(oxidal_lv2::ControlError::ReadbackRestored)
    ));
    assert!(latency.healthy());
    assert_eq!(latency.value(4).unwrap(), 0.0);
    latency.set(4, 6.0).unwrap_err(); // persistent invalid reply survives rollback
    assert!(!latency.healthy());

    let mut latent = Plugin::new_ports(&world, "urn:oxidal:test:latency", 48000.0, 64).unwrap();
    latent.set(3, 136.0).unwrap();
    latent.set(4, 7.0).unwrap();
    assert_eq!(latent.prepare_latency().unwrap(), 137);
    let defaults = latent.factory_defaults().unwrap();
    assert!(matches!(
        latent.write_defaults(&defaults),
        Err(oxidal_lv2::ControlError::LatencyRestored)
    ));
    assert_eq!(latent.value(3).unwrap(), 136.0);
    assert_eq!(latent.value(4).unwrap(), 7.0);
    assert_eq!(latent.latency_frames().unwrap(), 137);

    let mut stereo = Plugin::new(&world, URI, 48000.0, 64).unwrap();
    stereo.set(4, 0.5).unwrap();
    stereo.set(5, 0.5).unwrap();
    stereo.process(&mut [1.0; 64], &mut [-0.5; 64]).unwrap();
    let defaults = stereo.factory_defaults().unwrap();
    assert_eq!(defaults.values(), [(4, 1.0)]);
    stereo.write_defaults(&defaults).unwrap();
    assert_eq!(stereo.value(5).unwrap(), 0.5);
    let (mut left, mut right) = ([0.0; 64], [0.0; 64]);
    stereo.process(&mut left, &mut right).unwrap();
    assert_eq!(left, [0.25; 64]);
    assert_eq!(right, [-0.125; 64]);
}

#[test]
fn plugin_defaults_preserve_failed_preparation_latch() {
    let world = World::bundle(Path::new(env!("OXIDAL_LV2_FIXTURE"))).unwrap();
    let mut plugin = Plugin::new_ports(&world, "urn:oxidal:test:atoms", 48000.0, 64).unwrap();
    plugin.set(4, 9.0).unwrap();
    assert!(plugin.prepare_latency().is_err()); // malformed output from run(0)
    assert!(!plugin.healthy());
    assert!(plugin.set_control(4, 0.0).is_err());
}

#[test]
fn stereo_latency_keeps_channels_separate_and_contains_runtime_change() {
    let world = World::bundle(Path::new(env!("OXIDAL_LV2_FIXTURE"))).unwrap();
    let mut p = Plugin::new_ports(&world, "urn:oxidal:test:latency-stereo", 48000.0, 64).unwrap();
    p.set(5, 137.0).unwrap();
    assert_eq!(p.prepare_latency().unwrap(), 137);
    let mut rendered = [Vec::new(), Vec::new()];
    for block in 0..4 {
        let (mut l, mut r) = ([0.0; 64], [0.0; 64]);
        if block == 0 {
            l[0] = 0.75;
            r[0] = -0.25;
        }
        p.process(&mut l, &mut r).unwrap();
        rendered[0].extend(l);
        rendered[1].extend(r);
    }
    for (channel, amplitude) in rendered.iter().zip([0.75, -0.25]) {
        assert_eq!(channel.iter().filter(|v| **v != 0.0).count(), 1);
        assert_eq!(channel[137], amplitude);
    }
    p.set(6, 5.0).unwrap();
    let (mut l, mut r) = ([1.0; 64], [1.0; 64]);
    assert!(p.process(&mut l, &mut r).is_err());
    assert_eq!(l, [0.0; 64]);
    assert_eq!(r, [0.0; 64]);
}

#[test]
fn worker_copies_messages_bounds_queues_and_drains_before_cleanup() {
    use std::time::{Duration, Instant};
    let world = World::bundle(Path::new(env!("OXIDAL_LV2_FIXTURE"))).unwrap();
    let mut p = Plugin::new_ports(&world, "urn:oxidal:test:worker", 48000.0, 64).unwrap();
    assert_eq!(p.prepare_latency().unwrap(), 0);
    assert_eq!(p.value(6).unwrap(), 1.0); // end_run even for run(0)
    p.set(2, 1.0).unwrap(); // schedules while worker is deliberately blocked
    p.process_mono(&mut [1.0; 64]).unwrap();
    assert_eq!(p.value(3).unwrap(), 16.0);
    assert_eq!(p.value(4).unwrap(), 48.0);
    assert_eq!(p.value(5).unwrap(), 0.0);
    p.set(2, 2.0).unwrap(); // release background work
    let deadline = Instant::now() + Duration::from_secs(3);
    while p.value(5).unwrap() < 16.0 {
        assert!(Instant::now() < deadline, "worker responses timed out");
        p.process_mono(&mut [1.0; 64]).unwrap();
        std::thread::sleep(Duration::from_millis(1));
    }
    let mut audio = [0.25; 64];
    p.process_mono(&mut audio).unwrap();
    assert_eq!(audio, [4.0; 64]);
    drop(p); // fixture asserts every accepted request/response completed on correct threads
    for _ in 0..8 {
        let mut p = Plugin::new_ports(&world, "urn:oxidal:test:worker", 48000.0, 64).unwrap();
        p.prepare_latency().unwrap();
        p.set(2, 3.0).unwrap();
        p.process_mono(&mut [1.0; 64]).unwrap();
        drop(p); // slow outstanding work must finish before plugin memory/library is freed
    }
    let mut p = Plugin::new_ports(&world, "urn:oxidal:test:worker", 48000.0, 64).unwrap();
    p.prepare_latency().unwrap();
    p.set(2, 4.0).unwrap();
    let deadline = Instant::now() + Duration::from_secs(3);
    loop {
        let mut audio = [1.0; 64];
        if p.process_mono(&mut audio).is_err() {
            assert_eq!(audio, [0.0; 64]);
            break;
        }
        assert!(Instant::now() < deadline, "worker failure not observed");
        std::thread::sleep(Duration::from_millis(1));
    }
    assert!(p.set(2, 0.0).is_err());
}

#[test]
fn worker_response_backpressure_and_missing_interface_are_explicit() {
    let world = World::bundle(Path::new(env!("OXIDAL_LV2_FIXTURE"))).unwrap();
    assert!(
        Plugin::new_ports(&world, "urn:oxidal:test:missing-worker", 48000.0, 64)
            .unwrap_err()
            .contains("Missing LV2 worker callbacks")
    );
    let mut p = Plugin::new_ports(&world, "urn:oxidal:test:worker", 48000.0, 64).unwrap();
    p.prepare_latency().unwrap();
    p.set(2, 5.0).unwrap();
    // Fixture holds its run until the response burst completes; the host must
    // preserve exactly the accepted messages and report overflow to the plugin.
    assert_eq!(p.value(5).unwrap(), 16.0);
}

#[test]
fn atom_sequences_copy_ordered_events_and_preserve_timing_across_latency_queries() {
    let world = World::bundle(Path::new(env!("OXIDAL_LV2_FIXTURE"))).unwrap();
    let mut p = Plugin::new_ports(&world, "urn:oxidal:test:atoms", 48000.0, 64).unwrap();
    assert!(p.info().ports[2].atom);
    let float = "http://lv2plug.in/ns/ext/atom#Float";
    let midi = "http://lv2plug.in/ns/ext/midi#MidiEvent";
    p.queue_atom(2, 16, float, &0.5_f32.to_ne_bytes()).unwrap();
    assert!(p.queue_atom(2, 4, float, &0.1_f32.to_ne_bytes()).is_err());
    assert!(p.queue_atom(3, 16, float, &[]).is_err());
    assert!(p.queue_atom(2, 64, float, &[]).is_err());
    p.queue_atom(2, 32, midi, &[0xB0, 7, 0]).unwrap();
    p.prepare_latency().unwrap(); // run(0) must not consume timed events
    assert!(p.atom_events(3).unwrap().is_empty());
    let mut signal = [1.0; 64];
    p.process_mono(&mut signal).unwrap();
    assert_eq!(&signal[..16], &[1.0; 16]);
    assert_eq!(&signal[16..32], &[0.5; 16]);
    assert_eq!(&signal[32..], &[0.0; 32]);
    let messages = p.atom_events(3).unwrap();
    assert_eq!(messages.len(), 2);
    assert_eq!(
        (
            messages[0].frame,
            messages[0].type_uri.as_str(),
            messages[0].body.as_slice()
        ),
        (16, float, 0.5_f32.to_ne_bytes().as_slice())
    );
    assert_eq!(
        (
            messages[1].frame,
            messages[1].type_uri.as_str(),
            messages[1].body.as_slice()
        ),
        (32, midi, [0xB0, 7, 0].as_slice())
    );
    p.process_mono(&mut [1.0; 64]).unwrap();
    assert!(p.atom_events(3).unwrap().is_empty()); // consumed exactly once
    assert_eq!(messages[0].body, 0.5_f32.to_ne_bytes()); // returned copy survives next run
    assert!(p.queue_atom(2, 0, float, &[0; 16384]).is_err());
    let payload = vec![42; 8000];
    p.queue_atom(2, 0, "urn:oxidal:test:blob", &payload)
        .unwrap();
    p.queue_atom(2, 1, "urn:oxidal:test:blob", &payload)
        .unwrap();
    assert!(
        p.queue_atom(2, 2, "urn:oxidal:test:blob", &payload)
            .is_err()
    );
    p.process_mono(&mut [1.0; 64]).unwrap();
    assert_eq!(
        p.atom_events(3)
            .unwrap()
            .iter()
            .map(|e| e.body.len())
            .collect::<Vec<_>>(),
        vec![8000, 8000]
    );
}

#[test]
fn malformed_atom_outputs_and_unsupported_buffers_fail_closed() {
    let world = World::bundle(Path::new(env!("OXIDAL_LV2_FIXTURE"))).unwrap();
    for uri in [
        "urn:oxidal:test:atoms-large",
        "urn:oxidal:test:atoms-unsupported",
    ] {
        assert!(Plugin::new_ports(&world, uri, 48000.0, 64).is_err());
        assert!(
            world
                .plugins(48000.0)
                .unwrap()
                .iter()
                .find(|p| p.uri == uri)
                .unwrap()
                .unsupported
                .is_some()
        );
    }
    assert!(Plugin::new(&world, "urn:oxidal:test:atoms", 48000.0, 64).is_err());
    for mode in 1..=6 {
        let mut p = Plugin::new_ports(&world, "urn:oxidal:test:atoms", 48000.0, 64).unwrap();
        p.prepare_latency().unwrap();
        p.set(4, mode as f32).unwrap();
        let mut audio = [1.0; 64];
        assert!(p.process_mono(&mut audio).is_err());
        assert_eq!(audio, [0.0; 64]);
        assert!(p.atom_events(3).is_err());
        assert!(p.queue_atom(2, 0, "urn:test", &[]).is_err());
    }
}

#[test]
fn state_roundtrip_remaps_urids_and_owned_paths_after_original_is_removed() {
    use oxidal_lv2::{PluginState, StatePath};
    let root = std::env::temp_dir().join(format!("oxidal-lv2-state-{}", std::process::id()));
    std::fs::create_dir_all(&root).unwrap();
    let original = root.join("original.bin");
    let replacement = root.join("offline.bin");
    std::fs::write(&original, 0.25_f32.to_ne_bytes()).unwrap();
    let world = World::bundle(Path::new(env!("OXIDAL_LV2_FIXTURE"))).unwrap();
    let mut p = Plugin::new_ports(&world, "urn:oxidal:test:atoms", 48000.0, 64).unwrap();
    assert!(p.has_state());
    p.prepare_latency().unwrap();
    p.queue_atom(
        2,
        0,
        "http://lv2plug.in/ns/ext/atom#Float",
        &0.25_f32.to_ne_bytes(),
    )
    .unwrap();
    p.map_atom_uri("urn:oxidal:test:original-map-entry-a")
        .unwrap();
    p.map_atom_uri("urn:oxidal:test:original-map-entry-b")
        .unwrap();
    let original_token = p.map_atom_uri("urn:oxidal:test:custom-profile").unwrap();
    p.queue_atom(
        2,
        0,
        "http://lv2plug.in/ns/ext/atom#URID",
        &original_token.to_ne_bytes(),
    )
    .unwrap();
    let path = std::ffi::CString::new(original.to_str().unwrap()).unwrap();
    p.queue_atom(
        2,
        0,
        "http://lv2plug.in/ns/ext/atom#Path",
        path.as_bytes_with_nul(),
    )
    .unwrap();
    p.process_mono(&mut [1.0; 64]).unwrap();
    let state = p
        .save_state(&[StatePath {
            absolute: original.clone(),
            alias: "assets/model.bin".into(),
        }])
        .unwrap();
    let bytes = serde_json::to_vec(&state).unwrap();
    assert!(
        !String::from_utf8(bytes.clone())
            .unwrap()
            .contains(original.to_str().unwrap())
    );
    assert!(
        state
            .properties
            .iter()
            .any(|p| p.type_uri.ends_with("#URID") && p.data == b"urn:oxidal:test:custom-profile\0")
    );
    assert!(
        state
            .properties
            .iter()
            .any(|p| p.type_uri.ends_with("#Path") && p.data == b"assets/model.bin\0")
    );
    std::fs::rename(&original, &replacement).unwrap();
    drop(p);
    let state: PluginState = serde_json::from_slice(&bytes).unwrap();
    let paths = [StatePath {
        absolute: replacement.clone(),
        alias: "assets/model.bin".into(),
    }];
    let mut restored = Plugin::new_ports(&world, "urn:oxidal:test:atoms", 48000.0, 64).unwrap();
    // Force different mapped IDs before restore; persisted local integers would be wrong.
    restored.map_atom_uri("urn:oxidal:test:extra").unwrap();
    restored.restore_state(&state, &paths).unwrap();
    assert_ne!(
        restored
            .map_atom_uri("urn:oxidal:test:custom-profile")
            .unwrap(),
        original_token
    );
    let mut audio = [1.0; 64];
    restored.process_mono(&mut audio).unwrap();
    assert_eq!(audio, [0.25; 64]);
    assert_eq!(restored.save_state(&paths).unwrap(), state);
    let mut invalid = state.clone();
    invalid.plugin_uri = "urn:wrong".into();
    assert!(restored.restore_state(&invalid, &paths).is_err());
    assert!(restored.restore_state(&state, &[]).is_err());
    let mut invalid = state.clone();
    invalid.properties.push(invalid.properties[0].clone());
    assert!(restored.restore_state(&invalid, &paths).is_err());
    restored.process_mono(&mut [1.0; 64]).unwrap(); // rejected metadata did not mutate the candidate
    std::fs::remove_dir_all(root).unwrap();
}

#[test]
fn state_callback_failure_or_nonportable_property_invalidates_candidate() {
    let world = World::bundle(Path::new(env!("OXIDAL_LV2_FIXTURE"))).unwrap();
    let mut p = Plugin::new_ports(&world, "urn:oxidal:test:atoms", 48000.0, 64).unwrap();
    p.prepare_latency().unwrap();
    let state = p.save_state(&[]).unwrap();
    p.set(4, 7.0).unwrap();
    assert!(p.restore_state(&state, &[]).is_err());
    let mut audio = [1.0; 64];
    assert!(p.process_mono(&mut audio).is_err());
    assert_eq!(audio, [0.0; 64]);
    let mut p = Plugin::new_ports(&world, "urn:oxidal:test:atoms", 48000.0, 64).unwrap();
    p.prepare_latency().unwrap();
    p.set(4, 8.0).unwrap();
    assert!(p.save_state(&[]).unwrap_err().contains("portable POD"));
    assert!(p.process_mono(&mut [1.0; 64]).is_err());
}

#[test]
fn state_drains_background_work_and_restore_uses_synchronous_schedule() {
    let world = World::bundle(Path::new(env!("OXIDAL_LV2_FIXTURE"))).unwrap();
    let mut p = Plugin::new_ports(&world, "urn:oxidal:test:worker", 48000.0, 64).unwrap();
    p.prepare_latency().unwrap();
    p.set(2, 3.0).unwrap(); // delayed outstanding work
    let state = p.save_state(&[]).unwrap();
    assert_eq!(p.value(5).unwrap(), 1.0); // drained before snapshot
    let mut restored = Plugin::new_ports(&world, "urn:oxidal:test:worker", 48000.0, 64).unwrap();
    restored.restore_state(&state, &[]).unwrap();
    assert_eq!(restored.value(5).unwrap(), 1.0); // restore work completed synchronously
    assert_eq!(restored.save_state(&[]).unwrap(), state);
    restored.set(2, 3.0).unwrap(); // background worker resumes after state operations
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(3);
    while restored.value(5).unwrap() < 2.0 {
        assert!(std::time::Instant::now() < deadline);
        restored.process_mono(&mut [1.0; 64]).unwrap();
        std::thread::sleep(std::time::Duration::from_millis(1));
    }
}

#[test]
#[ignore = "explicit resource-plugin qualification requires a pinned bundle and owned model"]
fn external_resource_plugin_state_restores_after_asset_relocation() {
    use oxidal_lv2::{PluginState, StatePath, StateProperty};
    let bundle = std::env::var("OXIDAL_LV2_STATE_BUNDLE").unwrap();
    let uri = std::env::var("OXIDAL_LV2_STATE_URI").unwrap();
    let model = std::env::var("OXIDAL_LV2_STATE_MODEL").unwrap();
    let key = std::env::var("OXIDAL_LV2_STATE_KEY").unwrap();
    let root =
        std::env::temp_dir().join(format!("oxidal-lv2-external-state-{}", std::process::id()));
    std::fs::create_dir_all(&root).unwrap();
    let original = root.join("source.nam");
    let offline = root.join("offline.nam");
    std::fs::copy(model, &original).unwrap();
    let world = World::bundle(Path::new(&bundle)).unwrap();
    let state = PluginState {
        version: 1,
        plugin_uri: uri.clone(),
        properties: vec![StateProperty {
            key,
            type_uri: "http://lv2plug.in/ns/ext/atom#Path".into(),
            data: b"assets/model.nam\0".to_vec(),
        }],
    };
    let mut p = Plugin::new_ports(&world, &uri, 48000.0, 64).unwrap();
    assert_eq!(p.channels(), 1);
    p.restore_state(
        &state,
        &[StatePath {
            absolute: original.clone(),
            alias: "assets/model.nam".into(),
        }],
    )
    .unwrap();
    let saved = p
        .save_state(&[StatePath {
            absolute: original.clone(),
            alias: "assets/model.nam".into(),
        }])
        .unwrap();
    assert!(
        saved
            .properties
            .iter()
            .any(|p| p.type_uri.ends_with("#Path") && p.data == b"assets/model.nam\0")
    );
    fn render(p: &mut Plugin) -> Vec<f32> {
        let mut rendered = Vec::new();
        for block in 0..256 {
            let mut audio = [0.0; 64];
            for (i, v) in audio.iter_mut().enumerate() {
                *v = ((block * 64 + i) as f32 * 0.031).sin() * 0.1;
            }
            p.process_mono(&mut audio).unwrap();
            if block >= 128 {
                rendered.extend(audio);
            }
        }
        rendered
    }
    let expected = render(&mut p);
    if uri == "http://two-play.com/plugins/toob-nam" {
        let model_type = p
            .info()
            .ports
            .iter()
            .find(|port| port.symbol == "modelType")
            .expect("TooB model readiness port")
            .index;
        assert_eq!(p.value(model_type).unwrap(), 2.0, "A2 model was not loaded");
    }
    drop(p);
    std::fs::rename(&original, &offline).unwrap();
    let mut restored = Plugin::new_ports(&world, &uri, 48000.0, 64).unwrap();
    restored
        .restore_state(
            &saved,
            &[StatePath {
                absolute: offline,
                alias: "assets/model.nam".into(),
            }],
        )
        .unwrap();
    let actual = render(&mut restored);
    let error = expected
        .iter()
        .zip(&actual)
        .map(|(a, b)| (a - b).abs())
        .fold(0.0_f32, f32::max);
    assert!(
        expected.iter().any(|v| v.abs() > 0.0001),
        "silent resource plugin"
    );
    assert!(error < 1e-5, "state recall render error {error}");
    drop(restored);
    std::fs::remove_dir_all(root).unwrap();
}

#[test]
#[ignore = "requires the actual built stereo Moment LV2 bundle"]
fn plugin_defaults_keep_moments_recorded_audio() {
    let bundle = std::env::var_os("OXIDAL_MOMENT_LV2_BUNDLE").expect("Moment test bundle");
    let world = World::bundle(Path::new(&bundle)).unwrap();
    let uri = "urn:oxidal:plugin:moment#stereo";
    let (mut recorded, mut empty) = (
        Plugin::new(&world, uri, 48000.0, 128).unwrap(),
        Plugin::new(&world, uri, 48000.0, 128).unwrap(),
    );
    // Caught Moments' Listen route, width and Time.
    recorded.set(3, 0.0).unwrap();
    recorded.set(14, 35.0).unwrap();
    recorded.set(22, 40.0).unwrap();
    for block in 0..2000 {
        let mut left =
            std::array::from_fn::<_, 128, _>(|i| ((block * 128 + i) as f32 * 0.031).sin() * 0.4);
        let mut right = left.map(|v| -v * 0.5);
        recorded.process(&mut left, &mut right).unwrap();
    }
    let defaults = recorded.factory_defaults().unwrap();
    assert_eq!(defaults.values().len(), 24);
    recorded.write_defaults(&defaults).unwrap();
    assert_eq!(recorded.value(3).unwrap(), 1.0);
    assert_eq!(recorded.value(14).unwrap(), 50.0);
    assert_eq!(recorded.value(22).unwrap(), 0.0);
    let audition = |plugin: &mut Plugin| {
        plugin.set(3, 2.0).unwrap(); // loop only
        plugin.set(5, 1.0).unwrap(); // catch the recorded phrase
        plugin.set(12, 0.0).unwrap(); // no wet effect
        let mut peak = 0.0_f32;
        for _ in 0..100 {
            let (mut left, mut right) = ([0.0; 128], [0.0; 128]);
            plugin.process(&mut left, &mut right).unwrap();
            peak = left.iter().chain(&right).fold(peak, |p, v| p.max(v.abs()));
        }
        peak
    };
    assert!(audition(&mut recorded) > 0.05);
    assert_eq!(audition(&mut empty), 0.0);
}

#[test]
#[ignore = "requires the actual shipped Echo, Motion, Moment and Wah LV2 bundles"]
fn shared_tempo_uses_the_effect_division_without_changing_authored_bpm() {
    for (var, uri, settings) in [
        (
            "OXIDAL_ECHO_LV2_BUNDLE",
            "urn:oxidal:plugin:echo#stereo",
            &[
                ("sync", 1.0),
                ("division", 8.0),
                ("mix", 100.0),
                ("feedback", 0.0),
            ][..],
        ),
        (
            "OXIDAL_MOTION_LV2_BUNDLE",
            "urn:oxidal:plugin:motion#stereo",
            &[
                ("sync", 1.0),
                ("division", 8.0),
                ("mix", 100.0),
                ("depth", 100.0),
            ][..],
        ),
        (
            "OXIDAL_MOMENT_LV2_BUNDLE",
            "urn:oxidal:plugin:moment#stereo",
            &[
                ("link", 3.0),
                ("division", 8.0),
                ("mix", 100.0),
                ("wetmode", 1.0),
                ("route", 0.0),
            ][..],
        ),
        (
            "OXIDAL_WAH_LV2_BUNDLE",
            "urn:oxidal:plugin:wah#stereo",
            &[
                ("sync", 1.0),
                ("division", 8.0),
                ("mix", 100.0),
                ("movement", 2.0),
                ("position", 10.0),
                ("depth", 80.0),
            ][..],
        ),
    ] {
        let bundle = std::env::var_os(var).expect("Built effect bundle");
        let world = World::bundle(Path::new(&bundle)).unwrap();
        let create = || {
            let mut plugin = Plugin::new(&world, uri, 48000.0, 128).unwrap();
            for &(symbol, value) in settings {
                let port = plugin
                    .info()
                    .ports
                    .iter()
                    .find(|row| row.symbol == symbol)
                    .unwrap()
                    .index;
                plugin.set(port, value).unwrap();
            }
            plugin
        };
        let mut authored = create();
        let mut override_bpm = create();
        let mut direct = create();
        let bpm = direct
            .info()
            .ports
            .iter()
            .find(|row| row.symbol == "bpm")
            .unwrap()
            .index;
        let division = direct
            .info()
            .ports
            .iter()
            .find(|p| p.symbol == "division")
            .unwrap()
            .index;
        direct.set(bpm, 90.0).unwrap();
        if uri == "urn:oxidal:plugin:echo#stereo" {
            direct.set(division, 7.0).unwrap();
        }
        override_bpm.set_host_tempo(Some(90.0), Some(oxidal_lv2::TapNote::DottedEighth));
        let mut changed = 0.0_f32;
        for block in 0..600 {
            let input = |channel: f32| {
                std::array::from_fn::<_, 128, _>(|sample| {
                    let n = (block * 128 + sample) as f32;
                    ((n * (0.013 + channel)).sin() + (n * 0.113).cos()) * 0.17
                })
            };
            let mut target = [input(0.0), input(0.025)];
            let mut reference = target;
            let mut saved = target;
            for (plugin, [left, right]) in [
                (&mut override_bpm, &mut target),
                (&mut direct, &mut reference),
                (&mut authored, &mut saved),
            ] {
                plugin.process(left, right).unwrap();
            }
            assert_eq!(target, reference, "{uri} block {block}");
            assert_eq!(override_bpm.value(bpm).unwrap(), 120.0, "{uri}");
            assert_eq!(override_bpm.value(division).unwrap(), 8.0, "{uri}");
            changed = changed.max(
                target
                    .iter()
                    .flatten()
                    .zip(saved.iter().flatten())
                    .map(|(a, b)| (a - b).abs())
                    .fold(0.0, f32::max),
            );
        }
        assert!(
            changed > 1.0e-3,
            "{uri} did not follow its division at 90 BPM"
        );
        override_bpm.set_host_tempo(None, None);
        assert_eq!(override_bpm.value(bpm).unwrap(), 120.0);
        direct.set(bpm, 120.0).unwrap();
        direct.set(division, 8.0).unwrap();
        for _ in 0..16 {
            let (mut left, mut right) = ([0.1; 128], [-0.1; 128]);
            let (mut left_ref, mut right_ref) = (left, right);
            override_bpm.process(&mut left, &mut right).unwrap();
            direct.process(&mut left_ref, &mut right_ref).unwrap();
            assert_eq!(
                [left, right],
                [left_ref, right_ref],
                "{uri} restored authored BPM"
            );
        }
        println!(
            "{uri}: exact 90 BPM division match, nonzero difference {changed} vs authored 120 BPM"
        );
    }
}
