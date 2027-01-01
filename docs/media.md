# Session media

Session media is everything you play along with or record: backing tracks,
stems, DI recordings, reamps and chord sheets. It is stored separately from
presets.

| Section                                     | Covers                                          |
| ------------------------------------------- | ----------------------------------------------- |
| [Backing player](#backing-player)           | Playing tracks, practice tools and MIDI control |
| [Stems](#stems)                             | Splitting a song, mixing parts, importing stems |
| [Record DI and reamp](#record-di-and-reamp) | Recording the dry guitar and replaying it       |
| [Venue EQ](#venue-eq)                       | Correcting the outputs for a room               |
| [Chord sheets](#chord-sheets)               | Writing, linking and reading sheets             |
| [Performance tempo](#performance-tempo)     | Tap, Song and Preset tempo                      |
| [Media store](#media-store)                 | Files, uploads, limits and recovery             |

## Audio path

Every audio worker uses the same host stage.

```mermaid
flowchart LR
    In[Interface input] --> Tap[Raw tap: DI recording]
    Tap --> Src{Input source}
    DI[Reamp DI] --> Src
    Src --> Trim[Trim and gate]
    Trim --> Rig[Rig]
    Rig --> Boost[Preset boost]
    Boost --> Mix[Session mix]
    Backing[Backing track and click] --> Mix
    Mix --> EQ[Venue EQ]
    EQ --> Mono[Mono]
    Mono --> Master[Master and Mute]
```

- Preset boost is part of the guitar signal and never reaches a backing track.
- Venue EQ, mono, Master and Mute apply to everything that reaches the
  outputs.
- Samples move between file threads and the audio thread through
  preallocated lock-free rings. The audio thread never waits for storage and
  never allocates.

Source: [audio host stage](../crates/oxidal-audio/src/tools.rs).

## Backing player

Every player control sends the same command to the device
(`POST /api/v1/player/commands`). The mini player, the full player, Perform,
Library and MIDI footswitches therefore always agree.

- A cued track appears in the bottom dock. Its title opens the full player.
- Perform has its own backing row with a Next control.
- The × on the phone mini player stops playback and clears the cue. It does
  not delete the file.
- Imports continue when you leave Library. A lost connection pauses the upload
  until the browser is back online.

| With Protect on, you can                                     | You cannot                                        |
| ------------------------------------------------------------ | ------------------------------------------------- |
| Play, pause, stop, clear, seek, skip, change track and level | Import, rename, reorder, trim, delete, learn MIDI |

### Practice

Open the **Practice** section and choose
**Show waveform and find the tempo**.

| Tool            | How it works                                                                         |
| --------------- | ------------------------------------------------------------------------------------ |
| Playhead        | Tap or drag the waveform.                                                            |
| Loop            | **Set A** and **Set B** at the playhead, then drag the loop's edges on the waveform. |
| Speed           | 0.5×, 0.75×, 1×, 1.25× and 1.5×, without changing pitch.                             |
| **Click**       | A click that follows the track. **Metronome** sets its level.                        |
| **Beat 1 here** | Sets the first beat at the playhead.                                                 |
| **Tap**         | Sets the click tempo by tapping.                                                     |
| **½×**, **2×**  | Corrects a tempo found at half or double time.                                       |

- A loop includes A and wraps at B. Seeking outside it turns the loop off.
- Changing song resets the loop, click and speed.
- The click follows the output routing, including Mute.
- A song with uncertain beats can use a tempo and first beat you enter.
- Only one click is on at a time. Turning on **Click** switches the metronome
  off, and starting the metronome switches **Click** off.

#### Practise a song

**Practise** gets a whole song ready with one press. It is on each song in
**Library → Set list** that has a backing track or a chord sheet, and on an open
sheet in **Library → Songbook**.

1. Loads the song's preset and starting scene.
2. Cues its backing track or saved mix. Nothing plays until you press **Play**.
3. Sets the tempo: the one stored with the song, then the track's analysed
   tempo, then the tempo written in the chord sheet.
4. Switches the metronome off.
5. Opens the chord sheet and the player in the Rig. A phone opens the chord sheet
   with **Play**, **Pause** and **Stop** under it.

- It asks first if the playing preset has unsaved changes, or if another track is
  playing. If the preset cannot be loaded, the track, tempo and tools stay as they
  are.
- In the Songbook, a set list song that uses the sheet is chosen first. Otherwise
  it uses the preset and track linked to the sheet.
- A sheet linked only to a track keeps the playing preset.

#### Save a timestamp or loop

In **Library → Songbook**, open a song and choose **Link to…** to link the backing track. Cue that track and open **Full player → Practice → Section cues**. This uses the track’s link even if the playing preset has a different chord sheet.

| To                              | Action                                                                                                                                                 |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Remember a change while playing | Press **Mark here**. The position is captured immediately, so you can take your time naming it.                                                        |
| Rehearse a passage              | Choose **Set A** and **Set B**, at least 0.25 seconds apart. Press **Save A–B**.                                                                       |
| Identify the sound              | Pick a song heading or enter a section name. Optionally enter a scene reminder such as **Lead**, then **Save cue**.                                    |
| Return to a passage             | **Cue** seeks to its start. A paused track stays paused. **Loop** applies the saved range. If already inside the range, playback continues from there. |
| Adjust timing                   | **Edit → Use playhead** replaces a loop with a marker. **Use A–B** replaces the saved timing with the current selection.                               |
| Stop repeating                  | **End loop** leaves the cue saved. **Remove** deletes the saved cue after confirmation and leaves playback alone.                                      |

In the compact **Player** in Focus or the transport in **Perform**, open the section strip to see the saved times for this track. Choose **Cue** to jump, **Loop** to repeat a range or **End loop** to release it. To add or change timings, open the full player. The strip stays hidden when no saved timing matches the track.

For example, mark the start of the chorus and save the solo as a loop. Slow the song to 75% and select **Loop** on the solo. The same notes repeat because Oxidal saves the start and end as frames of the original track.

- **Now** and **Next** show the section and scene reminder. A marker lasts until the next cue. A loop ends at B. Overlapping ranges stay selectable, with no automatic choice between them.
- Scene reminders are text. They never load a preset, switch scenes or send MIDI. Each cue keeps the name you saved, even if you later rename a heading.
- A saved stem mix can use its source track’s link if the mix has none. The sample rate and frame count must match. A different track with the same title cannot inherit the timings.
- Cues are saved on the device with the linked song and included in Songbook backups. A text or ChordPro download contains the original sheet only. Protect allows recall and blocks edits.
- If another browser saves the song first, the Player keeps your draft and refuses the stale update. Copy any notes you need before **Reload cues**, which discards the draft.

#### Practice timing

- Tempo and beats are estimated offline from a 10 ms energy envelope, using
  autocorrelation and a dynamic-programming beat tracker
  ([Ellis, 2007](https://doi.org/10.1080/09298210701653344)).
- Material whose beats mostly miss real onsets is reported as tempo uncertain.
- Accuracy on annotated recordings has not been measured.
- Speed change uses waveform-similarity overlap-add
  ([Roelands and Verhelst, 1993](https://www.isca-archive.org/eurospeech_1993/roelands93_eurospeech.html)).
  At 1× the original audio is read directly.

Source: [song preparation crate](../crates/oxidal-splitter).

### Song timeline

A timeline changes your sound while a backing track plays, and makes room in
the track for the part you play. Open the full player and choose **Timeline**.

Each clip holds a preset, a scene and a level for every stem. For example, use a
clean preset with the guitar stem muted from 3:00, then a dirty one with the
guitar stem back from 4:00.

| To                           | On a phone                                        | On a wide screen                    |
| ---------------------------- | ------------------------------------------------- | ----------------------------------- |
| Start a new clip             | Slide the song under the line, then tap **Split** | Drag across the waveform or press S |
| Change its sound             | Tap the clip, then **Sound**                      | Use the settings beside the lanes   |
| Turn parts of the track down | **Track**: −6, −12 or −18 dB, or **Mute**         | The same                            |
| Play nothing for a while     | **Rest**                                          | **I rest**                          |
| Move an edge                 | **Trim**                                          | Drag the edge or use the arrow keys |

- Zoom in with the buttons or a pinch. Times are kept in milliseconds.
- **Quick** blends for 10 ms, so a change does not click. A fade lasts up to 4
  seconds.
- You can close the editor while saving. Wait for **Timeline saved** before
  refreshing or closing the tab. On a phone the mini player shows saves in
  progress and any failure. Tap the track to see the saved revision or reopen
  **Timeline**. The device plays the saved timeline on its own.
- If a save fails, your draft stays in this tab. Open **Timeline** again and
  choose **Retry save** to retry against the original revision.
- If another screen changed the song, **Compare with device** shows both copies.
  Keep editing, discard your draft and reload, or replace the revision you
  reviewed with your draft. If the saved revision changes again, compare again.
- Jumping into a clip selects its sound when available. A Morph clip needs
  its base scene playing first.
- To move selected controls, choose **Sound**, select the same scene as the
  previous clip and choose **Morph to** with a different scene. Set the fade
  time. [Morph](morph.md) changes only path levels and smooth LV2 controls.
  It leaves bypass, stepped controls and the saved scenes alone. Select the
  base scene again with **No Morph** on a later clip to return.
- In MCP, use `arrange` with `scene`, `morph_to` and `fade_ms` on a section.
  Review `preview_ms` at its start. Set `morph_to` to null to clear it.
  The timeline stores scene IDs in `scene` and `morphTarget`.
- The fade uses the playback speed at the cue. Jumping into the fade
  shortens the remaining move. A manual change lasts until the next cue.
- Turn **Follow** off to play the song without its changes. They stay saved.
- A rest ends when the song stops, so your guitar always comes back.
- Protect lets you turn **Follow** on or off. It blocks changes to the clips.

Limits:

- Only loaded presets can start without a gap. When a preset is not loaded, the
  previous sound carries on and the timeline says so. If the previous part was
  a rest, the guitar fades back in with the last available sound. The same
  applies if the requested scene cannot start after a rest. If the guitar cannot
  come back, the timeline warns you. Stop playback to end the rest.
- If the loaded preset is a newer version of the one you chose, the song uses
  the loaded version. A Morph needs the exact saved version and the named
  base scene already playing. If either is missing, or no smooth controls
  differ, the timeline reports the problem and leaves the sound alone.
- Levels for the parts of the track need a split song that plays its stems.
- Stem levels change at the exact sample. A preset, scene or rest is sent early
  and starts within a few milliseconds of its time.
- In a fade between two scenes of one preset, branches fade for the time you
  choose, while knobs move at the scene's own speed.
- Both presets run during a fade, which needs the power of the two together.

| Request                                     | Effect                                      |
| ------------------------------------------- | ------------------------------------------- |
| `GET /api/v1/media/songs/{source}/timeline` | The changes and the presets that are loaded |
| `PUT /api/v1/media/songs/{source}/timeline` | Save them; refused if they changed since    |
| `GET /api/v1/media/assets/{id}/peaks`       | The loudness of one stretch of a track      |

Source: [song timeline](../crates/oxidal-api/src/song_timeline.rs).

### MIDI

**Settings → MIDI** has a Backing player group: Play/Pause, Stop track, Next
track, Previous track, Back 10 s, Forward 10 s and a level control.

| Default CC | Action               |
| ---------- | -------------------- |
| 80         | Play or pause        |
| 81         | Stop                 |
| 82, 83     | Previous, next track |
| 84         | Repeat               |
| 85         | Click                |

Repeat keeps the practice loop. Turning Click back on for the same track
restores its settings.

### For developers

- `GET /api/v1/events` carries a `player` event with every snapshot.
  `GET /api/v1/player/events` carries the same snapshots alone.
- The interface draws from the newest snapshot and advances the position
  locally between snapshots.
- A button shows a pending state for at most 300 ms, then the device's state.
- Each action has a request ID. A lost response is retried once with the same
  ID.
- Clear, Next, Previous, seek and skip name the cued track, so a command from
  a screen that missed a change is refused.

Source: [media components](../apps/web/src/components/media/),
[upload client](../apps/web/src/lib/mediaUpload.ts) and
[player clock](../apps/web/src/lib/playerClock.ts).

## Stems

**Library → Stems** lists every song that has stems, with its saved mixes.

```mermaid
flowchart LR
    Song[Backing track] -->|Split a track| Split[4 or 6 stems]
    Files[Your own stem files] -->|Import stems| Split
    Split --> Mix[Mix: mute, solo, level]
    Mix -->|Save mix| Saved[Saved mix]
    Saved --> Link[Linked to a rig or Set list entry]
```

### Split and mix

- **Split a track…** separates a song into 4 or 6 stems on the device. A
  progress bar follows the job; you can close the sheet.
- You can keep playing. A split is fastest while nothing plays. Beside a preset
  it takes about 1.6 times as long: roughly 10 minutes for a 3-minute song. It
  waits by itself when your sound needs the processor.
- **Play** plays the stems live. A change is heard within about half a second.
- **Start from** offers starting points: Full song, No vocals, No guitar, No
  bass, No drums, No keys, Drums and bass, and Drums only. Only the parts
  present are offered.
- Each stem has Mute (M), Solo (S), a level from −24 to +6 dB and a WAV
  download.
- Undo and Redo cover the draft. A slider drag is one step.
- **Save mix** creates a mix, **Save** replaces it and **Save as new** keeps a
  copy.
- In **Backing tracks**, a song with stems shows a chip such as "6 stems", and
  a saved mix shows "Mix".

A saved mix plays live wherever it is cued. The full player shows a **Stems**
section: choose a ready-made mix such as **No guitar**, or open **Faders** to
set each part. Undo and Redo cover every change, and **Save to this mix** keeps
them. For any other track, **Stems and mixes** splits it or opens its mixes, and
closing that returns to the player. If the stems were prepared at a different audio
rate, the rendered WAV plays instead.

| With Protect on | Behaviour                                       |
| --------------- | ----------------------------------------------- |
| Live mixing     | Works.                                          |
| Saving a mix    | Refused.                                        |
| Splitting       | A running split stops. Earlier splits are kept. |

### Link a mix

A saved mix lists where it **Plays with**. Link it to a Set list entry or a
saved rig. Linking a target that already has a mix replaces it.
**Cue backing** cues the current version and asks before it stops another
playing track.

### Import your own stems

1. Open **Library → Stems → Import stems…** and choose **Choose stem files…**.
2. Pick the WAV or MP3 files for one song.
3. Check the part assigned to each file, then import.

- Parts: Vocals, Drums, Bass, Guitar, Piano and Other. Any part can stay
  empty.
- File names containing vocal, drum, bass, guitar, piano, keys or other are
  matched to that part. A shared file-name prefix becomes the song name.
- Export every part from the same start time, including any leading silence.
  Oxidal aligns the file starts and pads shorter files with silence.
- Import needs no splitter model and no full mix.

### Downloads

| Download       | Format                 |
| -------------- | ---------------------- |
| One stem       | 32-bit float WAV       |
| All stems      | ZIP of those WAV files |
| A rendered mix | 24-bit WAV             |

The original file and each split stay available when a mix changes or is
removed.

### Splitter runtime

The ARM64 application bundle includes the Splitter runner and ONNX Runtime.
The image excludes model weights. The [setup guide](setup.md#add-stem-splitting)
downloads a model only when you request it and accept the terms.
Importing existing stems works without a separation model.

The [exporter's model card](https://huggingface.co/HRSadeghi/demucs-onnx#licence)
describes the checkpoints as noncommercial. The original Demucs maintainer
describes them as [research only](https://github.com/facebookresearch/demucs/issues/508#issuecomment-1663033356).
Use only model files you have permission to use for your purpose.

For a manual installation, put the matching graph and JSON file for each mode in
`/opt/oxidal/splitter/current/models/` on the device, readable by the audio
service. The runner is `/opt/oxidal/splitter/current/bin/demucs-onnx`.
For the reference test files, compare each file's SHA-256 digest against
`models/SHA256SUMS`. A checksum identifies a file and grants no rights.
Reopen **Library → Stems** to see the available modes.

| Setting                  | Value                                            |
| ------------------------ | ------------------------------------------------ |
| `OXIDAL_SPLITTER_RUNNER` | Path to the `demucs-onnx` command-line program   |
| `OXIDAL_SPLITTER_MODELS` | Folder with the ONNX graphs and their JSON files |
| Four stems               | `htdemucs.onnx` and `htdemucs.json`              |
| Six stems                | `htdemucs_6s.onnx` and `htdemucs_6s.json`        |

- The Raspberry Pi 5 test build uses CPU ONNX Runtime 1.23.2 and
  [`demucs-onnx` commit `757ab9f`](https://github.com/HRSadeghi/demucs-onnx/commit/757ab9face37c20edd2e08ac82410da82320763b),
  with graphs from
  [export revision `9128f6e`](https://huggingface.co/HRSadeghi/demucs-onnx/tree/9128f6ee0f1b8e333b5b8d12613aefb3bebc249a).
- Files are checked before each split, so a runtime installed later is used
  without a restart.
- A split runs on the CPU with two threads, at idle CPU and disk priority.
  Audio, the backing player and the API run first.
- Priority alone does not protect the sound, because all cores share memory and
  a cache. While anything plays, a split keeps to the last core. It also waits
  10 seconds after a dropout or late audio block, or when audio blocks need
  more than three quarters of their time. Each wait for the same preset is
  twice as long as the one before, up to about 11 minutes.
- The finished split is aligned to the source and published in one step.
- Install it on a development device with `pnpm deploy:local splitter`. See
  [local deployment](../os/README.md#local-deployment).
- To test both formats on the host:
  `cargo test -p oxidal-api --lib real_runner_splits_ -- --ignored`.

**Licence.** The runner and ONNX Runtime are MIT-licensed. Meta's
[Demucs licence](https://github.com/facebookresearch/demucs/blob/main/LICENSE)
covers the code, and
[the maintainer has said](https://github.com/facebookresearch/demucs/issues/327)
that it does not cover the published weights. Oxidal therefore does not
distribute the weights. See the
[Demucs ONNX notes](../thirdparty/demucs-onnx/README.md).

### For developers

| Request                                                         | Effect                                      |
| --------------------------------------------------------------- | ------------------------------------------- |
| `GET /api/v1/media/songs`                                       | List songs with stems and their saved mixes |
| `GET /api/v1/media/songs/{source}`                              | Read a song's splits and mixes              |
| `POST /api/v1/media/songs/{source}/mixes`                       | Save a new mix or replace a revision        |
| `DELETE /api/v1/media/songs/{source}/mixes`                     | Delete a mix revision                       |
| `GET /api/v1/media/songs/{source}/splits/{id}/stems/{role}/wav` | Download one stem                           |
| `GET /api/v1/media/songs/{source}/splits/{id}/stems.zip`        | Download every stem in a split              |
| `POST /api/v1/media/songs/import-stems`                         | Create a song from uploaded stems           |

- Player commands: `cue_stems` plays a split with a recipe, `set_stem_mix`
  replaces the live recipe, `edit_stem` changes one mute, solo or gain, and
  `set_muted_part` adds a temporary guitar or bass mute.
- The player snapshot reports the live split, its roles and recipe as `stems`.
- Gains are stored in tenths of a decibel. The renderer lowers the whole song
  once if the result would exceed −1 dBFS.
- For an import, start each upload with `stem: true`, then send the title and
  a `stems` array of `{role, upload}`.
- Imported stems are read from `assets/{source}/stems/`. Splits made on the
  device are read from `songs/{source}/splits/{split}/`.

## Record DI and reamp

**Library → DI and reamps** records the dry guitar and replays it through a
rig later.

| Action        | What it records                                                        |
| ------------- | ---------------------------------------------------------------------- |
| **Record DI** | The interface input before trim, gate and effects. Mono, 32-bit float. |
| **Reamp**     | The rig's output, with a DI played in place of the guitar.             |

- **Import dry guitar…** adds WAV or MP3 files you recorded elsewhere. They
  work like a DI made here.
- While you record a DI, you hear your rig as usual. A backing track can keep
  playing; it never reaches the recording.
- Press **Play** on a DI to hear it through your current preset, in place of
  your guitar. It uses the trim and gate of your guitar. Presets, scenes and
  knobs stay free, so you can work on the sound with both hands.
- It is separate from the player. A backing track or stems play on beside it,
  with their own level and position, and never go through the rig.
- **Dry guitar**, beside the Player's controls in the Rig and in the Player,
  lists your DI recordings. **Repeat** is on until you turn it off.
- **Play through a preset…** records the result. It starts with the preset
  and scene playing now. Your guitar is silent until it ends.
- Choose another loaded preset to render a mono recording silently in the
  background. You can keep playing. It uses the first 20 seconds.
- The result has the name of the preset.
- A reamp is recorded before the backing track, Venue EQ and Master.
- Under **More options**, **Like my live guitar** uses the current trim and
  gate. **As recorded** uses neither, for a DI that is already level-matched.
- Echoes ring out for 2 seconds. You can choose 0 to 10.
- With **Hear it now** off, the outputs are muted. The recording is not.
- **Stop and keep** saves the part so far, marked incomplete. **Cancel**
  discards it. A full disk stops the job and keeps the valid part.
- While a reamp runs, preset recall, scene changes, edits and Even out are
  refused with "Reamp in progress". Mute stays available.
- Results play in the backing player and download as 24-bit WAV.

Known limit: a scene change from a footswitch, handled inside the mixed rig
worker, is not yet blocked during a reamp.

| Request                             | Effect                                     |
| ----------------------------------- | ------------------------------------------ |
| `GET /api/v1/capture`               | The current or last job                    |
| `POST /api/v1/capture/record-di`    | Start recording a DI                       |
| `POST /api/v1/capture/reamp`        | Start a reamp                              |
| `POST /api/v1/capture/stop`         | `{ "keep": true }` saves, `false` discards |
| `GET /api/v1/media/assets/{id}/wav` | Download any asset as 24-bit WAV           |

## Venue EQ

**Settings → Audio → Output → Venue EQ** corrects the main outputs for the
room. It is applied once, after the session mix, so it never changes presets,
DI recordings, reamps or exports.

| Band                   | Range                                |
| ---------------------- | ------------------------------------ |
| High-pass              | 20 to 400 Hz, 12 or 24 dB per octave |
| Low shelf              | 40 to 500 Hz, ±12 dB                 |
| Low mid, mid, high mid | 40 Hz to 16 kHz, Q 0.3 to 8, ±12 dB  |
| High shelf             | 1.5 to 16 kHz, ±12 dB                |
| Low-pass               | 2 to 20 kHz, 12 or 24 dB per octave  |
| Output trim            | −24 to +6 dB                         |

- **Graph.** Drag a handle, or use the arrow keys on it. The editor below has
  the same values with step buttons. On e-paper the graph redraws on release.
- **Profiles.** Five read-only starting points (Flat, Small PA, Boomy room,
  Harsh room, Headphones), plus your own. Saving on a starting point creates
  your own copy. Deleting the profile in use switches to Flat.
- **Preview.** An edit is heard at once as "Edited · unsaved". Save keeps it,
  and Revert returns to the saved profile.
- **Compare to saved** switches between the edit and the saved profile.
  **Bypass** switches between corrected and flat. Both crossfade.
- **Headroom.** Above +6 dB of total boost, the screen warns about clipping and
  offers an output trim that brings the peak back to +6 dB.
- **Protect.** Every Venue EQ change is refused while Protect is on.

Closing Venue EQ or leaving its screen with an unsaved edit asks first.

An unsaved edit stays audible while the screen is open, and for 5 minutes after
a phone sleeps or disconnects, so the PA does not jump. After that, or after a
restart, the saved profile returns and the next visit says the edit was
discarded.

For developers: changes go through `POST /api/v1/venues/commands` with the
revision the screen last saw. An old revision returns `409`, and Protect
returns `423`. The graph uses the same RBJ biquad filters as the audio stage,
at 48 kHz. A drag sends at most 20 previews a second. Source:
[screen](../apps/web/src/components/media/VenueEq.tsx),
[response and headroom](../apps/web/src/lib/venueEq.ts) and
[preview throttle](../apps/web/src/lib/venuePreview.ts).

## Chord sheets

Open **Library → Songbook** to import, write, link and export sheets.

### Write and jump to sections

1. Choose **New song** or **Edit**. Select lines of lyrics to group them, or leave the selection empty to add a section at the end.
2. Choose **Add section**, pick a name such as **Chorus** or type your own, then choose **Insert section**. The editor keeps complete lines and puts the cursor inside the section.
3. **Save** the song. Open **Sections** in the reader and choose a numbered entry. Repeated choruses appear separately in song order. **Top of song** returns to the beginning.

The same menu appears in linked chord sheets and Perform. Opening it pauses auto-scroll. Jumping moves the words only. Audio, tempo and rig selection stay unchanged.

| Format     | Example heading                                               |
| ---------- | ------------------------------------------------------------- |
| ChordPro   | `{start_of_chorus: Chorus}` with a matching `{end_of_chorus}` |
| Markdown   | `## Chorus`                                                   |
| Plain text | `[Chorus]`                                                    |

Existing headings work without editing the sheet. For a custom ChordPro label such as Solo, the editor uses a named verse. Close any open ChordPro section before inserting another.

### Linking and reading

- A sheet can be ChordPro, Markdown or plain text.
- Link a sheet to a preset or a backing track. The playing preset's link takes
  priority over the cued track's link.
- **Tools → Chord sheet** and Perform show the same sheet.
- Opening or reading a sheet never loads a preset, cues a track or changes
  tempo.
- If a save fails or conflicts, your draft is kept. Read the latest saved text
  before you replace it.
- Text size, scroll speed and chord visibility are saved in this browser.
- With the default MIDI map, CC 86 toggles auto-scroll and CC 87 sets the
  speed from 1 to 10. On e-paper, CC 86 turns the page.

| Screen      | Placement                       |
| ----------- | ------------------------------- |
| Phone       | A sheet over the page           |
| Tablet      | Can float                       |
| Wide screen | Can float or pin to either side |

| Limit              | Value          |
| ------------------ | -------------- |
| One sheet's source | 64 KiB         |
| Title              | 120 characters |
| Sheets             | 128            |
| Links              | 512            |
| All sheet data     | 4 MiB          |

### For developers

| Request                                    | Effect                                             |
| ------------------------------------------ | -------------------------------------------------- |
| `GET /api/v1/media/sheets`                 | List sheets, 20 a page by default, up to 50        |
| `POST /api/v1/media/sheets`                | Create or import a sheet                           |
| `GET`, `PATCH /api/v1/media/sheets/{id}`   | Read or edit a sheet                               |
| `GET /api/v1/media/sheets/{id}/export`     | Download the original source                       |
| `GET /api/v1/media/sheets/{id}/references` | Preview the links that a delete would need cleared |
| `GET`, `PUT /api/v1/media/sheets/links`    | List links, or attach and detach one               |
| `GET /api/v1/media/sheets/backup`          | Export every sheet and link as JSON                |
| `POST /api/v1/media/sheets/restore`        | Restore that archive into an empty registry        |

- Writes carry the revision they expect. A conflict returns `409`, data over a
  limit returns `413`, and a full disk returns `507`.
- Writes are published by atomic rename and take turns with Library backups.
- Restore keeps IDs and links. Links to media missing on the destination stay
  visible.
- Deleting a sheet never removes a preset or track. Clear its links first.
- A damaged registry blocks sheet reads and Library backup; other media stays
  usable. The error gives a SHA-256 digest. A restore that supplies the digest
  first keeps an exact copy of the damaged file beside the registry.

## Performance tempo

The device holds one tempo source for every connected screen.

| Source     | Tempo comes from                                             |
| ---------- | ------------------------------------------------------------ |
| **Tap**    | The time between presses, on screen or from a MIDI switch.   |
| **Song**   | The cued track's analysed tempo, or the click tempo you set. |
| **Preset** | The playing rig's own settings.                              |

- Echo and Motion in Sync mode, and Moment in Link Tempo mode, follow the
  selected tempo.
- **Echo repeats per tap** chooses the preset's division, a quarter note, a
  dotted eighth, an eighth or an eighth-note triplet. It applies only while Tap
  is the source.
- These settings do not change the preset's saved tempo or controls.
- One press of **Tap** changes nothing, so a press by accident is safe. The
  second press, 0.25 to 1.5 seconds later, sets the tempo.
- A tap switch with its own note value uses that note in its own preset only. It
  ends when you change to another preset.
- A song's tempo follows the player's speed: a 120 BPM track at 75 % gives 90 BPM
  to the effects, the click and the count-in. Under 40 BPM it counts double, over
  240 BPM half.
- A scene change keeps Tap.
- Stopping the backing track returns Song to Preset. Tap stays active, and so does
  a tempo stored with the set list song.

### A tempo for each set list song

Edit a song in **Library › Set list** and turn on **Use a tempo for this song** to
store its tempo, time signature and count-in. When the backing track was analysed,
**Use** offers the tempo Oxidal heard.

| You do this                         | Tempo you get                                |
| ----------------------------------- | -------------------------------------------- |
| Choose a song stored at 92          | 92, before you play a note                   |
| Tap 96 during that song             | 96, through every scene and preset           |
| Choose the next song, stored at 120 | 120                                          |
| Choose a song with no stored tempo  | Your tap stays; otherwise the preset's tempo |
| Press Stop on the backing track     | The song's stored tempo stays                |
| Cue a different track by hand       | That track's tempo                           |

- A missing tempo, or presets with conflicting tempos, show as unavailable.
- The source, the chosen song's tempo and the last tapped tempo are remembered
  after a restart.
- MIDI presses are time-stamped on the device as they arrive, so several
  presses in one update keep their timing.

## Metronome

The device plays the metronome, so every screen hears and sees the same beat.
It runs with or without a backing track.

| Setting            | Range                                                      |
| ------------------ | ---------------------------------------------------------- |
| **Tempo**          | 40 to 240 BPM. It is the performance tempo, set as Tap     |
| **Time signature** | 1 to 16 beats over 4 or 8                                  |
| **Accents**        | Strong, Normal, Soft or Silent for each beat               |
| **Subdivision**    | Eighths, triplets or sixteenths; swing from 50 to 75 %     |
| **Sound**          | Beep, Wood, Hi-hat or Rim, generated on the device         |
| **Click goes to**  | Both sides, Left only or Right only                        |
| **Visual only**    | The beat shows on screens with no sound                    |
| **Count-in**       | 1 or 2 bars before a backing track, which starts on beat 1 |
| **Gap click**      | Play some bars, leave some silent                          |
| **Speed trainer**  | Start below the tempo and add BPM every few bars up to it  |

- Echo, Motion and Moment in sync follow the same tempo. Changing the
  metronome's tempo sets the Tap tempo.
- When the performance tempo has none, the metronome plays its own last tempo.
- The click is added after the mono fold and before the master level and Mute.
  Left or Right only keeps it on one side even when your guitar is mono.
- While a backing track plays its own click, the metronome is silent except
  during a count-in. **Click level** sets the level of both.
- Settings are remembered. The metronome is off after a restart and never
  starts by itself. It keeps running when a preset change restarts the audio.
- Beat positions are whole frames from a fixed start, so the click does not
  drift.

Source: [metronome](../crates/oxidal-audio/src/metronome.rs) and
[metronome service](../crates/oxidal-api/src/metronome.rs).

## Media store

Source: [media store](../crates/oxidal-api/src/media.rs) and
[media API](../crates/oxidal-api/src/media_api.rs).

| Environment        | Location                 | Set by                                  |
| ------------------ | ------------------------ | --------------------------------------- |
| Raspberry Pi image | `/var/lib/oxidal/media/` | `OXIDAL_MEDIA_DIR` in `oxidald.service` |
| Development        | `.local/media/`          | The default when the variable is unset  |
| Another drive      | Any mount                | Point `OXIDAL_MEDIA_DIR` at it          |

On the image, the store is on the data partition and stays writable when
[storage is locked](storage-lock.md).

```text
media/
  store.json              schema version and optional larger reserve
  chord-sheets.json       chord sheets and links (when present)
  assets/<id>/            one directory per asset (ULID)
    manifest.json         written last; its presence makes the asset real
    original.mp3|.wav     the uploaded file, byte for byte
    play-48000.f32        play-ready render: interleaved little-endian float32
  incoming/               uploads and work in progress
  quarantine/<id>/        assets that failed the start-up check, with REASON
```

- File names inside an asset are fixed by Oxidal. A title is information only,
  so a file name from a phone never becomes a path.
- `manifest.json` records the kind (`backing`, `di` or `reamp`), title, the
  uploaded file's details and SHA-256, one play-ready render per stream rate,
  the track trim (−24 to +6 dB) and, for reamps, the source and processing.
- A manifest with a newer schema is refused, not rewritten.

### Uploads

| Request                                  | Effect                                                 |
| ---------------------------------------- | ------------------------------------------------------ |
| `GET /api/v1/media`                      | Assets, quarantined entries, bytes used and free space |
| `POST /api/v1/media/uploads`             | Start an upload with `{ "name", "size" }`              |
| `PUT /api/v1/media/uploads/{id}?offset=` | Append one chunk at the confirmed offset               |
| `GET /api/v1/media/uploads/{id}`         | Confirmed offset and whether the file is complete      |
| `DELETE /api/v1/media/uploads/{id}`      | Cancel and remove the partial file                     |
| `DELETE /api/v1/media/assets/{id}`       | Delete an asset; refused while it is in use            |

| Limit                 | Value           |
| --------------------- | --------------- |
| File types            | WAV or MP3      |
| File size             | 1 byte to 2 GiB |
| Chunk size            | Up to 8 MiB     |
| Open uploads          | 8               |
| Idle upload discarded | After 24 hours  |

- A chunk at the wrong offset returns `409` with the confirmed offset, so an
  upload resumes from the right place after a dropped connection.
- Uploads and deletes are refused while Protect is on.

### Space

- The store keeps a reserve free: the largest of 1 GiB, 5% of the filesystem
  and the reserve in `store.json`.
- A new upload must fit the file and an estimate of its play-ready render
  (3.5 × a WAV, 26 × an MP3) without using the reserve.
- Every chunk is checked again. A refusal returns `507` with the free space
  and the reserve.

### Recovery

An asset is finished in a fixed order, so a crash leaves either nothing or a
complete asset.

```mermaid
flowchart LR
    A[Sync data files] --> B[Write and sync the manifest]
    B --> C[Rename manifest into place]
    C --> D[Sync the directory]
    D --> E["Rename the asset into assets/"]
```

At start-up the daemon:

1. Deletes everything in `incoming/`, including unfinished uploads.
2. Checks each asset: a valid ID, a manifest whose ID matches its directory,
   and every listed file at the recorded size.
3. Moves anything that fails to `quarantine/` with a `REASON` file. Quarantined
   entries are never deleted automatically.

- Hashes are checked when a file is read for export, not at every start, so a
  large library does not slow start-up.
- If the store cannot be opened, the daemon still starts and media requests
  return `503` with the reason.
- The player and reamp jobs hold a lease on an asset while they use it.
  Deleting a leased asset returns `409`.
