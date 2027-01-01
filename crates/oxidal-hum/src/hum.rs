// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! The hum remover's sound, in real units and with no plugin interface, so any
//! host can wrap it.
//!
//! Two parts share the work. A [`Listener`] runs only while the guitar is
//! quiet: for each multiple of the mains frequency, two weights on a cosine
//! and a sine follow the hum, and the way the weights turn corrects the
//! frequency. The [`Remover`] always runs: it takes the listener's weights
//! once they explain most of the sound, and subtracts that hum from the
//! guitar. While a note plays nothing is learned, so the note stays whole.
//! The longer that lasts, the less sure the phase is, so the hum that is
//! taken away fades, highest multiples first.
//!
//! Sources for each part, and which parts are Oxidal's own, are in
//! `crates/oxidal-hum/REFERENCES.md`.
//! @see docs/native-hum.md

use core::f64::consts::TAU;

use oxidal_dsp::{OnePole, Smoothed, db_to_gain};

/// The most multiples of the mains frequency that can be treated.
pub const MOST_HARMONICS: usize = 32;
/// The two mains frequencies in use, in Hz.
pub const MAINS_HZ: [f64; 2] = [50.0, 60.0];
/// The real frequency is looked for this far from 50 or 60 Hz. It is used only
/// if it is not right at the edge.
pub const SEARCH_HZ: f64 = 0.5;

/// Learning starts after the sound has stayed under the threshold this long.
/// One cycle of 61.7 Hz lasts 16.2 ms, so the gaps inside a note do not count.
const QUIET_MS: f32 = 20.0;
/// Decisions are made this often; everything else happens in every frame.
const STEP_S: f64 = 0.010;
/// The weights' time constant starts here and grows with the time listened...
const FASTEST_S: f64 = 0.02;
/// ...up to this. A notch of 1 / (pi * 0.3) = 1.1 Hz between half-power points.
const SLOWEST_S: f64 = 0.3;
/// The weights have nearly arrived after this much listening. From here on
/// their turning and their level are watched.
const FIRST_TURN_S: f64 = 0.1;
/// New weights are used after this much listening, so a ringing note has shown
/// that it fades, and after they have stayed steady for a while...
const NEW_S: f64 = 0.6;
const STEADY_S: f64 = 0.5;
/// ...or after this much, if they are no more than twice as strong as the hum
/// that is already known.
const KNOWN_S: f64 = 0.2;
/// The listener compares levels over about this time.
const COMPARE_S: f64 = 0.1;
/// The hum is clear when this share of the sound's power, or less, is left.
const LEFT_OVER: f64 = 0.7;
/// The first three multiples hold at least this share of a real hum's power.
/// A quiet note whose pitch is, say, seven times the mains has nothing there.
const LOW_SHARE: f32 = 0.01;
/// Hum keeps its level and a plucked string does not. Each multiple is compared
/// with its own average over this time...
const LEVEL_S: f64 = 0.2;
/// ...and nothing is learned if more than this share of the power has fallen.
const FALLING: f32 = 0.05;
/// The frequency must be steadier than this before the hum is used.
const STEADY_HZ: f64 = 0.03;
/// How wrong the learned frequency may be at best, in Hz...
const SURE_HZ: f64 = 0.003;
/// ...and how fast the mains may move away from it, in Hz per second. Nearly
/// every hourly value measured in a large grid is slower (source 2).
const WANDER_HZ_PER_S: f64 = 0.002;
/// The weights that are subtracted glide with this time constant.
const GLIDE_MS: f32 = 20.0;
/// A weight that fades out stops here, 140 dB under full scale.
const NOTHING: f32 = 1.0e-7;
/// The levels are compared on a copy of the sound between these corners.
const RUMBLE_HZ: f32 = 40.0;
const TREBLE_HZ: f32 = 1000.0;

/// Which mains frequency to treat.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Mains {
    /// Choose 50 or 60 Hz from the sound, or neither.
    Auto,
    Fifty,
    Sixty,
}

impl Mains {
    fn allows(self, index: usize) -> bool {
        match self {
            Self::Auto => true,
            Self::Fifty => index == 0,
            Self::Sixty => index == 1,
        }
    }
}

/// What the player sets.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Settings {
    pub mains: Mains,
    /// Share of the learned hum that is taken away, 0 to 1.
    pub amount: f32,
    /// How many multiples of the mains frequency are treated.
    pub harmonics: usize,
    /// It learns only while the peak level stays under this, in dB.
    pub threshold_db: f32,
}

