# Capacity and buffer size

Figures measured on one Raspberry Pi 5 with a Hotone Jogg USB interface at 48 kHz.
They are guidance for that hardware, not product limits or a guarantee. Oxidal
does not impose a NAM count. A more powerful Linux computer can run larger rigs;
interfaces, supplies, cooling and other loads also change the result.

## Switching between prepared rigs

The audio thread pays for every native NAM instance in the playing rig at once,
unless its branch sleeps. A ready preset that is not playing is loaded and takes
memory but is not rendered. Count instances, not blocks.

These tests counted NAM instances across prepared rigs. At 256 frames,
the Pi switched 39 times between 14 rigs containing 15 lightweight instances
in 45 seconds with the output muted. It missed no deadlines. The tests below
measure switching capacity. For simultaneous processing, see the A2 results.

| Buffer     | Time per buffer | Prepared instances that passed |
| ---------- | --------------- | ------------------------------ |
| 256 frames | 5.33 ms         | 15 across 14 rigs              |
| 128 frames | 2.67 ms         | 6                              |
| 64 frames  | 1.33 ms         | 3 (4 usually, not reliably)    |

Heavier models cost more than the lightest ones, so a set of large A2 models fits
fewer instances than these figures. At 256 frames, 7 instances from heavy presets
fit and 10 did not.

## A2 models playing together at 96 frames

Measured 2026-11-14 at 96 frames × 3 periods (2.0 ms per buffer) with Oxidal
sounds that use TONE3000 A2 captures, outputs muted, 45 to 90 s per run:

| NAM size | Ran cleanly     | Failed                  | Peak at last pass |
| -------- | --------------- | ----------------------- | ----------------- |
| A2 Full  | 5 (3 of 3 runs) | 6 (one xrun), 8         | 1.82–1.89 ms      |
| A2 Lite  | 7 (2 of 3 runs) | 8 (deadline misses), 11 | 1.93–1.96 ms      |

Each block that uses a capture is its own instance, even when two paths use the
same capture. The conservative Raspberry Pi planning profile uses 4 A2 Lite or
3 A2 Full instances per preset at 96 frames, which leaves room for effects. The
Library warns above that planning figure but still allows download, build and
playback. Larger presets are valid and may suit faster Linux systems. Keeping
two large presets ready together can exceed the measured Pi figures at 96
frames; try a larger buffer and watch DSP and xruns.

## How many effects

Effects cost far less than NAM. One NAM followed by up to 32 stereo effects ran
cleanly at 128 and 64 frames. Effects before the amp, reverbs only and parallel
branches (up to 16 effects) also ran cleanly. Each effect costs roughly 20 to 70 µs.
Reverbs and parallel branches cost the most.

## The Load reading in the Rig

The Rig adds the model blocks (NAM and IR) of every TONE3000 preset that plays,
read from the preset files and leaving out their empty insertion slots, and
compares the total with a guide for your saved audio buffer. Nothing shows until
the total passes the guide, so a regular chain stays quiet. Passing it shows
**Load** beside CPU in the right margin, as a multiple of the guide, and it stays
there while audio is stopped so you can trim. While the rig is over the guide, a
path's routing panel adds how many of the total blocks that path carries, for
example "Path 2 of 9 · 4 of 30 blocks". The reading never blocks importing,
editing or playing. A saved bypass takes a preset out of the total.

### What the guide is built from

Measured on one Raspberry Pi 5 with the Hotone Jogg at 48 kHz, 2026-12-19, with
the nine TONE3000 v0.0.14 factory presets (30 models) as parallel paths and
every path rendering:

| Buffer     | Callback time (median) | Buffer time | Share of the buffer | Result                                            |
| ---------- | ---------------------- | ----------- | ------------------- | ------------------------------------------------- |
| 64 frames  | 2,263 µs               | 1,333 µs    | 170%                | Fails before it settles                           |
| 128 frames | 3,125 µs               | 2,667 µs    | 117%                | Fails: "Rig PCM made no progress for two seconds" |
| 256 frames | 4,811 µs               | 5,333 µs    | 90%                 | Runs, with about one callback in three too late   |

The three points fit a fixed cost of about 48 µs per model per callback plus
0.44 µs per model per frame. The guide keeps the total at 60% of the buffer's
time: 10 models at 64 frames, 15 at 128, 19 at 256 and 23 at 512. A larger buffer
helps less than its length suggests, because the work is bound by the
processor: no offered buffer carries the nine factory presets playing together.
The rig worker held about 1.03 GB with all nine loaded, whatever the buffer.
This is one rig on one unit; other presets and devices will differ.

### Scenes with sleeping branches

The same nine presets as scenes, one playing and the rest asleep (Scenes sheet ›
Silent branches › Sleep after Prepare and sleep), measured the same way:

