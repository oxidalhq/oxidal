<!--
SPDX-FileCopyrightText: 2026 Richard Sentino
SPDX-License-Identifier: AGPL-3.0-only
Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.
-->

# AI assistants

Claude Code, Codex and other AI programs can use Oxidal while you play: find gear, explain a rig
and build presets from what you describe. They run on your computer and connect
to the device over your own network. Oxidal contains no AI of its own.

## Connect a program

1. Open **Settings → AI assistants** and turn on **Allow AI assistants**. It is
   off until you do.
2. Choose **Add an assistant**, then the program and what it may do.
3. If this is the first time on that computer, install the
   [device certificate](device-service.md#device-certificate).
4. Copy the command, paste it in a terminal on that computer and start the
   program. The page says when it is connected.

With **Look**, try asking “What clean presets do I have?” With **Create**
or **Play**, try “Build me a clean preset with four scenes for clean,
rhythm, dirt and lead.” The preset prompt appears with Create and Play.
Every level can ask for an explanation of the sound. With Create, open the
new preset from **Mine** to try it.

A connected program can read Oxidal's own guide: how to turn a request into a
sound, prepare a song, check a set and compare sounds. Its `guide` tool opens
the pages, and `start` is the first. If a program works without it, ask it to
read the Oxidal guide first.

### Install the skill

The skill holds the same guide on your computer, so your program knows when to
use Oxidal and how to work with it. It follows the open
[Agent Skills](https://agentskills.io) format. Oxidal hands it out itself, in
the version that matches the device.

1. Install the [device certificate](device-service.md#device-certificate) if
   this is the first time on that computer.
2. In **Settings → AI assistants → Oxidal skill**, choose **Claude Code**,
   **Codex** or **Other** and copy the command.
3. Paste it in a terminal on that computer. It says “Oxidal skill installed”.
4. Start a new chat.

Paste the command again after an Oxidal update. It replaces the pages with the
new ones. To remove the skill, delete the folder `oxidal-presets` from where
your program looks:

- **Claude Code:** `~/.claude/skills`, or `skills` in `$CLAUDE_CONFIG_DIR`.
- **Codex and the others:** `~/.agents/skills`. The makers' own pages name this
  folder for [Codex](https://learn.chatgpt.com/docs/build-skills),
  [Cursor](https://cursor.com/docs/skills),
  [Gemini CLI](https://geminicli.com/docs/cli/skills),
  [Kimi Code](https://www.kimi.com/code/docs/en/kimi-code-cli/customization/skills.html),
  [OpenCode](https://opencode.ai/docs/skills) and
  [Qwen Code](https://qwenlm.github.io/qwen-code-docs/en/users/features/skills/).

[GitHub Copilot](https://code.visualstudio.com/docs/agents/reference/agent-skills-reference)
reads `~/.copilot/skills`, so copy the folder `oxidal-presets` there. A program
without skills still gets the same pages through the `guide` tool.

The command works in a macOS or Linux shell or Git Bash. It holds no key. The
skill comes from `/mcp?skill`, which answers only while **Allow AI assistants**
is on.

### Terminal or desktop app

Claude Code and Codex share their settings between the terminal and the desktop
app, so one paste sets up both.

| Program | In the terminal            | In the desktop app                                                               |
| ------- | -------------------------- | -------------------------------------------------------------------------------- |
| Claude  | Paste, then start `claude` | Paste in a terminal, reopen the app and use its **Code** tab, not ordinary chats |
| Codex   | Paste, then start `codex`  | Paste in a terminal, reopen the app and type `/mcp` to check                     |

The Codex command works in a macOS or Linux shell or Git Bash with the
Codex command-line app installed. It uses `$CODEX_HOME/config.toml` when you
set that directory and `~/.codex/config.toml` otherwise. Run it in the same
environment you use to start Codex.

### Other programs

Choose **Other** for any program that supports MCP over HTTP, also called
Streamable HTTP. After you create the key, pick your program from the list:

| Program        | What the page gives you                   |
| -------------- | ----------------------------------------- |
| Cursor         | Text for `~/.cursor/mcp.json`             |
| Gemini CLI     | A command for the terminal                |
| GitHub Copilot | Text for `~/.copilot/mcp-config.json`     |
| Kimi Code      | Text for `~/.kimi-code/mcp.json`          |
| OpenCode       | A command for the terminal                |
| Qwen Code      | A command for the terminal                |
| Any program    | Settings text that most programs can read |

A program that asks for each part needs:

| Part   | Value                                          |
| ------ | ---------------------------------------------- |
| Type   | HTTP or Streamable HTTP                        |
| URL    | `https://oxidal.local/mcp`                     |
| Header | `Authorization`, with the value `Bearer <key>` |

Ollama runs a model but does not connect to MCP by itself. Connect the program
you chat in. A small local model may choose the wrong tools, so start with
**Look**. Sounds have been built with Claude Code and Codex only. Gemini CLI has
been connected and lists the skill. The other steps follow each maker's own
instructions and have not been tried.

## What it may do

| Access | What it adds                                                                                                          |
| ------ | --------------------------------------------------------------------------------------------------------------------- |
| Look   | Reads the rig, library, settings and taste notes. Can request audio clips and measurements                            |
| Create | Saves and edits presets in **Mine**, archives AI presets, measures scenes, prepares songs, adds notes and keeps takes |
| Play   | Changes playback, records dry guitar, saves live edits, runs Morph and changes the settings below                     |

- **Titles:** say what a new preset should be called and it gets exactly that
  name. Without one, the program names it for its sound. You can rename it in the
  Library at any time.
- **Songs:** ask for a backing track without the guitar and give the chords.
  Oxidal splits the song itself and joins the track and the chord sheet to the
  preset. A program can also
  [send a song from your computer](#send-a-song-from-your-computer).
- **Notes:** ask for a note on a scene, which Gig Mode shows, or on the rig's
  map. A program adds notes and keeps the ones you wrote.
- **Morph:** ask for a smooth move between two scenes, hold it halfway, or save
  it for a footswitch. [Morph](morph.md) explains what moves.
- **Set list:** presets that a program makes stay out of your set list until you
  ask for them there.
- **Save:** a program can save the knobs you turned as a new version of your
  preset.
- **Everyday controls:** tempo, metronome, backing player, set list, levels,
  transpose, tuner, room EQ, guitars, switches, MIDI, bank and the start-up
  preset.
- **Stays with you:** Wi-Fi, passwords, the audio interface, storage, updates,
  installing effects, TONE3000 and deleting.
- Factory and TONE3000 presets are copied to **Mine** before editing.
- **Create** can also remember a preference in your taste notes. Ask the
  assistant to record only preferences you explicitly choose to keep.
  It can read existing notes while Protect is on. Saving a new note requires
  a connection to Oxidal with Protect off.
- What a program hears or measures only narrows the choice. Your ears decide.
- Programs use only gear that is already on the device.
- At every level your program can receive names, settings and clips. A
  program using a remote model may send these and your messages to its AI
  provider. Check the program's data settings before connecting it.

### Send a song from your computer

Ask, for example: "Put this backing track in Oxidal and make scenes for it". The
program needs **Create** and must be able to run commands on the computer that
has the file, as Claude Code, Codex and Gemini CLI can.

- WAV and MP3, up to 2 GiB each. Six files at a time.
- The file goes straight from your computer to Oxidal. It does not pass through
  the conversation or the AI company.
- The command holds a code for that one file, never your key. The code stops
  working when you turn off **Allow AI assistants**, remove the program or
  restart Oxidal.
- If the connection drops, ask the program to continue. It goes on where it
  stopped.
- Oxidal says when it already has the same file, and keeps one copy unless you
  want two.
- Stems you made elsewhere can be sent as separate parts and joined into one
  song, so that Oxidal does not have to split it.
- The song appears in the Player under **Backing tracks**. A program cannot
  remove it. Protect refuses new songs.
- A guitar recorded without an amp can be sent as a dry take. It appears in
  **Library → DI and reamps**, at the level it was recorded, and works for
  listening and comparing like one recorded on Oxidal.

## Let it listen

A program can play your own dry guitar through any saved preset in the
background and measure the result: lows to fizz, punch, width, noise and how
long it rings out. What you are playing is not touched.

1. In **Library → DI and reamps**, choose **Record DI** and play for 10 to 15
   seconds: soft and hard, chords and single notes, with a short pause. A
   program with **Play** access can also start this recording for you.
2. Ask, for example, "Compare my last three presets with my own guitar", "Is my
   lead too harsh?" or "Bring this closer to the guitar in that song". The song
   has to be split into six parts first.

A program that accepts audio can use the processed take. Otherwise ask for
measurements and a picture of the sound. With **Create** or **Play**, ask
“keep that take” to save it in **Library → DI and reamps**, where you can play
it and download it as WAV.

The newest recording is used unless you name another. Without one, Oxidal plays
its test phrase. A song's guitar part is a guide, not an exact target: it holds
other notes, studio processing and traces of other instruments.

A take recorded on Oxidal keeps its real level, and any other recording is set
so that its hardest peak is at −18 dBFS, where
[Measure strum](audio.md#guitars) puts a hard strum. A very quiet file is
raised by 24 dB at most. Ask, for example, "Does the gate still open when I play
softly?" to have the same recording played softer. The answer names the peak
that went into the preset. A blind audition does not do this: it plays an
imported recording at its own level.

Over HTTP, `POST /api/v1/listen` takes `playing_db` from −24 to 6 for a preset.
The default is 0. The answer has the peak of the passage that was played, after
the trim and `playing_db`, as `input_peak_dbfs`.

## Compare three sounds

Open **Library → DI and reamps → Blind audition**. Use a clean dry recording.
Select a two to twenty second excerpt. Label the guitar, pickup, tuning, input
level and what you played. Try soft and hard picking, chords, and a sustained
note followed by a pause. Also try muted rhythm, bends, fast notes, rolling off
the guitar volume and swells. A clipped, invalid or silent passage needs a
different range or another recording. The device remembers the last 64
passage labels for reuse. It never copies or deletes the dry recording.

Choose an original sound and two alternatives. Each can be a saved preset or
one of its scenes. Oxidal prepares one take at a time without loading the rig.
The browser loops all three from the same position. Switch between **A**,
**B** and **C**. Only the previews are level matched. The integrated loudness
target is at most −20 LUFS, reduced if needed to leave 1 dB of sample peak
headroom. A loudness reading cannot tell you which sound feels better.

Choose a letter, a tie or none, then reveal the sounds. A vote belongs to
this comparison until you explicitly save it with your guitar, context and
reason. Review and correct a preference or an earlier note, forget one entry
or confirm a reset of all taste notes. Keeping a sound creates a new preset
in **Mine** with its original settings. Select individual scenes for a smaller
copy. **Discard comparison** removes the previews and local vote. It leaves
saved copies, saved preferences, source recordings and the current rig alone.

### Control the comparison from MCP

With **Create** or **Play**, call `audition` with `action` set to `status` for
sound and recording IDs. Use `inspect` to check the passage before `start`.
Pass the original first in the three sounds. Use `status` until the comparison
is ready and ask the player to listen on the device page. This tool returns
measurements and settings after reveal. It does not attach recordings.

Use the comparison ID for `cancel`, `retry`, `vote`, `reveal`, `keep`,
`save_preference` and `discard`. Use the saved note ID as `preference` for
`correct` or `forget`. Ask the player before passing `confirm: true` for
a vote, reveal, keep, discard, preference change or `reset`. A session
checkpoint cannot undo these changes. During an open editing session, explain
the consequences before passing `confirm_consequences: true`.

There is one shared device comparison. After a restart, reopen it to continue.
Prepare again if a saved version, recording, effect or render setting changed.
Matching renders can be reused. A new round shuffles the letters and clears
the previous vote. The local cache is limited to three stereo renders of up to
32 MiB each. Cancel a running job before starting another. Keeping or
discarding clears the preview files.

## From a comparison to a set

These four MCP tools need **Create** or **Play**. Use them on saved material. A
proposal leaves the playing rig alone. Use **Play** for a timeline save or a
live change. Keep a session checkpoint before applying changes.

### Explore and repair sounds

After revealing an audition, open **Tone Explorer**. Pick a measurement and
set a minimum or maximum to narrow the list. Both axes use the range of the
three takes. A missing attack, sustain or other reading stays unknown. The
effect and capture count gives a rough idea of complexity. Check the actual
processing load on the device before performing.

Use `tone` with `explore` for distances from the original. Use `match` for up
to four sections, each labelled with a revealed take or a song passage. Report
the differences and missing measurements alongside the rank. A mixed song,
layered guitars or a different performance can change the result. Listen to a
blind shortlist before deciding. Preview gain belongs only to playback.

Use `compare` for two revisions and `repair` for one proposed change. Supply
the current comparison ID and letter. Use `combine` for compatible scenes or
`family` for alternative recipes using installed gear. Treat descriptions from
a photo as guesses. Confirm the signal order with the player. Review the
recipe, then use the preset tools to check and build a copy. Recipes contain
references to gear. They do not include the capture files.

Use `photo` with a list of `observations` from the picture. For each item give
its `kind` and a short `query`. Review suggested installed gear and confirm each
`choice` before building. Use `export` with a saved `revision` to share the
settings. The recipient must supply the referenced gear.

Use `mix` with song sections to identify frequencies where the backing may
cover the guitar. Band overlap alone cannot establish audibility. A measured
device cost requires a live observation of the same unchanged sound and scene.
Leave unknown costs out of performance decisions.

### Arrange and review a rehearsal

1. Call `arrange` with a song ID. Keep the returned snapshot. Check the first
   beat, time signature, tempo changes and uncertain sheet sections with the
   player. One guitar stem cannot isolate individual guitar parts.
2. Preview a draft with sections, repeats or a copied range. Inspect the cues
   on either side of a transition. Count-in times, marker names and repeat
   links describe the draft. Saving writes the resulting timeline cues and
   Follow setting. Check preloading with `performance` before relying on Follow.
   Use `morph_to` for a smooth change from an explicit base scene to a
   compatible target. Start with the exact saved preset and base scene loaded.
3. Use the reviewed `timeline_args` with `timeline` on a Play connection.
   Refresh and review again if another editor changed the revision. To go back,
   supply the earlier snapshot to `arrange` as `restore` and review the proposed
   changes before saving. A transition preview describes the states. Listen
   separately to check the fade and tails.
4. Use `gig` with `check` for set order, unavailable sounds, fallback options
   and controller coverage. Verify each proposed mapping with MIDI Learn.
   Follow the five `soundcheck` steps while monitoring the live device.
   Room acoustics and absent meter readings stay unknown.
5. Use `review` for sampled history and any separately observed events. Check
   the time range and source of each observation before selecting adjustments.
   Selected changes remain proposals. Use `maintenance` to inspect library
   issues. Nothing is removed automatically.

Limit a soundcheck step with `from_ms` and `to_ms`. Use `keep_recorded` with
the event IDs from a review to list adjustments for the player to consider.
The device samples changes. Fast events can merge and only the latest MIDI
outcome is available. A different sound may indicate a manual override.
For a model scan, set `scan_models` and continue with the returned cursor
in `after`.

### Practise and resume a comparison

Use `practice` with `coach`, a dry passage and a tempo in BPM. Play one clearly
picked note per beat. Set `offset_ms` to the first expected beat. The count-in
times are relative to beat one. Compare up to eight additional passages of the
same length. Review the timing offsets and differences in picking strength.
A low-confidence take gets no score. The speed suggestion and best take are
optional. Accents and recording latency can change these readings.

Pass `take_index` to plan the next exercise around a particular take. Zero is
the first passage and one is the first alternative. Set `next_bpm` to override
the suggested tempo. The `next` result gives the selected recording, position,
tempo and count-in. The original scores and `best_index` stay intact. Coaching
does not change playback or overwrite a recording.

Use `start` with a labelled dry passage and one to twelve `rounds`. Each round
contains the original and two alternatives, identified by revision and
optional scene. Agree on all three budgets before starting.

- `max_candidates` counts all three positions in each round, including repeats.
- `max_bytes` reserves eight bytes per stereo frame per take. The allowance
  accumulates across rounds even when the device can reuse a result.
  Queued previews loop the selected passage. The device still measures the
  effects tail after the passage without storing it in the queue.
- `max_seconds` measures elapsed time from the start, including listening,
  pauses and restarts. Resuming preserves the original deadline.

Use `status` to follow progress. Use the current comparison ID to cancel
rendering or resume an interrupted round. Active performance takes priority.
After voting and revealing through `audition`, review the shortlist and keep
any wanted copy before `next` replaces those previews. Save the final report
before discarding the comparison. Discard removes the queue and previews.
The original recordings and saved copies remain. Rendering stays local.

## Review and restore a session

With **Create** or **Play**, ask the assistant to start a session before
editing. Changes take effect as they are saved. A checkpoint marks a place
you can return to. Each connection has its own session, even when two
assistants use the same program. Finish the session before removing the
connection. A new connection cannot resume the old one.

1. Ask “Start a session and make a checkpoint before changing the lead scene.”
2. After the edit, ask “Show me what changed and what would stay if we undo it.”
3. Choose whether to keep the current work, undo changes since a checkpoint,
   or discard the session's reversible changes. Ask to see the new preview if
   anything changed in the meantime.

A saved version can restore a previous sound and scenes while keeping the
version history. A newly created preset can move into the archive. Notes
and links are checked individually. If the current sound, version, related
assignments or affected item no longer match, Oxidal preserves the new work
and reports a conflict. Review each conflict before trying again. To finish
with the remaining edits in place, choose **Keep**.

Recordings, transfers, saved takes, new mixes, stems, sheets, preference
notes and live playback may remain. Oxidal lists permanent effects for
review. It never deletes a reused asset. A session cannot bring back an
unsaved knob setting after the playing rig changes. Use live Undo first.

### Instructions for connected programs

- Call `session` with `action` set to `begin`, then `checkpoint` with an
  optional name. Save the returned checkpoint ID. Only one session can be
  open per connection. Use `status` to find it after a restart.
- In an open session, a request that changes what is playing, records the
  player or saves a taste note is refused until the player agrees. Explain the
  effect that the refusal names, then pass `confirm_consequences: true`. A
  refused request does not count as the player's agreement.
- Saving a preset without `play`, listening to presets and adding a song need no
  such agreement. The answer says in `after_undo` what stays after a restore.
- Call `preview` with a checkpoint ID for a checkpoint undo. Omit the ID
  for a full review. Show the player the affected items, revisions and
  conflicts. A conditional preset depends on restoring its links first.
  Oxidal rechecks all links before changing the sound. Send the returned `review` ID with `undo`, `discard` or `keep`
  only after the player chooses. A new edit invalidates the review.
- After an interruption, ask for `status`. When the state is `restoring` or
  `blocked`, use `preview` and then `resume` with the new review ID. Oxidal
  checks existing values before writing. For an unconfirmed original save,
  inspect the device directly before repeating it. Review-only entries
  require separate action by the player.
- The `timeline` tool takes the source song or mix ID. Read the returned
  timeline first. Only **Play** can send `save` during an open session.
  Include the reviewed revision as `expected`, the complete `changes` list
  and the `following` switch. A rendered mix shares its song's timeline.

Session records are local. Finishing a session clears the stored changes.
They include earlier notes and clip settings while a session is open.
The development client keeps its records in the local Oxidal configuration
folder and checks the device address when reopening them.

## Try sounds while you play

With **Play** access, keep the Rig open and ask for changes. A knob move is heard
at once, can be undone and is not saved. A saved edit plays after a few seconds,
with a short silence, and stays on the same scene.

Ask the assistant to preview Undo to see the last live adjustment and the
value it would restore. Each confirmed `adjust` returns a checkpoint. Pass
that checkpoint to `undo` to check that the same adjustment is still last.
Each assistant connection has its own history. Without a checkpoint, Undo
targets the latest adjustment on that connection. A change by another
program can still prevent Undo.

Oxidal checks the playing session, preset, scene, control revision and knob
value again before writing. An intervening edit in the Rig, even on a
different knob, stops Undo because two edited scenes can both appear unnamed.
If a change was accepted but could not be confirmed, check the rig before
trying again. This history covers live adjustments only and ends when the
assistant service restarts. Use a saved session for library edits.

While you try edits, your other loaded rigs are set aside so that each one starts
quickly. Ask for them back when you are done. With many rigs that can take half a
minute of silence, so do it before you play for others. If Oxidal restarts first,
load them again from the [Gapless Bank](library.md#gapless-preset-switching).

## Which address

| Address                      | When                                                 |
| ---------------------------- | ---------------------------------------------------- |
| `oxidal.local`               | First choice                                         |
| The address your router gave | When the name is not found. The router can change it |
| `10.42.0.1`                  | When the computer is on Oxidal's own hotspot         |

The program and Oxidal must be on the same network. The Claude website and phone
app connect from the internet, so they cannot reach a device at home.

When Oxidal and the program run on the same computer, open Oxidal at
`http://127.0.0.1:3210`. The command then needs no certificate.

## When it does not connect

| What you see                         | What to do                                                                                                                             |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| "Command not found: claude"          | You have only the desktop app. Install Claude Code for the terminal once, then paste again. The app uses the same connection           |
| "Refused" on a Mac                   | In **System Settings → Privacy & Security → Local Network**, turn on the program or your terminal app                                  |
| Something about a certificate        | Install the [device certificate](device-service.md#device-certificate), then open a new terminal. Do not turn certificate checking off |
| The name is not found, or a time-out | Check that both are on the same network, not a guest network, and turn off any VPN. Then choose another address                        |
| "Needs a key", or 401                | The key was removed or AI assistants are off. Add the program again                                                                    |
| Connected, but Oxidal is unknown     | Close the program and start it again                                                                                                   |

## Keys

Each program has its own key, up to 20. The device stores only a digest, so it
shows a key once. **Remove** stops that key at once. Turning off **Allow AI
assistants** stops them all and keeps the keys for later.

The connection is `/mcp` on the device's HTTPS address. It uses the
[Model Context Protocol](https://modelcontextprotocol.io) and asks for the key
instead of the browser password, on every request.
