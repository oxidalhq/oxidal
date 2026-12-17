# Using the browser interface

- **Rig** shows the active signal chain. Tap a parameter value to adjust it. **Done**
  keeps the edit, **Cancel** restores the preview, and saving writes the result to
  the library.
- **Perform** puts scenes and playing controls within easy reach.
- **Library** is where you browse, import and edit presets and captures.
- **Levels** shows levels and processing health: what to fix first, then its readings as tabs (a tab with something to look at carries a light), then the output controls; Diagnostics has Live, History, Control changes and About tabs.
- **Settings** covers audio, Wi-Fi, MIDI, display, accounts, effect packs and
  maintenance.

The [README](../README.md) shows the current Rig map.

## Focus layout

The Rig opens in **Focus** by default. Switch at **Settings → Display → Mixed rig layout**. From Focus, use **Rig options → Use Classic layout**. In Classic, expand the preset bar and choose **More preset actions → Use Focus layout**. The browser remembers your choice, including a previous choice of Classic. Focus also works on e-paper, where the display mode removes every animation and transition; Classic on e-paper still draws the chain as a list. Standalone native presets also use the Focus canvas.

Use **Tools** to search for the player, Soundcheck, guitar profiles, MIDI or effects while keeping the graph open. Close the sheet to return to the same controls. In **Perform**, use the on-screen controller selector to choose a layout. **Edit, back to Rig** returns to the current scene with pins intact when the same rig session and source are still playing.

Focus shows gear icons by default. Blocks from TONE3000 keep their source mark. Turn on **NAM block artwork** in **Tools** or **Settings → Display** for full-block capture photos in Map and Tree. This browser remembers the choice. Missing photos keep the icon. The editor keeps the photo and credits in either mode.

In Focus, point at the part of Map or Tree you want to inspect and scroll to zoom. Drag the background to pan. Pinch to zoom on touch screens. Desktop controls become more prominent on hover or keyboard focus. Select **IN** or **OUT** in Map or Tree to see the corresponding channel peaks in dBFS. The input panel includes the guitar picker when multiple guitars are available. The output panel includes master level. Drag a card on the map to arrange it or pull an end to spread the chain out. Drag the six-dot grip to change signal order. A preview follows the pointer while the original block and wires stay in place. Drop on a highlighted connection to confirm or press Escape to cancel.

Once you zoom, selecting a block can pan the drawing at that magnification. **Tidy** resets manual positions. Switching between **Map** and **Tree** keeps the scale. **Fit rig** frames the full chain.

For an empty rig, open the preset picker and choose **New empty preset**. You can also right-click the Map background to reach this action when available. Resolve any unsaved changes before switching.

To blend several TONE3000 presets, drop two or more `.t3kpreset` files onto the empty Focus canvas or onto a connection’s **+** in an editable Oxidal chain. On Empty you can also select several files with **Import .t3kpreset**. Choose **Import presets** to validate each file in order and keep it in Library. Cancel leaves the current rig untouched. If a nonempty preset has no embedded model data, Focus keeps it in Library and disables playback and parallel insertion. Load the missing captures in the TONE3000 plugin and export with the models included. Downloading a capture separately does not repair the imported file. Choose **Add parallel paths** to play one whole preset per path between a single split and merge. Two paths start at 50% each. More paths divide the level equally. Each path still consumes processing time and activating the change can interrupt audio. **Undo** removes the group together and keeps the Library files. Internal model slots within a native preset are not routing connections.

Select an effect to open its controls. On narrow panels, **Graph** and **Values** switch between the drawing and the main controls for supported effects. **All controls** opens the full editor. **Fold** keeps the selection, while closing the block controls clears it. On larger screens you can move the panel or dock it on the right. Use **Pin** on a capture or effect to keep its controls available as you select another block. Drag the handle to move each panel. **Rig options → Group pinned controls** puts them in one panel with numbered tabs. Narrow screens group them automatically. Folded pins can be reopened from their tabs. Closing a pinned panel removes its pin. Pins clear when the rig session or source changes.

A TONE3000 block can show the cached picture, capture, model, creator, licence and links when available. The block offers **Lite** and **Full** only if the worker reports a size setting for that block. Changing size briefly restarts audio. After the device confirms the change, **Undo** and **Redo** follow the order you edited the blocks in Focus, even if you select a different block. Restoring a size can also restart audio.

