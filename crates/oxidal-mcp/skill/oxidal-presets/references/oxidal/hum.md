<!-- SPDX-FileCopyrightText: 2026 Richard Sentino -->
<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms. -->
<!-- Written by scripts/preset-guide.mjs. Change the source, not this file. -->

# Oxidal Hum

Oxidal Hum takes mains hum out of a guitar signal. It learns the hum while the strings are quiet, then keeps taking it away while you play. It does not treat hiss.

| Control   | Symbol      | Range                     | Default | What it does                                                               |
| --------- | ----------- | ------------------------- | ------- | -------------------------------------------------------------------------- |
| Mains     | `mains`     | 0 Auto, 1 50 Hz, 2 60 Hz  | 0       | Mains frequency. Auto finds it, and does nothing without clear hum         |
| Amount    | `amount`    | 0 to 100%                 | 100%    | How much of the found hum is taken away. At 0 the sound is unchanged       |
| Harmonics | `harmonics` | 1 to 32, whole numbers    | 16      | How many multiples of the mains frequency are treated. 16 reach 800/960 Hz |
| Threshold | `threshold` | −90 to −20 dB, peak level | −50 dB  | It learns only while the sound stays under this level                      |

- **Bundle:** `oxidal-hum.lv2`; binary `oxidal_hum.so`; no added latency.
- **URIs:** `urn:oxidal:plugin:hum#mono` and `#stereo`.
- **Source:** `crates/oxidal-hum`; original code and no third-party DSP.
- **References:** `crates/oxidal-hum/REFERENCES.md`.

## How it works

1. **Quiet:** after 20 ms under Threshold it listens. It follows the level and phase of each multiple, and the real mains frequency up to 0.45 Hz from 50 or 60 Hz.
2. **Check:** it uses what it found only if it explains at least 30% of the sound between about 40 Hz and 1 kHz, keeps its level, and is present in the first three multiples.
3. **Playing:** above Threshold, learning stops. It goes on subtracting the learned hum, so notes near 50, 100 or 150 Hz stay whole.
4. **Long playing:** the mains drifts, so an old estimate slowly goes out of step. It fades out by itself, high multiples first, and is gone after about 14 s. The next pause renews it.

In stereo each side has its own hum, with one shared frequency. A new preset starts with nothing learned.

## Measured with generated hum

Hum with 16 multiples and a −60 dB setting, at 44.1, 48 and 96 kHz where the rate matters:

| Case                                                | Hum left                                  |
| --------------------------------------------------- | ----------------------------------------- |
| Quiet, mains exactly 50 or 60 Hz                    | −66 dB or less, learned in 0.7 s          |
| Quiet, mains at 50.05, 60.03 or 49.9 Hz             | −48 dB or less, learned in 1.1 to 1.5 s   |
| Under a loud note, in second 1, 2, 3, 5 and 10      | about −44, −25, −15, −7 and −3 dB         |
| The same, with the mains moving 2 mHz each second   | about −36, −21, −13, −6 and −2 dB         |
| Notes of 1.5 s with pauses of 0.3 s, drifting mains | −19 dB on average; −24 dB with 1 s pauses |

Notes at 49, 98, 100, 110 and 147 Hz lose less than 0.01 dB while playing. Fixed notches 4 Hz wide at 50, 100 and 150 Hz take 3 dB from 98 Hz and far more from 100 Hz.

## Where to put it

- **First in the rig, before any drive, fuzz or amp.** There the hum is a fixed set of tones. Distortion mixes hum with the notes and makes new tones that move with them, which cannot be learned.
- **Before compressors, modulation and delay,** for the same reason.
- **Never after a gate.** A gate silences the pauses. Oxidal Hum then hears that the hum is gone and lets go of it, so the next note brings the hum back. The gate in the guitar's profile comes before the whole rig: turn it off, or move the gating behind Oxidal Hum.

**With Oxidal Gate:** put Hum first and Gate right after it, before the drive. Hum lowers the steady tones, also under notes. Gate lowers the hiss that is left between notes. With less hum, Gate's Threshold can often be set lower, so note ends last longer.

**When Oxidal Filter is enough:** for rumble below the lowest note, or buzz above everything you want to hear. A low cut does not remove the multiples that lie among the notes.

## Input level

Threshold is a level at the pedal's own input, and only learning depends on it. It must be above the peaks of the hum and below normal playing. If the hum is louder than Threshold, nothing is learned. Set it again after changing the input gain. Once learned, the same hum is taken away however hard you play.

## Starting settings

Not yet heard.

| Use                        | `mains` | `amount` | `harmonics` | `threshold` |
| -------------------------- | ------- | -------- | ----------- | ----------- |
| Single-coil guitar         | 0       | 100      | 16          | −50         |
| Loud buzz before high gain | 0       | 100      | 32          | −40         |
| Soft hum only, known 50 Hz | 1       | 100      | 4           | −55         |

After loading a preset, keep the strings quiet for two seconds. Then leave a short pause now and then.

## Checking a rig

| What the player notices                 | Likely cause                                 | Change first                                       |
| --------------------------------------- | -------------------------------------------- | -------------------------------------------------- |
| Hum never goes away                     | It is louder than Threshold                  | Raise `threshold` by 6 dB                          |
| It still never goes away                | Hiss covers it, or a gate comes first        | Move it to the front; turn off the gate before it  |
| Hum is gone in pauses, back with a note | A gate comes first, or the guitar moved      | Turn off the gate before it; keep the guitar still |
| Hum returns in a long passage           | No pause to learn from                       | Leave half a second of quiet                       |
| A buzz stays when the hum is gone       | It has higher multiples                      | Raise `harmonics` to 32                            |
| A very soft held note gets weaker       | It lies on a multiple and is under Threshold | Lower `threshold`                                  |
| Auto picks nothing on a weak hum        | The hum is under the hiss                    | Use Gate for the pauses                            |

## Limits

- **Moving the guitar changes the hum.** While a note plays it cannot follow that. Turning far enough can make the learned hum add to the real one until the next pause, or until it fades.
- **It needs quiet moments.** With none, it does nothing.
- **Buzz from light dimmers** reaches far above 32 multiples. Only the lower part is treated.
- **A steady quiet tone exactly on 50, 100 or 150 Hz** (60, 120 or 180 Hz) is taken for hum if it stays under Threshold and loses less than about 4 dB each second. "On" means within 0.45, 0.9 and 1.35 Hz. Over real hum this also holds at higher multiples, such as F4. Normal string tails fall faster.
- **A mains that moves faster than 2 mHz each second,** such as from a small generator, can make old hum add up to about 3 dB for a short time at 20 mHz each second.
- **Hum that is under the hiss** between 40 Hz and 1 kHz may be left alone.
- Tested with generated hum only. Nothing has been checked by ear, on the Raspberry Pi, in a Linux plugin host or with a real guitar.

```sh
cargo test -p oxidal-hum -- --nocapture
cargo run --release -p oxidal-hum --example hum_bench
```
