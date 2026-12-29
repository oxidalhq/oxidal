// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

use crate::tempo_link_control;
mod state;
use crate::{PluginInfo, Port, ScalePoint, metadata_homepage, metadata_text};
pub use state::{PluginState, StatePath, StateProperty};
use std::{
    cell::RefCell,
    ffi::{CStr, CString, c_char, c_void},
    path::Path,
    ptr::NonNull,
    rc::Rc,
};
unsafe extern "C" {
    fn ox_lv2_error() -> *const c_char;
    fn ox_lv2_world(bundle: *const c_char) -> *mut c_void;
    fn ox_lv2_world_free(w: *mut c_void);
    fn ox_lv2_count(w: *mut c_void) -> u32;
    fn ox_lv2_plugin(w: *mut c_void, index: u32) -> *const c_void;
    fn ox_lv2_uri(p: *const c_void) -> *const c_char;
    fn ox_lv2_name(p: *const c_void) -> *const c_char;
    fn ox_lv2_class(w: *mut c_void, p: *const c_void) -> *const c_char;
    fn ox_lv2_author(p: *const c_void) -> *const c_char;
    fn ox_lv2_artwork_path(w: *mut c_void, p: *const c_void, bundle: i32) -> *const c_char;
    fn ox_lv2_ports(p: *const c_void) -> u32;
    fn ox_lv2_symbol(p: *const c_void, index: u32) -> *const c_char;
    fn ox_lv2_port_metadata(
        w: *mut c_void,
        p: *const c_void,
        index: u32,
        field: u32,
    ) -> *const c_char;
    fn ox_lv2_display_priority(
        w: *mut c_void,
        p: *const c_void,
        index: u32,
        priority: *mut i32,
    ) -> i32;
    fn ox_lv2_plugin_metadata(w: *mut c_void, p: *const c_void, field: u32) -> *const c_char;
    fn ox_lv2_port(
        w: *mut c_void,
        p: *const c_void,
        index: u32,
        d: *mut f32,
        lo: *mut f32,
        hi: *mut f32,
    ) -> i32;
    fn ox_lv2_supported(w: *mut c_void, p: *const c_void) -> i32;
    fn ox_lv2_scale_points(
        p: *const c_void,
        index: u32,
        values: *mut f32,
        labels: *mut c_char,
        capacity: u32,
    ) -> u32;
    fn ox_lv2_new(w: *mut c_void, p: *const c_void, rate: f64, frames: u32) -> *mut c_void;
    fn ox_lv2_free(h: *mut c_void);
    fn ox_lv2_set(h: *mut c_void, port: u32, value: f32);
    fn ox_lv2_get(h: *mut c_void, port: u32) -> f32;
    fn ox_lv2_refresh_outputs(h: *mut c_void) -> i32;
    fn ox_lv2_map(h: *mut c_void, uri: *const c_char) -> u32;
    fn ox_lv2_unmap(h: *mut c_void, id: u32) -> *const c_char;
    fn ox_lv2_atom_push(
        h: *mut c_void,
        port: u32,
        frame: u32,
        type_id: u32,
        size: u32,
        body: *const c_void,
    ) -> i32;
    fn ox_lv2_atom_event(
        h: *mut c_void,
        port: u32,
        index: u32,
        frame: *mut u32,
        type_id: *mut u32,
        size: *mut u32,
        body: *mut *const c_void,
    ) -> i32;
    fn ox_lv2_run(h: *mut c_void, l: *mut f32, r: *mut f32, frames: u32) -> i32;
}
/// "http://lv2plug.in/ns/lv2core#DelayPlugin" → "Delay", named as lv2core labels it.
fn class_label(uri: &str) -> Option<String> {
    let name = uri
        .strip_prefix("http://lv2plug.in/ns/lv2core#")?
        .strip_suffix("Plugin")?;
    let label = match name {
        "" => return None,
        "EQ" => "Equaliser",
        "ParaEQ" => "Parametric",
        "MultiEQ" => "Multiband",
        "Pitch" => "Pitch Shifter",
        other => other,
    };
    Some(label.to_owned())
}
fn text(p: *const c_char) -> Result<String, String> {
    if p.is_null() {
        return Err("Missing native string".into());
    }
    // SAFETY: all callers pass a native-owned terminated string valid until the next FFI call.
    let s = unsafe { CStr::from_ptr(p) }
        .to_str()
        .map_err(|_| "Invalid native UTF-8")?;
    if s.len() > 4096 {
        return Err("Native string too long".into());
    }
    Ok(s.to_owned())
}
fn error() -> String {
    // SAFETY: static thread-local terminated buffer, copied before any subsequent FFI call.
    text(unsafe { ox_lv2_error() }).unwrap_or_else(|_| "LV2 operation failed".into())
}
/// Only a verified scalar rollback can leave a prepared session usable.
#[derive(Debug)]
pub enum ControlError {
    LatencyRestored,
    ReadbackRestored,
    Failed(String),
}
impl From<String> for ControlError {
    fn from(reason: String) -> Self {
        Self::Failed(reason)
    }
}
impl From<&str> for ControlError {
    fn from(reason: &str) -> Self {
        Self::Failed(reason.into())
    }
}
impl std::fmt::Display for ControlError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::LatencyRestored => {
                f.write_str("This control changes latency; prepare a new graph")
            }
            Self::ReadbackRestored => {
                f.write_str("LV2 control readback differed; previous values restored")
            }
            Self::Failed(reason) => f.write_str(reason),
        }
    }
}
impl std::error::Error for ControlError {}
#[derive(Debug)]
struct Inner {
    world: NonNull<c_void>,
    /// Plugin descriptions by sample rate. lilv reads the installed plugins
    /// once when the world opens, so these stay true for its whole life.
    catalogs: RefCell<Vec<(f64, Rc<[PluginInfo]>)>>,
}
impl Drop for Inner {
    fn drop(&mut self) {
        // SAFETY: Rc keeps the world alive until every instance has been freed.
        unsafe { ox_lv2_world_free(self.world.as_ptr()) };
    }
}
/// Non-Send/Sync: discovery, preparation, processing and destruction share one owner.
#[derive(Debug, Clone)]
pub struct World(Rc<Inner>);
impl World {
    pub fn discover() -> Result<Self, String> {
        Self::open(None)
    }
    pub fn bundle(path: &Path) -> Result<Self, String> {
        let path = path.canonicalize().map_err(|e| e.to_string())?;
        if !path.is_dir() {
            return Err("Bundle must be a directory".into());
        }
        let path = CString::new(format!(
            "{}/",
            path.to_str().ok_or("Bundle path must be UTF-8")?
        ))
        .map_err(|_| "Invalid bundle path")?;
        Self::open(Some(&path))
    }
    fn open(path: Option<&CString>) -> Result<Self, String> {
        // SAFETY: optional string outlives this call; C constructs a fresh owned world.
        let ptr = unsafe { ox_lv2_world(path.map_or(std::ptr::null(), |p| p.as_ptr())) };
        Ok(Self(Rc::new(Inner {
            world: NonNull::new(ptr).ok_or_else(error)?,
            catalogs: RefCell::default(),
        })))
    }
    fn handles(&self) -> Result<Vec<*const c_void>, String> {
        // SAFETY: world is live on its owner thread; returned plugin pointers borrow it.
        let count = unsafe { ox_lv2_count(self.0.world.as_ptr()) };
        if count > 4096 {
            return Err("Plugin discovery limit exceeded".into());
        }
        (0..count)
            .map(|i| {
                // SAFETY: i is in the native collection bounds, world outlives pointer.
                let p = unsafe { ox_lv2_plugin(self.0.world.as_ptr(), i) };
                if p.is_null() {
                    Err("Plugin disappeared".into())
                } else {
                    Ok(p)
                }
            })
            .collect()
    }
    pub fn plugins(&self, rate: f64) -> Result<Vec<PluginInfo>, String> {
        self.describe_plugins(rate, |_| None)
    }
    /// The same descriptions as `plugins`, read once for each sample rate and
    /// then shared. A bank checks every rig against one list.
    pub fn catalog(&self, rate: f64) -> Result<Rc<[PluginInfo]>, String> {
        if let Some((_, known)) = self
            .0
            .catalogs
            .borrow()
            .iter()
            .find(|(known, _)| *known == rate)
        {
            return Ok(known.clone());
        }
        let catalog: Rc<[PluginInfo]> = self.plugins(rate)?.into();
        self.0.catalogs.borrow_mut().push((rate, catalog.clone()));
        Ok(catalog)
    }
    #[cfg(feature = "worker")]
    pub fn installed_catalog(
        &self,
        rate: f64,
        owners: &oxidal_device::packs::ManifestOwners,
    ) -> Result<Vec<PluginInfo>, String> {
        self.describe_plugins(rate, |plugin| {
            owners.pack_for(self.bundle_path(plugin)?.as_path())
        })
    }
    fn describe_plugins(
        &self,
        rate: f64,
        owner: impl Fn(*const c_void) -> Option<&'static str>,
    ) -> Result<Vec<PluginInfo>, String> {
        self.handles()?
            .into_iter()
            .map(|p| {
                let mut info = self.describe(p, rate)?;
                info.artwork = self.thumbnail(p).is_some();
                info.pack_id = owner(p).map(str::to_owned);
                Ok(info)
            })
            .collect()
    }
    fn thumbnail(&self, p: *const c_void) -> Option<Vec<u8>> {
        // SAFETY: the plugin borrows this world and each result is copied before the next call.
        let path = unsafe { text(ox_lv2_artwork_path(self.0.world.as_ptr(), p, 0)) }.ok()?;
        crate::artwork::read(&self.bundle_path(p)?, Path::new(&path))
    }
    fn bundle_path(&self, p: *const c_void) -> Option<std::path::PathBuf> {
        // SAFETY: p borrows this world and Rust immediately copies the decoded path.
        unsafe { text(ox_lv2_artwork_path(self.0.world.as_ptr(), p, 1)) }
            .ok()
            .map(Into::into)
    }
    pub fn artwork(&self, uri: &str) -> Result<Option<Vec<u8>>, String> {
        for p in self.handles()? {
            // SAFETY: this handle borrows the live plugin collection.
            if unsafe { text(ox_lv2_uri(p)) }? == uri {
                return Ok(self.thumbnail(p));
            }
        }
        Ok(None)
    }
    fn describe(&self, p: *const c_void, rate: f64) -> Result<PluginInfo, String> {
        if !rate.is_finite() || !(8000.0..=192000.0).contains(&rate) {
            return Err("Invalid sample rate".into());
        }
        // SAFETY: p came from this world's live plugin collection; metadata is read-only.
        let (uri, count, supported) = unsafe {
            (
                text(ox_lv2_uri(p))?,
                ox_lv2_ports(p),
                ox_lv2_supported(self.0.world.as_ptr(), p),
            )
        };
        let mut unsupported = (supported != 0).then(error);
        // SAFETY: p borrows this live world; immediately copy the native name.
        let name = unsafe { text(ox_lv2_name(p)) }.unwrap_or_else(|_| uri.clone());
        // SAFETY: as above; both strings are copied before the next metadata call.
        let category = unsafe { text(ox_lv2_class(self.0.world.as_ptr(), p)) }
            .ok()
            .and_then(|uri| class_label(&uri));
        let author = unsafe { text(ox_lv2_author(p)) }.ok();
        // SAFETY: plugin borrows this live world; copy each bounded thread-local result immediately.
        let comment = metadata_text(
            unsafe { text(ox_lv2_plugin_metadata(self.0.world.as_ptr(), p, 0)) }.ok(),
            4096,
            true,
        );
        // SAFETY: same live plugin and immediate owned copy; only admitted HTTP(S) links survive.
        let homepage = metadata_homepage(
            unsafe { text(ox_lv2_plugin_metadata(self.0.world.as_ptr(), p, 1)) }.ok(),
        );
        if !(1..=128).contains(&count) {
            return Ok(PluginInfo {
                name,
                uri,
                category,
                author,
                comment,
                homepage,
                artwork: false,
                pack_id: None,
                ports: vec![],
                unsupported: Some("Port count outside 1–128".into()),
            });
        }
        let mut ports = Vec::new();
        for i in 0..count {
            let (mut d, mut lo, mut hi) = (0.0, 0.0, 0.0);
            // SAFETY: validated index and writable out scalars; strings copied while world is live.
            let (f, symbol) = unsafe {
                (
                    ox_lv2_port(self.0.world.as_ptr(), p, i, &mut d, &mut lo, &mut hi),
                    text(ox_lv2_symbol(p, i))?,
                )
            };
            if f < 0 {
                return Err(error());
            }
            if f & 64 != 0 {
                d *= rate as f32;
                lo *= rate as f32;
                hi *= rate as f32;
            }
            let metadata = |field, limit| {
                // SAFETY: valid plugin/index while its world is alive; copy before the next FFI call.
                metadata_text(
                    unsafe { text(ox_lv2_port_metadata(self.0.world.as_ptr(), p, i, field)) }.ok(),
                    limit,
                    false,
                )
            };
            let name = metadata(0, 256);
            let unit = metadata(1, 32);
            let unit_uri = metadata(2, 4096);
            let group_uri = metadata(4, 4096);
            let group_symbol = metadata(5, 256);
            let group = if group_uri.is_some() || group_symbol.is_some() {
                metadata(3, 256).or_else(|| group_symbol.clone())
            } else {
                None
            };
            let mut priority = 0;
            // SAFETY: valid metadata index and writable scalar; this query does not instantiate code.
            let display_priority =
                (unsafe { ox_lv2_display_priority(self.0.world.as_ptr(), p, i, &mut priority) }
                    != 0)
                    .then_some(priority);
            let mut port = Port {
                index: i,
                symbol,
                name,
                unit,
                unit_uri,
                group,
                group_uri,
                group_symbol,
                display_priority,
                enumeration: f & 2048 != 0,
                not_on_gui: f & 4096 != 0,
                audio: f & 1 != 0,
                control: f & 2 != 0,
                atom: f & 512 != 0,
                input: f & 4 != 0,
                output: f & 8 != 0,
                integer: f & 16 != 0,
                toggled: f & 32 != 0,
                logarithmic: f & 128 != 0,
                latency: f & 256 != 0,
                minimum: lo.is_finite().then_some(lo),
                maximum: hi.is_finite().then_some(hi),
                default: d.is_finite().then_some(d),
                scale_points: Vec::new(),
            };
            if port.control && port.input {
                let mut values = [0.0f32; ScalePoint::LIMIT];
                let mut labels = [0 as c_char; ScalePoint::LIMIT * 65];
                // SAFETY: validated index; buffers hold LIMIT values and 65-byte label slots.
                let n = unsafe {
                    ox_lv2_scale_points(
                        p,
                        i,
                        values.as_mut_ptr(),
                        labels.as_mut_ptr(),
                        ScalePoint::LIMIT as u32,
                    )
                } as usize;
                let raw = (0..n.min(ScalePoint::LIMIT))
                    .filter_map(|k| {
                        // SAFETY: C wrote a NUL-terminated label of at most 64 bytes in slot k.
                        let label = unsafe { CStr::from_ptr(labels[k * 65..].as_ptr()) };
                        Some((values[k], label.to_str().ok()?.to_owned()))
                    })
                    .collect();
                port.scale_points = ScalePoint::bounded(raw, port.minimum, port.maximum);
            }
            if u8::from(port.audio) + u8::from(port.control) + u8::from(port.atom) != 1
                || port.input == port.output
                || f & 1024 != 0
            {
                unsupported = Some("Unsupported port class or direction".into());
            }
            if port.control
                && port.input
                && (port.range().is_err()
                    || port.default.is_none_or(|d| port.normalize(d).is_err()))
            {
                unsupported = Some("Unsupported bounded control metadata".into());
            }
            ports.push(port);
        }
        if ports.iter().filter(|p| p.latency).count() > 1
            || ports.iter().any(|p| p.latency && (!p.control || !p.output))
        {
            unsupported = Some("Latency needs one output control port".into());
        }
        let ins = ports.iter().filter(|p| p.audio && p.input).count();
        let outs = ports.iter().filter(|p| p.audio && p.output).count();
        if ins != outs || !(1..=2).contains(&ins) {
            unsupported = Some("Require mono/mono or stereo/stereo audio".into());
        }
        Ok(PluginInfo {
            name,
            uri,
            category,
            author,
            comment,
            homepage,
            artwork: false,
            pack_id: None,
            ports,
            unsupported,
        })
    }
}
#[derive(Debug)]
struct Instance {
    ptr: NonNull<c_void>,
    _world: World,
}
impl Instance {
    fn new(world: &World, p: *const c_void, rate: f64, frames: u32) -> Result<Self, String> {
        // SAFETY: plugin belongs to world; C validates frame/rate and owns all connected buffers/features.
        let ptr = unsafe { ox_lv2_new(world.0.world.as_ptr(), p, rate, frames) };
        Ok(Self {
            ptr: NonNull::new(ptr).ok_or_else(error)?,
            _world: world.clone(),
        })
    }
}
impl Drop for Instance {
    fn drop(&mut self) {
        // SAFETY: sole instance owner; C deactivates/frees before World field drops.
        unsafe { ox_lv2_free(self.ptr.as_ptr()) };
    }
}
/// Copied message from one processing cycle. URIDs inside structured bodies
/// remain instance-local; this is not a portable state serialization format.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AtomEvent {
    pub frame: u32,
    pub type_uri: String,
    pub body: Vec<u8>,
}

