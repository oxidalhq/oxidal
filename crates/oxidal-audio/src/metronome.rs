// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! The metronome the device plays, mixed after the rig's mono fold and venue
//! EQ and before the master level and Mute.
//!
//! Beat positions are whole frames computed from an anchor with integer
//! arithmetic, so an hour of beats lands on the frame the tempo predicts.
//! Tempo, time signature and subdivision changes take effect from the next
//! beat; level, sound, side and accents take effect at once. Click sounds are
//! generated in code when the stream starts, so the audio callback never
//! allocates.

use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

/// The most beats a bar can have.
pub const MAX_BEATS: usize = 16;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum Accent {
    Strong,
    #[default]
    Normal,
    Soft,
    Silent,
}
impl Accent {
    fn gain(self) -> f32 {
        match self {
            Self::Strong => 1.0,
            Self::Normal => 0.6,
            Self::Soft => 0.3,
            Self::Silent => 0.0,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum Subdivision {
    #[default]
    None,
    Eighths,
    Triplets,
    Sixteenths,
}
impl Subdivision {
    fn ticks(self) -> u8 {
        match self {
            Self::None => 1,
            Self::Eighths => 2,
            Self::Triplets => 3,
            Self::Sixteenths => 4,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum ClickSound {
    Beep,
    #[default]
    Wood,
    Hihat,
    Rim,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum ClickSide {
    #[default]
    Both,
    Left,
    Right,
}

/// Play some bars, then leave some silent, repeating.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct GapClick {
    /// 1 to 8 bars with the click.
    pub play_bars: u8,
    /// 1 to 8 bars without it.
    pub silent_bars: u8,
}

/// Start below the tempo and rise to it in steps on bar lines.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct SpeedTrainer {
    /// Starting tempo as a percentage of the target, 50 to 95.
    pub start_percent: u8,
    /// Tempo added at each step, in tenths of a BPM (1.0 to 10.0 BPM).
    pub step_tenths: u16,
    /// Bars between steps, 1 to 16.
    pub every_bars: u8,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct MetronomeSettings {
    /// Tempo in tenths of a BPM, 300 to 3000 (30.0 to 300.0 BPM).
    pub bpm_tenths: u16,
    /// Beats in a bar, 1 to 16.
    pub beats: u8,
    /// The note that gets the beat: 4 or 8.
    pub unit: u8,
    /// One accent per beat; entries past `beats` are ignored.
    pub accents: [Accent; MAX_BEATS],
    pub subdivision: Subdivision,
    /// Where the off-beat falls for eighths and sixteenths, 50 (straight) to 75.
    pub swing_percent: u8,
    pub sound: ClickSound,
    /// Click level, −60 to 0 dB.
    pub level_db: f32,
    pub side: ClickSide,
    /// Report the beat to screens but play no sound.
    pub visual_only: bool,
    /// Bars counted before the music, 0 to 2.
    pub count_in_bars: u8,
    /// After a count-in, stop the click instead of carrying on.
    #[serde(default)]
    pub stop_after_count_in: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub gap: Option<GapClick>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub trainer: Option<SpeedTrainer>,
}
impl Default for MetronomeSettings {
    fn default() -> Self {
        Self {
            bpm_tenths: 1200,
            beats: 4,
            unit: 4,
            accents: default_accents(4, 4),
            subdivision: Subdivision::None,
            swing_percent: 50,
            sound: ClickSound::Wood,
            level_db: -12.0,
            side: ClickSide::Both,
            visual_only: false,
            count_in_bars: 1,
            stop_after_count_in: false,
            gap: None,
            trainer: None,
        }
    }
}
impl MetronomeSettings {
    pub fn valid(&self) -> bool {
        (300..=3000).contains(&self.bpm_tenths)
            && (1..=MAX_BEATS as u8).contains(&self.beats)
            && matches!(self.unit, 4 | 8)
            && (50..=75).contains(&self.swing_percent)
            && self.level_db.is_finite()
            && (-60.0..=0.0).contains(&self.level_db)
            && self.count_in_bars <= 2
            && self.gap.is_none_or(|gap| {
                (1..=8).contains(&gap.play_bars) && (1..=8).contains(&gap.silent_bars)
            })
            && self.trainer.is_none_or(|trainer| {
                (50..=95).contains(&trainer.start_percent)
                    && (10..=100).contains(&trainer.step_tenths)
                    && (1..=16).contains(&trainer.every_bars)
            })
    }
    fn timing(&self) -> Timing {
        Timing {
            bpm_tenths: self.bpm_tenths,
            beats: self.beats,
            subdivision: self.subdivision,
            swing_percent: self.swing_percent,
            trainer: self.trainer,
        }
    }
}

/// Strong on beat 1. Compound time (6/8, 9/8, 12/8) also accents the start
/// of each group of three.
pub fn default_accents(beats: u8, unit: u8) -> [Accent; MAX_BEATS] {
    let mut accents = [Accent::Normal; MAX_BEATS];
    accents[0] = Accent::Strong;
    if unit == 8 && beats > 3 && beats.is_multiple_of(3) {
        for accent in accents.iter_mut().take(usize::from(beats)).step_by(3) {
            *accent = Accent::Strong;
        }
    }
    accents
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum MetronomeCommand {
    /// New settings. Timing changes apply from the next beat.
    Settings {
        settings: MetronomeSettings,
    },
    /// Start on beat 1, with the settings' count-in when `count_in` is set.
    Start {
        count_in: bool,
    },
    Stop,
}

/// Where the metronome is, reported with every telemetry snapshot.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct MetronomeStatus {
    pub running: bool,
    pub counting_in: bool,
    /// Bar number from 1; during a count-in, the count-in bar.
    pub bar: u32,
    /// Beat in the bar from 0.
    pub beat: u8,
    pub beats: u8,
    /// The tempo playing now, in tenths of a BPM (the speed trainer's step).
    pub bpm_tenths: u16,
    /// A gap-click bar, visual only, or yielding to the backing track's click.
    pub silent: bool,
    /// How far through the current beat the click is, 0 to 999, so a screen
    /// can run the beat between readings.
    #[serde(default)]
    pub phase_permille: u16,
}

#[derive(Debug, Clone, Copy, PartialEq)]
struct Timing {
    bpm_tenths: u16,
    beats: u8,
    subdivision: Subdivision,
    swing_percent: u8,
    trainer: Option<SpeedTrainer>,
}
impl Timing {
    fn trainer_start(&self) -> u16 {
        self.trainer.map_or(self.bpm_tenths, |trainer| {
            ((u32::from(self.bpm_tenths) * u32::from(trainer.start_percent) + 50) / 100)
                .clamp(300, u32::from(self.bpm_tenths)) as u16
        })
    }
    /// The trainer's tempo after `bars` bars of music.
    fn tempo_after(&self, bars: u64) -> u16 {
        match self.trainer {
            None => self.bpm_tenths,
            Some(trainer) => {
                let steps = bars / u64::from(trainer.every_bars.max(1));
                let raised =
                    u64::from(self.trainer_start()) + steps * u64::from(trainer.step_tenths);
                raised.min(u64::from(self.bpm_tenths)) as u16
            }
        }
    }
}

/// One click: which beat of the run, and which subdivision of that beat.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Tick {
    frame: u64,
    beat: u64,
    sub: u8,
}

/// The beat clock. Every beat is computed from an anchor beat rather than by
/// adding periods, so rounding never accumulates.
#[derive(Debug, Clone)]
struct Schedule {
    rate: u64,
    timing: Timing,
    bpm_tenths: u16,
    anchor_frame: u64,
    anchor_beat: u64,
    beat: u64,
    beat_start: u64,
    beat_end: u64,
    sub: u8,
    /// Beat where bar 1 (of the count-in, or of the music) begins.
    bar_origin: u64,
    /// Beat where the music begins: after the count-in.
    play_origin: u64,
    pending: Option<Timing>,
}
impl Schedule {
    fn start(rate: u32, timing: Timing, count_in_bars: u8) -> Self {
        let mut schedule = Self {
            rate: u64::from(rate.max(1)),
            timing,
            bpm_tenths: timing.trainer_start(),
            anchor_frame: 0,
            anchor_beat: 0,
            beat: 0,
            beat_start: 0,
            beat_end: 0,
            sub: 0,
            bar_origin: 0,
            play_origin: u64::from(count_in_bars) * u64::from(timing.beats),
            pending: None,
        };
        schedule.beat_end = schedule.beat_frame(1);
        schedule
    }
    fn beat_frame(&self, beat: u64) -> u64 {
        let beats = u128::from(beat - self.anchor_beat);
        let frames = beats * u128::from(self.rate) * 600 / u128::from(self.bpm_tenths);
        self.anchor_frame + frames as u64
    }
    fn tick(&self) -> Tick {
        let length = self.beat_end - self.beat_start;
        let swing = u64::from(self.timing.swing_percent);
        let offset = match (self.timing.subdivision, self.sub) {
            (_, 0) => 0,
            (Subdivision::Eighths, _) => length * swing / 100,
            (Subdivision::Triplets, sub) => length * u64::from(sub) / 3,
            (Subdivision::Sixteenths, 1) => length * swing / 200,
            (Subdivision::Sixteenths, 2) => length / 2,
            (Subdivision::Sixteenths, _) => length / 2 + length * swing / 200,
            (Subdivision::None, _) => 0,
        };
        Tick {
            frame: self.beat_start + offset,
            beat: self.beat,
            sub: self.sub,
        }
    }
    /// New timing from the next beat that has not started: the one queued now
    /// when none of its clicks has played, else the one after.
    fn change(&mut self, next: Timing) {
        if self.sub == 0 {
            self.pending = None;
            self.apply(next);
            self.beat_end = self.beat_frame(self.beat + 1);
        } else {
            self.pending = Some(next);
        }
    }
    fn advance(&mut self) {
        self.sub += 1;
        if self.sub < self.timing.subdivision.ticks() {
            return;
        }
        self.sub = 0;
        self.beat += 1;
        self.beat_start = self.beat_end;
        if let Some(next) = self.pending.take() {
            self.apply(next);
        }
        self.train();
        self.beat_end = self.beat_frame(self.beat + 1);
    }
    /// Timing from new settings, at the start of the beat just reached.
    fn apply(&mut self, next: Timing) {
        let beat = self.beat;
        if next.beats != self.timing.beats {
            // The new time signature starts a new bar here.
            if beat < self.play_origin {
                let old = u64::from(self.timing.beats);
                let bars_left = (self.play_origin - beat).div_ceil(old);
                self.play_origin = beat + bars_left * u64::from(next.beats);
            } else {
                self.play_origin = beat;
            }
            self.bar_origin = beat;
        }
        let trainer_changed = next.trainer != self.timing.trainer;
        self.timing = next;
        let tempo = if next.trainer.is_some() && !trainer_changed && beat >= self.play_origin {
            next.tempo_after(self.bars_played())
        } else {
            next.trainer_start()
        };
        self.reanchor(tempo);
    }
    /// The speed trainer steps on bar lines once the music has started.
    fn train(&mut self) {
        if self.timing.trainer.is_none() || self.beat < self.play_origin {
            return;
        }
        if (self.beat - self.play_origin).is_multiple_of(u64::from(self.timing.beats)) {
            let tempo = self.timing.tempo_after(self.bars_played());
            self.reanchor(tempo);
        }
    }
    fn bars_played(&self) -> u64 {
        self.beat.saturating_sub(self.play_origin) / u64::from(self.timing.beats)
    }
    fn reanchor(&mut self, tempo: u16) {
        if tempo != self.bpm_tenths {
            self.anchor_frame = self.beat_start;
            self.anchor_beat = self.beat;
            self.bpm_tenths = tempo;
        }
    }
    fn counting_in(&self) -> bool {
        self.beat < self.play_origin
    }
    /// Beat in the bar from 0, and bar number from 1.
    fn position(&self) -> (u8, u32) {
        let origin = if self.counting_in() {
            self.bar_origin
        } else {
            self.play_origin
        };
        let beats = u64::from(self.timing.beats);
        let since = self.beat - origin;
        ((since % beats) as u8, (since / beats + 1) as u32)
    }
}

/// Short click sounds at unity peak, built once per stream.
fn pulse(rate: u32, sound: ClickSound, strong: bool) -> Vec<f32> {
    let rate_f = rate.max(1) as f32;
    let tau = std::f32::consts::TAU;
    let mut samples: Vec<f32> = match sound {
        ClickSound::Beep => {
            // The backing player's original click: a 1.4 kHz tone with a
            // squared fall over 1/35 s.
            let length = (rate / 35).max(1);
            let frequency = if strong { 2000.0 } else { 1400.0 };
            (0..length)
                .map(|i| {
                    let phase = i as f32 / rate_f * tau * frequency;
                    phase.sin() * (1.0 - i as f32 / length as f32).powi(2)
                })
                .collect()
        }
        ClickSound::Wood => {
            let (low, high) = if strong {
                (1150.0, 2900.0)
            } else {
                (900.0, 2350.0)
            };
            (0..(rate / 25).max(1))
                .map(|i| {
                    let t = i as f32 / rate_f;
                    (tau * low * t).sin() * (-t / 0.006).exp()
                        + 0.5 * (tau * high * t).sin() * (-t / 0.004).exp()
                })
                .collect()
        }
        ClickSound::Hihat => {
            // Fixed-seed noise, so every click is the same.
            let mut state: u32 = 0x9E37_79B9;
            let mut previous = [0.0f32; 2];
            let decay = if strong { 0.020 } else { 0.012 };
            (0..(rate / 16).max(1))
                .map(|i| {
                    state ^= state << 13;
                    state ^= state >> 17;
                    state ^= state << 5;
                    let noise = state as f32 / u32::MAX as f32 * 2.0 - 1.0;
                    // Two first differences: a gentle high-pass.
                    let once = noise - previous[0];
                    let twice = once - previous[1];
                    previous = [noise, once];
                    twice * (-(i as f32 / rate_f) / decay).exp()
                })
                .collect()
        }
        ClickSound::Rim => {
            let frequency = if strong { 2100.0 } else { 1700.0 };
            let transient = (rate / 1000).max(1);
            (0..(rate / 30).max(1))
                .map(|i| {
                    let t = i as f32 / rate_f;
                    let body = (tau * frequency * t).sin() * (-t / 0.005).exp();
                    let edge = if i < transient {
                        1.0 - i as f32 / transient as f32
                    } else {
                        0.0
                    };
                    body + edge
                })
                .collect()
        }
    };
    // The beep keeps the original click's exact samples.
    let peak = samples.iter().fold(0.0f32, |peak, s| peak.max(s.abs()));
    if sound != ClickSound::Beep && peak > 0.0 {
        samples.iter_mut().for_each(|s| *s /= peak);
    }
    samples
}

/// The backing player's click pulse, shared so both clicks sound the same.
pub(crate) fn backing_pulse(rate: u32) -> Vec<f32> {
    pulse(rate, ClickSound::Beep, false)
}

#[derive(Debug, Clone, Copy, Default)]
struct Voice {
    table: usize,
    position: usize,
    gain: f32,
    active: bool,
}

fn level_gain(db: f32) -> f32 {
    if db <= -60.0 {
        0.0
    } else {
        10f32.powf(db / 20.0)
    }
}

/// Audio-thread metronome. Build with [`Metronome::new`] outside the callback.
pub struct Metronome {
    rate: u32,
    settings: MetronomeSettings,
    stop_after_count_in: bool,
    schedule: Option<Schedule>,
    /// Four sounds, each normal then strong: index `sound * 2 + strong`.
    tables: [Vec<f32>; 8],
    voices: [Voice; 2],
    next_voice: usize,
    frame: u64,
    level: f32,
    level_target: f32,
    level_step: f32,
    yielding: bool,
    gap_silent: bool,
    /// Bar and beat of the last beat played.
    shown: (u8, u32, bool, u16),
    /// First frame and length of the last beat played.
    shown_span: (u64, u64),
}
impl std::fmt::Debug for Metronome {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Metronome")
            .field("status", &self.status())
            .finish_non_exhaustive()
    }
}
impl Metronome {
    pub fn new(rate: u32) -> Self {
        let sounds = [
            ClickSound::Beep,
            ClickSound::Wood,
            ClickSound::Hihat,
            ClickSound::Rim,
        ];
        let tables = std::array::from_fn(|i| pulse(rate, sounds[i / 2], i % 2 == 1));
        let settings = MetronomeSettings::default();
        Self {
            rate,
            settings,
            stop_after_count_in: false,
            schedule: None,
            tables,
            voices: [Voice::default(); 2],
            next_voice: 0,
            frame: 0,
            level: 0.0,
            level_target: 0.0,
            level_step: 1.0 - (-1.0 / (0.01 * rate.max(1) as f32)).exp(),
            yielding: false,
            gap_silent: false,
            shown: (0, 1, false, settings.bpm_tenths),
            shown_span: (0, 1),
        }
    }
    pub fn command(&mut self, command: MetronomeCommand) {
        match command {
            MetronomeCommand::Settings { settings } => {
                if !settings.valid() {
                    return;
                }
                if let Some(schedule) = &mut self.schedule
                    && settings.timing() != schedule.timing
                {
                    schedule.change(settings.timing());
                }
                self.settings = settings;
            }
            MetronomeCommand::Start { count_in } => {
                let bars = if count_in {
                    self.settings.count_in_bars
                } else {
                    0
                };
                self.stop_after_count_in = bars > 0 && self.settings.stop_after_count_in;
                let schedule = Schedule::start(self.rate, self.settings.timing(), bars);
                let (beat, bar) = schedule.position();
                self.shown = (beat, bar, schedule.counting_in(), schedule.bpm_tenths);
                self.shown_span = (0, (schedule.beat_end - schedule.beat_start).max(1));
                self.schedule = Some(schedule);
                self.frame = 0;
                self.gap_silent = false;
                // A start begins at the current level rather than fading in, so beat 1 is heard.
                self.level = self.target();
            }
            MetronomeCommand::Stop => self.schedule = None,
        }
        self.level_target = self.target();
    }
    /// While the backing track plays its own click, this one stays quiet,
    /// except during a count-in.
    pub fn set_yielding(&mut self, yielding: bool) {
        self.yielding = yielding && !self.counting_in();
        self.level_target = self.target();
    }
    pub fn counting_in(&self) -> bool {
        self.schedule
            .as_ref()
            .is_some_and(|schedule| self.frame < schedule.beat_frame(schedule.play_origin))
    }
    /// Frames from the start of the next block to the first beat after the
    /// count-in, or `None` when no count-in is running.
    pub fn frames_until_music(&self) -> Option<u64> {
        let schedule = self.schedule.as_ref()?;
        let downbeat = schedule.beat_frame(schedule.play_origin);
        (schedule.play_origin > 0 && self.frame < downbeat).then(|| downbeat - self.frame)
    }
    fn target(&self) -> f32 {
        if self.schedule.is_none() || self.settings.visual_only || self.yielding {
            0.0
        } else {
            level_gain(self.settings.level_db)
        }
    }
    pub fn status(&self) -> MetronomeStatus {
        let Some(schedule) = &self.schedule else {
            return MetronomeStatus {
                beats: self.settings.beats,
                bpm_tenths: self.settings.bpm_tenths,
                ..MetronomeStatus::default()
            };
        };
        let (beat, bar, counting_in, bpm_tenths) = self.shown;
        let (start, length) = self.shown_span;
        let phase_permille = (self.frame.saturating_sub(start) * 1000 / length).min(999) as u16;
        MetronomeStatus {
            phase_permille,
            running: true,
            counting_in,
            bar,
            beat,
            beats: schedule.timing.beats,
            bpm_tenths,
            silent: self.gap_silent || self.settings.visual_only || self.yielding,
        }
    }
    /// The accent and sound table for a tick, or `None` for a silent one.
    fn voice_for(&mut self, tick: Tick, schedule: &Schedule) -> Option<(usize, f32)> {
        let (beat_in_bar, bar) = schedule.position();
        if tick.sub == 0 {
            self.shown = (
                beat_in_bar,
                bar,
                schedule.counting_in(),
                schedule.bpm_tenths,
            );
            self.shown_span = (
                schedule.beat_start,
                (schedule.beat_end - schedule.beat_start).max(1),
            );
            self.gap_silent = !schedule.counting_in()
                && self.settings.gap.is_some_and(|gap| {
                    let cycle = u32::from(gap.play_bars) + u32::from(gap.silent_bars);
                    (bar - 1) % cycle >= u32::from(gap.play_bars)
                });
        }
        if self.gap_silent {
            return None;
        }
        let accent = if tick.sub == 0 {
            self.settings.accents[usize::from(beat_in_bar)]
        } else {
            Accent::Soft
        };
        let gain = accent.gain();
        (gain > 0.0).then(|| {
            let strong = usize::from(accent == Accent::Strong);
            (self.settings.sound as usize * 2 + strong, gain)
        })
    }
    /// Adds the click to the outputs.
    pub fn mix(&mut self, left: &mut [f32], right: &mut [f32]) {
        let idle = self.schedule.is_none()
            && self.level == 0.0
            && self.voices.iter().all(|voice| !voice.active);
        if idle {
            return;
        }
        for (left, right) in left.iter_mut().zip(right.iter_mut()) {
            if let Some(mut schedule) = self.schedule.take() {
                let mut stopped = false;
                loop {
                    let tick = schedule.tick();
                    if self.frame < tick.frame {
                        break;
                    }
                    if self.stop_after_count_in
                        && tick.beat == schedule.play_origin
                        && tick.sub == 0
                    {
                        stopped = true;
                        break;
                    }
                    if let Some((table, gain)) = self.voice_for(tick, &schedule) {
                        self.voices[self.next_voice] = Voice {
                            table,
                            position: 0,
                            gain,
                            active: true,
                        };
                        self.next_voice = (self.next_voice + 1) % self.voices.len();
                    }
                    schedule.advance();
                }
                if stopped {
                    self.level_target = 0.0;
                } else {
                    self.schedule = Some(schedule);
                }
            }
            self.level += (self.level_target - self.level) * self.level_step;
            let mut sample = 0.0;
            for voice in &mut self.voices {
                if !voice.active {
                    continue;
                }
                let table = &self.tables[voice.table];
                match table.get(voice.position) {
                    Some(value) => {
                        sample += value * voice.gain;
                        voice.position += 1;
                    }
                    None => voice.active = false,
                }
            }
            let sample = sample * self.level;
            match self.settings.side {
                ClickSide::Both => {
                    *left += sample;
                    *right += sample;
                }
                ClickSide::Left => *left += sample,
                ClickSide::Right => *right += sample,
            }
            self.frame += 1;
        }
        if self.level_target == 0.0 && self.level < 1e-6 {
            self.level = 0.0;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const RATE: u32 = 48_000;

    /// Rim starts with its loudest sample, so a click's first frame is its onset.
    fn settings(bpm_tenths: u16) -> MetronomeSettings {
        MetronomeSettings {
            bpm_tenths,
            sound: ClickSound::Rim,
            level_db: 0.0,
            count_in_bars: 0,
            ..MetronomeSettings::default()
        }
    }
    fn started(settings: MetronomeSettings, count_in: bool) -> Metronome {
        let mut metronome = Metronome::new(RATE);
        metronome.command(MetronomeCommand::Settings { settings });
        metronome.command(MetronomeCommand::Start { count_in });
        metronome
    }
    /// Renders `frames` in blocks of `block` and returns the left channel.
    fn render(metronome: &mut Metronome, frames: usize, block: usize) -> (Vec<f32>, Vec<f32>) {
        let mut left = vec![0.0; frames];
        let mut right = vec![0.0; frames];
        for (l, r) in left.chunks_mut(block).zip(right.chunks_mut(block)) {
            metronome.mix(l, r);
        }
        (left, right)
    }
    /// Frames where a click starts: a non-silent sample after 5 ms of silence.
    fn onsets(samples: &[f32]) -> Vec<usize> {
        let quiet = (RATE / 200) as usize;
        let mut onsets = Vec::new();
        let mut silent_run = quiet;
        for (i, s) in samples.iter().enumerate() {
            if s.abs() > 1e-6 {
                if silent_run >= quiet {
                    onsets.push(i);
                }
                silent_run = 0;
            } else {
                silent_run += 1;
            }
        }
        onsets
    }
    fn ticks(schedule: &mut Schedule, count: usize) -> Vec<Tick> {
        (0..count)
            .map(|_| {
                let tick = schedule.tick();
                schedule.advance();
                tick
            })
            .collect()
    }

    #[test]
    fn an_hour_of_beats_lands_on_the_predicted_frame() {
        for bpm_tenths in [600, 1234, 1777, 3000] {
            let mut schedule = Schedule::start(RATE, settings(bpm_tenths).timing(), 0);
            let beats = u64::from(bpm_tenths) * 60 / 10;
            let mut last = 0;
            for _ in 0..beats {
                last = schedule.tick().frame;
                schedule.advance();
            }
            let expected = (beats - 1) as u128 * u128::from(RATE) * 600 / u128::from(bpm_tenths);
            assert_eq!(u128::from(last), expected, "{bpm_tenths}");
            // Within one frame of the exact time after an hour.
            let exact =
                (beats - 1) as f64 * 60.0 / (f64::from(bpm_tenths) / 10.0) * f64::from(RATE);
            assert!((last as f64 - exact).abs() < 1.0);
        }
    }

    #[test]
    fn clicks_land_on_beats_whatever_the_block_size() {
        let reference = render(&mut started(settings(1200), false), RATE as usize * 3, 64).0;
        assert_eq!(
            onsets(&reference),
            vec![0, 24_000, 48_000, 72_000, 96_000, 120_000]
        );
        for block in [1, 37, 128, 1024] {
            let other = render(
                &mut started(settings(1200), false),
                RATE as usize * 3,
                block,
            )
            .0;
            assert_eq!(other, reference, "block {block}");
        }
    }

    #[test]
    fn a_tempo_change_starts_from_the_next_beat() {
        let mut metronome = started(settings(1200), false);
        let (first, _) = render(&mut metronome, 30_000, 64);
        metronome.command(MetronomeCommand::Settings {
            settings: settings(600),
        });
        let (second, _) = render(&mut metronome, 150_000, 64);
        let all: Vec<f32> = first.into_iter().chain(second).collect();
        // 120 BPM until the beat at 48 000, then 60 BPM: no beat skipped or doubled.
        assert_eq!(onsets(&all), vec![0, 24_000, 48_000, 96_000, 144_000]);
    }

    #[test]
    fn a_tempo_change_inside_a_subdivided_beat_waits_for_the_next_beat() {
        let mut eighths = settings(1200);
        eighths.subdivision = Subdivision::Eighths;
        let mut metronome = started(eighths, false);
        let (first, _) = render(&mut metronome, 30_000, 64);
        let mut slower = eighths;
        slower.bpm_tenths = 600;
        metronome.command(MetronomeCommand::Settings { settings: slower });
        let (second, _) = render(&mut metronome, 120_000, 64);
        let all: Vec<f32> = first.into_iter().chain(second).collect();
        assert_eq!(
            onsets(&all),
            vec![
                0, 12_000, 24_000, 36_000, 48_000, 72_000, 96_000, 120_000, 144_000
            ]
        );
    }

    #[test]
    fn odd_meters_follow_their_accents() {
        let mut seven = settings(1200);
        seven.beats = 7;
        seven.unit = 8;
        seven.accents = [Accent::Normal; MAX_BEATS];
        for strong in [0, 2, 4] {
            seven.accents[strong] = Accent::Strong;
        }
        let mut metronome = started(seven, false);
        let mut strong_beats = Vec::new();
        let mut schedule = metronome.schedule.clone().unwrap();
        for _ in 0..14 {
            let tick = schedule.tick();
            if let Some((table, _)) = metronome.voice_for(tick, &schedule)
                && table % 2 == 1
            {
                strong_beats.push(tick.beat);
            }
            schedule.advance();
        }
        assert_eq!(strong_beats, vec![0, 2, 4, 7, 9, 11]);
        assert_eq!(
            &default_accents(6, 8)[..6],
            &[
                Accent::Strong,
                Accent::Normal,
                Accent::Normal,
                Accent::Strong,
                Accent::Normal,
                Accent::Normal
            ]
        );
        assert_eq!(default_accents(3, 8)[1], Accent::Normal);
    }

    #[test]
    fn subdivisions_and_swing_place_the_off_beats() {
        let mut swung = settings(1200);
        swung.subdivision = Subdivision::Eighths;
        swung.swing_percent = 66;
        let mut schedule = Schedule::start(RATE, swung.timing(), 0);
        let frames: Vec<u64> = ticks(&mut schedule, 4).iter().map(|t| t.frame).collect();
        assert_eq!(frames, vec![0, 15_840, 24_000, 39_840]);

        let mut sixteenths = settings(1200);
        sixteenths.subdivision = Subdivision::Sixteenths;
        let mut schedule = Schedule::start(RATE, sixteenths.timing(), 0);
        let frames: Vec<u64> = ticks(&mut schedule, 5).iter().map(|t| t.frame).collect();
        assert_eq!(frames, vec![0, 6_000, 12_000, 18_000, 24_000]);

        let mut triplets = settings(1200);
        triplets.subdivision = Subdivision::Triplets;
        let mut schedule = Schedule::start(RATE, triplets.timing(), 0);
        let frames: Vec<u64> = ticks(&mut schedule, 4).iter().map(|t| t.frame).collect();
        assert_eq!(frames, vec![0, 8_000, 16_000, 24_000]);
    }

    #[test]
    fn a_count_in_counts_its_bars_then_the_music_starts_at_bar_one() {
        let mut counted = settings(1200);
        counted.count_in_bars = 2;
        let mut metronome = started(counted, true);
        assert!(metronome.status().counting_in);
        render(&mut metronome, 24_000 * 7 + 1, 64);
        let status = metronome.status();
        assert!(status.counting_in);
        assert_eq!((status.bar, status.beat), (2, 3));
        render(&mut metronome, 24_000, 64);
        let status = metronome.status();
        assert!(!status.counting_in);
        assert_eq!((status.bar, status.beat), (1, 0));
        render(&mut metronome, 12_000, 64);
        assert_eq!(metronome.status().phase_permille, 500);
    }

    #[test]
    fn a_count_in_can_stop_the_click_at_the_downbeat() {
        let mut counted = settings(1200);
        counted.count_in_bars = 1;
        counted.stop_after_count_in = true;
        let mut metronome = started(counted, true);
        let (left, _) = render(&mut metronome, 24_000 * 6, 64);
        assert_eq!(onsets(&left), vec![0, 24_000, 48_000, 72_000]);
        assert!(!metronome.status().running);
        // Without a count-in, the same setting keeps clicking.
        let mut plain = started(counted, false);
        let (left, _) = render(&mut plain, 24_000 * 6, 64);
        assert_eq!(onsets(&left).len(), 6);
    }

    #[test]
    fn the_downbeat_after_a_count_in_is_known_in_advance() {
        let mut counted = settings(1200);
        counted.count_in_bars = 1;
        let mut metronome = started(counted, true);
        assert_eq!(metronome.frames_until_music(), Some(96_000));
        render(&mut metronome, 95_936, 64);
        assert_eq!(metronome.frames_until_music(), Some(64));
        render(&mut metronome, 64, 64);
        assert_eq!(metronome.frames_until_music(), None);
        assert!(started(settings(1200), true).frames_until_music().is_none());
    }

    #[test]
    fn a_gap_click_leaves_bars_silent() {
        let mut gap = settings(2400);
        gap.beats = 2;
        gap.gap = Some(GapClick {
            play_bars: 1,
            silent_bars: 1,
        });
        let mut metronome = started(gap, false);
        let (left, _) = render(&mut metronome, 12_000 * 8, 64);
        // Bars of two beats at 240 BPM: bars 1 and 3 click, 2 and 4 do not.
        assert_eq!(onsets(&left), vec![0, 12_000, 48_000, 60_000]);
    }

    #[test]
    fn the_speed_trainer_steps_on_bar_lines_and_stops_at_the_target() {
        let mut trained = settings(1000);
        trained.beats = 1;
        trained.trainer = Some(SpeedTrainer {
            start_percent: 80,
            step_tenths: 100,
            every_bars: 1,
        });
        let mut schedule = Schedule::start(RATE, trained.timing(), 0);
        let mut tempos = Vec::new();
        for _ in 0..5 {
            tempos.push(schedule.bpm_tenths);
            schedule.advance();
        }
        assert_eq!(tempos, vec![800, 900, 1000, 1000, 1000]);
    }

    #[test]
    fn one_side_only_and_visual_only() {
        let mut left_only = settings(1200);
        left_only.side = ClickSide::Left;
        let (left, right) = render(&mut started(left_only, false), 4_800, 64);
        assert!(left.iter().any(|s| s.abs() > 0.1));
        assert!(right.iter().all(|s| *s == 0.0));

        let mut visual = settings(1200);
        visual.visual_only = true;
        let mut metronome = started(visual, false);
        let (left, right) = render(&mut metronome, 48_000, 64);
        assert!(left.iter().chain(&right).all(|s| *s == 0.0));
        let status = metronome.status();
        assert!(status.running && status.silent);
        assert_eq!(status.beat, 1);
    }

    #[test]
    fn it_stays_quiet_while_the_backing_click_plays() {
        let mut metronome = started(settings(1200), false);
        metronome.set_yielding(true);
        metronome.level = 0.0;
        let (left, _) = render(&mut metronome, 48_000, 64);
        assert!(left.iter().all(|s| s.abs() < 1e-6));
        assert!(metronome.status().silent);
    }

    #[test]
    fn stopping_ends_the_click_and_reports_stopped() {
        let mut metronome = started(settings(1200), false);
        render(&mut metronome, 1_000, 64);
        metronome.command(MetronomeCommand::Stop);
        let (left, _) = render(&mut metronome, 48_000, 64);
        assert!(left[2_000..].iter().all(|s| *s == 0.0));
        assert!(!metronome.status().running);
    }

    #[test]
    fn every_sound_is_short_and_peaks_at_unity() {
        for (index, table) in Metronome::new(RATE).tables.iter().enumerate() {
            let peak = table.iter().fold(0.0f32, |p, s| p.max(s.abs()));
            assert!((0.95..=1.0 + 1e-6).contains(&peak), "table {index}");
            assert!(table.len() <= RATE as usize / 15, "table {index}");
        }
        // The backing click keeps its original sound.
        let pulse = backing_pulse(RATE);
        let length = RATE / 35;
        assert_eq!(pulse.len(), length as usize);
        for (i, sample) in pulse.iter().enumerate() {
            let phase = i as f32 / RATE as f32 * std::f32::consts::TAU * 1400.0;
            let original = phase.sin() * (1.0 - i as f32 / length as f32).powi(2);
            assert_eq!(*sample, original);
        }
    }

    #[test]
    fn invalid_settings_are_ignored() {
        let mut metronome = Metronome::new(RATE);
        let mut bad = settings(1200);
        bad.bpm_tenths = 10;
        metronome.command(MetronomeCommand::Settings { settings: bad });
        assert_eq!(metronome.status().bpm_tenths, 1200);
        bad = settings(1200);
        bad.unit = 3;
        assert!(!bad.valid());
    }
}
