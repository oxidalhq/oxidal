// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Device-local Morph assignments follow an exact saved rig and scene.
//! @see docs/morph.md
use crate::{Shared, failure};
use axum::{
    Json,
    extract::{State, rejection::JsonRejection},
    http::{StatusCode, header},
    response::{IntoResponse, Response},
};
use oxidal_audio::midi::Message;
use oxidal_engine::protocol::{MorphMode, MorphProfile};
use oxidal_presets::MidiMap;
use std::{
    path::PathBuf,
    sync::{
        Arc, Mutex,
        atomic::{AtomicU64, Ordering},
    },
};

#[derive(Debug, serde::Serialize, serde::Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct MorphUpdate {
    pub session: String,
    pub base: String,
    pub profile: Option<MorphProfile>,
}

fn valid(p: &MorphProfile) -> bool {
    p.revision.len() == 64
        && p.revision.bytes().all(|b| b.is_ascii_hexdigit())
        && !p.base.is_empty()
        && p.base != p.target
        && !p.target.is_empty()
        && p.base.len() <= 128
        && p.target.len() <= 128
        && (10..=10000).contains(&p.rise_ms)
        && (10..=10000).contains(&p.fall_ms)
        && (2..=16).contains(&p.steps)
        && p.binding.as_ref().is_none_or(|b| {
            (1..=16).contains(&b.channel)
                && !b.input.is_empty()
                && b.input.len() <= 128
                && b.number <= 127
                && if b.program {
                    !matches!(p.mode, MorphMode::Expression | MorphMode::Momentary)
                        && (p.mode != MorphMode::Positions || b.number <= 124)
                } else {
                    !matches!(b.number, 0 | 32 | 120..=127) && p.mode != MorphMode::Positions
                }
        })
}

fn available(
    p: &MorphProfile,
    map: &MidiMap,
    local: Option<&oxidal_audio::midi::Settings>,
) -> bool {
    let Some(b) = &p.binding else { return true };
    let channel = b.channel;
    let listens = |input: &str, c: u8| b.input == input && (c == 0 || c == channel);
    if !map
        .input
        .as_ref()
        .is_some_and(|input| listens(input, map.channel))
        && !map
            .extra_inputs
            .iter()
            .any(|i| listens(&i.input, i.channel))
    {
        return false;
    }
    let count = if p.mode == MorphMode::Positions { 4 } else { 1 };
    (0..count).all(|i| {
        let number = b.number + i;
        let msg = if b.program {
            Message::Program {
                channel,
                program: number,
            }
        } else {
            Message::Control {
                channel,
                controller: number,
                value: 127,
            }
        };
        !map.bank_profiles.iter().any(|bank| {
            bank.input == b.input
                && bank.channel == channel
                && if b.program {
                    usize::from(number) < usize::from(bank.scenes) + bank.entries.len()
                } else {
                    bank.chocolate && matches!(number, 2 | 3)
                }
        }) && map.navigation.action(msg).is_none()
            && local.is_none_or(|s| {
                !s.bindings.iter().any(|t| {
                    if b.program {
                        t.program == Some(number)
                    } else {
                        t.controller == Some(number)
                    }
                }) && (b.program
                    || (!s.branch_bindings.iter().any(|t| t.controller == number)
                        && !s.parameter_bindings.iter().any(|t| t.controller == number)))
            })
    })
}

