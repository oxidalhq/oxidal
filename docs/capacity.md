<!--
SPDX-FileCopyrightText: 2026 Richard Sentino
SPDX-License-Identifier: AGPL-3.0-only
Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.
-->

# Capacity and buffer size

How much you can play depends on the rigs and how you switch between them. These results come from one Raspberry Pi 5 (8 GB) with a Hotone Jogg USB interface at 48 kHz.

| What you do         | What uses resources                                                        |
| ------------------- | -------------------------------------------------------------------------- |
| Prepare more rigs   | Each rig takes memory and adds startup time.                               |
| Play parallel paths | Every active path needs processing time on each block.                     |
| Switch rigs         | The incoming rig can overlap the outgoing rig and any tails still playing. |

**Before a show**, try your busiest switch in both directions with the longest tails you plan to use. Watch **DSP** and **Xruns** in [Sound Check and Monitor](monitoring.md).

- If xruns rise, increase the buffer or reduce the number of active paths.
- To keep a small buffer, [let silent branches sleep](#scenes-with-sleeping-branches). Try **Cut** if you can do without the previous rig’s echo or reverb.

## NAM settings at 64 frames

At **Lite 2× with multi-core on**, 14 parallel single-NAM paths completed two 61-second runs without a late block or xrun. We used five different captures, repeating them across paths. Five complete TONE3000 presets in parallel also passed a 61-second run. These were steady playback tests with explicit model and oversampling settings.

See [the Full and Lite tables](performance.md) for the same capture at six buffer sizes, and [the parallel tests](performance.md#parallel-paths-at-64-frames) for the exact chains. The bank tests below include switching and tails.

## Pi burn-in

| Frames | Time available per block | Four periods |
| -----: | -----------------------: | -----------: |
|     64 |                  1.33 ms |      5.33 ms |
|    128 |                  2.67 ms |     10.67 ms |
|    256 |                  5.33 ms |     21.33 ms |

A **late block** took longer to process than one period. Extra periods can absorb some delays. An **xrun** means the audio buffer overran or ran dry. Neither the period length nor the total buffer time tells you the guitar-to-speaker latency.

**How we tested**

- The original trials used [build 9fce98a2](https://github.com/oxidalhq/oxidal/commit/9fce98a2) with four periods per stream and muted the output.
- The built-in guitar phrase replaced the live input and repeated at −18 dB peak. We measured the rig before the session mix, master and output limiter.
- We checked the selected rig, scene or Morph position after commands. The tables count changes after warm-up and list startup failures separately.
- Live instrument input, backing tracks, physical footswitches and listening for clicks need separate tests.

### Switching rigs, changing scenes and using Morph together

**Start at 128 frames for this four-rig bank.** In the original trial, Beefy Blues Stack Dual, Mesa Pitch Shift, Stereo Crunch Verb and Blue Hammer completed 20 circuits in just over six minutes. The 64-frame run stopped during the sixth circuit.

| Frames | Duration | Rig recalls | Scene changes | Morph commands | Late blocks | Xruns |
| -----: | -------: | ----------: | ------------: | -------------: | ----------: | ----: |
|     64 |  94.17 s |          30 |            40 |            125 | 24 / 70,611 |     5 |
|    128 | 363.56 s |         120 |           160 |            440 | 0 / 136,257 |     0 |

- **Rigs** crossed over in 5, 10 or 20 ms. We waited 320–850 ms after each confirmation.
- **Scenes** used the saved release, a 500 ms blend or a 1 second blend on Beefy Blues and Blue Hammer.
- **Morph** covered Toggle, Gate, Step, Freeze, direct position and reversing mid-ramp. We waited for the reported position before continuing.
- **Timing** at 128 frames peaked at 1.91 ms for the rolling 95th percentile. The worker used 989 MiB at the start and end. The highest CPU temperature sampled was 70.5 °C.

At 64 frames, all five playback xruns occurred in the same second. The last command sent was a Morph position change. The counters alone cannot identify the cause.

#### Repeat with the updated worker

We repeated the same 20 circuits on worker `2435d744`. Each run included 120 rig recalls, 160 scene changes and 440 Morph commands. We checked each change through the audio API. Output was set to −60 dB.

| Frames | Input                        | Duration | Highest rolling p95 |     Peak | Late blocks | Xruns |
| -----: | ---------------------------- | -------: | ------------------: | -------: | ----------: | ----: |
|     64 | Guitar phrase at −18 dB peak | 366.64 s |              749 µs | 1,132 µs |           0 |     0 |
|     64 | Idle interface               | 326.86 s |              782 µs | 1,093 µs |           0 |     0 |
|    128 | Idle interface               | 383.66 s |            1,168 µs | 1,594 µs |           0 |     0 |

The 64-frame run with the phrase stayed within its 1,333 µs budget. One clean repeat with a signal leaves the earlier dropout unexplained. Try 64 frames in rehearsal with your busiest changes before using it live.

### Oxidal factory sweep

We checked **138 installed revisions** with **655 saved scenes**. They covered 137 names, including two versions of Clean Constellation. Five revisions had no scenes. The full catalogue has 331 recipes.

| Best completed test for each revision        | Revisions | Saved scenes |
| -------------------------------------------- | --------: | -----------: |
| 64 frames, no late blocks or xruns           |        75 |          329 |
| 64 frames, late blocks but no xruns          |        54 |          260 |
| 256 frames, no late blocks or xruns on retry |         9 |           66 |

These were short tests, including groups of up to eight rigs. We visited every saved scene, returned to the first with a 500 ms blend, and counted a group only when it finished. Each revision gets the result of the whole group.

- **Retries** included smaller groups, longer waits for scene confirmation and a larger buffer. A retry at 256 frames doesn't establish a minimum buffer.
- **Startup** at 64 frames produced xruns on Ambient Choir, Octave Orchestra, Heavy Quadrant, All-Night Atlas and Dual-Range Stage.
- **During playback**, Four-Circuit Studio had 519 late blocks and one xrun at 64 frames. It completed its eight scenes at 256 frames with neither.

### Gapless Bank, scenes and Morph at 64 frames

| Test                                            |         Completed | Measured time | Late blocks | Xruns |
| ----------------------------------------------- | ----------------: | ------------: | ----------: | ----: |
| Four mixed bank entries, one extra rig resident |       120 recalls |       89.17 s | 24 / 66,734 |     0 |
| Five Oxidal rigs with four or eight scenes      |  96 scene changes |       68.66 s |  1 / 51,523 |     0 |
| Toggle, gate and direct position                | 90 Morph commands |       48.93 s |  0 / 36,737 |     0 |

**Gapless Bank.** We switched between Beefy Blues Stack Dual, Mesa Pitch Shift, Stereo Crunch Verb and Blue Hammer. Texas Scoop stayed prepared.

- We tested each pair in both directions ten times, with a 10 ms crossfade and a 550 ms pause after confirmation.
- The worker used about 1.1 GiB. Up to three outgoing rigs were still processing, including rigs draining silently after a cut.

**Scenes and Morph.** We tested Sunday Morning, Everything On, Beefy Blues Stack Dual, Blue Hammer and Eight Motions separately.

- We selected every scene with its saved release, then repeated with 250 ms and 750 ms releases through the API. Blue Hammer had the one late block.
- We toggled to the Morph target and back, held and released the target, then moved to 60% and back. We checked every position three times per rig.

**Local API response times**

| Command      |   Median | 95th percentile |
| ------------ | -------: | --------------: |
| Rig recall   | 125.6 ms |        188.4 ms |
| Scene change |  33.3 ms |         72.1 ms |
| Morph        |  8.65 ms |         17.1 ms |

These times include the HTTP response, which can arrive before a fade finishes. MIDI follows a different path.

### Simultaneous TONE3000 paths

**Four complete presets played together for a minute at 256 frames using their original settings.** Their eight NAM and three IR blocks left little room for more effects. Adding a fifth preset caused xruns during startup.

| Playing together       | Frames | Measured time | Late blocks | Xruns | Highest sampled DSP p95 |
| ---------------------- | -----: | ------------: | ----------: | ----: | ----------------------: |
| Two complete chains    |    128 |       61.52 s |  1 / 23,100 |     0 |                 1.91 ms |
| Four complete chains   |    256 |       61.60 s |  0 / 11,546 |     0 |                 5.06 ms |
| Three single-NAM paths |    256 |       61.54 s |  0 / 11,553 |     0 |                 4.56 ms |

DSP p95 is the time within which 95% of recent blocks finished. We report the highest p95 observed during each run. Four chains reached 5.06 ms against a 5.33 ms budget.

#### Short tests with more paths

We gave every stereo path an equal share of the mix. Each test ran for 8.5–9.6 seconds after warm-up, using an isolated library with the same installed workers. A dash means we stopped adding paths.

**Complete presets.** We added Dumble Spread, Marshall Bluesbreaker, Matchless Crunch, Mesa Pitch Shift and Stereo Fuzz in that order.

| Frames | Two paths      | Three paths              | Four paths     | Five paths             |
| -----: | -------------- | ------------------------ | -------------- | ---------------------- |
|     64 | 16 late blocks | 123 xruns during startup | —              | —                      |
|    128 | No late blocks | 344 late blocks          | —              | —                      |
|    256 | No late blocks | No late blocks           | No late blocks | 4 xruns during startup |

Two paths at 64 frames and three at 128 missed deadlines but finished with zero xruns.

**Single-NAM community presets.** The first three paths used ENGL Fireball 100 and two different Mesa Boogie Mark VII sources. Even a single capture can cost more processing time than a complete preset with different captures.

| Frames | Two paths       | Three paths     | Four paths      |
| -----: | --------------- | --------------- | --------------- |
|     64 | 225 late blocks | —               | —               |
|    128 | No late blocks  | 449 late blocks | —               |
|    256 | No late blocks  | No late blocks  | 347 late blocks |

### Cut and Preserve on the same bank

**Preserve** lets outgoing effects ring over the new rig. **Cut** ends the sound at the crossfade, but the old rig can still use processing time as it drains silently.

| Frames | Cut                                  | Preserve                             |
| -----: | ------------------------------------ | ------------------------------------ |
|     64 | Stopped after 2 recalls, 4 xruns     | Stopped after 2 recalls, 6 xruns     |
|    128 | 36 recalls, 145 late blocks, 0 xruns | 36 recalls, 201 late blocks, 0 xruns |
|    256 | 36 recalls, 0 late blocks, 0 xruns   | 36 recalls, 0 late blocks, 0 xruns   |

- We prepared Dumble Spread, Marshall Bluesbreaker, Matchless Crunch and Mesa Pitch Shift.
- We tried all 12 directions three times with a 10 ms crossfade and a 420 ms pause after confirmation.
- At each buffer size, only the spillover setting changed. The counters tell us whether the engine kept up. Listening is still needed to check the tails.

### What overloaded the Pi

Both nine-rig banks fit in memory. Only the mixed bank finished its planned run at 256 frames. We used a 10 ms crossfade and stopped each run once it exceeded three xruns.

| Frames | Nine TONE3000 factory rigs          | Five factory and four community rigs |
| -----: | ----------------------------------- | ------------------------------------ |
|     64 | 18 xruns on the first recall        | 6 xruns in 4 recalls                 |
|    128 | 5 xruns on the first recall         | 6 xruns in 9 recalls                 |
|    256 | 5 xruns in 2 recalls                | 27 recalls, 0 late blocks, 0 xruns   |
|    512 | 9 recalls, 115 late blocks, 4 xruns | Untested                             |

- **Factory bank (v0.0.14).** We waited 550 ms after confirmation. The first switches were Dumble Spread → Dual Orange Merge → Ampeg Bass Drive.
- **Mixed bank.** We waited 800 ms after confirmation. Three circuits at 256 frames took 24.63 s and the worker used 829 MiB.

<details>
<summary>Mixed bank in playing order</summary>

1. Matchless Crunch
2. Matchless OD
3. Mesa Pitch Shift
4. MXR Wylde Overdrive
5. Marshall Bluesbreaker
6. Hartke LH1000
7. Dumble Spread
8. Mesa Boogie Mark VII
9. Bogner Fullstack, then back to Matchless Crunch

</details>

### Third-party presets

| Test                                   | Result                                                                                                                                                         |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pi playback at 64 frames               | Nine community presets ran for about 5.5 s each after warm-up with zero xruns. Seven had no late blocks, one had one and one had 226.                          |
| Pi compatibility                       | A tenth preset required a compressor capture that failed to load.                                                                                              |
| Offline Mac check at 48 kHz, 64 frames | Of 746 files, 404 produced finite output with signal before and after silence. The other 342 failed preparation and had missing or incomplete embedded models. |

We did not download missing captures. The Mac check covers file compatibility only.

## Switching between prepared rigs

We loaded progressively larger banks at 64 frames and switched through each in order. The first 22 rigs used effects only. The last test added ten rigs with one TONE3000 instance each.

| Rigs loaded | Recalls | Time to start | Worker memory | Late blocks | Xruns |
| ----------: | ------: | ------------: | ------------: | ----------: | ----: |
|           8 |      16 |        3.77 s |       106 MiB |           0 |     0 |
|          12 |      12 |        5.45 s |       157 MiB |           1 |     0 |
|          16 |      16 |        7.44 s |       212 MiB |           2 |     0 |
|          22 |      22 |       10.48 s |       258 MiB |           9 |     0 |
|          32 |      32 |       14.33 s |       956 MiB |          19 |     1 |

The first 22-rig attempt returned “Audio owner is busy”. The table shows the retry. Both bank size and processing cost changed at 32 rigs. Oxidal has no fixed slot limit.

### Earlier prepared capture tests

These earlier tests counted NAM instances loaded across different rigs. Only the playing rig, the incoming rig and outgoing returns still fading or draining need processing time.

| Buffer     | Time per buffer | Prepared instances that passed |
| ---------- | --------------- | ------------------------------ |
| 256 frames | 5.33 ms         | 15 across 14 rigs              |
| 128 frames | 2.67 ms         | 6                              |
| 64 frames  | 1.33 ms         | 3 (4 usually, not reliably)    |

- At 256 frames, the Pi completed 39 switches in 45 seconds with muted output and no late blocks.
- With heavier presets at the same buffer size, seven instances passed and ten failed.

## A2 models playing together at 96 frames

For a Pi rig with effects, the Library suggests **four A2 Lite or three A2 Full** captures at 96 frames. Each use of a capture counts separately, even if two paths use the same file.

We tested simultaneous playback on 2026-11-14 with TONE3000 A2 captures in Oxidal rigs. Each muted run lasted 45–90 seconds at 96 frames × 3 periods (2 ms per block).

| NAM size | Ran cleanly     | Failed                  | Peak at last pass |
| -------- | --------------- | ----------------------- | ----------------- |
| A2 Full  | 5 (3 of 3 runs) | 6 (one xrun), 8         | 1.82–1.89 ms      |
| A2 Lite  | 7 (2 of 3 runs) | 8 (deadline misses), 11 | 1.93–1.96 ms      |

The Library still allows download, build and playback above the guide. If switching between two heavy rigs causes xruns, try a larger buffer.

## How many effects

| Test                                                                          | Result                                                    |
| ----------------------------------------------------------------------------- | --------------------------------------------------------- |
| One NAM followed by 32 stereo effects                                         | Ran cleanly at 64 and 128 frames                          |
| Effects before the amp, reverb only, or up to 16 effects on parallel branches | Ran cleanly                                               |
| Processing time per effect                                                    | About 20–70 µs, highest for reverbs and parallel branches |

## The Rig reading

| Reading                  | How to use it                                                                                        |
| ------------------------ | ---------------------------------------------------------------------------------------------------- |
| **Rig** on the left      | See what is on the rig, such as **4 NAM · 3 FX**. Bypassed blocks count. Press it to include IRs.    |
| **Routing** on each path | Check how much that path adds to the total.                                                          |
| **DSP** and **Xruns**    | Check how the actual rig performs. Two rigs with the same block count can have very different costs. |

**Rig** turns amber when more NAM and IR blocks play together than the guide suggests for your buffer. That estimate leaves out empty slots and presets saved in bypass. Press the reading for the numbers. It stays visible while audio is stopped. You can still import, edit and play the rig.

### What the guide is built from

The guide reserves room for other work by aiming for 60% of the time available per block.

| Frames                |  64 | 128 | 256 | 512 |
| --------------------- | --: | --: | --: | --: |
| Suggested model count |  10 |  15 |  19 |  23 |

On 2026-12-19 we ran all nine TONE3000 v0.0.14 factory presets in parallel, with all 30 models processing audio. None of the three tested buffers kept up consistently.

| Buffer     | Callback time (median) | Buffer time | Share of the buffer | Result                                            |
| ---------- | ---------------------- | ----------- | ------------------- | ------------------------------------------------- |
| 64 frames  | 2,263 µs               | 1,333 µs    | 170%                | Fails before it settles                           |
| 128 frames | 3,125 µs               | 2,667 µs    | 117%                | Fails: "Rig PCM made no progress for two seconds" |
| 256 frames | 4,811 µs               | 5,333 µs    | 90%                 | Runs, with about one callback in three too late   |

The worker used about 1.03 GB at each buffer size. These measurements suggest a fixed cost of about 48 µs per model per block, plus 0.44 µs per model per frame.

### Scenes with sleeping branches

If you only play one path at a time, open **Scenes → Silent branches** and choose **Prepare and sleep**. Oxidal remembers **Sleep** through a retry or buffer change.

With one of the same nine presets playing and eight asleep, processing dropped to about a fifth. Memory stayed near 1.04 GB because all nine presets remained loaded.

| Buffer     | Callback time (median) | Share of the buffer | Result                                     |
| ---------- | ---------------------- | ------------------- | ------------------------------------------ |
| 256 frames | 959 µs                 | 18%                 | Clean, no late callbacks                   |
| 128 frames | 569 µs                 | 21%                 | Clean, no late callbacks                   |
| 64 frames  | 379 µs                 | 28%                 | 0 xruns, 14 late callbacks in 20 s (0.09%) |

#### Switching to a sleeping scene

Across 27 switches, nine at each buffer size, we saw **zero xruns and zero invalid samples**. Confirmation took 120–220 ms including the request and polling the daemon about every 10 ms.

| Frames | Late blocks during switching                                  |
| -----: | ------------------------------------------------------------- |
|     64 | 69 in about 54 s (0.17%), mostly in the three heaviest scenes |
|    128 | 1                                                             |
|    256 | 0                                                             |

Listening is still needed to check for clicks. See [how sleeping branches wake](mixed-engine.md#sleeping-scene-branches).

<details>
<summary>First wake, startup cost and offline waveform checks</summary>

Branches unused by the first scene start asleep. Previously, all branches rendered for several seconds while draining. At 64 and 128 frames that could stop playback during startup.

Oxidal prepares sleeping branches with 8,192 frames of silence. Starting the nine-preset rig at 256 frames took 5.76 s with this warm-up, up from 5.35 s.

We compared the first wake to a copy that stayed active. The test ran after four seconds of playback in an ARM64 Linux container using 96-frame blocks.

| Model | Signal peak | Difference without warm-up | Difference after warm-up |
| ----- | ----------: | -------------------------: | -----------------------: |
| LSTM  |        0.19 |                       0.08 |                  0.00004 |
| A2    |        0.30 |                       0.09 |                 0.000005 |

- A2 settled after about two seconds of silence. The LSTM test model left a constant offset of 4.5e-7.
- A branch counts as quiet when the level stays below 1e-5 full scale and changes by less than 2e-7 within each block.
- On Linux, `pnpm native:check` includes this comparison under `qualify_mixed --sleep-branches`.

</details>

### One preset at a time

At 256 frames each block has 5,333 µs available. Startup includes launching the rig worker.

| Preset                | Callback time (median) | Share of the buffer | Rig worker memory | Start to running |
| --------------------- | ---------------------- | ------------------- | ----------------- | ---------------- |
| Empty rig             | 14 µs                  | <1%                 | 58 MB             | 0.69 s           |
| Dumble Spread         | 275 µs                 | 5%                  | 148 MB            | 0.73 s           |
| Marshall Bluesbreaker | 322 µs                 | 6%                  | 193 MB            | 1.01 s           |
| Matchless Crunch      | 412 µs                 | 8%                  | 139 MB            | 0.77 s           |
| Mesa Pitch Shift      | 435 µs                 | 8%                  | 152 MB            | 0.71 s           |
| Stereo Fuzz           | 506 µs                 | 9%                  | 144 MB            | 0.74 s           |
| Bogner Fullstack      | 513 µs                 | 10%                 | 149 MB            | 0.85 s           |
| Stereo Crunch Verb    | 540 µs                 | 10%                 | 343 MB            | 1.94 s           |
| Ampeg Bass Drive      | 900 µs                 | 17%                 | 152 MB            | 2.18 s           |
| Dual Orange Merge     | 1,201 µs               | 23%                 | 212 MB            | 0.95 s           |

- Each preset added 81–285 MB over the empty rig. Stereo Crunch Verb used the most memory.
- Ampeg Bass Drive started first and read its files from the card. That may explain its longer startup time.
- Ampeg Bass Drive, Bogner Fullstack and Dual Orange Merge together used 379 MB. Adding their individual costs predicted 339 MB.
- All nine used about 1.07 GB. The Pi ran out of processing time with memory still available.

## What is not yet measured

- Round-trip latency through the interface.
- A full gig at the highest loads above.
- Other interfaces, power supplies and sustained thermal load.
