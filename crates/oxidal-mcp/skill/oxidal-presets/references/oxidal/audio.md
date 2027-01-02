<!-- SPDX-FileCopyrightText: 2026 Richard Sentino -->
<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms. -->
<!-- Written by scripts/preset-guide.mjs. Change the source, not this file. -->

# Audio setup and playback

Oxidal uses ALSA on Linux. This page covers choosing an interface, changing
settings safely, what plays at power-on, guitars, the tuner and level matching.

## Get sound

1. Connect your audio interface and open **Settings → Audio**.
2. Refresh the device list, then choose an input and an output. Start with both
   on the same interface.
3. Choose a saved preset in **Library** and start playback.
4. Open Soundcheck to check input and output levels before you
   turn up.

| If you see                   | Try this                                                             |
| ---------------------------- | -------------------------------------------------------------------- |
| Interface missing            | Connect it, then refresh the device list.                            |
| Device busy                  | Stop the current sound, or close the other application using it.     |
| Dropouts or missed deadlines | Choose a larger buffer, then check again with the rig you will play. |
| Clipping                     | Lower the input, or the level of the path that clips.                |

The device check opens the interface briefly to confirm the rate, format and
buffer. A check that passes in each direction is useful, but playing through
both at once is the real test.

## Change settings while playing

**Apply** in the audio settings tries a new input, output, rate, buffer or
channel map on the sound that is playing.

```mermaid
flowchart LR
    Apply[Apply] --> Restart[Audio restarts with the same sound]
    Restart --> Trial[15-second trial]
    Trial -->|Keep| Kept[New settings saved]
    Trial -->|Go back now, or time runs out| Back[Previous settings restored]
```

- The countdown starts once audio is running on the new settings.
- The device reverts by itself when time runs out, even if the browser has
  closed or lost its connection.
- **Stop** cancels the trial and releases the interface. The previous settings
  stay available for **Resume**.
- If the previous interface cannot restart, the error says that audio stopped.
- A kept configuration survives a restart of the device. An interrupted trial
  restores the previous one.
- A trial never changes what plays at power-on.

Only one change can be pending. Finish recording, reamping, loading a sound,
editing Venue EQ, and any network or effect-pack change first. Protect blocks
Apply and Keep; you can still go back or stop audio.

### If the interface disconnects

Oxidal waits for the same interface to return. It retries after 2 seconds, then
at longer intervals, up to 32 seconds apart. A rig resumes once audio is
running again. **Stop** cancels the retry.

### Buffer times

A 64-sample buffer in a host usually means 64 samples per channel, or **64 frames** in Oxidal. Each frame holds one sample from each channel. At 48 kHz a new block of 64 frames arrives every 1.33 ms, even in stereo.

Four periods hold 256 frames (5.33 ms) in each direction. More periods can absorb a short delay. The steady processing budget remains 1.33 ms per block.

- See which buffers worked on the Pi and Hotone Jogg.
- One-way buffer time is period frames × periods ÷ sample rate. It excludes converter and USB delay.
- To measure the whole path, connect an output to an input on the interface
  and measure the round trip.
- Recovered xruns, missed deadlines and invalid samples are reported for the
  trial when the worker measures them.

## What plays at power-on

Choose **Library → Mine → ⋯ → Play when Oxidal starts**, or set it in the
audio settings. There are three choices.

| Choice           | Behaviour                                                                            |
| ---------------- | ------------------------------------------------------------------------------------ |
| **Stay silent**  | Audio waits until you start it.                                                      |
| **Last session** | Restores the last preset you played, its last confirmed scene and its prepared bank. |
| **A preset**     | Plays one pinned saved version. Later playing does not change it.                    |

- A failed or cancelled start, automatic recovery and Save alone do not change
  the choice.
- Last session follows only while play at power-on is on. A scene change takes effect
  for startup once the fade finishes. The saved scene loads before audio begins.
  Older startup records without a scene use the preset’s initial scene.
