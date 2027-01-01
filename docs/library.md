# Library

Open **Library** to find, play and organize sounds, tones and media. Importing
a file leaves the current sound alone. To try a capture on a playing rig,
choose a block and audition it explicitly.

Each Library section has its own link, such as
`#library/tones`.

| Group  | Sections                                                                       |
| ------ | ------------------------------------------------------------------------------ |
| Sounds | Mine, Oxidal sounds, TONE3000, Gapless Bank, Set list, Tones and IRs           |
| Media  | Backing tracks, Stems, DI and reamps, Songbook (see [session media](media.md)) |

Links from before this layout still work: `#library/presets` opens Mine,
`#library/sounds` opens Tones and IRs and `#library/discover` opens Oxidal
sounds.

## Mine

**Mine** is one list of your presets, including saved TONE3000 chains. It is
searchable. Your search and category survive a reload. Clear returns focus to the search field. Each row shows its topology,
scenes and whether it is ready, with **In set list #N** or **Not in set list**.
**Newest** puts presets with a recorded date first, including matches on later pages. Older presets whose date is unknown follow in alphabetical order. Editing a preset keeps its original date.

**Play** starts the preset, **Details** shows its description and the **More**
menu holds the occasional actions:

| Action                        | What it does                                                           |
| ----------------------------- | ---------------------------------------------------------------------- |
| Edit                          | Opens the preset in Rig without playing it.                            |
| Duplicate                     | Makes "Name copy" in Mine, outside the set list, and opens it stopped. |
| Add to / Remove from set list | Changes membership only. Removing keeps the preset in Mine.            |
| MIDI                          | Plays the preset and opens its MIDI assignments.                       |
| Rename, Delete…               | Rename it, or remove it after a confirmation.                          |

A saved TONE3000 chain in Mine offers Play, Details, Download, Duplicate, Add
to / Remove from set list, Rename and Delete….

Editing the sound of a read-only example creates a copy in Mine with
**Make my copy**. **Keep** retains it and **Discard** returns to the original.

## Gapless preset switching

Open **Library → Gapless Bank → Add presets**. Choose a **Preset source**.

| Source   | Available presets                                                                      |
| -------- | -------------------------------------------------------------------------------------- |
| Mine     | Your saved rigs and local TONE3000 copies.                                             |
| Oxidal   | Saved factory rigs. For a sound that still needs setting up, open Oxidal sounds first. |
| TONE3000 | Imported preset files on this device. Resolve missing captures before adding a preset. |

Switch sources to mix presets in one selection. The numbers show their order in
the bank. For standalone chains, **Create and add** saves a compatible rig in
Mine and keeps the original file unchanged. Adding presets leaves playback
alone. You can also use **Add to Gapless Bank** on a rig or **Select for bank**
in Mine.

Bank membership has no four-item limit. Pinning puts a rig ahead of unpinned
rigs. Drag the handle beside a rig or focus it and press the up and down
arrow keys. Reordering changes preparation priority within each group. A controller
assignment follows its entry, even when you move the row. Removing the entry
leaves the assignment unavailable until you choose another one.

### Prepare before playing

