// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

use std::{
    ffi::{CStr, CString, c_char, c_void},
    marker::PhantomData,
    ptr::NonNull,
    rc::Rc,
    sync::{
        Arc,
        atomic::{AtomicU64, Ordering},
    },
};

#[derive(Debug)]
pub struct NativeError(pub String);
impl std::fmt::Display for NativeError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}
impl std::error::Error for NativeError {}
use crate::protocol::BlockLoad;
type Result<T> = std::result::Result<T, NativeError>;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(u32)]
pub enum SceneParameter {
    Enabled,
    InputGain,
    OutputGain,
    Mix,
}

impl SceneParameter {
    pub fn display(self, value: f32) -> String {
        match self {
            Self::Enabled => if value == 1.0 { "On" } else { "Off" }.into(),
            Self::InputGain | Self::OutputGain => db_display((f64::from(value) - 0.5) * 48.0),
            Self::Mix => format!("{:.1}%", value * 100.0),
        }
    }
}

#[derive(Debug)]
pub struct SceneEdit<'a> {
    pub block: &'a str,
    pub parameter: SceneParameter,
    pub value: f32,
}

/// Extra warm state admitted for one graph before its render owner starts PCM.
#[derive(Debug, Clone, Copy)]
pub struct ScenePreparation {
    /// Fade length in 48 kHz base frames. The adapter scales by its chain factor.
    pub base_fade_frames: u32,
    pub byte_budget: usize,
}

#[derive(Debug, serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SceneBypassCandidate {
    pub block: String,
    pub value: bool,
}

#[repr(C)]
struct SceneRow {
    handle: *mut c_void,
    block: *const c_char,
    control: SceneParameter,
    value: f32,
}

unsafe extern "C" {
    fn oxidal_t3k_scene_candidates(
        engine: *mut c_void,
        out: *mut c_char,
        capacity: usize,
        written: *mut usize,
    ) -> i32;
    fn oxidal_t3k_scene_transitioning(engine: *mut c_void, result: *mut bool) -> i32;
    fn oxidal_t3k_scene_batch(
        rows: *const SceneRow,
        count: usize,
        fade: u32,
        prepare: bool,
        bytes: *mut usize,
    ) -> i32;
    fn oxidal_t3k_split_scene5(
        engine: *mut c_void,
        amp: *const c_char,
        cab: *const c_char,
        out: *mut c_char,
        capacity: usize,
        written: *mut usize,
    ) -> i32;

    fn oxidal_t3k_configure_a2(prefer_a76: bool) -> i32;
    fn oxidal_t3k_rig_multicore(engine: *mut c_void, enabled: bool) -> i32;
    fn oxidal_t3k_defaults(engine: *mut c_void, size: f64, multi_core: bool) -> i32;
    fn oxidal_t3k_utility(
        engine: *mut c_void,
        action: u32,
        out: *mut c_char,
        capacity: usize,
        written: *mut usize,
    ) -> i32;
    fn oxidal_t3k_eq(
        engine: *mut c_void,
        id: *const c_char,
        kind: i32,
        index: i32,
        value: i32,
        band: *const c_char,
    ) -> i32;

    fn oxidal_t3k_stage_submit(
        engine: *mut c_void,
        token: u64,
        command: u32,
        request: *const c_char,
        length: u32,
    ) -> i32;
    fn oxidal_t3k_stage_read(
        engine: *mut c_void,
        token: u64,
        output: *mut c_char,
        capacity: u32,
        written: *mut u32,
    ) -> i32;

    fn oxidal_t3k_prepare_model(
        engine: *mut c_void,
        target: *const c_char,
        path: *const c_char,
        metadata: *const c_char,
    ) -> i32;
    fn oxidal_t3k_preparation(
        engine: *mut c_void,
        action: i32,
        out: *mut c_char,
        capacity: usize,
        written: *mut usize,
    ) -> i32;
    fn oxidal_t3k_prepare_collection(
        engine: *mut c_void,
        target: *const c_char,
        metadata: *const c_char,
        files: *const c_char,
    ) -> i32;
    fn oxidal_t3k_select_local(engine: *mut c_void, target: *const c_char, model: i32) -> i32;
    fn oxidal_t3k_block_levels(
        engine: *mut c_void,
        id: *const c_char,
        left: *mut f32,
        right: *mut f32,
    ) -> i32;
    fn oxidal_t3k_spectrum(
        engine: *mut c_void,
        id: *const c_char,
        mode: i32,
        out: *mut c_char,
        capacity: usize,
        written: *mut usize,
    ) -> i32;
    fn oxidal_t3k_refresh_metadata(
        engine: *mut c_void,
        target: *const c_char,
        metadata: *const c_char,
    ) -> i32;
    fn oxidal_t3k_structure(engine: *mut c_void, request: *const c_char) -> i32;
    fn oxidal_t3k_copy_block(engine: *mut c_void, id: *const c_char) -> i32;
    fn oxidal_t3k_remove_block(engine: *mut c_void, id: *const c_char) -> i32;
    fn oxidal_t3k_input_mode(engine: *mut c_void, mode: i32) -> i32;
    fn oxidal_t3k_chain(
        engine: *mut c_void,
        out: *mut c_char,
        capacity: usize,
        written: *mut usize,
    ) -> i32;
    fn oxidal_t3k_split(
        engine: *mut c_void,
        amp: *const c_char,
        cab: *const c_char,
        confirm: bool,
        pitch: bool,
        out: *mut c_char,
        capacity: usize,
        written: *mut usize,
    ) -> i32;
    fn oxidal_t3k_split_state(
        engine: *mut c_void,
        stage: i32,
        out: *mut u8,
        capacity: usize,
        written: *mut usize,
    ) -> i32;

    fn oxidal_t3k_reset_empty(engine: *mut c_void) -> i32;
    fn oxidal_t3k_restore_slot(
        engine: *mut c_void,
        target: *const c_char,
        lane: i32,
        index: i32,
    ) -> i32;
    fn oxidal_t3k_load_preset(engine: *mut c_void, bytes: *const u8, length: usize) -> i32;
    fn oxidal_t3k_save_preset(
        engine: *mut c_void,
        name: *const c_char,
        out: *mut u8,
        capacity: usize,
        written: *mut usize,
    ) -> i32;
    fn oxidal_t3k_error() -> *const c_char;
    fn oxidal_t3k_engine_info(out: *mut c_char, capacity: usize, written: *mut usize) -> i32;
    fn oxidal_t3k_create(rate: f64, frames: i32, result: *mut *mut c_void) -> i32;
    fn oxidal_t3k_create_stage(rate: f64, frames: i32, role: i32, result: *mut *mut c_void) -> i32;
    fn oxidal_t3k_destroy(engine: *mut c_void) -> i32;
    fn oxidal_t3k_latency_samples(engine: *mut c_void, samples: *mut u32) -> i32;
    fn oxidal_t3k_prepare_stream(engine: *mut c_void, ready: *mut u32) -> i32;
    fn oxidal_t3k_catalog(
        engine: *mut c_void,
        out: *mut c_char,
        capacity: usize,
        written: *mut usize,
    ) -> i32;
    fn oxidal_t3k_create_scene_stage(
        rate: f64,
        frames: i32,
        role: i32,
        result: *mut *mut c_void,
    ) -> i32;
    fn oxidal_t3k_runtime(
        engine: *mut c_void,
        out: *mut c_char,
        capacity: usize,
        written: *mut usize,
    ) -> i32;
    fn oxidal_t3k_block_controls(
        engine: *mut c_void,
        out: *mut c_char,
        capacity: usize,
        written: *mut usize,
    ) -> i32;
    fn oxidal_t3k_set_block(
        engine: *mut c_void,
        id: *const c_char,
        parameter: *const c_char,
        value: f32,
    ) -> i32;
    fn oxidal_t3k_set(engine: *mut c_void, id: *const c_char, normalized: f32) -> i32;
    fn oxidal_t3k_process(
        engine: *mut c_void,
        left: *mut f32,
        right: *mut f32,
        frames: usize,
    ) -> i32;
    fn oxidal_t3k_bind_audio_thread(engine: *mut c_void) -> i32;
    fn oxidal_t3k_unbind_audio_thread(engine: *mut c_void) -> i32;
    fn oxidal_t3k_capture(
        engine: *mut c_void,
        out: *mut u8,
        capacity: usize,
        written: *mut usize,
    ) -> i32;
    fn oxidal_t3k_restore(engine: *mut c_void, bytes: *const u8, length: usize) -> i32;
    fn oxidal_t3k_pump(engine: *mut c_void) -> i32;
    fn oxidal_t3k_load_model(
        engine: *mut c_void,
        path: *const c_char,
        out: *mut c_char,
        capacity: usize,
        written: *mut usize,
    ) -> i32;
}
// Read defaults on the owner, before constructing models. The factory is
// fixed for this worker's lifetime, including subsequent scene preparations.
fn configured_defaults() -> Result<crate::preferences::Settings> {
    let defaults = match std::env::var_os("OXIDAL_PRESET_DIR") {
        Some(root) => {
            crate::preferences::read(std::path::Path::new(&root))
                .map_err(NativeError)?
                .settings
        }
        None => crate::preferences::Settings::default(),
    };
    // SAFETY: a scalar passed to the adapter's one-time factory selection.
    checked(unsafe { oxidal_t3k_configure_a2(defaults.cortex_a76_full) })?;
    Ok(defaults)
}

/// Which engine runs A2 captures and which TONE3000 release the adapter was
/// built from. Loads no model; safe before any engine exists.
///
/// `a2Engine` is `"nam-a2-engine"` for the fast engine and `"core"` for
/// NeuralAmpModelerCore's own (a development comparison, or a broken build).
pub fn engine_info() -> Result<serde_json::Value> {
    configured_defaults()?;
    let mut buffer = vec![0u8; 4096];
    let mut written = 0;
    // SAFETY: the buffer outlives the call and its capacity is passed exactly.
    checked(unsafe {
        oxidal_t3k_engine_info(buffer.as_mut_ptr().cast(), buffer.len(), &mut written)
    })?;
    if written > buffer.len() {
        return Err(NativeError("invalid native JSON length".into()));
    }
    serde_json::from_slice(&buffer[..written]).map_err(|e| NativeError(e.to_string()))
}

