// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Times 64-frame stereo blocks at 48 kHz, held open and while always moving.
//! @see docs/native-gate.md

use std::time::Instant;

use oxidal_dsp::Noise;
use oxidal_gate::GatePlugin;
use oxidal_lv2_plugin::Plugin;

const BLOCK: usize = 64;

fn main() {
    let mut noise = Noise::new(7);
    let input: Vec<f32> = (0..48_000 * 10).map(|_| 0.2 * noise.next()).collect();
    let (mut left, mut right) = ([0.0; BLOCK], [0.0; BLOCK]);
    for (name, moving) in [("open", false), ("moving", true)] {
        let mut plugin = GatePlugin::<2>::new(48_000.0);
        let mut times: Vec<f32> = input
            .as_chunks::<BLOCK>()
            .0
            .iter()
            .enumerate()
            .map(|(index, x)| {
                // Under the threshold half the time, with a long release.
                let quiet = moving && index % 64 > 8;
                let controls = [if quiet { -20.0 } else { -60.0 }, 90.0, 0.0, 2000.0];
                let x: [f32; BLOCK] =
                    core::array::from_fn(|i| if quiet { x[i] * 0.01 } else { x[i] });
                let started = Instant::now();
                plugin.process(&controls, &[&x, &x], &mut [&mut left, &mut right]);
                started.elapsed().as_secs_f32() * 1.0e6
            })
            .collect();
        times.sort_by(f32::total_cmp);
        let at = |fraction: f32| times[((times.len() - 1) as f32 * fraction) as usize];
        println!(
            "{name} median_us {:.2} p99_us {:.2} max_us {:.2}",
            at(0.5),
            at(0.99),
            at(1.0)
        );
        assert!(left.iter().chain(&right).all(|x| x.is_finite()));
    }
}
