# Using the browser interface

Oxidal's interface runs in a browser on your phone, tablet, laptop or e-paper
reader. The sound is made on the device, so closing the page never stops it.

| Screen       | What it is for                                                         |
| ------------ | ---------------------------------------------------------------------- |
| **Rig**      | Build and adjust the signal chain you are playing.                     |
| **Perform**  | Large pads for scenes, presets and switches while you play.            |
| **Library**  | Find, import and organise sounds, captures and media.                  |
| **Levels**   | Input and output levels, processing load, and what to fix first.       |
| **Settings** | Audio, network, MIDI, display, accounts, effect packs and maintenance. |

The Rig has two layouts. **Focus** is the default. **Classic** is the earlier
layout and is still available.

| To change layout      | Do this                                                                |
| --------------------- | ---------------------------------------------------------------------- |
| From anywhere         | **Settings → Display → Mixed rig layout**                              |
| From Focus to Classic | **Rig options → Use Classic layout**                                   |
| From Classic to Focus | Expand the preset bar, then **More preset actions → Use Focus layout** |

Your browser remembers the choice. Changing layout does not load a preset or
restart audio.

### Rig preferences

Open the gear marked **Ask** on the bottom bar, or **Tools → Rig preferences** on a smaller Focus screen. The browser remembers both settings.

