// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Experimental ALSA duplex transport. Processor runs on the caller's thread.
use crate::{StreamConfig, samples};
use alsa::PCM;
use std::time::{Duration, Instant};

/// Wall times for the same interval counted by the stream meter. Processing
/// includes any wait in the supplied callback. Device I/O is outside it.
#[derive(Debug, Clone, Copy)]
pub struct LateBlock {
    pub input: Duration,
    pub process: Duration,
    pub output: Duration,
    pub guard: Duration,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Step {
    Waiting,
    Processed,
}

/// Monotonic pacing for the explicit ALSA-null fixture; hardware supplies its own clock.
#[cfg(feature = "qualification")]
#[derive(Debug)]
pub struct QualificationClock {
    period: std::time::Duration,
    next: std::time::Instant,
}
#[cfg(feature = "qualification")]
impl QualificationClock {
    pub fn new(frames: u32, rate: u32) -> Self {
        assert!(frames > 0 && rate > 0, "Validated stream timing required");
        Self {
            period: std::time::Duration::from_secs_f64(f64::from(frames) / f64::from(rate)),
            next: std::time::Instant::now(),
        }
    }
    pub fn wait(&mut self) {
        let delay = self.delay_at(std::time::Instant::now());
        if !delay.is_zero() {
            std::thread::sleep(delay);
        }
    }
    fn delay_at(&mut self, now: std::time::Instant) -> std::time::Duration {
        self.next += self.period;
        if now.saturating_duration_since(self.next) > self.period {
            // Do not burst through a suspended VM's missing periods.
            self.next = now;
        }
        self.next.saturating_duration_since(now)
    }
}

#[derive(Debug)]
pub struct Duplex {
    late_block: Option<LateBlock>,
    host: crate::tools::HostSignal,
    capture: PCM,
    playback: PCM,
    config: StreamConfig,
    input: Vec<u8>,
    output: Vec<u8>,
    left: Vec<f32>,
    right: Vec<f32>,
    captured: usize,
    written: usize,
    pending: bool,
    faulted: bool,
    recovered_xruns: u64,
    recovery_window: std::time::Instant,
    recovery_burst: u16,
    /// Last completed block, or the last re-prime: a stall is measured from here.
    progress: std::time::Instant,
    meter: crate::meter::Meter,
    guard: crate::output_guard::OutputGuard,
}
/// A running stream that moves no audio for this long is re-primed. USB
/// interfaces can come back from a restart with ALSA reporting RUNNING while
/// neither side moves; without this only the worker's 2 s watchdog would act.
const STALL: std::time::Duration = std::time::Duration::from_millis(250);
/// A small buffer may crackle: each xrun is recovered and counted in the
/// resource strip, and the player chooses a larger buffer if they hear it.
/// Only a stream that recovers almost continuously — more than 50 times a
/// second for five seconds — has stopped being audio, and it stops then. A
/// few xruns while the first blocks warm up must not end the stream.
const RECOVERY_WINDOW: std::time::Duration = std::time::Duration::from_secs(5);
const MAX_RECOVERY_BURST: u16 = 250;
/// Recoveries logged in full per window; after that every hundredth.
const LOGGED_RECOVERIES: u16 = 5;
/// A single block slower than this is logged with its duration.
const SLOW_BLOCK_US: f64 = 50_000.0;

impl Duplex {
    /// Opens only freshly enumerated hardware endpoints. No default/fallback output.
    pub fn open(config: StreamConfig) -> Result<Self, String> {
        config.validate()?;
        let inventory = crate::devices()?;
        crate::require_endpoint(&config.input, &inventory)?;
        crate::require_endpoint(&config.output, &inventory)?;
        Self::open_pcm(config)
    }
    /// ALSA null is a software fixture, not hardware qualification. Unavailable in ordinary builds.
    #[cfg(feature = "qualification")]
    pub fn qualification_null(mut config: StreamConfig) -> Result<Self, String> {
        config.validate()?;
        if [&config.input, &config.output].iter().any(|side| {
            !matches!(
                side.endpoint.as_str(),
                "null" | "hw:CARD=Qualification,DEV=0"
            )
        }) {
            return Err("Unknown software qualification device".into());
        }
        config.input.endpoint = "null".into();
        config.output.endpoint = "null".into();
        config.validate()?;
        Self::open_pcm(config)
    }
    fn open_pcm(config: StreamConfig) -> Result<Self, String> {
        let capture = crate::linux::configured(&config.input).map_err(|e| e.to_string())?;
        let playback = crate::linux::configured(&config.output).map_err(|e| e.to_string())?;
        // Playback is started explicitly with capture after its complete buffer
        // is primed with silence. A boundary threshold prevents an early start.
        let sw = playback.sw_params_current().map_err(|e| e.to_string())?;
        sw.set_avail_min(config.output.period_frames.into())
            .map_err(|e| e.to_string())?;
        sw.set_start_threshold(sw.get_boundary().map_err(|e| e.to_string())?)
            .map_err(|e| e.to_string())?;
        playback.sw_params(&sw).map_err(|e| e.to_string())?;
        drop(sw);
        let frames = config.input.period_frames as usize;
        let mut host = crate::tools::HostSignal::new(
            config.input.sample_rate,
            config.hear_yourself,
            config.levels,
        );
        host.begin_output(
            std::env::var(crate::tools::START_MUTED_ENV).is_ok_and(|muted| muted == "1"),
        );
        host.start_venue(config.venue);
        host.attach_backing(crate::backing::start(
            config.input.sample_rate,
            crate::backing::media_root(),
        ));
        host.attach_guitar(crate::backing::start_guitar(
            config.input.sample_rate,
            crate::backing::media_root(),
        ));
        host.attach_capture(crate::capture::start(
            config.input.sample_rate,
            crate::backing::media_root(),
        ));
        let mut stream = Self {
            late_block: None,
            host,
            input: vec![
                0;
                frames
                    * config.input.channels as usize
                    * samples::width(config.input.format)
            ],
            output: vec![
                0;
                frames
                    * config.output.channels as usize
                    * samples::width(config.output.format)
            ],
            left: vec![0.0; frames],
            right: vec![0.0; frames],
            guard: crate::output_guard::OutputGuard::new(config.input.sample_rate),
            meter: crate::meter::Meter::new(config.input.period_frames, config.input.sample_rate),
            capture,
            playback,
            config,
            captured: 0,
            written: 0,
            pending: false,
            faulted: false,
            recovered_xruns: 0,
            recovery_window: std::time::Instant::now(),
            recovery_burst: 0,
            progress: std::time::Instant::now(),
        };
        stream.start_streams()?;
        Ok(stream)
    }
    /// Take once after each step, including a step with a partial write.
    pub fn take_late_block(&mut self) -> Option<LateBlock> {
        self.late_block.take()
    }
    /// At most one prepared block per call. EAGAIN waits at most 5ms; EPIPE re-primes both PCM handles.
    /// Other device failures and processor errors fail closed.
    /// No allocations on successful transport steps; the processor has its own RT qualification boundary.
    pub fn step(
        &mut self,
        process: impl FnOnce(&mut [f32], &mut [f32]) -> Result<(), String>,
    ) -> Result<Step, String> {
        if self.faulted {
            return Err("Stream failed; close and reopen it before processing".into());
        }
        self.late_block = None;
        let mut result = self.step_inner(process);
        match result {
            Ok(Step::Processed) => self.progress = std::time::Instant::now(),
            Ok(Step::Waiting) if self.progress.elapsed() > STALL => {
                result = self.reprime("stalled; nothing moved for 250 ms");
            }
            _ => {}
        }
        if result.is_err() {
            self.faulted = true;
            let _ = self.capture.drop();
            let _ = self.playback.drop();
        }
        result
    }
    fn step_inner(
        &mut self,
        process: impl FnOnce(&mut [f32], &mut [f32]) -> Result<(), String>,
    ) -> Result<Step, String> {
        if self.pending {
            return self.write_pending();
        }
        let in_stride =
            self.config.input.channels as usize * samples::width(self.config.input.format);
        let frames = self.left.len();
        let read = self
            .capture
            .io_bytes()
            .readi(&mut self.input[self.captured * in_stride..]);
        let received = match read {
            Ok(n) => n,
            Err(e) if e.errno() == 11 => {
                return match self.capture.wait(Some(5)) {
                    Ok(_) => Ok(Step::Waiting),
                    Err(error) => self.transport_error(error, "Capture wait"),
                };
            }
            Err(e) => return self.transport_error(e, "Capture"),
        };
        if received == 0 {
            return Err("Capture returned zero frames".into());
        }
        self.captured += received;
        if self.captured < frames {
            return Ok(Step::Waiting);
        }
        if self.captured != frames {
            return Err("Capture exceeded prepared buffer".into());
        }
        for i in 0..frames {
            for (channel, target) in [
                (self.config.input_map[0], &mut self.left[i]),
                (self.config.input_map[1], &mut self.right[i]),
            ] {
                let width = samples::width(self.config.input.format);
                let start = i * in_stride + channel as usize * width;
                *target =
                    samples::decode(&self.input[start..start + width], self.config.input.format)?;
            }
        }
        self.meter.input(&self.left, &self.right);
        let started = Instant::now();
        self.host.input(&mut self.left, &mut self.right);
        let processing = Instant::now();
        process(&mut self.left, &mut self.right)?;
        let output = Instant::now();
        self.host.output(&mut self.left, &mut self.right);
        let guarding = Instant::now();
        self.guard.apply(&mut self.left, &mut self.right);
        let ended = Instant::now();
        let process_us = (ended - started).as_secs_f64() * 1_000_000.0;
        if self.meter.missed_deadline(process_us) {
            self.late_block = Some(LateBlock {
                input: processing - started,
                process: output - processing,
                output: guarding - output,
                guard: ended - guarding,
            });
        }
        if process_us > SLOW_BLOCK_US {
            // Rare and already late: the evidence matters more than this write.
            eprintln!("Slow audio block: {:.1} ms", process_us / 1000.0);
        }
        self.meter.output(&self.left, &self.right, process_us);
        self.output.fill(0);
        let width = samples::width(self.config.output.format);
        let out_stride = self.config.output.channels as usize * width;
        for i in 0..frames {
            if self.config.output_map[0] == self.config.output_map[1] {
                let start = i * out_stride + self.config.output_map[0] as usize * width;
                samples::encode(
                    self.left[i] * 0.5 + self.right[i] * 0.5,
                    self.config.output.format,
                    &mut self.output[start..start + width],
                )?;
            } else {
                for (channel, value) in [
                    (self.config.output_map[0], self.left[i]),
                    (self.config.output_map[1], self.right[i]),
                ] {
                    let start = i * out_stride + channel as usize * width;
                    samples::encode(
                        value,
                        self.config.output.format,
                        &mut self.output[start..start + width],
                    )?;
                }
            }
        }
        self.captured = 0;
        self.written = 0;
        self.pending = true;
        self.write_pending()
    }
    fn transport_error(&mut self, error: alsa::Error, direction: &str) -> Result<Step, String> {
        // EPIPE is ALSA's recoverable capture overrun / playback underrun. A USB
        // disconnect, bad descriptor or processor error must not be disguised as recovery.
        if error.errno() != 32 {
            return Err(format!("{direction} stopped (device error): {error}"));
        }
        self.reprime(direction)
    }
    /// Restarts both sides together and re-primes playback. Replaying an old
    /// partial output block or retaining captured frames would mix samples from
    /// opposite sides of the gap.
    fn reprime(&mut self, direction: &str) -> Result<Step, String> {
        let now = std::time::Instant::now();
        if now.duration_since(self.recovery_window) > RECOVERY_WINDOW {
            self.recovery_window = now;
            self.recovery_burst = 0;
        }
        if self.recovery_burst >= MAX_RECOVERY_BURST {
            return Err(format!(
                "Audio stream remained unstable after {MAX_RECOVERY_BURST} recoveries in {} seconds ({direction}); choose a larger buffer in Settings › Audio",
                RECOVERY_WINDOW.as_secs()
            ));
        }
        self.recovery_burst += 1;
        self.capture
            .drop()
            .map_err(|e| format!("Capture recovery stop failed: {e}"))?;
        self.playback
            .drop()
            .map_err(|e| format!("Playback recovery stop failed: {e}"))?;
        self.capture
            .prepare()
            .map_err(|e| format!("Capture recovery prepare failed: {e}"))?;
        self.playback
            .prepare()
            .map_err(|e| format!("Playback recovery prepare failed: {e}"))?;
        self.captured = 0;
        self.written = 0;
        self.pending = false;
        self.input.fill(0);
        self.output.fill(0);
        self.left.fill(0.0);
        self.right.fill(0.0);
        self.start_streams()?;
        self.recovered_xruns = self.recovered_xruns.saturating_add(1);
        // Keep the installed meter protocol compatible. The worker journal exposes
        // recovery until a separately versioned UI/daemon counter update ships.
        if self.recovery_burst <= LOGGED_RECOVERIES || self.recovered_xruns.is_multiple_of(100) {
            eprintln!(
                "Recovered ALSA xrun {} ({direction}); duplex re-primed",
                self.recovered_xruns
            );
        }
        // The existing playback start threshold re-primes its queue. DSP state,
        // controls and accumulated meters remain intact; this is not gapless audio.
        self.progress = std::time::Instant::now();
        Ok(Step::Waiting)
    }
    /// Queues silence before capture starts so the first processed period has
    /// playback headroom. Linked handles then start on one hardware boundary.
    fn start_streams(&mut self) -> Result<(), String> {
        let stride =
            self.config.output.channels as usize * samples::width(self.config.output.format);
        let target = usize::try_from(self.config.output.period_frames * self.config.output.periods)
            .map_err(|_| "Playback prime size exceeds this platform".to_owned())?;
        let mut queued = 0;
        while queued < target {
            let frames = (target - queued).min(self.left.len());
            match self
                .playback
                .io_bytes()
                .writei(&self.output[..frames * stride])
            {
                Ok(0) => return Err("Playback prime returned zero frames".into()),
                Ok(written) => queued += written,
                Err(error) if error.errno() == 11 => {
                    if !self
                        .playback
                        .wait(Some(5))
                        .map_err(|e| format!("Playback prime wait failed: {e}"))?
                    {
                        return Err("Playback prime timed out".into());
                    }
                }
                Err(error) => return Err(format!("Playback prime failed: {error}")),
            }
        }
        // Do not trust a successful snd_pcm_link as proof that a USB interface
        // exposes one synchronized duplex clock. Jogg accepts that call while
        // its mono-capture/stereo-playback pair immediately overruns. Start
        // capture first: it has a complete hardware buffer in which playback
        // can be started, while playback already has a complete silent queue.
        // Starting playback first lets that queue drain while the USB capture
        // endpoint is still being started and can create an immediate underrun.
        self.capture
            .start()
            .map_err(|e| format!("Capture start failed: {e}"))?;
        self.playback
            .start()
            .map_err(|e| format!("Playback start failed: {e}"))?;
        Ok(())
    }
    /// Where the backing track is after the last block.
    pub fn song(&self) -> crate::backing::BackingStatus {
        self.host.song()
    }
    pub fn telemetry(&mut self) -> crate::meter::Snapshot {
        let mut snapshot = self.meter.snapshot();
        snapshot.audio_cpu = crate::realtime::current_cpu();
        snapshot.monitoring = Some(self.host.state());
        snapshot.xruns = Some(self.recovered_xruns);
        snapshot.limited_frames = Some(self.guard.limited_frames);
        snapshot
    }
    pub fn host_utility(&mut self, command: crate::tools::HostUtility) {
        match command {
            crate::tools::HostUtility::HearYourself { enabled } => {
                self.config.hear_yourself = enabled;
            }
            crate::tools::HostUtility::OutputLevel { value } => {
                self.config.levels.output_level_db =
                    crate::tools::HostLevels::midi_output_db(value);
            }
            crate::tools::HostUtility::Levels { levels } if levels.validate().is_ok() => {
                self.config.levels = levels;
            }
            _ => (),
        }
        self.host.command(command);
        self.config.levels.transpose = self.host.transpose();
    }
    /// See [`crate::tools::HostSignal::set_input_source`].
    pub fn set_input_source(
        &mut self,
        source: crate::session_media::InputSource,
    ) -> crate::session_media::InputSource {
        self.host.set_input_source(source)
    }
    /// See [`crate::tools::HostSignal::set_raw_tap`].
    pub fn set_raw_tap(
        &mut self,
        tap: Option<crate::session_media::Producer>,
    ) -> Option<crate::session_media::Producer> {
        self.host.set_raw_tap(tap)
    }
    /// Injected-source underrun blocks and raw-tap dropped samples.
    pub fn media_faults(&self) -> (u64, u64) {
        (self.host.source_underruns(), self.host.raw_dropped())
    }
    fn write_pending(&mut self) -> Result<Step, String> {
        let stride =
            self.config.output.channels as usize * samples::width(self.config.output.format);
        let write = self
            .playback
            .io_bytes()
            .writei(&self.output[self.written * stride..]);
        let written = match write {
            Ok(n) => n,
            Err(e) if e.errno() == 11 => {
                return match self.playback.wait(Some(5)) {
                    Ok(_) => Ok(Step::Waiting),
                    Err(error) => self.transport_error(error, "Playback wait"),
                };
            }
            Err(e) => return self.transport_error(e, "Playback"),
        };
        if written == 0 {
            return Err("Playback returned zero frames".into());
        }
        self.written += written;
        if self.written > self.left.len() {
            return Err("Playback exceeded prepared buffer".into());
        }
        if self.written == self.left.len() {
            self.pending = false;
            Ok(Step::Processed)
        } else {
            Ok(Step::Waiting)
        }
    }
}
impl Drop for Duplex {
    fn drop(&mut self) {
        let _ = self.capture.drop();
        let _ = self.playback.drop();
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use crate::{AudioProbe, Direction, SampleFormat};
    fn config(format: SampleFormat) -> StreamConfig {
        let input = AudioProbe {
            endpoint: "null".into(),
            direction: Direction::Capture,
            sample_rate: 48000,
            channels: 2,
            format,
            period_frames: 128,
            periods: 3,
        };
        let mut output = input.clone();
        output.direction = Direction::Playback;
        StreamConfig {
            levels: Default::default(),
            hear_yourself: true,
            input,
            output,
            input_map: [0, 1],
            output_map: [0, 1],
            venue: None,
        }
    }
    #[cfg(feature = "qualification")]
    #[test]
    fn qualification_clock_accounts_for_processing_and_control_time_without_drift_or_catchup_bursts()
     {
        let start = std::time::Instant::now();
        let mut clock = QualificationClock {
            period: std::time::Duration::from_millis(100),
            next: start,
        };
        let mut at = start;
        for _ in 0..10 {
            at += std::time::Duration::from_millis(20);
            at += clock.delay_at(at);
        }
        assert_eq!(at.duration_since(start), std::time::Duration::from_secs(1));
        let late = at + std::time::Duration::from_secs(5);
        assert!(clock.delay_at(late).is_zero());
        assert_eq!(
            clock.delay_at(late + std::time::Duration::from_millis(1)),
            std::time::Duration::from_millis(99)
        );
    }
    #[test]
    fn late_step_reports_the_meter_interval_only_once() {
        let mut stream = Duplex::open_pcm(config(SampleFormat::Float)).unwrap();
        for _ in 0..40 {
            stream
                .step(|_, _| {
                    std::thread::sleep(Duration::from_millis(5));
                    Ok(())
                })
                .unwrap();
            if let Some(block) = stream.take_late_block() {
                assert!(block.process >= Duration::from_millis(4));
                let elapsed = block.input + block.process + block.output + block.guard;
                let reading = stream.telemetry();
                assert_eq!(reading.deadline_misses, Some(1));
                assert_eq!(
                    reading.process_us_peak,
                    Some(elapsed.as_secs_f64() * 1_000_000.0)
                );
                assert!(stream.take_late_block().is_none());
                return;
            }
        }
        panic!("No processing on the null stream");
    }
    #[test]
    fn a_re_prime_mid_stream_counts_once_and_audio_flows_again() {
        // The null device never stalls, so this covers what the stall branch
        // calls: a re-prime from any point in a block.
        let mut stream = Duplex::open_pcm(config(SampleFormat::Float)).unwrap();
        let processed = |stream: &mut Duplex| {
            (0..40)
                .filter(|_| stream.step(|_, _| Ok(())).unwrap() == Step::Processed)
                .count()
        };
        assert!(processed(&mut stream) > 0);
        stream.progress = std::time::Instant::now() - STALL * 2;
        stream.pending = true;
        assert_eq!(stream.reprime("test").unwrap(), Step::Waiting);
        assert_eq!(stream.telemetry().xruns, Some(1));
        assert!(stream.progress.elapsed() < STALL);
        assert!(!stream.pending);
        assert!(processed(&mut stream) > 0, "audio resumes after a re-prime");
    }
    #[test]
    fn null_transport_measures_host_output_tone_and_retains_input_monitor_state() {
        let mut stream = Duplex::open_pcm(config(SampleFormat::Float)).unwrap();
        stream.host_utility(crate::tools::HostUtility::HearYourself { enabled: false });
        stream.host_utility(crate::tools::HostUtility::TestTone);
        for _ in 0..20 {
            stream
                .step(|l, r| {
                    assert!(l.iter().chain(r.iter()).all(|v| *v == 0.0));
                    Ok(())
                })
                .unwrap();
        }
        let sample = stream.telemetry();
        assert!(sample.valid());
        let core = sample
            .audio_cpu
            .expect("Linux render thread reports its CPU");
        let name = format!("cpu{core}");
        assert!(
            std::fs::read_to_string("/proc/stat")
                .unwrap()
                .lines()
                .any(|line| line.split_whitespace().next() == Some(name.as_str()))
        );
        assert!(!sample.monitoring.unwrap().hear_yourself);
        assert!(sample.monitoring.unwrap().test_tone_active);
        assert!((-31.0..=-29.0).contains(&sample.output[0].peak_dbfs));
        assert_eq!(sample.output[0].peak_dbfs, sample.output[1].peak_dbfs);
        stream.host_utility(crate::tools::HostUtility::StopTestTone);
        for _ in 0..20 {
            stream.step(|_, _| Ok(())).unwrap();
        }
        let stopped = stream.telemetry();
        assert!(!stopped.monitoring.unwrap().test_tone_active);
        assert_eq!(stopped.output[0].peak_dbfs, -120.0);
    }
    #[test]
    fn real_null_duplex_processes_and_reopens_without_retained_handles() {
        for format in [
            SampleFormat::S16,
            SampleFormat::S24,
            SampleFormat::S24Packed,
            SampleFormat::S32,
            SampleFormat::Float,
        ] {
            for _ in 0..2 {
                let cfg = config(format);
                cfg.validate().unwrap();
                let mut stream = Duplex::open_pcm(cfg).unwrap();
                let mut calls = 0;
                for _ in 0..20 {
                    let outcome = stream
                        .step(|l, r| {
                            assert_eq!(l.len(), 128);
                            l.fill(0.25);
                            r.fill(-0.25);
                            calls += 1;
                            Ok(())
                        })
                        .unwrap();
                    assert_eq!(outcome, Step::Processed);
                }
                assert_eq!(calls, 20);
            }
        }
    }
    #[test]
    fn rejects_independent_clocks_and_invalid_mapping() {
        let mut cfg = config(SampleFormat::S16);
        cfg.output.endpoint = "other".into();
        assert!(cfg.validate().is_err());
        cfg.output.endpoint = "null".into();
        cfg.input_map = [0, 2];
        assert!(cfg.validate().is_err());
    }
    #[test]
    fn xrun_recovery_discards_partial_transport_and_preserves_processing() {
        let mut stream = Duplex::open_pcm(config(SampleFormat::S24Packed)).unwrap();
        let mut processed = 0;
        for direction in ["Capture", "Playback", "Capture wait", "Playback wait"] {
            // Each direction is an independent, successfully recovered event;
            // the burst-breaker behavior has its own regression below.
            stream.recovery_window = std::time::Instant::now() - RECOVERY_WINDOW * 2;
            stream
                .step(|l, r| {
                    processed += 1;
                    l.fill(0.2);
                    r.fill(0.3);
                    Ok(())
                })
                .unwrap();
            let frames = stream.telemetry().frames;
            stream.captured = 19;
            stream.written = 23;
            stream.pending = true;
            stream.output.fill(255);
            assert_eq!(
                stream
                    .transport_error(alsa::Error::new("injected xrun", 32), direction)
                    .unwrap(),
                Step::Waiting
            );
            assert_eq!(
                (stream.captured, stream.written, stream.pending),
                (0, 0, false)
            );
            assert!(stream.output.iter().all(|b| *b == 0));
            assert!(!stream.faulted);
            assert_eq!(stream.telemetry().frames, frames);
            assert_eq!(
                stream
                    .step(|l, r| {
                        processed += 1;
                        l.fill(0.4);
                        r.fill(0.5);
                        Ok(())
                    })
                    .unwrap(),
                Step::Processed
            );
            assert_eq!(stream.telemetry().frames, frames + 128);
        }
        assert_eq!(processed, 8);
        assert_eq!(stream.recovered_xruns, 4);
        assert_eq!(stream.telemetry().xruns, Some(4));
        // Missing devices / invalid handles are not recoverable buffer xruns.
        for errno in [19, 77, 5] {
            assert!(
                stream
                    .transport_error(
                        alsa::Error::new("injected device failure", errno),
                        "Capture"
                    )
                    .is_err()
            );
        }
        assert_eq!(stream.recovered_xruns, 4);
        assert_eq!(stream.telemetry().xruns, Some(4));
    }
    #[test]
    fn warm_up_xruns_at_a_small_buffer_keep_the_stream_running() {
        let mut stream = Duplex::open_pcm(config(SampleFormat::S24Packed)).unwrap();
        // The Pi at 48 × 2 recorded three playback xruns within 24 ms of start.
        for _ in 0..10 {
            assert_eq!(stream.reprime("Playback").unwrap(), Step::Waiting);
        }
        assert_eq!(stream.recovered_xruns, 10);
    }
    #[test]
    fn repeated_xruns_stop_instead_of_crackling_forever() {
        let mut stream = Duplex::open_pcm(config(SampleFormat::S24Packed)).unwrap();
        for _ in 0..MAX_RECOVERY_BURST {
            assert_eq!(stream.reprime("Capture").unwrap(), Step::Waiting);
        }
        let error = stream.reprime("Capture").unwrap_err();
        assert!(error.contains("remained unstable"));
        assert_eq!(stream.recovered_xruns, u64::from(MAX_RECOVERY_BURST));
    }
    #[test]
    fn processor_failure_does_not_submit_output() {
        let mut stream = Duplex::open_pcm(config(SampleFormat::S16)).unwrap();
        assert!(stream.step(|_, _| Err("processor failed".into())).is_err());
        assert!(!stream.pending);
        assert!(stream.faulted);
        assert!(
            stream
                .step(|_, _| panic!("failed stream must never process again"))
                .is_err()
        );
    }
}
