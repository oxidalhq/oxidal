<!-- SPDX-FileCopyrightText: 2026 Richard Sentino -->
<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms. -->

# How Oxidal stores a preset

`build_preset` writes all of this. Read it to explain a preset, a refusal or what `read_preset` returns. The full rules are in the repository at `docs/presets/format.md`, `docs/mixed-engine.md` and `docs/lv2.md`.

## Files

A preset is a folder with one `manifest.json` (`format` `oxidal.preset`, version 1) and the files it needs. Every file is listed with its SHA-256 and size. Each saved version is fixed and has a 64 character **revision**. The preset's `id` stays the same between versions, so its level corrections, boosts and set list places can follow it.

| Part                 | Holds                                                                                                                   |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `tone3000.instances` | Captures. Each points to an unchanged TONE3000 preset file (`.t3kpreset`) with the NAM model or impulse response inside |
| `oxidal.graph`       | Blocks (nodes) and wires (edges)                                                                                        |
| `oxidal.lv2`         | Effects: plug-in URI, control values and files                                                                          |
| `extensions`         | Scenes, native settings, stomp groups, sleep plan and labels, each with a URI                                           |

Presets hold links and values for plug-ins, never the plug-in itself. If one is not installed, the preset cannot play.

## Captures

- **NAM** (Neural Amp Modeler) files are neural models of an amp, a pedal or a whole rig at one setting.
- **Impulse responses** are recordings of a cabinet or a room. Oxidal calls them `cab` and `space`.
- A capture's ID here is `tone:model`. One TONE3000 tone can hold many models, such as the same amp at five gain settings.
- Captures belong to their makers. Use what is on the device. Do not copy a capture out of it or publish one.

## Nodes

`input`, `output`, `tone3000`, `lv2`, `split` (one to many), `merge` (many to one, with a level for each input) and `gain`. Stereo is two wires, ports 0 and 1. Parallel paths have no fixed limit in Oxidal; the CPU is the limit. This MCP tool allows 12.

## Scenes

Every scene sets the same list of path levels and the same list of controls. The format's version grows with what scenes change:

| Version | Scenes can change                                             |
| ------- | ------------------------------------------------------------- |
| 1       | Path levels                                                   |
| 2       | Also up to 32 LV2 controls                                    |
| 3       | Also bypass, up to 128 blocks                                 |
| 4       | Also input, output and mix of captures, and the opening scene |
| 5       | Also bypass of blocks inside a capture chain                  |

`build_preset` writes versions 1 to 3. For stomp groups, Morph and MIDI switches, the player uses the Rig screen for now.

Smooth controls glide over the scene fade. Modes, switches and note divisions step, and change cleanly only while their path is silent, so keep them the same in every scene of a shared effect.

## Sleep

`branches` names the level of each path. When a scene silences a path, Oxidal lets its sound die away and then stops processing it. Effects and amps in `before` or `after` are shared and always run. Oxidal cannot yet measure the loudness of scenes whose paths start asleep, so `build_preset` uses sleep only above ten captures.

## CPU

From tests on a Raspberry Pi 5 at 48 kHz, as a guide only:

- About ten captures playing at once suit a 64 frame buffer, and fifteen suit 128. Sleeping paths do not play.
- One effect takes about 20 to 70 µs of each block. At 64 frames a block lasts 1,333 µs. Reverbs cost the most.
- A block that is bypassed still costs CPU. A path that sleeps does not.

## Loudness

Oxidal plays a test phrase through each scene and measures it in LUFS, with a target of −25. The correction is added after the amp, so gain does not change. A boost can add up to 12 dB. Scene lifts from `level_db` are saved on the device beside the preset, not inside it.
