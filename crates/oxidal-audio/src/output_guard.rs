// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Stereo sample-peak guard after the master, before ALSA. @see docs/audio.md
const CEILING: f32 = 0.8912509; // -1 dBFS

#[derive(Debug)]
pub(super) struct OutputGuard {
    gain: f32,
    release: f32,
    pub limited_frames: u64,
}
impl OutputGuard {
    pub fn new(rate: u32) -> Self {
        Self {
            gain: 1.0,
            release: 1.0 - (-1.0 / (rate as f32 * 0.12)).exp(),
            limited_frames: 0,
        }
    }

    pub fn apply(&mut self, left: &mut [f32], right: &mut [f32]) {
        // The current buffer is already available. Ramp into the strongest
        // peak without queuing another period or shifting the stereo image.
        let mut target = self.gain;
        let mut attack = 0;
        for (i, (&l, &r)) in left.iter().zip(right.iter()).enumerate() {
            let peak = l.abs().max(r.abs());
            if peak.is_finite() && peak * target > CEILING {
                target = CEILING / peak;
                attack = i + 1;
            }
        }
        if attack == 0 && self.gain == 1.0 {
            return;
        }
        let step = (self.gain - target) / attack.max(1) as f32;
        for (i, (l, r)) in left.iter_mut().zip(right.iter_mut()).enumerate() {
            let peak = l.abs().max(r.abs());
            if i < attack {
                self.gain = (self.gain - step).max(target);
            } else {
                self.gain += (1.0 - self.gain) * self.release;
                if 1.0 - self.gain < 0.001 {
                    self.gain = 1.0;
                }
            }
            if peak.is_finite() && peak * self.gain > CEILING {
                self.gain = CEILING / peak;
            }
            if peak > CEILING {
                self.limited_frames = self.limited_frames.saturating_add(1);
            }
            *l *= self.gain;
            *r *= self.gain;
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn links_channels_catches_early_peaks_and_recovers() {
        for rate in [44100, 48000, 96000] {
            let mut guard = OutputGuard::new(rate);
            let mut left = [0.1, 1.2, -0.7, 0.2, 4.0];
            let mut right = left.map(|x| x * -0.5);
            guard.apply(&mut left, &mut right);
            assert_eq!(guard.limited_frames, 2);
            for (&l, r) in left.iter().zip(right) {
                assert!(l.abs() <= CEILING + 1e-6);
                assert_eq!(r, l * -0.5);
            }
            for _ in 0..(rate * 2 / 64) {
                guard.apply(&mut [0.1; 64], &mut [0.2; 64]);
            }
            assert_eq!(guard.gain, 1.0);
            guard.apply(&mut [0.1; 64], &mut [0.2; 64]);
            assert_eq!(guard.limited_frames, 2);
        }
    }
    #[test]
    fn below_ceiling_is_transparent_and_invalid_samples_remain_visible() {
        let mut guard = OutputGuard::new(48000);
        let mut l = [-0.7, 0.0, 0.65, f32::NAN];
        let mut r = [0.3; 4];
        guard.apply(&mut l, &mut r);
        assert_eq!(&l[..3], &[-0.7, 0.0, 0.65]);
        assert!(l[3].is_nan());
        assert_eq!(r, [0.3; 4]);
    }
}
