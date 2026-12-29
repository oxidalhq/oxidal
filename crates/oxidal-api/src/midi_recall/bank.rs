// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Bank commands never use the set list's cold-load fallback.
//! @see docs/library.md#gapless-preset-switching
use super::*;
use oxidal_engine::protocol::{MorphCommand, MorphGesture, RigAudioState, SceneCommand};
use oxidal_presets::{BankProfile, CatalogStore, MidiMap};

// The worker owns the playing rig. Never carry a switch role across a stop,
// controller disconnect or change of rig, even when the browser is closed.
pub(super) fn prune(shared: &Shared, state: &RigAudioState) {
    if shared.midi_action.borrow().auto_scenes.is_empty() {
        return;
    }
    shared.midi_action.send_if_modified(|action| {
        let before = action.auto_scenes.len();
        action.auto_scenes.retain(|role| {
            state.phase == AudioPhase::Running
                && state.control.as_ref().is_some_and(|control| {
                    let midi = &control.midi;
                    control.session == role.rig_session
                        && midi
                            .input_ports
                            .iter()
                            .position(|port| port == &role.input)
                            .is_some_and(|i| {
                                if i == 0 {
                                    midi.connected
                                } else {
                                    midi.sources.get(i - 1).is_some_and(|s| s.connected)
                                }
                            })
                })
        });
        action.auto_scenes.len() != before
    });
}

fn rig_page(profile: &BankProfile, message: Message) -> Option<(u8, u8)> {
    let Message::Program { channel, program } = message else {
        return None;
    };
    let offset = program.checked_sub(profile.scenes)?;
    if channel != profile.channel || usize::from(offset) >= profile.entries.len() {
        return None;
    }
    let width = if profile.chocolate {
        4
    } else {
        profile.page_size.unwrap_or(128)
    };
    let index = offset.checked_rem(width)?;
    Some((program - index, index))
}

#[derive(Debug, PartialEq, Eq)]
enum Role {
    Normal,
    Select(u8),
    Return,
}

fn role_for(active: Option<&AutoScene>, page: Option<(u8, u8)>) -> Role {
    match (active, page) {
        (Some(role), Some((start, index))) if role.awaiting_page || start == role.page_start => {
            if role.selected == Some(index) {
                Role::Return
            } else {
                Role::Select(index)
            }
        }
        _ => Role::Normal,
    }
}

#[derive(Debug, PartialEq, Eq)]
enum Action<'a> {
    Scene(usize),
    Entry(&'a str),
    Empty,
    Ignore,
}

fn route(profile: &BankProfile, message: Message) -> Option<Action<'_>> {
    match message {
        Message::Control {
            controller: 2 | 3,
            channel,
            ..
        } if profile.chocolate && channel == profile.channel => Some(Action::Ignore),
        Message::Program { channel, program } if channel == profile.channel => {
            Some(match program.checked_sub(profile.scenes) {
                None => Action::Scene(usize::from(program)),
                Some(offset) => match profile.entries.get(usize::from(offset)) {
                    Some(Some(id)) => Action::Entry(id),
                    Some(None) => Action::Empty,
                    None => Action::Ignore,
                },
            })
        }
        _ => None,
    }
}

fn input(map: &MidiMap, source: u8) -> Option<&str> {
    let primary = map.input.as_deref()?;
    if source == 0 {
        return Some(primary);
    }
    Some(
        map.extra_inputs
            .get(usize::from(source) - 1)?
            .input
            .as_str(),
    )
}

// Direct selection has no originating MIDI port. Keep each controller on
// its own observed page. A page gesture cancels an older program observation.
fn observed_page(
    profile: &BankProfile,
    source: u8,
    midi: &oxidal_audio::midi::Status,
) -> Option<u8> {
    let last = midi.recent.iter().rev().find(|event| {
        event.source == source
            && !event.learned
            && !event.consumed
            && route(profile, event.message).is_some()
    })?;
    rig_page(profile, last.message).map(|(start, _)| start)
}

