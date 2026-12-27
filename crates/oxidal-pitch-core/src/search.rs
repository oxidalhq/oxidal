// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.
// SPDX-FileCopyrightText: 2026 TONE3000
// Adapted from PitchShift.cpp (MIT). See NOTICE and REFERENCES.md.

//! Spread the correlation search across the last few milliseconds of a tap.
#[derive(Debug)]
pub(super) struct Search {
    history: Vec<f32>,
    size: usize,
    step: i64,
    energy: f64,
    origin: i64,
    tap: i64,
    length: usize,
    lo: i64,
    hi: i64,
    next: i64,
    count: i64,
    score: f64,
    best: i64,
    pub correlation: f64,
    pub jump: Option<i64>,
}
impl Search {
    pub fn new(size: usize, rate: f64) -> Self {
        Self {
            history: vec![0.; size * 2],
            size,
            step: (rate / 12000.).round_ties_even().max(1.) as i64,
            energy: 0.,
            origin: 0,
            tap: 0,
            length: 0,
            lo: 0,
            hi: 0,
            next: 0,
            count: 0,
            score: 0.,
            best: 0,
            correlation: 0.,
            jump: None,
        }
    }
    pub fn reset(&mut self) {
        self.history.fill(0.);
        self.cancel();
    }
    pub fn cancel(&mut self) {
        self.count = 0;
        self.jump = None;
    }
    pub fn idle(&self) -> bool {
        self.count == 0 && self.jump.is_none()
    }
    pub fn write(&mut self, now: i64, x: f32) {
        let k = now as usize & (self.size - 1);
        self.history[k] = x;
        self.history[k + self.size] = x;
    }
    fn window(&self, end: i64) -> &[f32] {
        let k = (end as usize & (self.size - 1)) + self.size;
        &self.history[k - self.length..k]
    }
    pub fn begin(
        &mut self,
        now: i64,
        tap: f64,
        length: usize,
        range: std::ops::RangeInclusive<i64>,
        lead: i64,
    ) {
        self.origin = now;
        self.tap = tap.floor() as i64;
        self.length = length;
        self.energy = self
            .window(self.tap)
            .iter()
            .map(|&x| f64::from(x) * f64::from(x))
            .sum();
        self.lo = *range.start();
        self.hi = (*range.end()).max(self.lo);
        self.next = self.lo;
        self.best = self.lo;
        self.score = -1e9;
        self.jump = None;
        let candidates = (self.hi - self.lo) / self.step + 1;
        self.count = (candidates + lead - 1) / lead;
    }
    fn consider(&mut self, delay: i64) {
        let a = self.window(self.tap);
        let b = self.window(self.origin - delay);
        // Match the reference's eight independent float accumulators.
        let mut xy = [0f32; 8];
        let mut yy = [0f32; 8];
        let (ax, tail) = a.as_chunks::<8>();
        let (bx, rest) = b.as_chunks::<8>();
        for (x, y) in ax.iter().zip(bx) {
            for k in 0..8 {
                xy[k] += x[k] * y[k];
                yy[k] += y[k] * y[k];
            }
        }
        for (&x, &y) in tail.iter().zip(rest) {
            xy[0] += x * y;
            yy[0] += y * y;
        }
        let sum = |a: [f32; 8]| a.into_iter().map(f64::from).sum::<f64>();
        let corr = sum(xy) / ((self.energy * sum(yy)).sqrt() + 1e-9);
        let score = (corr - 1.) / (self.origin - self.tap - delay).abs().max(1) as f64;
        if score > self.score {
            self.score = score;
            self.best = delay;
            self.correlation = corr;
        }
    }
    pub fn advance(&mut self) {
        if self.count == 0 {
            return;
        }
        for _ in 0..self.count {
            if self.next > self.hi {
                break;
            }
            self.consider(self.next);
            self.next += self.step;
        }
        if self.next > self.hi {
            let center = self.best;
            for d in self.lo.max(center - self.step + 1)..=self.hi.min(center + self.step - 1) {
                if d != center {
                    self.consider(d);
                }
            }
            self.jump = Some(self.origin - self.best - self.tap);
            self.count = 0;
        }
    }
}

#[derive(Debug)]
pub(super) struct Detector {
    cells: [(f32, f32); 50],
    extremes: (f64, f64),
    recent: (f64, f64),
    hp: f64,
    decay: f64,
    cell: i64,
    prev: f64,
    filtered: f64,
    energy: f64,
}
impl Detector {
    pub fn new(rate: f64) -> Self {
        Self {
            cells: [(1e9, 0.); 50],
            extremes: (1e9, 0.),
            recent: (1e9, 0.),
            hp: (-std::f64::consts::TAU * 600. / rate).exp(),
            decay: (-1. / (rate * 0.002)).exp(),
            cell: (rate * 0.001) as i64,
            prev: 0.,
            filtered: 0.,
            energy: 0.,
        }
    }
    pub fn retrigger(&mut self) {
        let e = self.energy as f32;
        self.cells.fill((e, e));
        self.recent = (e.into(), e.into());
        self.extremes = (self.energy, self.energy);
    }
    pub fn attack(&mut self, now: i64, x: f64) -> bool {
        self.filtered = x - self.prev + self.hp * self.filtered;
        self.prev = x;
        self.energy = self.decay * self.energy + (1. - self.decay) * self.filtered * self.filtered;
        // History is constant for a whole millisecond. Only scan it at cell boundaries.
        if now > 0 && now % self.cell == 0 {
            let i = (now / self.cell) as usize;
            self.cells[(i - 1) % 50] = (self.extremes.0 as f32, self.extremes.1 as f32);
            self.extremes = (1e9, 0.);
            self.recent = (1e9, 0.);
            for j in 5..50 {
                let (low, high) = self.cells[(i + 50 - j) % 50];
                self.recent.0 = self.recent.0.min(low.into());
                self.recent.1 = self.recent.1.max(high.into());
            }
        }
        self.extremes.0 = self.extremes.0.min(self.energy);
        self.extremes.1 = self.extremes.1.max(self.energy);
        self.energy > 1e-7
            && self.energy > self.recent.0 * 7.94
            && self.energy > self.recent.1 * 3.98
    }
}