/// One number for the cosine and one for the sine of each multiple.
#[derive(Debug, Clone, Copy)]
struct Pairs {
    cos: [f32; MOST_HARMONICS],
    sin: [f32; MOST_HARMONICS],
}

const NO_PAIRS: Pairs = Pairs {
    cos: [0.0; MOST_HARMONICS],
    sin: [0.0; MOST_HARMONICS],
};
/// Sums run in this many lanes, so the compiler can use vector instructions.
const LANES: usize = 8;

impl Pairs {
    /// The waves these weights make together.
    fn sum(&self, waves: &Pairs) -> f32 {
        let mut lanes = [0.0_f32; LANES];
        let weights = self.cos.as_chunks::<LANES>().0.iter();
        for (w, x) in weights.zip(waves.cos.as_chunks::<LANES>().0) {
            for lane in 0..LANES {
                lanes[lane] += w[lane] * x[lane];
            }
        }
        let weights = self.sin.as_chunks::<LANES>().0.iter();
        for (w, x) in weights.zip(waves.sin.as_chunks::<LANES>().0) {
            for lane in 0..LANES {
                lanes[lane] += w[lane] * x[lane];
            }
        }
        lanes.iter().sum()
    }

    /// Adds `gain` times the waves to the weights.
    fn add(&mut self, waves: &Pairs, gain: f32) {
        for (w, x) in self.cos.iter_mut().zip(&waves.cos) {
            *w += gain * x;
        }
        for (w, x) in self.sin.iter_mut().zip(&waves.sin) {
            *w += gain * x;
        }
    }

    /// Power of multiple `index` (counted from 0), times two.
    fn power(&self, index: usize) -> f32 {
        self.cos[index] * self.cos[index] + self.sin[index] * self.sin[index]
    }

    /// Power of all multiples together, times two.
    fn total(&self) -> f32 {
        (0..MOST_HARMONICS).map(|k| self.power(k)).sum()
    }

    /// Weights that make the same sound on waves that are `cycles` ahead.
    fn turned(&self, cycles: f64) -> Self {
        let mut turned = *self;
        if cycles != 0.0 {
            let waves = waves(cycles_to_pair(cycles));
            for k in 0..MOST_HARMONICS {
                let (c, s) = (waves.cos[k], waves.sin[k]);
                turned.cos[k] = self.cos[k] * c - self.sin[k] * s;
                turned.sin[k] = self.sin[k] * c + self.cos[k] * s;
            }
        }
        turned
    }
}

fn cycles_to_pair(cycles: f64) -> (f64, f64) {
    let (sin, cos) = (cycles * TAU).sin_cos();
    (cos, sin)
}

/// Cosine and sine of every multiple of one angle, by repeated multiplying.
fn waves((cos, sin): (f64, f64)) -> Pairs {
    let (c, s) = (cos as f32, sin as f32);
    let mut waves = NO_PAIRS;
    (waves.cos[0], waves.sin[0]) = (c, s);
    for k in 1..LANES {
        let (a, b) = (waves.cos[k - 1], waves.sin[k - 1]);
        (waves.cos[k], waves.sin[k]) = (a * c - b * s, a * s + b * c);
    }
    let (c, s) = (waves.cos[LANES - 1], waves.sin[LANES - 1]);
    for group in 1..MOST_HARMONICS / LANES {
        let start = group * LANES;
        for k in start..start + LANES {
            let (a, b) = (waves.cos[k - LANES], waves.sin[k - LANES]);
            (waves.cos[k], waves.sin[k]) = (a * c - b * s, a * s + b * c);
        }
    }
    waves
}

/// An oscillator at the mains frequency. The phase is added up in double
/// precision, and the running cosine and sine are made afresh from it in
/// every step, so small errors do not build up over hours.
#[derive(Debug, Clone, Copy)]
struct Tone {
    rate: f64,
    hertz: f64,
    /// In cycles.
    phase: f64,
    now: (f64, f64),
    turn: (f64, f64),
}

impl Tone {
    fn new(rate: f64, hertz: f64) -> Self {
        let mut tone = Self {
            rate,
            hertz,
            phase: 0.0,
            now: (1.0, 0.0),
            turn: (1.0, 0.0),
        };
        tone.tune(hertz);
        tone
    }

