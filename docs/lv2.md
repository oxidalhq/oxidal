# Linux LV2 host

To add an effect, install a supported pack from **Settings → Effects**, then
choose the effect when building a preset in **Library**. See
[effect packs](device-service.md#effect-packs) and [mixed rigs](mixed-engine.md).
The [plugin catalogue](lv2-plugins.md) lists Oxidal effects, third-party project
sites, package names, factory-sound plugins and attributions.

| If you are looking for            | Start here                                              |
| --------------------------------- | ------------------------------------------------------- |
| Plugin and port limits            | [Supported boundary](#supported-boundary)               |
| Bundled Hold, Swell, Pitch        | [Oxidal plugins](#oxidal-plugins)                       |
| Available effects and pack checks | [Installed effects catalog](#installed-effects-catalog) |
| Saving plugin state and assets    | [State capture and restore](#state-capture-and-restore) |
| Developer tests                   | [Repeatable qualification](#repeatable-qualification)   |

The sections below are the engineering reference for the
[LV2 host implementation](../crates/oxidal-lv2).

The optional `oxidal-lv2/native` feature uses Lilv to discover and instantiate installed LV2 bundles. Default workspace builds remain portable and do not link Lilv. Native builds require Linux, a C compiler, pkg-config, liblilv-dev and lv2-dev; cross compilation is not yet supported.

## Supported boundary

- Fixed power-of-two blocks of 1–2048 frames at 8–192 kHz.
- Mono input/output plugins use two independent instances to preserve stereo histories. Stereo input/output plugins use one instance.
- Bounded scalar input controls retain native ranges, integer/toggle properties and logarithmic scaling. Finite scalar outputs can be read back.
- Stable URID map/unmap, sample-rate and block-size options are delivered during instantiation. Required unknown features/options fail before instantiation.
- Unsupported ports, asymmetric channel layouts, missing control ranges, CV and unsupported state capabilities fail closed. Atom Sequence transport is available on the declared-port library API; browser/portable scalar-only authoring rejects Atom effects until message/state persistence is integrated. This is a deliberately limited general plugin host, not full LV2 compatibility.
- The portable mixed-chain host admits one output control port designated `lv2:latency` (or deprecated `reportsLatency`). It queries latency with `run(0)` after restoring controls, validates whole nonnegative frames and uses the mixed executor's budgeted delay alignment. The legacy stereo graph rejects these plugins because it has no latency compensation.
- Live latency-changing scalar edits are rejected with verified control/latency rollback; failed rollback or spontaneous processing-time latency changes invalidate the session. Automatic replanning is not implemented. A zero-frame query does not prove an arbitrary plugin's reconfiguration is real-time safe.
- Instances and their discovery world have one thread owner. Port metadata is immutable after preparation. Buffers are prepared before processing; the successful host processing path does not allocate. Plugin allocation and real-time safety still require individual qualification.
- Nonfinite plugin audio silences the block and poisons the instance until recreation. Native plugin crashes are not contained by this library: installed plugins are trusted code. A separate process boundary is required before exposing arbitrary plugins to playback.
- Plugin ports that require reactivation or other lifecycle actions are not qualified by scalar readback alone.

Feature behavior follows the LV2 [buffer-size](https://lv2plug.in/ns/ext/buf-size), [options](https://lv2plug.in/ns/ext/options) and [URID](https://lv2plug.in/ns/ext/urid) specifications.

Latency semantics follow the official [latency designation](https://lv2plug.in/ns/lv2core#latency) and [core run contract](https://lv2plug.in/c/html/group__lv2core.html). Intentional musical delay is not processing latency.

## Oxidal plugins

Oxidal ships ten LV2 effects. Hold, Swell and Pitch are native C++ components;
Bloom, Echo, Motion, Moment, Sustain, Fuzz and Wah are Rust crates. Pitch uses
the TONE3000 pitch engine; the other nine are original Oxidal effects with
algorithm references stored beside their source. See
[Oxidal effects](native-effects.md) and the [plugin catalogue](lv2-plugins.md).

## Restore controls to factory defaults

While an LV2 block is running, **Restore plugin defaults** applies the full set
of shown scalar input defaults for that block from its installed plugin metadata
at the running sample rate. The request identifies the current player and worker
revisions and the actual block ID. It checks for Protect and in-flight audio
changes or adjustments before writing. Stopped and offline sessions refuse this
operation.

The worker writes and verifies the controls together, including both instances
if a mono plugin is used in stereo. A change that alters prepared latency or
fails readback is refused with the prior values verified. When verification of the
rollback fails, audio stops and reports a failure.

This changes the working controls. Use Save to keep them. The plugin instance
and its internal history stay in place, and ports hidden by the plugin keep their
values. Saved Discard uses the settings stored in the selected preset version.
Restore plugin defaults has no separate Undo entry.

## Atom Sequence transport

The declared-port host connects frame-timed Atom Sequence ports with fixed 16 KiB
buffers. Advertised minimum sizes above that budget and non-Sequence buffer types
are rejected. Output capacity is supplied as an Atom Chunk before each cycle.
Input events are copied and consumed once, in timestamp order; zero-frame latency
queries preserve queued events for the next audio block. Output sequence sizes,
event sizes, padding, time units and timestamps are validated before messages or
audio are accepted. Malformed output invalidates processing.

`Plugin::queue_atom` and `map_atom_uri` run between blocks on the instance owner.
`atom_events` copies output for the control path and allocates; it is not an audio
callback API. Structured bodies can contain instance-local URIDs and must not be
persisted as raw bytes. This API supports copied MIDI/POD messages; it does not yet
provide a physical MIDI device, browser file picker, patch-property discovery or
portable opaque-state recall. Scalar-only graph authoring rejects Atom effects
instead of saving a rig that would silently lose those settings. No generic message
API is exposed directly to the network.

The layout and capacity contract follows [LV2 Atom](https://lv2plug.in/ns/ext/atom)
and [Resize Port metadata](https://lv2plug.in/ns/ext/resize-port).

## State capture and restore

The declared-port library supports owner-only `save_state`/`restore_state` on a
prepared candidate or isolated export instance. These are blocking operations,
never audio callback calls. Background work is drained first; restore gets a
synchronous Worker schedule so accepted resource-loading work completes before it
returns. A failed state callback invalidates the candidate. The audio/session
layer must retain the preceding working graph until a complete replacement passes.

`PluginState` version 1 stores URI keys/types, portable POD values and explicit
file aliases. Numeric Atom payloads use canonical little-endian bytes and URID
values are serialized as URIs, then remapped per instance. String, URI, Path,
Bool/Int/Long/Float/Double and Chunk values are supported; nested Atom containers
are rejected until their embedded URIDs have a recursive codec. Plugin-specific
POD data must explicitly advertise portability. Property count and payload budgets
are 256 and 1 MiB. Unknown/malformed values, duplicate keys and callback errors are
never silently discarded.

Callers provide canonical existing files and unique relative aliases through
`StatePath`; only those mappings are resolved. Absolute source paths are not saved.
Missing or unapproved files reject restore. Empty Path means no selected asset.
The caller retains asset ownership and verifies content hashes; the library neither
copies nor downloads files. `state:makePath`, creation of plugin-owned files,
structured-Atom state and arbitrary restore-time features remain unsupported.
Scalar controls are separate from opaque state and must also be restored by the
caller. These APIs follow [LV2 State](https://lv2plug.in/ns/ext/state).

The mixed engine connects explicit state/assets to portable bundle restore and
isolated Save with fresh recapture verification; see [mixed engine](mixed-engine.md).
The browser file picker and live Atom editing remain pending. Scalar-only browser
composition still rejects Atom effects. Successful resource restoration is not a
prepared-switching, gapless or real-time performance guarantee.

## Background plugin work

Plugins declaring the LV2 Worker schedule feature or interface receive a per-instance
background worker. The audio owner copies requests into a preallocated single-producer
queue; the background thread serializes `work`, and the audio owner delivers copied
responses and calls `end_run` after every processing cycle, including `run(0)`.
Scheduling does not allocate, lock or make a wake system call. The idle worker polls at
1 ms; this is not a model-load readiness or scheduling-latency guarantee.

Each direction admits 16 messages of up to 4096 bytes (roughly 128 KiB total queue
storage per worker-capable instance). Full or oversized messages return the official
`LV2_WORKER_ERR_NO_SPACE`; plugins must handle that result. Unknown required features
and missing worker callbacks still fail. Callback failures invalidate processing.
Non-worker plugins do not allocate these queues or start a thread.

Destruction stops new requests, drains accepted work/responses on their correct
threads, joins the worker, then deactivates and frees the plugin. Destruction can wait
for plugin code and must never run in the audio callback. A hung native plugin still
requires the enclosing process supervisor; this library does not detach threads that
could access freed plugin memory. Rendering uses asynchronous worker execution; no
freewheeling/sample-exact resource-loading mode is claimed. Portable Atom/state authoring and each additional resource-loading plugin need
separate qualification.

The contract follows the official [LV2 Worker specification](https://lv2plug.in/ns/ext/worker).

## Repeatable qualification

On Debian/Ubuntu install `liblilv-dev lv2-dev swh-lv2`, then run `pnpm lv2:check`. Linux CI runs the same command. `OXIDAL_LV2_EXTERNAL_DIR` can override the default `/usr/lib/lv2` external bundle directory. Missing external fixtures fail the test rather than silently skipping it.

The suite checks feature delivery with a project-authored contract plugin and renders the independently installed SWH amplifier and delay. It verifies native gain, exact impulse delay and separate left/right histories, invalid ports/values, feature rejection, world lifetime and nonfinite-output containment. The contract plugin is infrastructure evidence, not musical-effect fidelity evidence.

The existing `pnpm native:check` also runs portable-engine latency tests: modern/legacy metadata, parallel impulse alignment over multiple blocks, live bypass, offline bundle recall, buffer-budget rejection, scalar rollback and invalid/dynamic latency containment. These use an authored ABI fixture, not qualification of every third-party latency-reporting plugin.

Atom regressions verify exact in-block gain/MIDI timing, copied payloads, input saturation, zero-frame preservation and malformed output containment.

Worker regressions check copied stack messages, ordered replies, thread ownership, request saturation, oversized-message rejection, zero-frame end-of-cycle handling, callback failure and teardown with queued work.

State tests exercise changed URID maps, relocated files after source removal,
nonportable/error rejection, optional retrieve outputs and synchronous/background
Worker lifecycle. For an explicitly supplied resource plugin, the same runner also
runs an offline restore/render comparison:

```sh
OXIDAL_LV2_STATE_BUNDLE=/absolute/plugin.lv2/ \
OXIDAL_LV2_STATE_URI=http://two-play.com/plugins/toob-nam \
OXIDAL_LV2_STATE_KEY=http://two-play.com/plugins/toob-nam#modelFile \
OXIDAL_LV2_STATE_MODEL=/absolute/owned-a2-model.nam pnpm lv2:check
```

All four variables are required when any is set. The pinned plugin/model are
external qualification inputs, not downloaded or redistributed by the runner.
The maintained TooB NAM case checks its A2 model-type readback as well as rendered
recall. The generic CI run clearly marks that external case ignored when inputs
are absent; it does not claim third-party resource-plugin qualification.

These tests do not qualify physical audio, real-time deadlines, reverb, TONE3000 LV2 preset parity, whole-graph replacement/trails, or physical MIDI devices. The existing native TONE3000 playback worker remains separate. The graph worker below connects this library to its own PCM loop and daemon API; the browser installed-effects flow controls the real graph worker; the development simulator remains separate.

## Prepared graph and control bridge

`PreparedGraph` validates a bounded DAG (up to `MAX_RIG_NODES`, 1024 nodes, and 4096 edges), then instantiates explicitly bound LV2 nodes and prepares stereo buffers. Input/output nodes and LV2 nodes are supported; conceptual NAM/delay/reverb nodes are not silently replaced with plugins. Every node's legacy `level` field must be unity; gain comes from explicit plugin controls. Fan-in sums paths at unity without automatic normalization or clipping. Choose gains accordingly. Nonfinite sums or plugin output silence the block and require graph recreation.

The graph uses `oxidal-control` for normalized parameters, revisions, owned preview/commit/cancel, expiry, MIDI pickup/relative values and feedback. Native input port values are read back after integer/toggle quantization; confirmed normalized values and MIDI feedback follow that readback. MIDI here means injected, validated control messages; it does not imply physical USB/DIN transport or LV2 Atom MIDI support.

Commands and edit expiry run **between blocks on the same owner**, outside the real-time callback. They allocate and are not an audio-thread command queue. Successful block processing uses prepared buffers. Routing edits may change edges between the same ordered nodes while retaining plugin histories. Node addition/removal/replacement requires a newly prepared graph and is rejected by the live edge-edit path. Rejected commands leave the current revision, routing and controls unchanged; unexpected native write failure poisons the graph rather than publishing partial success.

Global bypass returns dry input while processing silence through the effects, draining their histories silently. It is not a wet-tail preservation or gapless preset-switching implementation. There is no gain smoothing or sample-accurate control scheduling yet. A caller must poll edit expiry between blocks; it is not tied to an autonomous timer in this library.

`pnpm lv2:check` also covers serial/parallel rendered outputs, route edits with retained histories, failed replacement preparation, shared MIDI/web ownership and stale revisions, edit expiry, dry bypass, discrete native readback/feedback, nonfinite-output containment, and mapped MIDI gain changes through the independently installed SWH amplifier. This is control-to-DSP integration coverage; browser E2E also exercises real installed-effect creation, audible-worker adjustments and saved graph recall. The same qualification command also runs the real graph-worker HTTP/ALSA-null tests described below.

Next integration steps are a real-time-safe control handoff, plugin state/assets, smoothing/switching/trails and physical MIDI/audio qualification. No hardware availability flag is enabled by this library.

## Isolated experimental graph playback

Build `cargo build --locked -p oxidal-lv2 --features worker --bin oxidal-graph-worker` on Linux. Build the daemon with `--features oxidal-api/alsa`, set `OXIDAL_GRAPH_WORKER` to the absolute worker executable, and run `oxidald`. The daemon links only the portable graph protocol; Lilv and plugin libraries load in the child process. Discovery uses the worker's installed LV2 search path (`LV2_PATH` when configured by the operator), never a client-supplied bundle path. Native plugins remain trusted code: process isolation contains crashes, not arbitrary filesystem/system access.

`GET /api/v1/graph-audio` reports lifecycle session/revision, phase, configured graph, current worker control snapshot, native input values, processed frame count and device ownership. `POST` accepts a `GraphAudioCommand` from the generated contract:

- `start` carries `settings`: an exact `stream` configuration, validated `rig` with input/LV2/output nodes, and one `{node, uri}` binding per LV2 node. Start acknowledges after PCM has processed the priming blocks.
- `control` carries the ordinary `Command`, using the worker control snapshot's session/revision. Set/adjust, owned editing, mappings, injected MIDI, bypass and edge-only routing execute in that worker. Injected graph parameter MIDI requires the daemon simulator capability. While an effects rig runs, its worker opens the configured hardware MIDI inputs for device-wide actions and passive Learn. The non-realtime worker thread handles input and reconnects, while the daemon dispatches each observed action once. Graph parameter assignments still use the graph control API.
- `stop` closes worker input, requests EOF shutdown, and acknowledges only after the child has been reaped and the shared audio-device permit released. A timeout escalates to process termination while retaining ownership until reaping.
- `restart` reopens the last confirmed graph with its scalar values, global bypass, MIDI mappings and routes, using a fresh control session. Settled edits survive without Save. An unfinished gesture is excluded from restart recall. Stop retains the last readback for inspection; stopped graph controls cannot be edited through the playback API yet. Plugin delay/reverb histories and opaque state are not restored. Changed/missing controls reject recall before PCM opens.

Every lifecycle request includes the outer lifecycle session and expected revision. Control snapshots have their own revision, so periodic frame-count updates do not invalidate otherwise current commands. Failed commands never automatically retry. A timeout or malformed/closed worker reply terminates and reaps the worker before restart is allowed. HTTP disconnect does not cancel an already accepted operation. Playback, saved-preset playback and audio probing share one semaphore; competing device operations reject before spawning/opening another stream. Graph failure or Stop leaves the library, simulated rig, HTTP service and separate native authoring process available.

IPC uses newline-delimited JSON, bounded to 64 KiB requests and 256 KiB replies. Reader/writer threads have single-slot queues. Control and expiry run on the graph owner between transport steps, outside the DSP callback; commands may allocate and the owner loop is **not real-time qualified**. Worker status is polled by its daemon actor every 200 ms, without a request backlog. PCM no-progress, IPC timeout, process exit and malformed replies fail closed. Browser controls use this versioned API with serial status polling and session/revision checks; graph SSE is not implemented.

`pnpm lv2:check` builds a separate `qualification` feature with explicit ALSA-null access and runs `crates/oxidal-api/tests/graph_playback.rs`. It checks actual processing progress, scalar/native readback, injected MIDI feedback, owned cancel and autonomous expiry, edge routing, stale revisions, malformed input, HTTP disconnect, competing device ownership, stop/restart, forced child death and daemon shutdown/reaping. It uses the installed SWH amplifier, with no physical output. Ordinary `worker` builds cannot enable the null fixture. The null path is a test fixture, not an audio-quality or physical-device result.

## Installed effects catalog

`GET /api/v1/plugins/lv2?sample_rate=48000` rescans the configured graph worker's
standard Lilv search paths. Use the actual session sample rate: sample-rate-dependent
port ranges are resolved at discovery. Installing an LV2 package with the system
package manager is followed by another scan; the daemon need not restart.

The response contains plugin names, stable URIs, port metadata and an `unsupported`
reason when the same host admission checks reject a plugin. It is metadata admission,
not proof of successful instantiation, state recall or real-time performance. Optional
features and opaque plugin state still require explicit host support/qualification.
No browser-supplied bundle path or executable is accepted.

Discovery runs in a disposable process without acquiring PCM or instantiating plugins.
It uses normal scheduling and does not lock memory; real-time setup belongs only
to playback. Linux process tests run discovery with zero real-time and memory-lock
limits and verify the fixture catalog is still returned without an audio-policy warning.
One scan can run at a time. Responses are limited to 4 MiB and discovery to ten seconds;
failed workers are killed/reaped, including after the requesting browser disconnects.
Unavailable/failed discovery returns an error rather than an empty successful catalog.

### Installed pack and copyright details

When the exact bundle manifest Lilv selected belongs to one installed Debian
package in the effect-pack allowlist, discovery includes its `pack_id`. The
worker reads current package file lists within fixed limits on each scan.
Plugins loaded from an unlisted bundle, including one that shadows an installed
plugin URI, have no pack ID. The catalog does not expose filesystem paths.

An installed pack can advertise `copyright_available`.
`GET /api/v1/packs/{id}/copyright` serves its packaged Debian copyright document
verbatim as uncached plain text. The file must resolve to a regular UTF-8 file
under `/usr/share/doc` and fit within 64 KiB. Missing or invalid documents return 404. The document may list separate licences for different files.

### Plugin artwork

The catalog includes `artwork: true` when a plugin has one `modgui:gui` description
with one local `modgui:thumbnail` file. Older catalogs and plugins without an
admitted thumbnail default to false. No image bytes or paths appear in the catalog.

The host follows links and admits only regular files inside the plugin's own
bundle. It rejects parent-directory paths and links that resolve outside that
bundle. The file must be at most 256 KiB and begin with a PNG signature and
`IHDR` declaring both dimensions from 1 to 1024 pixels. Remote URLs, other image
formats and MOD GUI code are outside this feature.

`GET /api/v1/plugins/lv2/artwork?uri=<URL-encoded plugin URI>` starts the
disposable graph worker with `--artwork <plugin-uri>`. It shares discovery's
one-worker permit, ten-second deadline and kill/reap handling. The worker repeats
the file checks, and the API checks the size and PNG header before replying with
`image/png`, `X-Content-Type-Options: nosniff` and a one-day private cache. A
missing or inadmissible image returns 404. The panel uses its block glyph when
the image is unavailable. The worker does not instantiate plugins or open PCM.

Settings → Effects exposes only the ten Debian collections with at least
one successful ARM64 audio-harness result. `GET /api/v1/packs` reports their
installed versions, approximate size, usable count and current helper-owned job;
`POST /api/v1/packs/{id}/install` and `/remove` accept only compiled allowlist IDs.
The daemon refuses package changes while an audio worker owns the device. The root
helper serializes jobs and runs fixed apt arguments at nice 19 and idle I/O priority.
After a completed install, the next catalog request above rescans Lilv paths, so
newly installed effects appear without restarting the daemon. Package installation
success does not expand the qualified URI set: harness-rejected, crashed, timed-out,
silent-at-default and resource-dependent plugins remain distinguishable evidence.

### Offline pack smoke checks

On Linux with `liblilv-dev`, `lv2-dev` and `pkg-config`, build the independent
test tool with `cargo build --locked --release -p oxidal-lv2 --features native --bin oxidal-plugin-check`.
It opens no ALSA device, changes no preset and requests no real-time policy.
Run it at low priority while the instrument is in use:

```sh
nice -n 19 target/release/oxidal-plugin-check --pack installed --sample-rate 48000 --frames 48 > installed.json
python3 scripts/plugin-pack-check.py --worker target/release/oxidal-plugin-check --output pack-reports
```

The second command uses Debian package ownership to scope discovery to each
installed candidate pack. It never installs packages. Use repeated `--pack swh`
or other listed pack names to select a subset. Reports include exact package
versions; absent packs are `not_installed`, not empty successful tests. The first
command instead covers everything on the operator's `LV2_PATH`. `--bundle` can
select one trusted local bundle for a focused diagnostic.

Each metadata-admitted plugin runs in a separate child with defaults and a
deterministic stereo chord/noise fixture for one second, rounded up to whole
blocks. Declared mono effects use independent left/right instances. Reported
latency is prepared before processing; no latency compensation is needed for
this isolated smoke test. Instantiation, processing and destruction must finish
before the child writes its result. Children that crash or exceed the default
ten-second deadline are reported independently; timed-out children are killed
and reaped. Plugin stdout/stderr cannot block the result pipe.

Results distinguish `usable`, `rejected` (metadata), `failed` (instantiation or
processing with a reason), `silent`, `non_finite`, `crashed` and `timed_out`.
“Usable” means finite, non-silent output in this default smoke test. Silence may
mean a required model/message/control is absent. Neither result establishes
correct sound, all-control compatibility, asset/state portability or real-time
performance on a particular device. Preserve platform, package versions, rate,
block size and exact reports when qualifying a pack. Fixture integration tests
verify actual audio and metadata rejection; supervisor tests verify crash and
timeout containment.
The maintained `pnpm lv2:check` verifies real installed SWH names/ranges/admission and
rescanning while the graph worker continues processing. The browser uses this catalog in New preset; persistent mixed-native/LV2 rigs remain separate work.

ZamAudio (`zam-plugins`) and DISTRHO Ports (`dpf-plugins-lv2`) are included in
the Settings → Effects allowlist. Like the other packs, they are optional and
are not installed in a new image.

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

The fixture also adds these ZamAudio and DISTRHO Ports effects, run on the Pi on
2026-11-14 with the packs installed: ZamVerb, ZamGrains, ZamTube, ZamAutoSat,
ZamEQ2, ZamGEQ31, ZaMultiCompX2, MVerb, MaGigaverb, MaFreeverb, 3 Band EQ, Ping
Pong Pan, Cycle Shifter and Soul Force. All are scalar-only with no added
latency. Left out: ZaMaximX2 (480 frames of latency, 10 ms at 48 kHz), ZamDelay
(an Atom input for host tempo, which needs its own review like GxDigitalDelay),
ProM and glBars (meters), and ZamHeadX2 and ZamPhono (headphone and phono
utilities). No gate qualifies yet: ZamGate and ZamGateX2 are rejected for their
sidechain inputs.

## Graph snapshots

While graph audio is running, `save_copy` with a name stores the authoritative
settled graph, plugin URIs, normalized control values, global bypass and MIDI mappings.
It does not require a native original or stop audio. An active adjustment must finish
before Save; disk work runs off the audio process. `GET /api/v1/presets/graphs` lists
these immutable, content-addressed documents. Recall passes their rig, bindings and
recall fields to graph Start with an explicitly selected device configuration.

The document records the original sample rate; changing it can change the meaning of
sample-rate-dependent controls. This version captures scalar-only LV2 rigs, including
empty input-to-output rigs. It does not embed installed plugin binaries, opaque plugin
state or file assets, and does not claim TONE3000-compatible export or mixed NAM/LV2
support. Snapshot validation and exact port-readback checks reject incompatible recall
rather than silently omitting controls. The browser can create and recall these documents through Library → New preset.

## Browser authoring

In Settings → Audio setup, select and probe the input/output device, then choose
**Use for new rigs**. This configures a stopped graph without opening audio or requiring
an imported preset. Configuration currently survives within the daemon session only.

Library → New preset creates an empty input-to-output draft. Add effect scans installed
plugins and explains unsupported entries. Repeated effects have numbered control groups.
Audition starts the real graph worker; tapping a parameter previews it immediately, Done
keeps the adjustment, and Cancel restores its opening value. Save preset stores a named
copy without interrupting processing. Saved rigs can be recalled after a browser reload.
The Rig view shows these actual controls, with the measured DSP, CPU, xruns and clips in its edge lanes.

LV2 structural additions are currently made while stopped. Live LV2 node insertion, removal
and reordering, mixed graphs and TONE3000 export remain unfinished. Native New preset and
NAM insertion use the separate playback path described in [audio lifecycle](audio.md).
The native preset audition path remains separately available; the UI prevents both workers
from acquiring the audio device at once. No switch between these workers is gapless.

`pnpm lv2:check` includes this create → audition → preview/cancel/commit → save → reload
journey against the actual worker and SWH plugin on desktop, mobile, XR WebKit, Fold cover,
Fold open and BOOX profiles. It captures portrait/landscape picker and live-control views,
checks tap targets/overflow, and waits for real metadata and monitoring before captures.

## Native-value touch editing

The installed-effects editor accepts exact native port values rather than requiring a
percentage conversion. Its drag axis remains logarithmic for logarithmic ports. Plus,
minus and arrow keys move one native integer for integer ports and between endpoints
for toggles; continuous controls use a 0.001 normalized increment. Reset/Cancel retain
the existing owned-edit behavior and confirmed native readback remains authoritative.
Missing or unusable port metadata falls back to explicitly labelled percentage entry.

Discovery copies each input control's `lv2:scalePoint` names into the catalog
(`scale_points`, sorted by value; at most 64 per port, labels up to 64 bytes;
non-finite, out-of-range, empty and repeated values are dropped). A control
whose native value equals a scale point shows its name — "Ping-pong" rather
than "2" — both in the mixed engine's control `display` and in the shared
browser formatter (`lv2Control`). Other values keep their number. Units, groups and
display order are described under "Display metadata" below.

### Display metadata

Discovery also copies the optional facts a plugin gives for showing its controls. They
change only how a control is labelled, grouped and ordered. They never change the raw
value, range, scale points, automation, saved state or the plugin and port identity,
which stay the plugin URI and the port symbol.

| Field (`ports[]`)  | Read from                                                         | Limit                             |
| ------------------ | ----------------------------------------------------------------- | --------------------------------- |
| `name`             | `lv2:name`                                                        | 256 bytes                         |
| `unit`             | `units:symbol` of the port's `units:unit`, or the standard symbol | 32 bytes                          |
| `unit_uri`         | the `units:unit` address, when it has one                         | 4096 bytes                        |
| `group`            | `lv2:name`, `rdfs:label` or `lv2:symbol` of the port's `pg:group` | 256 bytes                         |
| `group_uri`        | the `pg:group` address, when it has one                           | 4096 bytes                        |
| `group_symbol`     | `lv2:symbol` of the `pg:group`                                    | 256 bytes                         |
| `display_priority` | `pprops:displayPriority`                                          | whole number from 0 to 2147483647 |
| `not_on_gui`       | the `pprops:notOnGUI` port property                               | true or false, default false      |
| `enumeration`      | the `lv2:enumeration` port property                               | true or false, default false      |

| Field (plugin) | Read from       | Limit                                                                                                              |
| -------------- | --------------- | ------------------------------------------------------------------------------------------------------------------ |
| `comment`      | `rdfs:comment`  | 4096 bytes; line breaks and tabs are kept                                                                          |
| `homepage`     | `doap:homepage` | 4096 bytes; web address (`http` or `https`) with a host, no user name or password, no spaces or control characters |

Rules the host follows:

- The priority property is `pprops:displayPriority` from LV2 Port Properties, not an
  `lv2:` term. A higher number shows first.
- A choice control needs the explicit `lv2:enumeration` property. Named scale points
  alone do not make one.
- Units are display symbols only. The host never converts a value and never runs a
  unit's `units:render` text. The standard `units:` names map to `dB`, `Hz`, `kHz`,
  `MHz`, `ms`, `s`, `min`, `%`, `BPM`, `ct`, `semi` and similar symbols.
- `group_symbol` is kept next to `group_uri` because two groups written inside a port
  can share a label. The label is for display only.
- A value that is empty, too long, has control characters, is the wrong kind (for
  example text where a number belongs), or is unclear because a port names two units or
  two groups is left out. Nothing is invented in its place. A port group label that is
  too long falls back to the group's own symbol.
- Lilv 0.24 shows only one of several repeated text or number values (comment, priority,
  unit symbol), so a plugin that repeats those gets that one value. Repeated addresses
  (two homepages, two units, two groups) are recognised and left out.
- A plugin or port without any of this still lists every control, labelled from its
  own `lv2:name` or symbol, with no unit or group.
- Output, latency and hidden (`not_on_gui`) ports are not offered as editable controls.

The catalog check rejects stored values that discovery would not have kept, and files
written before these fields existed still load with every new field empty.
Metadata is read from the plugin's description files without loading its code.
`crates/oxidal-lv2/tests/fixtures/metadata/` holds the rich, plain, unclear and
oversized description files used by `crates/oxidal-lv2/tests/metadata.rs`.

Unit/component coverage checks every integer in a 1–200 range with both tapers and
actual touch-button/keyboard dispatch. The maintained Linux browser scenario enters a
native amplifier value, observes actual worker readback, cancels, commits, saves and
recalls it on all six profiles. This is control mapping evidence, not physical audio
or real-time timing qualification.

The portable graph integration additionally exposes `Plugin::new_ports` and
`process_mono` for a mono plugin's exact discovered layout, without creating an
implicit second instance. Existing `Plugin::new` callers retain the dual-mono
stereo wrapper. The maintained native tests cover both modes, wrong-layout/input
rejection, stereo separation and overload failure latching. This does not add
opaque State/Atom/worker support or qualify live structural replacement.

## Effects session boot and device settings

Audio Settings displays and controls the effects owner while its chain plays.
The working rig name stays with the session across navigation, Apply and boot.
Stop releases the interface; Resume and Restart retain confirmed scalar controls,
routing, bypass and MIDI mappings. Apply changes rate/buffer/channels while retaining
the same confirmed session, restoring the previous configuration after rejected
preparation. Device reservation is held across this transition; PCM itself restarts.

The shared explicit boot choice captures that confirmed session. Later edits do not
rewrite it; disable and enable again to capture a replacement. The existing Linux
HTTP and browser suites cover these paths, including missing-worker disable and
failed boot-record publication. See [shared boot selection](audio.md#shared-boot-selection).
This does not add opaque plugin state, persistent DSP tails or seamless switching.

## Curated scalar Dragonfly Hall

Factory authoring admits Dragonfly Hall through the exact control/message layout
in `crates/oxidal-lv2/scalar-state.json`. Its DSP parameters are all captured as
scalar controls; the UI preset-name message is never sent. Upstream's legacy
preset-name restore also changes decay, which is why this scalar mode supplies
all parameters directly and does not synthesize opaque preset state. The loader
still requires explicit portable state for other Atom effects, and rejects a
changed Hall layout. No file-loading plugin gains an exception.

`qualify_tails` compares the preserved outgoing Hall against an uninterrupted
reference reopened through isolated Save, with Cut as a negative control. This
covers scalar restore and tail continuity, not retained DSP history across a
full process restart. Dragonfly Room remains outside this curated mode.

Source: [Dragonfly Hall implementation](https://github.com/michaelwillis/dragonfly-reverb/blob/master/plugins/dragonfly-hall-reverb/Plugin.cpp).

## Scene changes and stepped controls

A scene is a mix of already running branches plus, optionally, values for
plugin controls. Each scene in `urn:oxidal:scenes:1` (or `urn:oxidal:scenes:2`
when any scene sets controls) lists merge gains
(`gains`: node, port, value) and may list `controls` (node, symbol, value in
the plugin's native units). Selecting a scene ramps the gains sample by sample
over the preset's `fade_ms`, retargeting from the audible gain if a ramp is
already running (`scenes_ramp_exact_samples_…` in
`crates/oxidal-engine/tests/latency.rs`). The per-preset and per-scene boost is
an output gain that glides (`oxidal-audio` levels).

Scene controls follow these rules:

- **Admission.** Every scene sets the same controls (at most 32), as every
  scene sets the same merge inputs, so a value never depends on the previous
  scene. The manifest check requires an LV2 node and a valid symbol; when the
  rig is prepared the engine also requires a scalar input control port, a
  value in range (whole for integer ports, an end for toggles) and a plugin
  without a reported-latency port. Anything else refuses to prepare the rig.
  Branches (`branches`) never carry controls.
- **Selection.** Every gain and control target is checked before the first
  gain moves; a refused scene leaves the mix, the plugins and the selected
  scene unchanged. Ramp slots are allocated when the rig is prepared, one per
  scene control; the audio thread only steps them (no allocation or locks).
- **Continuous controls** ramp once per audio block from the value the plugin
  has now, over the preset's fade, in normalized space (logarithmic ports on a
  logarithmic axis). No block moves more than the normalized distance divided
  by the number of blocks in the fade; the last block writes the target
  exactly. Plugins see a new value per block, so a delay that interpolates
  its time within a block (SWH `delay_c`) glides without a jump.
- **Stepped controls** (integer, toggle or with scale points) switch once. In
  a branch (every path to the output passes a merge input first) the value
  changes at the first block where all those merge inputs are silent: at once
  if the branch is muted now, after its fade-out if the new scene mutes it. A
  stepped control on the shared output chain, or in a branch both scenes
  play, switches at the fade midpoint; that can still be audible (a delay
  division, for example), so presets keep such changes behind branches.
- **Readback.** The snapshot publishes each target at once, as the gains are,
  with `scene_transitioning` true until every gain and control ramp ends; the
  worker then reads the plugins back. A live or MIDI edit of a control stops
  its scene ramp and wins; the scene then no longer matches and reads as
  unselected, as after a gain edit.

`crates/oxidal-engine/tests/scene_controls.rs` covers the ramp bound, the
exact landing, retargeting, live edits, the silent and midpoint switches,
refused targets, and the no-click check on SWH `delay_c`: changing the delay time from 100 to
150 ms over a 200 ms fade raises the largest sample step of a 220 Hz sine by
about 1.3× (the read speed change), while the same change as an instant edit
gives a step about 37× the steady one. Oxidal Swell's swell time is a
logarithmic continuous port and ramps the same way; a listening check of a
swell-time scene on the Pi is still pending.

Plugin controls edited live or moved by MIDI still step: the new value reaches
the plugin at the next block, without host smoothing. Plugins that smooth
internally (Calf's "inertia" filters, for example) hide this; plugins without
smoothing can zipper or click on large jumps, especially delay time. Native
(TONE3000) controls are not scene controls.
