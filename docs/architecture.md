# Architecture

Oxidal is a Rust service on a Linux device, with a browser interface. The
browser sends changes over HTTP and receives state through server-sent events.
All audio runs on the device.

```mermaid
flowchart LR
    Browser["Browser (React)"] -->|HTTPS, signed in| Nginx[nginx]
    Nginx -->|loopback| Daemon[oxidald]
    Daemon --> Rig[Mixed rig worker]
    Daemon --> Native[Native preset worker]
    Daemon --> Graph[LV2 graph worker]
    Daemon --> Helper[Root device service]
    Rig --> Alsa[ALSA audio interface]
    Native --> Alsa
    Graph --> Alsa
    Midi[MIDI controllers] --> Rig
```

| Part                | Job                                                                   | Source                                                 |
| ------------------- | --------------------------------------------------------------------- | ------------------------------------------------------ |
| Browser interface   | Shows confirmed state and sends edits.                                | [`apps/web`](../apps/web)                              |
| nginx               | HTTPS, sign-in and origin checks on the Raspberry Pi image.           | [`oxidal-nginx.conf`](../os/config/oxidal-nginx.conf)  |
| `oxidald`           | Control, storage and supervision of the workers. Listens on loopback. | [`crates/oxidal-api`](../crates/oxidal-api/src/lib.rs) |
| Audio workers       | Own the audio interface and do the processing.                        | See [Live audio](#live-audio)                          |
| Root device service | Network changes, power and effect-pack installation.                  | [`crates/oxidal-device`](../crates/oxidal-device)      |

## Live audio

The daemon starts each worker as a separate process and restarts it if it
fails. One device permit ensures that only one worker, or one hardware probe,
uses the audio interface at a time.

| API path              | Worker plays                                                                     |
| --------------------- | -------------------------------------------------------------------------------- |
| `/api/v1/rig-audio`   | Mixed rigs: TONE3000 and NAM stages with LV2 effects, scenes and parallel paths. |
| `/api/v1/audio`       | A saved TONE3000 preset on its own.                                              |
| `/api/v1/graph-audio` | An LV2-only chain.                                                               |

While a bank of mixed rigs loads, `/api/v1/rig-audio/bank` returns its
[progress](gapless-audio.md#loading-progress).

| Crate                                          | Role                                                |
| ---------------------------------------------- | --------------------------------------------------- |
| [`oxidal-engine`](../crates/oxidal-engine)     | The mixed rig worker.                               |
| [`oxidal-graph`](../crates/oxidal-graph)       | Routing: series, parallel paths, splits and merges. |
| [`oxidal-tone3000`](../crates/oxidal-tone3000) | Adapter around the TONE3000 preset and DSP code.    |
| [`oxidal-lv2`](../crates/oxidal-lv2)           | Hosts installed LV2 effects.                        |
| [`oxidal-nam`](../crates/oxidal-nam)           | A separate Rust implementation of NAM inference.    |

- The browser shows what the worker confirms, including live controls and
  meters.
- Stopping audio leaves the browser and the offline editor available.
- The offline editor and the development simulator keep their own state.

See [gapless banks and the audio deadline](gapless-audio.md) for switch scheduling,
latency alignment and hardware verification. See [audio setup](audio.md),
[mixed rigs](mixed-engine.md) and the
[LV2 host](lv2.md) for the limits of each path.

## MIDI

MIDI is read on the device, so a foot controller works with no browser open.

```mermaid
flowchart LR
    C1[Controller 1] --> Dec[Decoder per controller]
    C2[Up to three more] --> Dec
    Dec --> Log[Ordered log of PC and CC]
    Log --> Gate{Learning?}
    Gate -->|Yes| Learn[Record only]
    Gate -->|No| Device[Device actions]
    Gate -->|No| Preset[Playing preset's assignments]
```

### Message log

- Every Program Change and Control Change is recorded in arrival order.
- The MIDI status reports `events` (a count), `last` (the newest message) and
  `recent` (up to 32 entries, each with a sequence number).
- A reader that remembers the last sequence number can tell a missed message
  (a gap) from a worker restart (a lower count).
- A repeated Program Change is a second press, not a duplicate.
- A Bank Select pair that arrives just before a Program Change is applied with
  it.
- The log is bounded and is updated outside the audio callback.

### Learning

- While `learning` is set, messages are recorded but never run an action, so
  learning a switch cannot trigger what it is already assigned to.
- A learning window ends by itself after 30 seconds. Any configuration change
  cancels it.
- `POST /midi/learn` starts or ends a window. Protect refuses to start one.
- Learning can be limited to one controller.

### Device actions

Four actions apply to the whole device, outside any preset.

| Action          | Behaviour                                                                       |
| --------------- | ------------------------------------------------------------------------------- |
| Previous preset | Steps back through the Mine set list. Stops at the first entry and says why.    |
| Next preset     | Steps forward. Stops at the last entry and says why.                            |
| Mute output     | Flips the worker's own output mute.                                             |
| Tuner           | A connected browser opens the tuner and restores the mute state when it closes. |

- Each action is one Program Change or one CC press with a value of 64 or
  more.
- Bank Select (CC 0 and CC 32) cannot be assigned.
- Two actions cannot share a number, and a number already used by a preset
  assignment is refused. One press never runs two actions.
- A preset that is refused or not ready leaves the current sound playing.
- Presses are handled one at a time, in order.
- `GET /midi/action` reports the newest result. `POST /midi/navigate` runs
  Previous or Next for the Perform buttons.

### Several controllers

- The first controller keeps its settings. Up to three more can be added, each
  enabled in the map under `extra_inputs`. A controller is never added just
  because it was detected.
- Each controller has its own port, channel filter, decoder and retry timer.
  Unplugging one does not affect another.
- A reconnect starts with a clean decoder and replays nothing.
- Every logged message names its controller. Bank Select is kept per
  controller and channel.
- Controllers share the playing preset's assignments. Only the channel filter
  differs.
- A controller that disappears keeps its saved entry and shows as not
  connected.

### Decoder

The decoder also reads note presses and releases and real-time bytes, through
`Input::read_events`, in one non-blocking read of up to 64 bytes.

- A Note On with velocity zero is reported as a Note Off.
- Running status survives real-time bytes in the middle of a message.
- The workers act on Program Change and Control Change only. Note
  assignments, hold actions, MIDI clock and controller feedback are not
  implemented.

Source: [MIDI decoder and input](../crates/oxidal-audio/src/midi.rs). Message
numbers follow the
[MIDI Association summary](https://midi.org/summary-of-midi-1-0-messages).

## Storage

| Stored           | How                                                                                                   | Guide                              |
| ---------------- | ----------------------------------------------------------------------------------------------------- | ---------------------------------- |
| TONE3000 presets | Checked on import and stored unchanged, named by SHA-256. Editing saves a separate copy.              | [Preset format](presets/format.md) |
| Captures and IRs | Local NAM and WAV files in the Library.                                                               | [Library](library.md)              |
| Media            | Backing tracks, DI recordings and reamps, in a store separate from presets, under `OXIDAL_MEDIA_DIR`. | [Session media](media.md)          |

Media uploads arrive in chunks and can resume. A file appears only after an
atomic rename. A file that fails its check at start-up is moved to quarantine.

## Output stage

```mermaid
flowchart LR
    In[Instrument] --> Rig[Rig]
    Rig --> Boost[Preset boost]
    Boost --> Mix[Session mix]
    Backing[Backing track] --> Mix
    Mix --> EQ[Venue EQ]
    EQ --> Mono[Mono fold]
    Mono --> Master[Master]
    Master --> Out[Output]
```

- The Stage Boost switch adds 3 dB to the instrument, within the gain limit.
- Boost belongs to the running audio stream and clears when the stream closes.
- New MIDI maps assign CC 28 to Boost.

## Raspberry Pi image

- Built on Raspberry Pi OS Lite (ARM64), with no desktop.
- Presets and settings are on a separate data partition.
- NetworkManager runs Wi-Fi and the hotspot.
- A phone that joins the hotspot can show a local welcome page.

See [setup](setup.md), [building the image](../os/README.md),
[network, effect packs and power](device-service.md) and the
[browser terminal](debug-console.md). Source:
[base image manifest](../os/manifests/base.json) and
[welcome page](../os/config/oxidal-welcome.html).

## API contract

Rust types generate the JSON Schema and TypeScript for the versioned API. The
browser validates what it receives. Live edits carry a session and a revision,
so an edit based on old state is refused. See the
[development guide](development.md).
