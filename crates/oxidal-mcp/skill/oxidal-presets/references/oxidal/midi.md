<!-- SPDX-FileCopyrightText: 2026 Richard Sentino -->
<!-- SPDX-License-Identifier: AGPL-3.0-only -->
<!-- Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms. -->
<!-- Written by scripts/preset-guide.mjs. Change the source, not this file. -->

# Playing Oxidal with a MIDI foot controller

If you want the same switch to call up the same rig every time, start with
**Manual**. If you want to pick a rig and play its scenes without changing
pages, try **Auto Scene**.

Quick setup · Chocolate 1 · MIDI Captain STD 10 · Two controllers · Troubleshooting

## Quick setup

1. Connect the controller to the device running Oxidal. In **Settings → MIDI**, select its input. Check which channel and messages it sends.
2. In **Library → Gapless Bank → Add presets**, choose rigs from Mine, Oxidal or TONE3000. For a first try, pick one rig with scenes and one without.
3. Save your edits. If prompted, choose **Prepare & restart audio** before playing. This briefly stops audio. Look for **Playing** on the current rig and **Ready** on the one you want to switch to.
4. Open **Settings → MIDI → Gapless Bank programs**. Choose the matching input, channel and layout. Assign the rigs, then choose **Save program layout**.
5. In Focus, tap the **Gig Mode** heading for performance tools. Open **Perform → Play** and expand **Gapless Bank**. Pick **Manual** or **Auto Scene** for that controller. Press a switch and check the playing rig and scene. The info button explains what the next press will do.

Oxidal saves the mode on the device. You can close the browser and keep playing.

> **Before a show**
> Check every rig you plan to use. A bank can hold more rigs than the device can prepare at once. Only loaded rigs can switch on the same audio stream. See preparing the bank.

## What the switches do

A **rig** is the whole signal chain. A **scene** recalls settings within that rig.
A **page** groups switches on your controller. Changing pages and changing sounds are separate actions.

| When you…                         | Manual (default)               | Auto Scene                                                       |
| --------------------------------- | ------------------------------ | ---------------------------------------------------------------- |
| Recall a rig with scenes by foot  | Rig switches still select rigs | That page's rig switches now select scenes                       |
| Recall a rig without scenes       | Keep selecting rigs            | Keep selecting rigs                                              |
| Want another rig on the same page | Press its switch               | After choosing a scene, press that scene again to return to rigs |
| Choose a rig on screen            | Switch assignments stay fixed  | The screen tap doesn't start scene selection                     |

In Auto Scene, **the first press picks the rig**. It plays its starting sound.
The next press picks a scene. Even if the rig opens on scene 1, your first
press of the scene 1 switch selects it. Press it again to return to rigs.
There's no timer.

In Auto Scene, connect the controller before choosing a prepared sound
on screen. A direct selection with scenes puts the controller on scene duty.
On a four-switch page, A to D select the first four scenes. If Oxidal has
not seen the current page yet, the first switch identifies it and selects
a scene. Change pages and press a mapped switch to return to the bank.
If a controller changes pages silently, Oxidal needs the next program
number to see the change. You can also repeat the same scene switch to
return to rig selection.

```mermaid
stateDiagram-v2
    state "Choose a rig" as Rigs
    state "Choose a scene" as Scenes
    [*] --> Rigs
    Rigs --> Rigs : Recall a rig without scenes
    Rigs --> Scenes : Recall a rig with scenes
    Scenes --> Scenes : Select a different scene
    Scenes --> Rigs : Repeat the last scene switch
    Scenes --> Rigs : Change controller page
```

On another page, the first rig press selects a rig again. If that rig has scenes,
its page takes over scene selection. Oxidal follows the MIDI messages it receives.
A page change that sends no message becomes visible to Oxidal on the next press.

## Morph without an expression pedal

Try Morph with a spare PC switch, or use four fixed positions on an unused page. You can keep your existing Manual or Auto Scene layout.

## Chocolate 1

Choose **Chocolate 1 · scenes and rigs**. The examples use the original
M-Vave Chocolate over USB in Program Change mode. Check the numbers on your
unit if you've changed its configuration.

