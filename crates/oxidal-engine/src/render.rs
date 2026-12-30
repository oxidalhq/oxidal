// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Realtime handoff for hybrid rigs: one render thread processes the graph while
//! the worker's owner thread (JUCE's message thread) does everything else.
//! This module alone may use `unsafe`, to state that contract to the compiler.
//! @see docs/mixed-engine.md
use oxidal_audio::realtime::{PriorityGuard, PriorityMutex};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

/// Set once by the rig worker before its render thread starts. Native graph
/// nodes then render through an `AudioPort` bound to that thread.
static REMOTE_RENDER: AtomicBool = AtomicBool::new(false);
pub fn enable_render_thread() {
    REMOTE_RENDER.store(true, Ordering::Release);
}
pub(crate) fn render_thread_enabled() -> bool {
    REMOTE_RENDER.load(Ordering::Acquire)
}
/// Offline worker processes only: the same helpers as live playback, left at
/// the owner's priority so they do not inherit live audio scheduling.
static BACKGROUND_RENDER: AtomicBool = AtomicBool::new(false);
pub(crate) fn enable_background_render() {
    BACKGROUND_RENDER.store(true, Ordering::Release);
    enable_render_thread();
}

/// Render-only handle on a native engine owned by the same graph node.
pub(crate) fn audio_port(engine: &oxidal_tone3000::Engine) -> oxidal_tone3000::AudioPort {
    // SAFETY: the port is stored beside its engine in one graph node and dropped
    // with it; only the render thread uses it, under the rig lock.
    unsafe { engine.audio_port() }
}

/// Owner-thread dispatch handle; the caller drops it before any engine can drop.
pub(crate) fn pump_port(engine: &oxidal_tone3000::Engine) -> oxidal_tone3000::PumpPort {
    // SAFETY: returned to the owner thread only, used within one tick while the
    // owner (the only thread that drops engines) is not changing the rig.
    unsafe { engine.pump_port() }
}

/// Handle for editing a playing engine without the rig lock.
pub(crate) fn live_handle(
    engine: &oxidal_tone3000::Engine,
    keep_out: oxidal_tone3000::KeepAudioOut,
) -> oxidal_tone3000::Engine {
    // SAFETY: the owner thread, the only one that changes or drops engines,
    // holds the handle inside one `LiveEdit` and does nothing else with the
    // rig until that edit is finished. The render thread uses its own port.
    unsafe { engine.live_handle(keep_out) }
}

/// A rig shared by its owner thread and one render thread under a mutex.
///
/// The rig holds native engines and LV2 instances, which are not `Send`. The
/// render thread only calls `ResidentSet::process`: native nodes go through
/// render ports on fixed audio threads, and LV2 `run` is an audio-class call.
/// All resident/lane helpers join before releasing the rig mutex. Construction, control, state and destruction stay on the
/// owner thread, which created the rig.
#[derive(Debug)]
pub struct SharedRig {
    rig: PriorityMutex<LockedRig>,
}

#[derive(Debug)]
struct LockedRig {
    owner_changes: u64,
    session: crate::ResidentSet,
    timing: LockTiming,
    last_block: Option<Instant>,
    late: LateBlocks,
}

#[derive(Debug, Clone)]
struct RenderCost {
    index: usize,
    role: &'static str,
    revision: [u8; 8],
    thread: usize,
    elapsed: Duration,
    work: crate::ports::BlockWork,
    node: [u8; 16],
}

/// First late live render in a reporting interval. All storage is reserved
/// before PCM opens. The owner formats the result after releasing the lock.
#[derive(Debug, Clone)]
pub struct LateBlocks {
    budget: Duration,
    count: u64,
    frame: u64,
    elapsed: Duration,
    wait: Duration,
    roles: Vec<RenderCost>,
}
impl LateBlocks {
    pub fn new(session: &crate::ResidentSet) -> Self {
        let (budget, slots) = session.render_budget();
        Self::with_slots(budget, slots)
    }