When changing presets, **Waiting for the audio engine** means the device has yet to confirm the switch. **Audio running · Loading signal path** means the device has confirmed playback and the editor is fetching the graph. You can wait for the controls without selecting the preset again. If the drawing could not load, choose **Retry signal path** to fetch it again. This does not recall the preset again. Check the active scene before repeating an edit after a device change.

The scene button sits beside the edit actions until you open an editor, when those actions move into the panel. The scene button shows **Scene ·** and the active name, such as **Scene · Wide**. Press it to switch or edit scenes. **Rig options** holds changes, split levels when available and **Use Classic layout**. Switching layouts doesn't load a preset or restart audio.

## The capsule, the chain bar and the dock

In Focus, press the **Oxidal** wordmark to open **Library**. Select the preset name to open the Library beside the rig, compact and on the source you used last; **Show details** switches to the full view. The gear menu includes **Search**, **Settings**, **Guitars**, **Levels** and **Tuner**. On phones the dots beside the preset open preset actions and device health. Escape, Close or a click on the canvas dismisses the temporary sheet. Confirm any pending changes when prompted. Navigation leaves the current mixed rig mounted. On a desktop or tablet use the side buttons on Library to dock it. Open the chord sheet or Player from the rig. Each dock has a menu for moving it and a minimise button for getting it out of the way. Restore it from the edge. Focus remembers a separate dock layout from Classic.

Under **When not in use** each Focus dock's menu offers three behaviours. **Dim when idle**, the default, lets a dock left alone for 8 seconds fade so the canvas reads clearly; its contents stay legible, and the pointer coming near, keyboard focus or a tap brings it back (the first tap on a touch screen only wakes it). **Keep open** never dims. **Auto-hide** keeps the dock folded to its icons until the pointer rests on them, then folds it again shortly after the pointer leaves, unless you are typing in it or one of its menus is open. Docks never dim on e-paper.

## Canvas notes

Right-click empty canvas on the Focus map, or press and hold on a touch screen, and choose **Add note here** to put a note there: a reminder, a riff, lyrics or chords. Notes never change the sound. They save a moment after you stop typing and never mark the preset as unsaved. Oxidal keeps them on the device beside the preset, by the preset's identity, so they follow it through renames and new versions; **Save a copy** starts a fresh set. Factory Oxidal sounds can have notes too. Library backups include them.

Press a note's text to edit it. While editing, the faint **B**, **I**, **U** and **S** buttons, or ⌘B, ⌘I, ⌘U and ⌘⇧X, add bold, italic, underline and strike-through to the selection. The text keeps them as `**bold**`, `*italic*`, `__underline__` and `~~strike~~`, so a note copies and pastes as plain text. A counter shows how much room is left: up to 20,000 characters per note, 100 notes and 256 KB of note text per preset. Drag a note by its grip, resize it from its corner, and use its menu for colour, **Fixed-width text, for chords**, **Show on Perform** and **Remove note**. A note's place is measured from IN, so it stays put as the chain grows or the view moves. Notes appear on the Map; while Protect is on they are read-only. Left alone, notes dim like docks.

In Focus on desktop and tablet, **Open full player** expands Player in place. Use the Player tab menu to dock it left, right or bottom, or float it. **Compact player** brings back the smaller transport. Moving or minimising Player keeps the track cued. Phones use one sheet at a time.

The **Unsaved** marker beside the preset name covers the whole preset. An **Unsaved** badge marks a block with changes Focus can identify. Reverting its edits clears that badge. Focus compares NAM sizes with the values seen when the rig opened, so earlier size changes may lose their badge after a reload. **Save preset** in the active form applies to the preset as a whole. The history arrows step through rig edits. For parameter changes, **Review & undo** opens the comparison and individual undo list when there is no rig history. With history available, use **Preset changes** beside the arrows. A parameter revert does not create a redo step.

Classic has the Oxidal wordmark (press it to go to the Rig) and a floating capsule at the top with **☰**
(tools, display mode, Protect, restart and shut down, About), the page, and
**Mute**. On the Rig the capsule holds the playing preset with **‹ ›** and
**Perform**. Outside Focus, opening it (pointer, tap or keyboard) adds the pages, Tuner,
**More**, search and the device status. While a guitar is playing the capsule
folds into a small bubble after a few seconds; reaching for it brings it back.
**Settings → Display → Keep the menu open while playing** stops that, and
**Status at the top** chooses between a status light only when something needs
attention (Simple) or the light and its word at rest (Detailed). On a phone the
opened capsule's extras sit in a small tray under it.

