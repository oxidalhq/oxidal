<!-- SPDX-FileCopyrightText: 2026 Richard Sentino -->
<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms. -->

# NAM captures and impulse responses

## What a capture is

A NAM (Neural Amp Modeler) file is a neural network trained to sound like one piece of gear at one setting. It can be a pedal, an amp head, or an amp with its cabinet and microphone. Its knobs cannot turn. A different setting is a different file.

An impulse response is a short recording of a cabinet or a room. It adds tone and space and no distortion.

## The file

A `.nam` file is JSON:

| Field          | Holds                                                     |
| -------------- | --------------------------------------------------------- |
| `version`      | Format version, such as 0.7.0                             |
| `architecture` | The kind of network. A2 captures use `SlimmableContainer` |
| `config`       | The network's shape. In A2, `submodels` holds the sizes   |
| `weights`      | The trained numbers                                       |
| `sample_rate`  | Usually 48000. Oxidal runs at the interface's rate        |
| `metadata`     | Optional notes from the maker, below                      |

| Metadata                               | Use it to                                                                              |
| -------------------------------------- | -------------------------------------------------------------------------------------- |
| `name`                                 | Read channel, gain, tone knobs, microphone and cabinet. Makers write what matters here |
| `gear_make`, `gear_model`, `gear_type` | Know the real gear                                                                     |
| `tone_type`                            | See the maker's own word, such as clean, crunch or an era                              |
| `gain`                                 | Compare how much captures distort, from low to high                                    |
| `loudness`                             | Level captures. Oxidal uses it when **Normalize** is on                                |
| `input_level_dbu`, `output_level_dbu`  | Match the real input level. Only some captures have it                                 |

Reading names: `G5` or `Gain 5` is the gain knob, `B5 M5 T5` bass, middle and treble, `MV` master volume, `SM57`, `R-121`, `414` microphones, `CLN` clean, `DI` no cabinet, `BLEND` or `BAL` several microphones mixed.

## Lite or Full

An A2 capture holds two sizes of the same model. Set `size` on a capture block.

| Size   | Sound                            | Cost                                                             |
| ------ | -------------------------------- | ---------------------------------------------------------------- |
| `full` | Closest to the real gear         | About three captures at once on a Pi 5 with effects at 96 frames |
| `lite` | Very close, a little less detail | About four captures at once in the same conditions               |

- Left out, `build_preset` uses Full for up to three captures and Lite above that, and says so.
- Give Full to the main amp and Lite to pedals and side paths when the CPU is tight.
- In tests, five Full or seven Lite A2 captures ran cleanly at 96 frames. Lite with 2× oversampling ran 14 at 64 frames.
- Every path counts, silent ones too, unless it sleeps. See `capacity` and `performance`.
- Impulse responses have no size.

## Match original drive

A capture distorts as much as the real gear did when the signal into it is as strong as it was in the recording. Some files store that level.

- `find_gear` gives `recorded_at_dbu` for each capture, or `unknown`. Never estimate an unknown one. `match_drive_db` is how much louder or quieter the signal would become.
- `interface` is the player's interface level. With `set_by_player` false it is an assumed +12 dBu, so say that the match is a guess.
- Put `"match_drive": true` on the capture when the player wants the real amp's response. It is off by default and works only in a preset with one NAM capture.
- The guitar's trim is added on top. A trim of 0 is closest to the recording.
- An effect before the capture also changes how hard it is driven.
- `look` says for each playing capture whether it is on and what it changes.

## Oversampling

Oversampling lowers the harsh artefacts of high gain and costs CPU. `build_preset` uses 4× for one or two captures and 2× for more. The player can change it in **Rig performance**.

## Settings of a capture block

A recipe can set `size`, `match_drive` and `off`, and scenes can switch a capture on or off. These settings are live only: change them with `adjust` while the preset plays, and the player can save the result.

| Setting                | Control                                                            | Range                                         |
| ---------------------- | ------------------------------------------------------------------ | --------------------------------------------- |
| Input gain             | `inputGain`                                                        | −24 to +24 dB. More drives the model harder   |
| Output gain            | `outputGain`                                                       | −24 to +24 dB. Loudness only                  |
| Mix                    | `mix`                                                              | 0 to 100%. Useful for rooms and parallel dirt |
| Normalize              | `normalize`                                                        | Levels captures by their loudness             |
| Whole input and output | `inputLevel`, `outputLevel`                                        | −24 to +24 dB                                 |
| Tone stack             | `toneBass` `toneMid` `toneTreble`                                  | 0 to 10, with 5 in the middle                 |
| Noise gate             | `gateEnabled` `gateThreshold` `gateRelease` `gateHold` `gateRange` | Threshold in dB                               |
| Spread                 | `spreadEnabled` `spreadOffset` and more                            | Widens one chain into stereo                  |
| Pitch                  | `pitchEnabled` `pitchSemitones` `pitchMix`                         | Transposes before the model                   |

`adjust` takes the control's own 0 to 1 scale and shows the real value. For gains and levels 0.5 is 0 dB and 0.1 is 4.8 dB. For the tone stack 0.5 is 5.

## Choosing well

- **Input level decides the feel.** The same capture is cleaner with a quiet guitar and dirtier with a loud one. If a clean capture breaks up, lower the input gain before changing the amp.
- **Stack a drive capture into an edge of breakup amp** for lead. Into a high gain amp, use it to tighten: low drive, some level.
- **Do not put one full rig after another.** Two cabinets sound dull and hollow.
- **High gain needs a gate or a Filter** more than it needs more gain.
- **Two amps in parallel** sound bigger when they differ: one bright and clean, one darker and dirtier. Captures can be out of phase. If the blend sounds thin, the player can flip polarity in Oxidal.
