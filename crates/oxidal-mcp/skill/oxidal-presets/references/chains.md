<!-- SPDX-FileCopyrightText: 2026 Richard Sentino -->
<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms. -->

# Chains and scenes, simple to complex

A recipe is `before` → `paths` side by side → `after`. Inside any chain a block can itself be parallel. Replace the gear IDs with ones from `find_gear`.

## The parts

```json
{ "gear": "79454:688261", "key": "drive", "size": "lite", "off": true }
{ "effect": "urn:oxidal:plugin:echo#stereo", "key": "echo", "set": { "mode": "Tape", "mix": 20 } }
{ "parallel": { "dry": [], "wet": { "blocks": [{ "effect": "…" }], "level": 0.5, "pan": -0.3 } }, "key": "sides" }
```

| In a scene | Changes                                                                   |
| ---------- | ------------------------------------------------------------------------- |
| `mix`      | The level of each main path. Paths left out are silent                    |
| `blend`    | The levels inside a parallel block, by its key. Paths left out are silent |
| `set`      | Knobs of an effect, by its key                                            |
| `off`      | Keys of blocks that are off. Any other block named in some scene is on    |
| `level_db` | Louder or quieter than the other scenes, after the amp                    |

### Level controls

A `parallel` block with one lane and no blocks in it is a level control at that point in the chain:

```json
{
  "parallel": { "level": { "blocks": [], "level": 0.75 } },
  "key": "Rhythm-feed"
}
```

Its level goes from 0 to 4, where 1 changes nothing. A scene changes it with `"blend": { "Rhythm-feed": { "level": 0.6 } }`. Before an amp capture it changes how hard the amp is driven, and so the tone. After the amp it only changes the loudness.

Oxidal's own presets open with them: `<path>-feed` at the start of a path, and `output-level` at the end, which makes the scenes equally loud. Leave both as they are unless the player asks for another gain. For a louder scene use `level_db`.

## Which way to change a sound between scenes

| Need                                      | Use                                                                                                          |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Same amp, pedals on and off               | One straight chain and `off`. Least CPU, like a pedalboard                                                   |
| A different amp or a very different sound | `paths` and `mix`. Echo and reverb in the old path fade out with it, so put them in `after` to let them ring |
| A little more delay, faster tremolo       | `set`. Smooth knobs glide                                                                                    |
| Change an effect's mode                   | `set`. Oxidal's Echo, Motion, Bloom and Moment fade between modes by themselves. Another effect may click    |
| Blend two amps by scene                   | `mix` with both, or a `parallel` block and `blend`                                                           |
| Echo or reverb in some scenes only        | `set` with `mix` 0, not `off`. The ringing then fades by itself                                              |

Two rules keep scene changes clean:

- **Switch loud amps after they play, not before.** A path's `mix` does this. A high gain amp is nearly as loud with half the input, so two of them that fade in front sound together and jump by up to 6 dB for a moment.
- **Put a gate early:** after hum removal, and before any compressor or drive. Behind them the hiss is louder and changes with your playing, so the gate closes late or cuts notes. Set it with the softest playing, on the scene with the most gain.

## Pedalboard: one chain, blocks on and off

```json
{
  "name": "Small Board",
  "before": [{ "gear": "PEDAL", "key": "drive" }],
  "after": [
    { "gear": "AMP-CAB" },
    { "effect": "urn:oxidal:plugin:echo#stereo", "key": "echo" }
  ],
  "scenes": [
    { "name": "Clean", "off": ["drive", "echo"] },
    { "name": "Drive", "off": ["echo"] },
    { "name": "Lead", "off": [], "level_db": 2 }
  ]
}
```

When a scene uses `off`, list every block that is off in it. `"off": []` turns all of them on.

## The door opens: a distant intro, then the full sound

Outside a bar you hear the same band through the wall. When the door opens, it is all there. Use **one** rig and change what stands in front of it, so the scene change sounds like a movement.