pub(crate) fn direct_selection(
    shared: &Shared,
    before: &oxidal_audio::midi::Status,
    state: &RigAudioState,
) {
    let Ok(map) = shared.midi_map.snapshot() else {
        return;
    };
    let roles = selection_roles(&map, before, state);
    if roles.is_empty()
        || shared
            .rig_playback
            .snapshot()
            .control
            .is_none_or(|live| live.session != roles[0].rig_session)
    {
        return;
    }
    shared
        .midi_action
        .send_modify(|action| action.auto_scenes = roles);
}

pub(crate) fn arm_start(
    action: &tokio::sync::watch::Sender<MidiAction>,
    map: &MidiMap,
    state: &RigAudioState,
) {
    // A fresh worker has no previous page. Its first program identifies
    // the page and must still select a scene, even if already in recent.
    let roles = selection_roles(map, &Default::default(), state);
    if !roles.is_empty() {
        action.send_modify(|a| a.auto_scenes = roles);
    }
}

fn selection_roles(
    map: &MidiMap,
    before: &oxidal_audio::midi::Status,
    state: &RigAudioState,
) -> Vec<AutoScene> {
    let Some(control) = state.control.as_ref() else {
        return vec![];
    };
    if state.phase != AudioPhase::Running
        || control.scenes.as_ref().is_none_or(|s| s.scenes.is_empty())
    {
        return vec![];
    }
    let midi = &control.midi;
    let mut roles = Vec::new();
    for profile in map.bank_profiles.iter().filter(|p| p.auto_scene) {
        let Some(i) = midi.input_ports.iter().position(|p| p == &profile.input) else {
            continue;
        };
        let source = i as u8;
        let connected = if i == 0 {
            midi.connected
        } else {
            midi.sources.get(i - 1).is_some_and(|s| s.connected)
        };
        if !connected
            || input(map, source) != Some(profile.input.as_str())
            || !listens_on(map, source, profile.channel)
        {
            continue;
        }
        let page = before
            .input_ports
            .iter()
            .position(|p| p == &profile.input)
            .and_then(|old| observed_page(profile, old as u8, before));
        roles.push(AutoScene {
            input: profile.input.clone(),
            map_revision: map.revision.clone(),
            rig_session: control.session.clone(),
            page_start: page.unwrap_or(profile.scenes),
            awaiting_page: page.is_none(),
            selected: None,
        });
    }
    roles
}

pub(super) async fn handle(shared: &Arc<Shared>, map: &MidiMap, event: &Event) -> bool {
    if map.bank_profiles.is_empty() {
        return false;
    }
    let Some(port) = input(map, event.source) else {
        return true;
    };
    // A controller may have been removed or reordered since the worker saw the event.
    if let Some(origin) = &event.origin
        && origin.port() != port
    {
        return true;
    }
    let Some(profile) = map.bank_profiles.iter().find(|p| p.input == port) else {
        return false;
    };
    let Some(action) = route(profile, event.message) else {
        return false;
    };
    if event.local_program {
        return true;
    }
    if !listens_on(map, event.source, channel_of(event.message).unwrap_or(0))
        || !event.origin.as_ref().is_some_and(|o| o.active_rig(shared))
    {
        if action != Action::Ignore {
            record(
                shared,
                &Err("Start a rig before using the Gapless Bank".to_owned()),
            );
        }
        return true;
    }
    if !profile.auto_scene {
        if action != Action::Ignore {
            record(shared, &dispatch(shared, action).await);
        }
        return true;
    }
    let page = rig_page(profile, event.message);
    let control = shared.rig_playback.snapshot().control;
    let mut active = shared
        .midi_action
        .borrow()
        .auto_scenes
        .iter()
        .find(|s| {
            s.input == port
                && s.map_revision == map.revision
                && control.as_ref().is_some_and(|c| c.session == s.rig_session)
        })
        .cloned();
    let role = role_for(active.as_ref(), page);
    let result = match role {
        Role::Select(index) => {
            let result = scene_by_index(shared, usize::from(index)).await;
            if result.is_ok()
                && let Some(last) = &mut active
            {
                if let Some((start, _)) = page {
                    last.page_start = start;
                    last.awaiting_page = false;
                }
                last.selected = Some(index);
            }
            result
        }
        Role::Return => {
            active = None;
            Ok("Rig switches select rigs again".into())
        }
        Role::Normal => {
            if action == Action::Ignore && active.is_none() {
                return true;
            }
            active = None;
            let recall = matches!(action, Action::Entry(_));
            let result = dispatch(shared, action).await;
            if recall
                && result.is_ok()
                && let Some((page_start, _)) = page
                && let Some(current) = shared.rig_playback.snapshot().control
                && current.scenes.is_some_and(|s| !s.scenes.is_empty())
            {
                active = Some(AutoScene {
                    input: port.to_owned(),
                    rig_session: current.session,
                    map_revision: map.revision.clone(),
                    awaiting_page: false,
                    page_start,
                    selected: None,
                });
            }
            result
        }
    };
    shared.midi_action.send_modify(|status| {
        status.auto_scenes.retain(|s| s.input != port);
        status.auto_scenes.extend(active);
        status.seq += 1;
        status.ok = result.is_ok();
        status.message = result.unwrap_or_else(|error| error);
    });
    true
}