On the Rig the chain bar sits under the chain: Map or Tree, the map's zoom,
fit, centre, list and Follow, **+ Add** after the selected block, **Changes**
and **Edited / Saved**, **Save**, how the audio stream runs, and **Hide** for
the panel. **Changes** opens the current preset's edit history and discard
action on a phone and while the panel is hidden. Drag its grip to give the chain
more or less room; the height and Hide are kept in this browser. **Save a
copy…** is in **More**. The edge lanes beside the chain show the input and
output meters, the guitar (under IN), the output level with Mono and boost
(under OUT), the input and output peaks, the MIDI controller, DSP, CPU,
temperature, xruns and clips. Signal and active processing come forward while
normal idle readings stay quiet; clipping, xruns, DSP pressure and heat light up.
In Focus, drag the inner edge of either side dock past the middle of the
canvas. A strip at the far edge stays accessible. You can also focus the
resize grip and use the arrow keys. Side docks overlay the block controls
without moving them. Click the visible part of the editor to bring it forward,
or minimise a dock to uncover it. Use **Fit rig** to frame the chain again.
**Perform** starts with the side docks folded so the switches are in reach.
You can reopen a tool while playing. **Edit** restores the rig’s tool layout.

A folded dock's icons sit in the lanes' bottom rows, never over a meter. The
scene row's **⋯** holds Edit scenes, Scene settings and Scene change.

