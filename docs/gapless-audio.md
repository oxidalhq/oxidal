<!--
SPDX-FileCopyrightText: 2026 Richard Sentino
SPDX-License-Identifier: AGPL-3.0-only
Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.
-->

# Gapless banks and the audio deadline

Oxidal prepares the bank before a performance. Each rig keeps its processors,
working buffers and delay history in memory. During steady playing, the worker
renders the active rig and any returns still ringing or draining. A switch
brings the incoming rig into that group. A bank with 32 ready rigs and four
scenes each therefore offers 128 selections without rendering 128 graphs on
every block.

## From a footswitch to the speakers

```mermaid
flowchart TD
    MIDI["Controller or API recall"] --> Owner["Owner checks the target and scene"]
    Owner --> Switch["Confirm the revision under the rig lock"]
    Bank["Prepared graphs and delay lines"] --> Switch
    Switch --> Plan["Schedule active, incoming and ringing rigs"]
    Input["Device input and host tools"] --> Plan
    Plan --> Incoming["Render incoming rig and selected older returns"]
    Incoming --> OK{"Incoming block succeeded?"}
    OK -->|Yes| Fade["Fade outgoing input and preserve its return"]
    OK -->|No| Keep["Keep the original input and cancel the switch"]
    Fade --> Join["Finish remaining returns and join workers"]
    Keep --> Join
    Join --> Mix["Sum aligned signals in bank order"]
    Mix --> Output["Host output, guard and device playback"]
    Output -.-> Report["Owner logs late blocks outside audio processing"]
```

The diagram follows a switch that preserves tails once the requested scene
is ready. During scene preparation the current return stays audible. A
switch that cuts tails crossfades outputs and can render both rigs together.
A failed incoming rig must leave the original send intact.

## How the work fits into a block

At 48 kHz a 64-frame block arrives every 1,333.33 microseconds. The two
batches below illustrate a successful switch that preserves tails. The bars
show ordering only. Each return runs once. The longest thread in each batch
determines when the worker can move on.

```text
                         one 64-frame callback
            +----------------------+----------------------+-------+
            | check incoming rig   | fade outgoing input  | mix   |
thread 0    | older return A       | outgoing rig         | sum   |
thread 1    | incoming rig         |                      |       |
thread 2    |                      | older return B       |       |
thread 3    | older return C       |                      |       |
            +----------------------+----------------------+-------+
                                   ^                      ^
                            success required        all jobs done
```

- The [scheduler](../crates/oxidal-engine/src/resident_schedule.rs) uses
  recent render costs to place each independent return in the batch where
  it adds less time. Each native processor keeps its assigned thread.
- The [port graph](../crates/oxidal-engine/src/ports.rs) groups independent
  amps after their input filters. A cabinet waits for its own amp. Closed
  sends deliver exact positive zero so a settled model can recognize a
  constant input. Delays and reverbs keep processing.
- The [native adapter](native-tone3000.md) partitions longer cabinet
  responses to reduce the work per callback. It preserves the last tap.
  Nested workers can park while another thread finishes a claimed job.
- The [owner](../crates/oxidal-engine/src/render.rs) checks MIDI mappings
  outside the render lock. It captures active and tail state together, then
  releases the lock between groups of four prepared control comparisons.
  The Linux lock requests priority inheritance.

## Three different timing questions

| Question                             | Quantity at 48 kHz                                     | How to verify                                                                                                   |
| ------------------------------------ | ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| Can the processor keep up?           | 64 frames give 1.33 ms per block.                      | Read the lifetime peak, deadline misses and ALSA XRUNs.                                                         |
| How much audio can the device queue? | Four periods hold 256 frames or 5.33 ms per direction. | Check the negotiated capture and playback parameters. Queue capacity alone cannot establish round-trip latency. |
| When does a note reach the player?   | Depends on the interface, graph, output and speaker.   | Measure the physical path with a repeatable input and a shared recording clock.                                 |

The [resident set](../crates/oxidal-engine/src/resident.rs) aligns every
rig to the largest reported graph delay. For example, enabled Oxidal Pitch
with a 30 ms window reports a mean delay of 768 samples at 48 kHz. The
[Pitch wrapper](../native/pitch/OxidalPitch.cpp) reports that value even at
zero semitones. A rig reporting zero samples receives 768 samples of
compensation in that bank.

```text
Input ----+-- Pitch path (reported mean 768 frames) --+-- aligned mix
          |                                         |
          +-- dry path ----- delay 768 frames ------+
                             16 ms at 48 kHz
```

To isolate this cost, compare a bank without any delayed graphs with a bank
that includes a pitch rig. Check every prepared alternative, including
unsaved edits. The 20 ms Pitch window reports 528 frames or 11 ms. Audition
tracking and transients before choosing a shorter window. Removing delay
compensation can cause a timing jump or comb filtering during a switch.

## Repeatable hardware check

1. Record the build, interface, sample rate, period size and count, graph
   delay, processing quality, ready revisions, preparation order and extra
   resident edits. Verify both device directions. Save the initial counters.
2. On one uninterrupted worker, test opening sounds, rapid reversals, page
   up and down, wrap, direct jumps, every scene and a return to the opening
   sound. Let the last tails settle. Repeat warm, then repeat from a fresh
   preparation. Include misses between passes.
3. Require zero late blocks, XRUNs and invalid samples. Check limiter
   activity and compare output levels separately. Correlate late frame
   numbers with lock wait, host input, rig, host output and guard times.
   A low p95 cannot rule out a missed deadline.
4. Listen for clipped attacks, cut tails, duplicate echoes or gaps using a
   guitar and physical controller. A muted reference sweep measures
   processing under load and bypasses parts of the live monitoring path.
5. For a latency comparison, split the same safe test signal to a reference
   and the device input. Record the reference and analog output together.
   Divide the measured sample offset by the recording rate. Repeat with
   matching effects. Separately measure the speaker with a microphone at a
   fixed distance. Report both paths and the spread over repeated takes.

See [mixed rig timing](mixed-engine.md), [audio setup](audio.md) and
[performance measurements](performance.md).
