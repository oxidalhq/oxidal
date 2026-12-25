// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Optional placement of the live audio and bank threads before playback.
//! @see docs/gapless-audio.md

use std::io;

fn allowed() -> io::Result<libc::cpu_set_t> {
    let mut set = std::mem::MaybeUninit::<libc::cpu_set_t>::zeroed();
    // SAFETY: PID 0 selects only this thread. The buffer spans a full cpu_set_t.
    if unsafe { libc::sched_getaffinity(0, size_of::<libc::cpu_set_t>(), set.as_mut_ptr()) } != 0 {
        return Err(io::Error::last_os_error());
    }
    // SAFETY: The complete buffer was zeroed before the successful call.
    Ok(unsafe { set.assume_init() })
}

fn place(cpu: u16) -> io::Result<()> {
    let cpu = usize::from(cpu);
    let mut set = allowed()?;
    // SAFETY: CPU_ISSET is reached only for an index inside this mask.
    if cpu >= libc::CPU_SETSIZE as usize || !unsafe { libc::CPU_ISSET(cpu, &set) } {
        return Err(io::Error::other("CPU outside the inherited affinity mask"));
    }
    // SAFETY: Only narrow the calling thread's mask to the checked CPU.
    let result = unsafe {
        libc::CPU_ZERO(&mut set);
        libc::CPU_SET(cpu, &mut set);
        libc::sched_setaffinity(0, size_of_val(&set), &set)
    };
    if result == 0 {
        Ok(())
    } else {
        Err(io::Error::last_os_error())
    }
}

/// A stale choice on different hardware must never prevent playback.
/// Call once on a dedicated thread before the stream starts.
pub fn place_render_thread(cpu: u16) {
    let current = std::thread::current();
    let name = current.name().unwrap_or("audio");
    match place(cpu) {
        Ok(()) => eprintln!("Rig thread {name} on CPU {cpu}"),
        Err(error) => {
            eprintln!("Rig thread {name} kept system placement. CPU {cpu} unavailable ({error})")
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn render_placement_only_narrows_the_child_mask() {
        let parent = allowed().unwrap();
        let cpu = super::super::current_cpu().unwrap();
        std::thread::spawn(move || {
            assert!(place(u16::MAX).is_err());
            place(cpu).unwrap();
            assert_eq!(super::super::current_cpu(), Some(cpu));
            // SAFETY: Count the bits in a mask returned by the kernel.
            assert_eq!(unsafe { libc::CPU_COUNT(&allowed().unwrap()) }, 1);
            assert!(place(cpu ^ 1).is_err());
        })
        .join()
        .unwrap();
        // SAFETY: Both masks are initialized by successful calls.
        assert!(unsafe { libc::CPU_EQUAL(&parent, &allowed().unwrap()) });
    }
}