/// A checked set of writable port values for one prepared plugin.
#[derive(Debug)]
pub struct PluginDefaults(Vec<(u32, f32)>);

impl PluginDefaults {
    pub fn values(&self) -> &[(u32, f32)] {
        &self.0
    }
}

/// Prepared stereo processor. Mono effects use two independent instances, preserving stereo history.
#[derive(Debug)]
pub struct Plugin {
    left: Instance,
    right: Option<Instance>,
    info: Box<PluginInfo>,
    frames: usize,
    rate: f64,
    failed: bool,
    channels: usize,
    latency_port: Option<u32>,
    prepared_latency: Option<u32>,
    host_tempo: [Option<(u32, f32)>; 2],
}
impl Plugin {
    /// Map an Atom URI between processing calls. IDs belong to this instance.
    pub fn map_atom_uri(&mut self, uri: &str) -> Result<u32, String> {
        if self.failed || self.right.is_some() || uri.is_empty() || uri.len() >= 256 {
            return Err("Invalid Atom mapping request".into());
        }
        let uri = CString::new(uri).map_err(|_| "Invalid Atom URI")?;
        // SAFETY: live exclusive owner, NUL-terminated URI copied into host storage.
        let id = unsafe { ox_lv2_map(self.left.ptr.as_ptr(), uri.as_ptr()) };
        if id == 0 {
            return Err("LV2 URID map capacity exceeded".into());
        }
        Ok(id)
    }
    /// Queue a copied event for the next nonzero processing cycle. Call on the
    /// instance owner between blocks; no network or filesystem work happens here.
    pub fn queue_atom(
        &mut self,
        port: u32,
        frame: u32,
        type_uri: &str,
        body: &[u8],
    ) -> Result<(), String> {
        if self.failed
            || body.len() > 16384
            || !self
                .info
                .ports
                .get(port as usize)
                .is_some_and(|p| p.atom && p.input)
        {
            return Err("Invalid Atom input request".into());
        }
        let type_id = self.map_atom_uri(type_uri)?;
        // SAFETY: owner serializes calls; body is readable for its exact length.
        // C checks port, timestamp and capacity before copying any bytes.
        if unsafe {
            ox_lv2_atom_push(
                self.left.ptr.as_ptr(),
                port,
                frame,
                type_id,
                body.len() as u32,
                body.as_ptr().cast(),
            )
        } != 0
        {
            return Err(error());
        }
        Ok(())
    }
    /// Copy output messages before the next process call. This allocates and is
    /// intended for the non-real-time owner/control path, not an audio callback.
    pub fn atom_events(&self, port: u32) -> Result<Vec<AtomEvent>, String> {
        if self.failed || self.right.is_some() {
            return Err("Unavailable Atom output".into());
        }
        let mut events = Vec::new();
        loop {
            let (mut frame, mut type_id, mut size, mut body) = (0, 0, 0, std::ptr::null());
            // SAFETY: live owner; out pointers are valid, C validates the complete
            // sequence and returns a borrowed payload within its allocated buffer.
            let status = unsafe {
                ox_lv2_atom_event(
                    self.left.ptr.as_ptr(),
                    port,
                    events.len() as u32,
                    &mut frame,
                    &mut type_id,
                    &mut size,
                    &mut body,
                )
            };
            if status < 0 {
                return Err(error());
            }
            if status == 0 {
                return Ok(events);
            }
            // SAFETY: host-owned URID string and validated payload remain live;
            // immutable owner prevents another process call while copying them.
            let (type_uri, body) = unsafe {
                (
                    text(ox_lv2_unmap(self.left.ptr.as_ptr(), type_id))?,
                    std::slice::from_raw_parts(body.cast::<u8>(), size as usize).to_vec(),
                )
            };
            events.push(AtomEvent {
                frame,
                type_uri,
                body,
            });
        }
    }
    pub fn configuration(&self) -> (f64, usize) {
        (self.rate, self.frames)
    }
    pub fn info(&self) -> &PluginInfo {
        &self.info
    }
    /// Compatibility stereo host: mono plugins use two independent instances.
    pub fn new(world: &World, uri: &str, rate: f64, frames: usize) -> Result<Self, String> {
        Self::instantiate(world, uri, rate, frames, true)
    }
    /// Match the discovered audio ports exactly. A mono plugin owns one instance
    /// and must be called through process_mono; no hidden stereo duplication.
    pub fn new_ports(world: &World, uri: &str, rate: f64, frames: usize) -> Result<Self, String> {
        Self::instantiate(world, uri, rate, frames, false)
    }
    pub fn channels(&self) -> usize {
        self.channels
    }
    fn instantiate(
        world: &World,
        uri: &str,
        rate: f64,
        frames: usize,
        stereo: bool,
    ) -> Result<Self, String> {
        if frames == 0 || frames > 2048 {
            return Err("Require fixed frames 1–2048".into());
        }
        for p in world.handles()? {
            let info = world.describe(p, rate)?;
            if info.uri != uri {
                continue;
            }
            if let Some(reason) = &info.unsupported {
                return Err(reason.clone());
            }
            let mono = info.ports.iter().filter(|p| p.audio && p.input).count() == 1;
            let latency_port = info.ports.iter().find(|p| p.latency).map(|p| p.index);
            if stereo && info.ports.iter().any(|p| p.atom) {
                return Err(
                    "Atom effects require declared-port hosting and message/state authoring".into(),
                );
            }
            if stereo && latency_port.is_some() {
                return Err("Latency-reporting effects require the mixed-chain host".into());
            }
            return Ok(Self {
                left: Instance::new(world, p, rate, frames as u32)?,
                right: if mono && stereo {
                    Some(Instance::new(world, p, rate, frames as u32)?)
                } else {
                    None
                },
                info: Box::new(info),
                frames,
                rate,
                failed: false,
                channels: if mono && !stereo { 1 } else { 2 },
                latency_port,
                prepared_latency: None,
                host_tempo: [None; 2],
            });
        }
        Err("LV2 URI not discovered".into())
    }
    /// Resolve the reported frame delay after applying saved controls, without
    /// consuming audio or resetting plugin histories. Dynamic changes need a new plan.
    pub fn prepare_latency(&mut self) -> Result<u32, String> {
        if self.failed {
            return Err("Failed plugin must be recreated".into());
        }
        if self.latency_port.is_some()
            && let Err(error) = self.refresh_outputs()
        {
            self.failed = true;
            return Err(error);
        }
        let frames = self.latency_frames()?;
        if self.prepared_latency.is_some_and(|old| old != frames) {
            return Err("Plugin latency changed; prepare a new graph".into());
        }
        self.prepared_latency = Some(frames);
        Ok(frames)
    }
    pub fn latency_frames(&self) -> Result<u32, String> {
        let Some(port) = self.latency_port else {
            return Ok(0);
        };
        let frames = self.value(port)?;
        if frames < 0.0 || frames.fract() != 0.0 || f64::from(frames) > f64::from(u32::MAX) {
            return Err("Invalid reported LV2 latency".into());
        }
        Ok(frames as u32)
    }
    fn refresh_outputs(&mut self) -> Result<(), String> {
        // SAFETY: live activated instance, all buffers connected, serialized owner.
        // Latent plugins must tolerate the core run(0) special case.
        if unsafe { ox_lv2_refresh_outputs(self.left.ptr.as_ptr()) } != 0 {
            return Err(error());
        }
        Ok(())
    }
    fn check_latency(&self) -> Result<(), String> {
        if self.latency_port.is_none() {
            return Ok(());
        }
        if self.prepared_latency != Some(self.latency_frames()?) {
            return Err("Plugin latency changed or was not prepared".into());
        }
        Ok(())
    }
    pub fn set(&mut self, index: u32, value: f32) -> Result<f32, String> {
        self.set_control(index, value).map_err(|e| e.to_string())
    }
    pub fn set_control(&mut self, index: u32, value: f32) -> Result<f32, ControlError> {
        self.write_controls(&[(index, value)], &mut [[0.0; 2]], false)?;
        Ok(value)
    }

