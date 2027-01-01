# Listening

`listen` plays the player's dry guitar recording through a saved preset in the background and measures the result. What is playing now is not touched. The processed sound comes with the numbers as a short clip, always equally loud.

- **You can take in audio:** listen first and describe what you hear in the player's words. Then use the numbers to be exact and to check yourself.
- **You cannot:** say so once, and send `include: ["picture"]`. It shows energy over time and frequency: a bright band above 5 kHz is fizz, a filled bottom is boom, long horizontal trails are reverb or echo, and dark gaps show how clean the pauses are. Do not claim to have heard anything.
- **There is no recording yet:** use a dry guitar file that the player has. Send it with `send_song` and `dry: true`, and use its ID as `recording`. The file must have no amp, cabinet or effect in it. Leave its level as it is, because Oxidal sets it.
- **The player wants to hear it:** send `keep: true` on that preset. The take is saved in Library, DI and reamps, in full stereo quality, to play or download.

## What the numbers mean

| Value              | Meaning                                                                                                    |
| ------------------ | ---------------------------------------------------------------------------------------------------------- |
| `regions_db`       | Share of the energy in each region. Near 0 holds most of it. Only compare it with other sounds             |
| `centre_hz`        | The middle of the energy. Higher is brighter                                                               |
| `punch_db`         | Peak against average level. High is dynamic and clean, low is compressed or saturated                      |
| `squash_db`        | How much punch the rig takes away from the dry guitar. Rises with drive and compression                    |
| `loud_to_soft_db`  | Distance between loud and soft playing. Falls with drive, compression and long reverb                      |
| `width_percent`    | 0 is mono, 50 is as much side as middle                                                                    |
| `mono_loss_db`     | What is lost on a mono speaker. Above 4 is a risk on stage                                                 |
| `pause_noise_db`   | Noise in the pauses against the playing. Closer to 0 is noisier. Only there when the recording has a pause |
| `ring_out_seconds` | How long delay and reverb stay after the last note, up to 3 seconds. `still_ringing` means longer          |
| `input_peak_dbfs`  | The hardest peak that went into the preset, before its first block. See How hard it is played              |
| `lufs`             | Loudness before Even out. Do not balance presets with it                                                   |

Regions: rumble below 80 Hz, lows to 200, low_mids to 500, mids to 1200, high_mids to 2500, presence to 5000, fizz to 10000, air above.

## How hard it is played

Gates, compressors and amp gain depend on the level that reaches them. Oxidal therefore plays a recording as hard as the player's guitar would:

- **Recorded on Oxidal:** it gets the trim of its guitar, so soft playing stays soft.
- **Sent or imported:** nobody knows its guitar, so its hardest peak is set to -18 dBFS. This is where Measure strum puts a hard strum. A very quiet file is raised by 24 dB at most.

`playing_db` plays everything softer or harder than that, from -24 to 6. `input_peak_dbfs` in the answer is the peak of the passage that was played. Only compare presets at the same level.

Before you trust a gate or a compressor, listen twice: once as usual and once with `playing_db: -10`.

- **Gate:** at -10 the notes must still start cleanly and ring out. If Oxidal says that the preset made no sound, the gate swallowed the playing. Lower its threshold.
- **Compressor:** compare with the same preset without it. If `squash_db` and `punch_db` hardly change at the usual level, only the volume changed. Raise its amount, or leave it out. At -10 it may do little, which is normal, but the soft notes must not become much louder.
- **Edge of breakup:** at -10 the sound should clean up. Look for a higher `punch_db`.

## What is usual

These are ten finished presets, all played with one recording of an electric guitar. Use them only to judge which values are out of the ordinary. Another recording moves all of them.

| Kind of sound         | lows | low_mids | mids | high_mids | presence | fizz | centre_hz | punch_db |
| --------------------- | ---- | -------- | ---- | --------- | -------- | ---- | --------- | -------- |
| Clean and edge, usual | -6   | -7       | -5   | -7        | -15      | -44  | 480       | 15 to 18 |
| Driven lead           | -14  | -9       | -2   | -9        | -15      | -37  | 720       | 10       |
| Bass                  | -1   | -10      | -16  | -11       | -17      | -44  | 165       | 19       |
| Acoustic              | -5   | -6       | -5   | -13       | -25      | -48  | 380       | 15       |
| Far radio             | -40  | -11      | -3   | -5        | -15      | -28  | 990       | 19       |
| Behind a wall         | -3   | -4       | -15  | -42       | -68      | -105 | 210       | 14       |

## From words to regions

| The player says  | Look at                                    | First thing to try                                          |
| ---------------- | ------------------------------------------ | ----------------------------------------------------------- |
| Muddy, boomy     | lows and low_mids high                     | Less bass before the drive, another cab, a high-pass filter |
| Boxy             | low_mids and mids high                     | Cut around 400 Hz after the amp                             |
| Harsh, ice pick  | presence and high_mids high                | Lower presence, another cab or microphone                   |
| Fizzy            | fizz high                                  | Low-pass after the cab at 6 to 8 kHz, less gain             |
| Thin             | lows and low_mids low                      | More bass or mids, a fuller cab, less high-pass             |
| Dull, blanket    | presence and fizz low                      | More treble or presence, a brighter cab                     |
| Lost in the band | mids and high_mids low                     | More mids, less lows and reverb                             |
| Flat, lifeless   | punch_db low, squash_db high               | Less gain or compression                                    |
| Washed out       | loud_to_soft_db low, long ring_out_seconds | Lower reverb or echo mix                                    |

## Improve a sound

1. Listen to the current version first. It is the target of every comparison.
2. Make one change with `edit_preset`, then listen to both again. Earlier results are remembered, so only the new one takes time.
3. Keep a change only when the region you meant moved and the others stayed. A difference below 1 dB is hardly heard.
4. Stop after about five rounds and let the player hear the best one or two.

## Match a song's guitar

1. Find the song with `find_song`. It must be split into six parts. `prepare_song` can split it.
2. Listen with `{"song": "…", "part": "guitar"}` as the first sound, then three or more presets that are close in style.
3. Rank them by `tone_distance_db`, then correct the largest regions of the best one.
4. Check gain with `punch_db` and room with `ring_out_seconds`. A stem has no reliable ring-out, because the song continues.

A stem is never an exact target. It holds other notes, the studio's EQ and compression, and traces of other instruments. The player's guitar and hands also differ. Use `start` to choose a part with the guitar alone, and treat a small distance as "close enough to try", not as proof.

## The recording

The recording decides what the numbers mean. Bass-heavy riffs read darker than open chords. Always compare sounds that were played with the same recording. To hear each scene with a fitting riff, give a sound its own `recording`, such as chugs for the rhythm scene and slow notes for the lead. Oxidal then leaves out `against_first`, because another riff differs by itself. A good one has soft and hard playing, chords, single notes and a short pause, on the guitar and pickup that will be used.

One recording can flatter a preset. Before you call it finished, listen to it with a soft one and a hard one, and compare it with a finished preset of the same style on the same riff. `loud_to_soft_db` also falls with a compressor that is set well, so judge that one by ear.

A `pause_noise_db` below -90 means that a gate in the preset closes in the pauses. The device's own input gate is not part of the test. A scene's level and Even out change loudness only, so they do not matter here. To compare how loud scenes will really be, use `check_preset`: it gives the corrected level of each scene.

Effects that wait for a new note, such as a slow swell, need a recording with separate notes and pauses.