    fn tune(&mut self, hertz: f64) {
        self.hertz = hertz;
        self.turn = cycles_to_pair(hertz / self.rate);
    }

    fn advance(&mut self) {
        self.phase += self.hertz / self.rate;
        let ((a, b), (c, s)) = (self.now, self.turn);
        self.now = (a * c - b * s, a * s + b * c);
    }

    fn refresh(&mut self) {
        self.phase -= self.phase.floor();
        self.now = cycles_to_pair(self.phase);
    }
}

/// Keeps the part of a sound in which hum is strongest.
#[derive(Debug, Clone, Copy, Default)]
struct Band {
    rumble: OnePole,
    treble: [OnePole; 2],
}

impl Band {
    fn new(rate: f32) -> Self {
        let mut band = Self::default();
        band.rumble.set_cutoff(rate, RUMBLE_HZ);
        for filter in &mut band.treble {
            filter.set_cutoff(rate, TREBLE_HZ);
        }
        band
    }

    fn next(&mut self, x: f32) -> f32 {
        let x = self.rumble.highpass(x);
        let x = self.treble[0].lowpass(x);
        self.treble[1].lowpass(x)
    }
}

/// Follows a hum near one mains frequency while the guitar is quiet.
#[derive(Debug, Clone)]
struct Listener<const N: usize> {
    nominal: f64,
    /// The last frequency that was trusted.
    known: f64,
    tone: Tone,
    weights: [Pairs; N],
    before: [Pairs; N],
    bands: [Band; N],
    /// Power left after the hum is taken away, in this step and averaged.
    left: f64,
    left_over: f64,
    /// How far off the frequency seems to be, in Hz, averaged. Nothing until
    /// the frequency is being corrected.
    off: Option<f64>,
    /// Average power of each multiple, all channels together.
    usual: [f32; MOST_HARMONICS],
    /// Seconds since that power last fell.
    steady: f64,
}

impl<const N: usize> Listener<N> {
    fn new(rate: f32, nominal: f64) -> Self {
        Self {
            nominal,
            known: nominal,
            tone: Tone::new(f64::from(rate), nominal),
            weights: [NO_PAIRS; N],
            before: [NO_PAIRS; N],
            bands: [Band::new(rate); N],
            left: 0.0,
            left_over: 0.0,
            off: None,
            usual: [0.0; MOST_HARMONICS],
            steady: 0.0,
        }
    }

    /// Starts afresh from the last trusted frequency. The level filters go on
    /// from `bands`, which already hear the sound.
    fn start(&mut self, bands: &[Band; N]) {
        self.tone.tune(self.known);
        self.tone.refresh();
        self.weights = [NO_PAIRS; N];
        self.before = [NO_PAIRS; N];
        self.bands = *bands;
        self.left = 0.0;
        self.left_over = 0.0;
        self.off = None;
        self.usual = [0.0; MOST_HARMONICS];
        self.steady = 0.0;
    }

    /// Takes the hum found so far from one frame and corrects the weights by
    /// what is left: equation 50 of the paper, with `gain` as its 2 mu.
    fn hear(&mut self, frame: &[f32; N], gain: f32) {
        self.tone.advance();
        let waves = waves(self.tone.now);
        let channels = self.weights.iter_mut().zip(&mut self.bands);
        for ((weights, band), &sample) in channels.zip(frame) {
            let left = sample - weights.sum(&waves);
            weights.add(&waves, gain * left);
            let heard = f64::from(band.next(left));
            self.left += heard * heard;
        }
    }

