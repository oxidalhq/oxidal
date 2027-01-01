<!-- SPDX-FileCopyrightText: 2026 Richard Sentino -->
<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms. -->
<!-- Written by scripts/preset-guide.mjs. Change the source, not this file. -->

# Oxidal Moment (LV2)

Oxidal's own micro-looper and texture effect: it records while Catch is off, so one switch keeps what you just played as a loop to slow down, turn round, stretch or smear. Safe Rust (REFERENCES.md).

- **Plugins:** `urn:oxidal:plugin:moment#mono`, `urn:oxidal:plugin:moment#stereo`.
- **Bundle:** `oxidal-moment.lv2`, one binary `oxidal_moment.so`; shared layout, ports 0–23; latency 0.

The caught loop lives in memory only. It is not saved with a preset and is gone when the effect is removed or the unit restarts.

## Controls

| Control   | Symbol     | Range                | Default        | What it does                                                  |
| --------- | ---------- | -------------------- | -------------- | ------------------------------------------------------------- |
| Clock     | `clock`    | 0–100%               | 100%           | Working rate, full down to 1/16                               |
| Steps     | `steps`    | off, on              | on             | On: Clock moves in octaves and fifths. Off: smoothly          |
| Grit      | `grit`     | 0–100%               | 0%             | 0 clean rate reduction, 100 stepped and aliased               |
| Route     | `route`    | 3 choices            | Input and loop | Wet half hears Input, Input and loop, or Loop                 |
| Balance   | `balance`  | 0–100%               | 50%            | Loop against wet; both full at 50                             |
| Catch     | `catch`    | off, on              | off            | On: the latest audio loops. Off: record again                 |
| Loop mode | `loopmode` | Tape, Stretch, Touch | Tape           | How the loop plays; changing it keeps the loop                |
| Length    | `length`   | 0–100%               | 100%           | Tape: loop length. Stretch, Touch: slice size                 |
| Move      | `move`     | 0–100%               | 71%            | Tape: speed and direction. Stretch: drift. Touch: sensitivity |
| Overdub   | `overdub`  | off, on              | off            | Adds the clean input to the loop                              |
| Fade      | `fade`     | 0–100%               | 100%           | Share of the loop kept on each overdub pass                   |
| Direct    | `direct`   | 0–100%               | 0%             | Clean loop kept when it goes through the wet half             |
| Wet on    | `wet`      | off, on              | on             | Off closes the wet input; its tail rings                      |
| Wet mode  | `wetmode`  | Smear, Delay, Slip   | Smear          | The live effect                                               |
| Time      | `time`     | 0–100%               | 50%            | Smear 50–600 ms, Delay 20 ms–2 s, Slip 30 ms–1 s              |
| Shape     | `shape`    | 0–100%               | 50%            | Smear: blur. Delay: feedback. Slip: speed, direction          |
| Tone      | `tone`     | 0–100%               | 70%            | High cut on the wet half, 300 Hz to 20 kHz                    |
| Chance    | `chance`   | 0–100%               | 100%           | Share of Time periods that let sound in                       |
| Freeze    | `freeze`   | off, on              | off            | Holds the wet sound and closes its input                      |
| Link      | `link`     | 4 choices            | Off            | Off; Loop follows Time; Time follows loop; Tempo              |
| BPM       | `bpm`      | 40–240               | 120            | Tempo for Link Tempo; a plain control                         |
| Division  | `division` | 0–12                 | 1 bar          | Loop length for Link Tempo (list as in Echo)                  |
| Width     | `width`    | 0–100%               | 0%             | 0 keeps the incoming sides; higher adds movement              |
| Mix       | `mix`      | 0–100%               | 50%            | 0 dry, 50 both full, 100 effect only                          |

Move in Tape has eight steps: backwards at 4×, 2×, 1× and ½×, then forwards at ½×, 1×, 2× and 4×. In Stretch, the middle stops on one slice and both ends play at normal speed.

Slip's Shape moves in semitones: from the middle upwards plays forwards at unison to an octave up; below the middle plays backwards over the same range.

## Signal flow

```mermaid
flowchart LR
  In[Input] --> Down[Reduce to Clock rate]
  Down --> Route{Route}
  Down --> Mem[Loop memory, always recording]
  Mem --> Loop[Tape, Stretch or Touch]
  Loop --> Route
  Route --> Gate[Chance]
  Gate --> Wet[Smear, Delay or Slip]
  Wet -.->|recorded while Catch is off| Mem
  Loop --> Sum[Balance and Direct]
  Wet --> Sum
  Sum --> Up[Back to full rate]
  Up --> Mix[Mix with exact dry]
```