- **Ask** keeps the normal confirmation when opening another preset would discard edits. **Auto-discard** skips that confirmation when switching presets, including unsaved working copies. Selecting it does not change the playing rig. Choose **Ask** again before editing sounds you want to keep. Creating an empty preset and manually discarding changes still require confirmation.
- **[Rig spillover](mixed-engine.md#spillover-and-scene-blend)** sets whether echoes and reverb continue when leaving this rig for another prepared rig. For transitions within the rig, use **⋯ → Scene change → Blend** in the scene row.
- **Rig telemetry** groups input, DSP, CPU, temperature, RAM, load and MIDI on the left. Output, [Rig level](audio.md#even-out), scene trim, clips and xruns appear on the right. Hover or use keyboard focus for a short explanation. Tap a reading for details. Escape closes the popover.
- **Side labels** scales the readings beside both meters, including DSP and CPU. Default, Medium, Large and XL request 100%, 125%, 150% and 175%. Custom ranges from 100% to 200%. The labels scale down to fit the height of the chain. Phones keep the compact meter layout.

## Focus layout

![Focus layout with two parallel amp paths and an open effect editor](assets/screenshots/focus-map.png)

```mermaid
flowchart LR
    Title[Preset name] -->|opens| Lib[Library beside the rig]
    Canvas[Canvas: Map or Tree] -->|select a block| Editor[Block controls]
    Editor -->|Pin| Pinned[Controls that stay open]
    Tools[Tools] --> Docks[Docks: Player, chord sheet, Set list, Tuner]
    Perform[Perform] -->|Edit| Canvas
```

The version, author and licence sit beside the Oxidal logo on a computer, a
tablet and an open folding phone. A long preset name takes that room when it
needs it. On a phone they are one plain line under the controls.
**Settings → About** always has them, with links.

### Move around the canvas

| To                         | Do this                                                                 |
| -------------------------- | ----------------------------------------------------------------------- |
| Zoom                       | Scroll over the part you want, or pinch on a touch screen.              |
| Pan                        | Drag the background.                                                    |
| See the whole chain        | **Fit rig**                                                             |
| Switch drawing             | **Map** or **Tree**. The zoom level is kept.                            |
| Show pictures on blocks    | The picture button beside **Map** and **Tree**, or **Rig preferences**. |
| Undo your own arrangement  | **Tidy** resets the positions you dragged.                              |
| See input or output levels | Select **IN** or **OUT** for channel peaks in dBFS.                     |

- The input panel includes the guitar picker when you have more than one
  guitar. The output panel includes the master level.
- Map and Tree draw the same cards, lines, add buttons and ends. They differ only
  in how they lay out the chain.
- On a phone, Tree runs down the screen and shows the paths of a split side by side.
- On an upright phone, one card at the top holds the preset, its scene, Undo,
  Save and the preset menu. An open panel leaves only the preset. There the
  picture switch is in **Rig preferences**.
- While audio runs, dashes move along the lines the sound takes. Nothing moves
  on e-paper or when your device asks for reduced motion.

### Arrange blocks

| To                                     | Do this                                                                         |
| -------------------------------------- | ------------------------------------------------------------------------------- |
| Tidy the picture                       | Drag a card on the map. This changes the drawing, not the sound.                |
| Change the signal order                | Drag the six-dot grip and drop on a highlighted connection.                     |
| Cancel a move                          | Press Escape.                                                                   |
| Move it with buttons, or mix its paths | Select the block and press **Routing**. The rig stays in view above.            |
| Add a block or a path                  | Press **+** on a line: **Add a block here** or **Branch a parallel path here**. |
| Start an empty rig                     | Open the preset picker and choose **New empty preset**.                         |

A preview follows the pointer while you drag the grip. The original block and
its wires stay in place until you drop.

### Edit a block

Select a capture or effect to open its controls.

On the Rig canvas, a pedal can show up to two live settings. Settings that differ
between scenes appear first. An underline in the active scene’s colour marks
each value that changes.

For example, switch from Clean to Lead on a shared delay. If **Time** changes
from 375 ms to 610 ms and **Feedback** stays at 42%, only the time value is underlined.
Hover over a reading for its full label and value. Zoom in if the overview hides the readings.

| Control          | What it does                                                                                                                               |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Knobs            | Drag up or down, or slide a finger, to change a main setting. Double-tap to go back to the saved value. Double-tap the number to type one. |
| **All controls** | Opens the full editor.                                                                                                                     |
| **Fold**         | Shrinks the panel and keeps the block selected.                                                                                            |
| **Pin**          | Keeps this block's controls open while you select another block.                                                                           |
| Close            | Closes the controls and clears the selection.                                                                                              |

- On a larger screen you can drag the panel by its handle or dock it on the
  right.
- **Rig options → Group pinned controls** puts pinned panels in one panel with
  numbered tabs. Narrow screens do this automatically.
- Pin **Scenes** to have them open with every preset you load. This device
  remembers it.
- Closing a pinned panel removes its pin. Pins on blocks clear when you load a
  different rig.

### What a block shows

Every block on the Rig uses the same layout, whoever made it.

| Place     | What it shows                                                                                    |
| --------- | ------------------------------------------------------------------------------------------------ |
| Top left  | Its icon and who it comes from: the TONE3000 logo, the ø for Oxidal's own effects, or **LV2**.   |
| Top right | What it is, such as Full rig, Amp, Cab, Pedal, Delay or Reverb. A block that is off says Bypass. |
| Middle    | Its name, with the NAM size or the maker below when there is room.                               |
| Bottom    | Its main settings. A capture shows its input gain, output gain and mix.                          |
| Label     | **Original drive** below a capture while **Match original drive** is on and has a level to use.  |

- Choose the **Block style** beside **Tree** or **Map**, or in
  **Tools → Rig preferences** and **Settings → Display**. This device remembers it.
  **Plain** is the layout above.
- **Pictures** fills each block with its picture instead. A capture
  uses its photo. One without a photo, such as a NAM file from outside TONE3000,
  shows plain gear of its kind. Each of Oxidal's own effects has its own pedal, and other
  plug-ins share a bare metal LV2 pedal with the effect's symbol. Select a block to
  see its settings.
- **Gear** draws each block as what it is: an amp head, a cabinet, an amp with its
  cabinet, a pedal, studio gear, a room or an experiment. A capture wears its
  TONE3000 photo, Oxidal's own effects are oxidised metal, and other plug-ins are
  brushed metal marked LV2. On an e-paper display all of them are drawn in ink. The
  whole name is below the block. Its knobs are Oxidal's own controls for that block,
  such as a capture's input gain, output gain and mix, not the original amp's, and
  they move with the sound. Select a block for
  the values in its panel. A block that is off
  is grey and says Bypass.
- While a scene plays, the cables that carry its sound take the scene's colour, from
  IN to OUT. Paths the scene leaves silent are faded. On an e-paper display
  their cables are dotted instead. Map and Tree show the same.
- The settings panel has the picture, maker, name, type and licence on the left
  and the knobs on the right. An effect also says what it does: Oxidal's
  own summary for Oxidal effects, or the maker's own words for other plug-ins.
  Point at a shortened description, or tap
  it, to read all of it. A plug-in without a description shows none. Echo, Bloom, Motion and Fuzz also have a **Graph**
  button, and this device remembers your choice.

### TONE3000 blocks

- **Model** names the model a TONE3000 block plays. Select it to list every model in the tone; the list opens over the panel. **NAM size** is below the knobs, with **Normalize**.
- A TONE3000 block shows its picture, capture, model, creator, licence and
  links when the device has them.
- If its photo did not download, choose **Get photo** in the block's settings.
  The device needs the internet and a TONE3000 sign-in. Other photos that are
  missing try again at the same time.
- **Lite** and **Full** appear only when the block has a size setting. Changing
  size briefly restarts audio.
- **Match original drive** drives a capture as hard as when it was captured, so
  it breaks up as the real gear did. It is off until you turn it on, and only
  works in a preset with one capture. The line below it says how many dB it
  adds or takes away, and why when it cannot work. See
  [Match original drive](audio.md#match-original-drive).
- To blend several presets, drop two or more `.t3kpreset` files onto an empty
  canvas, or onto a connection's **+**. Choose **Import presets**, then
  **Add parallel paths**. Two paths start at 50% each; more paths share the
  level equally.
- **Undo** removes the group of paths together and keeps the files in Library.
- A preset with no model data inside it is kept in Library but cannot play. Load
  the missing captures in the TONE3000 plugin and export the preset with its
  models included.

Each path uses processing time, and adding paths can interrupt audio for a
moment.

### Scenes, saving and history

- **Compare settings** — Open **Scenes → Compare scenes** on a rig with two or more scenes. Pick a pair to see which path gains, effect controls and bypass settings differ. The playing scene stays selected. The comparison uses the loaded scene definitions and excludes pending edits.
- **Compare playback** — In Focus, click the health dot beside Mute and choose [Rig health](monitoring.md#rig-health-in-focus). On phones, find the dot under **Preset actions (…)**. Check the recorded output peaks, DSP load and xruns for scenes you played.

| What you see              | Meaning                                                       |
| ------------------------- | ------------------------------------------------------------- |
| **Scene ·** and a name    | The scene that is playing. Press it to switch or edit scenes. |
| **Unsaved** by the preset | Something in the preset has changed.                          |
| **Unsaved** on a block    | That block has changes.                                       |
| History arrows            | Step back and forward through rig edits.                      |
| **Review & undo**         | Compare control changes and undo them one at a time.          |
| **Preset changes**        | The same list, when rig history is also available.            |
| **Save preset**           | Saves the whole preset.                                       |

**Rig options** holds changes, split levels and **Use Classic layout**.

### While a preset loads

| Message                                 | Meaning                                                                         |
| --------------------------------------- | ------------------------------------------------------------------------------- |
| **Waiting for the audio engine**        | The device has not confirmed the switch yet.                                    |
| **Audio running · Loading signal path** | The sound is playing and the drawing is still loading.                          |
| **Retry signal path**                   | The drawing failed to load. This fetches it again without reloading the preset. |

### Switching or removing a block

With a mouse, point at a block in Focus to see On/Off, the move handle and
**Delete** above it. A block of a TONE3000 preset has only On/Off there. After a
delete, **Undo** puts the block back. On a touch screen, use the block's panel.

Select a block and press **Delete** or **Backspace** to remove it, without the
confirmation the Remove button asks for. A notice says which block went and
offers **Undo** for ten seconds. The key does nothing while you type in a
field, while a dialog is open, while a change is being applied, or while
Protect is on.

### While the Rig applies a change

After about a third of a second, the pointer over the Rig changes to the
progress pointer while a change is applied or a preset is starting. Clicks
still work. Touch screens and e-paper have no pointer: the bar says "Applying
the change…", and screen readers hear that the Rig is busy.

### The chain before the engine reports it

A TONE3000 preset's blocks are drawn from its saved file, so the chain is there
while audio is stopped, failed or still starting. While audio starts, those
blocks carry the **Loading** tag. When the engine reports the chain, its blocks
take the same places without the chain moving.

### Tags on a block

A block of a TONE3000 preset shows a small tag on its top edge while its model
loads (**Loading**) or when the model could not be loaded (**Failed**). Hover a
failed block for the reason. The usual fix is to open the preset in Library and
get its captures from TONE3000, then play it again.

### Adding several presets to an empty rig

Choose or drop two or more `.t3kpreset` files on an empty rig. After import, choose how they play.

| Mode               | What you hear                                             | Processing load                                                                                                                 |
| ------------------ | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| **Parallel paths** | All presets together at equal levels.                     | Every path runs.                                                                                                                |
| **Scenes**         | One preset at a time. Each scene takes the preset’s name. | Silent paths keep running until you [prepare sleeping branches](capacity.md#scenes-with-sleeping-branches) in the scene editor. |

If the active blocks exceed the guide for your buffer size, Oxidal shows a warning. You can still add the presets.

### While audio is stopped

The preset stays open, even after an audio fault. If a heavy rig stopped playback, check the recovery panel for its processing load.

| To                                                              | Do this                                                                                    |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Change the chain                                                | Add, remove, move, replace or split blocks. Oxidal keeps a draft unless **Protect** is on. |
| Edit a TONE3000 preset’s internal blocks and settings           | Open **Library → Edit without playing**.                                                   |
| Hear the draft                                                  | Choose **Resume audio** or **Retry audio**.                                                |
| Adjust block settings, power switches or path levels in the rig | Start audio first.                                                                         |
| Keep the draft                                                  | Choose **Save**.                                                                           |

### Library, tools and docks

| To                              | Do this                                                                      |
| ------------------------------- | ---------------------------------------------------------------------------- |
| Open the Library                | Press the **Oxidal** wordmark.                                               |
| Open the Library beside the rig | Select the preset name. **Show details** switches to the full view.          |
| Find a tool                     | **Tools**: player, Soundcheck, guitars, MIDI and effects.                    |
| Open settings and the tuner     | The gear menu: **Search**, **Settings**, **Guitars**, **Levels**, **Tuner**. |
| Close a sheet                   | Escape, Close, or select the canvas.                                         |

On a desktop or tablet, tools open in docks at the left, right or bottom. Each
dock has a menu to move it and a button to minimise it. On a phone, one sheet
is open at a time.

| Dock setting      | Behaviour                                                                                       |
| ----------------- | ----------------------------------------------------------------------------------------------- |
| **Dim when idle** | The default. The frame of a dock left alone for 8 seconds fades. Move near it to bring it back. |
| **Keep open**     | Never dims.                                                                                     |
| **Auto-hide**     | Folds to its icons until the pointer rests on them.                                             |

- Drag the inner edge of a side dock to resize it, or focus the grip and use
  the arrow keys.
- **Open full player** expands the Player in its dock. **Compact player** brings
  back the smaller one. Moving or minimising the Player keeps the track cued.
- Docks never dim on e-paper. Focus and Classic remember separate dock layouts.

## Canvas notes

A note is a reminder, a riff, lyrics or chords placed on the Focus map. Notes
never change the sound.

| To               | Do this                                                              |
| ---------------- | -------------------------------------------------------------------- |
| Add a note       | Right-click empty canvas, or press and hold, then **Add note here**. |
| Edit             | Press the note's text.                                               |
| Format           | **B**, **I**, **U**, **S**, or ⌘B, ⌘I, ⌘U and ⌘⇧X.                   |
| Move or resize   | Drag the grip, or drag the corner.                                   |
| Change its look  | The note's menu: colour and **Fixed-width text, for chords**.        |
| Show it on stage | **Show on Perform**                                                  |
| Delete           | **Remove note**                                                      |

- Notes save a moment after you stop typing. They do not mark the preset as
  unsaved.
- Notes follow a preset through renames and new versions. **Save a copy**
  starts with no notes.
- Factory sounds can have notes. Library backups include them.
- Limits: 20,000 characters a note, 100 notes and 256 KB of note text a preset.
- Notes are read-only while Protect is on.

## Gig Mode

In Rig, select a scene and open **Scenes → Scene note**. Edit
the playing instruction and tap **Save note**. Both Gig Mode layouts show
the note below the scene name. Each scene can have one line of up to 80
characters. All versions of the preset on this device share the note.
Saving a note leaves the sound and the preset version unchanged.

Open the same editor and choose **Restore factory cue** to use the built-in
instruction again. For a scene without a built-in cue, **Remove note** clears
the line.

On a running Focus rig, tap **Gig Mode** (the lightning symbol on phones).
**Rig** returns to the editor. The **Gig Mode** heading opens the other
performance controls, including switch layouts and MIDI setup. Tap **Gig Mode**
there to return. The browser requests a screen wake lock while this view is open
when the device supports it.

- **Essentials** shows the playing sound, scene, available factory cue, active guitar and controller status. The slot number and scene letter are independent.
- **Full** adds the live input and output meters, processing load, late blocks, XRUNs, sample rate, buffer and temperature.
- **Set list** plays any song in it. One outside the Gapless Bank says **Sound stops while it loads**, and takes the bank out of memory. Unsaved changes stop it from loading.
- Tap the preset name to search ready Library sounds, browser favourites or the set list. An unprepared song says **Not loaded**. **Gapless Bank** groups the saved order into pages of four. Browsing pages leaves the current sound playing.
- **Full screen**, beside the sun, hides the browser's address bar. It is also inside the sun's panel, which is where a phone has it in the Rig. It does not keep the screen awake; the sun does. Where the browser has no full screen, the panel explains how to add Oxidal to the Home Screen instead.
- **Sound** opens the master level in 1 dB steps, **Mute** and **Venue EQ**. They apply to every preset and are not saved in presets. Closing Venue EQ returns to Gig Mode, and asks first when an edit is not saved. While the output is muted, a bar across the screen says so, with **Unmute** beside it.
- **Tuner** opens the shared tuner. A lost connection marks the last known sound and blocks recalls until the connection recovers.

## Perform

**Perform** replaces the editor with pads for playing. **Edit** returns to the
rig at the same scene, with your pins in place.

![Perform view with pads for song sections and effect switches](assets/screenshots/perform.png)

- Choose **Four switches** or **Ten switches** for the on-screen board.
- **Edit preset switches** sets what a tap or a hold does for this preset:
  **Tap tempo** with a note division (press it twice), or a Bloom Freeze or Echo Hold control.
- A Freeze can toggle, or stay on only while you hold.
- To pair a foot controller, choose **Listen for MIDI switch**, press the
  switch, then check its port, channel and CC under **Physical MIDI input**.
- **Profile default** restores a switch's original action and removes its MIDI
  input.
- If a controller disconnects while a switch is held, use
  **Release held switches**.
- Turn Protect off to edit a layout. If someone else saved first,
  **Reload saved layout** shows the current one.

### Scenes and ready presets

Scene pads change the routing inside the playing preset. **Update scene** keeps
the current routing in that scene. **Save** saves the whole preset.

A knob you turn belongs to the scene that is playing. The other scenes keep
their own value, and your change comes back with its scene until you save it.
The same goes for switching a block on or off. Press the playing scene again to
go back to its saved values.

**Changes** above the knobs says what a turn will do:

- **This scene** is the choice each time you open the Rig.
- **All scenes** gives every scene the same value.

Some changes always reach every scene:

- a move from a MIDI or expression pedal, so a wah or volume pedal does not
  jump when the scene changes. A knob that the scenes already hold separately
  stays separate;
- an amp's own controls, such as its gain and tone. A scene can hold a
  capture's **Input gain**, **Output gain** and **Mix**;
- knobs beyond the 32 that a preset's scenes can hold together;
- moving or deleting a block.

The panel names the knobs that cannot differ between scenes.

In Focus, **Scenes** lists every scene, then what you can do with them:

- [**Morph**](morph.md) blends smoothly from this scene into another.
- **Edit scene blocks** shows every block against every scene. Choose which
  ones play in each.
- **Assign a stomp switch** turns several blocks on and off with one press.

**Gapless Bank** sits below them and holds your other loaded rigs.

With Auto Scene, one footswitch picks a scene and then returns to rigs. The Rig
says what the next press does, such as **Press C again for rigs**: beside the
output meter on a wide screen, and under the level readings on a phone. A phone
also says **MIDI not connected** there. Tap it to open the MIDI settings.

Other loaded presets are shown with their state:

| State          | Meaning                                       |
| -------------- | --------------------------------------------- |
| **Playing**    | You can hear it.                              |
| **Processing** | It is still rendering a transition or a tail. |
| **Sleeping**   | Loaded, and using no processing time.         |

For [gapless preset switching](library.md#gapless-preset-switching), open
**Library → Gapless Bank** before a show. Save any edits,
prepare your selection and check for **Ready** beside each rig. Recalling
an unloaded preset can restart audio.

### Gapless Bank programs

In **Settings → MIDI**, select a controller input and open **Gapless Bank
programs**. Choose the input and channel that match your controller. Assign
saved bank entries to the programs you use. Leave the profile off to keep
normal set-list navigation. Resolve conflicting preset Program mappings
before turning it on.

For the original M-Vave Chocolate in the tested USB bank configuration,
**Manual** uses these pages and zero-based Program Change numbers by default.

| Display | A through D                                          | Page change                         |
| ------- | ---------------------------------------------------- | ----------------------------------- |
| 01      | Programs 0–3 select scenes 1–4 of the playing rig.   | Press C+D together for 02.          |
| 02      | Programs 4–7 select your four assigned bank entries. | Press A+B together to return to 01. |

**Auto Scene** starts with rigs 1–4 on page 01 and 5–8 on page 02 if assigned.

1. Use the pedal to select a rig with scenes.
2. Press a switch on the same page to choose a scene.
3. Press the last selected scene again to return to rig selection.

The controller stays on its selected page. Perform infers that page from the latest program it received. Unassigned programs and unavailable destinations leave the sound unchanged.

Check your firmware and mode against the [worked example](library.md#playing-a-mixed-bank-with-chocolate-1). Keep CC 2 and 3 free for page changes.

Use a custom layout for other program ranges. Set **Rig switches per page**
to the number of consecutive rig programs your controller sends per page.
The first switch on each rig page selects scene 1 while Auto Scene is active.
Dedicated scene programs keep their own assignments. Oxidal responds to
the programs received and cannot change the controller's display.

## Protect

Protect guards against accidental edits during a show. It applies to the whole
device and stays on after a restart.

| Blocked while Protect is on              | Still available                                     |
| ---------------------------------------- | --------------------------------------------------- |
| Control and chain edits from any browser | Scenes and path switches                            |
| The same edits from MIDI                 | Effect on and off switches that support it          |
| Editing notes and switch layouts         | Switching between prepared presets, mute, the tuner |

A scene or preset brings its own saved level with it. A level you set by hand
stays blocked.

Wait for a preset to finish loading before you change Protect. If the audio
engine cannot confirm the setting, audio stops with an error. It never keeps
running unprotected.

## MIDI

For switch diagrams and worked examples, see [Playing Oxidal with a MIDI foot controller](midi.md).

Open **Settings → MIDI** to review or learn assignments.
**Settings → MIDI → Guided setup** walks through a controller switch by switch.

| Default CC | Action                                                  |
| ---------- | ------------------------------------------------------- |
| 7          | Master output                                           |
| 16 to 23   | Scenes 1 to 8                                           |
| 24, 25     | Previous and next preset                                |
| 26         | Tuner                                                   |
| 27         | Tap tempo                                               |
| 28         | Temporary 3 dB boost                                    |
| 29         | Protect                                                 |
| 48 to 55   | The first eight effect on and off switches in a new rig |
| 56 to 63   | The first eight named scene paths in a new rig          |
| 80 to 85   | Backing-track playback                                  |
| 86         | Chord-sheet scrolling, or next page on e-paper          |
| 87         | Chord-sheet scrolling speed                             |
| 88         | Metronome on and off                                    |
| 89         | Count in, then play the cued backing track              |
| 90, 91     | Tempo up and down by 1 BPM                              |

- **Reset to default MIDI controls** shows the current and proposed assignments
  and any conflicts before it applies.
- A device-wide assignment takes priority over the same CC inside a rig.
- Software updates keep your existing assignments. CC 88 to 91 are assigned
  only in a new MIDI map; learn them in an existing one.
- For an expression pedal, assign CC 11 to a continuous control, set the heel
  and toe positions and choose a response curve.

See [backing tracks and tempo](media.md).

## Create and edit presets

- **Library → New preset** combines saved TONE3000 tones with installed LV2
  effects. A compatible tone can be split into amp and cabinet stages with
  effects between them. See
  [mixed rigs](mixed-engine.md#separate-ampcab-authoring).
- **New preset → Create preset** saves an empty preset or a copy in **Mine**
  without touching the sound you are playing. Choose **Keep in Library** to
  carry on playing.
- **Play to edit…** warns you before it replaces the playing sound. Save your
  work first, or confirm **Replace sound and play**.
- Control edits to a playing sound are heard at once and can be undone.
- Changing the routing, or adding effects around a TONE3000 preset, creates an
  unsaved working copy. Save it to keep it in **Mine**.
- Adding, moving and splitting blocks restarts audio briefly. **Remove** asks
  before it deletes a block and its settings.
- Undo and redo: Cmd/Ctrl+Z, Shift+Cmd/Ctrl+Z or Ctrl+Y while the Rig has
  focus. MIDI assignments removed with a block stay removed when you undo.

In Library, **Newest** sorts by when a preset first joined the device. Renaming
or saving a new version keeps that date.

## Display

**Settings → Display** offers Default, Night, Sunlight and E-paper modes, plus
**Enter fullscreen** and **Keep screen awake**.

Tap the sun in Rig or Gig Mode to change **Keep screen awake**. Settings
shows the same choice, and is where to find it when a very narrow screen has no
room for the sun in the classic Rig. The preference belongs to this browser.

- **Auto** is the default. It keeps the screen awake in Gig Mode only.
- **Always on** requests an awake screen wherever Oxidal is visible. This
  preserves the old setting if you had turned it on.
- **System default** leaves the screen timeout to your device, even in Gig Mode.

A filled sun means the browser is keeping the screen awake. An outline means
the screen can sleep. If a warning appears, tap it to check the reason and retry.
Use a supported browser over trusted HTTPS. Switching tabs or locking the phone
can release the request. Oxidal asks again when the page becomes visible.

## Classic layout

Classic keeps the chain in a panel with a floating bar at the top.

| Part            | What it holds                                                                                                                                                                                                                                                                                           |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Wordmark        | Press it to go to the Rig.                                                                                                                                                                                                                                                                              |
| Top bar         | **☰** (tools, display mode, Protect, restart and shut down, About), the page name and **Mute**. On the Rig it also holds the playing preset, **‹ ›** and **Perform**.                                                                                                                                  |
| Chain bar       | Map or Tree, zoom and fit, **+ Add**, **Changes**, **Save** and **Hide**.                                                                                                                                                                                                                               |
| Edge lanes      | Input and output meters with readings beside them. The left side covers the guitar, rig, bank, MIDI controller and device. The right side covers the output, scenes and audio engine. **Rig** counts what is loaded, such as **4 NAM · 3 FX**, and warns when the rig is heavier than the device guide. |
| Scene row **⋯** | Edit scenes, Scene settings and Scene change.                                                                                                                                                                                                                                                           |

- While you play, the top bar folds into a small bubble after a few seconds.
  **Settings → Display → Keep the menu open while playing** stops that.
- **Status at the top** chooses between a light only when something needs
  attention (Simple) and a light with its word at all times (Detailed).
- **Changes** opens the preset's edit history and its discard action.
  **Changes → Discard all changes…** returns to the saved preset.
- **Save a copy…** is in **More**.
- Tools open from **☰** into docks, as in Focus. On a phone they share one
  bottom sheet, and a cued track shows a mini player above the bottom tabs.

## If something goes wrong

- **The phone slept or lost Wi-Fi.** The page connects again by itself and shows
  what is playing now. Taps made while it was away are not sent later.
- **A screen fails to load.** Choose **Reload interface**. The sound keeps
  playing.
- **You leave an unsaved Venue EQ edit.** **Keep editing** returns to it.
  **Revert and leave** restores the saved EQ.