- A saved preset opens with its saved values, without knob turns you had not saved.
- An unsaved copy opens with your changes and stays unsaved. If its files are gone,
  the saved preset it was made from plays and a message says so.
- Before you pin, save and play the saved version. Decide Keep or Discard on
  any automatic copy first.
- **Pin the playing saved version** can replace an existing pin.
- If the choice cannot be stored, the previous one stays and the error says so.
- A start-up failure is reported in the browser. The device does not switch to
  another interface.

For developers: `POST /api/v1/startup` accepts `follow`, an optional `expected`
value and an optional `capture` of the running session. It stores the target
and the mode together. A stale request returns 409, and Protect returns 423.

## Guitars

Each guitar has a profile: an input trim and an optional gate, applied before
every preset. A louder guitar does not need its own presets. One guitar is
active at a time.

| Change guitar     | How                                                                                     |
| ----------------- | --------------------------------------------------------------------------------------- |
| By hand           | The Guitar row on Perform, or the guitar button beside Level.                           |
| From a footswitch | **MIDI → Device controls → Next guitar** selects the next profile and wraps round.      |
| With the preset   | In the guitar dialog, **Always use … for this preset**. Starting the preset selects it. |

- A guitar chosen by hand stays until another preset starts.
- Deleting a guitar clears it from the presets that remembered it.
- **Measure strum** sets the trim so that a hard strum peaks at −18 dBFS after
  the trim.
- Factory sounds and Even out are measured at the same level, so changing
  guitar changes only the trim. No preset needs measuring again.

## Match original drive

A capture distorts as much as the real gear did only when the signal into it is
as strong as it was in the recording. Some NAM files store that level, in dBu.
**Match original drive**, in a capture's block, changes the signal by your
interface's level less the stored level. For a capture recorded at +16 dBu, an
interface at +12 dBu gives −4 dB, so the amp plays cleaner.

- It is off by default and saved with the preset. Turning it on or off restarts
  audio briefly.
- It is for a preset with one NAM capture. Several captures were balanced
  against each other, and each would change by a different amount.
- Many captures do not store the level. The switch then stays off and says so.
  Oxidal never estimates it.
- Enter your interface's level in **Settings → Audio → TONE3000 engine**, in
  **Input calibration level**. Until then Oxidal assumes +12 dBu, so the match is
  a guess. The level belongs to one position of the interface's gain knob.
- A preset keeps the level it was saved with. After you change it in Settings,
  the block offers the new one.
- Your guitar's trim is added on top. A trim of 0 dB is closest to the recording.
- An effect before the capture also changes how hard it is driven.

Factory sounds and rigs built from captures leave this off. They are set for
guitars trimmed with **Measure strum**.

## Test sound

First setup plays two quiet notes, about one second in all, to prove that an
interface works. `POST /api/v1/audio/test-sound` takes the interface and
returns input and output settings it accepted, preferring 48 kHz and a short
buffer.

- It refuses while a rig is playing, and never stops one.
- The peak is about −18 dBFS. Players are asked to start with the volume low.
- It has not been tried on a real interface yet.

## Tuner

The tuner listens to the raw input, before trim, gate and effects, so it works
under any preset.

| Feature         | Detail                                                                        |
| --------------- | ----------------------------------------------------------------------------- |
| Range           | A five-string bass's low B (about 31 Hz) to 1.6 kHz.                          |
| Reference pitch | 430 to 450 Hz.                                                                |
| Display         | A strobe dial that turns clockwise when sharp and stands still within 1 cent. |
| Output          | Muted while the tuner is open. The previous state returns when it closes.     |
| Looks           | Dark for the stage, black on white for daylight. Nothing animates on e-paper. |
| Protect         | The tuner stays available.                                                    |

- On a screen at least 1024 px wide the tuner opens Large. **Tuner size** also
  offers Small, Medium and XL, kept in this browser. Every size shrinks to fit
  the window. Phones, upright tablets and full screen have no size choice.
- **Full screen** on a screen that wide makes the dial as large as the window
  allows.