    /// Corrects the frequency by how far the weights turned in one step.
    /// Every multiple `k` turns `k` times as far, so the least-squares answer
    /// weighs each by `k` and its power.
    fn study(&mut self, listened: f64, keep: f64) {
        self.left_over = self.left_over * keep + self.left;
        self.left = 0.0;
        self.tone.refresh();
        let (mut turned, mut size) = (0.0_f64, 0.0_f64);
        for (now, before) in self.weights.iter().zip(&self.before) {
            for k in 0..MOST_HARMONICS {
                let (a, b) = (f64::from(before.cos[k]), f64::from(before.sin[k]));
                let (c, d) = (f64::from(now.cos[k]), f64::from(now.sin[k]));
                let multiple = (k + 1) as f64;
                turned += multiple * (b * c - a * d);
                size += multiple * multiple * (a * a + b * b);
            }
        }
        self.before = self.weights;
        // A plain average at first, as for the weights.
        let share = STEP_S / (listened - FIRST_TURN_S).clamp(STEP_S, LEVEL_S);
        let (mut all, mut fell) = (0.0, 0.0_f32);
        for k in 0..MOST_HARMONICS {
            let power = self.power(k);
            self.usual[k] += (power - self.usual[k]) * share as f32;
            all += power;
            fell = (self.usual[k] - power).max(fell);
        }
        self.steady += STEP_S;
        if fell > FALLING * all {
            self.steady = 0.0;
        }
        if listened < FIRST_TURN_S || size <= 0.0 {
            return;
        }
        let off = (turned / (size * TAU * STEP_S)).clamp(-SEARCH_HZ, SEARCH_HZ);
        // The weights answer after their own time constant. With this gain the
        // two together overshoot by about 4 % and settle sooner than with less.
        let gain = STEP_S / (2.0 * listened.clamp(FASTEST_S, SLOWEST_S));
        let hertz = self.tone.hertz + gain * off;
        let (lowest, highest) = (self.nominal - SEARCH_HZ, self.nominal + SEARCH_HZ);
        self.tone.tune(hertz.clamp(lowest, highest));
        let usual = self.off.unwrap_or(off);
        self.off = Some(usual + (off - usual) * (1.0 - keep));
    }

    fn power(&self, k: usize) -> f32 {
        self.weights.iter().map(|weights| weights.power(k)).sum()
    }

    /// Whether most of the sound is hum with a steady level and frequency.
    fn clear(&self, sound: f64) -> bool {
        let sum = |multiples: usize| (0..multiples).map(|k| self.power(k)).sum::<f32>();
        self.left_over < LEFT_OVER * sound
            && self.steady > 0.0
            && self.off.is_some_and(|off| off.abs() < STEADY_HZ)
            && (self.tone.hertz - self.nominal).abs() < 0.9 * SEARCH_HZ
            && sum(3) >= LOW_SHARE * sum(MOST_HARMONICS)
    }
}

/// Subtracts the learned hum from `N` channels.
#[derive(Debug, Clone)]
struct Remover<const N: usize> {
    /// Which mains frequency was learned, if any.
    learned: Option<usize>,
    tone: Tone,
    /// As learned.
    weights: [Pairs; N],
    /// What the weights in use glide to, and the weights in use.
    goal: [Pairs; N],
    used: [Pairs; N],
    idle: bool,
    /// How wrong the frequency may be by now, in Hz, and the phase, in cycles.
    unsure: f64,
    slipped: f64,
}

/// A hum remover for `N` channels that share one frequency.
#[derive(Debug, Clone)]
pub struct Hum<const N: usize> {
    rate: f64,
    settings: Settings,
    threshold: f32,
    rumble: [OnePole; N],
    bands: [Band; N],
    /// Frames since the level last reached the threshold.
    quiet: u32,
    wait: u32,
    /// Seconds of listening in this quiet moment.
    listened: f64,
    listening: bool,
    /// Power of the sound, in this step and averaged.
    heard: f64,
    sound: f64,
    /// The sound times what is subtracted, and the latter's power.
    alike: f64,
    taken: f64,
    listeners: [Listener<N>; 2],
    remover: Remover<N>,
    glide: f32,
    step: u32,
    steps: u32,
}

impl<const N: usize> Hum<N> {
    pub fn new(rate: f32, settings: Settings) -> Self {
        let mut rumble = [OnePole::default(); N];
        for filter in &mut rumble {
            filter.set_cutoff(rate, RUMBLE_HZ);
        }
        let mut glide = Smoothed::new(rate, GLIDE_MS, 0.0);
        glide.set(1.0);
        let mut hum = Self {
            rate: f64::from(rate),
            settings,
            threshold: 0.0,
            rumble,
            bands: [Band::new(rate); N],
            quiet: 0,
            wait: (rate * QUIET_MS * 0.001) as u32,
            listened: 0.0,
            listening: false,
            heard: 0.0,
            sound: 0.0,
            alike: 0.0,
            taken: 0.0,
            listeners: MAINS_HZ.map(|nominal| Listener::new(rate, nominal)),
            remover: Remover {
                learned: None,
                tone: Tone::new(f64::from(rate), MAINS_HZ[0]),
                weights: [NO_PAIRS; N],
                goal: [NO_PAIRS; N],
                used: [NO_PAIRS; N],
                idle: true,
                unsure: 0.0,
                slipped: 0.0,
            },
            // The share of the way that a one-pole glide covers in a frame.
            glide: glide.next(),
            step: 0,
            steps: (f64::from(rate) * STEP_S).round() as u32,
        };
        hum.set(settings);
        hum
    }

