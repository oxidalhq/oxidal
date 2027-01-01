<!-- SPDX-FileCopyrightText: 2026 Richard Sentino -->
<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms. -->
<!-- Written by scripts/preset-guide.mjs. Change the source, not this file. -->

# Oxidal Gate

Oxidal Gate turns the sound down between notes, so hiss and hum are quieter while you are not playing. It can go at any place in the rig. Try it first before the drive and the amp.

| Control   | Symbol      | Range       | Default | What it does                                                                      |
| --------- | ----------- | ----------- | ------- | --------------------------------------------------------------------------------- |
| Threshold | `threshold` | −90 to 0 dB | −60 dB  | Peak level that opens the gate. It closes 6 dB lower                              |
| Depth     | `depth`     | 0 to 90 dB  | 60 dB   | How much quieter the sound is when the gate is closed. At 0 the gate does nothing |
| Hold      | `hold`      | 0 to 500 ms | 40 ms   | Extra wait before it starts to close                                              |
| Release   | `release`   | 5 ms to 2 s | 120 ms  | How slowly it closes: 63% of the way after this time                              |

- **Bundle:** `oxidal-gate.lv2`; binary `oxidal_gate.so`; no added latency.
- **URIs:** `urn:oxidal:plugin:gate#mono` and `#stereo`.
- **Source:** `crates/oxidal-gate`; original code and no third-party DSP.
- **References:** `crates/oxidal-gate/REFERENCES.md`.

## How it works

1. A copy of the sound loses rumble below about 40 Hz. Only the detector hears this copy.
2. The detector takes the peak. In stereo it takes the louder side.
3. At Threshold the gate opens. From the deepest setting it is within 1 dB of fully open in 1 ms.
4. It starts to close only after the peak has stayed 6 dB or more under Threshold for 17 ms plus Hold.
5. It then closes at the speed of Release, down to Depth.

The open gate leaves every sample unchanged. It starts closed when a preset loads. It works only between notes: while a note plays, the noise under it passes too.

## Where to put it

- **Before the drive, fuzz and amp: try this first.** A drive or a captured amp mostly makes the guitar's own noise louder. Before it, notes and noise are far apart, so Threshold is easy to set.
- **After a drive, fuzz or amp** only when that block adds noise itself, or when a distorted note must stop sooner. Notes and noise are close together there, so a Threshold that closes on the noise can also cut the start of a note.
- **Before delay and reverb.** After them, it cuts off their tails.
- **Little use when echo or reverb fills the gaps.** The tails cover the noise, so the gate changes almost nothing. Leave it out of those scenes.
- **Threshold is a level at the gate's own place.** More gain before the gate raises the noise and the notes, so set Threshold again after changing that gain. Scenes with very different gain may each need their own Threshold.
- **After a fuzz the noise is much louder,** so Threshold is usually far higher there than on a clean guitar. Do not copy a value from one place to the other.
- **Distortion brings a fading note and its noise closer in level.** A gate before the distortion hears a clearer difference, but cannot quiet noise that the distortion adds later.

Measured on a Raspberry Pi 5 with a captured high-gain amp, a metal riff with four stops, and hiss at −85 dBFS added to the recording:

| Gate                   | Noise in the stops, against the notes | The notes                                    |
| ---------------------- | ------------------------------------- | -------------------------------------------- |
| None                   | 12 dB lower                           |                                              |
| Before the amp, −40 dB | 62 dB lower                           | Unchanged                                    |
| After the amp, −14 dB  | 62 dB lower                           | The first 10 to 20 ms of two notes were lost |

That recording was 5 to 10 dB louder than a guitar set by Measure strum, so do not copy its thresholds.

How loud the hiss is decides whether the gate can work at all. With Threshold at −60 dB before the amp and a guitar set to a peak of −18 dBFS:

| Average hiss added | Noise in the stops with the gate        |
| ------------------ | --------------------------------------- |
| −85 dBFS           | 38 to 54 dB lower than without the gate |
| −75 dBFS           | No change. The gate never closes        |
| −68 dBFS           | No change. The gate never closes        |

Hiss has peaks well above its average, and the gate closes only when the peaks are 6 dB under Threshold. If nothing changes, raise Threshold in steps of 3 dB and check soft playing each time.

With Threshold at −56 or −54 dB in the same kind of test, the −75 dBFS hiss was silenced too. No notes were cut, also when played 10 dB softer. That was two recordings through one high-gain amp. If the player hears hiss at −60 dB, try −56 dB next.

Each guitar's profile also has a gate, before the whole rig, and a TONE3000 block has one at its input. When all the noise comes from the guitar, the gate in the guitar's profile can be enough. Use Oxidal Gate when presets or scenes need different settings, when a later block adds noise, or when the sound must stop sooner after a distorted note. Two or three gates in a row can each cut the end of a note, so check the others first.

To fade notes in, use Swell. To cut steady rumble or fizz under the notes, use Filter.

## Setting it

1. Mute the strings. Raise Threshold until the gate closes. The noise peaks must be more than 6 dB under Threshold.
2. Let a note fade. If its end is cut off, lower Threshold a little, then lengthen Release.
3. If the silence between notes is too sudden, lower Depth to 20 or 30 dB, so some of the noise stays.
4. Play the softest part of the song. If notes go missing, lower Threshold. A setting that works for hard riffs can still cut quiet notes.

| Use, before the amp                     | Threshold | Depth | Hold | Release |
| --------------------------------------- | --------- | ----- | ---- | ------- |
| High gain, tight stops                  | −60       | 50    | 20   | 80      |
| Clean or light drive, hardly noticeable | −62       | 24    | 80   | 260     |

Start here with a guitar set by Measure strum, then move Threshold to suit the player's own noise. In a test with one recorded guitar, played 20 dB softer so that its loudest peak was −46 dBFS, a Threshold of −58 cut 0.2% of the notes, −54 cut 7% and −50 cut 31%.

## Checking a rig

| What the player notices                   | Likely cause                                       | Change first                            |
| ----------------------------------------- | -------------------------------------------------- | --------------------------------------- |
| Noise stays between notes                 | The noise peaks are less than 6 dB under Threshold | Raise `threshold` by 3 to 6 dB          |
| Noise stays, and the gate closes          | Depth is low, or the noise is added after the gate | Raise `depth`, or move the gate later   |
| Quiet notes are missing                   | They do not reach Threshold                        | Lower `threshold`                       |
| Note ends are cut off                     | They fall 6 dB under Threshold too early           | Lower `threshold`, then raise `release` |
| Noise can be heard fading after each note | Release or Hold is long                            | Lower `release`, then `hold`            |
| Delay or reverb tails stop early          | The gate comes after them                          | Move the gate before them               |
| It worked in one scene and not in another | The gain before the gate is different              | Set `threshold` in each scene           |

## Limits

- It has no second input, so it cannot listen to the clean guitar while it quiets the distorted sound.
- The steps in "Setting it" follow from how the gate works. No person has checked them by ear yet.
- Tested with generated sounds at 44.1, 48 and 96 kHz. Played on a Raspberry Pi 5 with recorded guitar, in the background. Not yet played live with a real guitar.

```sh
cargo test -p oxidal-gate
cargo run --release -p oxidal-gate --example gate_bench
```
