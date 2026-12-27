// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.
// SPDX-FileCopyrightText: 2026 PiPedal contributors (original MIT adapter)

//! Oxidal Pitch uses interleaved port numbers and a latency output that
//! predate the common LV2 adapter. Keep that ABI for existing sessions.
//! @see docs/native-pitch.md
#![allow(unsafe_code)]
use oxidal_pitch_core::{Pitch, Window};
use std::ffi::{CStr, c_char, c_void};

#[repr(C)]
struct Descriptor {
    uri: *const c_char,
    instantiate: unsafe extern "C" fn(
        *const Descriptor,
        f64,
        *const c_char,
        *const *const c_void,
    ) -> *mut Instance,
    connect: unsafe extern "C" fn(*mut Instance, u32, *mut f32),
    activate: unsafe extern "C" fn(*mut Instance),
    run: unsafe extern "C" fn(*mut Instance, u32),
    deactivate: unsafe extern "C" fn(*mut Instance),
    cleanup: unsafe extern "C" fn(*mut Instance),
    extension: extern "C" fn(*const c_char) -> *const c_void,
}
// SAFETY: Descriptors contain only immutable static strings and function addresses.
unsafe impl Sync for Descriptor {}
impl Descriptor {
    const fn new(uri: &'static CStr) -> Self {
        Self {
            uri: uri.as_ptr(),
            instantiate,
            connect,
            activate,
            run,
            deactivate,
            cleanup,
            extension,
        }
    }
}
static MONO: Descriptor = Descriptor::new(c"urn:oxidal:plugin:pitch#mono");
static STEREO: Descriptor = Descriptor::new(c"urn:oxidal:plugin:pitch#stereo");

#[unsafe(no_mangle)]
extern "C" fn lv2_descriptor(index: u32) -> *const Descriptor {
    match index {
        0 => &MONO,
        1 => &STEREO,
        _ => std::ptr::null(),
    }
}
struct Instance {
    rate: f64,
    stereo: bool,
    active: bool,
    ports: [*mut f32; 12],
    values: [f32; 12],
    pitch: Pitch,
}
unsafe extern "C" fn instantiate(
    d: *const Descriptor,
    rate: f64,
    _: *const c_char,
    _: *const *const c_void,
) -> *mut Instance {
    if !(44100.0..=192000.0).contains(&rate) {
        return std::ptr::null_mut();
    }
    Box::into_raw(Box::new(Instance {
        rate,
        stereo: std::ptr::eq(d, &STEREO),
        active: false,
        ports: [std::ptr::null_mut(); 12],
        values: [0., 0., 1., 20000., 1., 0., 0., 0., 0., 0., 0., 1.],
        pitch: Pitch::new(rate),
    }))
}
// SAFETY: LV2 supplies the original live handle exclusively to each callback.
unsafe extern "C" fn connect(handle: *mut Instance, index: u32, data: *mut f32) {
    let s = unsafe { &mut *handle };
    let port = if !s.stereo && index == 9 {
        11
    } else {
        index as usize
    };
    if let Some(p) = s.ports.get_mut(port) {
        *p = data;
    }
}
unsafe extern "C" fn activate(handle: *mut Instance) {
    let s = unsafe { &mut *handle };
    s.pitch = Pitch::new(s.rate);
    s.active = true;
}
unsafe extern "C" fn deactivate(handle: *mut Instance) {
    unsafe {
        (*handle).active = false;
    }
}
unsafe extern "C" fn cleanup(handle: *mut Instance) {
    // SAFETY: LV2 calls cleanup once per successful instantiation.
    unsafe { drop(Box::from_raw(handle)) }
}
extern "C" fn extension(_: *const c_char) -> *const c_void {
    std::ptr::null()
}