async fn dispatch(shared: &Arc<Shared>, action: Action<'_>) -> Result<String, String> {
    match action {
        Action::Scene(index) => scene_by_index(shared, index).await,
        Action::Entry(id) => switch_bank(shared, id, None).await,
        Action::Empty => Err("This program has no Gapless Bank assignment".into()),
        Action::Ignore => Ok("Rig switches select rigs again".into()),
    }
}

fn playing(shared: &Shared) -> Result<RigAudioState, String> {
    if shared.captures.reamping() {
        return Err(crate::capture::REAMP_LOCKED.into());
    }
    if shared.audio_change.active() {
        return Err("Finish the audio settings trial before switching".into());
    }
    let state = shared.rig_playback.snapshot();
    if state.phase != AudioPhase::Running || state.control.is_none() || state.configured.is_none() {
        return Err("Start a rig before switching".into());
    }
    Ok(state)
}

const BUSY: &str = "Wait for the previous recall to finish";

async fn scene_by_index(shared: &Shared, index: usize) -> Result<String, String> {
    let _guard = shared.set_recall.try_lock().map_err(|_| BUSY)?;
    let state = playing(shared)?;
    let scene = state
        .control
        .as_ref()
        .and_then(|c| c.scenes.as_ref())
        .and_then(|set| set.scenes.get(index))
        .ok_or("This rig does not have that scene")?;
    select_scene(shared, &state, &scene.id).await
}

async fn select_scene(shared: &Shared, state: &RigAudioState, id: &str) -> Result<String, String> {
    let control = state.control.as_ref().ok_or("No playing rig")?;
    let scene = control
        .scenes
        .as_ref()
        .and_then(|s| s.scenes.iter().find(|row| row.id == id))
        .ok_or("This rig does not have that scene")?;
    let mut action = RigAudioCommand {
        session: state.session.clone(),
        expected_revision: state.revision,
        action: RigAudioAction::Scene {
            command: SceneCommand {
                session: control.session.clone(),
                expected_revision: control.revision,
                scene: id.into(),
                release_ms: None,
                native_bypass_preview: None,
            },
        },
    };
    let lowered = crate::rig_playback::prepare_gain(shared, &mut action, None).await?;
    let result = shared.rig_playback.dispatch_recall(action).await;
    if lowered || result.is_ok() {
        crate::boosts::follow(shared).await;
    }
    result?;
    shared
        .rig_playback
        .confirm_occurrence(&control.source_revision, id, Some(&control.session))
        .await?;
    Ok(format!("Playing scene {}", scene.name))
}

/// A sound for one part of a song. `fade_ms` is how long it blends with the
/// sound before; `song` holds the change until the backing track gets there.
pub(crate) struct SongSound<'a> {
    pub revision: &'a str,
    pub scene: Option<&'a str>,
    pub morph_target: Option<&'a str>,
    pub fade_ms: u32,
    pub song: Option<oxidal_engine::protocol::SongTime>,
}

