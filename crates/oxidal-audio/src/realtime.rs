// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Realtime scheduling for audio workers, matching PiPedal's proven setup:
//! SCHED_RR priority 90 for the audio thread and locked memory, so ordinary
//! processes and page faults cannot delay a block. Needs `LimitRTPRIO` and
//! `LimitMEMLOCK` on the service; without them audio still runs, just at
//! normal priority, and the reason is reported.
//! @see docs/audio.md

#[cfg(all(target_os = "linux", feature = "alsa"))]
mod affinity;

#[cfg(all(target_os = "linux", feature = "alsa"))]
pub use affinity::place_render_thread;

mod priority;
pub use priority::{PriorityGuard, PriorityMutex};
#[cfg(all(target_os = "linux", target_env = "gnu", feature = "alsa"))]
mod stacks;
#[cfg(all(target_os = "linux", target_env = "gnu", feature = "alsa"))]
pub use stacks::compact_worker_stacks;

/// Audio thread priority, one above PipeWire's, as PiPedal uses.
pub const AUDIO_PRIORITY: i32 = 90;

/// Call first in a worker's `main`: threads started afterwards (including a
/// native engine's DSP threads) inherit realtime scheduling. Returns a short
/// description for the worker journal.
pub fn enter() -> String {
    imp::enter()
}

/// Call at the start of helper threads (pipes, JSON, logging) so they never
/// compete with audio at realtime priority.
pub fn leave() {
    imp::leave();
}

/// Lowers the calling thread to the idle CPU policy and idle disk class, for
/// preparation work (stem splits, mix renders) that runs beside live audio.
/// It also stays on the last core, because the cores share memory and a cache:
/// work on all of them makes audio blocks take longer at any priority.
/// Child processes started from the thread inherit all three.
pub fn idle() {
    imp::idle();
}

/// Lets a child process use every core, or keeps it on the last one.
pub fn spread(process: u32, every_core: bool) {
    imp::spread(process, every_core);
}

/// Stops a child process where it is, or lets it carry on.
pub fn hold(process: u32, held: bool) {
    imp::hold(process, held);
}

/// Lowers an offline native owner and its future threads within the ordinary
/// CPU scheduler. JUCE loader threads cannot start from the idle CPU policy.
pub fn background_owner() {
    imp::background_owner();
}

/// Milliseconds from the Linux monotonic clock shared across worker processes.
pub fn monotonic_millis() -> Option<u64> {
    imp::monotonic_millis()
}

/// The logical CPU executing the calling render thread at the sampling instant.
#[cfg(all(target_os = "linux", feature = "alsa"))]
pub(crate) fn current_cpu() -> Option<u16> {
    // SAFETY: sched_getcpu takes no pointers and only reads the current CPU number.
    u16::try_from(unsafe { libc::sched_getcpu() }).ok()
}

