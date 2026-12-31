// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

use oxidal_audio::{
    session_media::{InputSource, ring},
    tools::{HostLevels, HostSignal, HostUtility, Transpose},
};

#[test]
fn transpose_only_reaches_live_audio_and_survives_level_edits() {
    let mut host = HostSignal::new(48000, true, HostLevels::default());
    let setting = Transpose {
        enabled: true,
        semitones: -5,
        revision: 1,
        ..Transpose::default()
    };
    host.command(HostUtility::Transpose { setting });
    host.command(HostUtility::Levels {
        levels: HostLevels::default(),
    });
    host.command(HostUtility::Transpose {
        setting: Transpose {
            semitones: 8,
            ..setting
        },
    });
    assert_eq!(host.state().levels.transpose, Some(setting));
    assert_eq!(host.state().transpose_frames, Some(456));
    let (tap, mut raw) = ring(8192);
    host.set_raw_tap(Some(tap));
    let mut left: Vec<_> = (0..4096).map(|n| (n as f32 * 0.04).sin()).collect();
    let input = left.clone();
    let mut right = left.clone();
    host.input(&mut left, &mut right);
    assert_ne!(left[3500..], input[3500..]);
    assert_eq!(left, right);
    let mut saved = vec![0.; 4096];
    assert_eq!(raw.pop(&mut saved), 4096);
    assert_eq!(saved, input);
    let (mut tx, rx) = ring(8192);
    tx.push(&input);
    host.set_input_source(InputSource::Reamp {
        frames: rx,
        trim_and_gate: false,
    });
    host.input(&mut left, &mut right);
    assert_eq!(left, input);
    host.set_input_source(InputSource::Live);
    left.fill(0.);
    right.fill(0.);
    host.input(&mut left, &mut right);
    assert!(left.iter().chain(&right).all(|&x| x == 0.));
    let (mut tx, rx) = ring(8192);
    tx.push(&[0.1, 0.2, 0.3, 0.4]);
    host.set_session_return(Some(rx));
    host.output(&mut left[..2], &mut right[..2]);
    assert_eq!(&left[..2], &[0.1, 0.3]);
    assert_eq!(&right[..2], &[0.2, 0.4]);
}

#[test]
fn smooth_chords_and_keep_tone_are_separate_choices_for_the_live_guitar() {
    let play = |smooth_chords, keep_tone| {
        let mut host = HostSignal::new(48000, true, HostLevels::default());
        host.command(HostUtility::Transpose {
            setting: Transpose {
                semitones: -5,
                enabled: true,
                revision: 1,
                smooth_chords,
                keep_tone,
            },
        });
        let mut left: Vec<_> = (0..24000)
            .map(|n| (n as f32 * 0.011).sin() * 0.3 + (n as f32 * 0.4).sin() * 0.1)
            .collect();
        let mut right = left.clone();
        for (l, r) in left.chunks_mut(64).zip(right.chunks_mut(64)) {
            host.input(l, r);
        }
        assert_eq!(left, right);
        (host.state().transpose_frames, left)
    };
    let (live, plain) = play(false, false);
    let (smooth, steady) = play(true, false);
    assert_eq!((live, smooth), (Some(456), Some(240)));
    assert_ne!(plain, steady);
    assert_ne!(play(false, true).1, plain);
    assert_ne!(play(true, true).1, steady);
}