    fn with_slots(budget: Duration, slots: usize) -> Self {
        Self {
            budget,
            count: 0,
            frame: 0,
            elapsed: Duration::ZERO,
            wait: Duration::ZERO,
            roles: Vec::with_capacity(slots),
        }
    }

    fn begin(&mut self, roles: impl Iterator<Item = (usize, &'static str)>) {
        if self.count == 0 {
            self.roles.clear();
            for (index, role) in roles {
                self.roles.push(RenderCost {
                    index,
                    role,
                    revision: [0; 8],
                    thread: 0,
                    elapsed: Duration::ZERO,
                    work: Default::default(),
                    node: [0; 16],
                });
            }
        }
    }

    fn end(
        &mut self,
        frame: u64,
        elapsed: Duration,
        wait: Duration,
        detail: impl Fn(&mut RenderCost),
    ) {
        if elapsed < self.budget {
            return;
        }
        if self.count == 0 {
            self.frame = frame;
            self.elapsed = elapsed;
            self.wait = wait;
            for cost in &mut self.roles {
                detail(cost);
            }
        }
        self.count = self.count.saturating_add(1);
    }

    pub fn has_misses(&self) -> bool {
        self.count != 0
    }

    fn drain_into(&mut self, report: &mut Self) {
        report.count = self.count;
        if self.count > 0 {
            report.budget = self.budget;
            report.frame = self.frame;
            report.elapsed = self.elapsed;
            report.wait = self.wait;
            report.roles.clone_from(&self.roles);
        }
        self.count = 0;
    }
}
impl std::fmt::Display for LateBlocks {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(
            f,
            "{} late rig blocks. First at frame {} took {} us ({} us waiting for lock, {} us budget)",
            self.count,
            self.frame,
            self.elapsed.as_micros(),
            self.wait.as_micros(),
            self.budget.as_micros()
        )?;
        for cost in &self.roles {
            write!(
                f,
                " · {} {} [thread {}, {} us]",
                cost.role,
                std::str::from_utf8(&cost.revision).unwrap_or("unknown"),
                cost.thread,
                cost.elapsed.as_micros()
            )?;
            if !cost.work.longest.is_zero() {
                let node = std::str::from_utf8(&cost.node)
                    .unwrap_or("?")
                    .trim_end_matches('\0');
                write!(
                    f,
                    " (native {} us, LV2 {} us, longest {}{} {} us)",
                    cost.work.native.as_micros(),
                    cost.work.lv2.as_micros(),
                    if cost.work.group { "group from " } else { "" },
                    node,
                    cost.work.longest.as_micros()
                )?;
            }
        }
        Ok(())
    }
}