#[cfg(all(target_os = "linux", feature = "alsa"))]
mod imp {
    pub fn monotonic_millis() -> Option<u64> {
        let mut value = libc::timespec {
            tv_sec: 0,
            tv_nsec: 0,
        };
        // SAFETY: this writable, exclusive timespec is valid for clock_gettime.
        if unsafe { libc::clock_gettime(libc::CLOCK_MONOTONIC, &raw mut value) } != 0 {
            return None;
        }
        u64::try_from(value.tv_sec)
            .ok()?
            .checked_mul(1000)?
            .checked_add(u64::try_from(value.tv_nsec).ok()? / 1_000_000)
    }
    pub fn enter() -> String {
        // SAFETY: plain syscalls on the calling process/thread with valid arguments.
        let locked = unsafe { libc::mlockall(libc::MCL_CURRENT | libc::MCL_FUTURE) } == 0;
        let param = libc::sched_param {
            sched_priority: super::AUDIO_PRIORITY,
        };
        // SAFETY: valid policy and parameter for the current thread.
        let realtime =
            unsafe { libc::pthread_setschedparam(libc::pthread_self(), libc::SCHED_RR, &param) };
        format!(
            "realtime: {}; memory: {}",
            if realtime == 0 {
                format!("SCHED_RR {}", super::AUDIO_PRIORITY)
            } else {
                format!("normal priority (error {realtime}; service needs LimitRTPRIO)")
            },
            if locked {
                "locked"
            } else {
                "not locked (service needs LimitMEMLOCK=infinity)"
            }
        )
    }
    pub fn leave() {
        let param = libc::sched_param { sched_priority: 0 };
        // SAFETY: valid policy and parameter for the current thread.
        unsafe {
            libc::pthread_setschedparam(libc::pthread_self(), libc::SCHED_OTHER, &param);
        }
    }
    pub fn background_owner() {
        // SAFETY: a zero process ID names the caller. Lowering ordinary
        // scheduling priority needs no realtime or administrator privileges.
        unsafe { libc::setpriority(libc::PRIO_PROCESS, 0, 10) };
        idle_io();
    }
    pub fn idle() {
        let param = libc::sched_param { sched_priority: 0 };
        // SAFETY: valid policy and parameter for the current thread.
        unsafe {
            libc::pthread_setschedparam(libc::pthread_self(), libc::SCHED_IDLE, &param);
        }
        idle_io();
        cores(0, false);
    }
    /// Sets the cores of one thread; 0 names the caller.
    fn cores(thread: libc::pid_t, every: bool) {
        // SAFETY: sysconf takes no pointers. The set is a plain bit mask that
        // stays valid for the call, and its size is passed with it.
        unsafe {
            let count = usize::try_from(libc::sysconf(libc::_SC_NPROCESSORS_ONLN))
                .unwrap_or(1)
                .clamp(1, libc::CPU_SETSIZE as usize);
            let mut set: libc::cpu_set_t = std::mem::zeroed();
            for core in if every { 0 } else { count - 1 }..count {
                libc::CPU_SET(core, &mut set);
            }
            libc::sched_setaffinity(thread, size_of::<libc::cpu_set_t>(), &raw const set);
        }
    }
    pub fn spread(process: u32, every_core: bool) {
        // New threads take the cores of the thread that starts them.
        let threads = std::fs::read_dir(format!("/proc/{process}/task"));
        for thread in threads.into_iter().flatten().flatten() {
            if let Some(id) = thread.file_name().to_str().and_then(|id| id.parse().ok()) {
                cores(id, every_core);
            }
        }
    }
    pub fn hold(process: u32, held: bool) {
        let signal = if held { libc::SIGSTOP } else { libc::SIGCONT };
        if let Ok(process) = libc::pid_t::try_from(process)
            && process > 0
        {
            // SAFETY: a plain signal to one process, never to a group.
            unsafe { libc::kill(process, signal) };
        }
    }
    fn idle_io() {
        const IOPRIO_WHO_PROCESS: libc::c_long = 1;
        const IOPRIO_CLASS_IDLE: libc::c_long = 3;
        const IOPRIO_CLASS_SHIFT: libc::c_long = 13;
        // SAFETY: the ioprio call names the calling thread (0) with a valid class.
        unsafe {
            libc::syscall(
                libc::SYS_ioprio_set,
                IOPRIO_WHO_PROCESS,
                0 as libc::c_long,
                IOPRIO_CLASS_IDLE << IOPRIO_CLASS_SHIFT,
            );
        }
    }
}

#[cfg(not(all(target_os = "linux", feature = "alsa")))]
mod imp {
    pub fn enter() -> String {
        "realtime: unavailable on this platform".into()
    }
    pub fn leave() {}
    pub fn idle() {}
    pub fn spread(_: u32, _: bool) {}
    pub fn hold(_: u32, _: bool) {}
    pub fn background_owner() {}
    pub fn monotonic_millis() -> Option<u64> {
        None
    }
}

#[cfg(all(test, target_os = "linux", feature = "alsa"))]
mod tests {
    use super::*;
    use std::{process::Command, time::Duration};

    fn read(process: u32, name: &str) -> String {
        let status = std::fs::read_to_string(format!("/proc/{process}/status")).unwrap();
        let line = status.lines().find(|line| line.starts_with(name)).unwrap();
        line.split_once(':').unwrap().1.trim().to_owned()
    }

    #[test]
    fn preparation_keeps_to_one_core_until_it_may_use_them_all_and_can_be_held() {
        std::thread::spawn(|| {
            idle();
            let mut child = Command::new("sleep").arg("30").spawn().unwrap();
            let id = child.id();
            let alone = read(id, "Cpus_allowed_list");
            assert!(alone.parse::<usize>().is_ok(), "{alone} is not one core");
            spread(id, true);
            let every = read(id, "Cpus_allowed_list");
            assert!(every == alone || every.contains(['-', ',']), "{every}");
            spread(id, false);
            assert_eq!(read(id, "Cpus_allowed_list"), alone);
            for (held, state) in [(true, "T"), (false, "S")] {
                hold(id, held);
                std::thread::sleep(Duration::from_millis(100));
                assert!(read(id, "State").starts_with(state));
            }
            // A held process still ends when the split is cancelled.
            hold(id, true);
            child.kill().unwrap();
            child.wait().unwrap();
        })
        .join()
        .unwrap();
    }
}
