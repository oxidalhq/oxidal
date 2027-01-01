<!--
SPDX-FileCopyrightText: 2026 Richard Sentino
SPDX-License-Identifier: AGPL-3.0-only
Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.
-->

# Checking how presets sound

Oxidal plays a finished preset from start to end, without a sound card, and checks the result the way a player would hear it. The real audio engine does the work: the same captures, effects, scene changes and fades as on stage.

The checks find what is broken. They do not say whether a sound is good. That is for your ears.

## What is checked

| Question                             | How                                                            | Reported as               |
| ------------------------------------ | -------------------------------------------------------------- | ------------------------- |
| Does a scene change click?           | The sharpest corner at the change, against both scenes         | Fault above 8 dB          |
| Does the sound drop out at a change? | The level at the change, against the quieter of the two scenes | Fault above 5 dB          |
| Does it jump up at a change?         | The level at the change, against the louder of the two scenes  | Fault above 4 dB          |
| Are ringing notes cut off?           | Each note's decay, against the dry guitar                      | Fault for any cut note    |
| Is it louder when you play harder?   | The same phrase at four strengths                              | Fault if quieter          |
| Is it the same each time?            | Two takes of one scene                                         | Fault above −60 dB        |
| Does it survive a mono speaker?      | Left and right added together                                  | Fault above 6 dB lost     |
| Does it hum or hiss between notes?   | The level in a pause, against the playing                      | Note above −40 dB         |
| Does it follow your touch?           | The level range from the softest to the hardest take           | Note below 3 dB           |
| Do high notes bring false notes?     | Three pure high tones, looking for sounds that do not belong   | Note above −25 dB         |
| Does it work with another guitar?    | The same phrase, darker and brighter                           | Note above 4 dB of change |
| Can a phone speaker play it?         | What is left above 400 Hz                                      | Note below −8 dB          |
| Do echoes ring on after a change?    | The level after the change, against the scene before it        | Note if they are cut      |

Every scene is changed to every other scene, while notes ring.

A **fault** sounds broken. A **note** is a choice that the preset's maker may have made on purpose, such as a scene that cuts the echoes.

## A test that can fail

A check that never finds anything proves nothing. So the test also plants known faults in a copy of the sound: a click, a missing block of 64 samples, a drop, a jump, cut notes and one side upside down. It fails if any of them is missed.

## In every build

- `pnpm check` runs the checks on made-up sounds, with and without each fault. It needs no audio engine.
- `pnpm native:check rust` on Linux also builds a small preset and plays it through the real engine. It takes under a minute, and GitHub runs it on both processor types.

The build uses a made-up string, so the repository carries no recording.

## What it cannot tell you

- **Loudness between presets.** It measures each preset at its own level. Oxidal matches loudness separately, see [levels](monitoring.md).
- **CPU on stage.** Takes run one after another in the background. See [capacity](capacity.md).
- **Feel, and how close a sound is to a record.**