    /// Takes new settings. What is subtracted glides to them.
    pub fn set(&mut self, settings: Settings) {
        if settings.mains != self.settings.mains {
            self.listening = false;
        }
        self.settings = settings;
        self.threshold = db_to_gain(settings.threshold_db);
        if let Some(index) = self.remover.learned
            && !settings.mains.allows(index)
        {
            self.remover.learned = None;
        }
    }

    /// The learned mains frequency in Hz, or nothing if there is no clear hum.
    pub fn mains_hz(&self) -> Option<f64> {
        self.remover.learned.map(|_| self.remover.tone.hertz)
    }

    /// Hears one frame and returns it without the hum.
    pub fn next(&mut self, frame: [f32; N]) -> [f32; N] {
        let sound = frame.map(|x| x.clamp(-1.0, 1.0));
        let mut peak = 0.0_f32;
        for (filter, x) in self.rumble.iter_mut().zip(sound) {
            peak = peak.max(filter.highpass(x).abs());
        }
        for (band, x) in self.bands.iter_mut().zip(sound) {
            let heard = f64::from(band.next(x));
            self.heard += heard * heard;
        }
        if peak >= self.threshold {
            self.quiet = 0;
            self.listening = false;
        } else {
            self.quiet = self.quiet.saturating_add(1);
            if self.quiet > self.wait {
                self.listen(&sound);
            }
        }
        let output = self.subtract(frame, &sound);
        self.step += 1;
        if self.step >= self.steps {
            self.step = 0;
            self.decide();
        }
        output
    }

    fn listen(&mut self, sound: &[f32; N]) {
        if !self.listening {
            self.listening = true;
            self.listened = 0.0;
            (self.heard, self.sound) = (0.0, 0.0);
            (self.alike, self.taken) = (0.0, 0.0);
            for listener in &mut self.listeners {
                listener.start(&self.bands);
            }
        }
        self.listened += 1.0 / self.rate;
        // The weights settle with a time constant of 1 / (mu * rate), and
        // letting it grow with time makes them a plain average at first.
        let seconds = self.listened.clamp(FASTEST_S, SLOWEST_S);
        let gain = (2.0 / (seconds * self.rate)) as f32;
        for (index, listener) in self.listeners.iter_mut().enumerate() {
            if self.settings.mains.allows(index) {
                listener.hear(sound, gain);
            }
        }
    }

    fn subtract(&mut self, frame: [f32; N], sound: &[f32; N]) -> [f32; N] {
        let remover = &mut self.remover;
        remover.tone.advance();
        if remover.idle {
            return frame;
        }
        let waves = waves(remover.tone.now);
        let mut output = frame;
        for channel in 0..N {
            let hum = remover.used[channel].sum(&waves);
            output[channel] = frame[channel] - hum;
            self.alike += f64::from(hum * sound[channel]);
            self.taken += f64::from(hum * hum);
            let (used, goal) = (&mut remover.used[channel], &remover.goal[channel]);
            for (used, goal) in used.cos.iter_mut().zip(&goal.cos) {
                *used += (goal - *used) * self.glide;
            }
            for (used, goal) in used.sin.iter_mut().zip(&goal.sin) {
                *used += (goal - *used) * self.glide;
            }
        }
        output
    }

    /// Runs every [`STEP_S`]: takes over what was learned, or lets it fade.
    fn decide(&mut self) {
        self.remover.tone.refresh();
        let keep = (-STEP_S / COMPARE_S).exp();
        self.sound = self.sound * keep + self.heard;
        self.heard = 0.0;
        self.alike *= keep;
        self.taken *= keep;
        let mut fresh = false;
        if self.listening {
            for (index, listener) in self.listeners.iter_mut().enumerate() {
                if self.settings.mains.allows(index) {
                    listener.study(self.listened, keep);
                }
            }
            // Under one half, subtracting makes the sound louder: the hum has
            // changed or gone. Let go of it and listen afresh. A louder note
            // hides the answer.
            if self.remover.learned.is_some()
                && self.listened > COMPARE_S
                && self.alike < 0.5 * self.taken
                && self.sound < 4.0 * self.taken
            {
                self.remover.learned = None;
                self.listening = false;
            } else if self.listened > KNOWN_S {
                fresh = self.take_over();
            }
        }
        self.remover.fade(fresh, &self.settings);
    }