/// The last owner to release during the longest wait. Several operations
/// or a scheduling delay can contribute to one wait.
#[derive(Debug, Default, Clone, Copy)]
pub struct RenderWait {
    pub elapsed: Duration,
    pub last_owner: Option<(&'static str, Duration)>,
}

#[derive(Debug, Default)]
struct LockTiming {
    released: Option<(Instant, &'static str, Duration)>,
    longest: RenderWait,
}
impl LockTiming {
    fn record(&mut self, asked: Instant, acquired: Instant) {
        let elapsed = acquired.duration_since(asked);
        if elapsed > self.longest.elapsed {
            self.longest = RenderWait {
                elapsed,
                last_owner: self
                    .released
                    .filter(|(end, _, _)| *end > asked)
                    .map(|(_, what, held)| (what, held)),
            };
        }
    }
    fn take(&mut self) -> RenderWait {
        std::mem::take(&mut self.longest)
    }
}
// SAFETY: see the type documentation; access is serialized by the mutex and the
// render thread is restricted to `render`.
unsafe impl Sync for SharedRig {}
// At most 200 us for work which can walk a bank or a scene. No pacing for
// tiny queries, stopped streams, unpaced qualification or a stale clock.
fn owner_delay(what: &str, budget: Duration, age: Duration) -> Option<Duration> {
    if !matches!(
        what,
        "tick" | "status" | "scene" | "switch" | "switch reply" | "tempo" | "host utility"
    ) {
        return None;
    }
    let remaining = budget.checked_sub(age)?;
    let reserve = (budget / 5).min(Duration::from_micros(200));
    (!remaining.is_zero() && remaining <= reserve).then_some(remaining)
}
/// Where the song is, for the owner to time a change by. Written after every
/// audio block, so it is never more than one block old.
#[derive(Debug, Default)]
pub struct SongClock {
    frame: std::sync::atomic::AtomicU64,
    /// The play's sequence plus one, or 0 while nothing plays.
    play: std::sync::atomic::AtomicU64,
}
impl SongClock {
    pub fn publish(&self, song: oxidal_audio::backing::BackingStatus) {
        use std::sync::atomic::Ordering::Release;
        self.frame.store(song.frame, Release);
        let play = if song.playing {
            u64::from(song.seq) + 1
        } else {
            0
        };
        self.play.store(play, Release);
    }
    /// Whether the song is within `lead` frames of `at`. None if that play
    /// has ended or been replaced by another.
    pub fn reached(&self, at: crate::protocol::SongTime, lead: usize) -> Option<bool> {
        use std::sync::atomic::Ordering::Acquire;
        let play = self.play.load(Acquire);
        (play == u64::from(at.seq) + 1).then(|| self.frame.load(Acquire) + lead as u64 >= at.frame)
    }
}

/// Owner holds longer than this are logged with what they were doing.
const SLOW_HOLD: Duration = Duration::from_millis(5);
impl SharedRig {
    pub fn new(rig: crate::ResidentSet) -> Self {
        Self {
            rig: PriorityMutex::new(LockedRig {
                owner_changes: 0,
                late: LateBlocks::new(&rig),
                session: rig,
                timing: LockTiming::default(),
                last_block: None,
            }),
        }
    }
    /// Owner-thread access for requests, MIDI, pumping and switching. `what`
    /// names the work in the log when the hold delays audio.
    pub fn lock(&self, what: &'static str) -> OwnerGuard<'_> {
        let mut guard = self.rig.lock();
        // Leave a short gap before the next expected callback. This is
        // advisory only: ALSA can deliver consecutive blocks in a burst.
        // Release first, defer at most once, and never delay the renderer.
        if let Some(last) = guard.last_block
            && let Some(delay) = owner_delay(what, guard.late.budget, last.elapsed())
        {
            drop(guard);
            std::thread::sleep(delay);
            guard = self.rig.lock();
        }
        OwnerGuard {
            shared: self,
            guard: Some(guard),
            what,
            since: Instant::now(),
        }
    }
    /// Give the audio thread a chance to run between small groups of rigs.
    /// Every session still receives one health and model check per owner tick.
    pub fn tick(&self) -> Result<(), String> {
        let mut start = 0;
        loop {
            let next = self.lock("tick").tick_range(start, 2)?;
            match next {
                Some(index) => start = index,
                None => return Ok(()),
            }
        }
    }
    /// Render-thread access: processing only. Records how long it waited.
    pub fn render(&self, input: &[&[f32]], output: &mut [&mut [f32]]) -> Result<(), String> {
        let asked = Instant::now();
        let mut rig = self.rig.lock();
        rig.timing.record(asked, Instant::now());
        rig.session.process(input, output)
    }
    /// Only live PCM callbacks count. Startup warm-up uses render instead.
    pub fn render_live(
        &self,
        frame: u64,
        input: &[&[f32]],
        output: &mut [&mut [f32]],
    ) -> Result<(), String> {
        self.render_live_timed(frame, input, output).map(|_| ())
    }
    /// Return the lock wait for this exact callback, even when host work
    /// alone pushes the complete interval past its deadline.
    pub fn render_live_timed(
        &self,
        frame: u64,
        input: &[&[f32]],
        output: &mut [&mut [f32]],
    ) -> Result<Duration, String> {
        let asked = Instant::now();
        let mut rig = self.rig.lock();
        let acquired = Instant::now();
        rig.last_block = Some(asked);
        let LockedRig {
            session,
            timing,
            late,
            ..
        } = &mut *rig;
        timing.record(asked, acquired);
        late.begin(session.render_roles());
        let result = session.process(input, output);
        late.end(
            frame,
            asked.elapsed(),
            acquired.duration_since(asked),
            |cost| {
                (cost.revision, cost.thread, cost.elapsed) = session.render_detail(cost.index);
                let (work, node) = session.render_work(cost.index);
                cost.work = work;
                for (dest, byte) in cost.node.iter_mut().zip(node.bytes()) {
                    *dest = byte;
                }
            },
        );
        result.map(|()| acquired.duration_since(asked))
    }
    /// Collect the first late block and the independent longest lock wait.
    pub fn take_render_report(&self, report: &mut LateBlocks) -> RenderWait {
        let mut rig = self.rig.lock();
        rig.late.drain_into(report);
        rig.timing.take()
    }
    pub fn into_inner(self) -> crate::ResidentSet {
        self.rig.into_inner().session
    }
}
/// An owner hold of the rig; a slow one is logged when it ends.
#[derive(Debug)]
pub struct OwnerGuard<'a> {
    shared: &'a SharedRig,
    guard: Option<PriorityGuard<'a, LockedRig>>,
    what: &'static str,
    since: Instant,
}
impl OwnerGuard<'_> {
    /// Polling bank status must not hold up a whole audio block. The only
    /// writer of controls is the owner. If a second owner edits between
    /// reads, fall back to a single coherent capture instead of retrying.
    pub fn into_snapshot(self) -> crate::protocol::Snapshot {
        let shared = self.shared;
        let guard = self;
        let count = guard.render_budget().1;
        if count <= 4 {
            let finish = guard.capture_snapshot();
            drop(guard);
            return finish();
        }
        let epoch = guard.owner_changes();
        let (active, finish) = guard.capture_overview();
        drop(guard);
        let mut prepared = Vec::with_capacity(count);
        let mut batch = Vec::with_capacity(4);
        for start in (0..count).step_by(4) {
            let guard = shared.lock("prepared status");
            if guard.owner_changes() != epoch {
                let fresh = guard.capture_snapshot();
                drop(guard);
                return fresh();
            }
            batch.extend(guard.prepared_range(start, (start + 4).min(count), active));
            drop(guard);
            prepared.extend(batch.drain(..).map(|read| read()));
        }
        finish(prepared)
    }