    /// Defaults for the complete set of controls shown for this live instance.
    pub fn factory_defaults(&self) -> Result<PluginDefaults, String> {
        if self.failed {
            return Err("Failed plugin must be recreated".into());
        }
        let defaults = self
            .info
            .ports
            .iter()
            .filter(|port| {
                port.control && port.input && !port.output && !port.latency && !port.not_on_gui
            })
            .map(|port| {
                if self
                    .info
                    .ports
                    .iter()
                    .any(|other| other.index != port.index && other.symbol == port.symbol)
                {
                    return Err("Duplicate LV2 control identity".into());
                }
                let value = port.default.ok_or("Missing LV2 factory default")?;
                port.validate_value(value, true)?;
                Ok((port.index, value))
            })
            .collect::<Result<Vec<_>, String>>()?;
        if defaults.is_empty() || defaults.len() > 128 {
            return Err("No complete set of visible LV2 defaults".into());
        }
        Ok(PluginDefaults(defaults))
    }

    /// Resolves every saved symbol on the exact running effect before any write.
    pub fn named_settings(
        &self,
        uri: &str,
        settings: &std::collections::BTreeMap<String, f32>,
    ) -> Result<PluginDefaults, String> {
        if self.info.uri != uri || !crate::supports_named_settings(uri) {
            return Err("The saved settings belong to another effect".into());
        }
        let mut values = self.factory_defaults()?;
        if values.0.len() != settings.len() {
            return Err("The settings do not cover this effect's complete control layout".into());
        }
        for (index, value) in &mut values.0 {
            let port = &self.info.ports[*index as usize];
            let saved = *settings
                .get(&port.symbol)
                .ok_or("Missing saved effect control")?;
            port.validate_value(saved, true)?;
            *value = saved;
        }
        Ok(values)
    }
    /// Keeps the existing defaults operation on the same checked batch write.
    pub fn write_defaults(&mut self, defaults: &PluginDefaults) -> Result<(), ControlError> {
        self.write_values(defaults)
    }
    /// The processor owner stages and confirms all ports before publishing.
    /// Both mono instances are included when this is a dual-mono processor.
    pub fn write_values(&mut self, controls: &PluginDefaults) -> Result<(), ControlError> {
        let values = controls.values();
        let mut previous = [[0.0; 2]; 128];
        let prior = previous
            .get_mut(..values.len())
            .ok_or("Too many LV2 defaults")?;
        self.write_controls(values, prior, true)
    }

