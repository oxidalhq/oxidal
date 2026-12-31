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
    ports: [*mut f32; 14],
    values: [f32; 14],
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
        ports: [std::ptr::null_mut(); 14],
        values: [0., 0., 1., 20000., 1., 0., 0., 0., 0., 0., 0., 1., 0., 0.],
        pitch: Pitch::new(rate),
    }))
}
// SAFETY: LV2 supplies the original live handle exclusively to each callback.
unsafe extern "C" fn connect(handle: *mut Instance, index: u32, data: *mut f32) {
    let s = unsafe { &mut *handle };
    // Mono has no right channel, so its later controls sit two ports earlier.
    let port = if !s.stereo && index >= 9 {
        index as usize + 2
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
        (4, 0., 4.),
        (6, 0., 2.),
        (11, 0., 1.),
        (12, 0., 1.),
        (13, 0., 2000.),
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
        3 => Window::Ms60,
        _ => Window::Smooth,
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
    s.pitch.voice(v[12], v[13] * 0.001);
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
    fn every_original_port_is_still_published() {
        // Buffer gained a choice at the end. Compare it without its maximum.
        fn ports(s: &str) -> Vec<String> {
            s.lines()
                .map(str::trim)
                .filter(|line| line.starts_with("[ a lv2:"))
                .map(|line| {
                    let line = line.trim_end_matches([',', '.', ' ']);
                    match line.split_once("lv2:symbol \"window\"") {
                        Some((start, _)) => start.to_owned() + "window",
                        None => line.to_owned(),
                    }
                })
                .collect()
        }
        let original = ports(include_str!("../../../native/pitch/pitch.ttl"));
        let published = ports(include_str!("../lv2/pitch.ttl"));
        assert_eq!(original.len(), 10 + 12);
        // Each variant keeps its ports in order and adds two after them.
        assert_eq!(published[..10], original[..10]);
        assert_eq!(published[12..24], original[10..]);
        assert_eq!(published.len(), 26);
        for (label, value) in [("20", 0), ("30", 1), ("40", 2), ("60", 3)] {
            let choice = format!(
                "rdfs:label \"{label} ms\" ; <http://www.w3.org/1999/02/22-rdf-syntax-ns#value> {value} ]"
            );
            assert_eq!(include_str!("../lv2/pitch.ttl").matches(&choice).count(), 2);
        }
        let uris = |s: &str| -> Vec<String> {
            s.lines()
                .filter(|l| l.starts_with("<urn:"))
                .map(|l| l.split('>').next().unwrap().to_owned())
                .collect()
        };
        assert_eq!(
            uris(include_str!("../lv2/manifest.ttl")),
            uris(include_str!("../../../native/pitch/manifest.ttl"))
        );
    }

    /// Runs one descriptor over a short phrase with some controls connected.
    fn render(stereo: bool, controls: &[(u32, f32)]) -> (Vec<f32>, f32) {
        let mut left: Vec<_> = (0..16384)
            .map(|i| (i as f32 * 0.03).sin() * 0.3 + (i as f32 * 0.9).sin() * 0.1)
            .collect();
        let mut right = left.clone();
        let mut values: Vec<_> = controls.to_vec();
        let mut latency = -1.;
        // SAFETY: Keep all controls and both in-place buffers alive until cleanup.
        unsafe {
            let d = &*lv2_descriptor(u32::from(stereo));
            let h = (d.instantiate)(d, 48000., std::ptr::null(), std::ptr::null());
            for (index, value) in &mut values {
                (d.connect)(h, *index, value);
            }
            (d.connect)(h, 5, &mut latency);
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
        if stereo {
            assert!(left == right);
        }
        (left, latency)
    }

    #[test]
    fn new_controls_reach_the_same_ports_on_both_descriptors() {
        let shift = [(0, 1.), (1, -12.)];
        let with = |more: &[(u32, f32)]| [&shift[..], more].concat();
        for (stereo, keep_tone, glide) in [(false, 10, 11), (true, 12, 13)] {
            let (plain, latency) = render(stereo, &shift);
            assert_eq!(latency, 768.);
            // A host that connects them at rest hears the same samples.
            assert!(render(stereo, &with(&[(keep_tone, 0.), (glide, 0.)])).0 == plain);
            assert!(render(stereo, &with(&[(keep_tone, 1.)])).0 != plain);
            // Turning on starts at the chosen interval, without a slide.
            assert!(render(stereo, &with(&[(glide, 500.)])).0 == plain);
            let (smooth, latency) = render(stereo, &with(&[(4, 4.)]));
            assert_eq!(latency, 240.);
            assert!(smooth != plain);
        }
        assert!(
            render(false, &with(&[(10, 0.7), (4, 4.)]))
                == render(true, &with(&[(12, 0.7), (4, 4.)]))
        );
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