    fn owner_changes(&self) -> u64 {
        self.guard
            .as_ref()
            .expect("owner guard is live")
            .owner_changes
    }
}
impl std::ops::Deref for OwnerGuard<'_> {
    type Target = crate::ResidentSet;
    fn deref(&self) -> &Self::Target {
        &self.guard.as_ref().expect("owner guard is live").session
    }
}
impl std::ops::DerefMut for OwnerGuard<'_> {
    fn deref_mut(&mut self) -> &mut Self::Target {
        let guard = self.guard.as_mut().expect("owner guard is live");
        guard.owner_changes = guard.owner_changes.wrapping_add(1);
        &mut guard.session
    }
}
impl Drop for OwnerGuard<'_> {
    fn drop(&mut self) {
        let Some(mut guard) = self.guard.take() else {
            return;
        };
        let end = Instant::now();
        let held = end.duration_since(self.since);
        guard.timing.released = Some((end, self.what, held));
        // A blocked journal must never keep audio waiting.
        drop(guard);
        if held > SLOW_HOLD {
            eprintln!(
                "Rig lock held {:.1} ms by {}",
                held.as_secs_f64() * 1000.0,
                self.what
            );
        }
    }
}

/// One native lane for a helper: its render port and its block in the graph's
/// sample buffer. Valid only between `RenderPool::start` and `RenderPool::finish`.
#[derive(Debug, Clone, Copy)]
pub(crate) struct LaneJob {
    port: *mut oxidal_tone3000::AudioPort,
    error: *mut Option<oxidal_tone3000::NativeError>,
    bypass: bool,
    left: *mut f32,
    right: *mut f32,
    frames: usize,
}
impl LaneJob {
    /// A lane rendering the stereo block at `offset` of a graph buffer that
    /// starts at `samples`. The caller keeps `port` and that block alive and
    /// untouched by anyone else until the job has run.
    pub(crate) fn block(
        port: &mut oxidal_tone3000::AudioPort,
        samples: *mut f32,
        offset: usize,
        frames: usize,
    ) -> Self {
        Self {
            port,
            error: std::ptr::null_mut(),
            bypass: false,
            left: samples.wrapping_add(offset),
            right: samples.wrapping_add(offset + frames),
            frames,
        }
    }
    pub(crate) fn bypass(mut self, bypass: bool) -> Self {
        self.bypass = bypass;
        self
    }
    /// The caller joins before inspecting this disjoint per-node error slot.
    pub(crate) fn report_failure(
        mut self,
        error: &mut Option<oxidal_tone3000::NativeError>,
    ) -> Self {
        self.error = error;
        self
    }

