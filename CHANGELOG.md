# Oxidal 1.0.0

Oxidal is an open-source guitar and bass amp modeler and multi-effects processor for Linux. Audio runs on the device through a USB audio interface. A phone, tablet or computer controls the rig through a browser. Installed sounds work offline.

## Hybrid rigs and scenes

- **TONE3000 and LV2** — Combine compatible `.t3kpreset` files, Neural Amp Modeler (NAM) captures, cabinet impulse responses and LV2 effects in one rig. At 48 kHz, compatible presets with separate amp and cabinet stages also accept effects between those stages.
- **Parallel paths** — Import multiple presets as separate scenes or blend them in parallel. Set the level, bypass state and pedal controls for each scene.
- **Gapless scene switching** — Within a prepared rig, Oxidal changes the mix and controls without stopping the audio stream or reloading the rig. The scene fade smooths level changes. Delay and reverb after the paths merge can continue ringing through the change. With branch sleep enabled, a sleeping path can take time to become audible.
- **Gapless preset switching** — Organise rigs in **Gapless Bank**, pin the ones to prepare first and choose a starting scene and fade for each. Switch between prepared rigs from Edit, Perform or a MIDI controller without restarting the audio stream. Bank pads only recall rigs marked **Ready**. Loading an unprepared rig outside the bank can interrupt audio.
- **Rig spillover** — Choose Preserve in Rig preferences to let delay and reverb ring over the next prepared rig. Choose Cut to end the outgoing sound with the crossfade. Long tails use additional DSP.
- **Scene blend** — Fade the previous scene out over 0.5–10 seconds while the next scene starts. Oxidal remembers the blend time per preset.

### Example of a two-amp rig

| Path          | Signal chain                                                 |
| ------------- | ------------------------------------------------------------ |
| Clean         | LV2 compressor → clean TONE3000 amp capture → cabinet        |
| Driven        | Oxidal Fuzz → driven TONE3000 amp capture → LV2 EQ → cabinet |
| Shared output | Mix both paths → Oxidal Echo → Oxidal Bloom                  |

## Rig editor and preset library

- **Focus canvas** — Arrange blocks, pin controls and add notes to the rig. Edit the chain with audio stopped, including when a rig exceeds the device’s processing capacity.
- **Compare scenes** — Check path levels, control values and bypass changes between two scenes while the current scene keeps playing.
- **Morph** — Move between two scenes’ path levels and smooth LV2 settings. Tap a footswitch to start, hold the mix with a second tap and reverse with a third.
- **Rig health** — Open the status dot beside Mute in Focus to check the running rig.
- **Load estimate** — Check the estimated processing cost of each path before playback. Capacity depends on the models, effects, buffer size and hardware. There is no fixed number of slots.
- **Preset versions** — Save named versions and restore earlier settings. Editing an imported preset leaves the original file intact.
- **TONE3000 catalogue** — Connect an account to search for captures and audition them through the current rig with **Try through my rig**.
- **Factory collection** — The Library lists 331 factory rigs, including 291 with scenes. All-Night Atlas, for example, uses ten amp captures across eight paths. Each rig lists any third-party captures or effect packs that require a separate download.

## Oxidal pedals

All ten pedals support mono and stereo. Each can run before an amp, on a parallel path or after the paths merge.

| Pedal       | Function                                                                                                                                                                        |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Pitch**   | Shifts up or down by up to two octaves. Blends dry and shifted signals and reports latency for parallel path alignment.                                                         |
| **Bloom**   | Eight reverb modes including Room, Hall, Plate, Spring, Cloud, Bloom, Shimmer and Nonlinear. Shimmer adds a rising octave or fifth.                                             |
| **Echo**    | Eight delay modes with up to four seconds of delay, tempo sync and hold. Modes include tape, reverse, ducking and stereo ping-pong.                                             |
| **Motion**  | Chorus, flanger, phaser, vibe, rotary, tremolo, harmonic tremolo, vibrato and ring modulation.                                                                                  |
| **Moment**  | Captures the last phrase for looping, reverse playback, stretching and overdubbing. Scenes can recall the phrase while the pedal remains loaded. The loop stays in memory only. |
| **Hold**    | Freezes a note or chord as a drone while the live input continues.                                                                                                              |
| **Sustain** | Maintains a note or chord until the next attack or mute. Harmonic mode sustains an overtone.                                                                                    |
| **Swell**   | Fades in each note automatically to soften the pick attack.                                                                                                                     |
| **Fuzz**    | Controls drive, tone, level and the blend of clean and distorted signals.                                                                                                       |
| **Wah**     | Sweeps a resonant filter or recalls a fixed position per scene.                                                                                                                 |