- **Memory:** 4 s of loop at the full rate, so 64 s at the lowest Clock. Times, loop lengths and fades stretch as Clock falls, and a playing loop drops in pitch.
- **Recording:** while Catch is off, the input and the wet half's output are recorded, so a loop can hold its reverb. Overdub adds only the clean input.
- **Catch:** the loop is the most recent audio, as long as has been recorded since the effect started, up to the memory. A new catch waits for the old loop to finish fading.
- **Mix 0** is the exact dry signal while nothing is caught.

## How the controls work together

- **Mix also sets what is recorded.** From 50 up the memory gets the full input. Below 50 it gets less, and at 0 it records silence. Keep Mix at 50 or more in the scene before the catch.
- **Mix does not turn down a caught loop.** Use Balance, or switch Catch off for silence.
- **Wet is on by default,** so a new Moment puts Smear on the live playing. For a plain looper set `wet` off.
- **Catch keeps pauses too.** It takes up to 4 s at full Clock. In Tape, Length 50 keeps about 0.7 s of that. For an exact length set Link to Tempo before the catch; longer than the memory is cut.
- **The wet half can replace the loop.** With Route on Loop or Input and loop, and Wet on, only the wet version is heard. Raise Direct to hear the clean loop too.
- **Touch** holds a slice while you play above its threshold, and plays the loop on when you stop.

## Input level and place in the chain

- **Touch reacts to level at Moment:** −6 dB at Move 0, −60 dB at Move 100, about −44 dB at the default. It lets go 6 dB lower. Gain or compression before it holds slices longer.
- The recording bends gently above 0.9 of full scale. Below that, only Touch reacts to level.
- **Usual place:** after the cabinet, so the loop keeps the tone it was played with. Before a distorting amp, loop and live notes distort together.
- **Before Echo or Bloom** the loop feeds them. After them, their tails are in the loop.
- **A gate** goes before Moment. After it, the gate can cut the loop.

## Scenes

A scene with Catch on keeps the loop that is already playing, so a first scene can listen, a second can catch, and later ones can reshape the same loop. Continuous controls glide; a mode change crossfades and lets the old tail ring out.

- Start on a scene with `catch` off and Mix at 50 or more. With `catch` on from the start the loop is almost empty.
- A scene with `catch` off lets the loop go. The next catch takes the newest audio instead.
- A scene that turns the block off keeps the loop running unheard. With Catch still on, the next scene that turns the block on plays the caught phrase again.

The dry sound has no latency. The mono plugin has one output.

## When to choose it

Choose Moment to catch the last phrase and slow, reverse or stretch it. For plain repeats use Echo. For one steady chord use Hold. For a reverb use Bloom. For long takes that are saved use the looper.

## Checking a rig

| What the player notices      | Likely cause                 | Change first                            |
| ---------------------------- | ---------------------------- | --------------------------------------- |
| Caught loop silent or quiet  | Mix was low while recording  | `mix` to 50 or more in the scene before |
| Loop has a pause in it       | Silence was recorded too     | `length` down, or Link Tempo            |
| Live guitar blurred          | Wet on, Route includes Input | `wet` off, or `route` to Loop           |
| Loop plays on in a dry scene | Mix does not lower it        | `catch` off                             |
| Loop out of time             | Free length                  | Link Tempo and `bpm`, then catch        |
| Clean loop missing           | It goes through the wet half | `direct` up, or `route` to Input        |
| Touch never or always holds  | Threshold does not fit       | Change `move`                           |
| All lower and darker         | Low Clock                    | `clock` to 100                          |
| Too loud after the catch     | Loop, wet and dry add up     | `balance`, or the path's level          |

## Sound to try

**Caught Moments** (OX-43, Oxidal sounds) uses one caught loop in eight scenes: play a phrase in Listen, step through the others, and return to Listen to let go of it.

## Limits

- The loop is not synchronised to the backing player or to MIDI clock. Link Tempo makes it an exact length at a BPM you set.
- Below the full Clock the rate-reduction filters add a short delay to the effect path only. The dry path stays exact.
- Tested with generated sounds. No Raspberry Pi timing or listening test of Moment is recorded here.
- Stereo memory per instance is about 4.2 MB at 48 kHz and 8.4 MB at 96 kHz.

## Build and test

```bash
cargo test -p oxidal-moment
cargo run --release -p oxidal-moment --example moment_bench
oxidal-plugin-check --bundle oxidal-moment.lv2/ --sample-rate 48000 --frames 48
```

Tests cover every loop and wet mode, the loop join, mode changes, Clock, Overdub, Freeze, Link, Width, bounded output, exact dry at Mix 0, block-size independence and the control table against `lv2/moment.ttl`.
