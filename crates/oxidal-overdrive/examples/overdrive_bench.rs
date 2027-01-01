// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Times 64-frame stereo blocks at 48 kHz, held still and with every control moving.
//! @see docs/native-overdrive.md

use std::time::Instant;

use oxidal_dsp::Noise;
use oxidal_lv2_plugin::Plugin;
use oxidal_overdrive::OverdrivePlugin;

const BLOCK: usize = 64;

fn main() {
    let mut noise = Noise::new(7);
    let input: Vec<f32> = (0..48_000 * 10).map(|_| 0.2 * noise.next()).collect();
    let (mut left, mut right) = ([0.0; BLOCK], [0.0; BLOCK]);
    for (name, moving) in [("still", false), ("moving", true)] {
        let mut plugin = OverdrivePlugin::<2>::new(48_000.0);
        let mut times: Vec<f32> = input
            .as_chunks::<BLOCK>()
            .0
            .iter()
            .enumerate()
            .map(|(index, x)| {
                // Far jumps, often enough that no glide comes to rest.
                let controls = if moving && index % 20 < 10 {
                    [0.0, 100.0, 100.0, -24.0]
                } else {
                    [100.0, 50.0, 30.0, 12.0]
                };
                let started = Instant::now();
                plugin.process(&controls, &[x, x], &mut [&mut left, &mut right]);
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