    pub fn healthy(&self) -> bool {
        !self.failed
    }

    fn write_controls(
        &mut self,
        values: &[(u32, f32)],
        previous: &mut [[f32; 2]],
        exact_enum: bool,
    ) -> Result<(), ControlError> {
        if self.failed {
            return Err("Failed plugin must be recreated".into());
        }
        if values.is_empty() {
            return Err("No LV2 controls to write".into());
        }
        for (i, (&(index, value), prior)) in values.iter().zip(previous.iter_mut()).enumerate() {
            let port = self.info.ports.get(index as usize).ok_or("Unknown port")?;
            if port.index != index || values[..i].iter().any(|(other, _)| *other == index) {
                return Err("Invalid or duplicate LV2 control port".into());
            }
            port.validate_value(value, exact_enum)?;
            *prior = self.channel_values(index)?;
        }

        for &(index, value) in values {
            self.write_channels(index, [value; 2]);
        }
        let validation =
            self.verify_control_write(values.iter().map(|&(index, value)| (index, [value; 2])));
        if let Err(reason) = validation {
            for (&(index, _), &prior) in values.iter().zip(previous.iter()) {
                self.write_channels(index, prior);
            }
            if self
                .verify_control_write(
                    values
                        .iter()
                        .zip(previous.iter())
                        .map(|(&(index, _), &prior)| (index, prior)),
                )
                .is_err()
            {
                self.failed = true;
                return Err(
                    "LV2 control rollback could not be verified; recreate the graph".into(),
                );
            }
            return Err(reason);
        }
        Ok(())
    }

