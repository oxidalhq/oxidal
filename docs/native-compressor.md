<!--
SPDX-FileCopyrightText: 2026 Richard Sentino
SPDX-License-Identifier: AGPL-3.0-only
Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.
-->

# Oxidal Compressor

Oxidal Compressor evens out loud and quiet playing. It turns loud notes down and brings quiet notes and the ends of notes up.

| Control | Symbol    | Range         | Default | What it does                                                                       |
| ------- | --------- | ------------- | ------- | ---------------------------------------------------------------------------------- |
| Amount  | `amount`  | 0 to 100%     | 40%     | More evens out more and brings up quiet parts. At 0 the compressor is off          |
| Ratio   | `ratio`   | 1.5 to 20     | 4       | Gentle to firm. At 4, over the threshold, a note 4 dB louder comes out 1 dB louder |
| Attack  | `attack`  | 0.5 to 100 ms | 10 ms   | How fast it turns down. Longer lets more of the pick through                       |
| Release | `release` | 30 ms to 1 s  | 150 ms  | How fast it lets go. Attack adds to it                                             |
| Mix     | `mix`     | 0 to 100%     | 100%    | Blends in the dry guitar. At 0 only the dry guitar is left                         |
| Level   | `level`   | −24 to +12 dB | 0 dB    | Output level. It also works at Amount 0 and Mix 0                                  |

- **Bundle:** `oxidal-compressor.lv2`; binary `oxidal_compressor.so`; no added latency.
- **URIs:** `urn:oxidal:plugin:compressor#mono` and `#stereo`.
- **Source:** `crates/oxidal-compressor`; original code and no third-party DSP.
- **References:** [`crates/oxidal-compressor/REFERENCES.md`](../crates/oxidal-compressor/REFERENCES.md).

## How it works

1. A copy of the input loses lows below about 100 Hz. Only the detector hears this copy. It hears a low E 3.9 dB weaker, so low strings are turned down less.
2. The detector takes the peak. In stereo it takes the louder side, and both sides get the same gain.
3. Levels over the threshold are turned down by Ratio. The change is gradual over 10 dB around the threshold.
4. Attack and Release smooth the gain in decibels. Attack covers 63% of the way in its set time. Letting go takes about Release plus Attack.
5. Make-up gain is added, then Mix and Level.

Amount sets the threshold and the make-up gain together. The threshold is −12 dB minus 0.3 dB for each percent. A steady note whose peak is −25 dBFS comes out at the level it went in, whatever Amount and Ratio are.

## Input level matters

The threshold is a fixed level in dB below full scale. Gain before the compressor changes how much it does. This table shows the change in dB for a steady note above about 300 Hz, at Ratio 4, Mix 100 and Level 0:

| Input peak | Amount 20 | Amount 40 | Amount 70 | Amount 100 |
| ---------- | --------- | --------- | --------- | ---------- |
| −50 dBFS   | 0         | +0.6      | +6.0      | +12.8      |
| −40 dBFS   | 0         | +0.6      | +6.0      | +10.9      |
| −25 dBFS   | 0         | 0         | 0         | 0          |
| −18 dBFS   | −0.9      | −3.9      | −5.2      | −5.2       |
| −10 dBFS   | −6.0      | −9.9      | −11.2     | −11.2      |

With hard picks at −18 dBFS, where [Measure strum](audio.md) puts a hard strum, Amount is not a volume knob. Generated notes and chords stayed within 2 dB of dry at every Amount at the default Ratio, and within 3 dB at Ratio 20. This is the mean power of the whole phrase. Notes peaking near −30 dBFS came up by 9 dB at Amount 100, and notes peaking near −6 dBFS went down by 7 dB. Correct that with `level`.

**Peaks can rise.** A pick after silence passes with the make-up gain until Attack has passed. At Amount 100 the test picks rose from −18 to −6 dBFS. Leave headroom, or shorten Attack.

## Where to put it

