# Oxidal Storybook

The place to see and test the design system. The components themselves live in
[`packages/ui`](../../packages/ui/README.md) as the workspace package
`@oxidal/design-system`, which this Storybook and `apps/web` both import.

## Where to start

Open **Focus → Experience → Workflows** to compare player tasks and open the
corresponding examples. The sidebar follows this order.

| Section | Contents                                                                                                        |
| ------- | --------------------------------------------------------------------------------------------------------------- |
| Focus   | New interactive studies. Workspace, Rig, Tones, Rehearsal, Stage and Device appear as their first stories land. |
| Classic | Reference screens, existing task flows, app examples and layouts.                                               |
| Shared  | Foundations, components and instrument widgets used by either interface.                                        |
| Guide   | Usage rules and the screen map.                                                                                 |
| Archive | Earlier layout alternatives.                                                                                    |

Keep an existing story's explicit `id` when moving its title. Old links, browser
tests and saved views use that ID. New files can use the ID generated from their
title. Keep examples in a single section and link to them from Workflows.

Start each change with stories for the normal path, delayed or failed actions,
recovery and the applicable display modes. After review, connect the same
components to the web app's existing state owners. Verify the app separately.
Use the same tokens and primitives across interfaces. Keep a new component
alongside existing ones when it needs different behaviour.

## Workspace review

Open **Focus → Experience → Workspace** to try the silent studies. Live Show
starts on Solo with Echo B selected. Drag the background below the editor,
pin Echo, then select US Clean. Use the grip or Arrange controls to move a
panel. On a phone, use Pins to switch between held blocks. Choose Fit to see
the whole route. Pinned Amp and Cab opens two separate forms on a laptop.

Drag a card body to position it on the map. The signal order stays the same
even over a cable, a + or another card. In Tree, the body pans the drawing.
Drag the six-dot handle to change the signal path. Release it in empty
space to cancel. Drop on a + or the left or right side of a card to insert
before or after it. Dropping onto the shared side of a neighbour swaps
the two. In Map a separate preview follows the pointer and the target wire highlights.
Escape cancels. Routing also offers buttons for moving between paths.
Select a block for Swap or Delete in its own panel. Confirm Delete to
remove it from all scenes. Undo restores the block and scene settings.

Pull the guitar or speaker sideways to spread the chain while the other
end stays in place. Fit includes displaced blocks. Tidy restores automatic
spacing at the current zoom. Tree shows the
same route. Both views share the block design and keep the current zoom
when switching. Long rigs open at reading size around the selected block.
Use Fit for the full routing overview in either view.

Input, guitar and MIDI are on the left. Output, CPU and DSP are on the
right. Select a figure to open its controls or diagnostics. On narrow
screens the meters share a strip with CPU and DSP. The song controls and
chord sheet share the lower left. Graph tools are on the lower right.
These examples use sample readings.

Drag the point on Echo to set time and feedback or on Bloom to set decay and
mix. Use the faders beside the scene selector for Preset settings. Open
Perform, recall a scene and return to Edit in the same session. On Stage
protects edits. Build From Empty, Split Join Split and Nested Ten Amps cover
insertion and routing. Reloading the story clears local edits and versions.

Restored Tone starts with sample TONE3000 artwork and the full wordmark in
the signal path. Select the editor title to inspect the creator and choose
another model. The NAM and IR swap previews use local fixtures. They do not
connect to an account, import files or play audio.

Capture Artwork opens AC30 swell in Ten Amps. Select the cover to enlarge
it and browse the gallery. Preset NAM Size changes Lite or Full for a supported
block across scenes. The examples use local illustrations, sample links and
explicit simulated model capabilities. A capture's name or format alone does
not establish that it supports changing size.

On wider displays the selected block adds creator or maker and size, mode
or type below the meters. Select these for details or settings. All controls
uses the plugin URI and port symbols from the app's factory LV2 snapshot.
After changing the snapshot or bundled port descriptions, refresh the local
data with `pnpm --dir apps/storybook exec node scripts/focus-lv2.mjs --write`.
The story test command checks for drift. The catalog describes examples and
does not scan a connected device.

### Play through a song

In Live Show open Tools → My controls to pin individual parameters across
scenes. Use the scope button to choose Solo only or Whole preset. Open the
scene picker and select Preview changes to see what recall will change.
Next preset lets you review and save a draft before leaving.

Open the backing clock to loop the selected chart section. Soundcheck shows
sample readings and lets you cue a repeat of the same song with a different
starting scene, chord chart and stem mix. Tools → Copy blocks copies a
consecutive run on one path for independent reuse in another preset.

Switching During Playback adds manual simulation steps to Next preset.
Try Fail load, Retry, Confirm sound and Disconnect. Capture Discovery uses
a sample download failure and retry. All changes stay in the story.
These examples exercise UI behavior without real audio, network or device writes.

## Commands

```bash
pnpm --dir apps/storybook dev     # Storybook at http://127.0.0.1:6006
pnpm --dir apps/storybook exec node scripts/check-focus-rig.mjs http://127.0.0.1:6006
pnpm --dir apps/storybook exec node scripts/check-focus-workflows.mjs http://127.0.0.1:6006 --all-scenes
# For the paired app and Storybook checks, serve Storybook on port 6121.
pnpm --dir apps/storybook dev --port 6121
# In a second terminal at the repository root
pnpm test:focus
pnpm --dir apps/storybook build
pnpm --dir apps/storybook layout --focus  # check workflow links and sweep the built Focus stories
pnpm --dir apps/storybook layout --focus --story=rig-layouts-rig-focus--plugin-credits
pnpm --dir apps/storybook check   # the package's checks, every story, the build and the layout sweep
```

`pnpm check` from the repository root runs the same check.

## Layout

The layout sweep runs the same drag, graph editing, undo and pinned editor
checks against the built Storybook. Use the standalone command above with the
URL of a running server to repeat just those interactions.

- `.storybook/` — Storybook configuration and sidebar order.
- `../../packages/ui/src/focus/` — Focus studies and the workflow index.
- `guide/` — the guide pages shown in Storybook.
- `baseline/` — Classic examples that import web app components.
- `scripts/layout.mjs` — story links, overflow across six widths and four
  display modes, targeted contrast checks, panning below the editor and the
  restored TONE3000 wordmark.
- `docs/guide.md` — guidance on choosing components and containers.
- `docs/migration.md` — how `apps/web` moves onto the package.