**Even out bank** measures missing or outdated [levels](audio.md#even-out)
without restarting audio. During preparation, **Even out levels before
restarting** checks just the selected group by default. Allow time for the
measurement before playing. It uses processor time and can cause dropouts.
The bank loads after the last scene is measured. The page shows how many
scenes are done. Choose **Load now without evening out** to stop measuring,
keep the levels measured so far and load the bank.

1. Tap a rig name or the pencil to choose a starting scene and a fade
   from 1 to 250 ms. The
   default fade is 10 ms. The incoming rig can take additional time to prime.
   Set [Rig spillover](mixed-engine.md#spillover-and-scene-blend) on the outgoing rig to preserve its delay and reverb tails.
2. **Prepare & restart audio** loads the whole bank beside the playing rig.
   If you pick an unprepared Library preset outside a saved bank, Oxidal
   starts just that preset so you can try it sooner. The saved bank and its
   mappings stay intact. Pads return to Not loaded. Play a bank member to load
   the whole bank again.
3. Open **What loads first**, above the list, to prioritise upcoming songs within the bank.
   Refresh the order after changing songs. Repeated songs use one prepared
   copy of the same revision. The optional [Pi 5 estimate](capacity.md)
   uses model counts, effect counts and buffer size at 48 kHz. Check the
   proposed list before restarting. These options apply to this preparation
   only. Oxidal does not load the next song in the background during playback.
4. The dialog says how many of the bank's presets will load. With a bank member
   playing, choose **Extra Library preset** to include one more saved sound.
   This leaves the controller assignments and bank order alone. To replace
   the extra sound, play a bank member and review the next restart again.
5. Stop recording and backing playback. Save edits on rigs leaving the
   prepared group. **Prepare & restart audio** briefly stops the sound and
   keeps the current rig's scene and settings. If startup fails, Oxidal
   tries to restore the last working group. Check each badge after the restart.

With startup set to follow the last rig, Oxidal saves the prepared group
after audio starts successfully. A fixed startup rig keeps its own settings.
Check readiness on the device before a show. In Focus, tap the preset name in **Gig Mode**. In Perform, **Library · Choose preset**
shows sounds ready in the current session. Picking the extra sound keeps the
bank available. Tap a ready bank pad to return.

| Badge       | What happens                                                       |
| ----------- | ------------------------------------------------------------------ |
| Playing     | The current rig receives live input.                               |
| Ready       | The worker loaded this rig. Tap to crossfade.                      |
| Waiting     | The rig is queued in the load that is running.                     |
| Not loaded  | The rig is in the bank but cannot be recalled from a bank pad yet. |
| Unavailable | Resolve the reported error before trying again.                    |

Open the bank in Edit or Perform. Changing a bank pad leaves song position
and backing playback alone. Choosing a song instead uses the song's saved
scene and media settings. A song outside the loaded group can restart audio.

The level comparison reads existing measurements for the saved versions.
It does not measure your live input, change gain or predict how loud two
overlapping rigs will be. Listen to the transitions before a show.

### Using multiple MIDI controllers

See the [two-controller example](midi.md#two-controllers) for a dedicated scene pedal and a separate rig controller.

In **Settings → MIDI → Gapless Bank programs**, choose a layout for each
enabled input. Oxidal supports up to four MIDI inputs. Two controllers can
use the same channel and programs independently when the device reports
them as separate inputs. Controllers merged onto one MIDI input share that
input's layout.

With **Custom · consecutive programs**, choose the number of scene programs
first, then the number of rig programs. For example, a ten-switch controller
can use P1–P4 for scenes and P5–P10 for six rigs. For a dedicated rig
controller set scene programs to zero. The first program, P1, is MIDI value 0. A rig needs no scenes to be recalled.

Perform shows the assignments for each input. With multiple inputs, **1·A**
means switch A on input 1 and **2·P5** means program 5 on input 2. An
unassigned program or missing scene leaves the current rig playing.
**Match bank order** previews changes only for that input. Save to apply.

### Playing a mixed bank with Chocolate 1

Before testing footswitches, open **Settings → MIDI → Gapless Bank programs**.
Choose **Chocolate 1 · scenes and rigs**, check A–D, then **Save program layout**.
Without a bank layout, Program Changes can recall a Set list preset outside
the prepared group and return bank pads to Not loaded. Prepare the bank in
Library, then open **Perform → Play**.

Select **Manual** or **Auto Scene** per controller in Perform. The info
button explains what your next press will do. The mode is saved on the device.

| Mode             | Page 01    | Page 02  | Page 03   |
| ---------------- | ---------- | -------- | --------- |
| Manual (default) | Scenes 1–4 | Rigs 1–4 | Rigs 5–8  |
| Auto Scene       | Rigs 1–4   | Rigs 5–8 | Rigs 9–12 |

Each layout starts with one rig page. Add more in MIDI settings and assign
each switch before playing. Only prepared rigs can be recalled. C+D moves
up a page and A+B moves down. Check the pedal display after changing pages.
Perform confirms the page from the next Program Change.

**Auto Scene example.** Assign Blue Hammer to D. Start on page 01 and stay
there for this sequence.

| Press   | What plays     | What A–D select next |
| ------- | -------------- | -------------------- |
| D       | Blue Hammer    | Scenes               |
| A       | Thick          | Scenes               |
| D       | Lead           | Scenes               |
| D again | Lead continues | Rigs                 |

There is no time limit for the repeat press. Changing pages also exits scene
selection. A rig without scenes keeps the switches available for rigs. Only
recalling a rig on that controller activates its scene switches. Choosing a
rig on screen does not activate them. The controller works with the browser closed.

If you replace a bank entry, open **Gapless Bank programs** and choose the
new rig for the affected switch. **Match bank order** previews the current
bank order across the configured rig pages. Review and save to apply it
once. Later reordering keeps your assignments.

## Set list

The **Set list** is the ordered list that Perform, **Previous** / **Next**, the
picker and MIDI program changes follow. Membership is explicit:

- Presets in Mine are members unless you remove them. Drag a row, or use its
  move up and move down buttons, to reorder.
- Read-only [Oxidal sounds](factory-collection.md) join by reference, never by
  copy, and appear at the end of the list until you move them. Removing one
  takes it out of the set list and leaves the sound in Oxidal sounds.
- Presets outside the set list are shown under **Not in the set list** in
  **Manage presets**, each with an add button.
- **Add the starter set list** (in the ⋯ menu, or the one card an empty set
  list shows) adds all sixteen starter sounds, one per core genre, after your
  existing entries and never in their place. Sounds that already have what
  they need on this unit are saved and play at once. The others are added too
  and wait: a waiting row has no number, cannot be played, says **Needs tones**
  or **Needs an effect pack**, and has the fix on the row (**Get tones**,
  **Install pack**). The unit remembers the waiting sounds, not the browser.
  When the tones or pack arrive the sound is saved and takes its place in the
  play order, with no second add. **Remove** on a waiting row takes it out.
- Waiting sounds are not part of the play order. They take no MIDI program
  number and are skipped by Previous and Next, Stage and the rehearsal check.
  When one is ready it takes its place, so the program numbers of the entries
  after it move up by one. Reorder entries once the set is ready.
- **Add Oxidal effects tour** and **Add Worship service** work the same way.
- The ⋯ menu also holds **Check set for rehearsal**, **Manage presets**
  (rename, hide, and the presets outside the set list), **Show removed** and
  **Back up or load…**. **Add presets** and **Play this set** stay in view.

- Previous and Next stop at the ends of the set list. From a preset outside
  it, Next goes to the first entry and Previous to the last.
- The rig's preset picker opens on a **Set list** tab, numbered in this order.
  Its **Oxidal sounds** tab also lists sounds that have everything they need
  but are not saved yet; choosing one saves it and plays it.
- In Perform a preset change discards unsaved edits without asking, as on a
  modeller; the Rig editor still asks first.
- After a save, nothing is unsaved until you change something again, also in
  the preset's other scenes. Footswitches and set lists follow the same rule.
  **Save a copy** leaves the original playing.

## Create a preset from the playing sound

In **New preset**, choose **A copy of what is playing** to start with the confirmed playing sound and its scenes. Give the copy a name to keep it in Mine. To start from a saved revision instead, choose the saved preset in the same dialog.

## Duplicate

**Duplicate** copies a preset in Mine, including its scenes, MIDI assignments,
boosts and measured levels, as "Name copy". The copy is not in the set list.
Rig also offers Duplicate for the preset it has open. A saved TONE3000 chain
copies with its MIDI assignments and boost; Even out measures the copy's level
again. A TONE3000 original cannot be duplicated: use Save copy.

## Scene management

Open a scene's menu in Rig to manage scenes without leaving the preset:

- **Rename** changes the scene's name.
- **Move left** and **Move right** reorder scenes. MIDI bindings follow the
  scene, not its position.
- **Duplicate scene** adds a copy after the current one, up to 64 scenes.
- **Delete…** removes a scene and its MIDI binding. A preset always keeps at
  least one scene, so the last one cannot be deleted.
- **Copy to preset…** copies the scene into another preset in Mine and lists
  what differs before it copies. Blocks the target does not have are skipped.
- **Copy block settings…** previews the saved effect controls of one block
  beside their equivalents in another scene. Choose a destination that
  uses the same LV2 plugin and a saved version to update. The copy can be
  heard when you open the saved version and recall its destination scene.

Scene edits wait until you save or discard pending **Update scene** changes.

A scene can also keep values for block controls (up to 32). Turning a knob in
the Rig [adds it](interface.md#scenes-and-ready-presets). Its settings
list shows each as **glides** for smooth controls or **switches when silent**
for stepped ones. See [scene changes and stepped controls](lv2.md#scene-changes).

## TONE3000: browse, try and keep

Connect a [TONE3000 account](tone3000-account.md), then open
**Library → TONE3000** to search and filter the catalogue. Choose a tone and
decide how you want to hear it.

| Action                 | What happens                                                                        |
| ---------------------- | ----------------------------------------------------------------------------------- |
| **Play**               | Downloads the first compatible NAM model and plays the capture on its own.          |
| **Try through my rig** | Keeps the model and lets you hear it through a NAM block in the rig you're playing. |
| **Get**                | Saves the model to **Tones and IRs** for later.                                     |

Open a compatible local `.t3kpreset` file to play the full preset through
Oxidal's [native preset engine](native-tone3000.md). The original stays in its
native format. Editing creates your own copy, which you can save and use on its
own or with LV2 effects around it. A compatible tone can also be split at
48 kHz to put an effect between its amp and cabinet. See
[mixed rigs and scenes](mixed-engine.md).

### Presets that only name their captures

Some `.t3kpreset` files, such as presets made with preset-builder tools for
TONE3000's own plugin, hold a capture's TONE3000 download address instead of
the capture. TONE3000's plugin downloads it when the preset opens. Oxidal does
not download while playing, so:

- A preset with none of its captures inside does not play. One with some of
  them plays without the missing blocks.
- Its details in Library list the captures it only names. **Get captures from
  TONE3000** downloads each one once with your connected account, reusing any
  already on the unit, and saves a complete copy in **Mine** that plays
  offline. The original file is kept unchanged.
- An error that a block "could not be loaded" names the capture and its
  TONE3000 number, and says when the preset only names it.

Source: [named captures](../crates/oxidal-tone3000/src/linked_captures.rs) and
[download service](../crates/oxidal-api/src/provider/named.rs).

Oxidal distributes no downloads, presets, captures or impulse responses from
TONE3000.

## Tones and IRs: browse and download

Search NAM and IR entries by name or import folder. To download models through
the provider browser, connect a [TONE3000 account](tone3000-account.md). A
download adds the file to the library for later use.

## Delete a folder and its files

- In **Folders**, choose a folder, then **Delete** › **Delete folder and files…**.
- The device checks every file in the folder and the folders inside it at once, against what is playing, remembered preset sessions and collections.
- Files something still uses are kept and named.
- The rest are deleted, each under its own recovery journal, so an interrupted deletion finishes or restores each file on the next start.
- Saved presets keep their own copy of the files they use and still play.
- **Delete folder** on its own moves the files up one level and deletes none.

## Import collections

Choose files or a folder to import NAM captures or WAV IRs. The browser uploads
one file at a time, up to 32 MiB per file. Cancelling stops the remaining uploads.
Files already accepted stay in the library. Refresh the list to see what was
stored.

## Cabinet groups and capture details

IRs are listed by the folders they were imported into or moved to.
Sample rate, channels and duration come from the WAV header. NAM entries show
available model metadata, including creator and source when known.

To audition a capture, select a block in a supported running rig. Closing the
preview keeps the auditioned sound. Use **Undo** in Rig to revert it, or save
the preset to keep it.

## How much fits

The free space on the card is the only limit. There is no fixed number of
presets, captures, impulse responses, songs or chord sheets.

| What you add                              | Stops when this much is left  |
| ----------------------------------------- | ----------------------------- |
| Songs, stems, recordings and chord sheets | 1 GB, or 5% of a larger card  |
| Presets, captures and impulse responses   | 256 MB, or 5% of a small card |

Songs stop first, so a full card of music never keeps you from saving a sound.
Oxidal then says that the storage is almost full, and the rig keeps playing. One
song file can be up to 2 GB, and one preset or capture file up to 32 MB.

Lists stay quick in a large library: Oxidal remembers what is in your captures
and imported presets, also after a restart.

## Library backup

Open **Settings → Maintenance → Download backup** to save your library as one
file, for a new SD card or another Oxidal. The sound keeps playing, and it works
while Protect is on.

| In the file                                                       | Not in the file                            |
| ----------------------------------------------------------------- | ------------------------------------------ |
| Presets, their versions, names, notes and descriptions            | TONE3000 sign-in                           |
| NAM captures and IRs, with their folders                          | Assistant names and keys                   |
| Set list, Gapless Bank, boosts, blends, Morph and loudness        | Control audit, monitor history and logs    |
| Chord sheets, MIDI maps, guitars, venue EQs, saved block settings | Wi-Fi, device name and the start-up choice |
| Recordings, stems, mixes and song plans, unless you turn them off | LV2 effects and stem models you installed  |

The page shows how large the file is with and without **Recordings and stems**.
Sign in to TONE3000 and connect your assistants again on the new device.

The file is a plain tar. `manifest.json` comes first and says what is in it.
`checksums.json` comes last with the size and SHA-256 of every other file.

### Load a backup

Open **Settings → Maintenance → Choose a backup…**. Loading only adds. Nothing
you have is replaced or removed, and what you hear does not change.

1. **Send.** Keep the screen open until the file has arrived. If Wi-Fi drops,
   sending carries on from the same place. If the page closes, choose the same
   file again. A load nobody touches for an hour is removed.
2. **Check.** Oxidal checks every file and compares it with your library. You can
   leave the page.
3. **Review.** You see what is new, what is already here, where yours stays, and
   any file that cannot be used.
4. **Add.** Only now does your library change. If the power goes, Oxidal finishes
   adding the next time it starts.

| Already on this Oxidal                         | What happens                                                      |
| ---------------------------------------------- | ----------------------------------------------------------------- |
| The same preset, capture or recording          | Skipped                                                           |
| A different name, boost, note or MIDI map      | Yours stays                                                       |
| No set list, names or versions of your own yet | The backup's come over as they were                               |
| A set list of your own                         | New entries go after yours                                        |
| Levels, tempo, audio interface, Protect        | Never changed. They are in the file, but a load leaves them alone |

- Loading needs free space for the file and for what it adds. It is refused
  before anything changes when there is too little.
- A damaged file, one that is cut short, or one from a newer Oxidal is refused
  with the reason.
- Loading is off while Protect is on.
- Backups made before recordings were included still load.

### One preset, capture or recording

| To save            | Use                                                                   |
| ------------------ | --------------------------------------------------------------------- |
| A preset in Mine   | **⋯ → Download**. Load it on another Oxidal like a backup             |
| A TONE3000 preset  | **⋯ → Download**, as a `.t3kpreset`                                   |
| A NAM capture, IR  | Open it in **Tones and IRs**, then **Download**                       |
| A recording, stems | **Download** in Backing tracks, DI and reamps, or the stems of a song |

The file of one preset holds the captures and IRs that are kept inside it, its
name and its notes. Boosts and MIDI settings stay on this Oxidal.

Chord sheets also have their own
[JSON backup](media.md#chord-sheets), under **Library → Songbook**.
