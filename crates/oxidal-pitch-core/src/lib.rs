// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.
// SPDX-FileCopyrightText: 2026 TONE3000
// Adapted from PitchShift.cpp (MIT). See NOTICE and REFERENCES.md.

//! A shared pair of moving read heads keeps both channels in phase.
//! See docs/native-pitch.md for the difference between live and preset timing.
mod filter;
mod search;
use filter::{Coefficients, Ramp, Section};
use search::{Detector, Search};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Window {
    Live,
    Ms20,
    Ms30,
    Ms40,
    Ms60,
}
impl Window {
    fn bounds(self, rate: f64) -> (i64, i64) {
        let (low, high) = match self {
            Self::Live => (1, 18),
            Self::Ms20 => (2, 20),
            Self::Ms30 => (2, 30),
            Self::Ms40 => (2, 40),
            Self::Ms60 => (2, 60),
        };
        (
            (rate * low as f64 * 0.001) as i64,
            (rate * high as f64 * 0.001) as i64,
        )
    }
    pub fn latency(self, rate: f64) -> u32 {
        let (a, b) = self.bounds(rate);
        ((a + b) / 2) as u32
    }
}

#[derive(Debug)]
struct Channel {
    audio: Vec<f32>,
    high: Vec<f32>,
    filters: [Section; 5],
}
impl Channel {
    fn new(size: usize) -> Self {
        Self {
            audio: vec![0.; size],
            high: vec![0.; size],
            filters: Default::default(),
        }
    }
    fn read(&self, pos: f64) -> f32 {
        let i = pos.floor() as i64;
        let t = (pos - i as f64) as f32;
        let at = |i: i64| self.audio[i as usize & (self.audio.len() - 1)];
        let x = at(i);
        let c = 0.5 * (at(i + 1) - at(i - 1));
        let v = x - at(i + 1);
        let w = c + v;
        let a = w + v + 0.5 * (at(i + 2) - x);
        ((a * t - (w + a)) * t + c) * t + x
    }
    fn blend(
        &mut self,
        indices: (usize, usize),
        wet: f32,
        mix: f32,
        amount: f32,
        coeff: Coefficients,
    ) -> f32 {
        let (now, delayed) = indices;
        let [lp1, lp2, hp1, hp2, phase] = &mut self.filters;
        let low = lp2.split(lp1.split(wet, coeff)[0], coeff)[0];
        self.high[now] = hp2.split(hp1.split(self.audio[now], coeff)[1], coeff)[1];
        let split = low + self.high[delayed];
        let wet = wet + amount * (split - wet);
        let dry = self.audio[delayed];
        let dry = dry + amount * (phase.split(dry, coeff)[2] - dry);
        dry + mix * (wet - dry)
    }
}

#[derive(Debug)]
struct Fade {
    dest: f64,
    progress: f64,
    step: f64,
    correlation: f32,
}