Map and Tree draw the same block cards (type and main values) and differ only
in their lines. While audio runs, the dashes move along the lines the sound
takes; added or moved blocks glide into place and settle. A block that can be
dragged shows the grab cursor and a grip above it (on a touch screen the
selected block's grip says Drag). A + on a line offers **Add a block here** or
**Branch a parallel path here**. None of this moves on e-paper or with reduced
motion.

Player, Stems, Sheet, Set list (Rig), Tuner and Venue EQ open from **☰** into a
dock at the left, right or bottom of the screen; each tool's **⋯** docks it
elsewhere, floats it or closes it, and the dock remembers where tools are.
Moving or closing a tool sends nothing to the device: a playing track keeps
playing. On a phone the tools share one bottom sheet, and a cued track shows a
mini player above the bottom tabs. Its × stops and clears the cue; the backing
file remains in Library, and the mini player disappears when no track is cued.

## Navigation and recovery

An unsaved Venue EQ edit asks before leaving, including with browser Back or
a section link. **Keep editing** retains the draft and its preview; **Revert
and leave** restores the saved EQ before navigating.

Phone navigation and the mini player share one bottom area. The page
reserves room for both, and adjustment dialogs follow the available viewport
during rotation and keyboard resizing.

If a screen cannot download, its recovery message offers **Reload interface**.
Navigation and device readback remain available. Device audio runs independently
of the page.

## Preset switches in Perform

In a playing native preset or mixed Rig, choose **Four switches** or **Ten switches** in Perform. **Edit preset switches** changes what a tap or hold does on the selected board for this preset. Choose **Tap tempo** and a note division, or select an available Bloom Freeze or Echo Hold control in a mixed Rig. Freeze can toggle, or stay on only while you hold the switch. Release your finger or key to end a held Freeze. If a controller disconnects while held, use **Release held switches** on the Stage board.

To pair a physical switch, choose **Listen for MIDI switch**, press the configured controller switch, and select its port, channel and CC in **Physical MIDI input**. Saving a different action keeps its assigned MIDI input. Choosing **Profile default** restores that gesture’s original behavior and removes its assigned input. Turn Protect off to edit a layout. If another viewer saves first, **Reload saved layout** shows the current assignments before you try again. Effects-only presets use their existing controls in Rig.

## MIDI defaults

Open **Settings → MIDI** to review or learn controller assignments. A new map starts with CC 7 for master output, CC 16–23 for the eight-scene template, CC 24/25 for previous/next preset, CC 26 for the tuner, CC 27 for tap tempo, CC 28 for a temporary instrument boost, and CC 29 for Protect. CC 80–85 control backing playback. CC 86 toggles chord-sheet scrolling or advances a page in E-paper and reduced-motion modes. CC 87 sets the scrolling speed. The master uses the same taper as the on-screen fader. Boost adds 3 dB within the existing gain limit and clears when the audio stream closes.

**Reset to default MIDI controls** shows the previous and proposed assignments and identifies conflicts before applying. Existing maps keep their assignments when the software is updated. New Mine Rigs inherit the first eight Tone3000 or LV2 bypass switches in graph order (CC 48–55) and the first eight named scene branches in declaration order (CC 56–63). A device-wide assignment takes priority and leaves that slot unassigned inside the rig. Explicitly applying the template to a saved rig replaces its assignments after review. Native and mixed playback receive device-wide actions and assignments for the playing preset. The effects-only worker receives the selected controller inputs for device-wide actions and passive Learn. Its effect parameters remain available in Rig. [Backing tracks and tempo](media.md)

## Fullscreen and screen timeout

Open **Settings → Display** to choose Default, Night, Sunlight or E-paper. The
same page has separate **Enter fullscreen** and **Keep screen awake** controls.

Keep screen awake requires trusted HTTPS and browser support. It is off by
default. The browser can release the wake lock when you leave the tab or lock
the device. Return to the page to resume it, or retry from Settings if prompted.

## Mixed composition

From **Library → New preset**, combine saved native tones with supported
installed LV2 effects. Compatible saved tones can be split into linked amp and
cab stages, with effects between them. See [mixed rig setup and limits](mixed-engine.md#separate-ampcab-authoring).

Open **Changes** on the mixed Rig's chain bar to undo an individual control
edit or step through available **Undo** and **Redo** history. Use Cmd/Ctrl+Z,
Shift+Cmd/Ctrl+Z or Ctrl+Y while the Rig has focus. For a TONE3000 chain, they
step through confirmed edits in its running engine. That history follows the
first edit into the unsaved Oxidal preset. Chain routing steps replay the
earlier or later revision and ask before discarding live adjustments. MIDI
assignments removed with a block stay removed when you undo.
Live control edits to an Oxidal sound play immediately and keep the saved
values available for Undo. Editing the routing or turning a TONE3000 chain
into an Oxidal preset creates an unsaved working copy. Use **Save** in the
chain bar to name it and keep it in Mine, or **Changes → Discard all changes…**
to play the saved preset again. Adding, moving and splitting blocks keeps
confirmed controls and the active scene. Mixed audio restarts
briefly while the chain stays on screen. **Remove** asks before deleting a
block and its settings.

## Scenes and ready presets

Scene pads recall routing inside the playing preset. Switching a branch on or
off changes the current mix. Use **Update scene** to keep that routing or
**Save** to save changes to the whole preset.

**Ready to switch** lists other loaded presets. **Playing** is audible,
**Processing** is still rendering a transition or tail, and **Sleeping** is
loaded without current DSP work.

For a show, use **Keep ready** in the Library before playing. Changes to that
bank take effect when audio restarts. Confirm the presets are ready before
the set. Recalling a preset outside the loaded bank can restart audio even
when the drawing is already cached.

## Creating without interrupting playback

**New preset → Create preset** saves an Empty or Copy preset in **Mine** and
leaves the current sound and unsaved work alone. Choose **Keep in Library** to
continue playing. The current editor needs playback: **Play to edit…** opens a
separate review of the interruption and possible loss of unsaved edits. Cancel
and save your current work first, or confirm **Replace sound and play**. If the
playing session changed during the review, review again before replacing it.

## Protect during performance

Protect is a device-wide setting that survives restart. It blocks parameter and
structure edits from browsers and mapped MIDI input. Scenes, branch switches,
supported stomp bypass, prepared preset switches, output mute and the native or
mixed tuner remain available. Tuner start and stop do not grant permission for
alignment, balance measurement or other authoring actions.

Changing Protect waits for the playing worker to acknowledge it. A new worker
inherits the saved setting, and MIDI reconnection or reconfiguration keeps it.
Wait for audio preparation to finish before changing Protect. If a worker cannot
acknowledge the setting, audio stops with an error instead of leaving an
unprotected MIDI path running.

In **Settings → MIDI → Guided setup**, choose a controller and layout, then check each switch. A received switch indicates a new message from the selected input. You can name and save a layout before connecting a pedal. For an expression pedal, assign CC 11 to a continuous preset control, set the heel and toe positions and select a response curve.

In Library, **Newest** sorts by when a preset first joined the device catalog. Renaming a preset, moving its set-list entry and saving another revision preserve that date. Presets from before dates were recorded appear below dated entries in name order.
