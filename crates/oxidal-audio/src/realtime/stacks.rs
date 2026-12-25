// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Optional glibc stack budget for the dedicated rig process before it
//! creates plugin pools. mlockall otherwise pins even unused stack pages.
use std::{io, mem::MaybeUninit};

unsafe extern "C" {
    fn pthread_getattr_default_np(attr: *mut libc::pthread_attr_t) -> libc::c_int;
    fn pthread_setattr_default_np(attr: *const libc::pthread_attr_t) -> libc::c_int;
}

fn check(code: libc::c_int) -> io::Result<()> {
    if code == 0 {
        Ok(())
    } else {
        Err(io::Error::from_raw_os_error(code))
    }
}

fn defaults(change: bool) -> io::Result<usize> {
    let mut attr = MaybeUninit::uninit();
    // SAFETY: glibc initializes the attributes on success. Use only that
    // initialized copy, preserving its guard size and scheduling settings.
    check(unsafe { pthread_getattr_default_np(attr.as_mut_ptr()) })?;
    // SAFETY: the checked call above initialized attr.
    let mut attr = unsafe { attr.assume_init() };
    let mut bytes = 0;
    // SAFETY: the output is live and writable and the attributes remain
    // initialized until the single destroy below, including on error.
    let mut result = unsafe { libc::pthread_attr_getstacksize(&attr, &mut bytes) };
    const LIMIT: usize = 2 * 1024 * 1024;
    if result == 0 && change && bytes > LIMIT {
        // SAFETY: only this copy changes. glibc validates the size and
        // copies the defaults for future threads without retaining attr.
        result = unsafe { libc::pthread_attr_setstacksize(&mut attr, LIMIT) };
        if result == 0 {
            // SAFETY: attr remains valid for the duration of this call.
            result = unsafe { pthread_setattr_default_np(&attr) };
        }
    }
    // SAFETY: attr was initialized once and is no longer needed.
    let cleanup = unsafe { libc::pthread_attr_destroy(&mut attr) };
    check(result)?;
    check(cleanup)?;
    Ok(bytes)
}

/// Call only at dedicated rig worker startup. Existing stacks and threads
/// requesting explicit stack sizes keep their own limits.
pub fn compact_worker_stacks() -> io::Result<(usize, usize)> {
    let before = defaults(true)?;
    let after = defaults(false)?;
    if after != before.min(2 * 1024 * 1024) {
        return Err(io::Error::other("Worker stack size did not take effect"));
    }
    Ok((before, after))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn compact_stacks_only_in_child() {
        const CHILD: &str = "OXIDAL_STACK_TEST_CHILD";
        if std::env::var_os(CHILD).is_some() {
            let (_, after) = compact_worker_stacks().unwrap();
            assert!(after <= 2 * 1024 * 1024);
            assert_eq!(compact_worker_stacks().unwrap(), (after, after));
            return;
        }
        let original = defaults(false).unwrap();
        let result = std::process::Command::new(std::env::current_exe().unwrap())
            .arg("compact_stacks_only_in_child")
            .env(CHILD, "1")
            .status()
            .unwrap();
        assert!(result.success());
        assert_eq!(original, defaults(false).unwrap());
    }
}