    /// Renders the lane on the calling thread (see `block` for the contract).
    pub(crate) fn run(self) -> Result<(), String> {
        if self.bypass {
            return Ok(());
        }
        // SAFETY: per `block`, the port and the disjoint block are exclusively
        // this job's until it returns.
        let (port, left, right) = unsafe {
            (
                &mut *self.port,
                std::slice::from_raw_parts_mut(self.left, self.frames),
                std::slice::from_raw_parts_mut(self.right, self.frames),
            )
        };
        match port.process(left, right) {
            Err(error) if !self.error.is_null() => {
                // SAFETY: this job owns exactly one error slot until joined.
                unsafe { *self.error = Some(error) };
                Ok(())
            }
            result => result.map_err(|e| e.to_string()),
        }
    }
}
/// Exclusive resident block, with inputs prepared before publication. The
/// resident and all of its buffers remain untouched until the pool is joined.
#[derive(Debug, Clone, Copy)]
pub(crate) struct ResidentJob(*mut crate::resident::Resident);
impl ResidentJob {
    pub(crate) fn block(resident: &mut crate::resident::Resident) -> Self {
        Self(resident)
    }
    pub(crate) fn run(self) {
        // SAFETY: queueing transfers this disjoint resident to its fixed thread.
        // The caller joins every job before reading errors, mixing, or allowing
        // owner-thread controls. Native engines therefore retain thread affinity.
        unsafe { &mut *self.0 }.process_block();
    }
}
#[derive(Debug, Clone, Copy)]
pub(crate) enum RenderJob {
    Lane(LaneJob),
    Pair(LaneJob, LaneJob),
    Resident(ResidentJob),
}
impl From<LaneJob> for RenderJob {
    fn from(job: LaneJob) -> Self {
        Self::Lane(job)
    }
}
impl From<ResidentJob> for RenderJob {
    fn from(job: ResidentJob) -> Self {
        Self::Resident(job)
    }
}
impl RenderJob {
    pub(crate) fn run(self) -> Result<(), String> {
        match self {
            Self::Lane(job) => job.run(),
            Self::Pair(head, next) => {
                head.run()?;
                // SAFETY: one job owns both disjoint stereo blocks until
                // join. The head has returned and the next port has not run.
                let (source, dest) = unsafe {
                    (
                        std::slice::from_raw_parts(head.left, head.frames * 2),
                        std::slice::from_raw_parts_mut(next.left, next.frames * 2),
                    )
                };
                if source.iter().any(|sample| !sample.is_finite()) {
                    return Err("Non-finite port graph output".into());
                }
                dest.copy_from_slice(source);
                next.run()
            }
            Self::Resident(job) => {
                job.run();
                Ok(())
            }
        }
    }
}
const IDLE: u32 = 0;
const READY: u32 = 1;
const DONE: u32 = 2;
#[derive(Debug)]
struct Mailbox {
    state: std::sync::atomic::AtomicU32,
    quit: AtomicBool,
    failed: AtomicBool,
    /// Written by the render thread while IDLE, read by the helper while READY.
    jobs: std::cell::UnsafeCell<Vec<RenderJob>>,
    /// Published with jobs; copied by the helper before releasing DONE.
    waiter: std::cell::UnsafeCell<Option<std::thread::Thread>>,
}
// SAFETY: `jobs` has one writer at a time, handed over by the `state`
// release/acquire pair; the raw pointers inside are only dereferenced by the
// helper between READY and DONE, while the render thread waits.
unsafe impl Sync for Mailbox {}
unsafe impl Send for Mailbox {}
#[derive(Debug)]
struct Helper {
    mailbox: std::sync::Arc<Mailbox>,
    thread: Option<std::thread::JoinHandle<()>>,
}
/// Bounded realtime helpers for independent native lanes or prepared residents.
/// Each job keeps its fixed helper for the graph lifetime because a native
/// engine binds to its first audio thread; all work joins before buffer reuse.
#[derive(Debug)]
pub(crate) struct RenderPool {
    helpers: Vec<Helper>,
}
impl RenderPool {
    /// Spawned on the owner thread while the graph is built, never in render.
    pub(crate) fn new(helpers: usize, jobs_each: usize) -> Result<Self, String> {
        Self::named(helpers, jobs_each, "oxidal-lane", &[])
    }
    pub(crate) fn named(
        helpers: usize,
        jobs_each: usize,
        name: &str,
        cpus: &[u16],
    ) -> Result<Self, String> {
        let mut pool = Self {
            helpers: Vec::with_capacity(helpers),
        };
        for index in 0..helpers {
            let mailbox = std::sync::Arc::new(Mailbox {
                state: std::sync::atomic::AtomicU32::new(IDLE),
                quit: AtomicBool::new(false),
                failed: AtomicBool::new(false),
                jobs: std::cell::UnsafeCell::new(Vec::with_capacity(jobs_each)),
                waiter: std::cell::UnsafeCell::new(None),
            });
            let worker = mailbox.clone();
            #[cfg(all(target_os = "linux", feature = "worker"))]
            let cpu = cpus.get(index).copied();
            #[cfg(not(all(target_os = "linux", feature = "worker")))]
            let _ = cpus;
            let thread = std::thread::Builder::new()
                .name(format!("{name}-{}", index + 1))
                .spawn(move || {
                    if !BACKGROUND_RENDER.load(Ordering::Acquire) {
                        oxidal_audio::realtime::enter();
                        #[cfg(all(target_os = "linux", feature = "worker"))]
                        if let Some(cpu) = cpu {
                            oxidal_audio::realtime::place_render_thread(cpu);
                        }
                    }
                    loop {
                        while worker.state.load(Ordering::Acquire) != READY {
                            if worker.quit.load(Ordering::Acquire) {
                                return;
                            }
                            std::thread::park();
                        }
                        // SAFETY: READY hands `jobs` and every job in it to this
                        // thread until it stores DONE (see LaneJob::block).
                        let jobs = unsafe { &*worker.jobs.get() };
                        for job in jobs {
                            if job.run().is_err() {
                                worker.failed.store(true, Ordering::Relaxed);
                            }
                        }
                        // Copy before DONE: the caller may reuse the mailbox
                        // immediately after observing completion. Unpark tokens
                        // survive an early notification, so no wake is lost.
                        // SAFETY: READY transfers waiter with jobs; the caller
                        // does not modify either until it observes DONE.
                        let waiter = unsafe { (&*worker.waiter.get()).clone() };
                        worker.state.store(DONE, Ordering::Release);
                        if let Some(waiter) = waiter {
                            waiter.unpark();
                        }
                    }
                })
                .map_err(|e| format!("Lane helper unavailable: {e}"))?;
            pool.helpers.push(Helper {
                mailbox,
                thread: Some(thread),
            });
        }
        Ok(pool)
    }
    pub(crate) fn helpers(&self) -> usize {
        self.helpers.len()
    }
    /// Queues a lane for helper `helper` (render thread, before `start`).
    pub(crate) fn queue(&self, helper: usize, job: impl Into<RenderJob>) {
        let mailbox = &self.helpers[helper].mailbox;
        debug_assert_eq!(mailbox.state.load(Ordering::Acquire), IDLE);
        // SAFETY: the helper does not read `jobs` while IDLE; capacity was
        // reserved for every lane it owns, so this never allocates.
        unsafe { (*mailbox.jobs.get()).push(job.into()) };
    }
    /// Wakes every helper with queued lanes.
    pub(crate) fn start(&self) {
        for helper in &self.helpers {
            // SAFETY: still IDLE; only the render thread touches `jobs`.
            if unsafe { (*helper.mailbox.jobs.get()).is_empty() } {
                continue;
            }
            // SAFETY: still IDLE; publishing READY hands both cells over.
            unsafe { *helper.mailbox.waiter.get() = Some(std::thread::current()) };
            helper.mailbox.state.store(READY, Ordering::Release);
            if let Some(thread) = &helper.thread {
                thread.thread().unpark();
            }
        }
    }
    /// Waits for every started helper, then clears the queues. Must always be
    /// called after `start`, even when the caller's own lane failed.
    pub(crate) fn finish(&self) -> Result<(), String> {
        let mut failed = false;
        for helper in &self.helpers {
            let mailbox = &helper.mailbox;
            if mailbox.state.load(Ordering::Acquire) == IDLE {
                continue;
            }
            let mut spins = 0u32;
            while mailbox.state.load(Ordering::Acquire) != DONE {
                spins = spins.saturating_add(1);
                if spins < 64 {
                    std::hint::spin_loop();
                } else {
                    // Yielding leaves an RR90 thread runnable and can starve
                    // the native RR89 jobs its lanes are waiting for. Park
                    // until a helper completion instead; always recheck DONE
                    // because notifications may belong to another helper.
                    std::thread::park();
                }
            }
            failed |= mailbox.failed.swap(false, Ordering::Relaxed);
            // SAFETY: DONE returns `jobs` to the render thread.
            unsafe { (*mailbox.jobs.get()).clear() };
            mailbox.state.store(IDLE, Ordering::Release);
        }
        if failed {
            Err("Parallel audio render failed".into())
        } else {
            Ok(())
        }
    }
}
impl Drop for RenderPool {
    fn drop(&mut self) {
        for helper in &mut self.helpers {
            helper.mailbox.quit.store(true, Ordering::Release);
            if let Some(thread) = helper.thread.take() {
                thread.thread().unpark();
                let _ = thread.join();
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn late_blocks_keep_first_overlap_and_reset_without_growing() {
        let us = Duration::from_micros;
        let mut live = LateBlocks::with_slots(us(100), 3);
        let mut report = LateBlocks::with_slots(us(100), 3);
        let storage = live.roles.as_ptr();
        live.begin([(0, "active")].into_iter());
        live.end(0, us(99), us(0), |_| panic!("early"));
        live.begin([(1, "active"), (2, "tail"), (0, "crossfade")].into_iter());
        live.end(64, us(100), us(12), |cost| {
            cost.revision = [b'a' + cost.index as u8; 8];
            cost.thread = cost.index;
            cost.elapsed = us(23);
        });
        live.begin([(0, "active")].into_iter());
        live.end(128, us(400), us(44), |_| panic!("later miss"));
        live.drain_into(&mut report);
        assert!(
            report
                .to_string()
                .contains("2 late rig blocks. First at frame 64 took 100 us (12 us waiting")
        );
        assert!(
            report
                .to_string()
                .ends_with("active bbbbbbbb [thread 1, 23 us] · tail cccccccc [thread 2, 23 us] · crossfade aaaaaaaa [thread 0, 23 us]")
        );
        live.drain_into(&mut report);
        assert!(!report.has_misses());
        live.begin([(0, "active")].into_iter());
        live.end(192, us(110), us(1), |cost| {
            cost.revision = *b"12345678";
            cost.elapsed = us(34);
            cost.work.native = us(30);
            cost.work.longest = us(30);
            cost.work.group = true;
            cost.node[..4].copy_from_slice(b"fx-3");
        });
        live.drain_into(&mut report);
        assert_eq!(report.roles.len(), 1);
        assert!(report.to_string().contains("longest group from fx-3 30 us"));
        assert_eq!(live.roles.as_ptr(), storage);
    }

    #[test]
    fn controller_work_only_defers_near_the_next_live_block() {
        let us = Duration::from_micros;
        for operation in [
            "tick",
            "scene",
            "switch",
            "status",
            "switch reply",
            "tempo",
            "host utility",
        ] {
            assert_eq!(owner_delay(operation, us(1333), us(1132)), None);
            assert_eq!(owner_delay(operation, us(1333), us(1133)), Some(us(200)));
            assert_eq!(owner_delay(operation, us(1333), us(1333)), None);
            assert_eq!(owner_delay(operation, us(1333), us(3000)), None);
            assert_eq!(owner_delay(operation, us(500), us(399)), None);
        }
        assert_eq!(owner_delay("midi state", us(1333), us(1200)), None);
    }

    #[test]
    fn longest_wait_keeps_its_own_owner_and_ignores_unrelated_holds() {
        let start = Instant::now();
        let at = |us| start + Duration::from_micros(us);
        let mut timing = LockTiming {
            released: Some((at(4500), "status", Duration::from_micros(4450))),
            ..LockTiming::default()
        };
        timing.record(at(100), at(4500));
        timing.released = Some((at(6000), "tick", Duration::from_micros(1100)));
        timing.record(at(4900), at(6100));
        let peak = timing.take();
        assert_eq!(peak.elapsed, Duration::from_micros(4400));
        assert_eq!(
            peak.last_owner,
            Some(("status", Duration::from_micros(4450)))
        );
        assert_eq!(timing.take().elapsed, Duration::ZERO);
        timing.record(at(6200), at(9500));
        assert_eq!(timing.take().last_owner, None);
    }

    #[test]
    fn repeated_early_and_late_completions_do_not_lose_wakes() {
        let pool = RenderPool::new(3, 0).unwrap();
        // Empty jobs isolate mailbox handoff from DSP. Alternate completion
        // before joining with immediate joins, reusing each slot thousands of
        // times so stale park tokens and back-to-back READY publications occur.
        for round in 0..10_000 {
            for helper in &pool.helpers {
                assert_eq!(helper.mailbox.state.load(Ordering::Acquire), IDLE);
                // SAFETY: test owns the IDLE mailbox exactly as start does.
                unsafe {
                    *helper.mailbox.waiter.get() = Some(std::thread::current());
                }
                helper.mailbox.state.store(READY, Ordering::Release);
                helper.thread.as_ref().unwrap().thread().unpark();
            }
            if round % 2 == 0 {
                std::thread::yield_now();
            }
            pool.finish().unwrap();
        }
    }
}