    fn verify_control_write(
        &mut self,
        values: impl Iterator<Item = (u32, [f32; 2])>,
    ) -> Result<(), ControlError> {
        if self.latency_port.is_some()
            && self.prepared_latency.is_some()
            && (self.refresh_outputs().is_err() || self.check_latency().is_err())
        {
            return Err(ControlError::LatencyRestored);
        }
        for (port, value) in values {
            if self.channel_values(port).ok() != Some(value) {
                return Err(ControlError::ReadbackRestored);
            }
        }
        Ok(())
    }

    fn write_channels(&mut self, index: u32, [left, right]: [f32; 2]) {
        // SAFETY: the owner validated an exact connected input port on both instances.
        unsafe {
            ox_lv2_set(self.left.ptr.as_ptr(), index, left);
            if let Some(instance) = &self.right {
                ox_lv2_set(instance.ptr.as_ptr(), index, right);
            }
        }
    }

    fn channel_values(&self, index: u32) -> Result<[f32; 2], String> {
        let left = self.value(index)?;
        // SAFETY: value checked the same connected port layout shared by both instances.
        let right = self.right.as_ref().map_or(left, |instance| unsafe {
            ox_lv2_get(instance.ptr.as_ptr(), index)
        });
        if !right.is_finite() {
            return Err("Nonfinite control output".into());
        }
        Ok([left, right])
    }

