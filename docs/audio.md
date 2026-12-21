# Audio setup and playback

Oxidal uses ALSA on Linux. This page covers choosing an interface, changing
settings safely, what plays at power-on, guitars, the tuner and level matching.

## Get sound

1. Connect your audio interface and open **Settings → Audio**.
2. Refresh the device list, then choose an input and an output. Start with both
   on the same interface.
3. Choose a saved preset in **Library** and start playback.
4. Open [Soundcheck](monitoring.md) to check input and output levels before you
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

The settings dialog separates calculated times from measurements.

- One-way buffer time is period frames × periods ÷ sample rate.
- It does not include converter or USB delay.
- To measure the whole path, connect an output to an input on the interface
  and measure the round trip.
- Recovered xruns, missed deadlines and invalid samples are reported for the
  trial when the worker measures them.

## What plays at power-on

Choose **Library → Mine → ⋯ → Play when Oxidal starts**, or set it in the
audio settings. There are three choices.

| Choice           | Behaviour                                                                                   |
| ---------------- | ------------------------------------------------------------------------------------------- |
| **Stay silent**  | Audio waits until you start it.                                                             |
| **Last session** | Plays the last preset you played, as saved. Each preset you start or switch to replaces it. |
| **A preset**     | Plays one pinned saved version. Later playing does not change it.                           |

- A failed or cancelled start, automatic recovery and Save alone do not change
  the choice.
- Last session follows only while play at power-on is on.
- Start-up uses the preset's saved values. Unsaved edits and temporary live
  values are not included.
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

- With nothing playing, the tuner opens the interface itself with the last
  audio settings. That session is always muted and ends when the tuner closes.
- A device that has never played anything has no audio settings yet, and the
  tuner says so.
- In tests the detector resolves synthetic string tones to within 0.2 cents.
  It has not been compared with a reference tuner on real instruments.

## Output protection

The live ALSA path limits sample peaks after master volume to −1 dBFS. Both channels use the same gain. The guard uses the current buffer and releases over roughly 120 ms per time constant. It adds no extra buffer. This is a sample limit, not a true-peak measurement.

Device history counts frames above the ceiling before protection (`limited_frames_total` in CSV). Output meters measure the result. If the counter rises often, lower the master. The guard cannot repair distortion at the input or inside a pedal.

## Matched comparison

For a saved mixed rig with live control changes, open **Preset changes** or **Review & undo** and choose **Prepare matched A/B**. The device renders the same eight-second reference phrase twice, once through the saved scene and once through the current control snapshot. The isolated worker uses CPU while it prepares. Wait for a break in playing on a demanding rig.

Choose **A · Saved** or **B · Edited** to hear the loop through the browser's output. Start with a low playback volume. Switching between the two keeps the same position. **Stop** or close the changes panel to stop playback. The comparison leaves the device's playing rig, calibration and saved sound alone. This option requires a saved mixed rig, with no outstanding scene drafts. An automatic working copy uses its original saved rig or imported TONE3000 sound as the A side.

The worker measures after one settling second, respects the current mono fold and brings both versions down to the quieter reading or −25 LUFS, whichever is lower. A common peak limit preserves the difference. Silent or invalid renders are rejected. The preview excludes the venue EQ and master level.

The browser posts the mixed control session, source revision and control revision to `/api/v1/calibration/compare`. The device checks them against its snapshot before preparing the clips. A successful reply contains a little-endian unsigned 32-bit sample rate followed by interleaved signed 16-bit little-endian frames in saved left, saved right, edited left, edited right order. The reply is sent with caching disabled.

## Even out

**Rig level** displays the loudness of a reference phrase, including any
applied correction and excluding manual boosts. A positive number means
the sound is louder than its target. **Matched** and **Reference** mean
the difference is within 1 dB. **Review** means the phrase was silent or
the 12 dB boost limit leaves the sound too quiet. Check linked models,
gate thresholds and routing before adding gain.

The device queues a background reading when you import a TONE3000 preset
or save a personal rig. **Pending** includes time spent waiting for quiet
input and processing headroom. The queue yields to active playing, high
processor load, new xruns and Protect. It requires a running stream with
current meters. The device stores these readings separately from playback
corrections, keyed by the saved version, scene and output mode.
New readings alone never change gain.

On a playing mixed rig, **Measure now** or **Re-measure** renders current
controls in a separate worker. The browser sends the owner session, source
revision and control revision to `POST /api/v1/calibration/preview`.
The device rejects a changed cursor and returns a single LUFS reading for
a successful preview. Closing the popover discards that preview. Changes
that have not reached the audio engine are excluded.

In Rig, choose **Even out this preset** from **Boost** or the bottom bar's **Rig preferences**. On a smaller Focus screen, open **Tools**. This runs the reference phrase through the indicated saved version, including every scene of a mixed rig. A direct stereo copy of a measured TONE3000 chain can reuse its reading when the file and output mode match. An edited signal path needs its own measurement. Save and play a draft first. Unsaved changes stay out of the measurement. The device applies the new correction after the run. The background render uses processor time, so leave it until a break in playing.

In **Library → Gapless Bank**, choose **Even out bank** to check the saved
rigs without restarting audio. **Prepare & restart audio** checks the
planned rigs by default, including the playing rig if it belongs to the bank.
Uncheck **Even out levels before restarting** to skip that check. Existing
corrections still apply. Allow time for missing readings during a break.
A failed measurement stops automatic preparation so you can review it.

Even out aims for −25 LUFS on the reference phrase before master volume.
The lower target leaves room for picking peaks and reduces the number of
quiet sounds that hit the boost limit.

- In scenes named Lead or Solo in presets starting with “Oxidal · ”, the target is 1.5 LU higher. If the boost limit prevents that lift, the other scenes of the same measured revision come down by up to 9 LU. This includes the saved opening sound when no scene is selected. Renamed presets and custom scene labels use the common target.
- Measurements follow the saved revision. If two visible versions share a preset and scene ID, Even out keeps separate readings. The manual preset and scene boosts still follow the shared ID.
- The correction applies after the rig, preserving the drive into amps and pedals. Manual boosts still apply.
- Factory sounds carry reference measurements. Run Even out by hand for presets you
  make or change.
- A sound is turned down as far as it needs, and turned up by at most 12 dB.
  A reading far below the target usually means the sound hardly reacted to the
  phrase.
- TONE3000 measurement uses the same available blocks as playback. If a file only links to a missing model, its block is omitted for this render. A preset missing all its models cannot be measured. The original stays intact.
- It measures the saved preset and the selected scene, not unsaved edits.
- It measures before master volume and Venue EQ, with the same Mono or Stereo
  setting as playback. Changing that setting means measuring again.
- A scene's correction replaces an older whole-preset measurement.
- The chart shows the predicted result of the stored corrections. It is not a
  second measurement.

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

The phrase is a repeatable comparison. It is not a guarantee for every guitar,
playing style or long effect tail. Mono measurement is tested with one-sided
and phase-opposed signals, because summing channels changes loudness; see
[EBU Tech 3343](https://tech.ebu.ch/docs/tech/tech3343v4_1.pdf).

## Related

- A scene changes the routing inside a rig. See
  [mixed rigs and scenes](mixed-engine.md).
- Select a block in a running rig to try another NAM capture or impulse
  response, then save a named copy to keep it.
- Source: [audio device API](../crates/oxidal-api/src/audio.rs) and
  [playback tests](../crates/oxidal-api/tests/playback.rs).
- [Architecture](architecture.md) and [setup](setup.md).