unsafe extern "C" fn run(handle: *mut Instance, n: u32) {
    let s = unsafe { &mut *handle };
    // SAFETY: each connected control points to one float for this run.
    for (i, min, max) in [
        (0, 0., 1.),
        (1, -24., 24.),
        (2, 0., 1.),
        (3, 1000., 20000.),
        (4, 0., 3.),
        (6, 0., 2.),
        (11, 0., 1.),
    ] {
        let p = s.ports[i];
        if !p.is_null() {
            let v = unsafe { *p };
            if v.is_finite() {
                s.values[i] = v.clamp(min, max);
            }
        }
    }
    let v = s.values;
    let enabled = s.active && v[0] >= 0.5;
    let window = match v[4].round() as u8 {
        0 => Window::Ms20,
        1 => Window::Ms30,
        2 => Window::Ms40,
        _ => Window::Ms60,
    };
    if !s.ports[5].is_null() {
        unsafe {
            *s.ports[5] = if enabled {
                window.latency(s.rate) as f32
            } else {
                0.
            }
        }
    }
    let interval = if v[2] >= 0.5 { v[1].round() } else { v[1] };
    s.pitch.configure(enabled, interval, window, v[11], v[3]);
    let mode = v[6].round() as u8;
    for frame in 0..n as usize {
        // SAFETY: LV2 audio buffers hold n floats. Read both channels before
        // writing either one, including when the host connects in place.
        let read = |p: *mut f32| {
            if p.is_null() {
                return 0.;
            }
            let x = unsafe { *p.add(frame) };
            if x.is_finite() { x } else { 0. }
        };
        let left = read(s.ports[7]);
        let right = if s.stereo { read(s.ports[9]) } else { left };
        let input = match mode {
            1 => [left; 2],
            2 => [right; 2],
            _ => [left, right],
        };
        let [l, r] = if s.active {
            s.pitch.frame(input)
        } else {
            [0.; 2]
        };
        if !s.ports[8].is_null() {
            unsafe {
                *s.ports[8].add(frame) = l;
            }
        }
        if s.stereo && !s.ports[10].is_null() {
            unsafe {
                *s.ports[10].add(frame) = r;
            }
        }
    }
    s.pitch.finish_block();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn published_ports_still_match_the_original_bundle() {
        fn declarations(s: &str) -> Vec<&str> {
            s.lines()
                .map(str::trim)
                .filter(|line| !line.starts_with('#') && !line.starts_with("rdfs:comment"))
                .collect()
        }
        for (published, original) in [
            (
                include_str!("../lv2/manifest.ttl"),
                include_str!("../../../native/pitch/manifest.ttl"),
            ),
            (
                include_str!("../lv2/pitch.ttl"),
                include_str!("../../../native/pitch/pitch.ttl"),
            ),
        ] {
            assert_eq!(declarations(published), declarations(original));
        }
    }

    #[test]
    fn legacy_mix_defaults_to_fully_wet_on_both_descriptors() {
        fn render(stereo: bool, mix: Option<f32>) -> Vec<f32> {
            let mut left: Vec<_> = (0..8192).map(|i| (i as f32 * 0.03).sin()).collect();
            let mut right: Vec<_> = left.iter().map(|x| -*x).collect();
            let mut enabled = 1.;
            let mut steps = -1.;
            let mut latency = -1.;
            let mut mix = mix;
            // SAFETY: Keep all controls and both in-place buffers alive until cleanup.
            unsafe {
                let d = &*lv2_descriptor(u32::from(stereo));
                let h = (d.instantiate)(d, 48000., std::ptr::null(), std::ptr::null());
                assert!(!h.is_null());
                (d.connect)(h, 0, &mut enabled);
                (d.connect)(h, 1, &mut steps);
                (d.connect)(h, 5, &mut latency);
                if let Some(value) = &mut mix {
                    (d.connect)(h, if stereo { 11 } else { 9 }, value);
                }
                (d.connect)(h, 7, left.as_mut_ptr());
                (d.connect)(h, 8, left.as_mut_ptr());
                if stereo {
                    (d.connect)(h, 9, right.as_mut_ptr());
                    (d.connect)(h, 10, right.as_mut_ptr());
                }
                (d.activate)(h);
                (d.run)(h, left.len() as u32);
                (d.deactivate)(h);
                (d.cleanup)(h);
            }
            assert_eq!(latency, 768.);
            if stereo {
                assert!(left.iter().zip(right).all(|(&l, r)| l == -r));
            }
            left
        }
        for stereo in [false, true] {
            let legacy = render(stereo, None);
            assert_eq!(legacy, render(stereo, Some(1.)));
            assert_ne!(legacy, render(stereo, Some(0.375)));
        }
    }
}
