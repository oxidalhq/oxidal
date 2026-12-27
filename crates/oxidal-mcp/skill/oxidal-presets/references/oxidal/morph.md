<!-- SPDX-FileCopyrightText: 2026 Richard Sentino -->
<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms. -->
<!-- Written by scripts/preset-guide.mjs. Change the source, not this file. -->

# Morph with a footswitch

You can move between two sounds with one switch. No expression pedal is required.
Try **Freeze** if you want to find a sound somewhere between rhythm and lead.

## Try it on screen first

1. Start a mixed rig with at least two saved scenes. Choose a scene with a different path mix or smooth LV2 setting from another scene.
2. In **Edit**, open **Scenes** and press the **Morph** card. In Focus **Perform**, look beside the scene pads in **Play**.
3. Your playing scene is **Base**. Pick a **Target scene**. Try the slider and listen at 50%.
4. Set **Rise** and **Fall**. Try 1.2 seconds up and 2 seconds back. Press **Target**, then **Base**.
5. At Base, choose a footswitch mode. Keep **Screen only** to practise or select an enabled MIDI input, channel and unused message. Choose **Save Morph**.

```text
      Beef                               Lead
Base   0% |-------------------o----------| 100% Target
                             67%

          Rise 1.2 s        Fall 2.0 s
```

**Save Morph** remembers the target, timing, mode and optional MIDI assignment on this device for this exact preset version and base scene. Repeat for other scenes. A new preset version needs its own setup. **Clear settings** removes this assignment. Moving Morph leaves the underlying scene and saved preset intact. Return to Base before editing the mix or changing targets.

## One switch

| Mode      | What to send               | What happens                                                              |
| --------- | -------------------------- | ------------------------------------------------------------------------- |
| Toggle    | One PC per tap or CC press | Alternate between Target and Base. Tap during a ramp to reverse.          |
| Step      | One PC per tap or CC press | Advance by one of 2–16 equal steps. The tap after Target returns to Base. |
| Freeze    | One PC per tap or CC press | Move, hold, reverse, hold. This holds the position, not the audio.        |
| Momentary | CC press and release       | Rise while held. Fall when released.                                      |

PC means Program Change. CC means Control Change. CC values 64–127 count as down and 0–63 as up. For tap modes, configure one high value per press. A controller that alternates high and low across taps will trigger only every other tap.

```text
TOGGLE                  tap again
100%          +---------+
             /           \
  0% -------+             +---------
           tap
            | rise |     | fall |

STEP (4 intervals)
       tap     tap     tap     tap     tap
  0% ----> 25% ---> 50% ---> 75% ---> 100% ---> 0%

FREEZE
 67%            +-----------+
               /             \
 30%          /               +---------
             /
  0% -------+
            1   2           3  4
          start hold     reverse hold

MOMENTARY
100%            +---------+
               /           \
  0% ---------+             +--------
            press       release
```

Rise and Fall are full-travel times. Returning from halfway takes half the Fall time. The screen slider, fixed positions and expression input use a short smoothing ramp instead.

## Chocolate 1 with four positions

This example uses **Manual** with four dedicated scene switches and **one** four-rig bank page. It assumes page 03 sends wire programs 8–11. Check your own messages in MIDI settings before assigning them.

```text
                 A          B          C          D
             +----------+----------+----------+----------+
01   Scenes  | Scene 1  | Scene 2  | Scene 3  | Scene 4  |
02   Rigs    | Rig 1    | Rig 2    | Rig 3    | Rig 4    |
03   Morph   | Base     | 33%      | 67%      | Target   |
             +----------+----------+----------+----------+
Wire PC           8          9         10         11
```

Choose **Four positions**, select the Chocolate input and set **First program** to **8** for this example. Some controllers display those programs as 9–12. A page change alone does nothing. Each switch moves the current sound to a fixed position.

- If page 03 already selects rigs 5–8, leave it alone. Use another unassigned range of four consecutive programs.
- **Auto Scene** starts the rigs on page 01. It still uses a second tap on the selected scene to return to rig selection. Use a separate Morph switch or page.
- An assigned PC takes precedence over ordinary set list recall for the configured scene. In other rigs or scenes, the same PC can have its normal function. Check your assignments before a performance.

## MIDI Captain and other controllers

Assign one spare PC to **Freeze** or **Toggle**. For **Momentary**, use a switch that sends the same CC with 127 on press and 0 on release. A PC alone has no release message. For **Expression**, use a continuous CC from 0 to 127. Choose the actual input and channel, especially when using two controllers. Saved bindings work with the browser closed.

## What moves

- Path levels move together, including the mix between two already loaded amp paths. Check level and phase at intermediate positions.
- Continuous LV2 scene controls follow their linear or logarithmic ranges. The ramp starts from the current sound. A sleeping path may need to wake first.
- Bypass, stepped controls, native capture settings and capture selection stay at Base. A target at 100% can sound different from recalling the entire target scene.
- If both scenes differ only in switches or native settings, use scene switching instead. Recalling a different scene ends the overlay.

The diagrams are configuration examples. Test the actual MIDI messages, levels and transitions on your hardware before playing live.