    /// Hands the clearest hum to the remover. Returns whether there was one.
    fn take_over(&mut self) -> bool {
        let clear = |index: &usize| {
            self.settings.mains.allows(*index) && self.listeners[*index].clear(self.sound)
        };
        let left = |index: &usize| self.listeners[*index].left_over;
        let Some(best) = (0..MAINS_HZ.len())
            .filter(clear)
            .min_by(|a, b| left(a).total_cmp(&left(b)))
        else {
            return false;
        };
        let (listener, remover) = (&mut self.listeners[best], &mut self.remover);
        let known = remover.learned == Some(best);
        let power = |weights: &[Pairs; N]| weights.iter().map(Pairs::total).sum::<f32>();
        let like_before = known && power(&listener.weights) <= 2.0 * power(&remover.weights);
        let proven = self.listened >= NEW_S && listener.steady >= STEADY_S;
        if !like_before && !proven {
            return false;
        }
        if !known && !remover.idle {
            // Another hum is still fading out.
            remover.learned = None;
            return false;
        }
        let ahead = listener.tone.phase - remover.tone.phase;
        for used in &mut remover.used {
            *used = used.turned(ahead);
        }
        listener.known = listener.tone.hertz;
        remover.learned = Some(best);
        remover.tone = listener.tone;
        remover.weights = listener.weights;
        remover.unsure = SURE_HZ + listener.off.unwrap_or(0.0).abs();
        remover.slipped = 0.0;
        true
    }
}

impl<const N: usize> Remover<N> {
    /// Works out how much of each multiple may still be taken away.
    fn fade(&mut self, fresh: bool, settings: &Settings) {
        if !fresh {
            self.slipped += self.unsure * STEP_S;
            self.unsure += WANDER_HZ_PER_S * STEP_S;
        }
        // At a quarter of a cycle even the mains itself can no longer be
        // matched. Everything above it is gone by then.
        if self.slipped >= 0.25 {
            self.learned = None;
        }
        self.idle = true;
        for channel in 0..N {
            for k in 0..MOST_HARMONICS {
                let share = self.share(k, settings);
                let weights = &self.weights[channel];
                let goal = [weights.cos[k] * share, weights.sin[k] * share];
                let used = &mut self.used[channel];
                if share == 0.0 && used.power(k) < NOTHING * NOTHING {
                    (used.cos[k], used.sin[k]) = (0.0, 0.0);
                } else {
                    self.idle = false;
                }
                let aims = &mut self.goal[channel];
                [aims.cos[k], aims.sin[k]] = goal;
            }
        }
    }

    /// Share of multiple `k + 1` to take away. If the phase may be wrong by
    /// up to an angle `p`, taking away the share `g` leaves at most
    /// `1 - 2 g cos(p) + g^2` of the power. `g = cos(p)` makes that smallest,
    /// and it never leaves more than there was.
    fn share(&self, k: usize, settings: &Settings) -> f32 {
        let slipped = self.slipped * (k + 1) as f64;
        if self.learned.is_none() || k >= settings.harmonics || slipped >= 0.25 {
            return 0.0;
        }
        (slipped * TAU).cos() as f32 * settings.amount
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Twenty minutes of the oscillator against the exact phase.
    #[test]
    fn the_oscillator_keeps_time() {
        let (rate, hertz) = (48_000_u64, 50.02);
        let mut tone = Tone::new(rate as f64, hertz);
        let frames = 20 * 60 * rate;
        for frame in 1..=frames {
            tone.advance();
            if frame % 480 == 0 {
                tone.refresh();
            }
        }
        let exact = (hertz * (frames / rate) as f64).fract();
        let off = (tone.phase - exact).abs();
        assert!(off.min(1.0 - off) < 1.0e-7, "{off} cycles");
        let size = tone.now.0.hypot(tone.now.1);
        assert!((size - 1.0).abs() < 1.0e-9, "{size}");
    }
}
