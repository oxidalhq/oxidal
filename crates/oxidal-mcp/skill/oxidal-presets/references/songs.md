<!-- SPDX-FileCopyrightText: 2026 Richard Sentino -->
<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms. -->

# Songs

How to go from a song to a rig that changes by itself while the player plays along.

| Step                 | Tool                  | Access |
| -------------------- | --------------------- | ------ |
| Find the song        | `find_song`           | Look   |
| Send it if missing   | `send_song`           | Create |
| Build the preset     | `build_preset`        | Create |
| Backing track, sheet | `prepare_song`        | Create |
| Plan the changes     | `arrange`             | Create |
| Save the changes     | `session`, `timeline` | Play   |
| Play it              | `app`, `player`       | Play   |

With Create access, stop after the plan. The player can save it in Oxidal or give the program Play access.

## Before you start

- **The song must be on the device.** If `find_song` does not find it, send the player's file with `send_song`, or ask the player to add it: open the Player, then Backing tracks.
- **Splitting is heavy work.** `prepare_song` splits the song into parts on the device, which takes minutes. The player can carry on playing: the split then takes longer, and it waits when their sound needs the processor. It is fastest while nothing plays. A song that is already split needs no new split.
- **Ask for the first beat and the tempo** if the device does not know them. A wrong first beat moves every change.

## Send a song

Send only audio that the player has or that you made for them. Do not download songs.

1. Look up the exact size of the file in bytes. Convert anything other than WAV or MP3 on the computer first.
2. Call `send_song` with `{"files": [{"name": "Harbour.wav", "bytes": 31752044}]}`.
3. Run the returned command on the computer that has the file. Put the file's path for `FILE`, inside the double quotes, and Oxidal's address for `ADDRESS`. The address is in this program's own settings and ends in `/mcp`. Send the command to no other address, because its code opens the upload.
4. Call `send_song` with `{"uploads": ["ID"]}` until it is ready and gives the song's ID. If the command stopped early, this call gives one that continues.

If you cannot run commands on the player's computer, ask the player to add the song in Oxidal.

- **Already in Oxidal:** use the song that it names. Send `copy: true` only if the player wants the file twice.
- **Stems:** when you have separate parts, send each with `stem: true`, then call `{"title": "Harbour", "stems": [{"part": "drums", "upload": "ID"}]}`. Oxidal then needs no split, which saves minutes and dropouts.
- **A click or count-in:** leave the music where it is and give `arrange` the time of the first beat.

## Make scenes from the song

- One scene for each kind of section, not for each section. Verse 1 and Verse 2 share a scene.
- Name scenes by their sound or their section, so that the list reads well on stage.
- Set echo times from the tempo. A quarter note lasts 60000 divided by the BPM, in milliseconds. A dotted eighth is three quarters of that.
- Leave the loudest and widest sound for the last chorus. Something must be left to open.

## Plan with `arrange`

`arrange` only plans. Nothing changes until the timeline is saved. Give sections by bar:

```json
{
  "song": "ID from find_song",
  "revisions": ["the preset's revision"],
  "bpm": 84,
  "first_ms": 2857,
  "beats_per_bar": 4,
  "following": true,
  "sections": [
    {
      "id": "intro",
      "label": "Intro",
      "bar": 1,
      "preset": "revision",
      "scene": "Shore Radio",
      "fade_ms": 0
    },
    {
      "id": "verse-1",
      "label": "Verse 1",
      "bar": 5,
      "preset": "revision",
      "scene": "Engine Room",
      "fade_ms": 900
    },
    {
      "id": "chorus-1",
      "label": "Chorus 1",
      "bar": 13,
      "preset": "revision",
      "scene": "Open Water",
      "fade_ms": 450
    },
    {
      "id": "build",
      "label": "Build-up",
      "bar": 47,
      "preset": "revision",
      "scene": "Lights Out",
      "morph_to": "Open Water",
      "fade_ms": 4000
    }
  ],
  "preview_ms": 130000,
  "window_ms": 14000
}
```

- `first_ms` is where beat one of bar one falls in the recording.
- `fade_ms` goes up to 4000. Use 0 to 50 for a hit, 300 to 500 into a chorus and 900 or more into something quiet.
- `morph_to` moves smoothly from the section's scene to another scene during the fade. The section before it must end on that same base scene. See Morph below.
- `guitar_db` sets the level of the song's own guitar part from that moment. `null` mutes it. `rest` is a section without the rig, which plays every part of the backing.
- `preview_ms` and `window_ms` show the states around one moment. Check each change that matters.
- Existing changes stay unless you send `replace` or `remove`. Keep the returned snapshot, because `restore` takes it to go back.

Show the player the plan as a short list: bar, section, scene. Ask about anything you guessed.

## Save it

1. `session` with `begin`, then `checkpoint`.
2. `timeline` with the song as `source`, to read the current revision.
3. `timeline` with the reviewed `timeline_args` from `arrange`, and `expected` set to that revision.
4. Load the preset, then start the track with `app`, feature `player`. Leave Follow on.

If the timeline changed in between, read it and plan again. Do not send the old plan with a new revision.

## Morph

Morph moves the playing rig smoothly between two scenes, for example from a dry verse to a huge, wet bridge.

1. **Build for it.** It moves path levels and smooth effect settings only. Keep the same blocks on in both scenes and give them different values: echo mix and feedback, reverb mix and decay, filter cut, path levels. Switches, effect modes, amp settings and the choice of capture stay with the base scene.
2. **Try it.** Load the preset, `play_scene` the base, then `morph` with `target` and `move` 50. Go to `target`, then back to `base`.
3. **Mind the level.** A scene's own level (`level_db`) stays with the base scene while Morph moves, so make the two scenes about as loud with their effect settings and path levels.
4. **Keep it.** For a song, use `morph_to` in `arrange`. For a footswitch, `morph` with `save` stores the target, times and mode for that scene and that version of the preset, so save it again after an edit. Modes: `toggle` goes there and back, `freeze` stops where you tap, `step` moves in steps, `momentary` moves while held. The player assigns the footswitch in Oxidal.

## Chord sheets

Write ChordPro from what the player gave you, with `{start_of_verse}`, `{end_of_verse}`, `{start_of_chorus}`, `{end_of_chorus}` and chords as `[Am]`. Never write out lyrics that the player did not give. `prepare_song` saves the sheet and joins it to the preset. It also works with only a sheet and a preset. For a song that needs no splitting, such as a backing track that already has no guitar, send `without` as an empty list: the song stays whole and gets the sheet.

## Practise the song

Set the speed, a loop around a section, or the level of one part with `app`, feature `player`. Use feature `metronome` for a count-in or a speed trainer. The `compare` page covers timing feedback on a recorded take.