```text
                 A          B          C          D
             +----------+----------+----------+----------+
Manual   01  | Scene 1  | Scene 2  | Scene 3  | Scene 4  |
         02  | Rig 1    | Rig 2    | Rig 3    | Rig 4    |
         03  | Rig 5    | Rig 6    | Rig 7    | Rig 8    |
             +----------+----------+----------+----------+
Auto     01  | Rig 1    | Rig 2    | Rig 3    | Rig 4    |
         02  | Rig 5    | Rig 6    | Rig 7    | Rig 8    |
             +----------+----------+----------+----------+
               A+B  previous page     C+D  next page
```

Start with one rig page. Add and assign further pages in MIDI settings as needed.
Page 01 sends MIDI programs 0–3, page 02 sends 4–7 and page 03 sends 8–11.
Keep CC 2 and 3 free for the page switches in this layout.

### Stage 32

Open **Library → Gapless Bank → Stage 32 · Chocolate 1**. Try the first four
rigs, the first twelve, or all eight pages. The list uses saved Oxidal
examples with matching local captures. Finish missing sounds in **Oxidal
sounds**. If several versions match, add the one you want in the normal
bank picker first. Adding a page leaves your existing entries in place.

The preview shows the saved NAM size and oversampling when every instance
has the same explicit settings. It recognises an example ending in **· Live**
when that version is in the bank and passes the same checks as the original.
Check Ready and the running rig before playing. Smaller audio blocks give the
device less time to process overlapping tails.

All pedals in this selection are Oxidal plugins. You still need the amp
captures and cabinet files. Older saved versions with other pedals stay in
your Library and keep their assignments until you change them.

| Page | A                          | B                    | C                   | D                  |
| ---- | -------------------------- | -------------------- | ------------------- | ------------------ |
| 1    | Beefy Blues Stack · Brutal | Velvet Hollow        | Vocal Lead          | Punch Channel      |
| 2    | Island Skank               | Brass Lamp           | Ringing Hollow      | Brit Wall          |
| 3    | Blue Hammer · Half Step    | Southern Twin Leads  | Flange And Wah Dirt | Northern Lights    |
| 4    | Tailgate Twang             | Glass House          | Wide Open           | Spring Tide        |
| 5    | Open Chord Swagger         | Throbbing Vibe Blues | Violet Fog          | Gated Fuzz Art Pop |
| 6    | Studio Rack                | Desert Highway       | Arena Voice         | Shimmer Arena      |
| 7    | Odd Meter Suite            | Bloom Chorus Crunch  | Dark Art Metal      | Clear Skies        |
| 8    | Sunday Hymn                | Open Heavens         | Parade Echo         | Wall Of Haze       |

In **Settings → MIDI → Gapless Bank programs**, choose **Chocolate 1** for
your input, then **Preview Stage 32**. Review all eight pages before saving.
Missing presets leave gaps. Saving replaces that input’s program layout.
The first press selects a rig. A–D then control its scenes. Repeat the
selected scene to get back to rigs.

**Check the tuning.** 1A and 3A lower the whole guitar one semitone.
On 1A, Glass Clean opens the rig. Use A for Glass Clean, B for Push,
C for Brutal or D for Wah Lead. The lead brings in Sustain and a fixed wah.
Move Wah Position to sweep it. Check any custom starting scenes before a song.

The 32 assignments do not prepare 32 rigs. Prepare a small group
and check the Playing and Ready badges. On a Pi 5 with a Jogg, start with
48 kHz, 128 frames and one page at a time. In short A2 Full tests each
four-rig page started in about 2–4 seconds. The first eight rigs together
took about 8 seconds. Page 7 missed deadlines at 64 frames. Check your
busiest changes at rehearsal, especially with backing tracks or long tails.

### Try a four-rig bank

| Switch | Example assignment         | Scenes                              |
| ------ | -------------------------- | ----------------------------------- |
| A      | Beefy Blues Stack · Brutal | Glass Clean, Push, Brutal, Wah Lead |
| B      | Velvet Hollow              | Warm, Tremble, Chop, Solo           |
| C      | Vocal Lead                 | Rhythm, Lead, Wah, Thick            |
| D      | Punch Channel              | Blue, Green, Red, Chug              |

**Manual** — Start on 02. Press **A** for Beefy Blues. Press **A+B** to go
to 01, then **C** for Brutal. To play Velvet Hollow, press **C+D** to return
to 02, then **B**. Check the tuning change before switching mid-song.

**Auto Scene** — Stay on 01 for the entire sequence.

