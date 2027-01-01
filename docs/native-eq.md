<!-- SPDX-FileCopyrightText: 2026 Richard Sentino -->
<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms. -->

# Oxidal EQ

Oxidal EQ raises or lowers four parts of the sound: the bass, two places in the middle and the treble. It changes tone and level only, and adds no distortion.

## Controls

| Control            | Symbol          | Range           | Default | What it does                                         |
| ------------------ | --------------- | --------------- | ------- | ---------------------------------------------------- |
| Low                | `low`           | −15 to +15 dB   | 0 dB    | Raises or lowers everything below Low frequency      |
| Low frequency      | `low_freq`      | 50 to 400 Hz    | 120 Hz  | Where the low shelf is halfway                       |
| Low mid            | `low_mid`       | −15 to +15 dB   | 0 dB    | Raises or lowers the sound around Low mid frequency  |
| Low mid frequency  | `low_mid_freq`  | 100 Hz to 2 kHz | 400 Hz  | Centre of the first bell                             |
| High mid           | `high_mid`      | −15 to +15 dB   | 0 dB    | Raises or lowers the sound around High mid frequency |
| High mid frequency | `high_mid_freq` | 500 Hz to 8 kHz | 1.6 kHz | Centre of the second bell                            |
| Width              | `width`         | 0, 1, 2         | 1       | Width of both bells: 0 Narrow, 1 Normal, 2 Wide      |
| High               | `high`          | −15 to +15 dB   | 0 dB    | Raises or lowers everything above High frequency     |
| High frequency     | `high_freq`     | 1.5 to 10 kHz   | 4 kHz   | Where the high shelf is halfway                      |
| Level              | `level`         | −24 to +12 dB   | 0 dB    | Output level                                         |

- **A bell has its full gain at its frequency.** Width is the distance between the two points with half the decibels:

  | Width  | Octaves | Q    | A +6 dB bell one octave away |
  | ------ | ------- | ---- | ---------------------------- |
  | Narrow | 0.7     | 2.04 | +0.6 dB                      |
  | Normal | 1.4     | 0.99 | +1.9 dB                      |
  | Wide   | 2.8     | 0.44 | +4.1 dB                      |

- **A shelf has half its gain at its frequency.** Low at +6 dB and 120 Hz gives +3 dB at 120 Hz, +5.6 dB at 60 Hz and +0.4 dB at 240 Hz. To move a note by the full gain, set Low frequency about two octaves above it, or High frequency about two octaves below it.
- **Equal gains cancel.** A cut undoes a boost with the same gain, frequency and Width.

## How it works

The signal passes Low, Low mid, High mid, High and then Level. For a steady sound the order makes no difference. With every gain and Level at 0 the samples pass unchanged, whatever the frequencies and Width are.

## Level

- **Boosts add up where they overlap.** With all four at +15 dB, the default frequencies give up to +16 dB in Narrow, +17 dB in Normal and +20 dB in Wide. With the frequencies set close together it reaches +42 dB, before Level.
- **There is no limiter.** After a boost, lower Level, usually by less than the boost. Watch the output meter.
- **The next block reacts to the change.** A boost pushes a drive, fuzz or amp harder at those frequencies. It can also open a gate or start a compressor earlier. Check their thresholds again.

## Where to put it

- **Before a drive or amp:** it changes which notes distort more. Lowering Low tightens the bass that gets distorted.
- **After the amp and cabinet:** it changes the finished tone and leaves the distortion as it was.
- **Between the amp and the cabinet:** a cabinet impulse response treats quiet and loud sound alike, so this gives about the same result as after it.
- **Before echo or reverb:** repeats and tail get the new tone too. **After them,** the EQ also covers a tail that is still ringing when a scene changes it.

## EQ, Filter or another equaliser

