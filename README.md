<p align="center">
  <img src="apps/web/public/brand/wordmark.svg" alt="Oxidal" width="360">
</p>

<p align="center">
  <strong>A Linux amp modeler and multi-effects processor for guitar and bass, built around Raspberry Pi 5.</strong>
</p>

Plug a USB audio interface into the Pi and open the rig in a browser on your
phone, tablet or laptop. Once your sounds are on the device, you can play offline.

![Oxidal Rig map showing a parallel guitar signal chain](docs/assets/screenshots/rig-view-map.png)

| Feature                      | What you can do                                                                                                                                          |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **TONE3000 and NAM**         | Audition a capture through your rig, play a full `.t3kpreset`, or add LV2 effects before and after it.                                                   |
| **LV2 plugin hosting**       | Install compatible LV2 plugins on your Linux device and use them alongside TONE3000 tones. Install supported packs directly from **Settings → Effects**. |
| **Parallel rigs and scenes** | Blend several amps and switch from clean to lead while shared delay and reverb tails ring out.                                                           |
| **Ten onboard effects**      | Sustain a chord, freeze a drone or turn the phrase you just played into a loop.                                                                          |
| **Stage control**            | Build a set list, link backing tracks and chord sheets, and recall scenes over MIDI.                                                                     |
| **Practice**                 | Split a song into stems, mute your part and loop a difficult passage at a slower tempo.                                                                  |

