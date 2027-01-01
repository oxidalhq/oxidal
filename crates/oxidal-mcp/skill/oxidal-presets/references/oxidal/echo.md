<!-- SPDX-FileCopyrightText: 2026 Richard Sentino -->
<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms. -->
<!-- Written by scripts/preset-guide.mjs. Change the source, not this file. -->

# Oxidal Echo (LV2)

Oxidal's own delay: eight echo kinds behind one Mode control, up to 4 s, tempo divisions and Hold. Safe Rust (REFERENCES.md).

- **Plugins:** `urn:oxidal:plugin:echo#mono`, `urn:oxidal:plugin:echo#stereo`.
- **Bundle:** `oxidal-echo.lv2`, one binary `oxidal_echo.so`; 14 shared controls (ports 0–13); latency 0.

## Controls

| Control  | Symbol     | Range      | Default | What it does                                                         |
| -------- | ---------- | ---------- | ------- | -------------------------------------------------------------------- |
| Mode     | `mode`     | 8 choices  | Digital | The kind of echo                                                     |
| Time     | `time`     | 20 ms–4 s  | 380 ms  | Delay time, log (Sync off)                                           |
| Sync     | `sync`     | off, on    | off     | Time from BPM and Division                                           |
| BPM      | `bpm`      | 40–240     | 120     | Tempo for Sync; a plain control                                      |
| Division | `division` | 0–12       | 1/4     | 4 bars to 1/16 triplet (list shared with Motion); over 4 s plays 4 s |
| Feedback | `feedback` | 0–110%     | 35%     | Repeats recirculated; above 100 settles at a steady level            |
| Tone     | `tone`     | 0–100%     | 50%     | Below 50 darker, above 50 thinner (Filter: sweep centre)             |
| Mod      | `mod`      | 0–100%     | 20%     | Wow, drift, duck depth, sweep depth or chorus, by mode               |
| Age      | `age`      | 0–100%     | 30%     | Darker, saturated, more flutter (Tape, Heads); noise (Bucket)        |
| Heads    | `heads`    | 15 choices | All     | Which of four heads sound (Heads only)                               |
| Spacing  | `spacing`  | 0–100%     | 0%      | 0 even, 100 golden-ratio head spacing (Heads only)                   |
| Width    | `width`    | 0–100%     | 50%     | 0 mono repeats, 100 widest (stereo only)                             |
| Mix      | `mix`      | 0–100%     | 20%     | 0 dry, 50 equal, 100 repeats only; lowered, the tail rings on        |
| Hold     | `hold`     | off, on    | off     | Loops memory unchanged and closes input                              |

## Modes

| Mode    | Value | What you hear                                                         |
| ------- | ----- | --------------------------------------------------------------------- |
| Digital | 0     | Clean repeats; Tone cuts each one; time change crossfades             |
| Tape    | 1     | One head; time change glides pitch; wow, flutter, saturation with Age |
| Heads   | 2     | Four tape heads chosen by Heads, placed by Spacing                    |
| Bucket  | 3     | Bucket-brigade: longer time darker, companded, noise with Age         |
| Reverse | 4     | Each repeat plays backwards in windows of the delay time              |
| Duck    | 5     | Digital repeats that drop while you play and rise in the gaps         |
| Filter  | 6     | Resonant filter sweeps the repeats once every four repeats            |
| Ping    | 7     | Repeats alternate left and right (stereo); Digital in the mono plugin |

## How the controls work together

- **Mix:** up to 50 the dry sound stays full and only the send rises. At 20 the first repeat is about 8 dB under the dry sound in Digital. Above 50 the dry sound falls; at 100 it is gone.
- **Mix does not turn down what already repeats.** The tail rings on and a held loop keeps its level. Switch Hold off to let a loop die.
- **Feedback** sets how much of each repeat comes back. Above 100, repeats go on until you lower it, but they do not grow without end.
- **Tone** at 50 is open. Lower is a high cut, down to 600 Hz. Higher is a low cut, up to 1200 Hz. In Digital, Duck, Reverse and Ping it works in the feedback, so the first repeat is unchanged. In Tape, Heads and Bucket it colours the first repeat too. In Filter it sets the sweep centre, 250 Hz to 4 kHz.
- **Mod** changes meaning: chorus in Digital, Reverse and Ping; wow and flutter in Tape and Heads; wow in Bucket; sweep width in Filter; duck amount in Duck.
- **Duck needs Mod.** At the default 20 the repeats drop by only 20%. Try 60 or more.
- **Age** works in Tape, Heads and Bucket only.

## Signal flow

```mermaid
flowchart LR
  In --> Send[Width, Mix send, Hold gate]
  Send --> Voice[Mode voice: read, Tone, Age, Mod, Feedback]
  Voice -->|write| Mem[(Delay memory)]
  Mem --> Voice
  Mem -.->|Hold loop| Mem
  Voice -->|wet| Spread[Stereo spread, chorus]
  Spread --> Sum
  In --> Dry[Dry gain]
  Dry --> Sum[Dry + repeats]
  Sum --> Out
```