- With nothing playing, the tuner opens the interface itself with the last
  audio settings. That session is always muted and ends when the tuner closes.
- A device that has never played anything has no audio settings yet, and the
  tuner says so. First setup listens to the guitar this way too, and sends the
  settings its test sound found.
- In tests the detector resolves synthetic string tones to within 0.2 cents.
  It has not been compared with a reference tuner on real instruments.

## Mute

Mute silences the outputs and leaves everything else running. It stays on when
you load another preset or bank, and when Oxidal itself restarts: the outputs
are silent from the first sample. It ends when you turn it off or when the
device itself restarts, so a device without a screen is never silent for a
reason nobody can see. The tuner's own mute ends with the tuner.

## Output protection

The live ALSA path limits sample peaks after master volume to −1 dBFS. Both channels use the same gain. The guard uses the current buffer and releases over roughly 120 ms per time constant. It adds no extra buffer. This is a sample limit, not a true-peak measurement.

Device history counts frames above the ceiling before protection (`limited_frames_total` in CSV). Output meters measure the result. If the counter rises often, lower the master. The guard cannot repair distortion at the input or inside a pedal.

## Matched comparison

Compare a saved mixed rig with your live edits using the same eight-second phrase. Finish any scene drafts first. Preparing the clips uses CPU, so take a break from playing if the rig is demanding.

1. Open **Preset changes** or **Review & undo** and choose **Prepare matched A/B**.
2. Turn the browser volume down. Choose **A · Saved** for the saved scene or **B · Edited** for the current controls.
3. Switch between A and B. The loop keeps its position.
4. Choose **Stop** or close the changes panel.

The comparison leaves the playing rig, calibration and saved sound unchanged. For an automatic working copy, A uses the original saved rig or imported TONE3000 sound.

**How the levels match**

- After one second of settling, the worker measures both versions using the current mono setting. Venue EQ and master volume are excluded.
- The target is the quieter reading or −25 LUFS, whichever is lower. Both clips share a peak limit to preserve their relative levels.
- The worker rejects silent or invalid renders.

<details>
<summary>Browser request and audio format</summary>

The browser sends the mixed control session, source revision and control revision to `POST /api/v1/calibration/compare`. The device checks them against its snapshot before preparing the clips.

The response disables caching and uses this format.

- The sample rate as a little-endian unsigned 32-bit integer.
- Interleaved signed 16-bit little-endian samples in this order — saved left, saved right, edited left, edited right.

</details>

## Compare the paths of a split

**Align paths** and **Match paths** in the Rig send the session, both revisions and the two merges of a split to `POST /api/v1/calibration/paths`. A separate worker plays the reference phrase through the current controls and reads each path before its level, pan, polarity and saved delay. **Protect** refuses the request, and so does a rig that changed in the meantime.

The answer has one row for each path: loudness in LUFS, how many milliseconds later it arrives than path 1 (up to 2), whether it is upside down and how alike the two are, from 0 to 1. Nothing is stored or applied.

## Even out

**Rig level** compares the reference phrase to the target. The reading includes any correction and excludes manual boosts. Taking a reading alone never changes gain.

| Reading                      | Meaning                                                                                                                              |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Positive difference          | The sound is louder than the target.                                                                                                 |
| **Matched** or **Reference** | Within 1 dB of the target.                                                                                                           |
| **Pending**                  | The device needs a running stream, current meters, quiet input and enough processing time.                                           |
| **Review**                   | The phrase was silent or the sound is still too quiet after the 12 dB boost limit. Check linked models, gate thresholds and routing. |

### Check a sound without applying a correction

Importing a TONE3000 preset or saving a personal rig queues a background reading. The queue yields to playing, high CPU load, new xruns and **Protect**. The device stores readings separately from corrections by saved version, scene and output mode.

On a playing mixed rig, choose **Measure now** or **Re-measure** to preview the current controls. The preview excludes changes still waiting to reach the engine. Closing the popover discards it.