- **Same amp in both scenes.** Put a Filter with the key `door` after the cabinet.
- **Outside:** `high_cut` 400 to 700 at 24 dB per octave (a wall keeps the lows), a lot of small room, `level_db` −8 to −12, and if wanted a slow phaser and a little bit-crushing.
- **Inside:** `high_cut` 9000 or more, almost no room, the phaser and bit-crusher off, `level_db` 0.
- **`fade_ms` 700 to 1000** sweeps the filter and level, which is the door swinging.

## An old radio, then the full sound

A small speaker has no lows and no highs. Filter with `low_cut` 400 to 600 and `high_cut` 2200 to 3000 at 24 dB per octave, some saturation, and a dry, close sound. Here the radio may have its own small amp in a second path, and the change can be sudden.

## Two amps, left and right

```json
"paths": { "main": [{ "parallel": {
  "left": { "blocks": [{ "gear": "BRIGHT AMP-CAB" }], "pan": -0.8 },
  "right": { "blocks": [{ "gear": "DARK AMP-CAB" }], "pan": 0.8 } }, "key": "amps" }] }
```

Scenes can then `blend` `amps`, for example the left one alone in the verse.

## Two amps that get thin together

Two captures of similar gear can be mirror images. Then they cancel, and both together sound thinner or quieter than one alone. This matters most when both sit in the middle.

1. Use `listen` on a scene with each amp alone and on one with both. Both together should be louder than either.
2. If both together are quieter, give one path `"flip": true` and listen again.
3. In the Rig, **Align paths** finds the flip and the small delay by itself. It writes the delay as `delay_ms` on the path that arrives first.

```json
"paths": {
  "jangle": { "blocks": [{ "gear": "FIRST AMP-CAB" }], "delay_ms": 0.15 },
  "body": { "blocks": [{ "gear": "SECOND AMP-CAB" }], "flip": true } }
```

## Wet, dry, wet

The dry amp stays in the middle and clear. Effects play beside it.

```json
"after": [{ "gear": "AMP-CAB" }, { "parallel": {
  "dry": [],
  "left": { "blocks": [{ "effect": "urn:oxidal:plugin:echo#stereo", "set": { "time": 380, "mix": 100 } }], "level": 0.35, "pan": -1 },
  "right": { "blocks": [{ "effect": "urn:oxidal:plugin:bloom#stereo", "set": { "mix": 100 } }], "level": 0.35, "pan": 1 } }, "key": "sides" }]
```

Set the effect's own `mix` to 100 in a wet path, or the dry sound is added twice.

## Bass split

Clean lows and driven highs: one path with a Filter `high_cut` 250, the other with `low_cut` 250, a drive and its amp, then join before the cabinet.

## Pad under a clean part

Put Hold or a long Cloud reverb in its own path, silent in most scenes. Blend it in at 0.3 for the quiet section.

## Change a chain step by step

`edit_preset` takes changes in JSON Patch form. They apply in order, and positions count from 0.

| To                         | Change                                                                              |
| -------------------------- | ----------------------------------------------------------------------------------- |
| Add a block at the end     | `{"op":"add","path":"/after/-","value":{…}}`                                        |
| Insert before the second   | `{"op":"add","path":"/after/1","value":{…}}`                                        |
| Move a block               | `{"op":"move","from":"/after/2","path":"/before/0"}`                                |
| Swap a capture             | `{"op":"replace","path":"/after/0/gear","value":"104093:858617"}`                   |
| Turn one knob in one scene | `{"op":"add","path":"/scenes/3/set/echo/mix","value":25}`                           |
| Add a path                 | `{"op":"add","path":"/paths/solo","value":[…]}`, then give a scene a `mix` with it  |
| Make a block parallel      | `replace` it with a `parallel` block that has the old block in one lane             |
| Go back to one path        | `move` the blocks out, then `remove` the path and its name from every scene's `mix` |
| Add a scene                | `{"op":"add","path":"/scenes/-","value":{"name":"Outro","mix":{"clean":1}}}`        |
| Reorder scenes             | `{"op":"move","from":"/scenes/3","path":"/scenes/1"}`                               |

Read the recipe with `read_preset` first, so the positions are right. `add` on an existing knob replaces it. If a scene has no `set` yet, add the whole `set`. Send the newest revision: a change to an older one is refused, because it would drop what was saved since. To go back to an older version, call `edit_preset` with it and no changes.
