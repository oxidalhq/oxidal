<!-- SPDX-FileCopyrightText: 2026 Richard Sentino -->
<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms. -->
<!-- Written by scripts/preset-guide.mjs. Change the source, not this file. -->

# TONE3000 preset compatibility

Oxidal's optional native adapter opens compatible `.t3kpreset` files and
provides native tone editing and playback. Imported originals stay in the
library. Save a named copy to keep your changes.

| Task                       | Where to start                                                   |
| -------------------------- | ---------------------------------------------------------------- |
| Open a preset file         | Import it into Library and open it in the native editor.         |
| Edit without playing       | Use the offline native editor.                                   |
| Hear an edit               | Start a supported native or mixed rig and adjust the live block. |
| Try your own capture or IR | Open the block picker and choose Local files.                    |

## Prepared model audition boundary

Choose a NAM capture or WAV IR, then select the target block. The worker
prepares the asset before applying it. Supported blocks can also hold a
collection of files and switch between its variants. Compatibility depends on
the model and file format. See Library.

## Live working-state authoring

### Offline editing

Use **Save as Oxidal preset** to keep edits made in the standalone TONE3000
editor. In the offline rig editor, **Apply to draft** replaces the block's
working file. The rig's **Save** is what keeps the edit in Mine.

### Playing edits

The live editor supports confirmed scalar controls, per-block EQ and supported
chain edits. When you commit an edit to a playing TONE3000 preset in Rig, Oxidal
opens an unsaved working preset with the edited sound. You can add Oxidal and
LV2 effects or parallel paths around the native chain. Opening the working rig
can briefly interrupt audio while the engine changes.

Save a named copy to add your sound to Mine. Discard to return to the saved
TONE3000 preset. Changes that alter engine preparation, such as oversampling,
follow a separate apply step.

### Tuner and automatic matching

On a supported running native input, the tuner starts when opened. Native tools
also support automatic level matching and alignment for compatible setups.

## Standalone native hardware MIDI

Configure the input and channel in MIDI settings. Assign supported controls
using Learn or select a mapping manually. A missing controller is shown as
disconnected while audio continues.

## Persistent bounded tone history

Supported edits can be undone or redone from the rig. Working history can
survive session reconstruction. If an older history entry fails validation,
Oxidal can disable Undo while keeping the current valid tone available.

## TONE3000 release and capture engine

The adapter builds from TONE3000 release **v0.0.14** (`39e0060`), with exactly
the submodule revisions that release records: NeuralAmpModelerCore `a17870c`
and nam-a2-engine `69e58b7`, plus JUCE 9.0.7. Oxidal follows TONE3000 release
tags, not `main`. `native/tone3000/build.py` refuses a pinned revision that the
recorded release tag does not name.

- **Capture engine.** By default A2-Lite and A2-Full use nam-a2-engine's
  `simd` engine (NEON on the Pi). Other captures use NeuralAmpModelerCore.
  On Linux ARM64 the experimental `cortex_a76_full` device setting selects
  the Cortex-A76 implementation for Full. Lite stays on NEON. Other builds
  retain the standard engine. The worker selects its factory once, before
  loading models. `GET /api/v1/native/engine` describes a new worker.
  After a change, restart playback and check the rig worker's startup log
  for `neon-lite+a76-full`. For development comparisons the environment
  variable `OXIDAL_A2_ENGINE` takes precedence. Use `simd`, `a76` or `core`.
- **Multi-core overrides.** An optional `rig_multi_core` object in the device
  settings maps up to 1,024 exact saved rig revisions (64 lowercase hex
  digits) to booleans. During preparation the worker sets and verifies the
  switch on each native processor in a matching rig. Other rigs inherit the
  device choice. Saving a new revision requires a fresh decision. Neither
  setting travels with a preset. To change these experimental options, read
  `GET /api/v1/native/defaults`, keep the other settings intact and post the
  complete `settings` with the current `expected_revision` to the same route.
  Omit a revision to restore inheritance. Remove all experimental settings and
  restart playback before reverting to an older build.
