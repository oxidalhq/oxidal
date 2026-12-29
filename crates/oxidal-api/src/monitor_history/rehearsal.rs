// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.
//! Sample the follower's plan separately from the sound the worker reported.
//! Keep no titles, message text, file paths, raw MIDI or audio.
use super::Journal;
use crate::{
    midi_recall::MidiAction,
    player::{PlayerSnapshot, PlayerState},
    song_timeline::TimelineChange,
};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct PlannedCue {
    pub timeline_revision: u32,
    pub at_ms: u32,
    pub preset_revision: String,
    pub scene: Option<String>,
    pub rest: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Rehearsal {
    pub track: Option<String>,
    pub state: PlayerState,
    pub frame: u64,
    pub rate: Option<u32>,
    pub level_db: f32,
    pub notice: bool,
    pub underruns: u64,
    pub planned: Option<PlannedCue>,
    pub midi_sequence: u64,
    pub last_midi_ok: Option<bool>,
}

impl Journal {
    // Called by the follower. Allocate only on a change of target.
    pub(crate) fn observe_cue(&self, track: &str, revision: u32, change: Option<&TimelineChange>) {
        self.cue.send_if_modified(|active| {
            let Some(change) = change else {
                return active.take().is_some();
            };
            if active.as_ref().is_some_and(|(id, cue)| {
                id == track && cue.timeline_revision == revision && cue.at_ms == change.at_ms
            }) {
                return false;
            }
            *active = Some((
                track.to_owned(),
                PlannedCue {
                    timeline_revision: revision,
                    at_ms: change.at_ms,
                    preset_revision: change.preset.revision.clone(),
                    scene: change.scene.clone(),
                    rest: change.rest,
                },
            ));
            true
        });
    }

    pub(super) fn rehearsal(&self, player: &PlayerSnapshot, midi: &MidiAction) -> Rehearsal {
        let track = player.track.as_ref();
        let planned = self.cue.borrow().as_ref().and_then(|(id, cue)| {
            (player.state == PlayerState::Playing
                && track.is_some_and(|t| {
                    t.id == *id
                        && u128::from(cue.at_ms) * u128::from(t.rate)
                            <= u128::from(player.frame) * 1000
                }))
            .then(|| cue.clone())
        });
        Rehearsal {
            track: track.map(|t| t.id.clone()),
            state: player.state,
            frame: player.frame,
            rate: track.map(|t| t.rate),
            level_db: player.level_db,
            notice: player.notice.is_some(),
            underruns: player.underruns,
            planned,
            midi_sequence: midi.seq,
            last_midi_ok: (midi.seq != 0).then_some(midi.ok),
        }
    }
}

impl Rehearsal {
    // Ordinary playback progress belongs in the five-second samples.
    pub(super) fn change_key(&self) -> Self {
        Self {
            frame: 0,
            ..self.clone()
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn rehearsal_retains_plans_only_for_the_playing_track_and_omits_free_text() {
        let journal = Journal::new("unused".into());
        let mut player: PlayerSnapshot = serde_json::from_value(json!({
            "revision":1,"state":"playing","track":{"id":"audio","title":"private",
            "frames":96000,"rate":48000,"channels":2,"trimDb":0},
            "frame":48000,"repeat":false,"levelDb":-6,"order":[],"underruns":0,"notice":"private"
        }))
        .unwrap();
        let mut midi = MidiAction {
            message: "private".into(),
            ..Default::default()
        };
        let cue: TimelineChange = serde_json::from_value(json!({
            "id":"a","atMs":1000,"preset":{"id":"rig","name":"private","revision":"v1"},
            "scene":"lead","room":[],"rest":false,"fadeMs":0
        }))
        .unwrap();
        journal.observe_cue("audio", 7, Some(&cue));
        let reading = journal.rehearsal(&player, &midi);
        assert_eq!(reading.planned.as_ref().unwrap().timeline_revision, 7);
        assert_eq!(reading.last_midi_ok, None);
        assert!(!serde_json::to_string(&reading).unwrap().contains("private"));
        player.frame += 1;
        assert_eq!(
            reading.change_key(),
            journal.rehearsal(&player, &midi).change_key()
        );
        midi.seq = 3;
        assert_ne!(
            reading.change_key(),
            journal.rehearsal(&player, &midi).change_key()
        );
        player.frame = 0;
        assert!(journal.rehearsal(&player, &midi).planned.is_none());
        player.frame = 48000;
        journal.observe_cue("other", 7, Some(&cue));
        assert!(journal.rehearsal(&player, &midi).planned.is_none());
        journal.observe_cue("audio", 7, Some(&cue));
        player.state = PlayerState::Interrupted;
        assert!(journal.rehearsal(&player, &midi).planned.is_none());
        journal.observe_cue("", 0, None);
        assert!(journal.cue.borrow().is_none());
    }
}
