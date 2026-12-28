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

Then ask in your own words, for example: "Build me a clean preset with four
scenes: clean, rhythm, dirt and lead."

### Terminal or desktop app

Claude Code and Codex share their settings between the terminal and the desktop
app, so one paste sets up both.

| Program | In the terminal            | In the desktop app                                                               |
| ------- | -------------------------- | -------------------------------------------------------------------------------- |
| Claude  | Paste, then start `claude` | Paste in a terminal, reopen the app and use its **Code** tab, not ordinary chats |
| Codex   | Paste, then start `codex`  | Paste in a terminal, reopen the app and type `/mcp` to check                     |

The Codex command is for macOS, Linux and Git Bash. It adds the connection to
`~/.codex/config.toml`.

### Other programs

Choose **Other** for any program that supports MCP over HTTP, also called
Streamable HTTP. The page gives commands for Qwen Code and Kimi Code, and
settings text for the rest. A program that asks for each part needs:

| Part   | Value                                          |
| ------ | ---------------------------------------------- |
| Type   | HTTP or Streamable HTTP                        |
| URL    | `https://oxidal.local/mcp`                     |
| Header | `Authorization`, with the value `Bearer <key>` |

Ollama runs a model but does not connect to MCP by itself. Connect the program
you chat in. A small local model may choose the wrong tools, so start with
**Look**. Oxidal has been tried with Claude Code and Codex only.

## What it may do

| Access | What it adds                                                                                              |
| ------ | --------------------------------------------------------------------------------------------------------- |
| Look   | Reads presets, captures and effects, and listens to presets. Changes nothing                              |
| Create | Saves new presets in **Mine**, edits your own, prepares songs                                             |
| Play   | Loads presets, switches scenes, turns knobs and runs Morph while you play, and changes the settings below |

- **Songs:** ask for a backing track without the guitar and give the chords.
  Oxidal splits the song itself and joins the track and the chord sheet to the
  preset. Add the song in the Player first, because a program cannot send audio.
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
- Factory presets are never changed. A program that wants to change one makes a
  copy in **Mine**.
- What a program hears or measures only narrows the choice. Your ears decide.
- Programs use only gear that is already on the device.
- What you type goes to the company behind the program, with the names and
  settings that the program reads from Oxidal and the clips it listens to. Part
  of a song is sent as sound only when you ask to compare with it.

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

Codex can take in sound, so it gets the processed take itself. Claude cannot
hear, so it gets measurements and a picture of the sound. Ask "keep that take"
to save it in **Library → DI and reamps**, where you can play it and download it
as WAV.

The newest recording is used unless you name another. Without one, Oxidal plays
its test phrase. A song's guitar part is a guide, not an exact target: it holds
other notes, studio processing and traces of other instruments.

## Try sounds while you play

With **Play** access, keep the Rig open and ask for changes. A knob move is heard
at once, can be undone and is not saved. A saved edit plays after a few seconds,
with a short silence, and stays on the same scene.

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