## LV2 effect packs

The ARM64 bundle includes the **LittleFly** overdrive. Ten optional LV2 packs are available under **Settings → Effects**.

| Optional pack    | Plugins passing the audio check | Optional pack    | Plugins passing the audio check |
| ---------------- | ------------------------------: | ---------------- | ------------------------------: |
| Guitarix         |                              70 | Dragonfly Reverb |                               4 |
| Calf Studio Gear |                              37 | Invada Studio    |                              14 |
| x42              |                              44 | MDA LV2          |                              31 |
| SWH              |                              78 | FOMP             |                               4 |
| ZamAudio         |                              12 | DISTRHO Ports    |                               9 |

**303 plugins** across these packs produced finite, non-silent output in automated tests. The count excludes the built-in pedals and LittleFly. Individual plugins still need to work with your rig’s channel layout. See the [LV2 catalogue](https://github.com/oxidalhq/oxidal/blob/v1.0.0/docs/lv2-plugins.md) and [test results](https://github.com/oxidalhq/oxidal/blob/v1.0.0/docs/lv2.md).

## Practice and recording

- **Oxidal Splitter** — The ARM64 bundle includes the runner and ONNX Runtime. Four- and six-stem separation requires [compatible model files](https://github.com/oxidalhq/oxidal/blob/v1.0.0/docs/media.md#splitter-runtime) licensed for your use. Model weights are excluded. Importing existing stems works without them. Mute, solo and adjust individual levels during playback. Save multiple mixes per song and export individual stems as WAV files.
- **Backing tracks** — Seek on the waveform, set A/B loops and adjust speed from 0.5× to 1.5× without changing pitch. Detect tempo, correct the downbeat and set the click level independently. MIDI controls include pause, track selection and ten-second jumps.
- **Songbook** — Import ChordPro, Markdown or plain text. Display scrolling chord sheets beside the rig and link them to set list entries. Insert sections and jump to individual verses or repeated choruses.
- **Section cues** — Save timestamps and A–B loops with a linked backing track. See the current and next sections in Focus and Perform. Cue a section or loop a passage without switching the rig. Scene names are reminders.
- **DI recording and reamping** — Record the dry instrument while monitoring the full rig. Replay the same take through different presets or scenes. Reamps exclude the backing track and can include up to ten seconds of delay and reverb tails.

### Metronome

| Setting       | Options                                                                      |
| ------------- | ---------------------------------------------------------------------------- |
| Tempo         | 40–240 BPM or tap tempo. Echo, Motion and Moment can follow the same tempo.  |
| Meter         | 1–16 beats per bar in quarter or eighth notes, with individual beat accents. |
| Subdivision   | Eighths, triplets or sixteenths, with adjustable swing.                      |
| Click         | Beep, wood, hi-hat or rim. Left, right, both channels or visual only.        |
| Count-in      | One or two bars before a backing track.                                      |
| Gap click     | Alternates audible and silent bars for timing practice.                      |
| Speed trainer | Increases the tempo at set intervals up to a target BPM.                     |

## Tuner and soundcheck

- **Strobe tuner** — Reads the raw input before the gate and pedals, from a five-string bass’s low B to 1.6 kHz. The reference pitch is adjustable from 430 to 450 Hz. Opening the tuner mutes the output. Closing it restores the previous state. The tuner can use the saved interface settings with playback stopped.
- **Guitar profiles** — Store input trim and gate settings per instrument. **Measure strum** sets the trim from the input level.
- **Even out** — Matches saved presets and scenes to a reference level of −18 LUFS using the same test phrase.
- **Venue EQ** — Adjusts the main outputs for the room without changing presets or recordings.

## Stage and MIDI

- **Set lists** — Each entry can recall its own opening scene, backing track, stem mix and chord sheet, even when the same preset appears more than once.
- **Perform** — Large pads control scenes, presets and switches. **Protect** blocks edits while keeping performance controls available.
- **MIDI** — Guided setup maps footswitches to scene changes, tap tempo, the tuner, a temporary 3 dB boost and other controls.

## Operating system and hardware

| Platform                      | Status                                                                                |
| ----------------------------- | ------------------------------------------------------------------------------------- |
| Raspberry Pi 5, ARM64         | Tested with 8 GB RAM, a 32 GB microSD card and a Hotone Jogg USB interface at 48 kHz. |
| Linux x86-64                  | Preview of the host and web interface. The audio engine is absent from this build.    |
| Phones, tablets and computers | Browser control over the local network. E-paper mode disables canvas animations.      |

- **Operating system** — 64-bit Raspberry Pi OS Lite, based on Debian 13. The Pi runs without a monitor, keyboard or mouse.
- **Setup** — Connect over Ethernet or the Pi’s Wi-Fi hotspot and open `https://oxidal.local`. Select the audio interface, check levels and choose a startup preset.
- **Installation** — The ARM64 download contains the application files. The image builder combines them with Raspberry Pi OS Lite to create a bootable SD card image. Keep the generated passwords and device certificate in a private setup folder.

## Raspberry Pi 5 performance

Measurements used the Hotone Jogg at 48 kHz. Results depend on the models, effects and buffer size. Buffer times below cover one processing cycle. Round-trip latency was not measured.

### NAM captures in one rig

At 96 frames (2 ms per buffer), the tests measured several captures processing together.

| Model   | Instances tested | Clean runs | Suggested starting point with effects |
| ------- | ---------------: | ---------: | ------------------------------------: |
| A2 Full |                5 |     3 of 3 |                                     3 |
| A2 Lite |                7 |     2 of 3 |                                     4 |

### Switching between prepared rigs

The largest test covered **15 lightweight NAM instances across 14 prepared rigs**. During 45 seconds with the output muted, the Pi completed 39 switches without a buffer underrun, overrun or missed deadline. This count includes prepared instances and does not establish how many captures can run continuously in one rig.

| Buffer at 48 kHz | Processing time available | Prepared-rig test                                            |
| ---------------- | ------------------------: | ------------------------------------------------------------ |
| 64 frames        |                   1.33 ms | 3 instances passed consistently. 4 passed four of five runs. |
| 128 frames       |                   2.67 ms | 6 passed. 7 missed a deadline in both repeat runs.           |
| 256 frames       |                   5.33 ms | 15 passed in the largest test.                               |

### Effects and parallel paths

- One NAM instance followed by 32 stereo effects ran cleanly at both 64 and 128 frames.
- With nine presets containing 30 model blocks at 256 frames, running all paths together used a median 90% of the buffer time and missed deadlines. Playing one scene at a time with silent branches asleep reduced the median to 18%. All models stayed in memory and no callbacks ran late in that test.
- In the nine-preset test, a sleeping path became audible 120–220 ms after a scene change request. This includes the time to process the request.

## Documentation

See [hybrid rigs and scenes](https://github.com/oxidalhq/oxidal/blob/v1.0.0/docs/mixed-engine.md), [the pedal guides](https://github.com/oxidalhq/oxidal/blob/v1.0.0/docs/native-effects.md), [practice and recording](https://github.com/oxidalhq/oxidal/blob/v1.0.0/docs/media.md), [audio and tuning](https://github.com/oxidalhq/oxidal/blob/v1.0.0/docs/audio.md), [the Pi image guide](https://github.com/oxidalhq/oxidal/blob/v1.0.0/os/README.md#build-the-raspberry-pi-image), [first-time setup](https://github.com/oxidalhq/oxidal/blob/v1.0.0/docs/setup.md) and [rig capacity measurements](https://github.com/oxidalhq/oxidal/blob/v1.0.0/docs/capacity.md).
