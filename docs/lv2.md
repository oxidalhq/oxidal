# Linux LV2 host

Oxidal hosts LV2 effects on Linux through Lilv. To add an effect, install a
pack from **Settings → LV2 & stems**, then choose the effect when you build a
preset in **Library**.

This is a deliberately limited host. It does not claim general LV2
compatibility: a plugin is offered only when it passes the checks below.

| If you are looking for              | Go to                                                                              |
| ----------------------------------- | ---------------------------------------------------------------------------------- |
| Which plugins are accepted          | [What the host supports](#what-the-host-supports)                                  |
| Oxidal's own effects                | [Oxidal effects](native-effects.md)                                                |
| Effect packs and per-plugin results | [Installed effects](#installed-effects) and the [plugin catalogue](lv2-plugins.md) |
| Installing packs                    | [Effect packs](device-service.md#effect-packs)                                     |
| How scenes change effect controls   | [Scene changes](#scene-changes)                                                    |
| Running the tests                   | [Tests](#tests)                                                                    |

Source: [`crates/oxidal-lv2`](../crates/oxidal-lv2).

```mermaid
flowchart LR
    Pack[Installed effect pack] --> Scan[Catalogue scan in a throwaway process]
    Scan --> Check{Passes host checks?}
    Check -->|No| Reason[Listed with the reason]
    Check -->|Yes| Offer[Offered in New preset]
    Offer --> Worker[Audio worker process loads the plugin]
    Worker --> Audio[Audio]
```

## What the host supports

| Area        | Supported                                                                                |
| ----------- | ---------------------------------------------------------------------------------------- |
| Block size  | Fixed power-of-two blocks of 1 to 2048 frames                                            |
| Sample rate | 8 to 192 kHz                                                                             |
| Channels    | Mono in and out (two instances are used for stereo), or stereo in and out (one instance) |
| Controls    | Scalar inputs with a declared range, including integer, toggle and logarithmic controls  |
| Readback    | Finite scalar outputs                                                                    |
| Features    | URID map and unmap, sample-rate and block-size options, Worker                           |
| Latency     | One output port marked `lv2:latency`, in mixed rigs only                                 |

A plugin is refused before it is loaded when it has:

- a required feature or option the host does not know;
- a port type the host does not support, including CV;
- different channel counts in and out, such as a sidechain input;
- a control with no range.

Other limits:

- **Atom ports.** The library can carry Atom Sequence messages, but presets
  built in the browser store scalar controls only. Effects that need Atom
  messages or saved state are not offered, so that a preset never silently
  loses settings. Dragonfly Hall is the one [reviewed exception](#dragonfly-hall).
- **Latency.** The host reads latency with `run(0)` after it restores the
  controls, and the mixed rig aligns parallel paths to it. A live edit that
  would change latency is refused and the controls are rolled back. A plugin
  that changes latency by itself while processing ends the session.
- **Bad output.** Output that is not a finite number silences the block. The
  instance must be recreated.
- **Trust.** An installed plugin is trusted code. It runs in the audio worker
  process, so a crash stops the worker and not the daemon. The process
  boundary does not restrict what the plugin can read or write.
- **Real-time safety.** The host's own processing path does not allocate.
  Whether a plugin is real-time safe must be checked for each plugin.
- **Building.** The `oxidal-lv2/native` feature needs Linux, a C compiler,
  pkg-config, `liblilv-dev` and `lv2-dev`. Default builds do not link Lilv.
  Cross-compilation is not supported.

References: LV2 [buffer size](https://lv2plug.in/ns/ext/buf-size),
[options](https://lv2plug.in/ns/ext/options),
[URID](https://lv2plug.in/ns/ext/urid),
[latency](https://lv2plug.in/ns/lv2core#latency) and the
[core run contract](https://lv2plug.in/c/html/group__lv2core.html).

## Oxidal's own effects

Hold and Swell use C++. Pitch, Bloom, Compressor, Echo, EQ, Filter, Fuzz, Gate, Hum, Moment, Motion, Overdrive, Sustain and Wah use Rust.
Pitch ports the MIT TONE3000 pitch engine. The other effects are original, with their algorithm references
beside the source. See [Oxidal effects](native-effects.md).

## Installed effects

### The catalogue

`GET /api/v1/plugins/lv2?sample_rate=48000` scans the installed plugins. Use
the session's real sample rate, because some control ranges depend on it.

- The scan runs in a throwaway process. It opens no audio device and loads no
  plugin code.
- Each entry has the plugin's name, URI and ports. A refused plugin has an
  `unsupported` reason.
- A place in the catalogue means the description passed the checks. It does
  not prove that the plugin loads, sounds right or runs in time.
- One scan runs at a time, limited to 10 seconds and a 4 MiB reply.
- A failed scan returns an error, never an empty list.
- A pack installed later appears at the next scan, without a restart.
- The browser cannot supply a bundle path or a program to run.

### Packs

- **Settings → LV2 & stems** offers ten Debian packages. Each has at least one
  plugin that passed the audio check on ARM64.
- `GET /api/v1/packs` lists them with installed version, size and usable
  count. `POST /api/v1/packs/{id}/install` and `/remove` accept only those IDs.
- Package changes are refused while a sound is playing.
- Installation runs at the lowest CPU and disk priority.
- Installing a pack does not make every plugin in it usable. Each plugin still
  has to pass.
- A plugin's entry carries its `pack_id` when its files belong to one of
  those packages. A plugin loaded from anywhere else has none.
- `GET /api/v1/packs/{id}/copyright` returns the package's Debian copyright
  file as plain text, up to 64 KiB.

### Artwork

A plugin with one `modgui:thumbnail` image has `artwork: true`.
`GET /api/v1/plugins/lv2/artwork?uri=…` returns it.

| Check     | Rule                                          |
| --------- | --------------------------------------------- |
| Location  | A regular file inside the plugin's own bundle |
| Format    | PNG only                                      |
| Size      | Up to 256 KiB, and 1 to 1024 pixels each way  |
| Otherwise | `404`. The block shows its icon instead.      |

No remote address is fetched and no plugin interface code is run.

### Checking a pack

`oxidal-plugin-check` runs each plugin by itself, with default settings and a
one-second test signal. It opens no audio device and changes no preset.

```sh
cargo build --locked --release -p oxidal-lv2 --features native --bin oxidal-plugin-check
nice -n 19 target/release/oxidal-plugin-check --pack installed --sample-rate 48000 --frames 48 > installed.json
python3 scripts/plugin-pack-check.py --worker target/release/oxidal-plugin-check --output pack-reports
```

| Result       | Meaning                                                |
| ------------ | ------------------------------------------------------ |
| `usable`     | Finite output that is not silent.                      |
| `rejected`   | The description failed the host checks.                |
| `failed`     | Loading or processing failed, with a reason.           |
| `silent`     | No output. A model, message or control may be missing. |
| `non_finite` | Output that is not a number.                           |
| `crashed`    | The process died. Other plugins are unaffected.        |
| `timed_out`  | Over 10 seconds. The process is stopped.               |

- The second command checks each installed pack and installs nothing. Use
  `--pack swh` to select packs. A pack that is absent is `not_installed`.
- `--bundle` checks one local bundle.
- "Usable" does not establish correct sound, working controls, or timing on a
  particular device. Keep the platform, package versions, rate and block size
  with each report.
- ZamAudio (`zam-plugins`) and DISTRHO Ports (`dpf-plugins-lv2`) are in the
  pack list. Like every pack, they are optional and not in a new image.

### Debian 13 ARM64 results (2026-11-12)

Run in a disposable Debian 13 (trixie) ARM64 container on an Apple-silicon
host, built with Rust 1.95.0 against `liblilv-0-0` 0.24.26-1 and `lv2-dev`
1.18.10-2+b2; 48 kHz, 48-frame blocks. The container started from the Debian 12
Rust image with trixie packages pinned, so libc6 is trixie's 2.41-12+deb13u4.
This is container evidence, not a run on the Raspberry Pi.

| Pack     | Package version  | Usable | Rejected | Crashed | Timed out |
| -------- | ---------------- | ------ | -------- | ------- | --------- |
| guitarix | 0.46.0+dfsg-1+b1 | 70     | 0        | 1       | 1         |
| calf     | 0.90.3-4+b2      | 37     | 14       | 0       | 0         |
| zam      | 4.2+ds-1+b1      | 12     | 5        | 0       | 0         |
| dpf      | 1.7+ds-3         | 9      | 6        | 0       | 0         |

As on Debian 12, Gx Tape Stereo crashes (SIGSEGV) and Gxdetune times out; both
are contained. Effects named for the library sprint:

| Effect                   | URI                                                                               | Result                                             |
| ------------------------ | --------------------------------------------------------------------------------- | -------------------------------------------------- |
| GxShimmizita             | `http://guitarix.sourceforge.net/plugins/gx_shimmizita_#_shimmizita_`             | usable, stereo                                     |
| GxDuckDelay (stereo)     | `http://guitarix.sourceforge.net/plugins/gx_duck_delay_st_#_duck_delay_st_`       | usable; mono `gx_duck_delay_` also usable          |
| GxDigitalDelay (stereo)  | `http://guitarix.sourceforge.net/plugins/gx_digital_delay_st_#_digital_delay_st_` | usable; has an Atom transport input (`DD_CONTROL`) |
| GxOC-2                   | `http://guitarix.sourceforge.net/plugins/gx_oc_2_#_oc_2_`                         | usable, mono (dual instance)                       |
| Calf Vintage Delay       | `http://calf.sourceforge.net/plugins/VintageDelay`                                | usable                                             |
| Calf Reverse Delay       | `http://calf.sourceforge.net/plugins/ReverseDelay`                                | usable                                             |
| Calf Multi Chorus        | `http://calf.sourceforge.net/plugins/MultiChorus`                                 | usable                                             |
| Calf Saturator           | `http://calf.sourceforge.net/plugins/Saturator`                                   | usable                                             |
| Calf Envelope Filter     | `http://calf.sourceforge.net/plugins/EnvelopeFilter`                              | rejected: sidechain input layout                   |
| ZamVerb                  | `urn:zamaudio:ZamVerb`                                                            | usable, stereo                                     |
| ZamDelay, ZamGrains      | `urn:zamaudio:ZamDelay`, `urn:zamaudio:ZamGrains`                                 | usable, mono                                       |
| ZaMultiCompX2, ZaMaximX2 | `urn:zamaudio:ZaMultiCompX2`, `urn:zamaudio:ZaMaximX2`                            | usable; ZaMaximX2 reports 480 frames latency       |
| ZamGate, ZamCompX2       | `urn:zamaudio:ZamGate`, `urn:zamaudio:ZamCompX2`                                  | rejected: sidechain input layout                   |
| MVerb                    | `http://distrho.sf.net/plugins/MVerb`                                             | usable, stereo                                     |

The factory fixture (`apps/web/src/fixtures/factory-lv2.json`) adds the usable
Guitarix and Calf effects above except GxDigitalDelay, whose Atom transport input
needs its own review. The four Calf effects use events ports only for interface
updates: they declare no configure variables, MIDI input or state interface
(Calf 0.90.3 `makerdf.cpp`/`lv2wrap.cpp`), so `scalar-state.json` lists their exact
scalar layouts, like Dragonfly Hall. Existing Guitarix fixture entries match the
Debian 13 metadata. All of them were run on the Pi itself on 2026-11-14.

The fixture also holds four more Guitarix effects that ran on the Pi the same
day: GxEchoCat (a three-head tape echo), GxTubeDelay, GxTubeTremelo and
GxSustainer. Calf Rotary Speaker and Pulsator and Dragonfly Plate and Room also
ran, but have event ports and wait for a review of their exact scalar layouts.

On 2026-11-14 we also ran ZamAudio and DISTRHO Ports effects on the Pi with the packs installed. The following effects use scalar controls only and add no latency.

| Pack          | Included in the factory fixture                                                    |
| ------------- | ---------------------------------------------------------------------------------- |
| ZamAudio      | ZamVerb, ZamGrains, ZamTube, ZamAutoSat, ZamEQ2, ZamGEQ31, ZaMultiCompX2           |
| DISTRHO Ports | MVerb, MaGigaverb, MaFreeverb, 3 Band EQ, Ping Pong Pan, Cycle Shifter, Soul Force |

| Left out of the fixture | Reason                                                                         |
| ----------------------- | ------------------------------------------------------------------------------ |
| ZaMaximX2               | Adds 480 frames of latency (10 ms at 48 kHz).                                  |
| ZamDelay                | The Atom input for host tempo needs a separate review, as with GxDigitalDelay. |
| ZamGate and ZamGateX2   | Their sidechain inputs are unsupported. Neither gate qualifies.                |
| ProM and glBars         | Meters.                                                                        |
| ZamHeadX2 and ZamPhono  | Headphone and phono utilities.                                                 |

## Controls in the browser

### Editing values

- The editor accepts a control's own values, not percentages.
- A logarithmic control drags on a logarithmic axis.
- Plus, minus and arrow keys move one step on an integer control and between
  the ends of a toggle. A continuous control moves by 0.001 of its range.
- A control with no usable range falls back to a labelled percentage.
- A value that matches one of the plugin's named points shows the name, such
  as "Ping-pong" in place of "2". Up to 64 names a control are read.

### Display details

The scan also reads optional details that affect only how a control is shown.
They never change its value, range or identity.

| Field (`ports[]`)  | Read from                                                         | Limit                        |
| ------------------ | ----------------------------------------------------------------- | ---------------------------- |
| `name`             | `lv2:name`                                                        | 256 bytes                    |
| `unit`             | `units:symbol` of the port's `units:unit`, or the standard symbol | 32 bytes                     |
| `unit_uri`         | The `units:unit` address                                          | 4096 bytes                   |
| `group`            | `lv2:name`, `rdfs:label` or `lv2:symbol` of the port's `pg:group` | 256 bytes                    |
| `group_uri`        | The `pg:group` address                                            | 4096 bytes                   |
| `group_symbol`     | `lv2:symbol` of the `pg:group`                                    | 256 bytes                    |
| `display_priority` | `pprops:displayPriority`                                          | 0 to 2147483647              |
| `not_on_gui`       | The `pprops:notOnGUI` property                                    | True or false, default false |
| `enumeration`      | The `lv2:enumeration` property                                    | True or false, default false |

| Field (plugin) | Read from       | Limit                                                      |
| -------------- | --------------- | ---------------------------------------------------------- |
| `comment`      | `rdfs:comment`  | 4096 bytes                                                 |
| `homepage`     | `doap:homepage` | 4096 bytes; an `http` or `https` address with no user name |

- A higher `display_priority` shows first.
- A control is a list of choices only when it has `lv2:enumeration`. Named
  points alone do not make one.
- Units are labels. The host never converts a value.
- A detail that is empty, too long, the wrong kind or ambiguous is left out.
  Nothing is invented in its place.
- A plugin with none of these details still lists every control.
- Output, latency and hidden ports are not offered for editing.
- Details are read from the description files without loading plugin code.
  Test files are in `crates/oxidal-lv2/tests/fixtures/metadata/`.

### Restore factory defaults

**Restore factory defaults** on a running LV2 block sets every shown control
to the plugin's default.

- It works only while the rig is playing, and not while Protect is on or
  another change is in progress.
- The controls are written and checked together, on both instances of a mono
  plugin used in stereo.
- If a value fails its check, or the change would alter latency, the previous
  values are put back. If that also fails, audio stops with an error.
- The plugin keeps running, so its delay or reverb tail continues. Hidden
  ports keep their values.
- This changes the working controls. Save to keep them. There is no separate
  Undo entry.

## Scene changes

A scene is a mix of paths that are already running, with optional values for
effect controls.

```mermaid
flowchart LR
    Select[Scene selected] --> Check{All targets valid?}
    Check -->|No| Same[Nothing changes]
    Check -->|Yes| Gains[Path gains ramp over the fade]
    Check -->|Yes| Cont[Continuous controls ramp each block]
    Check -->|Yes| Step[Stepped controls switch once]
```

| Kind of control                     | How it changes                                                             |
| ----------------------------------- | -------------------------------------------------------------------------- |
| Path gain                           | Ramps sample by sample over the preset's `fade_ms`.                        |
| Continuous                          | Ramps once a block over the fade, on a logarithmic axis for such controls. |
| Stepped, in a path that is silent   | Switches while the path is silent, so the change is not heard.             |
| Stepped, on a path both scenes play | Switches at the middle of the fade. This can be audible.                   |

- Every scene in a preset sets the same controls, up to 32, so a value never
  depends on the previous scene.
- A control changed while a scene plays joins that list, unsaved, with each
  scene's own value. It uses the same ramps, and **Save** writes it to every
  scene. A pedal move does not add a control to the list.
- A scene control must be a scalar input on an LV2 block, with a value in
  range, on a plugin that reports no latency. Otherwise the rig is refused
  when it loads.
- All targets are checked before anything moves. A refused scene changes
  nothing.
- The audio thread only steps ramps that were set up when the rig loaded.
- Editing a control by hand or by MIDI stops its ramp and wins. The scene then
  shows as not selected.
- Controls edited live or by MIDI are not smoothed by the host. A plugin
  without its own smoothing can click on a large jump, especially in delay
  time.
- TONE3000 controls cannot be scene controls.
- Scenes are stored as `urn:oxidal:scenes:1`, or `urn:oxidal:scenes:2` when a
  scene sets controls.

`crates/oxidal-engine/tests/scene_controls.rs` covers these rules. In its
click test, moving a delay from 100 to 150 ms over a 200 ms fade raises the
largest sample step of a 220 Hz sine by about 1.3×; the same change made at
once raises it about 37×. A listening check of a Swell time change between
scenes on the Raspberry Pi has not been done.

## For host developers

### Atom messages

- Atom Sequence ports use fixed 16 KiB buffers. A plugin that asks for more is
  refused.
- Input messages are copied and delivered once, in time order.
- Output is checked for size, padding and time stamps. Malformed output ends
  processing.
- `Plugin::queue_atom` and `map_atom_uri` run between blocks. `atom_events`
  allocates and is not for the audio callback.
- There is no file picker, patch-property discovery or network message
  interface.

Reference: [LV2 Atom](https://lv2plug.in/ns/ext/atom) and
[Resize Port](https://lv2plug.in/ns/ext/resize-port).

### Plugin state

`save_state` and `restore_state` work on a prepared instance, outside the
audio callback.

| Supported                                                          | Not supported                                 |
| ------------------------------------------------------------------ | --------------------------------------------- |
| String, URI, Path, Bool, Int, Long, Float, Double and Chunk values | Nested Atom containers                        |
| Up to 256 properties and 1 MiB                                     | `state:makePath` and files the plugin creates |
| Files named through explicit aliases                               | Absolute paths                                |

- Unknown or malformed values and duplicate keys are errors. Nothing is
  dropped silently.
- A missing or unapproved file refuses the restore.
- The caller owns the files and checks their hashes. The library does not copy
  or download.
- Scalar controls are separate and are restored by the caller.
- A failed state call discards that instance. The playing rig stays until a
  complete replacement is ready.

The mixed rig uses this for saved bundles; see
[mixed rigs](mixed-engine.md). Reference:
[LV2 State](https://lv2plug.in/ns/ext/state).

### Background work

A plugin that uses the LV2 Worker feature gets its own background thread.

- Requests and replies pass through preallocated queues: 16 messages of up to
  4096 bytes each way.
- Scheduling does not allocate, lock or make a system call.
- A full queue returns `LV2_WORKER_ERR_NO_SPACE`, which the plugin must
  handle.
- The idle worker polls every 1 ms. That is not a guarantee of how quickly a
  model loads.
- Closing a plugin finishes accepted work, joins the thread, then frees the
  plugin. It can wait on plugin code, so it never runs in the audio callback.

Reference: [LV2 Worker](https://lv2plug.in/ns/ext/worker).

### Graph and controls

`PreparedGraph` checks a graph of up to 1024 nodes (`MAX_RIG_NODES`) and 4096
connections, then loads its LV2 blocks.

- Paths that join are summed at unity gain, with no automatic levelling.
- Control commands run between blocks, not in the audio callback, and may
  allocate.
- Changing connections between the same blocks keeps their histories. Adding,
  removing or replacing a block needs a newly prepared graph.
- A refused command changes nothing.
- Global bypass passes the dry input and lets the effects run out silently.
- There is no gain smoothing or sample-accurate control timing.
- A mono plugin can also be run as one instance with `Plugin::new_ports` and
  `process_mono`.

### LV2-only playback

The daemon starts `oxidal-graph-worker` as a child process, named by
`OXIDAL_GRAPH_WORKER`. Lilv and plugin code load only in that process.

```sh
cargo build --locked -p oxidal-lv2 --features worker --bin oxidal-graph-worker
```

`GET /api/v1/graph-audio` reports the session, revision, graph, controls and
frame count. `POST` accepts a `GraphAudioCommand`:

| Command   | Effect                                                                                        |
| --------- | --------------------------------------------------------------------------------------------- |
| `start`   | Opens audio with a stream configuration, a rig and one plugin URI for each LV2 block.         |
| `control` | Sets or adjusts a control, edits connections, bypasses, or changes MIDI assignments.          |
| `stop`    | Shuts the worker down and replies once the audio interface is released.                       |
| `restart` | Reopens the last confirmed graph with its controls, bypass, MIDI assignments and connections. |

- Every request carries the session and the revision it expects.
- A failed command is never retried automatically.
- A timeout or a malformed reply ends the worker before a restart is allowed.
- Messages between daemon and worker are JSON lines, up to 64 KiB for a
  request and 256 KiB for a reply.
- The daemon polls the worker every 200 ms.
- Restart does not restore delay or reverb tails, or plugin state beyond
  scalar controls.
- The control loop is not qualified for real-time use.

### Saved LV2 presets

- `save_copy` stores the graph, plugin URIs, control values, bypass and MIDI
  assignments without stopping audio.
- `GET /api/v1/presets/graphs` lists these documents. Each is named by its
  content hash and never changes.
- The document records its sample rate. A different rate can change the
  meaning of rate-dependent controls.
- It stores scalar controls only. It does not contain plugin programs, plugin
  state or files.
- Recall checks every control and refuses a preset whose plugin has changed.

### Dragonfly Hall

Dragonfly Hall has an Atom port, used only for its preset-name message. Oxidal
accepts it through the exact control layout in
`crates/oxidal-lv2/scalar-state.json`: every sound parameter is a scalar
control, and the preset-name message is never sent. A changed layout is
refused. Dragonfly Room is not included. Source:
[Dragonfly Hall](https://github.com/michaelwillis/dragonfly-reverb/blob/master/plugins/dragonfly-hall-reverb/Plugin.cpp).

## Tests

On Debian or Ubuntu, install `liblilv-dev lv2-dev swh-lv2`, then run
`pnpm lv2:check`. CI runs the same command. `OXIDAL_LV2_EXTERNAL_DIR`
overrides the default `/usr/lib/lv2`. A missing test plugin fails the run.

| Area                          | What is checked                                                                                |
| ----------------------------- | ---------------------------------------------------------------------------------------------- |
| Host                          | Feature delivery, gain, exact delay, separate left and right, bad ports and values, bad output |
| Latency (`pnpm native:check`) | Parallel alignment, live bypass, saved recall, rollback, changing latency                      |
| Atom                          | In-block timing, copied messages, full queues, malformed output                                |
| Worker                        | Ordered replies, full queues, oversized messages, failure and shutdown with queued work        |
| State                         | Changed URID maps, moved files, refusal of non-portable state                                  |
| Graph                         | Serial and parallel output, connection edits, stale revisions, bypass, MIDI gain changes       |
| Playback                      | The worker over HTTP with a null audio device: start, stop, restart, forced exit               |
| Browser                       | Create, try, cancel, keep, save and reload, on six screen profiles                             |

To test a plugin that loads a file, supply all four variables:

```sh
OXIDAL_LV2_STATE_BUNDLE=/absolute/plugin.lv2/ \
OXIDAL_LV2_STATE_URI=http://two-play.com/plugins/toob-nam \
OXIDAL_LV2_STATE_KEY=http://two-play.com/plugins/toob-nam#modelFile \
OXIDAL_LV2_STATE_MODEL=/absolute/your-a2-model.nam pnpm lv2:check
```

The plugin and model are your own files. The test does not download or
distribute them.

These tests use a null audio device and a test plugin written for the
project. They do not measure physical audio, real-time deadlines, reverb
quality or physical MIDI devices.
