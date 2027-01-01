<!--
SPDX-FileCopyrightText: 2026 Richard Sentino
SPDX-License-Identifier: AGPL-3.0-only
Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.
-->

<p align="center">
  <img src="apps/web/public/brand/wordmark.svg" alt="Oxidal" width="360">
</p>

<p align="center">
  <strong>Build a guitar or bass rig on a canvas: amp captures, effects and scenes, running on Linux.</strong>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/licence-AGPL--3.0-blue" alt="Licence: AGPL 3.0"></a>
  <img src="https://img.shields.io/badge/runs%20on-Linux%20arm64-333?logo=linux&logoColor=white" alt="Runs on Linux arm64">
  <img src="https://img.shields.io/badge/tested%20on-Raspberry%20Pi%205-555" alt="Tested on Raspberry Pi 5">
  <img src="https://img.shields.io/badge/plays-TONE3000%20presets-555" alt="Plays TONE3000 presets">
</p>

Oxidal turns a small Linux computer into an amp modeler and multi-effects unit.
Plug in a USB audio interface, open the rig in a browser on your phone, tablet
or laptop, and play. Once your sounds are on the device, it works offline.

Switch from rhythm to lead with **gapless scene switching**, or crossfade
to a completely different amp, cabinet and pedal chain with **gapless rig
switching**. Both keep the audio stream running. Use [spillover and scene
blend](#spillover-and-scene-blend) to control how the previous sound ends.

> [!IMPORTANT]
> **Tested hardware** — Raspberry Pi 5 (8 GB) with a Hotone Jogg USB audio
> interface. The ARM64 application bundle requires an existing Oxidal installation.
> For a new SD card, [use the Oxidal OS image](docs/oxidal-os.md).

![Oxidal Focus layout showing a rig with two parallel amp paths and an open effect editor](docs/assets/screenshots/focus-map.png)

## Highlights

| Area                                                        | What you get                                                                                                      |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| **Rig**                                                     | A map of your signal chain. Drag blocks to reorder them, branch into parallel paths and pin the controls you use. |
| **TONE3000**                                                | Drop a `.t3kpreset` on the canvas and play it on TONE3000's own engine. See [TONE3000](#tone3000).                |
| **[Gapless scene switching](#gapless-scene-switching)**     | Change paths, pedal states and settings within the playing rig. No bank required.                                 |
| **[Gapless rig switching](#gapless-rig-switching)**         | Crossfade between complete rigs prepared in the Gapless Bank.                                                     |
| **[Spillover and scene blend](#spillover-and-scene-blend)** | Let echoes ring across prepared rigs or fade a scene out over 0.5–10 seconds.                                     |
| **Effects**                                                 | Eleven built-in effects, plus LV2 effects from packs you install in Settings.                                     |
| **Chain size**                                              | No fixed limit on effects in a chain or on parallel paths. The hardware's processing power decides.               |
| **Notes**                                                   | Sticky notes on the canvas for reminders, lyrics or chords, saved with the preset.                                |
| **Stage**                                                   | Set lists, on-screen pads, MIDI foot control and a built-in tuner.                                                |
| **Play along**                                              | Backing tracks with loop, speed and click, and chord sheets that scroll.                                          |
| **Stems**                                                   | Split a song into four or six parts on the device, then mute or solo any of them.                                 |
| **Headless**                                                | Set up Wi-Fi, install effects, back up and open a terminal on the device, all from the browser.                   |

## TONE3000

Oxidal plays TONE3000 presets on TONE3000's own engine. It builds the
open-source [TONE3000 plugin](https://github.com/tone-3000/tone3000-plugin)
code at a pinned revision, so a `.t3kpreset` is processed by the same code
that made it.

| Area      | What Oxidal does                                                                                                                                |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Engine    | Builds TONE3000's preset and DSP code. The revision and Oxidal's patches are in [`sources.json`](native/tone3000/sources.json).                 |
| Presets   | Drop a `.t3kpreset` on the canvas, or import it in Library. The file stays in its original format; editing saves your own copy.                 |
| Blending  | Drop two or more presets to play them as parallel paths, each with its own level.                                                               |
| Around it | Put Oxidal and LV2 effects before or after a preset, and switch them with scenes.                                                               |
| Catalogue | Connect a [TONE3000 account](docs/tone3000-account.md) to search from **Library → TONE3000**, then **Play**, **Try through my rig** or **Get**. |
| Credit    | Blocks show the capture's name, creator, licence and link when the device has them.                                                             |
| Captures  | Loads single [NAM](https://github.com/sdatkinson/NeuralAmpModelerCore) amp, cabinet and full-rig captures, and impulse responses.               |

- A preset needs its model data inside the file. Oxidal keeps a preset without
  it in the Library but cannot play it.
- Oxidal ships no presets, captures or impulse responses from TONE3000.
- Oxidal is an independent project. It is not affiliated with or endorsed by
  TONE3000.

See [TONE3000 preset compatibility](docs/native-tone3000.md) and
[Library](docs/library.md#tone3000-browse-try-and-keep).

## Why the same NAM capture can sound different

A `.nam` file captures part of a signal chain. A pedal capture might need an
amp and cabinet after it. A full-rig capture may already include both. Even
with the same file, the level going into the capture can change how hard
the amp breaks up.

| If you hear…                        | Check first                                                               |
| ----------------------------------- | ------------------------------------------------------------------------- |
| More distortion or less pick attack | Compare interface gain, guitar trim and any boost before the capture.     |
| A harsh, fizzy top end              | Check whether an amp-only capture needs a cabinet impulse response (IR).  |
| A dark or muffled sound             | Check for a second cabinet on a full-rig capture.                         |
| A narrower sound or missing effects | Match mono or stereo output, parallel paths and the preset's wet/dry mix. |
| A louder sound with similar drive   | Compare output gain, preset boosts and automatic level matching.          |

**For a fair comparison**, replay the same dry guitar take through both
systems. Use the same capture file, cabinet and routing. Match the level
feeding the model first, then match listening volume **after** the rig.
Use the same headphones or speakers and compare with global EQ bypassed.

In Oxidal, [Measure strum](docs/audio.md) sets your guitar's input trim.
[Even out](docs/audio.md#even-out) adjusts the finished rig's output using
a reference phrase. It leaves the capture file and the drive into the amp
unchanged. A complete `.t3kpreset` can include effects and routing that you
won't hear by loading just one of its NAM files.

## Consistent preset levels

**Rig level** compares the current sound with a fixed guitar phrase at
−25 LUFS before master volume. The live input and output meters still
follow your playing. Hover over a reading or focus it with the keyboard
to see what it means.

- Oxidal factory rigs carry reference measurements. **Save as copy** lets
  you edit a sound while keeping the factory version intact.
- Saving a personal rig or importing a `.t3kpreset` queues a local check.
  The reading alone leaves your volume unchanged. Choose **Even out this
  preset** to adjust the output of the saved sound and its scenes.
- During sound design, **Measure now** checks a playing mixed rig without
  saving it. [Gapless Bank preparation](docs/audio.md#even-out) checks and
  matches saved rigs by default.

We test the Oxidal collection and use the nine TONE3000 factory presets
from the v0.0.14 plugin as external references. Those nine files are not
bundled. Their original levels vary, so each sound is measured separately.

## Where it runs

Oxidal needs 64-bit Linux with ALSA, Lilv and systemd. Any device with a
browser can control it.

| Hardware                                            | Status                                                             |
| --------------------------------------------------- | ------------------------------------------------------------------ |
| Raspberry Pi 5, 8 GB                                | Tested. Runs headless on 64-bit Raspberry Pi OS Lite (Debian 13).  |
| x86-64 Linux laptops, desktops and mini PCs         | In development. See the [install guide](docs/install.md).          |
| Raspberry Pi 4 and other ARM64 boards               | Planned. Not yet tested.                                           |
| Phones, tablets, e-paper readers, macOS and Windows | Remote control only, through a browser. They do not run the audio. |

See [Linux targets](os/README.md#target-installation-routes) for what each
planned target still needs.

## Get started

**On a Raspberry Pi 5**

1. Download the file ending in `-rpi5-arm64.img.xz` from the
   [latest release](https://github.com/oxidalhq/oxidal/releases/latest).
2. [Write it to a spare SD card](docs/oxidal-os.md#2-write-it). This erases the
   card.
3. Connect a USB audio interface and power on the Pi.
4. Join the Oxidal Wi-Fi hotspot, or connect Ethernet, and open
   `https://oxidal.local`. The [setup guide](docs/setup.md) explains how to
   trust the device certificate and where to find your password.
5. Choose your audio interface in **Settings**, pick a sound in **Library**
   and start audio. Keep the output level low the first time.

See the [setup guide](docs/setup.md) and [audio setup](docs/audio.md).

**On an existing Ubuntu, Debian or Raspberry Pi OS system**

The `.deb` package is in development and has not been tested on a real
computer yet. Follow the [install guide](docs/install.md).

![Oxidal's welcome screen with a Start setup button](docs/assets/screenshots/setup-welcome.png)

**Without any hardware**

You can run the browser interface on macOS, Windows or Linux to look around.
It makes no sound. See [Development](#development).

## Features

### The rig canvas

The Rig opens in **Focus**: a map of your signal chain that you can zoom, pan
and rearrange. Select a block to open its controls, and pin the ones you want
to keep in reach. The Library, player and chord sheet open in docks beside the
rig. On an e-paper screen, Focus draws without animation. The earlier
**Classic** layout is still available in **Settings → Display**.

See the [interface guide](docs/interface.md).

Use [Compare scenes](docs/interface.md#scenes-saving-and-history) to see which path levels,
controls and bypass settings change before you switch. Open [Rig health](docs/monitoring.md#rig-health-in-focus)
from the status dot beside Mute to check the running rig.

### Morph with a footswitch

Move between two scenes’ path levels and smooth LV2 settings. Tap once to start, tap again to hold the mix, then tap to reverse. [See the Morph guide](docs/morph.md) for timing diagrams, an example four-switch page and expression control.

### Gapless switching

#### Gapless scene switching

Stay in one rig for the whole song. A rhythm scene might blend two amp
paths. For the solo, a lead scene can bring one amp forward, switch on a
wah and raise the delay mix.

Oxidal keeps the processors running and smooths the changes to path levels,
bypasses and supported controls. You can use scenes without a Gapless Bank.
Place a shared delay or reverb after the paths join to let the last chord
ring over the scene change.

#### Gapless rig switching

Go from a clean amp with chorus to a high-gain rig with a different NAM
capture, cabinet, LV2 effects and routing. **Gapless Bank** loads the rigs
ahead of time so Oxidal can crossfade between them without loading plugins
during the switch.

**Gapless Bank has no fixed limit on the number of rigs you can add.**
Available memory determines how many rigs can stay loaded. Processing power,
rig complexity and buffer size affect how smoothly you can switch between them.
By default, Oxidal requests up to four additional rigs alongside the playing
rig. See [capacity and buffer size](docs/capacity.md#switching-between-prepared-rigs)
for Raspberry Pi 5 measurements.

1. Open **Library → Gapless Bank → Add presets**. Drag to reorder rigs,
   pin your priorities and choose a starting scene and fade for each rig.
2. Save your edits. If prompted, choose **Prepare & restart audio** before
   you play. Preparation briefly stops audio.
3. In **Edit** or **Perform**, choose a **Ready** pad. Loading a preset
   outside the prepared group can interrupt playback.

#### Spillover and scene blend

Play a chord through a delay, then switch to a dry rhythm sound. **Gapless**
means the audio stream keeps running. **Spillover** determines whether you
still hear the repeats.

| What you want                  | Where to set it                                                                               | What you hear                                                            |
| ------------------------------ | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Echoes over the next rig       | On the rig you are leaving, open **Rig preferences → Rig spillover** and choose **Preserve**. | New notes go to the next prepared rig. The old delay and reverb decay.   |
| A clean break between rigs     | Choose **Cut**.                                                                               | The outgoing sound ends with the bank crossfade.                         |
| A gradual change within a song | In the scene row, open **⋯ → Scene change → Blend**.                                          | The previous scene fades out over 0.5–10 seconds as the next one starts. |

Changing rig spillover reloads a working copy. Save the edit and prepare
the saved version in Gapless Bank. A shared delay or reverb after the
scene paths meet can keep ringing across scene changes. Keeping tails
alive uses extra DSP. [Transition settings and limits](docs/mixed-engine.md#spillover-and-scene-blend).

#### Four switches, four rigs, 16 sounds

With four prepared rigs and four scenes in each, you can reach all 16 sounds
from one page of a four-switch MIDI controller. Here's an example bank in
**Auto Scene** mode.

```text
Pick a rig         Then use the same switches to pick a scene

                   A            B        C          D
A  Beefy Blues     Glass Clean  Push     Brutal     Wah Lead
B  Surf            Dry          Spring   Tremolo    Slapback
C  Ambient         Glass        Swell    Shimmer    Pad
D  Blue Hammer     Thick        Blues    Brutal     Lead
```

Press **D** for Blue Hammer, then **C** for Brutal. Press **C** again to
return to rig selection while Brutal keeps playing. Now **A** recalls Beefy
Blues. In **Manual** mode, rig and scene switches keep their own assignments.

> Try your heaviest rigs at your usual buffer size before a show. Watch DSP
> and xruns while switching rapidly with long delays or reverbs.

[Prepare a bank](docs/library.md#gapless-preset-switching) ·
[Set up a Chocolate 1 or MIDI Captain](docs/midi.md) ·
[How scenes and crossfades work](docs/mixed-engine.md#three-ways-a-sound-changes)

### Effects

Sixteen effects are built in. Each works in mono or stereo.

| Effect                                  | What it does                                                                               |
| --------------------------------------- | ------------------------------------------------------------------------------------------ |
| [Bloom](docs/native-bloom.md)           | Reverb with eight voices, including room, hall, plate and spring.                          |
| [Echo](docs/native-echo.md)             | Delay of up to four seconds, set in tempo divisions, with hold.                            |
| [Motion](docs/native-motion.md)         | Nine kinds of modulation, including chorus, flanger, phaser and vibe.                      |
| [Moment](docs/native-moment.md)         | Catches the phrase you just played, then slows, reverses or stretches the loop.            |
| [Sustain](docs/native-sustain.md)       | Holds a note or chord steady until you mute it or play the next one.                       |
| [Fuzz](docs/native-fuzz.md)             | Two fuzz voices, a clean blend and a Bias that makes notes sputter.                        |
| [Wah](docs/native-wah.md)               | Opens with your picking, rocks in time, or stays at a position saved with a scene.         |
| [Filter](docs/native-filter.md)         | Low cut and high cut in one block, with three slopes and resonance.                        |
| [Gate](docs/native-gate.md)             | Quiets hiss and hum when you stop playing, by as much as you set.                          |
| [Compressor](docs/native-compressor.md) | Evens out loud and quiet playing, with one main Amount control.                            |
| [EQ](docs/native-eq.md)                 | Raises or lowers the bass, two places in the middle and the treble.                        |
| [Overdrive](docs/native-overdrive.md)   | Soft clipping added to the clean sound, so softer playing stays cleaner.                   |
| [Hum](docs/native-hum.md)               | Learns mains hum in the pauses and takes it away while you play.                           |
| [Hold](docs/native-hold.md)             | Freezes a ringing note or chord as a drone to play over.                                   |
| [Swell](docs/native-swell.md)           | Fades in each new note, like a volume-pedal swell without the pick attack.                 |
| [Pitch](docs/native-pitch.md)           | Shifts up or down by as much as two octaves, blended with the dry note or on its own path. |

For more, install LV2 effect packs such as Guitarix, Dragonfly Reverb and Calf
from **Settings → LV2 & stems**. Oxidal supports the plugins listed in the
[LV2 catalogue](docs/lv2-plugins.md), not every LV2 plugin.

See [Oxidal effects](docs/native-effects.md).

### Stage

Build a set list from your presets. Each entry can open on its own scene and
bring its own backing track, stem mix and chord sheet. **Perform** replaces the
editor with large pads for scenes, presets and switches. MIDI foot controllers
can recall scenes, step through presets and scroll the chord sheet.

![Oxidal Perform view with pads for song sections and effect switches](docs/assets/screenshots/perform.png)

See [Library](docs/library.md#set-list) and the
[interface guide](docs/interface.md).

### Practice

**[Transpose](docs/native-pitch.md)** shifts the live guitar by up to an octave either way. Use it beside Metronome or open Tools → Transpose. It stays with you when you change presets. Smooth chords steadies chords and low strings. Keep tone brings back the brightness a shift moves. The tuner and backing track keep their original pitch.

The player loops a section, changes speed from 0.5× to 1.5×, detects tempo and
runs a metronome. Oxidal can split a song into four or six stems on the device,
so you can mute the guitar and play the part yourself. The Pi image includes the splitter program. You can
[install a model in the setup guide](docs/setup.md#add-stem-splitting).

**Library → Songbook** imports and edits ChordPro, Markdown and plain-text
chord sheets. Jump to a verse or pick a specific chorus from **Sections**.
Link a backing track and [save timestamps and A–B loops](docs/media.md#save-a-timestamp-or-loop).
In Focus and Perform, the player shows the current and next sections.
**Cue** jumps to a section and **Loop** repeats a passage. Scene names are reminders.
You choose when to switch sounds.

See [backing tracks, stems and chord sheets](docs/media.md).

### Factory sounds

The Library lists 331 factory rigs, including 291 with scenes. The rigs
contain routing and settings only. A sound that
needs a TONE3000 capture or an effect pack says so and offers to fetch it.

See [Oxidal sounds](docs/factory-collection.md).

## Performance on Raspberry Pi 5

**At 64 frames, 14 parallel NAM paths ran at Lite 2× with zero late blocks or xruns in two 61-second trials.** The same test with 15 paths missed three deadlines.

**A four-rig Gapless Bank completed 720 commands at both 64 and 128 frames with zero late blocks or xruns.** We switched between Beefy Blues Stack Dual, Mesa Pitch Shift, Stereo Crunch Verb and Blue Hammer.

At 48 kHz the engine has **1.33 ms per block at 64 frames** and **2.67 ms at 128**. An earlier 64-frame run hit five xruns after 94 seconds. Start at 128 frames for a show and [test your own bank at 64](docs/capacity.md#repeat-with-the-updated-worker) in rehearsal.

| What we tested                                     | Frames | Result                                                          | Late blocks | Xruns |
| -------------------------------------------------- | -----: | --------------------------------------------------------------- | ----------: | ----: |
| Rig switches, scenes and Morph together            |     64 | 120 recalls, 160 scene changes and 440 Morph commands in 367 s  |           0 |     0 |
| Rig switches, scenes and Morph together            |    128 | 120 recalls, 160 scene changes and 440 Morph commands           |           0 |     0 |
| Gapless Bank with two Oxidal and two TONE3000 rigs |     64 | 120 recalls covering all 12 directions                          |          24 |     0 |
| Scene switching and blends                         |     64 | 96 changes across five rigs with up to eight scenes each        |           1 |     0 |
| Morph on its own                                   |     64 | 90 commands across five rigs                                    |           0 |     0 |
| 22 effects-only rigs prepared                      |     64 | One pass through the bank                                       |           9 |     0 |
| Rig spillover                                      |    256 | 36 recalls with Preserve and 36 with Cut                        |           0 |     0 |
| 14 parallel NAM paths, Lite 2×                     |     64 | Five distinct captures reused across 14 paths, two 61 s runs    |           0 |     0 |
| Five parallel TONE3000 chains, Lite 2×             |     64 | 11 NAM blocks, 61 s                                             |           0 |     0 |
| Four parallel TONE3000 chains                      |    256 | Eight NAM and three IR blocks playing together for 61.6 seconds |           0 |     0 |

- **Factory sounds.** We checked 138 installed revisions covering 655 saved scenes. Including retries, 129 completed a short test at 64 frames without xruns. Of those, 75 also had no late blocks.
- **Parallel paths.** The fifth complete chain caused startup xruns with the original settings at 256 frames. With all 11 NAM blocks set to **Lite 2×**, the five chains ran together at **64 frames** for 61 seconds with zero late blocks and zero xruns. This measured steady playback.
- **Test setup.** Raspberry Pi 5 (8 GB), Hotone Jogg, 48 kHz, four periods, looping reference riff and output muted or turned down. Guitar-to-speaker latency and audible clicks still need a physical check.

Check the loaded A2 size before trying an **Extreme** rig at 64 frames. Six
[temporary Lite 2× copies](docs/performance.md#factory-scene-checks) completed
96 scene changes without a late block or xrun. The installed copies had
startup xruns or missed deadlines.

See [Full vs Lite, oversampling and multi-core results](docs/performance.md) and [switching and capacity measurements](docs/capacity.md).

## How it works

```mermaid
flowchart TD
    Input["Guitar or bass input"] --> Front["Input trim and gate"]
    Front --> Rig["Rig: captures, effects and scenes"]
    Rig --> Mix["Session mix"]
    Backing["Backing track or stems"] --> Mix
    Mix --> Output["Venue EQ, master level and audio output"]
```

A background service stores presets, serves the browser interface and
supervises the audio. A separate audio process owns the interface and prepares
every capture and plugin before sound starts, so reading files stays out of
the audio path. The backing track joins after the rig, so your effects do not
change it.

The audio engine and API are written in Rust. The interface is TypeScript and
React. Audio goes through ALSA, and LV2 plugins are hosted through Lilv.

See [architecture](docs/architecture.md).

## Third-party content and licences

Oxidal's own code and documentation use the
[GNU Affero General Public License, version 3](LICENSE), except where a
component says otherwise. The Oxidal name and logo are not
granted under that licence.

| What                            | Where it comes from                                               |
| ------------------------------- | ----------------------------------------------------------------- |
| Oxidal effects and factory rigs | Included.                                                         |
| LittleFly drive plugin          | Included, under its own 0BSD licence.                             |
| TONE3000 captures and presets   | Not included. You download them with your own TONE3000 account.   |
| LV2 effect packs                | Not included. The device installs them from Debian when you ask.  |
| Stem-splitter model files       | Optional download in the Pi setup guide.                          |
| Native TONE3000 preset engine   | Optional. It builds against JUCE, which Oxidal uses under AGPLv3. |

Read [third-party licences and notices](THIRD_PARTY.md) before you build or
distribute the native components.

## Development

Requirements: Node.js 22.21, pnpm 10.32.1 and Rust 1.95.

```sh
rustup toolchain install 1.95.0 --profile minimal --component clippy,rustfmt
npm install --global pnpm@10.32.1
pnpm bootstrap
pnpm hooks:install
pnpm dev
```

The browser opens at `http://127.0.0.1:5173`. You do not need a Raspberry Pi
for interface and control work.

Before you commit a change, run the full check:

```sh
pnpm check
```

See the [development guide](docs/development.md) for the other checks, the
[architecture](docs/architecture.md) and the [documentation index](docs/README.md).

### How Oxidal is built

I’m Richard Sentino, the author of Oxidal. I also created
[AgenticFlowX](https://agenticflowx.github.io/) (AFX), a spec-driven development
framework I use for personal projects, open-source software and systems
running in production.

I lead the research, design the [architecture](docs/architecture.md) and
decide what’s ready to release. I use AFX to describe how a feature
should work and how I’ll test it. AI coding agents use those specifications
to help write and review code, build tests and maintain the documentation.

Much of that work happens with a guitar in my hands. Take [MIDI switching](docs/midi.md).
An automated test can tell me that a footswitch recalled the right rig. To hear
what happens to a sustained note, I play through the switch on a Raspberry Pi 5
with a Hotone Jogg. A crackle, a cut-off delay or a jump in volume can send me
back to the design even when the test passes.

### Commercial work and collaboration

I’m open to commercial projects and collaborations around Oxidal. If you’re
building audio hardware, developing effects or exploring a new use for Oxidal
in your product, I’d love to hear about it. [Find me on GitHub](https://github.com/rixrix).

### Reusing Oxidal code

If you use an agent to adapt Oxidal, ask it to preserve the copyright and licence notices. Review the [licence](LICENSE) and [third-party terms](THIRD_PARTY.md) before sharing your changes.

## Project

**Background.** Oxidal began as patches to
[PiPedal](https://github.com/rixrix/pipedal/pull/1) and the
[TONE3000 plugin](https://github.com/rixrix/tone3000-plugin/pull/1), made to
play TONE3000 presets on a Raspberry Pi at a live event. That stage rig became
the starting point for a standalone amp modeler.

**Credits.** Thanks to the [PiPedal](https://github.com/rerdavies/pipedal) and
[TONE3000 plugin](https://github.com/tone-3000/tone3000-plugin) contributors.
Oxidal's NAM code was developed against
[NeuralAmpModelerCore](https://github.com/sdatkinson/NeuralAmpModelerCore).

**Related.** [Desktop Nano Cortex](https://github.com/rixrix/deskop-nano-cortex)
is an unofficial desktop companion for the Nano Cortex by the same author.

## Contributions

Found a problem or have an idea? Open an
[issue](https://github.com/oxidalhq/oxidal/issues). Say which hardware and
audio interface you use.

Pull requests are for collaborators only: people with write access to this
repository. Changes from anyone else are not merged here.

You can still fork Oxidal, change it and share your version under the terms of
its [licence](LICENSE).

Copyright © 2026 Richard Sentino.