## How it works

- One delay memory per channel; each mode reads it differently and writes finished audio, so Mode change (45 ms fade) keeps the tail and Hold works in any mode.
- Digital, Duck, Filter, Ping, Reverse: whole-sample reads, 30 ms crossfade on time change.
- Tape, Heads, Bucket: fractional reads glide pitch, at most one octave; Tape wow about 1 Hz, flutter about 9 Hz.
- Bucket: 4096-stage line clocked by Time, filters at a third of the clock (1.5 kHz from 455 ms), 2:1 compander.
- Reverse: windows played end to start, 20 ms crossfades; feedback runs forwards.
- Feedback bound: written audio never exceeds twice full scale; above −3 dBFS feedback is turned down smoothly.
- Stereo: separate memories; right repeats lag up to 12 ms, modulation out of step.
- Mix to 50 raises the send; 50 to 100 lowers dry; repeats are never lowered.

## Input level and place in the chain

- **Digital, Reverse, Filter and Ping** do not change with input level below full scale, apart from the limit on very loud feedback.
- **Tape, Heads and Bucket** saturate more with a louder input. Age adds drive in Tape and Heads.
- **Duck** listens to the input of Echo. From about −26 dBFS the repeats are down by the full Mod amount. Loud noise or a long reverb before Echo keeps them down.
- **Usual place:** after the cabinet, before reverb. Before a distorting amp or drive, repeats distort with the guitar. After a reverb, Echo repeats the whole tail.
- **A gate** goes before Echo. After it, the gate cuts the repeats.

## Stereo, latency, tails and scenes

- No added latency. The dry sound keeps its sides at any Width. At Width 0 the repeats are mono.
- The mono plugin has one output: Ping is Digital there, and Width does nothing.
- **A scene changes Mode:** Echo crossfades inside itself and keeps the memory. Tests find no click, so one Echo is enough.
- **A scene changes Time:** clean modes crossfade. Tape, Heads and Bucket bend the pitch on the way.
- **A scene turns the block off:** the repeats fade with the scene fade. Echo still hears the guitar, so turning it on soon after can bring back recent repeats. For a natural ending, set `mix` to 0 instead.

## When to choose it

Choose Echo for separate repeats. For a wash without repeats use Bloom. To catch a phrase and slow or reverse it use Moment. For one steady chord use Hold. For movement without repeats use Motion.

## Checking a rig

| What the player notices        | Likely cause                          | Change first                        |
| ------------------------------ | ------------------------------------- | ----------------------------------- |
| Dry guitar quiet or gone       | Mix above 50                          | `mix` to 50 or less                 |
| Repeats cover the playing      | Too much Mix or Feedback              | `mix` down, then `feedback`         |
| Duck hardly ducks              | Mod still at 20                       | `mod` to 60 or more                 |
| Duck never lets repeats up     | Noise or a tail before Echo           | A gate before Echo                  |
| Repeats never stop             | Feedback near 100 or more, or Hold on | `feedback` down, `hold` off         |
| Repeats distort                | Echo is before the amp                | Move it after the cabinet           |
| Pitch bends at a scene change  | Time changes in Tape, Heads or Bucket | Keep one `time`                     |
| Repeats stop at a scene change | Block off, or its path silenced       | `mix` to 0, or Echo after the paths |
| Repeats out of time            | Sync off, or wrong BPM                | `sync` on, set `bpm`                |

## Limits

- Tape has no hysteresis, bias or hiss; wow and flutter are generic.
- Bucket uses generic filters and a plain compander; clock stops falling at 455 ms.
- Large time jumps glide: about 4 s down, 8 s up.
- Reverse windows are at most about 2.7 s; longer Time still plays 2.7 s windows.
- Hold fixes loop length; Time then moves the listening point.
- Sync follows the BPM control, not a clock; Feedback above 100 settles near −3 dBFS.
- Tested with generated sounds. Presets with Echo ran in the Raspberry Pi timing tests, which do not judge sound. No listening test is recorded here.

## Realtime

- All memory allocated at creation: 2.1 MB stereo at 44.1 and 48 kHz, 4.2 MB at 88.2 and 96 kHz.
- Processing only computes; controls clamped, indexes masked.
- Updates every 16 samples: block size never changes the sound.

## Build, test and qualify

```sh
cargo test -p oxidal-echo
cargo test -p oxidal-echo --release -- --ignored   # the 60 s runs
cargo run --release -p oxidal-echo --example echo_bench
oxidal-plugin-check --bundle oxidal-echo.lv2/ --sample-rate 48000 --frames 48
```

Tests cover every mode (silence, bit-exact dry at Mix 0, bounded output at maximum feedback, block-size independence), click-free control and mode changes, Time and Division accuracy, per-mode behaviour, Hold and the control table against `lv2/echo.ttl`. The harness (LV2 host) should report both plugins `usable` with `latency_frames` 0.
