// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

use oxidal_pitch_core::{LiveShift, Pitch, Window};

#[test]
fn reported_latency_and_settled_bypass() {
    let windows = [
        Window::Live,
        Window::Smooth,
        Window::Ms20,
        Window::Ms30,
        Window::Ms40,
        Window::Ms60,
    ];
    assert_eq!(
        windows.map(|w| w.latency(48000.)),
        [456, 240, 528, 768, 1008, 1488]
    );
    for rate in [44100., 48000., 96000., 192000.] {
        let mut p = Pitch::new(rate);
        let dry = [0.125, -0.25];
        assert_eq!(p.frame(dry), dry);
        for w in windows {
            p.configure(true, -1., w, 0.5, 7300.);
            for _ in 0..6000 {
                assert!(p.frame(dry).into_iter().all(f32::is_finite));
            }
            p.configure(false, -1., w, 1., 0.);
            for _ in 0..6000 {
                p.frame(dry);
            }
            p.finish_block();
            assert_eq!(p.frame(dry), dry);
        }
    }
}

#[test]
fn no_allocation_while_shifting_or_switching() {
    let mut p = Pitch::new(48000.);
    let stats = allocation_counter::measure(|| {
        for interval in [-1, 0, -12, 7, 12, 0] {
            for _ in 0..32 {
                let mut left = [0.13; 128];
                let mut right = [-0.13; 128];
                p.live(
                    LiveShift {
                        semitones: interval,
                        ..LiveShift::default()
                    },
                    &mut left,
                    &mut right,
                );
                assert!(left.into_iter().zip(right).all(|(x, y)| x == -y));
            }
        }
    });
    assert_eq!(stats.count_total, 0);
}

#[test]
fn whole_semitones_produce_the_requested_frequency() {
    for steps in [-12, -5, -2, -1, 1, 2, 7, 12] {
        let mut p = Pitch::new(48000.);
        p.configure(true, steps as f32, Window::Live, 1., 0.);
        let mut previous = 0.;
        let mut count = 0;
        for i in 0..30000 {
            let x = (i as f32 * std::f32::consts::TAU * 220. / 48000.).sin();
            let y = p.frame([x, x])[0];
            if i >= 6000 && y > 0. && previous <= 0. {
                count += 1;
            }
            previous = y;
        }
        let target = 220. * 2f64.powf(steps as f64 / 12.);
        assert!(
            (count as f64 * 2. - target).abs() <= 2.,
            "{steps}: {count} crossings"
        );
    }
}

fn attack_delays(steps: i32, background: f32) -> [usize; 3] {
    // Exercise both digital silence and an open input with residual signal.
    // Use the same attack and threshold as the independent C++ reference.
    [Window::Live, Window::Ms20, Window::Ms30].map(|window| {
        let mut p = Pitch::new(48000.);
        p.configure(true, steps as f32, window, 1., 0.);
        let mut arrivals = Vec::new();
        for n in 0..24 {
            for i in 0..(3200 + n * 43) {
                p.frame([background * (i as f32 * 0.038).cos(); 2]);
            }
            let mut first = None;
            for i in 0..2000 {
                let pick = (i as f32 * 0.03).cos() * (-0.003 * i as f32).exp();
                let y = p.frame([pick; 2])[0];
                if y.abs() > 0.01 && first.is_none() {
                    first = Some(i);
                }
            }
            arrivals.push(first.expect("missing attack"));
        }
        arrivals.sort();
        arrivals[12]
    })
}

#[test]
fn moving_head_attack_times() {
    for steps in [-1, -2, -5, 2] {
        let delays = attack_delays(steps, 0.);
        println!("{steps:+} middle attack in frames (live, 20, 30): {delays:?}");
        assert!(delays[0] < delays[2] && delays[0] < delays[1]);
    }
}

#[test]
fn live_timing_with_a_quiet_signal_between_attacks() {
    for steps in [-1, -2, -5, 2] {
        let delays = attack_delays(steps, 0.0005);
        println!("{steps:+} with background (live, 20, 30): {delays:?}");
        assert!(delays[0] < delays[2] && delays[0] < delays[1]);
    }
}
