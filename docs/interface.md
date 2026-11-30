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

## The capsule, the chain bar and the dock

Every screen has the Oxidal wordmark (press it to go to the Rig) and one floating capsule at the top: **☰**
(tools, display mode, Protect, restart and shut down, About), the page, and
**Mute**. On the Rig the capsule holds the playing preset with **‹ ›** and
**Perform**; opening it (pointer, tap or keyboard) adds the pages, Tuner,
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