#[derive(Debug)]
pub(super) struct Store {
    path: PathBuf,
    profiles: Mutex<Vec<MorphProfile>>,
    pub generation: AtomicU64,
}
impl Store {
    pub fn load(path: PathBuf) -> Self {
        let profiles = std::fs::read(&path)
            .ok()
            .filter(|data| data.len() <= 512 * 1024)
            .and_then(|data| serde_json::from_slice::<Vec<MorphProfile>>(&data).ok())
            .filter(|rows| rows.len() <= 256 && rows.iter().all(valid))
            .unwrap_or_default();
        Self {
            profiles: Mutex::new(profiles),
            path,
            generation: AtomicU64::new(1),
        }
    }
    pub fn worker_profiles(&self, map: &MidiMap) -> Vec<MorphProfile> {
        self.profiles
            .lock()
            .map(|rows| {
                rows.iter()
                    .filter(|p| p.binding.is_some() && available(p, map, None))
                    .cloned()
                    .collect()
            })
            .unwrap_or_default()
    }
    /// Adds a backup's Morph settings for scenes that have none here.
    pub(crate) fn join(&self, other: &Self, apply: bool) -> Result<oxidal_presets::Joined, String> {
        const BUSY: &str = "Morph settings unavailable";
        let theirs = other.profiles.lock().map_err(|_| BUSY)?.clone();
        let mut guard = self.profiles.lock().map_err(|_| BUSY)?;
        let mut next = guard.clone();
        let mut joined = oxidal_presets::Joined::default();
        for profile in theirs {
            match next
                .iter()
                .find(|p| p.revision == profile.revision && p.base == profile.base)
            {
                None => {
                    next.push(profile);
                    joined.added += 1;
                }
                Some(own) if *own != profile => joined.kept += 1,
                Some(_) => {}
            }
        }
        if next.len() > 256 {
            return Err("This Oxidal has room for 256 Morph settings".into());
        }
        if apply && joined.added > 0 {
            self.write(&mut guard, next)?;
        }
        Ok(joined)
    }
    fn save(&self, revision: &str, update: MorphUpdate) -> Result<(), String> {
        let mut guard = self
            .profiles
            .lock()
            .map_err(|_| "Morph settings unavailable")?;
        let mut next = guard.clone();
        next.retain(|p| p.revision != revision || p.base != update.base);
        if let Some(p) = update.profile {
            next.push(p);
        }
        self.write(&mut guard, next)
    }
    fn write(&self, guard: &mut Vec<MorphProfile>, next: Vec<MorphProfile>) -> Result<(), String> {
        let data = serde_json::to_vec(&next).map_err(|e| e.to_string())?;
        if next.len() > 256 || data.len() > 512 * 1024 {
            return Err("Remove an old Morph assignment first".into());
        }
        let tmp = self.path.with_extension("json.next");
        std::fs::create_dir_all(self.path.parent().ok_or("Missing settings folder")?)
            .and_then(|()| std::fs::write(&tmp, data))
            .and_then(|()| std::fs::rename(tmp, &self.path))
            .map_err(|e| e.to_string())?;
        *guard = next;
        self.generation.fetch_add(1, Ordering::Release);
        Ok(())
    }
}
pub(super) async fn state(State(shared): State<Arc<Shared>>) -> Response {
    let revision = shared
        .rig_playback
        .snapshot()
        .control
        .map(|c| c.source_revision);
    match shared.rig_playback.morphs.profiles.lock() {
        Ok(rows) => (
            [(header::CACHE_CONTROL, "no-store")],
            Json(
                rows.iter()
                    .filter(|p| Some(&p.revision) == revision.as_ref())
                    .collect::<Vec<_>>(),
            ),
        )
            .into_response(),
        Err(_) => failure(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Morph settings unavailable",
        ),
    }
}
pub(super) async fn update(
    State(shared): State<Arc<Shared>>,
    body: Result<Json<MorphUpdate>, JsonRejection>,
) -> Response {
    if let Some(reason) = shared.protect.refuse(false) {
        return crate::protect::locked(reason).into_response();
    }
    let Ok(Json(update)) = body else {
        return failure(StatusCode::BAD_REQUEST, "Invalid Morph settings");
    };
    let rig = shared.rig_playback.snapshot();
    let Some(control) = rig
        .control
        .filter(|c| c.session == update.session && c.scene.as_ref() == Some(&update.base))
    else {
        return failure(StatusCode::CONFLICT, "Reselect your base scene");
    };
    if control
        .morph
        .as_ref()
        .is_some_and(|m| m.destination != 0.0 || m.position != 0.0)
    {
        return failure(StatusCode::CONFLICT, "Return Morph to Base first");
    }
    if let Some(p) = &update.profile {
        if !valid(p)
            || p.base != update.base
            || p.revision != control.source_revision
            || !control
                .scenes
                .as_ref()
                .is_some_and(|s| s.scenes.iter().any(|scene| scene.id == p.target))
        {
            return failure(
                StatusCode::UNPROCESSABLE_ENTITY,
                "Choose a different target and valid Morph settings",
            );
        }
        if !shared.midi_map.snapshot().is_ok_and(|map| {
            available(
                p,
                &map,
                rig.configured.as_ref().and_then(|s| s.midi.as_ref()),
            )
        }) {
            return failure(
                StatusCode::CONFLICT,
                "Choose an unused message on an enabled MIDI input and channel",
            );
        }
    }
    let store = shared.rig_playback.morphs.clone();
    match tokio::task::spawn_blocking(move || store.save(&control.source_revision, update)).await {
        Ok(Ok(())) => state(State(shared)).await,
        Ok(Err(e)) => failure(StatusCode::CONFLICT, &e),
        Err(_) => failure(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Could not save Morph settings",
        ),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use oxidal_engine::protocol::{MorphBinding, MorphGesture};
    fn profile() -> MorphProfile {
        MorphProfile {
            revision: "a".repeat(64),
            base: "clean".into(),
            target: "lead".into(),
            rise_ms: 1200,
            fall_ms: 2000,
            steps: 4,
            mode: MorphMode::Positions,
            binding: Some(MorphBinding {
                input: "hw:1,0,0".into(),
                channel: 1,
                program: true,
                number: 8,
            }),
        }
    }
    #[test]
    fn four_programs_are_scoped_and_do_not_displace_the_bank() {
        let mut p = profile();
        let map:MidiMap=serde_json::from_value(serde_json::json!({"revision":"","channel":1,"input":"hw:1,0,0","entries":[],"bank_profiles":[{"input":"hw:1,0,0","channel":1,"scenes":4,"entries":["a","b","c","d"]}]})).unwrap();
        assert!(available(&p, &map, None));
        for i in 0..4 {
            let msg = Message::Program {
                channel: 1,
                program: 8 + i,
            };
            assert_eq!(
                p.gesture("hw:1,0,0", msg),
                Some(MorphGesture::Set {
                    position: f64::from(i) / 3.0
                })
            );
            assert_eq!(p.gesture("hw:2,0,0", msg), None);
        }
        p.binding.as_mut().unwrap().number = 7;
        assert!(!available(&p, &map, None));
        p.binding.as_mut().unwrap().number = 125;
        assert!(!valid(&p));
    }
    #[test]
    fn save_restart_and_clear_one_scene() {
        let p = profile();
        let path = std::env::temp_dir().join(format!(
            "oxidal-morph-{}-{}.json",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let save = |profile| {
            Store::load(path.clone())
                .save(
                    &p.revision,
                    MorphUpdate {
                        profile,
                        base: p.base.clone(),
                        session: "test".into(),
                    },
                )
                .unwrap()
        };
        save(Some(p.clone()));
        assert_eq!(
            Store::load(path.clone()).profiles.into_inner().unwrap(),
            vec![p.clone()]
        );
        save(None);
        assert!(
            Store::load(path.clone())
                .profiles
                .into_inner()
                .unwrap()
                .is_empty()
        );
        std::fs::remove_file(path).unwrap();
    }
    #[test]
    fn pedal_and_gate_require_cc_and_preserve_release() {
        let mut p = profile();
        p.mode = MorphMode::Momentary;
        assert!(!valid(&p));
        p.binding.as_mut().unwrap().program = false;
        assert!(valid(&p));
        let msg = |value| Message::Control {
            channel: 1,
            controller: 8,
            value,
        };
        for value in [0, 63, 64, 127] {
            assert_eq!(
                p.gesture("hw:1,0,0", msg(value)),
                Some(MorphGesture::Gate { down: value >= 64 })
            );
        }
        p.mode = MorphMode::Expression;
        assert_eq!(
            p.gesture("hw:1,0,0", msg(32)),
            Some(MorphGesture::Set {
                position: 32.0 / 127.0
            })
        );
        p.mode = MorphMode::Toggle;
        assert_eq!(p.gesture("hw:1,0,0", msg(0)), None);
        assert_eq!(p.gesture("hw:1,0,0", msg(127)), Some(MorphGesture::Toggle));
    }
}