[Explore TONE3000](#tone3000-in-oxidal) · [Explore Extreme rigs](#extreme-rigs) · [Set up a Raspberry Pi](os/README.md) · [Read the docs](docs/README.md)

> [!NOTE]
> **For Nano Cortex players:** Oxidal’s creator also built an unofficial desktop
> companion for recalling presets and controlling effects over USB MIDI.
> See [Desktop Nano Cortex](https://github.com/rixrix/deskop-nano-cortex).

## TONE3000 in Oxidal

### Browse and play a tone

Connect your [TONE3000 account](docs/tone3000-account.md), then open
**Library → TONE3000** to search and filter the catalogue. Choose a tone and
decide how you want to hear it.

| In the browser         | What happens                                                                        |
| ---------------------- | ----------------------------------------------------------------------------------- |
| **Play**               | Downloads the first compatible NAM model and plays the capture on its own.          |
| **Try through my rig** | Keeps the model and lets you hear it through a NAM block in the rig you're playing. |
| **Get**                | Saves the model to **Tones and IRs** for later.                                     |

### Import a full preset

Open a compatible local `.t3kpreset` file to play the full preset through
Oxidal's native port of the open-source TONE3000 plugin. The original stays
in its native format. Editing creates your own copy, which you can save and use
in native or mixed rigs. Oxidal also loads individual NAM amp, cabinet and
full-rig captures, plus cabinet and room impulse responses.

The native engine is optional and its JUCE-linked build has separate licence
terms. Oxidal distributes no provider downloads, presets, captures or impulse
responses from TONE3000. See the [upstream plugin](https://github.com/tone-3000/tone3000-plugin),
[native engine guide](docs/native-tone3000.md) and [third-party licences](THIRD_PARTY.md).

### Play a native preset or build a mixed rig

Play an imported preset on its own to hear its saved TONE3000 chain. To put
effects around it, open **Library → New preset** and arrange the saved tone
with installed LV2 blocks. These are two example signal paths:

```mermaid
flowchart TD
    A["Guitar input"] -->|Native preset| B["Saved TONE3000 chain"]
    A -->|Mixed rig| C["Oxidal Wah · LV2"]
    C --> D["Saved TONE3000 chain"]
    D --> E["Oxidal Echo · LV2"]
    E --> F["Output"]
    B --> F
```

A compatible tone can also be split at 48 kHz to insert an effect between
its amp and cabinet. See [mixed rigs and scenes](docs/mixed-engine.md).

### Before you play a factory sound

Factory sounds include routing and settings. **TONE3000 captures and optional
third-party LV2 packs are separate downloads.** A sound that depends on one
needs it installed on your device before playback.

| When the set list shows  | What to do                                                                                  |
| ------------------------ | ------------------------------------------------------------------------------------------- |
| **Needs tones**          | Choose **Get tones** on the waiting sound to download its required captures.                |
| **Needs an effect pack** | Choose **Install pack** on the row. You can also install packs from **Settings → Effects**. |

Once its requirements are present, the waiting sound joins the play order
automatically. See the [Library guide](docs/library.md).

## Extreme rigs

**All-Night Atlas** takes a showband set from Studio Clean and Funk to Lead
and Big Finish. Ten A2 Lite NAM instances form eight parallel voices. Switching
scenes changes the blend while the shared Echo repeats and Bloom reverb tails
carry into the next part.

Find all ten rigs with the **Extreme** filter in Library. Three more to try:

| Rig                 | What to listen for                                  | NAM instances |
| ------------------- | --------------------------------------------------- | ------------- |
| Four-Circuit Studio | Four parallel pedal-and-amp circuits                | 8 A2 Full     |
| Clean Constellation | Eight voices for clean, funk, chime and jazz blends | 8 A2 Lite     |
| Ambient Choir       | Swells, held notes and shimmer                      | 6 A2 Full     |

**Measured on Raspberry Pi 5:** at 48 kHz and a 256-frame buffer, Oxidal ran
15 concurrent light NAM instances. At 96 frames, seven A2 Lite or five A2 Full
instances ran cleanly. Effects and routing also use CPU. Library shows guidance
for demanding rigs and lets you try them on your hardware. See the
[measurements](docs/capacity.md) and [full Extreme collection](docs/factory-collection.md#extreme-rigs).

## Presets and library

| Area             | What Oxidal supports                                                                                                                                      |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Oxidal sounds    | 195 read-only rigs with serial, parallel or scene-based routing. The Extreme filter finds the largest parallel NAM-and-LV2 rigs.                          |
| Mine             | Editable personal presets containing NAM tones, LV2 effects, scenes, MIDI assignments and named versions.                                                 |
| TONE3000 presets | Compatible `.t3kpreset` files are checked, imported and kept in their native format. Editing creates an Oxidal-owned copy.                                |
| Set list         | Ordered and repeated preset entries with independent scene, backing-track, stem-mix and chord-sheet links.                                                |
| Backup           | Presets, local captures, impulse responses, set-list order and MIDI mappings can be downloaded from the device. Chord sheets have a separate backup file. |

See [Library](docs/library.md), [Oxidal sounds](docs/factory-collection.md) and
the [preset format](docs/presets/format.md).

## How the audio engine works

One supervised worker owns the Linux audio interface. It prepares the NAM
models, LV2 plugins, routing and latency alignment before the render thread
starts. File access, model loading and control work stay outside the audio
callback.

```mermaid
flowchart TD
    Input["Guitar or bass input"] --> Front["Input trim and gate"]
    Front --> Rig["Prepared native and LV2 rig"]
    Rig --> Mix["Session mix"]
    Backing["Backing track or live stems"] --> Mix
    Mix --> Output["Venue EQ, mono, master and audio output"]
```

The backing player joins after the guitar rig, so preset effects and preset
boost do not alter the backing track. Venue EQ, mono, master level and mute
apply to the combined output.

Rigs support serial and parallel paths. Each scene can recall a different blend
of those paths. See [mixed rigs and scenes](docs/mixed-engine.md).

### Gapless switching

- **Scenes inside a prepared rig:** scene changes adjust path gains, bypasses
  and supported controls with sample-smoothed fades. Prepared processors stay
  running, and delay or reverb placed after the path mix can keep its tail.
- **Prepared whole rigs:** **Keep ready** loads a small set of alternatives
  before playback. They share one continuous PCM owner. Switching primes the
  incoming rig and crossfades it without loading a plugin during the switch;
  supported outgoing tails can continue until quiet.
- **Cold rig loads:** an unprepared rig is checked in an isolated worker and
  replaces the current stream only after it produces audio. This path can
  reopen the device, so Oxidal does not claim it is gapless.

The prepared switching path has automated coverage, but physical no-dropout
timing still depends on the Raspberry Pi, USB audio interface, buffer size and
rig load. See [mixed rigs and scenes](docs/mixed-engine.md) and
[audio setup](docs/audio.md).

## Oxidal effects

The appliance includes these ten mono and stereo LV2 effects.

| Effect                            | What it does                                                                                                          | Design reference                                       |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| [Bloom](docs/native-bloom.md)     | Choose among eight reverb voices, including a long, gently modulated hall tail.                                       | Strymon BigSky ambient reverbs                         |
| [Echo](docs/native-echo.md)       | Set repeats in tempo divisions, or hold them. Delay time reaches four seconds.                                        | Strymon TimeLine delays and Volante multi-head echoes  |
| [Motion](docs/native-motion.md)   | Add movement with nine modulation modes, including chorus, flanger, phaser and vibe.                                  | Strymon Mobius modulation                              |
| [Moment](docs/native-moment.md)   | Catch the phrase you just played, then slow, reverse or stretch the loop.                                             | Chase Bliss MOOD MKII micro-looping                    |
| [Sustain](docs/native-sustain.md) | Place before drive or amp. A single note holds steady until you mute or play the next one. Chords sustain as a whole. | Sustainiac-style singing sustain, produced in software |
| [Fuzz](docs/native-fuzz.md)       | Drive the amp with a fuzz tone and blend the clean attack back in with Mix.                                           | Waveshaping fuzz                                       |
| [Wah](docs/native-wah.md)         | Sweep a resonant filter before the amp. Save the filter position with a scene.                                        | Resonant wah pedal                                     |
| [Hold](docs/native-hold.md)       | Freeze a ringing note or chord as a drone and keep playing over it.                                                   | Spectral freeze and drone                              |
| [Swell](docs/native-swell.md)     | Fade in each new note automatically for a volume-pedal swell without the pick attack.                                 | Slow Gear-style automatic volume swell                 |
| [Pitch](docs/native-pitch.md)     | Shift up or down by as much as two octaves. Blend in the dry note or put the shifted voice on a parallel path.        | Uses the TONE3000 pitch engine                         |

The nine original effects keep their algorithm sources beside the code. Pitch
keeps the TONE3000 and JUCE terms in its component notice. See
[Oxidal effects](docs/native-effects.md) and the
[LV2 plugin catalogue](docs/lv2-plugins.md).

## Optional LV2 effect packs

Choose a collection in **Settings → Effects** to download and install it.
The image includes Oxidal's own effects and the
[LittleFly DSP plugin](https://github.com/brummer10/LittleFly.lv2).
The following packs are supplied separately through Debian.

| Upstream project                                                      | Package                     |
| --------------------------------------------------------------------- | --------------------------- |
| [Guitarix](https://guitarix.org/)                                     | `guitarix-lv2`              |
| [Dragonfly Reverb](https://github.com/michaelwillis/dragonfly-reverb) | `dragonfly-reverb-lv2`      |
| [Calf Studio Gear](https://github.com/calf-studio-gear/calf)          | `calf-plugins`              |
| [Invada Studio](https://launchpad.net/invada-studio)                  | `invada-studio-plugins-lv2` |
| [x42](https://www.x42-plugins.com/x42/)                               | `x42-plugins`               |
| [MDA LV2](https://gitlab.com/drobilla/mda-lv2)                        | `mda-lv2`                   |
| [SWH](http://plugin.org.uk/)                                          | `swh-lv2`                   |
| [FOMP](https://drobilla.net/software/fomp/)                           | `fomp`                      |
| [ZamAudio](https://www.zamaudio.com/)                                 | `zam-plugins`               |
| [DISTRHO Ports](https://github.com/DISTRHO/DPF-Plugins)               | `dpf-plugins-lv2`           |

For tested plugin counts, factory preset dependencies and licence details,
see the [LV2 catalogue](docs/lv2-plugins.md).

## Stem separator and practice tools

Oxidal can separate a backing track on the Raspberry Pi, then play and mix the
stems without replacing the original song. Each stem has mute, solo and level
controls. Saved mixes can be linked to presets and set-list entries. The player
also provides waveform seeking, A–B loops, 0.5× to 1.5× speed, tempo detection
and a metronome.

| Split mode | Model         | Stems                                        |
| ---------- | ------------- | -------------------------------------------- |
| Four stems | `htdemucs`    | Vocals, drums, bass, other                   |
| Six stems  | `htdemucs_6s` | Vocals, drums, bass, guitar, piano and other |

The Pi runtime uses Rust
[`demucs-onnx` commit `757ab9f`](https://github.com/HRSadeghi/demucs-onnx/commit/757ab9face37c20edd2e08ac82410da82320763b),
CPU
[ONNX Runtime 1.23.2](https://github.com/microsoft/onnxruntime/releases/tag/v1.23.2)
and the pinned
[Demucs ONNX export revision `9128f6e`](https://huggingface.co/HRSadeghi/demucs-onnx/tree/9128f6ee0f1b8e333b5b8d12613aefb3bebc249a).
Model files are supplied separately and are not committed to this repository
because redistribution rights for the exact weights are unresolved. See
[session media and model details](docs/media.md#local-splitter-runtime).

Prepared WAV or MP3 stems can also be imported without installing the splitter
models.

## Chord sheets

**Library → Songbook** imports, writes and edits ChordPro, Markdown and plain
text sheets. A sheet can be linked to a preset or backing track and opened in
Stage or **Tools → Chord sheet**. The reader supports chord visibility, text
size, auto-scroll, page stepping for E-paper and MIDI controls for scrolling
and speed. Sheets can be exported individually or backed up and restored
together. See [chord sheets](docs/media.md#chord-sheets).

## Run Oxidal

> [!WARNING]
> Oxidal is in active development. Use a fresh SD card for Raspberry Pi testing.

| Platform             | Status                                                                                                                     |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Raspberry Pi 5, 8 GB | Tested hardware. The appliance image targets 64-bit Raspberry Pi OS Lite (Debian Trixie).                                  |
| Other Linux systems  | Pending testing. Oxidal is built for Linux and uses ALSA, Lilv and systemd, but other distributions are not yet qualified. |
| macOS and Windows    | Not supported as audio appliances. Their browsers can control Oxidal running on a Linux device.                            |

Hardware support is still being qualified. See the [audio guide](docs/audio.md)
and [capacity notes](docs/capacity.md) for Raspberry Pi measurements.

### Raspberry Pi appliance

The image provides:

- headless startup on Raspberry Pi OS Lite;
- USB audio and MIDI through Linux;
- a password-protected Wi-Fi hotspot and Ethernet access;
- browser control at `https://oxidal.local`;
- a separate data partition for presets and settings; and
- optional saved-session playback at boot.

See the [image and first-run guide](os/README.md).

## Technology stack

| Area                  | Technologies                                      |
| --------------------- | ------------------------------------------------- |
| Audio engine and API  | Rust, Axum, Tokio                                 |
| Audio and plugins     | ALSA, Lilv, LV2, NAM, native TONE3000 integration |
| Browser interface     | React, TypeScript, Vite, Tailwind CSS             |
| Design system         | React, Storybook                                  |
| Appliance             | Raspberry Pi OS Lite, systemd, NetworkManager     |
| Local HTTPS and proxy | nginx, mDNS                                       |
| Build and checks      | pnpm, Cargo, CMake, Docker                        |

## Development

Oxidal is built with
[AgenticFlowX](https://agenticflowx.github.io/) to keep planning,
implementation and verification aligned across development sessions.

Requirements: Node.js 22.21, pnpm 10.32.1 and Rust 1.95.

```sh
rustup toolchain install 1.95.0 --profile minimal --component clippy,rustfmt
npm install --global pnpm@10.32.1
pnpm bootstrap
pnpm hooks:install
pnpm dev
```

The browser opens at `http://127.0.0.1:5173`. A Raspberry Pi is not required
for web and control work.

```sh
pnpm check
pnpm guardrails:prove
pnpm contract:check
pnpm release:dry-run
```

Start with the [documentation index](docs/README.md),
[development guide](docs/development.md) and [architecture](docs/architecture.md).

## How Oxidal began

Oxidal started as a patch for a live rig. The author patched PiPedal and
the TONE3000 plugin so he could play TONE3000 presets on his Raspberry Pi.
He used that rig to perform at a live event. The work he did to load presets
and control them on stage became the starting point for Oxidal, a standalone
Linux amp modeler.

You can trace that first rig through the
[PiPedal integration patch](https://github.com/rixrix/pipedal/pull/1) and the
[TONE3000 stage bridge patch](https://github.com/rixrix/tone3000-plugin/pull/1).

## Credits and licence

Thanks to the [PiPedal](https://github.com/rerdavies/pipedal) and
[TONE3000 plugin](https://github.com/tone-3000/tone3000-plugin) contributors.
NAM format and
inference work refers to
[NeuralAmpModelerCore](https://github.com/sdatkinson/NeuralAmpModelerCore).

Copyright © 2026 Richard Sentino.

Oxidal's original repository code and documentation use the
[Apache License 2.0](LICENSE), except where a component says otherwise. Review
[third-party licences and notices](THIRD_PARTY.md) before building or
distributing native components. The Oxidal name and logo are not granted under
the Apache licence.
