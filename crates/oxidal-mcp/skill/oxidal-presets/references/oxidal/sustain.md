<!-- SPDX-FileCopyrightText: 2026 Richard Sentino -->
<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms. -->
<!-- Written by scripts/preset-guide.mjs. Change the source, not this file. -->

# Oxidal Sustain (LV2)

Oxidal's own sustainer. With On, each single note holds a steady level until you mute it or play the next. A chord is held whole. It is safe Rust (REFERENCES.md).

- **Plugins:** `urn:oxidal:plugin:sustain#mono`, `urn:oxidal:plugin:sustain#stereo`.
- **Bundle:** `oxidal-sustain.lv2`, one binary `oxidal_sustain.so`; latency 0.
- **Place:** before drive and amp blocks.

## How it works

```mermaid
flowchart LR
  In --> Listen[Listen: pick, mute, pitch]
  In --> Lift[Lift the real string]
  Listen -->|one note| Driver[Driver: loop tuned to the note]
  Listen -->|no single pitch| Chord[Chord hold]
  Driver --> Tone[Tone, Level]
  Chord --> Tone
  Lift --> Sum
  Tone --> Sum --> Out
```

1. **Lift** slowly raises the real string as it fades, by 12 dB at most with Drive 0 and 3 dB with Drive 100.
2. **Driver** fills what the string no longer gives. It feeds the guitar's own waveform round a loop one note-period long.
3. **Chord hold** takes over when no single pitch is found about 200 ms after the pick. It takes one 170 ms snapshot and plays up to 32 steady tones from it.

With Dry on, the pick itself passes untouched. A new pick fades the old voice in 40 ms, and a mute fades it in 80 ms.

## Controls

| Control     | Symbol        | Range                                 | Default | What it does                                              |
| ----------- | ------------- | ------------------------------------- | ------- | --------------------------------------------------------- |
| On          | `on`          | off / on                              | on      | Off is exact pass-through; 30 ms fade                     |
| Mode        | `mode`        | Normal, Harmonic, Mix                 | Normal  | What the note settles on; 40 ms crossover                 |
| Harmonic    | `harmonic`    | Octave, Octave and fifth, Two octaves | Octave  | Harmonic for Harmonic and Mix                             |
| Drive       | `drive`       | 0–100%                                | 65%     | Held level and how soon the Driver fills in               |
| Bloom       | `bloom`       | 100 ms–10 s                           | 2 s     | Time to reach the harmonic (Mix only)                     |
| Sensitivity | `sensitivity` | 0–100%                                | 50%     | How readily a pick or mute is recognised                  |
| Tone        | `tone`        | 0–100%                                | 60%     | Low-pass on the added sound, 400 Hz–8 kHz (2.4 kHz at 60) |
| Level       | `level`       | −24…+6 dB                             | 0 dB    | Volume of everything added, Lift included                 |
| Dry         | `dry`         | off / on                              | on      | Off: only the sustained note, swelling in after each pick |

- **Drive** holds a note 9 dB below its picked level at 0, 3 dB below at 65 and equal at 100. It follows how hard each note was picked. It is not distortion.
- **Modes:** Normal keeps the note's own pitch. Harmonic goes to the chosen harmonic. Mix starts as Normal and grows into the harmonic, like feedback. Above 4.2 kHz a lower harmonic is used.
- **Mode, Harmonic and Bloom do nothing to a held chord.**

| Sensitivity | Pick reaches | Pick jumps above ringing | Mute: fall faster than |
| ----------- | ------------ | ------------------------ | ---------------------- |
| 0           | −30 dBFS     | 12 dB                    | 130 dB/s               |
| 50          | −45 dBFS     | 7.5 dB                   | 53 dB/s                |
| 100         | −60 dBFS     | 3 dB                     | 27 dB/s                |

A slower fall counts as natural decay, so the note is held.

## Input level and place in the chain

The pick level in the table is absolute. A quiet guitar needs more Sensitivity. Once a note has started, its pitch is followed down to a faint level.

- **Before drive and the amp:** the recommended place, and the one the factory sounds built around Sustain use. Picks, mutes and single pitches are clearest here, and the held note keeps driving the amp.
- **After the amp:** not refused, and one test holds a clipped single note. But distortion flattens picks, raises noise and blurs chords. The added sound also passes Tone, 8 kHz at most, and a chord is rebuilt from tones up to 5 kHz.
- **After delay or reverb:** avoid it. Repeats and tails look like new notes or a note that has not been muted.
- **With Oxidal Wah in Touch:** put Wah first, so it hears the picking.

## Mono, stereo, delay and scenes

- Stereo listens to the average of both sides, keeps the dry sound in stereo and adds the same note to both. Sides with opposite polarity cancel in what it hears.
- No latency is added. A bend is followed a little late; the tests allow up to 60 ms.
- The held note is the tail. It lasts until a mute, a new pick, or On is switched off.
- Every control can change with a scene while a note is held, and tests check that none of them clicks. Switch On for a lead scene. Switching it off forgets the note after 30 ms. Switching it on while a string rings picks that string up.

## When to choose it

- **Choose it** for singing leads, feedback-like notes, and long chords under a clean sound.
- **Choose Oxidal Hold instead** to freeze a chord on purpose and play over it. Sustain drops its chord at the next pick.
- **Choose Oxidal Swell instead** to hide the pick without holding the note.
- **Choose a compressor instead** for mild evening out with a natural fade.

## Checking a rig

| What the player notices           | Likely cause                              | Change first                            |
| --------------------------------- | ----------------------------------------- | --------------------------------------- |
| Notes are not held                | Picks are too quiet or too close in level | Sensitivity up                          |
| Muted notes keep sounding         | The mute falls too slowly to count        | Sensitivity up, or mute faster          |
| Notes cut off by themselves       | A fast fade counts as a mute              | Sensitivity down                        |
| Every small touch restarts it     | Small jumps count as picks                | Sensitivity down                        |
| Held note is dull beside the pick | Tone cuts the added sound                 | Tone up                                 |
| Held note is too loud or too soft | Held level does not suit the part         | Drive, then Level                       |
| Hiss swells up after a note       | Lift raises the fading signal             | Drive up, which lowers the Lift ceiling |
| Double stops hold oddly           | One pitch was found for two notes         | Play them cleaner, or use Hold          |
| The sound stays on one chord      | Chord hold is a snapshot                  | Pick again, or On off                   |

## Limits

- It follows the fretting hand only while the string still sounds. After that the last pitch is held.
- Muting a string that has already died cannot be heard, and turning the guitar down slowly does not stop the note. Use On.
- Chord hold starts about 250 ms after the strum and does not follow bends.
- Notes shorter than about 70 ms end before their pitch is known, so the Driver stays out.
- A weak fundamental may read an octave high. Loud steady noise can be lifted or held.
- A held note is steadier than a real string, and its high overtones fade first.
- Tests use synthetic plucked strings. This page has no record of a listening check or a hardware measurement.

## Technical details

- **Pitch:** a reading every 10 ms on an 8 kHz copy. Three readings must agree before a note starts. An octave-like jump must last 150 ms.
- **Realtime:** memory is allocated at creation, analysis is spread across samples, and block size never changes the output.

```sh
cargo test -p oxidal-sustain
cargo clippy -p oxidal-sustain --all-targets -- -D warnings
cargo run --release -p oxidal-sustain --example sustain_bench
oxidal-plugin-check --bundle oxidal-sustain.lv2/ --sample-rate 48000 --frames 48
```

The LV2 test tool should report both plugins `usable` with `latency_frames` 0. See also Oxidal's own effects.
