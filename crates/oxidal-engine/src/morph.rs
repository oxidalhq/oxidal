// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! A single timeline for every ramp. @see docs/morph.md
use crate::protocol::{MorphGesture as G, MorphStatus};

#[derive(Debug, Default)]
pub(crate) struct Motion {
    start: f64,
    frames: u32,
    elapsed: u32,
}

impl Motion {
    pub(crate) fn advance(&mut self, m: &mut MorphStatus, frames: usize) {
        self.elapsed = self.elapsed.saturating_add(frames as u32).min(self.frames);
        m.position = if self.elapsed == self.frames {
            m.destination
        } else {
            self.start
                + (m.destination - self.start) * f64::from(self.elapsed) / f64::from(self.frames)
        };
    }

    pub(crate) fn plan(
        m: &mut MorphStatus,
        gesture: G,
        rise: u32,
        fall: u32,
        rate: f64,
    ) -> Result<(Self, u32), String> {
        if !(10..=10000).contains(&rise) || !(10..=10000).contains(&fall) {
            return Err("Morph times must be 10–10000 ms".into());
        }
        let moving = m.destination != m.position;
        let end = match gesture {
            G::Set { position } if (0.0..=1.0).contains(&position) => position,
            G::Gate { down } => f64::from(u8::from(down)),
            G::Toggle => {
                if m.destination >= 0.5 {
                    0.0
                } else {
                    1.0
                }
            }
            G::Step { steps } if (2..=16).contains(&steps) => {
                let n = f64::from(steps);
                if m.destination == 1.0 {
                    0.0
                } else {
                    ((m.destination * n + 1e-8).floor() + 1.0).min(n) / n
                }
            }
            G::Freeze if moving => m.position,
            G::Freeze if m.position == 0.0 || (!m.rising && m.position < 1.0) => 1.0,
            G::Freeze => 0.0,
            _ => return Err("Invalid Morph position or step count".into()),
        };
        if end != m.position {
            m.rising = end > m.position;
        }
        m.destination = end;
        let ms = match gesture {
            G::Set { .. } => 15.0,
            G::Freeze if moving => 0.0,
            _ => f64::from(if m.rising { rise } else { fall }) * (end - m.position).abs(),
        };
        let frames = (rate * ms / 1000.0).round().max(1.0) as u32;
        Ok((
            Self {
                start: m.position,
                frames,
                elapsed: 0,
            },
            frames,
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn base() -> MorphStatus {
        MorphStatus {
            base: "a".into(),
            target: "b".into(),
            position: 0.0,
            destination: 0.0,
            rising: false,
        }
    }
    fn run(m: &mut MorphStatus, g: G) -> (Motion, u32) {
        Motion::plan(m, g, 1000, 2000, 48000.0).unwrap()
    }
    #[test]
    fn freeze_reverses_from_the_rendered_frame() {
        let mut m = base();
        let (mut ramp, n) = run(&mut m, G::Freeze);
        assert_eq!(n, 48000);
        ramp.advance(&mut m, 12000);
        assert_eq!(m.position, 0.25);
        run(&mut m, G::Freeze).0.advance(&mut m, 6400);
        assert_eq!(m.position, 0.25);
        let (mut reverse, n) = run(&mut m, G::Freeze);
        assert_eq!(n, 24000);
        reverse.advance(&mut m, 24001);
        assert_eq!(m.position, 0.0);
        assert_eq!(run(&mut m, G::Freeze).1, 48000);
    }
    #[test]
    fn switch_modes_and_expression() {
        let mut m = base();
        for end in [0.25, 0.5, 0.75, 1.0, 0.0] {
            run(&mut m, G::Step { steps: 4 });
            assert_eq!(m.destination, end);
        }
        run(&mut m, G::Toggle).0.advance(&mut m, 24000);
        assert_eq!(run(&mut m, G::Toggle).1, 48000);
        run(&mut m, G::Gate { down: true }).0.advance(&mut m, 48000);
        assert_eq!(run(&mut m, G::Gate { down: false }).1, 96000);
        run(&mut m, G::Set { position: 0.43 })
            .0
            .advance(&mut m, 720);
        assert_eq!(m.position, 0.43);
        for bad in [
            G::Set { position: f64::NAN },
            G::Set { position: 1.2 },
            G::Step { steps: 0 },
        ] {
            assert!(Motion::plan(&mut m, bad, 200, 200, 48000.0).is_err());
        }
    }
}