| Press   | What you hear                     | What A–D select next |
| ------- | --------------------------------- | -------------------- |
| A       | Beefy Blues starts on Glass Clean | Scenes               |
| C       | Brutal                            | Scenes               |
| D       | Wah Lead                          | Scenes               |
| D again | Wah Lead keeps playing            | Rigs                 |
| B       | Velvet Hollow starts on Warm      | Scenes               |
| D       | Solo                              | Scenes               |

**Does page 03 mean rig 3?** In Auto Scene, rig 3 is **01 C**.
With three assigned rig pages, **03 A** selects rig 9. Press A again for
its first scene if it has one.

## MIDI Captain STD 10

Use **Custom · consecutive programs**. These examples assume ten switches
sending consecutive Program Changes on one channel. Verify the switch order
and messages on your unit. These are suggested layouts, not factory settings.

| Setting               | Four scenes and six rigs     | Ten rig switches |
| --------------------- | ---------------------------- | ---------------- |
| Mode                  | Manual                       | Auto Scene       |
| Scene programs        | 4                            | 0                |
| Rig programs          | 6                            | 10               |
| Rig switches per page | All rig programs on one page | 10               |
| P1–P4                 | Scenes 1–4                   | Rigs 1–4         |
| P5–P10                | Rigs 1–6                     | Rigs 5–10        |

- **Manual** works well if you switch rigs often. Press P6 for your second assigned rig, then P3 for its third scene.
- **Auto Scene** gives every switch a rig. Pick a rig with four scenes and P1–P4 now select those scenes. P5 doesn't recall another rig while you're choosing scenes. Repeat the last selected scene to get back to rigs.

For another controller, count the consecutive **rig programs** on each page.
Use that number for **Rig switches per page**. Leave out switches reserved
for other actions, such as the tuner.

## Two controllers

Oxidal supports up to four MIDI inputs. One useful pairing is to leave the
Chocolate on scene duty and use the Captain for rigs.

```text
Chocolate 1       Input 1   Manual, page 01   A-D     --> Scenes 1-4
MIDI Captain      Input 2   Manual, 0 scenes  P1-P10  --> Assigned rigs
                                                           |
                         Both control the same playing rig <+
```

- Save each layout against its own input. In Perform, **1·A** means A on input 1. **2·P5** means program 5 on input 2.
- Two Chocolates can use the same channel and program numbers if Oxidal sees separate inputs. If a MIDI merger combines them into one input, they share a layout.
- After reconnecting, press one switch on each controller and confirm the input and action before playing.

## Program Change, Control Change and Learn

| Message             | What to use it for                                    | Example                                           |
| ------------------- | ----------------------------------------------------- | ------------------------------------------------- |
| Program Change (PC) | Select an assigned rig or scene                       | P1 in Oxidal is MIDI program 0. P10 is program 9. |
| Control Change (CC) | Switch an effect, trigger an action or move a control | CC 26 opens the tuner on the default map.         |

For a switch that sends CC, open **Settings → MIDI → Guided setup**.
Press one switch at a time and check its input, channel and CC number.
For a preset switch, open **Edit preset switches → Listen for MIDI switch**
and verify **Physical MIDI input**.

| Common default CC | Action                                   |
| ----------------- | ---------------------------------------- |
| 16–23             | Scenes 1–8                               |
| 24 / 25           | Previous / next preset                   |
| 26 / 27           | Tuner / tap tempo                        |
| 28                | Temporary 3 dB boost                     |
| 48–55             | First eight effect switches in a new rig |

Device-wide assignments take priority over the same CC in a rig. Existing
maps survive updates. Check the full default CC table
before changing a binding.

## Troubleshooting

| What happened                                      | What to check                                                                                                                                    |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| A switch loaded a preset outside my bank           | Confirm the input, channel and saved bank layout. Without a layout, PC can follow the Set list. Prepare the bank again if the pads show Waiting. |
| I reordered the bank but A still loads the old rig | Assignments follow rigs. Choose **Match bank order**, review the preview for that input and save.                                                |
| The switch did nothing                             | Check **Ready**, the assigned entry and the current switch role. An empty slot or missing scene leaves the sound alone.                          |
| The numbers are one off                            | Compare the raw MIDI value with Oxidal's label. MIDI 0 appears as P1.                                                                            |
| The page display changed but Perform didn't        | Press a rig switch and check the received program. Oxidal can't change the pedal display.                                                        |
| I can't see my bank pads in landscape              | Expand **Gapless Bank**. Short screens remember their own open or closed setting to make room for footswitches.                                  |