/// Lane words in control labels. Left and right keep the wording saved
/// MIDI mappings and scenes already show; shared lanes get plain names.
fn lane_label(lane: &str) -> &str {
    match lane {
        "head" => "before the split",
        "tail" => "after the merge",
        other => other,
    }
}

fn checked(code: i32) -> Result<()> {
    if code == 0 {
        return Ok(());
    }
    // SAFETY: bridge returns its NUL-terminated thread-local error until the next call.
    Err(NativeError(
        unsafe { CStr::from_ptr(oxidal_t3k_error()) }
            .to_string_lossy()
            .into_owned(),
    ))
}
fn string(value: &str) -> Result<CString> {
    CString::new(value).map_err(|_| NativeError("interior NUL".into()))
}

pub use oxidal_audio::structure::InputMode;

/// Opaque state captured by this backend or read from a verified local checkpoint.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct State(pub(crate) Vec<u8>);
impl State {
    pub fn byte_len(&self) -> usize {
        self.0.len()
    }
}

/// Derived native instance states, preserving source assets and allocation of global controls.
/// Use `prepare` to allocate the matching DSP roles; restoring each as a whole
/// preset would apply the output DC blocker twice. Full parity remains scope-limited.
#[derive(Clone, Debug)]
pub struct SplitStages {
    pub amp: State,
    pub cab: State,
    pub pitch: serde_json::Value,
    scene5: bool,
}

impl SplitStages {
    /// Prepare each role at the host rate. Legacy splits require 48 kHz.
    pub fn prepare(&self, rate: f64, frames: usize) -> Result<(Engine, Engine)> {
        self.prepare_at_factor(rate, frames, 1)
    }

    /// A scene5 pair owns independent host-facing boundaries, even with
    /// another graph node routed between the two native stages.
    pub fn prepare_at_factor(
        &self,
        rate: f64,
        frames: usize,
        factor: u8,
    ) -> Result<(Engine, Engine)> {
        let choice = match factor {
            1 | 2 => 0.0,
            4 => 0.5,
            8 => 1.0,
            _ => return Err(NativeError("Invalid partition oversampling factor".into())),
        };
        if !self.scene5 && factor != 1 {
            return Err(NativeError("Oversampled partitions require scene5".into()));
        }
        let prepare = |role, state| -> Result<Engine> {
            let mut engine = Engine::with_stage_role(rate, frames, role, self.scene5)?;
            engine.restore(state)?;
            if factor > 1 {
                engine.set_normalized("osFactor", choice)?;
                engine.set_normalized("osEnabled", 1.0)?;
            }
            if self.scene5 {
                engine.prepare_stream()?;
            } else {
                engine.wait_ready()?;
            }
            Ok(engine)
        };
        Ok((
            prepare(ProcessingRole::Amp, &self.amp)?,
            prepare(ProcessingRole::Cab, &self.cab)?,
        ))
    }
}

/// Host processing role, intentionally independent of exported native state.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(i32)]
pub enum ProcessingRole {
    WholePreset = 0,
    Amp = 1,
    Cab = 2,
}

/// Single-owner offline processor. !Send/!Sync keeps JUCE calls and destruction on its owner thread.
/// Multiple handles may coexist on that process owner. Construction and transfer on
/// another thread are rejected. This is not a real-time-safe or live ALSA interface.
pub struct Engine {
    ptr: NonNull<c_void>,
    frames: usize,
    rate: f64,
    role: ProcessingRole,
    owner: PhantomData<Rc<()>>,
    json_buffer: Vec<u8>,
    /// Blocks the audio thread has rendered through this engine's port.
    renders: Arc<AtomicU64>,
    /// Set only on a second handle that edits an engine while it plays.
    live: Option<Live>,
}
/// Runs work while the audio thread is kept out of the rig.
pub type KeepAudioOut = Rc<dyn Fn(&mut dyn FnMut())>;
/// How an editing handle follows the engine it shares with the audio thread.
struct Live {
    seen: u64,
    since: std::time::Instant,
    keep_out: KeepAudioOut,
}
/// After this long without a rendered block, nothing is playing the engine:
/// the stream has stopped, or its path is asleep or bypassed.
const NOT_PLAYING: std::time::Duration = std::time::Duration::from_millis(50);
/// Render-only access for one realtime audio thread. The bridge admits only
/// `process` from the thread that binds it; every other call stays on the
/// owner. This matches the plugin-host contract the TONE3000 processor is built
/// for: chain edits hold `chainMutex` briefly, parameters are atomic.
#[derive(Debug)]
pub struct AudioPort {
    ptr: NonNull<c_void>,
    frames: usize,
    bound: bool,
    renders: Arc<AtomicU64>,
}
// SAFETY: the port renders only, from the single thread it binds; the bridge
// rejects any other caller. `Engine::audio_port` requires the owner to stop that
// thread before the engine is dropped.
unsafe impl Send for AudioPort {}
impl AudioPort {
    /// Bind the calling thread as the one audio thread. `process` also binds on
    /// first use, so a port created after a graph switch needs no extra step.
    pub fn bind(&mut self) -> Result<()> {
        // SAFETY: live handle; the bridge records the calling thread.
        checked(unsafe { oxidal_t3k_bind_audio_thread(self.ptr.as_ptr()) })?;
        self.bound = true;
        Ok(())
    }
    pub fn process(&mut self, left: &mut [f32], right: &mut [f32]) -> Result<()> {
        if !self.bound {
            self.bind()?;
        }
        if left.is_empty() || left.len() != right.len() || left.len() > self.frames {
            return Err(NativeError("invalid stereo buffer lengths".into()));
        }
        // SAFETY: exclusive slices are disjoint, equal-length and bounded by native allocation.
        checked(unsafe {
            oxidal_t3k_process(
                self.ptr.as_ptr(),
                left.as_mut_ptr(),
                right.as_mut_ptr(),
                left.len(),
            )
        })?;
        self.renders.fetch_add(1, Ordering::Release);
        Ok(())
    }
}
/// Owner-thread handle for JUCE's process-wide message dispatch, usable while
/// the engine's container is locked by a render thread.
#[derive(Debug)]
pub struct PumpPort {
    ptr: NonNull<c_void>,
    owner: PhantomData<Rc<()>>,
}
impl PumpPort {
    /// Run JUCE's message loop for up to 1 ms on the owner thread.
    pub fn pump(&self) -> Result<()> {
        // SAFETY: owner-thread only (!Send); the bridge checks the owner.
        checked(unsafe { oxidal_t3k_pump(self.ptr.as_ptr()) })
    }
}
impl std::fmt::Debug for Engine {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Engine")
            .field("ptr", &self.ptr)
            .field("frames", &self.frames)
            .field("rate", &self.rate)
            .field("role", &self.role)
            .finish_non_exhaustive()
    }
}
impl Engine {
    pub fn configuration(&self) -> (f64, usize) {
        (self.rate, self.frames)
    }
    pub fn processing_role(&self) -> ProcessingRole {
        self.role
    }
    pub fn new(rate: f64, frames: usize) -> Result<Self> {
        Self::with_stage_role(rate, frames, ProcessingRole::WholePreset, false)
    }
    fn with_stage_role(
        rate: f64,
        frames: usize,
        role: ProcessingRole,
        scene5: bool,
    ) -> Result<Self> {
        if !rate.is_finite()
            || !(8000.0..=192000.0).contains(&rate)
            || !(1..=2048).contains(&frames)
        {
            return Err(NativeError("invalid audio configuration".into()));
        }
        let defaults = configured_defaults()?;
        let mut ptr = std::ptr::null_mut();
        // SAFETY: out pointer is live; native validates configuration and constructs one owned handle.
        checked(unsafe {
            match role {
                ProcessingRole::WholePreset => oxidal_t3k_create(rate, frames as i32, &mut ptr),
                role if scene5 => {
                    oxidal_t3k_create_scene_stage(rate, frames as i32, role as i32, &mut ptr)
                }
                role => oxidal_t3k_create_stage(rate, frames as i32, role as i32, &mut ptr),
            }
        })?;
        let mut engine = Self {
            ptr: NonNull::new(ptr).ok_or_else(|| NativeError("null native result".into()))?,
            frames,
            rate,
            role,
            owner: PhantomData,
            json_buffer: Vec::new(),
            renders: Arc::default(),
            live: None,
        };
        engine.apply_device_defaults(&defaults)?;
        Ok(engine)
    }
    /// Set and confirm dispatch without reapplying size, calibration or rate.
    pub fn set_rig_multi_core(&mut self, enabled: bool) -> Result<()> {
        // SAFETY: preparation has exclusive access to this live owner handle.
        checked(unsafe { oxidal_t3k_rig_multicore(self.ptr.as_ptr(), enabled) })
    }
    /// Call before loading a tone. Existing per-block sizes and saved state win.
    pub fn apply_device_defaults(&mut self, settings: &crate::preferences::Settings) -> Result<()> {
        settings.validate().map_err(NativeError)?;
        // SAFETY: the owned native handle remains on its process owner thread.
        checked(unsafe {
            oxidal_t3k_defaults(
                self.ptr.as_ptr(),
                settings.nam_size.into(),
                settings.multi_core,
            )
        })?;
        for (id, value) in &settings.parameters {
            self.set_normalized(id, *value)?;
        }
        Ok(())
    }
    fn json(
        &mut self,
        call: impl FnOnce(*mut c_void, *mut c_char, usize, *mut usize) -> i32,
    ) -> Result<serde_json::Value> {
        // Reuse one bounded scratch allocation; these calls run outside PCM.
        self.json_buffer
            .resize(oxidal_audio::lifecycle::PLAYBACK_FRAME_BYTES, 0);
        let buffer = &mut self.json_buffer;
        let mut written = 0;
        checked(call(
            self.ptr.as_ptr(),
            buffer.as_mut_ptr().cast(),
            buffer.len(),
            &mut written,
        ))?;
        if written > buffer.len() {
            return Err(NativeError("invalid native JSON length".into()));
        }
        serde_json::from_slice(&buffer[..written]).map_err(|e| NativeError(e.to_string()))
    }
    /// Port of the existing amp/cab partition; prepares both states without mutating this engine.
    pub fn split_amp_cab(
        &mut self,
        amp: &str,
        cab: &str,
        confirm: bool,
        external_pitch: bool,
    ) -> Result<SplitStages> {
        self.split_with(amp, cab, false, |p, amp, cab, b, n, w| {
            // SAFETY: split_with keeps all handles, C strings and outputs alive.
            unsafe { oxidal_t3k_split(p, amp, cab, confirm, external_pitch, b, n, w) }
        })
    }

