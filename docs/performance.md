<!--
SPDX-FileCopyrightText: 2026 Richard Sentino
SPDX-License-Identifier: AGPL-3.0-only
Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.
-->

# Choosing NAM settings on a Raspberry Pi 5

Oxidal’s factory defaults for new captures are **Full A2, 8× oversampling and multi-core on**. Your device may have different defaults. If your rig misses deadlines, try **Full 4×**, then **Full 2×**. For a large parallel rig, try **Lite 2×**. Compare at the same volume before saving a copy.

| To change                   | Where to look                                | What to check                                                                            |
| --------------------------- | -------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Buffer size                 | Settings → Audio                             | Try the busiest switch and watch late blocks and xruns.                                  |
| Defaults for new NAM blocks | Settings → Audio → TONE3000 engine           | A saved rig can override the defaults. Check the active block.                           |
| A2 size                     | The capture’s controls, when supported       | Compare the attack, sustained notes and gain at the same level.                          |
| Oversampling                | TONE3000 engine or the rig’s native controls | Apply the change before measuring.                                                       |
| Input calibration           | Interface and capture settings               | Keep this fixed while comparing sounds. It changes how hard the guitar drives the model. |

## When a preset is too heavy

If a rig fills the time the device has and audio keeps coming late for about four seconds, Oxidal says **This preset is too heavy. The sound is dropping out.** The same message appears in the Rig and in Gig Mode, and leaves when the sound is steady again.

- **Switch to Lite** sets every adjustable capture of this rig to Lite. It reloads a working copy, so the sound stops briefly. Your saved preset stays as it is, and **Undo** goes back.
- If the captures are already in Lite, turn off some blocks or use a larger buffer.
- With Protect on, the message has no button. Oxidal never changes the preset by itself.

## Try a different setting on one rig

Open **Processing** or **Buffer** on the right of a mixed rig. On smaller screens, open **Tools** and search for **Rig performance**.

1. Turn on **Override rig settings**. Choose **Lite** and **2×** to try a large parallel rig at lower processing cost.
2. Expand an amp you want to keep at **Full** and select its size. The other adjustable models still follow the rig. A preset with several blocks shares one oversampling rate.
3. Choose **Apply to rig** between songs. It reloads a working copy and briefly interrupts playback. Use **Undo** to go back. Save a copy if you like the result.
4. To compare later, switch the override off and apply again. Oxidal remembers your choices. **Clear overrides** removes the processing choices and keeps your buffer target. Choose **Session** to clear the target.

**Copy defaults to rig** copies the device’s current A2 size and oversampling into the draft. Individual choices still take priority. If the device has oversampling off, select a rate manually instead.

Multi-core stays on the device. For development trials you can [override it for a saved revision](native-tone3000.md) and compare the Cortex-A76 Full engine on a Pi 5. Restart playback between trials. Keep the same bank order, scene changes, model sizes and oversampling. Count late blocks separately from xruns. A device can avoid xruns while still missing individual block deadlines.

**Target buffer** records a preference. To change the active buffer, open **Audio settings**. All rigs in a Gapless Bank use the same audio session. At 48 kHz, 64 frames give the processor 1.33 ms per period. The interface and any effects that add delay also contribute to what you hear.

For a standalone TONE3000 preset, the readings open **Audio settings**. Per-rig overrides belong to Oxidal rigs.

**Mixed** means the loaded blocks use different settings. Fixed-size models stay unchanged. An A2 model can map several requested sizes to one internal step. The readout shows the worker’s request. Check the busiest scene change, Morph and any ringing tails before relying on a setup live.

## Test a rig or bank before rehearsal

Open **Rig performance → Optimise** between songs. The test uses a separate worker on the Pi. It plays a reference phrase internally and leaves your audio settings alone. It shares CPU time with live playback, so you may hear dropouts if you play during a test.

| To check                             | Steps                                                                                                                        |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| Will this rig fit at 64 frames?      | Choose 64 in **Audio settings** first. Confirm the session is running at 64. Open **Optimise** and choose **Test this rig**. |
| Can I keep my favourite amp at Full? | Give that block its own size before testing. Use **Keep A2 size** to preserve sizes across the rig.                          |
| Which switch is expensive?           | Play a member of a prepared Gapless Bank, then choose **Test bank**. Open **Scenes and transitions** to compare the rows.    |