    pub fn value(&self, index: u32) -> Result<f32, String> {
        if !self
            .info
            .ports
            .get(index as usize)
            .is_some_and(|p| p.control)
        {
            return Err("Not a control port".into());
        }
        // SAFETY: valid connected scalar port, instance live on owner thread.
        let value = unsafe { ox_lv2_get(self.left.ptr.as_ptr(), index) };
        if value.is_finite() {
            Ok(value)
        } else {
            Err("Nonfinite control output".into())
        }
    }
    /// Only the shipped effects with independently qualified BPM and division
    /// processing receive the shared tempo. Authored control state remains live.
    pub fn set_host_tempo(&mut self, bpm: Option<f32>, tap_note: Option<crate::TapNote>) {
        self.host_tempo = [None; 2];
        let Some(bpm) = bpm.filter(|v| (40.0..=240.0).contains(v)) else {
            return;
        };
        if tempo_link_control(&self.info.uri).is_none() {
            return;
        }
        let port = |symbol, minimum, maximum| {
            self.info
                .ports
                .iter()
                .find(|port| {
                    port.symbol == symbol
                        && port.control
                        && port.input
                        && !port.output
                        && port.minimum == Some(minimum)
                        && port.maximum == Some(maximum)
                })
                .map(|port| port.index)
        };
        self.host_tempo[0] = port("bpm", 40.0, 240.0).map(|index| (index, bpm));
        if self.host_tempo[0].is_some()
            && matches!(
                self.info.uri.as_str(),
                "urn:oxidal:plugin:echo#mono" | "urn:oxidal:plugin:echo#stereo"
            )
            && let Some(note) = tap_note
        {
            self.host_tempo[1] =
                port("division", 0.0, 12.0).map(|index| (index, f32::from(note.echo_division())));
        }
    }