    /// Scene5-only restore of a verified pair. Disabled blocks still load their assets.
    pub fn split_scene5(&mut self, amp: &str, cab: &str) -> Result<SplitStages> {
        self.split_with(amp, cab, true, |p, amp, cab, b, n, w| {
            // SAFETY: split_with keeps all handles, C strings and outputs alive.
            unsafe { oxidal_t3k_split_scene5(p, amp, cab, b, n, w) }
        })
    }

    fn split_with(
        &mut self,
        amp: &str,
        cab: &str,
        scene5: bool,
        split: impl FnOnce(
            *mut c_void,
            *const c_char,
            *const c_char,
            *mut c_char,
            usize,
            *mut usize,
        ) -> i32,
    ) -> Result<SplitStages> {
        let amp = string(amp)?;
        let cab = string(cab)?;
        let pitch = self.json(|p, b, n, w| split(p, amp.as_ptr(), cab.as_ptr(), b, n, w))?;
        let read = |stage| -> Result<State> {
            let mut length = 0;
            // SAFETY: null output requests the size of an adapter-produced cached state.
            checked(unsafe {
                oxidal_t3k_split_state(
                    self.ptr.as_ptr(),
                    stage,
                    std::ptr::null_mut(),
                    0,
                    &mut length,
                )
            })?;
            if !(5..=32 * 1024 * 1024).contains(&length) {
                return Err(NativeError("Invalid stage size".into()));
            }
            let mut bytes = vec![0; length];
            let capacity = length;
            // SAFETY: output has the requested capacity; owner-exclusive access keeps the state stable.
            checked(unsafe {
                oxidal_t3k_split_state(
                    self.ptr.as_ptr(),
                    stage,
                    bytes.as_mut_ptr(),
                    capacity,
                    &mut length,
                )
            })?;
            if length != capacity {
                return Err(NativeError("Stage size changed".into()));
            }
            Ok(State(bytes))
        };
        Ok(SplitStages {
            amp: read(0)?,
            cab: read(1)?,
            pitch,
            scene5,
        })
    }
    /// Native input routing, persisted in instance state rather than preset files.
    pub fn set_input_mode(&mut self, mode: InputMode) -> Result<()> {
        // SAFETY: enum discriminants match the pinned native input-mode ABI.
        checked(unsafe { oxidal_t3k_input_mode(self.ptr.as_ptr(), mode as i32) })
    }
    /// Control-thread structural edit. Call wait_ready before accepting the result.
    pub fn copy_block(&mut self, id: &str) -> Result<()> {
        if self.role != ProcessingRole::WholePreset {
            return Err(NativeError("Whole-native clipboard required".into()));
        }
        let id = string(id)?;
        // SAFETY: exclusive owner handle and valid CString remain live for the call.
        checked(unsafe { oxidal_t3k_copy_block(self.ptr.as_ptr(), id.as_ptr()) })
    }
    pub fn remove_block(&mut self, id: &str) -> Result<()> {
        let id = string(id)?;
        // SAFETY: bounded identity and live exclusive owner; native rejects stale/insert IDs.
        checked(unsafe { oxidal_t3k_remove_block(self.ptr.as_ptr(), id.as_ptr()) })
    }
    pub fn layout(&mut self) -> Result<crate::protocol::ChainLayout> {
        use crate::protocol::{ChainBlock, ChainLayout, MergeInfo};
        let state = self.chain()?;
        let lane = |key: &str| -> Result<Vec<ChainBlock>> {
            state[key].as_array().map_or(Ok(vec![]), |blocks| {
                blocks
                    .iter()
                    .map(|b| {
                        Ok(ChainBlock {
                            id: b["blockId"]
                                .as_str()
                                .ok_or_else(|| NativeError("Missing block identity".into()))?
                                .into(),
                            insert: b["kind"] == "insert",
                            load: block_load(b),
                            ir_image: b["irImage"].as_str().map(str::to_owned),
                            tone_id: b["tone"]["id"]
                                .as_u64()
                                .filter(|id| *id > 0 && b["tone"]["local"] != true),
                            variants: serde_json::from_value(
                                b.get("variants")
                                    .cloned()
                                    .unwrap_or_else(|| serde_json::json!([])),
                            )
                            .map_err(|e| NativeError(e.to_string()))?,
                            active_model: b["active_model"]
                                .as_u64()
                                .and_then(|n| u32::try_from(n).ok()),
                            model_id: b["activeModelId"].as_u64().filter(|id| {
                                *id > 0
                                    && b["tone"]["local"] != true
                                    && b["tone"]["id"].as_u64().is_some_and(|t| t > 0)
                            }),
                            input_dbu: b["inputLevelDbu"].as_f64().filter(|v| v.is_finite()),
                        })
                    })
                    .collect()
            })
        };
        Ok(ChainLayout {
            stereo: state["stereoEnabled"].as_bool().unwrap_or(false),
            input_mode: serde_json::from_value(state["inputMode"].clone())
                .map_err(|e| NativeError(e.to_string()))?,
            // TONE3000 reports a shared lane exactly while its routing is live.
            head: lane("chainHead")?,
            left: lane("chain")?,
            right: lane("chainRight")?,
            tail: lane("chainTail")?,
            merge: state["merge"].as_object().map(|merge| MergeInfo {
                mono: merge.get("mono").and_then(|v| v.as_bool()).unwrap_or(false),
            }),
            spread_pre: state["spreadPre"].as_bool().unwrap_or(false),
        })
    }
    /// Native control-owner mutation; the calling editor/session owns rollback, history and revision.
    pub fn edit_structure(&mut self, edit: &crate::protocol::StructureEdit) -> Result<()> {
        use crate::protocol::{ChainLane, StructureEdit};
        if self.role != ProcessingRole::WholePreset {
            return Err(NativeError(
                "Extracted stages do not support structural edits".into(),
            ));
        }
        if let StructureEdit::Input { mode } = edit {
            self.set_input_mode(*mode)?;
            if self.layout()?.input_mode != *mode {
                return Err(NativeError(
                    "Input mode is incompatible with the current branch".into(),
                ));
            }
            return Ok(());
        }
        let layout = self.layout()?;
        let blocks = |lane| match lane {
            ChainLane::Head => &layout.head,
            ChainLane::Left => &layout.left,
            ChainLane::Right => &layout.right,
            ChainLane::Tail => &layout.tail,
        };
        // Right plays only in stereo; the shared lanes only while routed.
        let live = |lane| match lane {
            ChainLane::Left => true,
            ChainLane::Right => layout.stereo,
            ChainLane::Head => !layout.head.is_empty(),
            ChainLane::Tail => layout.merge.is_some(),
        };
        let lane_of = |id: &str| {
            ChainLane::SIGNAL_ORDER
                .into_iter()
                .find(|lane| blocks(*lane).iter().any(|b| b.id == id && !b.insert))
        };
        match edit {
            StructureEdit::Reorder { lane, block_ids } => {
                let current = blocks(*lane);
                if current.is_empty()
                    || block_ids.len() != current.len()
                    || block_ids.iter().enumerate().any(|(i, id)| {
                        !current.iter().any(|b| &b.id == id) || block_ids[..i].contains(id)
                    })
                {
                    return Err(NativeError(
                        "Order must contain every block in the selected lane exactly once".into(),
                    ));
                }
            }
            StructureEdit::Move {
                block_id,
                lane,
                index,
            }
            | StructureEdit::Duplicate {
                block_id,
                lane,
                index,
            } => {
                let source = lane_of(block_id);
                if !live(*lane)
                    || *index > blocks(*lane).len()
                    || !source.is_some_and(live)
                    || matches!(edit, StructureEdit::Move { .. }) && source == Some(*lane)
                {
                    return Err(NativeError("Invalid or stale structural target".into()));
                }
            }
            StructureEdit::IrStereo { block_id, .. } => {
                if !layout
                    .lanes()
                    .iter()
                    .flat_map(|(_, b)| b.iter())
                    .any(|block| {
                        block.id == *block_id
                            && matches!(block.ir_image.as_deref(), Some("stereo" | "mono-user"))
                    })
                {
                    return Err(NativeError(
                        "This IR cannot switch between stereo and mono in the current chain".into(),
                    ));
                }
            }
            StructureEdit::Reset
            | StructureEdit::Stereo { .. }
            | StructureEdit::SpreadPlacement { .. } => (),
            StructureEdit::Swap => {
                if !layout.stereo {
                    return Err(NativeError("Stereo chains required".into()));
                }
            }
            StructureEdit::Paste { lane, index } => {
                if !live(*lane)
                    || *index > blocks(*lane).len()
                    || !self.chain()?["canPasteBlock"].as_bool().unwrap_or(false)
                {
                    return Err(NativeError(
                        "Clipboard unavailable or invalid paste destination".into(),
                    ));
                }
            }
            StructureEdit::Input { .. } => unreachable!("handled before lane validation"),
        }
        let bytes = serde_json::to_string(edit).map_err(|e| NativeError(e.to_string()))?;
        if bytes.len() > 262144 {
            return Err(NativeError("Structural request exceeds byte budget".into()));
        }
        let request = string(&bytes)?;
        // SAFETY: owned JSON string and exclusive native handle remain live. Both sides validate.
        checked(unsafe { oxidal_t3k_structure(self.ptr.as_ptr(), request.as_ptr()) })
    }
    pub fn chain(&mut self) -> Result<serde_json::Value> {
        // SAFETY: live owner handle and bounded JSON output.
        self.json(|p, b, n, w| unsafe { oxidal_t3k_chain(p, b, n, w) })
    }
    /// Preparation only: wait for assets/edit holds and reset DSP histories and
    /// resampling clocks before admission. Never call on a sounding instance.
    pub fn prepare_stream(&mut self) -> Result<()> {
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(15);
        let mut left = vec![0.0; self.frames];
        let mut right = left.clone();
        loop {
            self.pump()?;
            let mut ready = 0;
            // SAFETY: exclusive owner handle and writable result. Native checks
            // pending assets/edit holds before restarting prepared DSP state.
            checked(unsafe { oxidal_t3k_prepare_stream(self.ptr.as_ptr(), &mut ready) })?;
            if ready == 1 {
                return Ok(());
            }
            if std::time::Instant::now() >= deadline {
                return Err(NativeError("native stream preparation timed out".into()));
            }
            left.fill(0.0);
            right.fill(0.0);
            self.process(&mut left, &mut right)?;
            std::thread::sleep(std::time::Duration::from_millis(2));
        }
    }
    /// Reported processor delay at the configured host rate. Query after
    /// preparation/pumping; this excludes audio-device and transport latency.
    pub fn latency_samples(&self) -> Result<u32> {
        let mut samples = 0;
        // SAFETY: live owner handle and writable, correctly sized output.
        checked(unsafe { oxidal_t3k_latency_samples(self.ptr.as_ptr(), &mut samples) })?;
        Ok(samples)
    }
    /// Submit the reference stage gesture on the native owner. Pump and read
    /// until completion; audio may continue while the operation is pending.
    pub fn stage_submit(
        &mut self,
        token: u64,
        action: &crate::protocol::StageAction,
    ) -> Result<()> {
        let (command, payload) = action.encode().map_err(NativeError)?;
        if token == 0 || payload.len() > 256 {
            return Err(NativeError("Invalid stage request envelope".into()));
        }
        // SAFETY: owner handle and bounded UTF-8 payload outlive submit, which copies it.
        checked(unsafe {
            oxidal_t3k_stage_submit(
                self.ptr.as_ptr(),
                token,
                command,
                payload.as_ptr().cast(),
                payload.len() as u32,
            )
        })
    }
    pub fn stage_read(&mut self, token: u64) -> Result<Option<serde_json::Value>> {
        let mut output = vec![0_u8; 32768];
        let mut written = 0;
        // SAFETY: live owner handle and buffer; native reports bytes including the terminal NUL.
        checked(unsafe {
            oxidal_t3k_stage_read(
                self.ptr.as_ptr(),
                token,
                output.as_mut_ptr().cast(),
                output.len() as u32,
                &mut written,
            )
        })?;
        if written == 0 {
            return Ok(None);
        }
        let written = written as usize;
        if written > output.len() || output[written - 1] != 0 {
            return Err(NativeError("Invalid stage response envelope".into()));
        }
        serde_json::from_slice(&output[..written - 1])
            .map(Some)
            .map_err(|e| NativeError(e.to_string()))
    }
    /// Immediate owner edit, outside the processing callback. No message-loop wait.
    pub fn set_eq(&mut self, block_id: &str, edit: &oxidal_audio::eq::EqEdit) -> Result<()> {
        use oxidal_audio::eq::EqEdit;
        if block_id.is_empty() || block_id.len() > 128 || block_id.chars().any(char::is_control) {
            return Err(NativeError("Invalid EQ target".into()));
        }
        let (kind, index, value, band) = match edit {
            EqEdit::Reset => (3, 0, 0, String::new()),
            EqEdit::Enabled { value } => (0, 0, i32::from(*value), String::new()),
            EqEdit::Pre { value } => (1, 0, i32::from(*value), String::new()),
            EqEdit::Band { index, band } if band.valid(usize::from(*index)) => (
                2,
                i32::from(*index),
                0,
                serde_json::to_string(band).map_err(|e| NativeError(e.to_string()))?,
            ),
            _ => return Err(NativeError("Invalid EQ edit".into())),
        };
        let id = CString::new(block_id).map_err(|e| NativeError(e.to_string()))?;
        let band = CString::new(band).map_err(|e| NativeError(e.to_string()))?;
        // SAFETY: owner handle and validated strings live through this synchronous call.
        checked(unsafe {
            oxidal_t3k_eq(
                self.ptr.as_ptr(),
                id.as_ptr(),
                kind,
                index,
                value,
                band.as_ptr(),
            )
        })
    }
    /// Owned EQ readback for reconstruction. Never a capture on the DSP callback.
    pub fn eq_snapshot(&mut self) -> Result<Vec<crate::protocol::BlockEqState>> {
        let chain = self.chain()?;
        let mut result = Vec::new();
        for lane in crate::protocol::ChainLane::SIGNAL_ORDER.map(|lane| lane.state_key()) {
            // TONE3000 omits Right in mono and the shared lanes when unrouted.
            if lane != "chain" && chain.get(lane).is_none() {
                continue;
            }
            let blocks = chain[lane]
                .as_array()
                .ok_or_else(|| NativeError("Missing native chain".into()))?;
            for block in blocks.iter().filter(|b| b["kind"] == "tone") {
                let block_id = block["blockId"]
                    .as_str()
                    .ok_or_else(|| NativeError("Missing native block identity".into()))?;
                let eq = serde_json::from_value(block["params"]["eq"].clone())
                    .map_err(|e| NativeError(format!("Invalid native EQ readback: {e}")))?;
                result.push(crate::protocol::BlockEqState {
                    block_id: block_id.into(),
                    eq,
                });
            }
        }
        Ok(result)
    }
    /// Replay into an isolated prepared/export engine, never a sounding instance.
    /// Validate all targets and values before mutation; on failure discard this candidate.
    /// The caller supplies a token sequence disjoint from its live gestures.
    pub fn restore_eq(
        &mut self,
        states: &[crate::protocol::BlockEqState],
        token: &mut u64,
    ) -> Result<()> {
        use crate::protocol::{BlockEdit, EditPhase, StageAction};
        let current = self.eq_snapshot()?;
        if states.len() != current.len()
            || states.iter().enumerate().any(|(i, state)| {
                current[i].block_id != state.block_id
                    || states[..i].iter().any(|s| s.block_id == state.block_id)
            })
        {
            return Err(NativeError(
                "EQ snapshot does not match native blocks".into(),
            ));
        }
        let mut actions = Vec::new();
        for (block_index, state) in states.iter().enumerate() {
            let previous = &current[block_index].eq;
            for (index, band) in state.eq.bands.iter().enumerate() {
                if previous.bands[index] == *band {
                    continue;
                }
                actions.push(StageAction::BlockEdit {
                    edit: BlockEdit::EqBand {
                        phase: EditPhase::Commit,
                        block_id: state.block_id.clone(),
                        index: index as u8,
                        band: band.clone(),
                    },
                });
            }
            if previous.pre != state.eq.pre {
                actions.push(StageAction::BlockEdit {
                    edit: BlockEdit::EqPre {
                        phase: EditPhase::Commit,
                        block_id: state.block_id.clone(),
                        value: state.eq.pre,
                    },
                });
            }
            if previous.enabled != state.eq.enabled {
                actions.push(StageAction::BlockEdit {
                    edit: BlockEdit::EqEnabled {
                        phase: EditPhase::Commit,
                        block_id: state.block_id.clone(),
                        value: state.eq.enabled,
                    },
                });
            }
        }
        token
            .checked_add(actions.len() as u64)
            .ok_or_else(|| NativeError("Stage token exhausted".into()))?;
        for action in &actions {
            let (_, payload) = action.encode().map_err(NativeError)?;
            if payload.len() > 256 {
                return Err(NativeError("EQ request exceeds envelope".into()));
            }
        }
        for action in actions {
            *token += 1;
            self.stage_submit(*token, &action)?;
            let deadline = std::time::Instant::now() + std::time::Duration::from_secs(3);
            loop {
                self.pump()?;
                if let Some(reply) = self.stage_read(*token)? {
                    if reply["state"] != "done" {
                        return Err(NativeError(format!("EQ replay failed: {reply}")));
                    }
                    break;
                }
                if std::time::Instant::now() >= deadline {
                    return Err(NativeError("EQ replay timed out".into()));
                }
                std::thread::sleep(std::time::Duration::from_millis(1));
            }
        }
        if self.eq_snapshot()? != states {
            return Err(NativeError("EQ replay readback differs".into()));
        }
        Ok(())
    }
    /// Exclusive, temporary lane monitoring. Never part of a saved tone.
    pub fn set_solo(&mut self, side: oxidal_audio::tools::Solo) -> Result<()> {
        use oxidal_audio::tools::Solo;
        if self.role != ProcessingRole::WholePreset || side != Solo::None && !self.layout()?.stereo
        {
            return Err(NativeError(
                "Solo requires whole-native stereo chains".into(),
            ));
        }
        self.set_normalized("chainSoloLeft", if side == Solo::Left { 1.0 } else { 0.0 })?;
        self.set_normalized(
            "chainSoloRight",
            if side == Solo::Right { 1.0 } else { 0.0 },
        )
    }
    pub(crate) fn utility(&mut self, action: u32) -> Result<serde_json::Value> {
        if self.role != ProcessingRole::WholePreset {
            return Err(NativeError("Whole-native utility required".into()));
        }
        // SAFETY: bounded JSON output and exclusive owner handle; action is validated in FFI.
        self.json(|p, b, n, w| unsafe { oxidal_t3k_utility(p, action, b, n, w) })
    }
    pub fn catalog(&mut self) -> Result<serde_json::Value> {
        // SAFETY: json supplies a live handle and bounded writable buffer/length.
        self.json(|p, b, n, w| unsafe { oxidal_t3k_catalog(p, b, n, w) })
    }
    pub fn runtime(&mut self) -> Result<serde_json::Value> {
        // SAFETY: same bounded JSON contract.
        self.json(|p, b, n, w| unsafe { oxidal_t3k_runtime(p, b, n, w) })
    }
    pub fn live_controls(&mut self) -> Result<Vec<oxidal_audio::lifecycle::LiveControl>> {
        use oxidal_audio::lifecycle::{LiveControl, valid_controls};
        let parameters: Vec<crate::protocol::Parameter> =
            serde_json::from_value(self.catalog()?).map_err(|e| NativeError(e.to_string()))?;
        let mut controls: Vec<_> = parameters
            .into_iter()
            .filter(|p| {
                crate::protocol::live_writable(&p.id)
                    && match self.role {
                        ProcessingRole::WholePreset => true,
                        ProcessingRole::Amp => {
                            p.id == "inputLevel"
                                || p.id.starts_with("gate")
                                || p.id.starts_with("pitch")
                        }
                        ProcessingRole::Cab => p.id == "outputLevel" || p.id.starts_with("tone"),
                    }
            })
            .map(|p| LiveControl {
                target: p.id.clone(),
                label: parameter_label(&p.id).to_owned(),
                display: parameter_display(&p),
                value: p.normalized as f32,
                toggle: p.toggle,
            })
            .collect();
        controls.extend(
            self.block_controls()?
                .into_iter()
                .filter(|p| !p.staged)
                .map(|p| LiveControl {
                    target: p.id,
                    label: format!(
                        "{} · {} · {}",
                        display_title(&p.name),
                        lane_label(&p.lane),
                        p.parameter
                    ),
                    value: p.value as f32,
                    toggle: p.step == 1.0,
                    display: block_display(&p.parameter, p.value),
                }),
        );
        if !valid_controls(&controls) {
            return Err(NativeError("Invalid live control catalog".into()));
        }
        Ok(controls)
    }
    pub fn scene_bypass_candidates(&mut self) -> Result<Vec<SceneBypassCandidate>> {
        // SAFETY: only the live owner may export its bounded model catalog.
        let rows = self.json(|p, b, n, w| unsafe { oxidal_t3k_scene_candidates(p, b, n, w) })?;
        serde_json::from_value(rows).map_err(|e| NativeError(e.to_string()))
    }

