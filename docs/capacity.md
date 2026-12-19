# Capacity and buffer size

Figures measured on one Raspberry Pi 5 with a Hotone Jogg USB interface at 48 kHz.
They are guidance for that hardware, not product limits or a guarantee. Oxidal
does not impose a NAM count. A more powerful Linux computer can run larger rigs;
interfaces, supplies, cooling and other loads also change the result.

## How many NAM models can play together

A prepared rig keeps every ready branch processing, so the audio thread pays for
every native NAM instance in every ready rig at once. Count instances, not blocks.

| Buffer     | Time per buffer | Instances that ran cleanly  |
| ---------- | --------------- | --------------------------- |
| 256 frames | 5.33 ms         | 14 or more (15 tested)      |
| 128 frames | 2.67 ms         | 6                           |
| 64 frames  | 1.33 ms         | 3 (4 usually, not reliably) |

Heavier models cost more than the lightest ones, so a set of large A2 models fits
fewer instances than these figures. At 256 frames, 7 instances from heavy presets
fit and 10 did not.

### A2 models at 96 frames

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

The Rig adds the model blocks (NAM and IR) of every TONE3000 preset that plays, read from the preset files and leaving out their empty insertion slots, and compares the
total with a guide for your saved audio buffer. The guide is 12 blocks at 64
frames and grows in step with the buffer (24 at 128 frames). Nothing shows
until the total passes the guide, so a regular chain stays quiet. Passing it
shows **Load** beside CPU in the right margin, as a multiple of the guide.

The guide is provisional. It comes from the v0.0.14 offline timings on a
Raspberry Pi 5 (about 50 µs of a 1,333 µs buffer per block while the rig
plays, keeping half the buffer free) and from a rig of about 30 blocks that
stopped the audio worker at 64 frames. It is not yet a measured curve.
While the rig is over the guide, a path's routing panel adds how many of the
total blocks that path carries, for example "Path 2 of 9 · 4 of 30 blocks", so
you can see what to remove first. The reading never blocks importing, editing or playing. A saved bypass takes a
preset out of the total; scene paths that sleep are not yet taken out.

## What is not yet measured

- Round-trip latency through the interface. Buffer size alone does not give it.
- Runs longer than a few minutes at the limits above.
- Other interfaces, other Pi power supplies and sustained thermal load.

Check Sound Check and Monitor while you play. A rising xrun count or a DSP peak
near the buffer time means that machine cannot meet the current deadline. Try a
larger buffer, fewer instances or a faster Linux system.
