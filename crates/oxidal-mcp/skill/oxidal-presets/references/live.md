<!-- SPDX-FileCopyrightText: 2026 Richard Sentino -->
<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms. -->

# Playing live

What matters on stage is that nothing surprises the player. Never change, load or save anything during a performance unless they ask for it.

## What makes a gap

| Change                                            | What the player hears                                |
| ------------------------------------------------- | ---------------------------------------------------- |
| Another scene of the playing preset               | No gap. Delay and reverb ring on                     |
| Another preset that is loaded in the Gapless Bank | No gap                                               |
| A preset outside the bank                         | Silence for some seconds. The bank is set aside      |
| Loading the bank again                            | Silence while every preset loads                     |
| A saved edit with `play`                          | A short silence. The other loaded rigs are set aside |
| `adjust`, one knob                                | No gap                                               |

Say which one it will be before you do it. `look` shows whether the bank is loaded, and `app` with feature `bank` shows the presets in it.

Loading a preset from outside the bank can lift Mute. If the output was muted, read `app`, feature `tuner`, afterwards and mute again before anything else.

## Is the set ready?

1. `gig` with `check` reads the set order, missing sounds, loudness differences, bank capacity and footswitches. Tell the player only what needs doing, worst first, with preset names.
2. A set-list preset that is not in the bank has a gap on stage. Offer to add it to the bank.
3. Presets with very different loudness need `check_preset` first. Set a preset's own level with `app`, feature `preset_level`, only after that.
4. Offer a simple backup preset: one amp, one cabinet, one delay.

## Soundcheck

`gig` with `soundcheck` guides five phrases: soft clean, hard rhythm, lead, one sustained chord, then silence. Send the `step` that the player is playing. It reads headroom, noise, balance between scenes and processing load. It cannot hear the room, so the player or a friend must listen from the front.

For the room itself, use `app`, feature `room_eq`. Keep the presets as they are.

## Afterwards

`gig` with `review` reads what the device recorded: scene changes, late audio and the switches used. It samples about once a second, so quick changes can be missing. Say "the device did not record that" and do not guess. Changes that you suggest from a review are saved only when the player chooses them.

## Protect

With Protect on, the player has locked editing for a show. Scenes and loaded presets still switch. Do not ask them to turn it off to finish your work. Keep a list and offer it after the show.