    pub fn scene_transitioning(&self) -> Result<bool> {
        let mut active = false;
        // SAFETY: bounded owner-thread query with one writable bool.
        checked(unsafe { oxidal_t3k_scene_transitioning(self.ptr.as_ptr(), &mut active) })?;
        Ok(active)
    }

    /// The caller keeps exclusive render ownership for all processors in this batch.
    /// Preparation reserves the bounded dry state off audio. None retargets live slots.
    pub fn scene_batch<'a>(
        groups: impl IntoIterator<Item = (&'a mut Self, &'a [SceneEdit<'a>])>,
        prepare: Option<ScenePreparation>,
    ) -> Result<usize> {
        let mut names = Vec::new();
        let mut rows = Vec::new();
        for (engine, edits) in groups {
            for edit in edits {
                if names.len() >= 160 || edit.block.len() > 128 || edit.block.is_empty() {
                    return Err(NativeError("Native scene batch exceeds its bounds".into()));
                }
                let name = string(edit.block)?;
                rows.push(SceneRow {
                    handle: engine.ptr.as_ptr(),
                    block: name.as_ptr(),
                    control: edit.parameter,
                    value: edit.value,
                });
                names.push(name);
            }
        }
        let mut bytes = prepare.map_or(0, |settings| settings.byte_budget);
        // SAFETY: groups borrow exclusive owner handles. Names and row storage stay
        // live during the bounded call. The adapter never retains these pointers.
        checked(unsafe {
            oxidal_t3k_scene_batch(
                rows.as_ptr(),
                rows.len(),
                prepare.map_or(0, |settings| settings.base_fade_frames),
                prepare.is_some(),
                &mut bytes,
            )
        })?;
        Ok(bytes)
    }

    /// Experimental control-thread operation between PCM steps, not RT-qualified.
    pub fn set_live_control(&mut self, target: &str, value: f32) -> Result<()> {
        let controls = self.live_controls()?;
        let control = controls
            .iter()
            .find(|c| c.target == target)
            .ok_or_else(|| NativeError("Control requires offline or prepared editing".into()))?;
        if !control.accepts(value) {
            return Err(NativeError("Invalid live control value".into()));
        }
        if crate::protocol::live_writable(target) {
            // Linking belongs to the authoritative control owner, not one browser.
            // Both pans change before the next PCM step; recovery replays exact values.
            let linked = matches!(target, "chainPanLeft" | "chainPanRight")
                && controls
                    .iter()
                    .any(|c| c.target == "chainPanLinked" && c.value == 1.0);
            self.set_normalized(target, value)?;
            if linked {
                self.set_normalized(
                    if target == "chainPanLeft" {
                        "chainPanRight"
                    } else {
                        "chainPanLeft"
                    },
                    1.0 - value,
                )?;
            }
            Ok(())
        } else {
            let block = self
                .block_controls()?
                .into_iter()
                .find(|c| c.id == target)
                .ok_or_else(|| NativeError("Stale native block".into()))?;
            self.set_block(&block.block_id, &block.parameter, value)
        }
    }
    pub fn block_controls(&mut self) -> Result<Vec<crate::protocol::BlockControl>> {
        // SAFETY: json supplies the live owner handle and bounded writable buffer.
        let rows = self.json(|p, b, n, w| unsafe { oxidal_t3k_block_controls(p, b, n, w) })?;
        serde_json::from_value(rows).map_err(|e| NativeError(e.to_string()))
    }
    /// Apply a rig's size to a ready, isolated engine before working edits
    /// are restored. The adapter exposes slimSize only for adjustable models.
    pub fn prepare_nam_size(&mut self, size: f32) -> Result<()> {
        if !(0.0..=1.0).contains(&size) {
            return Err(NativeError("Invalid NAM size".into()));
        }
        self.prepare_block_sizes(Some(size), None)
    }

    /// Apply only to loaded, adjustable blocks. An explicit selection must
    /// still identify an adjustable block in this specific instance.
    pub fn prepare_block_sizes(
        &mut self,
        size: Option<f32>,
        blocks: Option<&std::collections::BTreeMap<String, f32>>,
    ) -> Result<()> {
        let controls = self.block_controls()?;
        if blocks.is_some_and(|map| {
            map.keys().any(|id| {
                !controls
                    .iter()
                    .any(|p| p.staged && p.parameter == "slimSize" && &p.block_id == id)
            })
        }) {
            return Err(NativeError(
                "A selected model size is no longer available".into(),
            ));
        }
        let request = |id: &str| blocks.and_then(|map| map.get(id)).copied().or(size);
        let mut changed = false;
        let matches = |value: f64, size: f32| (value - f64::from(size)).abs() < 1e-5;
        for control in &controls {
            if control.staged
                && control.parameter == "slimSize"
                && let Some(size) = request(&control.block_id)
                && !matches(control.value, size)
            {
                self.set_block(&control.block_id, "slimSize", size)?;
                changed = true;
            }
        }
        if changed {
            self.wait_ready()?;
            // The adapter reports the request, not the model's internal tier.
            let actual = self.block_controls()?;
            for expected in controls
                .iter()
                .filter(|p| p.staged && p.parameter == "slimSize")
            {
                if let Some(size) = request(&expected.block_id)
                    && !actual
                        .iter()
                        .any(|p| p.id == expected.id && matches(p.value, size))
                {
                    return Err(NativeError(
                        "NAM size request did not survive preparation".into(),
                    ));
                }
            }
        }
        Ok(())
    }

    pub fn set_block(&mut self, id: &str, parameter: &str, value: f32) -> Result<()> {
        let id = string(id)?;
        let parameter = string(parameter)?;
        // SAFETY: both strings and owner handle outlive the call. The native boundary
        // validates identity, control allowlist, finite unit values and exact toggles.
        checked(unsafe {
            oxidal_t3k_set_block(self.ptr.as_ptr(), id.as_ptr(), parameter.as_ptr(), value)
        })
    }
    pub fn set_normalized(&mut self, id: &str, value: f32) -> Result<()> {
        if !value.is_finite() || !(0.0..=1.0).contains(&value) {
            return Err(NativeError("invalid normalized value".into()));
        }
        let id = string(id)?;
        // SAFETY: handle and NUL-terminated id outlive call; bridge checks parameter identity.
        checked(unsafe { oxidal_t3k_set(self.ptr.as_ptr(), id.as_ptr(), value) })
    }
    /// Render-only handle for a dedicated realtime audio thread.
    ///
    /// # Safety
    /// The port must not be used once this engine is dropped: stop and join the
    /// audio thread, then call `release_audio_thread`, before dropping the engine.
    pub unsafe fn audio_port(&self) -> AudioPort {
        AudioPort {
            ptr: self.ptr,
            frames: self.frames,
            bound: false,
            renders: Arc::clone(&self.renders),
        }
    }
    /// A second handle for editing this engine while the audio thread keeps
    /// rendering it. The native processor is built for that: the owner thread
    /// changes the chain, the audio thread only renders. The handle never
    /// renders a playing engine. If nothing plays the engine, it renders the
    /// silent blocks a load needs, and `keep_out` holds the audio thread back
    /// for each one. Dropping the handle leaves the engine as it is.
    ///
    /// # Safety
    /// Only the owner thread may hold it, not after the engine is dropped, and
    /// the engine itself must not be used until the handle is gone.
    pub unsafe fn live_handle(&self, keep_out: KeepAudioOut) -> Self {
        Self {
            ptr: self.ptr,
            frames: self.frames,
            rate: self.rate,
            role: self.role,
            owner: PhantomData,
            json_buffer: Vec::new(),
            renders: Arc::clone(&self.renders),
            live: Some(Live {
                seen: self.renders.load(Ordering::Acquire),
                since: std::time::Instant::now(),
                keep_out,
            }),
        }
    }
    /// Let a pending load or splice move on, and say whether a block has been
    /// rendered since the last call. Offline that renders silence. On a live
    /// handle the audio thread does it.
    fn advance(&mut self) -> Result<bool> {
        let frames = self.frames;
        let Some(live) = &mut self.live else {
            self.render(&mut vec![0.0; frames], &mut vec![0.0; frames])?;
            return Ok(true);
        };
        let renders = self.renders.load(Ordering::Acquire);
        if renders != live.seen {
            live.seen = renders;
            live.since = std::time::Instant::now();
            return Ok(true);
        }
        if live.since.elapsed() < NOT_PLAYING {
            return Ok(false);
        }
        let keep_out = Rc::clone(&live.keep_out);
        let (mut left, mut right) = (vec![0.0; frames], vec![0.0; frames]);
        let mut result = Ok(());
        keep_out(&mut || result = self.render(&mut left, &mut right));
        result.map(|()| true)
    }
    /// Count rendered blocks from here, so a wait sees the edit before it.
    fn mark(&mut self) {
        if let Some(live) = &mut self.live {
            live.seen = self.renders.load(Ordering::Acquire);
        }
    }
    /// Set a capture's power, level, gain or mix without reading anything
    /// back: the engine keeps the value exactly as given. Returns what it now
    /// shows, or None if the target is another kind of control.
    pub fn set_block_control(&mut self, target: &str, value: f32) -> Result<Option<String>> {
        let Some((block, parameter)) = target
            .strip_prefix("block:")
            .and_then(|rest| rest.rsplit_once(':'))
            .filter(|(_, parameter)| *parameter != "slimSize")
        else {
            return Ok(None);
        };
        self.set_block(block, parameter, value)?;
        Ok(Some(block_display(parameter, f64::from(value))))
    }
    /// Message-dispatch handle for the owner thread.
    ///
    /// # Safety
    /// Only the owner thread may hold it, and not after the engine is dropped.
    pub unsafe fn pump_port(&self) -> PumpPort {
        PumpPort {
            ptr: self.ptr,
            owner: PhantomData,
        }
    }
    /// Forget the audio thread after it has stopped; the owner renders again.
    pub fn release_audio_thread(&mut self) -> Result<()> {
        // SAFETY: owner-only call on a live handle.
        checked(unsafe { oxidal_t3k_unbind_audio_thread(self.ptr.as_ptr()) })
    }
    pub fn process(&mut self, left: &mut [f32], right: &mut [f32]) -> Result<()> {
        if self.live.is_some() {
            return Err(NativeError(
                "This handle edits a playing engine and cannot render it".into(),
            ));
        }
        self.render(left, right)
    }
    fn render(&mut self, left: &mut [f32], right: &mut [f32]) -> Result<()> {
        if left.is_empty() || left.len() != right.len() || left.len() > self.frames {
            return Err(NativeError("invalid stereo buffer lengths".into()));
        }
        // SAFETY: exclusive slices are disjoint, equal-length and bounded by native allocation.
        checked(unsafe {
            oxidal_t3k_process(
                self.ptr.as_ptr(),
                left.as_mut_ptr(),
                right.as_mut_ptr(),
                left.len(),
            )
        })
    }
    /// Copy the exact confirmed state into an isolated engine with the same
    /// role and host geometry. Runtime scene arms are rebuilt separately.
    pub fn copy_for_edit(&mut self) -> Result<Self> {
        let state = self.capture()?;
        let mut candidate = Self::with_stage_role(self.rate, self.frames, self.role, true)?;
        candidate.restore(&state)?;
        candidate.prepare_stream()?;
        Ok(candidate)
    }

    pub fn capture(&mut self) -> Result<State> {
        let mut length = 0;
        // SAFETY: null output requests an owned native snapshot and its bounded length.
        checked(unsafe {
            oxidal_t3k_capture(self.ptr.as_ptr(), std::ptr::null_mut(), 0, &mut length)
        })?;
        if length == 0 || length > 32 * 1024 * 1024 {
            return Err(NativeError("invalid native state size".into()));
        }
        let mut bytes = vec![0; length];
        let capacity = length;
        // SAFETY: output is allocated to the captured size; no calls intervene or run concurrently.
        checked(unsafe {
            oxidal_t3k_capture(self.ptr.as_ptr(), bytes.as_mut_ptr(), capacity, &mut length)
        })?;
        if length != capacity {
            return Err(NativeError("native state size changed".into()));
        }
        Ok(State(bytes))
    }
    pub fn restore(&mut self, state: &State) -> Result<()> {
        // SAFETY: State is only constructible from this backend's bounded capture, and lives through call.
        checked(unsafe { oxidal_t3k_restore(self.ptr.as_ptr(), state.0.as_ptr(), state.0.len()) })
    }
    /// Current insertion targets, read from the actual native chain.
    pub fn slots(&mut self) -> Result<Vec<oxidal_audio::lifecycle::NativeSlot>> {
        use oxidal_audio::lifecycle::{NativeSlot, SlotPosition, valid_slots};
        let chain = self.chain()?;
        let mut slots = vec![];
        for lane in crate::protocol::ChainLane::SIGNAL_ORDER {
            if let Some(blocks) = chain[lane.state_key()].as_array() {
                for (index, block) in blocks
                    .iter()
                    .enumerate()
                    .filter(|(_, b)| b["kind"] == "insert")
                {
                    slots.push(NativeSlot {
                        target: block["blockId"]
                            .as_str()
                            .ok_or_else(|| NativeError("Missing native slot identity".into()))?
                            .into(),
                        position: SlotPosition {
                            // Oxidal's own lane code, never upstream's index.
                            lane: lane.code(),
                            index: index as u32,
                        },
                    });
                }
            }
        }
        if !valid_slots(&slots) {
            return Err(NativeError("Native insertion catalog invalid".into()));
        }
        Ok(slots)
    }
    /// Restore a recorded insertion coordinate on an isolated owner before PCM.
    pub fn restore_slot(
        &mut self,
        target: &str,
        position: &oxidal_audio::lifecycle::SlotPosition,
    ) -> Result<()> {
        if !position.valid() {
            return Err(NativeError("Invalid insertion coordinate".into()));
        }
        let target = string(target)?;
        // SAFETY: live uniquely owned handle and string; native boundary checks slot and identity.
        checked(unsafe {
            oxidal_t3k_restore_slot(
                self.ptr.as_ptr(),
                target.as_ptr(),
                position.lane.into(),
                position.index as i32,
            )
        })
    }
    /// Create an empty native working chain on an isolated preparation owner.
    /// Preset-scoped parameters reset; machine/device settings retain their scope.
    /// This whole-chain operation must not run on an active PCM owner.
    pub fn reset_empty(&mut self) -> Result<()> {
        // SAFETY: this Engine has unique thread ownership; the ABI checks preparation state.
        checked(unsafe { oxidal_t3k_reset_empty(self.ptr.as_ptr()) })?;
        self.wait_ready()
    }
    pub fn load_preset(&mut self, bytes: &[u8]) -> Result<()> {
        oxidal_presets::inspect(bytes).map_err(|e| NativeError(e.to_string()))?;
        // SAFETY: structurally validated, bounded bytes remain live for this synchronous call.
        checked(unsafe { oxidal_t3k_load_preset(self.ptr.as_ptr(), bytes.as_ptr(), bytes.len()) })
    }
    /// Reconstruct only a complete, confirmed scalar catalog on an isolated engine.
    /// This does not transfer transient delay buffers or general graph state.
    pub fn apply_live_snapshot(
        &mut self,
        controls: &[oxidal_audio::lifecycle::LiveControl],
    ) -> Result<()> {
        let actual = self.live_controls()?;
        let missing: Vec<_> = actual
            .iter()
            .filter(|a| !controls.iter().any(|c| c.target == a.target))
            .map(|a| a.target.as_str())
            .collect();
        if !oxidal_audio::lifecycle::valid_controls(controls)
            || !crate::protocol::legacy_image_gap(&missing)
            || controls.iter().any(|c| {
                !actual
                    .iter()
                    .any(|a| a.target == c.target && a.toggle == c.toggle && a.accepts(c.value))
            })
        {
            return Err(NativeError(
                "Live control catalog does not match source preset".into(),
            ));
        }
        // The full catalog is already validated above. Re-reading/serializing it
        // for every field makes large-chain recovery quadratic in JSON traffic.
        // Reuse the owned block descriptors and only write changed values.
        let blocks = self.block_controls()?;
        for control in controls {
            if actual
                .iter()
                .any(|a| a.target == control.target && a.value == control.value)
            {
                continue;
            }
            if crate::protocol::live_writable(&control.target) {
                self.set_normalized(&control.target, control.value)?;
            } else {
                let block = blocks
                    .iter()
                    .find(|b| b.id == control.target)
                    .ok_or_else(|| NativeError("Stale native replay block".into()))?;
                self.set_block(&block.block_id, &block.parameter, control.value)?;
            }
        }
        let restored = self.live_controls()?;
        if controls.iter().any(|c| {
            !restored
                .iter()
                .any(|a| a.target == c.target && (a.value - c.value).abs() < 1e-5)
        }) {
            return Err(NativeError(
                "Live control reconstruction did not match".into(),
            ));
        }
        Ok(())
    }
    pub fn save_preset(&mut self, name: &str) -> Result<Vec<u8>> {
        if name.trim().is_empty() || name.len() > 100 || name.chars().any(char::is_control) {
            return Err(NativeError(
                "Name must contain 1–100 bytes without control characters".into(),
            ));
        }
        let name = string(name.trim())?;
        let mut length = 0;
        // SAFETY: null buffer requests one native snapshot into its private buffer.
        checked(unsafe {
            oxidal_t3k_save_preset(
                self.ptr.as_ptr(),
                name.as_ptr(),
                std::ptr::null_mut(),
                0,
                &mut length,
            )
        })?;
        if length == 0 || length > oxidal_presets::MAX_FILE_BYTES {
            return Err(NativeError("invalid preset size".into()));
        }
        let mut bytes = vec![0; length];
        let capacity = length;
        // SAFETY: live unique handle, output sized by the immediately preceding capture.
        checked(unsafe {
            oxidal_t3k_save_preset(
                self.ptr.as_ptr(),
                name.as_ptr(),
                bytes.as_mut_ptr(),
                capacity,
                &mut length,
            )
        })?;
        if length != capacity {
            return Err(NativeError("preset size changed".into()));
        }
        oxidal_presets::inspect(&bytes).map_err(|e| NativeError(e.to_string()))?;
        Ok(bytes)
    }
    /// Pump queued loaders and process silent offline blocks until every native block is ready.
    /// On a live handle the audio thread renders instead.
    /// No readiness claim is based on a fixed delay alone.
    pub fn wait_ready(&mut self) -> Result<()> {
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(15);
        self.mark();
        loop {
            self.pump()?;
            if !self.advance()? {
                std::thread::sleep(std::time::Duration::from_millis(1));
                continue;
            }
            let state = self.runtime()?;
            let blocks = state["blocks"]
                .as_array()
                .ok_or_else(|| NativeError("missing runtime blocks".into()))?;
            if state["truncated"] == true {
                return Err(NativeError("native runtime exceeded bounds".into()));
            }
            let failed: Vec<String> = blocks
                .iter()
                .filter(|b| b["loadFailed"] == true)
                .filter_map(|b| b["blockId"].as_str().map(str::to_owned))
                .collect();
            if !failed.is_empty() {
                // Name each block and say whether its capture is only named.
                let chain = self.chain()?;
                let reasons: Vec<String> = failed
                    .iter()
                    .map(|id| {
                        crate::linked_captures::describe(&crate::linked_captures::classify(
                            &chain, id, None,
                        ))
                    })
                    .collect();
                return Err(NativeError(format!(
                    "native load failed: {}",
                    reasons.join("; ")
                )));
            }
            if blocks
                .iter()
                .all(|b| b["loaded"] == true && b["modelLoading"] != true)
            {
                return Ok(());
            }
            if std::time::Instant::now() >= deadline {
                return Err(NativeError("native readiness timeout".into()));
            }
            std::thread::sleep(std::time::Duration::from_millis(2));
        }
    }
    /// Like `wait_ready`, for playing a preset someone gave you: a block whose
    /// model cannot be loaded, such as one the preset only names for download
    /// from TONE3000, is removed so the rest of the chain plays. Returns the
    /// names of the removed blocks. A preset with none of its models inside is
    /// refused rather than played as a dry guitar. Editing and saving keep the
    /// strict check.
    pub fn wait_ready_without_missing(&mut self) -> Result<Vec<String>> {
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(15);
        let mut removed = Vec::new();
        self.mark();
        loop {
            self.pump()?;
            if !self.advance()? {
                std::thread::sleep(std::time::Duration::from_millis(1));
                continue;
            }
            let state = self.runtime()?;
            let blocks = state["blocks"]
                .as_array()
                .ok_or_else(|| NativeError("missing runtime blocks".into()))?;
            if state["truncated"] == true {
                return Err(NativeError("native runtime exceeded bounds".into()));
            }
            let failed: Vec<String> = blocks
                .iter()
                .filter(|b| b["loadFailed"] == true)
                .filter_map(|b| b["blockId"].as_str().map(str::to_owned))
                .collect();
            if !failed.is_empty() {
                let chain = self.chain()?;
                for id in failed {
                    removed.push(block_title(&chain, &id).unwrap_or_else(|| id.clone()));
                    self.remove_block(&id)?;
                }
                continue;
            }
            if blocks
                .iter()
                .all(|b| b["loaded"] == true && b["modelLoading"] != true)
            {
                // With nothing left the preset would only pass the dry guitar.
                if blocks.is_empty() && !removed.is_empty() {
                    return Err(NativeError(
                        "None of this preset's models are inside the file, so it cannot play here. Use a copy of the preset that includes its models."
                            .into(),
                    ));
                }
                return Ok(removed);
            }
            if std::time::Instant::now() >= deadline {
                return Err(NativeError("native readiness timeout".into()));
            }
            std::thread::sleep(std::time::Duration::from_millis(2));
        }
    }
    pub fn pump(&mut self) -> Result<()> {
        // SAFETY: !Send/!Sync and exclusive borrow retain owner-thread message dispatch.
        checked(unsafe { oxidal_t3k_pump(self.ptr.as_ptr()) })
    }
    /// Start parsing/prewarming away from the DSP owner. No chain mutation until commit.
    pub fn prepare_model(
        &mut self,
        target: &str,
        path: &std::path::Path,
        tone: &serde_json::Value,
    ) -> Result<()> {
        if target.is_empty() || target.len() > 128 || !path.is_absolute() || !path.is_file() {
            return Err(NativeError(
                "Invalid model preparation target or path".into(),
            ));
        }
        let metadata = serde_json::to_string(tone)
            .map_err(|_| NativeError("Invalid model metadata".into()))?;
        if metadata.len() > 32768 {
            return Err(NativeError("Model metadata exceeds limit".into()));
        }
        self.admit_model_metadata(&metadata)?;
        let target = string(target)?;
        let path = string(
            path.to_str()
                .ok_or_else(|| NativeError("Non-UTF8 path".into()))?,
        )?;
        let metadata = string(&metadata)?;
        // SAFETY: owner-thread handle and live NUL-terminated strings; native copies before returning.
        checked(unsafe {
            oxidal_t3k_prepare_model(
                self.ptr.as_ptr(),
                target.as_ptr(),
                path.as_ptr(),
                metadata.as_ptr(),
            )
        })
    }
    fn admit_model_metadata(&mut self, metadata: &str) -> Result<()> {
        // Admission precedes candidate preparation/commit. Reserve worst-case
        // control labels and native JSON expansion for this additional block.
        let mut controls = self.live_controls()?;
        for i in 0..5 {
            controls.push(oxidal_audio::lifecycle::LiveControl {
                target: format!("admission:{i}:{}", "x".repeat(160)),
                label: "x".repeat(256),
                display: "x".repeat(128),
                value: 0.5,
                toggle: false,
            });
        }
        let chain = serde_json::to_vec(&self.chain()?).map_err(|e| NativeError(e.to_string()))?;
        let eq = self.eq_snapshot()?;
        let eq_bytes = serde_json::to_vec(&eq)
            .map_err(|e| NativeError(e.to_string()))?
            .len();
        if !oxidal_audio::lifecycle::catalog_fits(&controls)
            || eq_bytes + 8192 > oxidal_audio::lifecycle::CATALOG_BYTES
            || chain
                .len()
                .saturating_add(metadata.len().saturating_mul(8))
                .saturating_add(65536)
                > oxidal_audio::lifecycle::PLAYBACK_FRAME_BYTES
        {
            return Err(NativeError(
                "Model exceeds the available control-state byte budget; previous sound retained"
                    .into(),
            ));
        }
        Ok(())
    }
    pub fn prepare_collection(
        &mut self,
        target: &str,
        files: &[(u64, std::path::PathBuf)],
        tone: &serde_json::Value,
    ) -> Result<()> {
        if files.len() == 1 {
            return self.prepare_model(target, &files[0].1, tone);
        }
        if files.is_empty() || target.is_empty() || target.len() > 128 {
            return Err(NativeError("Invalid collection".into()));
        }
        // Reuse metadata/control admission before replacing the pending candidate.
        // Full payload verification happens off-owner in ModelStore::preparation.
        let metadata = serde_json::to_string(tone).map_err(|e| NativeError(e.to_string()))?;
        if metadata.len() > 32768 {
            return Err(NativeError("Collection metadata exceeds limit".into()));
        }
        self.admit_model_metadata(&metadata)?;
        let paths = files
            .iter()
            .map(|(id, path)| {
                if *id == 0 || *id > i32::MAX as u64 || !path.is_absolute() || !path.is_file() {
                    return Err(NativeError("Invalid verified collection path".into()));
                }
                Ok(serde_json::json!({"id":id,"path":path}))
            })
            .collect::<Result<Vec<_>>>()?;
        let paths = serde_json::to_string(&paths).map_err(|e| NativeError(e.to_string()))?;
        if paths.len() > 262144 {
            return Err(NativeError("Collection paths exceed limit".into()));
        }
        let (target, metadata, paths) = (string(target)?, string(&metadata)?, string(&paths)?);
        // SAFETY: exclusive owner, live bounded C strings, native copies inputs.
        checked(unsafe {
            oxidal_t3k_prepare_collection(
                self.ptr.as_ptr(),
                target.as_ptr(),
                metadata.as_ptr(),
                paths.as_ptr(),
            )
        })
    }
    /// Switch an embedded local variant using the existing preparation transaction.
    /// Called by the authoring owner with capture/rollback/history, outside PCM.
    pub fn refresh_metadata(&mut self, target: &str, tone: &serde_json::Value) -> Result<()> {
        if target.is_empty()
            || target.len() > 128
            || tone["id"]
                .as_u64()
                .is_none_or(|n| n == 0 || n > i32::MAX as u64)
            || !matches!(tone["format"].as_str(), Some("nam" | "ir"))
            || tone["title"]
                .as_str()
                .is_none_or(|s| s.is_empty() || s.len() > 512 || s.chars().any(char::is_control))
        {
            return Err(NativeError("Invalid tone metadata".into()));
        }
        if tone["local"].as_bool() == Some(true) {
            return Err(NativeError(
                "Catalog details cannot replace a local tone".into(),
            ));
        }
        let mut metadata = tone.clone();
        metadata
            .as_object_mut()
            .ok_or_else(|| NativeError("Invalid tone metadata".into()))?
            .remove("local");
        metadata
            .as_object_mut()
            .ok_or_else(|| NativeError("Invalid tone metadata".into()))?
            .remove("oxidal_collection");
        metadata
            .as_object_mut()
            .ok_or_else(|| NativeError("Invalid tone metadata".into()))?
            .remove("models");
        let metadata = serde_json::to_string(&metadata).map_err(|e| NativeError(e.to_string()))?;
        if metadata.len() > 32768 {
            return Err(NativeError("Tone metadata exceeds limit".into()));
        }
        self.admit_model_metadata(&metadata)?;
        let (target, metadata) = (string(target)?, string(&metadata)?);
        // SAFETY: live exclusive owner and bounded metadata C strings. This export
        // cannot load model URLs, mutate models or run arbitrary native methods.
        checked(unsafe {
            oxidal_t3k_refresh_metadata(self.ptr.as_ptr(), target.as_ptr(), metadata.as_ptr())
        })
    }
    pub fn block_output_db(&mut self, id: &str) -> Result<[f32; 2]> {
        let id = string(id)?;
        let (mut left, mut right) = (0.0, 0.0);
        // SAFETY: the engine is exclusively owned and both outputs stay writable for the call.
        checked(unsafe {
            oxidal_t3k_block_levels(self.ptr.as_ptr(), id.as_ptr(), &mut left, &mut right)
        })?;
        if !left.is_finite() || !right.is_finite() {
            return Err(NativeError("Invalid block output levels".into()));
        }
        Ok([left, right])
    }

    pub fn spectrum(&mut self, id: &str, enabled: Option<bool>) -> Result<Vec<f64>> {
        if id.is_empty() || id.len() > 128 {
            return Err(NativeError("Invalid spectrum target".into()));
        }
        let id = string(id)?;
        let mode = enabled.map_or(-1, i32::from);
        // SAFETY: owner-exclusive handle and live bounded target/output buffers.
        let value =
            self.json(|p, b, n, w| unsafe { oxidal_t3k_spectrum(p, id.as_ptr(), mode, b, n, w) })?;
        let bins: Vec<f64> =
            serde_json::from_value(value).map_err(|e| NativeError(e.to_string()))?;
        if bins.len() != 64
            || bins
                .iter()
                .any(|b| !b.is_finite() || !(-100.0..=0.0).contains(b))
        {
            return Err(NativeError("Invalid native spectrum".into()));
        }
        Ok(bins)
    }
    pub fn select_local_model(&mut self, target: &str, model: u32) -> Result<()> {
        let model =
            i32::try_from(model).map_err(|_| NativeError("Invalid local model identity".into()))?;
        if model < 1 {
            return Err(NativeError("Invalid local model identity".into()));
        }
        let target = string(target)?;
        // SAFETY: live exclusive owner and bounded native target validation.
        checked(unsafe { oxidal_t3k_select_local(self.ptr.as_ptr(), target.as_ptr(), model) })?;
        let started = std::time::Instant::now();
        loop {
            let state = self.model_preparation(0)?;
            match state["phase"].as_str() {
                Some("ready") => {
                    self.model_preparation(1)?;
                }
                Some("applied") => return Ok(()),
                Some("failed" | "cancelled") => {
                    return Err(NativeError(
                        "Variant preparation failed; previous sound retained".into(),
                    ));
                }
                _ => (),
            }
            if started.elapsed() > std::time::Duration::from_secs(20) {
                self.model_preparation(2)?;
                return Err(NativeError("Variant preparation timed out".into()));
            }
            if state["phase"] == "applying" {
                self.advance()?;
                if self.live.is_some() {
                    std::thread::sleep(std::time::Duration::from_millis(1));
                }
            } else {
                self.pump()?;
                std::thread::sleep(std::time::Duration::from_millis(2));
            }
        }
    }
    /// Poll, commit (1), or cancel (2) the pending preparation. Commit uses a native
    /// wet-mute splice; this is not a prepared gapless engine crossfade.
    pub fn model_preparation(&mut self, action: i32) -> Result<serde_json::Value> {
        if !(0..=2).contains(&action) {
            return Err(NativeError("Invalid preparation action".into()));
        }
        // SAFETY: same bounded JSON contract and exclusive owner as other adapter calls.
        self.json(|p, b, n, w| unsafe { oxidal_t3k_preparation(p, action, b, n, w) })
    }
    pub fn load_local_model(&mut self, path: &std::path::Path) -> Result<serde_json::Value> {
        if !path.is_absolute() || !path.is_file() {
            return Err(NativeError(
                "model path must be an existing absolute file".into(),
            ));
        }
        let path = string(
            path.to_str()
                .ok_or_else(|| NativeError("non-UTF8 path".into()))?,
        )?;
        // SAFETY: bounded JSON contract; path remains live during native call.
        self.json(|p, b, n, w| unsafe { oxidal_t3k_load_model(p, path.as_ptr(), b, n, w) })
    }
}
impl Drop for Engine {
    fn drop(&mut self) {
        if self.live.is_some() {
            // The engine this handle edited owns the native processor.
            return;
        }
        // SAFETY: unique handle has not been destroyed; !Send prevents cross-thread destruction.
        if unsafe { oxidal_t3k_destroy(self.ptr.as_ptr()) } != 0 {
            // Never continue with a half-destroyed native processor.
            std::process::abort();
        }
    }
}

// Keep the control label within its byte contract while retaining full model
// metadata in the native preset. UTF-8 titles must not fail after model commit.
fn display_title(name: &str) -> &str {
    let mut end = name.len().min(128);
    while !name.is_char_boundary(end) {
        end -= 1;
    }
    &name[..end]
}

// Physical presentation follows the pinned processor and native KnobScale.h;
// values sent to DSP remain normalized, never double-converted.
pub(crate) fn parameter_label(id: &str) -> &str {
    match id {
        "inputLevel" => "Input level",
        "calibrateInput" => "Calibrate input",
        "targetLoudness" => "Target loudness",
        "outputLevel" => "Output level",
        "outputBalance" => "Stereo balance",
        "spreadEnabled" => "Spread",
        "spreadOffset" => "Spread offset",
        "spreadWobble" => "Wobble depth",
        "spreadWobbleEnabled" => "Wobble",
        "spreadCrossover" => "Crossover frequency",
        "spreadCrossoverEnabled" => "Low-band protection",
        "spreadDiffuseEnabled" => "Diffusion",
        "alignEnabled" => "Alignment",
        "alignOffset" => "Alignment offset",
        "alignWobble" => "Alignment wobble depth",
        "alignWobbleEnabled" => "Alignment wobble",
        "alignCrossover" => "Alignment crossover",
        "alignCrossoverEnabled" => "Alignment low-band protection",
        "alignDiffuseEnabled" => "Alignment diffusion",
        "chainPanLeft" => "Left chain pan",
        "chainPanRight" => "Right chain pan",
        "chainPanLinked" => "Link chain pans",
        "chainInvertLeft" => "Left polarity inversion",
        "chainInvertRight" => "Right polarity inversion",
        "pitchEnabled" => "Pitch shift",
        "pitchSemitones" => "Pitch shift amount",
        "pitchStep" => "Whole semitones",
        "pitchTonality" => "Pitch tonality",
        "pitchMix" => "Pitch mix",
        "pitchWindow" => "Pitch window",
        "toneBass" => "Bass",
        "toneMid" => "Middle",
        "toneTreble" => "Treble",
        "toneEqEnabled" => "Tone stack",
        "gateEnabled" => "Noise gate",
        "gateThreshold" => "Gate threshold",
        "gateRelease" => "Gate release",
        "gateHold" => "Gate hold",
        "gateRange" => "Gate depth",
        "inputCalibrationLevel" => "Input calibration",
        "osEnabled" => "Oversampling",
        "osFactor" => "Oversampling factor",
        _ => id,
    }
}
/// One decimal place of dB; a value that rounds to zero reads "0.0", never "-0.0".
pub(crate) fn db_display(value: f64) -> String {
    let rounded = (value * 10.0).round() / 10.0 + 0.0;
    format!("{rounded:.1} dB")
}
/// What a capture's own control shows: On or Off, decibels, or percent.
fn block_display(parameter: &str, value: f64) -> String {
    match parameter {
        "enabled" | "normalize" => if value == 1.0 { "On" } else { "Off" }.into(),
        "inputGain" | "outputGain" => db_display((value - 0.5) * 48.0),
        _ => format!("{:.1}%", value * 100.0),
    }
}
pub(crate) fn parameter_display(p: &crate::protocol::Parameter) -> String {
    if p.toggle {
        return if p.value == 0.0 {
            "Off".into()
        } else {
            "On".into()
        };
    }
    match p.id.as_str() {
        "inputLevel" | "outputLevel" => db_display((p.normalized - 0.5) * 48.0),
        "outputBalance" => db_display((p.normalized - 0.5) * 24.0),
        "spreadOffset" | "alignOffset" => {
            let ms = (p.normalized - 0.5) * 48.0;
            if ms.abs() < 0.05 {
                "0 ms".into()
            } else {
                format!("{:.1} ms {}", ms.abs(), if ms < 0.0 { "L" } else { "R" })
            }
        }
        "spreadWobble" | "alignWobble" => format!("{:.0}%", p.normalized * 100.0),
        "spreadCrossover" | "alignCrossover" => {
            format!("{:.0} Hz", 32.5 * 16.0_f64.powf(p.normalized))
        }
        "chainPanLeft" | "chainPanRight" => {
            let position = p.normalized - 0.5;
            if position.abs() < 0.0001 {
                "Center".into()
            } else {
                format!(
                    "{:.0}% {}",
                    position.abs() * 200.0,
                    if position < 0.0 { "L" } else { "R" }
                )
            }
        }
        "pitchMix" => format!("{:.0}%", p.value * 100.0),
        "pitchSemitones" => format!("{:+.1} st", p.value),
        "pitchTonality" => {
            if p.value >= 19999.0 {
                "Off".into()
            } else {
                format!("{:.0} Hz", p.value)
            }
        }
        "gateThreshold" | "gateRange" => db_display(p.value),
        "gateRelease" | "gateHold" => format!("{:.1} ms", p.value),
        "toneBass" | "toneMid" | "toneTreble" => format!("{:.1}", p.value),
        _ => p.display.clone(),
    }
}

/// The tone title of the chain block with this id, wherever it sits in the chain.
fn block_title(chain: &serde_json::Value, id: &str) -> Option<String> {
    match chain {
        serde_json::Value::Object(map) => {
            if map.get("blockId").and_then(|v| v.as_str()) == Some(id)
                && let Some(title) = map
                    .get("tone")
                    .and_then(|t| t.get("title"))
                    .and_then(|t| t.as_str())
            {
                return Some(title.to_owned());
            }
            map.values().find_map(|v| block_title(v, id))
        }
        serde_json::Value::Array(items) => items.iter().find_map(|v| block_title(v, id)),
        _ => None,
    }
}

/// The engine's own state for one block of its chain JSON: failed wins, then
/// still loading (`modelLoading`, or `loaded` explicitly false), else ready.
/// Insertion tiles have no model and so no state.
fn block_load(block: &serde_json::Value) -> Option<BlockLoad> {
    if block["kind"] == "insert" {
        return None;
    }
    Some(if block["loadFailed"] == true {
        BlockLoad::Failed
    } else if block["modelLoading"] == true || block["loaded"] == false {
        BlockLoad::Loading
    } else {
        BlockLoad::Ready
    })
}

#[cfg(test)]
mod block_load_tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn multi_core_is_local_to_one_processor_and_preserves_model_settings() {
        let mut first = Engine::new(48000.0, 64).unwrap();
        let mut second = Engine::new(48000.0, 64).unwrap();
        let original = first.chain().unwrap();
        let inherited = original["multiCore"].as_bool().unwrap();
        first.set_rig_multi_core(!inherited).unwrap();
        let changed = first.chain().unwrap();
        assert_eq!(changed["multiCore"], !inherited);
        for property in ["namSlimSizeDefault", "sampleRate"] {
            assert!(original[property].is_number());
            assert_eq!(changed[property], original[property]);
        }
        assert_eq!(second.chain().unwrap()["multiCore"], inherited);
        first.set_rig_multi_core(inherited).unwrap();
        assert_eq!(first.chain().unwrap()["multiCore"], inherited);
    }

    #[test]
    fn reports_failed_loading_ready_and_nothing_for_an_insertion_tile() {
        assert_eq!(block_load(&json!({"kind": "insert"})), None);
        assert_eq!(
            block_load(&json!({"loaded": true, "modelLoading": false, "loadFailed": true})),
            Some(BlockLoad::Failed)
        );
        // A failure outranks a block that also reports loading.
        assert_eq!(
            block_load(&json!({"loaded": false, "modelLoading": true, "loadFailed": true})),
            Some(BlockLoad::Failed)
        );
        assert_eq!(
            block_load(&json!({"loaded": false, "modelLoading": true})),
            Some(BlockLoad::Loading)
        );
        assert_eq!(
            block_load(&json!({"loaded": false})),
            Some(BlockLoad::Loading)
        );
        assert_eq!(
            block_load(&json!({"loaded": true, "modelLoading": false})),
            Some(BlockLoad::Ready)
        );
        // An older state that says nothing is not shown as loading.
        assert_eq!(block_load(&json!({"blockId": "a"})), Some(BlockLoad::Ready));
    }
}