**Test this rig** measures the saved sound first. It visits each scene and returns to the starting scene. If the current settings miss the target, Oxidal tries lower oversampling, then Lite on adjustable models. It respects your locks and existing block choices. Use **Preview in draft** to inspect an alternative, then **Apply to rig** to hear it. Cancel leaves the original settings in place.

**Test bank** follows the saved order in both directions, starting from the playing rig. It checks neighbouring switches, including the return to the first rig. It does not change any bank entries.

**Passed offline** means each row had more than 20% headroom at p95, no late blocks or invalid samples, a measurable signal and a peak below 0 dBFS. The level readings come from the rig before preset boost and master output. Use them to find large differences, then compare at playing volume.

The test never opens the USB device. To check live xruns, play the busiest changes, use Morph, let long tails ring and watch **Xruns** on the right.

## One capture at 48 kHz

The next two tables show the **highest observed p95 in microseconds per block**. At each reading, 95% of recent blocks finished within that time. Lower is better. Compare a value with the budget for its column. For example, 514 µs takes about 39% of a 64-frame block. Processor time and [guitar-to-speaker latency](audio.md#buffer-times) are different measurements.

### Multi-core on

| A2 · oversampling | 48 frames | 64 frames | 96 frames | 128 frames | 192 frames | 256 frames |
| ----------------- | --------: | --------: | --------: | ---------: | ---------: | ---------: |
| Budget (µs)       |      1000 |      1333 |      2000 |       2667 |       4000 |       5333 |
| Full · 8×         |       467 |       514 |       863 |       1009 |       1347 |       1546 |
| Full · 4×         |       198 |       274 |       362 |        425 |        580 |        687 |
| Full · 2×         |       121 |       155 |       249 |        273 |        380 |        494 |
| Full · Off        |       124 |       138 |       168 |        221 |        281 |        405 |
| Lite · 8×         |       169 |       231 |       295 |        325 |        494 |        576 |
| Lite · 4×         |        88 |       123 |       137 |        189 |        231 |        290 |
| Lite · 2×         |        65 |        55 |        94 |        114 |        134 |        168 |
| Lite · Off        |        41 |        44 |        59 |         77 |        107 |        118 |

### Multi-core off

| A2 · oversampling | 48 frames | 64 frames | 96 frames | 128 frames | 192 frames | 256 frames |
| ----------------- | --------: | --------: | --------: | ---------: | ---------: | ---------: |
| Budget (µs)       |      1000 |      1333 |      2000 |       2667 |       4000 |       5333 |
| Full · 8×         |      865† |     1052† |     1456† |       1879 |       2770 |       3317 |
| Full · 4×         |       450 |       585 |       772 |        918 |       1306 |       1585 |
| Full · 2×         |       209 |       263 |       405 |        455 |        644 |        805 |
| Full · Off        |       131 |       138 |       186 |        234 |        366 |        376 |
| Lite · 8×         |       282 |       322 |       445 |        529 |        682 |        880 |
| Lite · 4×         |        95 |       146 |       232 |        238 |        316 |        409 |
| Lite · 2×         |        76 |        73 |       133 |        142 |        244 |        213 |
| Lite · Off        |        38 |        55 |        65 |         79 |        158 |        155 |

All 96 trials finished with **zero xruns and zero invalid samples**. A † marks late blocks during the measured loop. With Full 8× and multi-core off we counted 20 at 48 frames, five at 64 and one at 96. Warm-up added three at 48 and one at 64.

At 64 frames with multi-core on, dropping from Full 8× to Full 2× reduced processing from 514 to 155 µs. Lite 2× took 55 µs. These numbers apply to this capture. A complete preset can also include pitch shifting, stereo processing or a cabinet.

## Parallel paths at 64 frames

### Single NAM blocks

We repeated five sources in order, with one capture per stereo path and equal shares at the mixer. We used ENGL Fireball 100, two different Mesa Boogie Mark VII captures, MXR Wylde Overdrive and Hartke LH1000 Bass. Every path received the same phrase. No branches were asleep.

These are **short screens** with multi-core on. A pass required zero late blocks, xruns and invalid samples during the measured window and a rolling p95 below 80% of the 1,333 µs budget. We increased the load and checked the adjacent counts around the first failure. Each screen lasted 8–10 seconds after warm-up.

| Oversampling | Full paths | Next Full trial   | Lite paths | Next Lite trial           |
| ------------ | ---------: | ----------------- | ---------: | ------------------------- |
| 8×           |          1 | 2 paths, 187 late |          4 | 5 paths, 71 late          |
| 4×           |          3 | 4 paths, 290 late |          8 | 9 paths, 7 late           |
| 2×           |          6 | 7 paths, 32 late  |         16 | 17 paths, 2 startup xruns |
| Off          |         12 | 13 paths, 5 late  |         16 | 17 paths, 6 late          |

### Longer repeats at Lite 2×

**14 paths passed twice.** Each run lasted 61 seconds. The 15- and 16-path runs each missed deadlines, even though the xrun counter stayed at zero.

| Active paths | Runs | Highest p95 | Late blocks | Xruns |
| -----------: | ---: | ----------: | ----------: | ----: |
|           10 |    1 |      598 µs |           0 |     0 |
|           14 |    2 |      976 µs |   0 in both |     0 |
|           15 |    1 |    1,060 µs |           3 |     0 |
|           16 |    1 |      970 µs |           4 |     0 |

The 14 paths used five distinct captures, with some repeated. These were steady playback tests. For a show, leave room for the rest of your pedals and try switching scenes with tails still ringing.

### Complete TONE3000 presets

With all captures set to **Lite 2×**, we mixed Dumble Spread, Marshall Bluesbreaker, Matchless Crunch, Mesa Pitch Shift and Stereo Fuzz. The five presets contained 11 NAM blocks and three IR blocks. Mesa Pitch Shift added 768 frames (16 ms) of processing delay to the aligned graph.

| Active presets | Added preset       |  Measured time | Highest p95 | Late blocks | Xruns |
| -------------: | ------------------ | -------------: | ----------: | ----------: | ----: |
|              5 | Stereo Fuzz        |           61 s |      950 µs |           0 |     0 |
|              6 | Bogner Fullstack   |            8 s |    1,064 µs |          17 |     0 |
|              7 | Stereo Crunch Verb |            8 s |    1,335 µs |         259 |     0 |
|              8 | Ampeg Bass Drive   | Startup failed |           — |           — |    30 |

With five presets the peak reached 1,314 µs. Leave extra room for switching, tails and other effects. Playing five paths together is a different workload from keeping five rigs ready in the Gapless Bank.

## Factory scene checks

**Check the active A2 size.** On this Pi, Heavy Quadrant was described as Lite but started eight Full blocks at 2×. These measurements used earlier installed rigs. Newly built factory rigs that specify A2 Lite or Full apply that size to adjustable captures during preparation. Existing versions keep their settings. To try the correction on an installed Heavy Quadrant, choose Lite and 2× in Rig performance.

We tested six installed revisions at 64 frames with four periods. We then made temporary copies using the same captures, graph and scenes with **Lite 2×** explicitly selected. Each copy visited all eight scenes twice, with 250 ms and 750 ms releases. All 96 scene changes completed with **zero late blocks, xruns or invalid samples**.

| Rig                               | Installed revision | Lite 2× highest p95 |
| --------------------------------- | ------------------ | ------------------: |
| All-Night Atlas                   | 89 startup xruns   |              866 µs |
| Heavy Quadrant                    | 16 startup xruns   |              724 µs |
| Four-Circuit Studio               | 1,488 late blocks  |              572 µs |
| Progressive Array                 | 13 startup xruns   |              735 µs |
| Clean Constellation (first copy)  | 1,352 late blocks  |              594 µs |
| Clean Constellation (second copy) | 1,283 late blocks  |              648 µs |

Startup xruns stopped the test before the scene sequence. Late block counts cover the sequence after warm-up. The two Clean Constellation revisions share a name. The tests used separate libraries and fresh workers. These results describe the tested copies and do not change saved factory presets.

### Repeat with the rig override

On worker `2435d744`, the same six rigs completed another 96 scene changes at 64 frames. We also started Heavy Quadrant with Full saved underneath a Lite 2× rig override and switched scenes 16 times. All 112 changes completed with zero late blocks, xruns or invalid samples. Across these tests, the highest rolling p95 was 665 µs and the peak was 1,016 µs.

We checked the requested sizes and rates before and after switching. These were temporary copies with an idle guitar input. This checks preparation and switching. It cannot tell you how the two settings sound.

## Small buffers and USB

The Hotone Jogg accepted **48 frames** at 48 kHz with four periods. ALSA rejected **16 and 32** at 2, 3, 4 and 8 periods before playback. Changing the model or oversampling cannot resolve that error.

Two periods also proved unreliable on this setup. With one ENGL capture at Lite 2×, 48 × 2 stalled and 64 × 2 had 74 startup xruns. Both sizes ran cleanly at three and four periods in the eight-second screen.

For larger buffers we repeated the single-capture test with multi-core enabled and four periods. All six runs completed with zero late blocks and zero xruns.

| Frames |   Budget | Full 8× p95 | Lite 2× p95 |
| -----: | -------: | ----------: | ----------: |
|    512 | 10.67 ms |    2,653 µs |      324 µs |
|  1,024 | 21.33 ms |    4,058 µs |      504 µs |
|  2,048 | 42.67 ms |    7,219 µs |      932 µs |

### Processing without USB playback

We timed the same ENGL capture directly in the Pi’s native adapter. We fed two test tones, warmed up for 300 calls and timed the next 1,200 calls per setting. This excludes the rig graph, audio device and USB transport.

Each cell shows **p95 in µs / calls over budget**. On and off refer to multi-core. The budget is 333 µs at 16 frames and 667 µs at 32.

| A2 · oversampling |     16 on |     16 off |     32 on |    32 off |
| ----------------- | --------: | ---------: | --------: | --------: |
| Full · 8×         | 172.0 / 3 | 293.1 / 30 | 267.7 / 0 | 506.6 / 5 |
| Full · 4×         |  61.4 / 1 |  100.0 / 2 | 113.1 / 0 | 187.0 / 0 |
| Full · 2×         |  27.8 / 0 |   45.8 / 0 |  47.7 / 0 |  87.5 / 0 |
| Full · Off        |  21.7 / 0 |   21.7 / 0 |  41.0 / 0 |  39.4 / 0 |
| Lite · 8×         |  37.0 / 0 |   55.8 / 0 |  59.8 / 0 |  98.9 / 0 |
| Lite · 4×         |  18.3 / 0 |   26.5 / 0 |  26.6 / 0 |  44.1 / 0 |
| Lite · 2×         |  12.6 / 0 |   13.3 / 0 |  18.6 / 0 |  23.6 / 0 |
| Lite · Off        |   7.5 / 0 |    7.5 / 0 |  12.0 / 0 |  11.8 / 0 |

We also tried intermediate model sizes at 64 frames and 2×. This capture reported one breakpoint at 50%. Lite and 25% produced matching left-channel hashes. The 50% and 75% settings matched Full. Other models can expose different steps.

## Comparing the sound

We rendered the same eight-second synthetic guitar phrase through the ENGL Fireball 100 capture and nine TONE3000 presets. Each ran at both A2 sizes with oversampling off, 2×, 4× and 8×. These 80 offline renders used the Linux ARM64 adapter in Docker on a Mac. The timing tables above used the Pi.

- **Level.** Switching from Full 8× to Lite 2× changed loudness by less than 0.91 LU across the ten examples. Mesa Pitch Shift changed the most.
- **Tone.** After matching to −22 LUFS, the largest difference in any of four bands between 50 Hz and 8 kHz was 0.65 dB. In the quieter 8–16 kHz band, Matchless Crunch gained 5.37 dB and Dumble Spread gained 4.89 dB.
- **Listening.** Check the high end and how the amp responds to your picking. These measurements cannot establish whether you will hear the difference in a band.

## How we tested

- Raspberry Pi 5 (8 GB), Hotone Jogg, 48 kHz, four periods, 24-bit USB audio. We checked the period and buffer sizes on both ALSA streams.
- The installed [rig worker](https://github.com/oxidalhq/oxidal/commit/9fce98a2) played the built-in −18 dB peak guitar phrase with output muted. Each live trial started a fresh worker. We checked the requested A2 settings on every capture, read oversampling back from the running rig and checked the multi-core preference before starting.
- The single-capture runs used an ENGL Fireball 100. We measured one eight-second loop after warm-up. We report the highest sampled rolling 95th percentile. Brief spikes can exceed this value.
- We tracked startup failures separately. The tables describe short trials. For combined rig switches, scenes and Morph, see [the four-rig bank test](capacity.md#switching-rigs-changing-scenes-and-using-morph-together).
