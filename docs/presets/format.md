# Oxidal preset format

This is a developer reference. To import, save and back up presets, see the
[Library guide](../library.md).

| Part                                                              | Covers                                           |
| ----------------------------------------------------------------- | ------------------------------------------------ |
| [The format](#the-format)                                         | The manifest, the bundle, graphs, scenes, checks |
| [Returning a preset to TONE3000](#returning-a-preset-to-tone3000) | When a preset can be exported, and how           |
| [The Library on the device](#the-library-on-the-device)           | Order, set list, versions, deletion, details     |

| Area                                    | Status                                    |
| --------------------------------------- | ----------------------------------------- |
| TONE3000 `.t3kpreset` files             | Imported, checked and kept byte for byte. |
| Oxidal bundles as folders on the device | In use for mixed rigs.                    |
| `.oxpreset` ZIP files, export and sync  | Draft. Not implemented.                   |

Source: [manifest schema](manifest.schema.json),
[examples](#examples-and-tests) and
[preset storage](../../crates/oxidal-presets).

## The format

### Design

An Oxidal preset is a JSON manifest that points at an unchanged TONE3000 preset
file, with Oxidal's own routing and effects described separately.

```mermaid
flowchart TB
    M[manifest.json] --> T["tone3000/current.t3kpreset<br/>the tone, unchanged format"]
    M --> O["origins/…t3kpreset<br/>optional original import"]
    M --> L["lv2/…<br/>effect state and files, mixed rigs only"]
    M --> G[Graph, scenes and extensions inside the manifest]
```

| Approach considered                           | Decision                                                                                           |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Add Oxidal fields inside the TONE3000 file    | Rejected. TONE3000 software could drop the fields, and the file would falsely look playable there. |
| Rewrite every TONE3000 setting as JSON        | Rejected. It needs a second lossless codec and risks losing unknown fields.                        |
| A manifest beside the unchanged TONE3000 file | Chosen. TONE3000 stays the authority for its own format.                                           |

- A preset edited in Oxidal belongs to Oxidal. It can go back to TONE3000 only
  when the whole result is still a TONE3000 preset.
- A rig with LV2 effects stays Oxidal-only.
- This is Oxidal's own design, not a cross-vendor standard. It follows the
  pattern of
  [OpenTimelineIO bundles](https://opentimelineio.readthedocs.io/en/v0.14/tutorials/otio-filebundles.html),
  [LV2 State](https://lv2plug.in/ns/ext/state) and
  [JSON Schema 2020-12](https://json-schema.org/draft/2020-12).

**Names.** Oxidal identifiers use `tone3000`, and text for people uses
**TONE3000**. TONE3000's own names are kept exactly: `.t3kpreset`, `T3KB`,
`T3KH`, `T3KPreset` and `T3KPresetHeader`.

### What Oxidal keeps from a TONE3000 preset

The format was read from TONE3000 plugin source revision
`ef6f178ae1ac6412b55fec6f058d86e640e5aaaf`. That string names what was read. It
is not proof that any particular build behaves the same.

| TONE3000 construct                    | What Oxidal preserves                                                             |
| ------------------------------------- | --------------------------------------------------------------------------------- |
| `T3KB` and a binary body              | The older file framing                                                            |
| `T3KH`, a header length, header, body | The newer framing. The header is limited to 64 KiB.                               |
| `T3KPresetHeader`                     | The preset's `id` and `name`                                                      |
| `T3KPreset`                           | The whole preset body and its `schemaVersion`                                     |
| `ChainSnapshot`                       | Stereo setting, branch position, ordered blocks, block settings, embedded models  |
| `Params` / `Param`                    | Parameter IDs and values: gate, pitch, tone stack, balance, spread, pan, polarity |

- A preset is not a whole session. Interface calibration, oversampling, solo,
  input mode, MIDI assignments and window size are not in it. Importing a tone
  never overwrites device settings.
- Sources:
  [PresetFile.h](https://github.com/tone-3000/tone3000-plugin/blob/ef6f178ae1ac6412b55fec6f058d86e640e5aaaf/plugin/include/PresetFile.h),
  [PresetFile.cpp](https://github.com/tone-3000/tone3000-plugin/blob/ef6f178ae1ac6412b55fec6f058d86e640e5aaaf/plugin/src/PresetFile.cpp),
  [ProcessorPresets.cpp](https://github.com/tone-3000/tone3000-plugin/blob/ef6f178ae1ac6412b55fec6f058d86e640e5aaaf/plugin/src/ProcessorPresets.cpp),
  [ProcessorHistory.cpp](https://github.com/tone-3000/tone3000-plugin/blob/ef6f178ae1ac6412b55fec6f058d86e640e5aaaf/plugin/src/ProcessorHistory.cpp)
  and JUCE's
  [ValueTree](https://docs.juce.com/master/classjuce_1_1ValueTree.html).

### Bundle layout

```text
Example.oxpreset                       ZIP file
├── manifest.json                      UTF-8 JSON, checked against manifest.schema.json
├── tone3000/current.t3kpreset         The tone as it is now
├── origins/tone3000-source.t3kpreset  Optional: the original import, never changed
└── lv2/delay/                         Mixed rigs only
    ├── state.ttl                      LV2 state, when the plugin needs it
    └── files/...                      Files the plugin uses
```

- The device stores the same contents as a folder.
- A bundle holds everything needed to restore the preset. Nothing is fetched
  from a network.
- A bundle never contains a plugin program.

### Manifest fields

| Field                              | Rule                                                                                                        |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `format`, `formatVersion`          | Exactly `oxidal.preset` and `1`. Another version is refused, never rewritten.                               |
| `id`, `name`                       | A UUID and a display name. The name is never a path.                                                        |
| `tone3000.instances`               | Zero or more TONE3000 tones, each with an ID, its current file, a profile, an optional role and its origin. |
| `oxidal`                           | `null` for a pure TONE3000 tone. Otherwise the graph, LV2 instances and recall policy.                      |
| `resources`                        | Every file: ID, path inside the bundle, kind, SHA-256 and exact size.                                       |
| `extensions`, `requiredExtensions` | Extension objects keyed by URI. An unknown required extension blocks load, edit and export.                 |

- The schema fixes shapes and limits. The rules on this page apply as well. A
  manifest that passes the schema is not yet a valid preset.
- Not stored: accounts, credentials, computer paths, device identifiers, live
  meter readings, session tokens and any "can export" flag.
- An unknown optional extension is kept but must not affect the sound. It
  blocks TONE3000 export until it is removed in a separate copy.

### The tone and its origin

- The current `.t3kpreset` is the tone. Sliders in the browser are a view of
  it, not a second copy.
- An unedited import keeps its original bytes exactly.
- After an edit, the current file is stored separately from the original.
- A save waits for the audio engine to confirm the change, then stores the
  file for that same revision.
- Changing only LV2 effects never rewrites the TONE3000 file.
- An unknown TONE3000 format can be kept for recovery. It is never played or
  called exportable.
- Model data stays embedded where TONE3000 put it.

### Amp and cabinet roles

A tone can be split into an amp stage and a cabinet stage so that effects can
sit between them.

- `processingRole` is `whole` when absent. `amp` and `cab` are Oxidal roles and
  do not change the TONE3000 file.
- The amp stage leaves out the final DC blocker. The cabinet stage applies it
  once.
- Paired stages need 48 kHz, unless the pair declares oversampling (see
  [scene extensions](#scene-extensions)).
- A split stage can never be exported to TONE3000.
- A combined capture must not be labelled as an amp or a cabinet.

`partition` records how the stages were derived:
`{version, pair, amp, cab, input, controls}`.

| Rule           | Detail                                                                                   |
| -------------- | ---------------------------------------------------------------------------------------- |
| `pair`         | Exactly one amp and one cab from the same source preset, profile and input side.         |
| Version 1      | No EQ change.                                                                            |
| Version 2      | Requires `eq`: one checked six-band block. An edited stage is saved as version 2.        |
| `controls`     | Empty for the defaults, or the complete confirmed set for that stage.                    |
| Which controls | Input and gate on the amp; output and tone stack on the cabinet; each stage's own block. |
| Pitch          | Stays in the amp stage.                                                                  |

- On every load, Oxidal reopens the verified source file and repeats its
  checks. No saved engine state crosses the import boundary.
- An unknown version, missing EQ or an incomplete control set fails before the
  rig loads.
- Saving a stage edit keeps the source bytes unchanged.

### Graph

Nodes are `input`, `output`, `tone3000`, `lv2`, `split`, `merge` and `gain`.

| Rule            | Detail                                                                                                                        |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Connections     | Each joins one output port to one input port. Stereo needs two connections.                                                   |
| Inputs, outputs | One input node and one output node, each mono or stereo.                                                                      |
| Loops           | Not allowed.                                                                                                                  |
| Fan-out         | Through a `split` node only: one input, two or more outputs at unity.                                                         |
| Joining         | Through a `merge` node only: two or more inputs, with a gain for each.                                                        |
| Gains           | Linear, −4 to 4. A negative gain inverts polarity. Nothing is levelled automatically.                                         |
| Path delay      | A `merge` can hold each input back with `inputDelays`, 0 to 10 ms. Needs the `urn:oxidal:path-delays:1` extension.            |
| `gain` node     | One input, one output, one gain. Needs the `urn:oxidal:gain:1` extension.                                                     |
| Completeness    | Every ID is unique, every instance is used once, every input port is connected, every node is on a path from input to output. |

LV2 instances:

- Store the plugin URI, control values by port symbol, state when needed, and
  the files the plugin uses.
- State is stored as Turtle with URI keys. Files resolve only inside the
  plugin's own folder in the bundle. No absolute paths and no links out.
- Control values must be finite and in range. If the state file repeats a
  control, the two must agree.
- `bypassed` is saved. A bypassed effect is still part of the rig and still
  blocks TONE3000 export.
- `recall.tails` asks for `cut` or `preserve`. A loader that cannot preserve
  tails must say so.

Format 1 holds one rig. MIDI assignments, device calibration and audio settings
are stored elsewhere. A rig with no TONE3000 tone and no files is valid if it
has a graph, and an empty rig can be just a connected input and output.

### Scene extensions

Each version adds to the one before. A reader that does not know a required
version must refuse the preset.

| Extension             | Adds                                                                                     | Limit                       |
| --------------------- | ---------------------------------------------------------------------------------------- | --------------------------- |
| `urn:oxidal:scenes:1` | Scenes as path gains.                                                                    |                             |
| `urn:oxidal:scenes:2` | LV2 control values in a scene.                                                           | 32 controls                 |
| `urn:oxidal:scenes:3` | `bypass`: a block on or off in a scene.                                                  | 128 blocks                  |
| `urn:oxidal:scenes:4` | `native_controls` inside a TONE3000 block, and `initial_scene`.                          | 32 controls, LV2 and native |
| `urn:oxidal:scenes:5` | `native_bypass`: a block inside a TONE3000 tone on or off. Optional pair `oversampling`. | 128 bypass targets in total |

- Every scene in a preset sets the same targets, so a result never depends on
  the previous scene.
- A scene change ramps over `fade_ms` while the blocks keep running.
- `native_controls` name the outer TONE3000 node and a parameter such as
  `block:8da9b1:inputGain`. The supported parameters are `inputGain`,
  `outputGain` and `mix`.
- `initial_scene` is applied before audio starts.
- Pair `oversampling` is `1`, `2`, `4` or `8`; both stages must agree.

`urn:oxidal:sleep-branches:1` is separate from the scene version. It lists up
to 32 scene paths that can stop processing while silent:
`{"enabled":true,"branches":[{"branch":"clean","sends":["sendL","sendR"]}]}`.
Each entry names a path and one to eight mono gain nodes at its input.
`GET /api/v1/presets/rigs/{revision}/sleep-plan` previews it for a stored rig.

See [mixed rigs](../mixed-engine.md) and
[scene changes](../lv2.md#scene-changes).

### Checks before loading

Nothing changes the playing rig until every step passes.

```mermaid
flowchart LR
    A[Layout, limits, safe paths] --> B[Schema]
    B --> C[IDs, references, graph, extensions]
    C --> D[Size and hash of every file]
    D --> E[Decode the tone and LV2 state]
    E --> F[Prepare off the audio thread]
    F --> G[Explicit load]
```

| Limit                      | Value                                    |
| -------------------------- | ---------------------------------------- |
| Manifest                   | 1 MiB                                    |
| Files                      | 4,096                                    |
| One file                   | 256 MiB                                  |
| All files, uncompressed    | 1 GiB                                    |
| Nesting in tone and state  | 64 levels                                |
| TONE3000 file inspected    | 32 MiB                                   |
| NAM instances, graph nodes | No fixed count. Processing load decides. |

- Refused: duplicate JSON keys, numbers that are not finite, unlisted entries,
  missing files, paths that differ only by case, absolute paths, `..`, links,
  device files, encrypted entries, and ZIP methods other than Store and
  Deflate.
- Limits are enforced while unpacking, not afterwards.
- A matching hash proves the file is intact. It does not prove the file is
  compatible.
- The first edit to an imported tone creates a new Oxidal ID. Later saves keep
  it. "Save as" creates another.
- A save stores everything or nothing.

### Storage

- `BundleStore` keeps each revision in a folder named by the SHA-256 of its
  manifest. A revision never changes.
- A revision is written to a private folder, synced, then renamed into place.
  An interrupted write is never listed.
- If an error follows the rename, the new revision may exist. Read it again
  before retrying.
- Reads refuse missing or extra entries, links and changed bytes.
- The storage folder is trusted application storage. It is not a defence
  against another program writing to it at the same time.

### Examples and tests

[Pure edited](examples/pure-edited.json),
[mixed delay](examples/mixed-delay.json),
[Fuzz and Wah scene](examples/fuzz-wah-scene.json),
[compatible copy](examples/compatible-copy.json) and
[LV2 only](examples/lv2-only.json).

The examples are manifests only. Their hashes are placeholders and their
plugin URIs name no real plugin, so they pass the schema and fail a full load.

| Command                        | Checks                                                                                       |
| ------------------------------ | -------------------------------------------------------------------------------------------- |
| `pnpm presets:check`           | The schema, the examples and the shared [test cases](conformance.json).                      |
| `cargo test -p oxidal-presets` | The same cases in Rust, plus duplicate keys, routing, loops, limits and a 100-tone document. |

These check documents. They do not measure how many tones a device can play.

### Before format 1 is final

| Area            | Evidence still required                                                                               |
| --------------- | ----------------------------------------------------------------------------------------------------- |
| TONE3000 files  | Both framings, damaged headers, unknown fields, and the full factory preset set.                      |
| Tone fidelity   | Unchanged bytes when nothing is edited; every setting; audio compared with the pinned build.          |
| Mixed rigs      | Serial and parallel routing, LV2 state and files, missing plugins, a failed load leaving audio alone. |
| Export          | Originals unchanged, mixed rigs blocked, removal preview, new copy ID.                                |
| Bundle failures | Wrong hash, unsafe paths, size limits, links, interrupted save.                                       |
| Boundaries      | Device settings untouched; no credentials or programs in a bundle; restore with no network.           |

After format 1 is final, its meaning does not change. A different shape needs a
new `formatVersion` and a copy step that keeps the input until it finishes.

## Returning a preset to TONE3000

Export and sync are a draft. Nothing here is implemented yet.

A preset can be exported only when all of these hold. The result is worked out
each time and never read from a saved flag.

| Condition             | Detail                                                                        |
| --------------------- | ----------------------------------------------------------------------------- |
| One whole tone        | Exactly one TONE3000 instance, in the `whole` role, fully decoded.            |
| No Oxidal processing  | `oxidal` is `null`. No graph, LV2 effect, bypass, mix or routing of Oxidal's. |
| No unknown extensions | Nothing that could affect the sound.                                          |
| Nothing lost          | Every setting can be written by the TONE3000 format. No approximations.       |

- Export writes only the current `.t3kpreset`. An unedited tone exports
  identical bytes.
- Export is "Save as". It never overwrites the imported source.
- Sync repeats the full check immediately before sending, against the same
  saved revision. A mixed preset fails before any data is prepared.
- Proposed reason codes, not implemented: `UNSUPPORTED_FORMAT`,
  `INVALID_RESOURCE`, `UNSUPPORTED_NATIVE_STATE`,
  `MULTIPLE_TONE3000_INSTANCES`, `HOST_PROCESSING_PRESENT`,
  `UNKNOWN_EXTENSION`, `UNSUPPORTED_PLUGIN_FEATURE` and `REVISION_CHANGED`.

### Make a compatible copy

Removing Oxidal's processing is a conversion you choose. It is not a way
around the export check.

1. Choose the preset and, if it has several tones, the one to keep.
2. Review everything that will be removed: effects (including bypassed ones),
   routing, gains and extensions. The result can sound different.
3. Oxidal creates a new preset with a new ID. The tone's file is unchanged and
   `oxidal` is `null`. The original mixed rig is untouched.
4. The copy is checked in full.
5. The copy is saved. Only then can it be exported, if it passes.

Renaming a file's extension never makes it a TONE3000 preset.

## The Library on the device

These records live beside the presets and never change a preset's bytes. A
[Library backup](../library.md#library-backup) holds them all.

| Record                      | File or route                                                      |
| --------------------------- | ------------------------------------------------------------------ |
| Labels, order, set list     | `library.json`, `/api/v1/presets/catalog`                          |
| Descriptions and categories | `preset-details.json`, `/api/v1/presets/details`                   |
| Named block settings        | `presets/block-settings-v1.json`, `/api/v1/presets/block-settings` |
| Saved artwork               | `/api/v1/presets/{id}/artwork`                                     |

Every update carries the revision it read. An old revision returns `409`.

### Labels, order and removal

- A Library label does not rename the TONE3000 preset inside the file.
- Order is independent of MIDI assignments.
- Removing an entry hides it. Its files stay, so rigs that use it still work.
  **Restore** brings it back.
- `library.json` has no limit on entries, and is replaced atomically. A file
  over 256 MiB counts as damaged.

### Set list

- One order covers imported presets, saved copies and mixed rigs.
- New presets are added at the end. Archived entries keep their place and are
  skipped.
- Each entry reports `in_set_list`. Presets in **Mine** are members unless
  taken out. Factory sounds join by reference and are not copied.
- `Move` and `Place` reorder members. Reordering is also available with drag
  handles, **Move up** and **Move down**, and arrow keys.
- `starter` adds a starting set once, after any existing members.
- `duplicate` saves "Name copy" as a new preset in Mine, with its details,
  MIDI assignments, boosts and measured levels.
- Saving again carries membership and MIDI assignments to the new revision.

### Named versions

- A preset family is identified by its kind and the hash of its first content.
- Every preset starts with a **Main** version. A family holds up to 64.
- Copying a version starts from that version's bytes.
- The last version and the current default cannot be removed.
- `GET /api/v1/presets/catalog/{kind}/{first}/versions` lists them.
- Each edit carries a request ID. The last 32 are remembered, so a repeated
  request returns its original reply.
- Saving the bytes of an older revision restores it in the same place, with
  the current label.

### Permanent deletion

```mermaid
flowchart LR
    P["Preview<br/>GET /presets/removal"] --> C["Confirm with the preview token"]
    C --> S[Files moved to a transaction folder]
    S --> J[Journal synced]
    J --> D[Files removed]
```

- A preview never plays or stops audio.
- Deletion is refused while the preset is playing, loading, kept ready or
  being exported.
- Separate NAM and IR files are kept by default. `delete_models` removes them
  only when nothing else uses them.
- A stale preview must be reviewed again. A write with an uncertain result is
  not retried automatically.
- At start-up, an unfinished deletion is undone and a committed one is
  completed, before any audio starts.
- Tests simulate an interrupted process. Power loss on a real device has not
  been tested.
- Limits for the model check: 32 MiB of model information, 65,536 collection
  links and 1,024 candidates. Above these, only the preset is deleted.

### Descriptions and categories

| Field       | Limit                                    |
| ----------- | ---------------------------------------- |
| Description | Plain text, 4,000 characters             |
| Categories  | 16, of 48 characters each, ignoring case |

- Editing uses Save and Cancel. A failed save keeps your draft.
- A copy inherits its source's details and records a credit to the source.
- Deleting a preset removes only that preset's details.

### Named block settings

- In Library, open **Edit without playing**, open an Oxidal effect's Settings
  and choose **Named settings**.
- **Save as new** captures the effect's controls. **Apply to draft** changes
  that one block.
- Bloom, Echo, Motion, Sustain and Moment also offer **Named settings** on a
  playing rig. **Apply to playing block** sends all values as one change, and
  the previous values return if it fails.
- Each record has an ID, a name, the plugin URI and values by port symbol.
  Mono and stereo versions of an effect keep separate records.

### Artwork

- A preset can name pictures for its blocks. **Save artwork offline**
  downloads them to the device once. It never changes the sound.
- Later views use the saved copies and contact no one.
- Only the address already inside the preset is fetched. The browser cannot
  supply one.

| Limit             | Value                                        |
| ----------------- | -------------------------------------------- |
| Source            | Public HTTPS, no redirects                   |
| Download          | 4 MiB                                        |
| Image             | PNG, JPEG or WebP, up to 4,096 pixels a side |
| Stored as         | PNG, up to 384 pixels                        |
| All saved artwork | 256 MiB                                      |

To test a real download with your own preset:

```sh
OXIDAL_ARTWORK_PRESET=/path/to/your/preset.t3kpreset cargo test -p oxidal-api \
  --test http source_artwork_download -- --ignored --nocapture
```