| Buffer     | Callback time (median) | Share of the buffer | Result                                            |
| ---------- | ---------------------- | ------------------- | ------------------------------------------------- |
| 256 frames | 959 µs                 | 18%                 | Clean, no late callbacks                          |
| 128 frames | 569 µs                 | 21%                 | Clean, no late callbacks                          |
| 64 frames  | 379 µs                 | 28%                 | Runs, no xruns; 14 late callbacks in 20 s (0.09%) |

Sleeping cut the processing to about a fifth, and the memory stayed at about
1.04 GB, because the models stay loaded. The Sleep choice is kept through Retry
and through a buffer change. A rig that starts with sleep on now starts with the
branches its first scene does not use already asleep; before that, they
drained for several seconds while rendering, which was too much for 128 and 64
frames and stopped the audio before the branches could sleep.

Before the first audio, a branch that starts asleep is run through 8,192 frames
of silence, so its first wake matches a branch that has been running. On the Pi
this added about 0.4 s to starting the nine-preset rig at 256 frames (5.35 s
before, 5.76 s after), with the same first-wake figures as above.

### One preset at a time

Each of the nine presets alone in a rig, at 256 frames (buffer time 5,333 µs),
measured the same way. An empty rig is the baseline: 14 µs, 58 MB and 0.69 s from
Start to running.

| Preset                | Callback time (median) | Share of the buffer | Rig worker memory | Start to running |
| --------------------- | ---------------------- | ------------------- | ----------------- | ---------------- |
| Dumble Spread         | 275 µs                 | 5%                  | 148 MB            | 0.73 s           |
| Marshall Bluesbreaker | 322 µs                 | 6%                  | 193 MB            | 1.01 s           |
| Matchless Crunch      | 412 µs                 | 8%                  | 139 MB            | 0.77 s           |
| Mesa Pitch Shift      | 435 µs                 | 8%                  | 152 MB            | 0.71 s           |
| Stereo Fuzz           | 506 µs                 | 9%                  | 144 MB            | 0.74 s           |
| Bogner Fullstack      | 513 µs                 | 10%                 | 149 MB            | 0.85 s           |
| Stereo Crunch Verb    | 540 µs                 | 10%                 | 343 MB            | 1.94 s           |
| Ampeg Bass Drive      | 900 µs                 | 17%                 | 152 MB            | 2.18 s           |
| Dual Orange Merge     | 1,201 µs               | 23%                 | 212 MB            | 0.95 s           |

A preset adds 81 to 285 MB to the rig worker, and the cost is close to additive:
three presets together (Ampeg Bass Drive, Bogner Fullstack and Dual Orange Merge)
held 379 MB, against 339 MB from adding their single costs, and all nine held
about 1.07 GB. The Pi 5 here has 8 GB, so on this unit processing, not memory,
runs out first. Start to running includes starting the rig worker. The first
start (Ampeg Bass Drive) read its files from the card, which is likely why it
took longest; Stereo Crunch Verb is the largest preset in memory and also slow
to load.

Waking a sleeping preset: with the nine presets as scenes and sleep on, switching
to a scene that was asleep made it sound 0.12 to 0.22 s after the request,
read by polling the daemon about every 10 ms, so it includes the request. Across
27 switches (nine scenes at 256, 128 and 64 frames) there were no xruns and no
invalid samples. Late callbacks: none at 256 frames, one at 128 frames, and 69
in about 54 s at 64 frames (0.17%, mostly in the three heaviest scenes). The
device counters cannot show a click in the waveform, so these figures do not
rule one out. An offline comparison of a sleeping rig against one that never
sleeps (`qualify_mixed --sleep-branches`, in an arm64 Linux container, 96-frame
blocks, after the rig has played for four seconds) does. A branch that started
asleep and was not warmed first woke with a difference of 0.08 (LSTM, signal
peak 0.19) and 0.09 (A2, peak 0.30) from the always-on copy. Each branch that
starts asleep is now run through 8,192 frames of silence before the first audio,
as a branch that drained would have been, and the difference is 0.00004 for
LSTM and 0.000005 for A2, whichever branch starts asleep. The A2 branch settles
to sleep after about two seconds of silence. The LSTM test model leaves a
constant offset of 4.5e-7, so a branch counts as quiet when its output moves by
under 2e-7 within a block and stays under 1e-5, not when it is under 2e-7. The
comparison runs in the native check (`pnpm native:check` on Linux).

## What is not yet measured

- Round-trip latency through the interface. Buffer size alone does not give it.
- Runs longer than a few minutes at the limits above.
- Other interfaces, other Pi power supplies and sustained thermal load.

Check Sound Check and Monitor while you play. A rising xrun count or a DSP peak
near the buffer time means that machine cannot meet the current deadline. Try a
larger buffer, fewer instances or a faster Linux system.