/// Plays a loaded preset and scene for the song. Does nothing when that is
/// what plays already.
pub(crate) async fn song_sound(shared: &Shared, sound: SongSound<'_>) -> Result<(), String> {
    let _guard = shared.set_recall.try_lock().map_err(|_| BUSY)?;
    let state = playing(shared)?;
    let config = state.configured.as_ref().ok_or("No playing rig")?;
    let control = state.control.as_ref().ok_or("No playing rig")?;
    let (session, expected_revision) = (control.session.clone(), control.revision);
    let same = config.revision == sound.revision;
    if let Some(target) = sound.morph_target {
        let Some(base) = sound
            .scene
            .filter(|base| same && *base != target && control.scene.as_deref() == Some(base))
        else {
            return Err("Morph needs the saved preset version playing on its base scene".into());
        };
        let command = MorphCommand {
            session,
            expected_revision,
            base: base.into(),
            target: target.into(),
            rise_ms: sound.fade_ms.max(10),
            fall_ms: sound.fade_ms.max(10),
            gesture: MorphGesture::Gate { down: true },
        };
        return shared
            .rig_playback
            .dispatch_at(
                RigAudioCommand {
                    session: state.session.clone(),
                    expected_revision: state.revision,
                    action: RigAudioAction::Morph { command },
                },
                None,
                sound.song,
            )
            .await
            .map(|_| ());
    }
    let action = if same {
        let Some(scene) = sound
            .scene
            .filter(|id| control.morph.is_some() || control.scene.as_deref() != Some(id))
        else {
            return Ok(());
        };
        RigAudioAction::Scene {
            command: SceneCommand {
                session,
                expected_revision,
                scene: scene.into(),
                release_ms: (sound.fade_ms > 0).then_some(sound.fade_ms),
                native_bypass_preview: None,
            },
        }
    } else {
        let rate = config.stream.input.sample_rate;
        RigAudioAction::Switch {
            command: SwitchCommand {
                session,
                expected_revision,
                revision: sound.revision.into(),
                fade_frames: (rate * sound.fade_ms.max(10) / 1000).max(2),
            },
        }
    };
    let mut action = RigAudioCommand {
        session: state.session.clone(),
        expected_revision: state.revision,
        action,
    };
    // A quick change to a louder sound turns down first. In a slow one the
    // new sound starts silent, so its level can follow.
    if sound.fade_ms < 250 {
        crate::rig_playback::prepare_gain(shared, &mut action, sound.scene).await?;
    }
    let scene = sound.scene.filter(|_| !same).map(str::to_owned);
    let result = shared
        .rig_playback
        .dispatch_at(action, scene, sound.song)
        .await;
    crate::boosts::follow(shared).await;
    result?;
    // The set list stays on its song when only the sound changes.
    if !same
        && let Ok(mut cursor) = shared.set_position.lock()
        && let Some(last) = cursor.as_mut()
        && last.session == state.session
        && last.row.entry.preset.kind == LibraryKind::Rig
        && last.sound() == config.revision
    {
        last.bank_sound = Some(sound.revision.into());
    }
    Ok(())
}