| Need                                                     | Use                                                               |
| -------------------------------------------------------- | ----------------------------------------------------------------- |
| Raise or lower a part of the sound, in a preset or scene | Oxidal EQ                                                         |
| Remove rumble or fizz completely                         | [Oxidal Filter](native-filter.md): it has the low and high cuts   |
| Correct one TONE3000 block                               | [That block's own EQ](native-tone3000.md): it stays with the tone |
| Correct a room or speakers for every preset              | [Venue EQ](media.md#venue-eq): it is not saved in presets         |
| A peak that moves with playing or tempo                  | [Oxidal Wah](native-wah.md)                                       |

Look at the EQ already in the rig first. Two that raise the same place add up.

## Starting settings

Worked out from the curves and **not yet heard**. Controls that are not named stay at their default.

| Goal                         | Place             | Settings                                                                                           |
| ---------------------------- | ----------------- | -------------------------------------------------------------------------------------------------- |
| Less boom and mud            | After the cabinet | `low` −3, `low_freq` 120, `low_mid` −4, `low_mid_freq` 300                                         |
| Solo that stands out         | After the cabinet | `high_mid` +4, `high_mid_freq` 1200, `width` 2, `level` +1                                         |
| Tighter distortion           | Before the drive  | `low` −6, `low_freq` 200                                                                           |
| Less middle, for rhythm work | After the cabinet | `low` +2, `low_freq` 100, `low_mid` −5, `low_mid_freq` 600, `width` 2, `high` +2, `high_freq` 4000 |

To find a problem frequency, set Width to Narrow and the gain to +6 dB, then sweep the frequency until the problem is at its worst. Turn the gain down to between −3 and −6 dB. Lower the volume before you sweep.

## Checking a rig

| What the player notices          | Likely cause                               | Change first                                    |
| -------------------------------- | ------------------------------------------ | ----------------------------------------------- |
| Boomy low notes                  | Too much bass after the amp                | `low` down 3 dB                                 |
| Muddy chords                     | Too much between about 200 and 500 Hz      | `low_mid` down 3 dB, `low_mid_freq` near 300    |
| Boxy or nasal sound              | A bump between about 400 Hz and 1 kHz      | `low_mid` down 3 dB, sweep `low_mid_freq`       |
| Harsh pick attack                | Too much between about 2 and 5 kHz         | `high_mid` down 3 dB, `high_mid_freq` near 3000 |
| Dull sound                       | Too little treble, or a high cut elsewhere | Check for a Filter, then `high` up 3 dB         |
| Lost in the band                 | Too little middle                          | `high_mid` up 3 dB, `high_mid_freq` near 1200   |
| More distortion after a boost    | The EQ comes before the drive or amp       | `level` down, or move the EQ after the amp      |
| Output clips                     | Boosts add up                              | `level` down by the largest boost               |
| A cut takes too much with it     | The bell is wide                           | `width` to 0                                    |
| Fizz or rumble stays after a cut | A shelf lowers it but does not remove it   | Use Oxidal Filter                               |

## Mono, stereo and scenes

- Stereo gives both sides the same filters and keeps them separate.
- It adds no latency.
- Gains, frequencies, Width and Level glide with a 12 ms time constant, so scenes and foot controllers can move all of them.

## Limits

- It has two bells with one shared Width, and no low or high cut.
- The bells stay true to their width up to about 2 kHz. At 4 kHz and 48 kHz audio, Wide measures 2.7 octaves. Higher up the top half gets narrower.
- Nothing here has been checked by ear, on the Raspberry Pi or in a Linux plugin host, and the frequencies in the tables are suggestions. The tests use generated sounds at 44.1, 48 and 96 kHz.

## Technical details

- **Bundle:** `oxidal-eq.lv2`; binary `oxidal_eq.so`.
- **URIs:** `urn:oxidal:plugin:eq#mono` and `#stereo`.
- **Source:** `crates/oxidal-eq`; original code and no third-party DSP.
- **References:** [`crates/oxidal-eq/REFERENCES.md`](../crates/oxidal-eq/REFERENCES.md).

```sh
cargo test -p oxidal-eq
cargo run --release -p oxidal-eq --example eq_bench
```