- **Thread stacks.** On Linux with glibc, the optional device setting
  `compact_worker_stacks` limits the default stack of newly created threads
  to 2 MiB in the live rig worker. Existing stacks and explicitly requested
  sizes stay unchanged. Check the startup log for the actual sizes. The
  worker still locks memory. This experiment requires testing the intended
  plugin set before live use. Clear the setting and restart playback to
  restore system defaults.
- **Settled A2 inputs.** When a rig receives silence during a switch, the
  SIMD adapter can reuse a settled output, including any DC offset. It first
  runs at least 6,347 identical input samples and checks a full processing
  block for identical output. A single changed input resumes processing for
  that entire block. Delay, reverb and cabinet processing continue. The
  native build compares the patched adapter with both original SIMD engines
  through settling, very small signals, irregular block sizes and resets.
- **Phase scheduling.** With Multi-core on, the NAM host checks each
  oversampling phase of every active voice. If the current input and previous
  output are constant within each phase, the calling thread runs the phases
  itself. Even a constant block goes through the model. A moving input or
  prior output can use the worker pool again. This scheduling choice leaves
  the model history, oversampling factor and downstream effects intact.
- **Waiting for helpers.** On Linux with C++20 atomic wait support the
  caller runs unclaimed work first. After 64 scans without progress it can
  sleep on a slot already claimed by another worker. Only the publisher can
  reuse the slot. The worker marks it done and wakes the publisher if needed.
  This frees a CPU for the helper when several rigs overlap. All phases still
  finish before the buffers are reused. The worker test covers nested lanes,
  delayed completion, slot reuse and restarting with zero, one or three helpers.
- **Routing.** TONE3000 0.0.14 rigs have four lanes in signal order: blocks
  before the split, the Left and Right chains, and blocks after the merge.
  Oxidal reads, draws, edits and saves all four. Oxidal's own lane codes are 0
  Left, 1 Right, 2 before the split and 3 after the merge. A preset with a lane
  Oxidal does not know is refused at import, not played with blocks missing.
  Oxidal does not create or remove a split or merge.
- **Spread position.** Spread can run after the chain (the default) or before
  it, where each side plays through its own amp voice. It is saved with the
  preset and is heard only while the rig plays one chain.
- **Loudness.** Oxidal keeps the ±24 dB limit on capture loudness gain that
  TONE3000 0.0.14 removed, so wrong loudness metadata cannot add more.
- **Cabinet impulses.** For files with an estimated length of 8,192 through
  48,000 samples at the 48 kHz chain rate, the first 512 samples use small
  convolution blocks. The rest use larger blocks, with products from older
  input spread over successive callbacks. This keeps the full trimmed
  response and adds no processing delay. File loading, resampling, cabinet
  classification and gain use the same rules as before. The native test
  checks both channels at 64 frames against the original convolver and the
  input impulse, including the last tap after a reset.
- **Long IRs.** TONE3000 0.0.14 can run each long IR's tail on its own
  realtime thread. Oxidal builds without it (`OXIDAL_IR_TAIL_THREAD=0`): the
  whole IR runs in one convolver on the audio thread, as before. Turn it on
  only after a 30-minute Pi soak with three long IRs shows no extra xruns.
- **Preset loads.** TONE3000 0.0.14 can stage a preset switch on a playing
  processor. Oxidal's loads are synchronous: the adapter refuses a load into an
  engine with a realtime audio thread and loads others at once.

## Build and repeat the qualification

Run `pnpm native:check` on a supported build host. The suite exercises preset
load and save, model playback, live edits and recovery using the native worker.
Physical interface and real-time checks are separate.

## Dependency and patch sources

- Pinned source and patch manifest
- Native adapter implementation
- Native qualification suite
- Third-party licensing

Oxidal ships no TONE3000 preset downloads. Local file import and optional
TONE3000 account access are separate workflows.
