// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Times 64-frame stereo blocks at 48 kHz: flat, held at a setting, and with
//! every control always moving.
//! @see docs/native-eq.md

use std::time::Instant;

use oxidal_dsp::Noise;
use oxidal_eq::{CONTROLS, EqPlugin};
use oxidal_lv2_plugin::Plugin;

const BLOCK: usize = 64;

fn main() {
    let mut noise = Noise::new(7);
    let input: Vec<f32> = (0..48_000 * 10).map(|_| 0.2 * noise.next()).collect();
    let (mut left, mut right) = ([0.0; BLOCK], [0.0; BLOCK]);
    let flat = CONTROLS.map(|control| control.default);
    let held = [6.0, 120.0, -5.0, 400.0, 4.0, 1600.0, 0.0, 3.0, 4000.0, -2.0];
    for name in ["flat", "held", "moving"] {
        let mut plugin = EqPlugin::<2>::new(48_000.0);
        let mut times: Vec<f32> = input
            .as_chunks::<BLOCK>()
            .0
            .iter()
            .enumerate()
            .map(|(index, x)| {
                // Turns round before any glide can settle.
                let up = index % 32 < 16;
                let controls = match name {
                    "flat" => flat,
                    "held" => held,
                    _ => CONTROLS.map(|c| if up { c.maximum } else { c.minimum }),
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