#[derive(Debug)]
pub struct Pitch {
    rate: f64,
    channels: [Channel; 2],
    detector: Detector,
    search: Search,
    window: Window,
    lo: i64,
    hi: i64,
    lead: i64,
    fade_hi: i64,
    fade_lo: i64,
    quiet: i64,
    now: i64,
    tap: f64,
    ratio: f64,
    interval: f32,
    onset: i64,
    prime: i64,
    fade: Option<Fade>,
    power: Ramp,
    mix: Ramp,
    tonality: Ramp,
    cutoff: f32,
    coeff: Coefficients,
    enabled: bool,
    running: bool,
}
impl Pitch {
    /// Allocate for the longest window, correlation, fade and search lead once.
    pub fn new(rate: f64) -> Self {
        let rate = if rate.is_finite() {
            rate.clamp(8000., 192000.)
        } else {
            48000.
        };
        let size = ((rate * 0.213) as usize + 64).next_power_of_two();
        let mut p = Self {
            rate,
            channels: std::array::from_fn(|_| Channel::new(size)),
            detector: Detector::new(rate),
            search: Search::new(size, rate),
            window: Window::Ms30,
            lo: 0,
            hi: 0,
            lead: 0,
            fade_hi: 0,
            fade_lo: 0,
            quiet: 0,
            now: 0,
            tap: 0.,
            ratio: 1.,
            interval: 0.,
            onset: 0,
            prime: 0,
            fade: None,
            power: Ramp::new(rate, 0.),
            mix: Ramp::new(rate, 1.),
            tonality: Ramp::new(rate, 0.),
            cutoff: 0.,
            coeff: Coefficients::new(rate, 2000.),
            enabled: false,
            running: false,
        };
        p.geometry();
        p
    }
    fn ms(&self, n: i64) -> i64 {
        (self.rate * n as f64 * 0.001) as i64
    }
    fn geometry(&mut self) {
        (self.lo, self.hi) = self.window.bounds(self.rate);
        let drift = self.ratio - 1.;
        let mut hi = self.ms(120) as f64;
        let mut lead = self.ms(4) as f64;
        let mut floor = self.ms(6);
        if drift > 0. {
            hi = hi
                .min((self.hi - self.lo) as f64 / (6. * drift))
                .max(floor as f64);
            let cost = drift * (2. * hi + lead + 4.) + 6.;
            let budget = self.hi as f64 * 0.5;
            if cost > budget {
                hi *= budget / cost;
                lead *= budget / cost;
                floor = 8;
            }
        }
        self.fade_hi = floor.max(hi as i64);
        self.fade_lo = self.ms(30).min(self.fade_hi);
        self.lead = (lead as i64).max(1);
    }
    /// Drop buffered audio when the live instrument is replaced by a different source.
    pub fn interrupt(&mut self) {
        self.running = false;
        self.enabled = false;
        self.power = Ramp::new(self.rate, 0.);
    }
    fn prime(&mut self) {
        for ch in &mut self.channels {
            ch.audio.fill(0.);
            ch.high.fill(0.);
            ch.filters = Default::default();
        }
        self.search.reset();
        self.detector = Detector::new(self.rate);
        self.tap = (self.now - self.lo) as f64;
        self.quiet = self.hi + 8;
        self.prime = self.lo + 8;
        self.onset = -(1 << 30);
        self.fade = None;
        self.running = true;
    }
    pub fn configure(&mut self, on: bool, interval: f32, window: Window, mix: f32, cutoff: f32) {
        let interval = if interval.is_finite() {
            interval.clamp(-24., 24.)
        } else {
            0.
        };
        if window != self.window || self.interval != interval {
            let ratio = 2f64.powf(interval as f64 / 12.);
            if self.window != window
                || (self.ratio - ratio).abs() > 0.1
                || self.ratio.total_cmp(&1.) != ratio.total_cmp(&1.)
            {
                self.search.cancel();
            }
            self.window = window;
            self.interval = interval;
            self.ratio = ratio;
            self.geometry();
        }
        if on != self.enabled {
            self.enabled = on;
            if on && !self.running {
                self.prime()
            } else {
                self.power.to(if on { 1. } else { 0. });
            }
        }
        if !self.running {
            return;
        }
        if mix.is_finite() {
            self.mix.to(mix.clamp(0., 1.));
        }
        if self.cutoff != cutoff {
            self.cutoff = cutoff;
            let active = (1000.0..20000.0).contains(&cutoff);
            if active {
                self.coeff = Coefficients::new(self.rate, cutoff.min(self.rate as f32 * 0.49));
            }
            self.tonality.to(if active { 1. } else { 0. });
        }
    }
    fn splice(&mut self, len: i64) {
        if let Some(jump) = self.search.jump.take() {
            let dest = self.tap + jump as f64;
            let delay = self.now as f64 - dest;
            if (2.0..=(self.channels[0].audio.len() - 8) as f64).contains(&delay) {
                self.fade = Some(Fade {
                    dest,
                    progress: 0.,
                    step: 1. / len.max(8) as f64,
                    correlation: self.search.correlation.clamp(0., 1.) as f32,
                });
            }
        }
    }
    fn track(&mut self, control: f32) {
        self.search.write(self.now, control);
        let attack = self.detector.attack(self.now, control.into());
        if self.fade.is_some() {
            return;
        }
        let delay = self.now as f64 - self.tap;
        let drift = (self.ratio - 1.).abs();
        let up = self.ratio > 1.;
        let guard = self
            .lo
            .max(((self.ratio - 1.).max(0.) * self.fade_hi as f64) as i64 + 4);
        let advance = drift * (self.lead + 4) as f64;
        let skip = advance.ceil() as i64;
        let room =
            (drift * if up { self.fade_hi } else { self.ms(6) } as f64).ceil() as i64 + skip + 2;
        let lo = if up {
            (guard + room).min(self.hi)
        } else {
            self.lo
        };
        let hi = if up {
            self.hi
        } else {
            (self.hi - room).max(self.lo)
        };
        let length = self.hi.min(self.ms(25)) as usize;
        let span = self.ms(4);
        if attack && self.now - self.onset > self.ms(40) && delay > (lo + span) as f64 {
            self.onset = self.now;
            self.search
                .begin(self.now, self.tap, length, lo..=(lo + span).min(self.hi), 1);
            self.search.advance();
            self.splice(self.ms(2));
            self.detector.retrigger();
        } else if drift > 0. {
            let remaining = if up {
                delay - guard as f64
            } else {
                self.hi as f64 - delay
            };
            if self.search.idle() && remaining <= advance {
                let range = if up {
                    lo + skip..=hi + skip
                } else {
                    (lo - skip).max(4)..=hi - skip
                };
                self.search
                    .begin(self.now, self.tap, length, range, self.lead);
            }
            if let Some(jump) = self.search.jump
                && remaining <= 0.
            {
                let limit = if up {
                    self.fade_hi as f64
                } else {
                    (self.hi as f64 - (delay - jump as f64) - advance - 2.) / drift
                };
                let t = ((0.95 - self.search.correlation) / (0.95 - 0.6)).clamp(0., 1.);
                self.splice(
                    (self.fade_lo as f64 + t * (self.fade_hi - self.fade_lo) as f64).min(limit)
                        as i64,
                );
            }
        }
        self.search.advance();
    }
    pub fn frame(&mut self, dry: [f32; 2]) -> [f32; 2] {
        if !self.running {
            return dry;
        }
        let mask = self.channels[0].audio.len() - 1;
        let index = self.now as usize & mask;
        let delayed = (self.now - self.lo) as usize & mask;
        if self.window == Window::Live {
            // An open guitar input can carry a little background noise.
            // After a full window below −60 dBFS, crossfade to the shortest
            // safe tap as a note starts. Crossfade for one millisecond.
            if dry[0].abs().max(dry[1].abs()) < 0.001 {
                self.quiet += 1;
            } else {
                if self.quiet > self.hi + 4 {
                    let drift = (self.ratio - 1.).max(0.);
                    // Leave an upward shift room for the fade and next search.
                    let guard = self.lo.max((drift * self.fade_hi as f64) as i64 + 4);
                    let extra = (drift * (self.lo + self.lead + 6) as f64).ceil() as i64;
                    self.search.cancel();
                    self.fade = Some(Fade {
                        dest: (self.now - guard - extra) as f64,
                        progress: 0.,
                        step: 1. / self.lo as f64,
                        correlation: 1.,
                    });
                }
                self.quiet = 0;
            }
        }
        self.track((dry[0] + dry[1]) * 0.5);
        let gains = self.fade.as_mut().map(|f| {
            let b = (0.5 - 0.5 * (std::f64::consts::PI * f.progress).cos()) as f32;
            let a = 1. - b;
            let scale = (a * a + b * b + 2. * a * b * f.correlation).sqrt();
            f.progress += f.step;
            (a / scale, b / scale, f.dest)
        });
        if self.prime > 0 {
            self.prime -= 1;
            if self.prime == 0 && self.enabled {
                self.power.to(1.);
            }
        }
        let power = self.power.next();
        let mix = self.mix.next();
        let tone = self.tonality.next();
        let mut out = dry;
        for (ch, y) in self.channels.iter_mut().zip(&mut out) {
            ch.audio[index] = *y;
            let mut wet = ch.read(self.tap);
            if let Some((a, b, dest)) = gains {
                wet = wet * a + b * ch.read(dest);
            }
            if self.window != Window::Live {
                wet = ch.blend((index, delayed), wet, mix, tone, self.coeff);
            }
            *y = (1. - power) * *y + power * wet;
        }
        if let Some(f) = &mut self.fade {
            if f.progress >= 1. {
                self.tap = f.dest;
                self.fade = None;
            } else {
                f.dest += self.ratio;
            }
        }
        self.tap += self.ratio;
        self.now += 1;
        out
    }
    pub fn finish_block(&mut self) {
        if !self.enabled && self.power.silent() {
            self.running = false;
        }
    }
    pub fn live(&mut self, semitones: i8, left: &mut [f32], right: &mut [f32]) {
        self.configure(
            semitones != 0,
            semitones.clamp(-12, 12) as f32,
            Window::Live,
            1.,
            0.,
        );
        if !self.running {
            return;
        }
        for (l, r) in left.iter_mut().zip(right) {
            [*l, *r] = self.frame([*l, *r]);
        }
        self.finish_block();
    }
}