The browser sends the owner session, source revision and control revision to `POST /api/v1/calibration/preview`. The device rejects stale requests. A successful preview returns one LUFS reading from a separate worker.

### Even out a saved preset

1. Save and play any draft first. Unsaved edits stay out of the measurement.
2. Choose **Even out this preset** from **Boost** or **Rig preferences** in the bottom bar. On a smaller Focus screen, open **Tools → Rig preferences**.
3. Allow a break in playing. The device runs the reference phrase through the saved version, including every scene of a mixed rig, then applies the correction.

Factory sounds include reference measurements. A direct stereo copy of a measured TONE3000 chain can reuse its reading if the file and output mode match. Measure again after editing the signal path or changing between Mono and Stereo.

### Even out the Gapless Bank

In **Library → Gapless Bank**, allow time for missing readings during a break.

| Action                                      | Result                                                                                                                                  |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| **Even out bank**                           | Checks saved rigs without restarting audio.                                                                                             |
| **Prepare & restart audio**                 | Checks planned rigs by default, including the playing rig if it belongs to the bank. A failed measurement stops preparation for review. |
| Clear **Even out levels before restarting** | Skips the automatic check. Existing corrections still apply.                                                                            |
| **Load now without evening out**            | Stops measuring, keeps the levels measured so far and loads the bank.                                                                   |

### How corrections work

Even out targets **−25 LUFS** on the reference phrase. This leaves room for picking peaks and reduces the number of quiet sounds that hit the boost limit.

- **Signal path.** Correction follows the rig, preserving the drive into amps and pedals. The device measures before master volume and Venue EQ using the current Mono or Stereo setting.
- **Boost limit.** Attenuation can go as far as needed. Boost stops at 12 dB. A very low reading usually means the phrase produced little sound.
- **Versions.** Each saved version has separate readings. Manual preset and scene boosts still apply and follow the shared ID. A scene correction replaces an older whole-preset measurement.
- **Missing models.** TONE3000 uses the blocks available for playback. The render skips missing models and leaves the original file intact. A preset with no available models cannot be measured.
- **Chart.** The chart predicts the result from stored corrections without rendering a second time.

**Lead and Solo.** For presets beginning with “Oxidal · ”, scenes named Lead or Solo target an extra 1.5 LU. Renamed presets and custom scene names use the common target.

If the boost limit prevents that lift, the device turns down other scenes from the same measured version by up to 9 LU. This includes the saved opening sound when no scene is selected.

### How it measures

- The phrase is eight seconds of synthesised plucked strings at −18 dBFS peak:
  a strummed chord, palm-muted low notes, a power chord, single notes, a soft
  arpeggio, held lead notes and muted funk strokes.
- Loudness follows [ITU-R BS.1770](https://www.itu.int/rec/R-REC-BS.1770) with
  gating: 400 ms blocks, ignoring blocks below −70 LUFS or more than 10 LU
  under the average. Gaps in a gated sound do not lower the reading.
- A separate low-priority worker renders the phrase in memory. It never opens
  an audio or MIDI device and never changes the playing sound.
- One measurement runs at a time. Cancelling stops that worker; playback
  continues.
- When a scene chosen on screen needs a lower level, the level drops first, so
  the change is never louder than either scene. A scene changed by footswitch
  gets its level one step later.
- The level, the startup choice and the recovery copy are saved in the
  background after the sound has changed, so a slow SD card cannot hold up the
  next scene or preset.

The phrase is a repeatable comparison. It is not a guarantee for every guitar,
playing style or long effect tail. Mono measurement is tested with one-sided
and phase-opposed signals, because summing channels changes loudness; see
[EBU Tech 3343](https://tech.ebu.ch/docs/tech/tech3343v4_1.pdf).

## Related

- A scene changes the routing inside a rig. See
  mixed rigs and scenes.
- Select a block in a running rig to try another NAM capture or impulse
  response, then save a named copy to keep it.
- Source: audio device API and
  playback tests.
- Architecture and setup.