- **Before a drive, fuzz or amp:** the usual place. The next block gets a steadier level. Quiet notes then drive it harder and loud ones less, so the amount of distortion changes less with picking.
- **After a drive or amp:** possible, but distortion has already evened out the level. The signal is often hotter there, so the same Amount turns it down much more. Use a low Amount and set `level` again.
- **Before echo and reverb.** After them, it brings up their tails.
- **After a noise gate.** It brings up hiss and hum by as much as it brings up quiet notes: 12.8 dB at Amount 100 and Ratio 4, and 16.2 dB at most. See [Gate](native-gate.md).
- **After effects that listen for picks,** such as [Swell](native-swell.md), [Sustain](native-sustain.md) and the Touch mode of [Wah](native-wah.md). Evened-out picks are harder for them to tell apart.

## When to use something else

- **[Sustain](native-sustain.md)** holds a note at a steady level until it is muted or the next one is played. A compressor only slows the fade, and the note still ends.
- **[Swell](native-swell.md)** fades each note in and hides the pick. A short Attack here makes the pick smaller but does not fade notes in.
- **[Gate](native-gate.md)** makes the gaps between notes quieter. A compressor does the opposite.

## Starting settings

These follow from the measurements and the curve. They are not yet heard.

| Use                                      | Amount | Ratio | Attack | Release | Mix | Level |
| ---------------------------------------- | ------ | ----- | ------ | ------- | --- | ----- |
| Even out clean rhythm                    | 40     | 3     | 15     | 150     | 100 | 0     |
| Keep the pick, lift the rest of the note | 65     | 4     | 40     | 200     | 100 | 0     |
| Longer lead notes before a drive         | 75     | 6     | 10     | 300     | 100 | 0     |
| Firm compression under the dry guitar    | 85     | 10    | 3      | 120     | 50  | 0     |

## Setting it

1. Set the input level of the guitar first.
2. Set Amount while playing soft and hard notes. Go back if hiss is too loud.
3. Set Attack for the pick, then Release so the gain returns between notes.
4. Match the level with the block off, using `level`.
5. Compare again with the loudness matched, with hard and with soft playing. If only the volume changed, the compressor is not working: the playing is under its threshold. Raise `amount`, or leave it out.

Example: before a clean captured amp, with a recorded guitar set to a peak of −18 dBFS, Amount 60, Ratio 3, Attack 20 and Release 80 brought loud and quiet moments 2 to 3 dB closer and kept the loudness within 1 dB. Played 10 dB softer, the same setting made everything 3 dB louder and evened out almost nothing. In the same preset, a compressor after the amp changed little except the volume.

## Checking a rig

| What the player notices                   | Likely cause                           | Change first                            |
| ----------------------------------------- | -------------------------------------- | --------------------------------------- |
| It does very little                       | The input is under the threshold       | Raise `amount`, or the level before it  |
| Everything gets quieter                   | The input is much hotter than −18 dBFS | Lower `amount`, or raise `level`        |
| Hiss or hum comes up between notes        | Make-up gain raises it                 | Lower `amount`, or put a gate before it |
| The pick is lost                          | Attack is short                        | Raise `attack`, or lower `mix`          |
| The pick jumps out or clips later         | Attack is long and Amount is high      | Lower `attack`, then `amount`           |
| The level pumps after each hard note      | Release is short and Ratio is high     | Raise `release`, then lower `ratio`     |
| A soft note after a loud one is too quiet | Release is long                        | Lower `release`                         |
| Low notes distort                         | Attack and Release are both very short | Raise `release`, then `attack`          |
| Echo or reverb tails swell up             | The compressor comes after them        | Move it before them                     |

## Limits

- It is not a limiter. It has no look-ahead, so short peaks pass.
- A held low E moves the gain by 0.014 dB at the default times, and by 0.5 dB with the shortest Attack and Release. That movement is distortion.
- It has one band and no second input.
- Samples over 40 dB above full scale are held at that level.
- Tested with generated sounds at 44.1, 48 and 96 kHz. Played on a Raspberry Pi 5 with recorded guitar, in the background. Not yet played live with a real guitar.

```sh
cargo test -p oxidal-compressor
cargo run --release -p oxidal-compressor --example compressor_bench
```