pub(crate) async fn switch_bank(
    shared: &Arc<Shared>,
    id: &str,
    expected: Option<(&str, &str)>,
) -> Result<String, String> {
    let _guard = shared.set_recall.try_lock().map_err(|_| BUSY)?;
    let root = shared.config.preset_dir.clone();
    let bank = tokio::task::spawn_blocking(move || CatalogStore::open(root)?.keep_ready())
        .await
        .map_err(|_| "Could not read the Gapless Bank")?
        .map_err(|e| e.to_string())?;
    let entry = bank
        .entries
        .iter()
        .find(|e| e.id == id)
        .ok_or("This entry is no longer in the Gapless Bank")?;
    let state = playing(shared)?;
    let config = state.configured.as_ref().ok_or("No playing rig")?;
    if expected
        .is_some_and(|(target, current)| target != entry.revision || current != config.revision)
    {
        return Err("The bank or playing rig changed. Refresh and try again".into());
    }
    if entry.revision == config.revision {
        return match &entry.scene {
            None => Ok("Already playing this rig".into()),
            Some(scene) => select_scene(shared, &state, scene).await,
        };
    }
    let control = state.control.as_ref().ok_or("No playing rig")?;
    let target = control
        .prepared
        .iter()
        .find(|p| p.revision == entry.revision && p.error.is_none())
        .ok_or("This Gapless Bank rig is not ready")?;
    let fade_frames =
        (config.stream.input.sample_rate * u32::from(entry.fade_ms.unwrap_or(10)) / 1000).max(2);
    let mut action = RigAudioCommand {
        session: state.session.clone(),
        expected_revision: state.revision,
        action: RigAudioAction::Switch {
            command: SwitchCommand {
                session: control.session.clone(),
                expected_revision: control.revision,
                revision: entry.revision.clone(),
                fade_frames,
            },
        },
    };
    let lowered =
        crate::rig_playback::prepare_gain(shared, &mut action, entry.scene.as_deref()).await?;
    let result = match &entry.scene {
        Some(scene) => {
            shared
                .rig_playback
                .dispatch_occurrence(action, scene.clone())
                .await
        }
        None => shared.rig_playback.dispatch_recall(action).await,
    };
    if lowered && result.is_err() {
        crate::boosts::follow(shared).await;
    }
    let switched = result?;
    if expected.is_some() {
        direct_selection(shared, &control.midi, &switched);
    }
    // The song and its backing media do not move when only the sound changes.
    if let Ok(mut cursor) = shared.set_position.lock()
        && let Some(last) = cursor.as_mut()
        && last.session == state.session
        && last.row.entry.preset.kind == LibraryKind::Rig
        && last.sound() == config.revision
    {
        last.bank_sound = Some(entry.revision.clone());
    }
    crate::boosts::follow(shared).await;
    Ok(format!("Playing {}", target.name))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn profile() -> BankProfile {
        BankProfile {
            input: "hw:SINCO,0,0".into(),
            channel: 1,
            scenes: 4,
            entries: (0..4).map(|i| Some(format!("rig{i}"))).collect(),
            chocolate: true,
            auto_scene: false,
            page_size: None,
        }
    }
    fn pc(program: u8) -> Message {
        Message::Program {
            channel: 1,
            program,
        }
    }
    fn cc(controller: u8) -> Message {
        Message::Control {
            channel: 1,
            controller,
            value: 5,
        }
    }

    #[test]
    fn auto_scene_stays_on_the_recalled_page_until_repeat_or_page_change() {
        let mut p = profile();
        p.auto_scene = true;
        p.scenes = 0;
        p.entries.extend((4..8).map(|i| Some(format!("rig{i}"))));
        for start in [0, 4] {
            assert_eq!(
                route(&p, pc(start + 3)),
                Some(Action::Entry(format!("rig{}", start + 3).as_str()))
            );
            let mut active = AutoScene {
                input: p.input.clone(),
                map_revision: "map".into(),
                rig_session: "rig".into(),
                awaiting_page: false,
                page_start: start,
                selected: None,
            };
            let press = |s: &AutoScene, event| role_for(Some(s), rig_page(&p, event));
            assert_eq!(press(&active, pc(start)), Role::Select(0));
            active.selected = Some(0);
            assert_eq!(press(&active, pc(start + 3)), Role::Select(3));
            assert_eq!(press(&active, pc(start)), Role::Return);
            assert_eq!(press(&active, pc(4 - start)), Role::Normal);
            assert_eq!(press(&active, cc(3)), Role::Normal);
            assert_eq!(press(&active, cc(2)), Role::Normal);
            assert_eq!(role_for(None, rig_page(&p, pc(start))), Role::Normal);
        }
    }
    #[test]
    fn atlas_on_a_direct_selection_uses_the_observed_page_and_wraps_to_bank() {
        let mut p = profile();
        p.auto_scene = true;
        p.scenes = 0;
        p.entries = (0..32).map(|i| Some(format!("rig{i}"))).collect();
        let event = |source, message| oxidal_audio::midi::Observed {
            source,
            message,
            seq: 1,
            received_ms: None,
            learned: false,
            consumed: false,
        };
        let mut status = oxidal_audio::midi::Status::default();
        status.recent.extend([event(0, pc(14)), event(1, pc(29))]);
        assert_eq!(observed_page(&p, 0, &status), Some(12));
        assert_eq!(observed_page(&p, 1, &status), Some(28));
        let mut role = AutoScene {
            input: p.input.clone(),
            map_revision: "map".into(),
            rig_session: "atlas".into(),
            page_start: 28,
            awaiting_page: false,
            selected: None,
        };
        for i in 0..4 {
            assert_eq!(
                role_for(Some(&role), rig_page(&p, pc(28 + i))),
                Role::Select(i)
            );
        }
        assert_eq!(role_for(Some(&role), rig_page(&p, pc(0))), Role::Normal);
        assert_eq!(role_for(Some(&role), rig_page(&p, pc(24))), Role::Normal);
        status.recent.push(event(1, cc(3)));
        assert_eq!(observed_page(&p, 1, &status), None);
        role.awaiting_page = true;
        assert_eq!(role_for(Some(&role), rig_page(&p, pc(13))), Role::Select(1));
    }

    #[test]
    fn custom_page_offsets_respect_dedicated_scenes_and_partial_pages() {
        let mut p = profile();
        p.chocolate = false;
        p.auto_scene = true;
        p.page_size = Some(3);
        assert_eq!(rig_page(&p, pc(3)), None);
        assert_eq!(rig_page(&p, pc(6)), Some((4, 2)));
        assert_eq!(rig_page(&p, pc(7)), Some((7, 0)));
        assert_eq!(rig_page(&p, pc(8)), None);
        assert_eq!(
            rig_page(
                &p,
                Message::Program {
                    channel: 2,
                    program: 4
                }
            ),
            None
        );
        p.page_size = None;
        assert_eq!(rig_page(&p, pc(7)), Some((4, 3)));
    }

    #[test]
    fn observed_chocolate_sequence_keeps_pairs_silent_and_never_uses_set_list() {
        let p = profile();
        for program in 0..4 {
            assert_eq!(route(&p, pc(program)), Some(Action::Scene(program.into())));
        }
        assert_eq!(route(&p, cc(3)), Some(Action::Ignore));
        for program in 4..8 {
            assert_eq!(
                route(&p, pc(program)),
                Some(Action::Entry(format!("rig{}", program - 4).as_str()))
            );
        }
        assert_eq!(route(&p, cc(2)), Some(Action::Ignore));
        assert_eq!(route(&p, pc(0)), Some(Action::Scene(0)));
        for program in 8..=127 {
            assert_eq!(route(&p, pc(program)), Some(Action::Ignore));
        }
        assert_eq!(
            route(
                &p,
                Message::Program {
                    channel: 2,
                    program: 0
                }
            ),
            None
        );
        assert_eq!(route(&p, cc(1)), None);
    }
    #[test]
    fn layouts_allow_partial_pages_and_program_numbers_are_source_scoped() {
        let mut p = profile();
        p.chocolate = false;
        p.scenes = 0;
        for count in [1, 4, 6, 10] {
            p.entries = vec![Some("rig".into()); count];
            p.entries[count - 1] = None;
            assert_eq!(route(&p, pc(count as u8 - 1)), Some(Action::Empty));
            assert_eq!(route(&p, pc(count as u8)), Some(Action::Ignore));
            assert_eq!(route(&p, cc(3)), None);
        }
        p.input = "hw:Other,0,0".into();
        let map: MidiMap = serde_json::from_value(serde_json::json!({
            "revision":"r","input":"hw:SINCO,0,0","channel":1,
            "extra_inputs":[{"input":p.input,"channel":1}],
            "entries":[],"bank_profiles":[profile(),p],
        }))
        .unwrap();
        let action = |index| {
            let port = input(&map, index)?;
            let controller = map.bank_profiles.iter().find(|p| p.input == port)?;
            route(controller, pc(0))
        };
        assert_eq!(action(0), Some(Action::Scene(0)));
        assert_eq!(action(1), Some(Action::Entry("rig")));
        assert_eq!(action(2), None);
    }
}
