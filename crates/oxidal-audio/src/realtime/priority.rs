// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! A control thread can be descheduled while holding a lock needed by audio.
//! Let Linux lend it the waiting thread's priority until it releases the lock.
//! The Rust mutex still owns the data and works unchanged without PI support.

use std::sync::{Mutex, MutexGuard};

#[derive(Debug)]
pub struct PriorityMutex<T> {
    data: Mutex<T>,
    #[cfg(all(target_os = "linux", feature = "alsa"))]
    priority: Option<linux::Inheritance>,
}

#[must_use = "dropping the guard immediately releases the lock"]
#[derive(Debug)]
pub struct PriorityGuard<'a, T> {
    // Drop in this order so the next waiter always sees an unlocked Rust mutex.
    data: MutexGuard<'a, T>,
    #[cfg(all(target_os = "linux", feature = "alsa"))]
    _priority: Option<linux::Held<'a>>,
}

impl<T> PriorityMutex<T> {
    pub fn new(data: T) -> Self {
        Self {
            data: Mutex::new(data),
            #[cfg(all(target_os = "linux", feature = "alsa"))]
            priority: linux::Inheritance::new()
                .map_err(|code| {
                    eprintln!("Audio priority inheritance unavailable (error {code})");
                })
                .ok(),
        }
    }

    pub fn lock(&self) -> PriorityGuard<'_, T> {
        #[cfg(all(target_os = "linux", feature = "alsa"))]
        let priority = self.priority.as_ref().map(linux::Inheritance::lock);
        PriorityGuard {
            data: self.data.lock().unwrap_or_else(|e| e.into_inner()),
            #[cfg(all(target_os = "linux", feature = "alsa"))]
            _priority: priority,
        }
    }

    pub fn into_inner(self) -> T {
        self.data.into_inner().unwrap_or_else(|e| e.into_inner())
    }
}

impl<T> std::ops::Deref for PriorityGuard<'_, T> {
    type Target = T;
    fn deref(&self) -> &T {
        &self.data
    }
}

impl<T> std::ops::DerefMut for PriorityGuard<'_, T> {
    fn deref_mut(&mut self) -> &mut T {
        &mut self.data
    }
}

#[cfg(all(target_os = "linux", feature = "alsa"))]
mod linux {
    use std::{
        cell::UnsafeCell,
        mem::{ManuallyDrop, MaybeUninit},
    };

    #[derive(Debug)]
    pub(super) struct Inheritance(
        ManuallyDrop<Box<UnsafeCell<MaybeUninit<libc::pthread_mutex_t>>>>,
    );

    // SAFETY: pthreads synchronizes all concurrent access to the opaque mutex.
    // The storage stays at its initialization address for its entire lifetime.
    unsafe impl Sync for Inheritance {}

    #[derive(Debug)]
    pub(super) struct Held<'a>(&'a Inheritance, std::marker::PhantomData<*mut ()>);

    impl Inheritance {
        pub(super) fn new() -> Result<Self, i32> {
            let mut attr = MaybeUninit::uninit();
            let raw = Box::new(UnsafeCell::new(
                MaybeUninit::<libc::pthread_mutex_t>::uninit(),
            ));
            // SAFETY: initialize each object once in its final storage. Only use
            // initialized attributes and destroy them also on protocol failure.
            unsafe {
                let attr = attr.as_mut_ptr();
                let rc = libc::pthread_mutexattr_init(attr);
                if rc != 0 {
                    return Err(rc);
                }
                let mut rc = libc::pthread_mutexattr_settype(attr, libc::PTHREAD_MUTEX_NORMAL);
                if rc == 0 {
                    rc = libc::pthread_mutexattr_setprotocol(attr, libc::PTHREAD_PRIO_INHERIT);
                }
                if rc == 0 {
                    rc = libc::pthread_mutex_init(raw.get().cast(), attr);
                }
                libc::pthread_mutexattr_destroy(attr);
                if rc == 0 {
                    Ok(Self(ManuallyDrop::new(raw)))
                } else {
                    Err(rc)
                }
            }
        }

        pub(super) fn lock(&self) -> Held<'_> {
            // SAFETY: initialized at construction. The borrow prevents destruction.
            let rc = unsafe { libc::pthread_mutex_lock(self.0.get().cast()) };
            assert_eq!(rc, 0, "audio priority lock failed");
            Held(self, std::marker::PhantomData)
        }
    }

    impl Drop for Held<'_> {
        fn drop(&mut self) {
            // SAFETY: Held is created only on success and cannot move to another thread.
            let rc = unsafe { libc::pthread_mutex_unlock(self.0.0.get().cast()) };
            debug_assert_eq!(rc, 0);
        }
    }

    impl Drop for Inheritance {
        fn drop(&mut self) {
            // SAFETY: exclusive access rules out waiters. A forgotten guard can
            // leave a mutex locked, in which case it must not be destroyed.
            unsafe {
                let raw = self.0.get().cast();
                if libc::pthread_mutex_trylock(raw) == 0 {
                    libc::pthread_mutex_unlock(raw);
                    if libc::pthread_mutex_destroy(raw) == 0 {
                        ManuallyDrop::drop(&mut self.0);
                    }
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn contending_render_and_owner_release_the_lock_before_reuse() {
        let shared = PriorityMutex::new(0usize);
        #[cfg(all(target_os = "linux", feature = "alsa"))]
        assert!(shared.priority.is_some());
        std::thread::scope(|scope| {
            for _ in 0..2 {
                scope.spawn(|| {
                    for _ in 0..10_000 {
                        *shared.lock() += 1;
                    }
                });
            }
        });
        assert_eq!(shared.into_inner(), 20_000);
    }
}
