//! Manual bank commands never use the set list's cold-load fallback.
//! @see docs/library.md#gapless-preset-switching
use super::*;
use oxidal_engine::protocol::{RigAudioState, SceneCommand};
use oxidal_presets::{BankProfile, CatalogStore, MidiMap};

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
    let Some(action) = map
        .bank_profiles
        .iter()
        .find(|p| p.input == port)
        .and_then(|p| route(p, event.message))
    else {
        return false;
    };
    if action == Action::Ignore || event.local_program {
        return true;
    }
    let result = if !listens_on(map, event.source, channel_of(event.message).unwrap_or(0))
        || !event.origin.as_ref().is_some_and(|o| o.active_rig(shared))
    {
        Err("Start a rig before using the Gapless Bank".to_owned())
    } else {
        match action {
            Action::Scene(index) => scene_by_index(shared, index).await,
            Action::Entry(id) => switch_bank(shared, id, None).await,
            Action::Empty => Err("This program has no Gapless Bank assignment".into()),
            Action::Ignore => unreachable!(),
        }
    };
    record(shared, &result);
    true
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
    shared
        .rig_playback
        .dispatch(RigAudioCommand {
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
        })
        .await?;
    shared
        .rig_playback
        .confirm_occurrence(&control.source_revision, id, Some(&control.session))
        .await?;
    Ok(format!("Playing scene {}", scene.name))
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
    let action = RigAudioCommand {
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
    match &entry.scene {
        Some(scene) => {
            shared
                .rig_playback
                .dispatch_occurrence(action, scene.clone())
                .await?
        }
        None => shared.rig_playback.dispatch(action).await?,
    };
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