    /// Seconds between this effect's repeats, at the tempo it plays now.
    pub fn echo_gap_seconds(&self) -> Option<f32> {
        crate::echo_gap_seconds(&self.info.uri, |symbol| {
            let port = self.info.ports.iter().find(|p| p.symbol == symbol)?;
            self.host_tempo
                .iter()
                .flatten()
                .find(|(index, _)| *index == port.index)
                .map(|(_, value)| *value)
                .or_else(|| self.value(port.index).ok())
        })
    }

    fn begin_host_tempo(&mut self) -> [Option<(u32, [f32; 2])>; 2] {
        self.host_tempo.map(|setting| {
            let (port, value) = setting?;
            let authored = self.channel_values(port).ok()?;
            self.write_channels(port, [value; 2]);
            Some((port, authored))
        })
    }

    pub fn process_mono(&mut self, samples: &mut [f32]) -> Result<(), String> {
        if self.failed {
            samples.fill(0.0);
            return Err("Failed plugin must be recreated".into());
        }
        if self.channels != 1
            || samples.len() != self.frames
            || samples.iter().any(|v| !v.is_finite())
        {
            samples.fill(0.0);
            return Err("Invalid fixed mono buffer or plugin layout".into());
        }
        if let Err(reason) = self.check_latency() {
            samples.fill(0.0);
            return Err(reason);
        }
        // SAFETY: new_ports admitted exactly one input/output port and no right
        // instance. The C bridge never dereferences right for this mono layout;
        // samples is exclusive, finite, and has the instantiated frame count.
        let authored_tempo = self.begin_host_tempo();
        let status = unsafe {
            ox_lv2_run(
                self.left.ptr.as_ptr(),
                samples.as_mut_ptr(),
                std::ptr::null_mut(),
                self.frames as u32,
            )
        };
        let result = if status != 0 {
            Err(error())
        } else {
            self.check_latency()
        };
        for (port, authored) in authored_tempo.into_iter().flatten() {
            self.write_channels(port, authored);
        }
        if let Err(reason) = result {
            self.failed = true;
            samples.fill(0.0);
            return Err(reason);
        }
        Ok(())
    }
    pub fn process(&mut self, left: &mut [f32], right: &mut [f32]) -> Result<(), String> {
        if self.failed {
            left.fill(0.0);
            right.fill(0.0);
            return Err("Failed plugin must be recreated".into());
        }
        if self.channels != 2
            || left.len() != self.frames
            || right.len() != self.frames
            || left.iter().chain(right.iter()).any(|x| !x.is_finite())
        {
            return Err("Invalid fixed stereo buffer".into());
        }
        if let Err(reason) = self.check_latency() {
            left.fill(0.0);
            right.fill(0.0);
            return Err(reason);
        }
        // SAFETY: both slices are exclusive, live, and exact declared size. C owns stable port buffers.
        let authored_tempo = self.begin_host_tempo();
        let first = unsafe {
            ox_lv2_run(
                self.left.ptr.as_ptr(),
                left.as_mut_ptr(),
                right.as_mut_ptr(),
                self.frames as u32,
            )
        };
        let second = if first == 0 {
            if let Some(r) = &self.right {
                // SAFETY: mono run reads/writes only its left argument. Distinct slices remain live.
                unsafe {
                    ox_lv2_run(
                        r.ptr.as_ptr(),
                        right.as_mut_ptr(),
                        left.as_mut_ptr(),
                        self.frames as u32,
                    )
                }
            } else {
                0
            }
        } else {
            first
        };
        let result = if second != 0 {
            Err(error())
        } else {
            self.check_latency()
        };
        for (port, authored) in authored_tempo.into_iter().flatten() {
            self.write_channels(port, authored);
        }
        if let Err(reason) = result {
            self.failed = true;
            left.fill(0.0);
            right.fill(0.0);
            Err(reason)
        } else {
            Ok(())
        }
    }
}
#[cfg(test)]
mod class_tests {
    #[test]
    fn lv2core_classes_read_as_player_labels() {
        let core = |c: &str| super::class_label(&format!("http://lv2plug.in/ns/lv2core#{c}"));
        assert_eq!(core("DelayPlugin").as_deref(), Some("Delay"));
        assert_eq!(core("EQPlugin").as_deref(), Some("Equaliser"));
        assert_eq!(core("PitchPlugin").as_deref(), Some("Pitch Shifter"));
        assert_eq!(core("Plugin"), None);
        assert_eq!(super::class_label("http://example.org/DelayPlugin"), None);
    }
}
