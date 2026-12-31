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

## Starting a bank

The worker prepares the active rig and the other rigs in bank order. Each
completed rig restarts a 60-second stall timer. The whole bank has at most
two minutes to start, including opening the audio device. A single rig still
has 60 seconds. Progress alone cannot mark the rig as running. The worker
must confirm processed audio frames and any requested starting scene.

A load belongs to the app, not to the page that started it. Leaving the
Library or losing the connection for a moment does not cancel it, and the bank
shows any error when you return. A bank rig that is saved but not in memory
says **Not loaded**.

If the bank fails and no earlier configuration can be restored, Oxidal starts
the active rig alone, once. The rig shows why the bank did not load. Recovery
keeps every preset in the bank with its unsaved edits, so Restart tries the
whole bank again.

The worker log has one line for each rig: total time, processor time, and the
time spent on each step. A total far above the processor time means that the
worker was waiting.

## Loading progress

`GET /api/v1/rig-audio/bank` returns how far the bank has loaded. The device
sends the same record as a `bank` event on its event stream, at most four
times a second. It is separate from the rig status, so progress does not
change the rig's revision. The playback owner updates it from messages that
the worker already sends outside the audio callback.

| State       | Meaning                                                                                             |
| ----------- | --------------------------------------------------------------------------------------------------- |
| `idle`      | Nothing is loaded.                                                                                  |
| `preparing` | Presets are loading. `ready` of `total` are done and `current` names the next one.                  |
| `ready`     | Every preset is loaded and audio is playing. `elapsed_ms` is the whole loading time.                |
| `failed`    | The bank did not load. `failure` has the reason and, when one preset caused it, that preset's name. |

`current` is empty while the audio device opens after the last preset. After
a failure Oxidal may play the active preset alone. The state stays `failed`,
so you can still see why the bank is missing.

In Focus the **Gapless Bank** reading shows `Preparing 8/33`, then the slot
such as `5 of 32`. It says `Outside · 32` when the playing preset is not in
the bank and **Not loaded** after a failure. Select it for the list of
presets, the time, the reason and **Try again**. Once the bank is ready, select
a preset in that list to switch to it. On smaller screens the bank
button shows the same words. The loading screen shows the count too.

## From a footswitch to the speakers

```mermaid
flowchart TD
    MIDI["Controller or API recall"] --> Owner["Owner checks the target and scene"]
    Owner --> Switch["Confirm the revision under the rig lock"]
    Bank["Prepare graphs"] --> Pitch{"Oxidal Pitch adds delay?"}
    Pitch -->|Yes| Shift["Align delayed Pitch rigs"]
    Pitch -->|No| Direct["Align remaining rigs separately"]
    Shift --> Switch
    Direct --> Switch
    Switch --> Plan["Schedule active, incoming and ringing rigs"]
    Input["Device input and host tools"] --> Plan
    Plan --> Incoming["Render incoming rig and selected older returns"]
    Incoming --> OK{"Incoming block succeeded?"}
    OK -->|Yes| Fade["Fade outgoing input and preserve its return"]
    OK -->|No| Keep["Keep the original input and cancel the switch"]
    Fade --> Join["Finish remaining returns and join workers"]
    Keep --> Join
    Join --> Mix["Sum returns in bank order"]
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
  amps after their input filters. A directly connected stereo cabinet can
  run on its head's thread before the other amps finish. Closed sends
  deliver exact positive zero so a settled model can recognize a
  constant input. Delays and reverbs keep processing.
- The [native adapter](native-tone3000.md) partitions longer cabinet
  responses to reduce the work per callback. It preserves the last tap.
  Nested workers can park while another thread finishes a claimed job.
- The [owner](../crates/oxidal-engine/src/render.rs) checks MIDI mappings
  outside the render lock. It captures active and tail state together, then
  releases the lock between groups of four prepared control comparisons.
  The Linux lock requests priority inheritance.
- The owner changes a capture while the rig keeps playing. One step of a knob
  turn, on screen or from a pedal, holds the lock only to set the value. What
  the engine then shows is read without it. A swap, Undo or Redo takes the
  lock to start and to finish; loading the model, reading the result and
  writing the undo history happen between the two, without it. If the audio
  thread is not using that capture, the owner takes the lock and runs a few
  silent blocks so the model can settle.

## Parallel amp and cabinet paths

A direct stereo pair can share a job when the first native processor
belongs to a parallel group and the second would run alone. Both must
report zero delay and have no warm bypass ramp. The second must receive
exactly the left and right outputs of the first in order. Swapped channels,
extra inputs, delay compensation and sleeping branches keep their original
schedule. Each processor still has its own buffers and bypass switch.

```text
                       one parallel group
render thread   combo ----------------------------+
helper 1        lead amp -------------------------+--> join --> mix
helper 2        rhythm head -> check -> cabinet --+
```

The job checks the first output for nonfinite samples before copying it
to the second processor. Manual bypass passes the input through the same
buffers on the same thread. Each processor runs at most once per block.
The group timing now includes the cabinet. Compare the entire group and
callback against the previous group plus its separate cabinet.

## Testing CPU placement on Linux

The optional `render_cpus` list in [device defaults](native-tone3000.md)
controls the live rig worker at the next playback start. Leave it out or
use `[]` for normal Linux scheduling. For example, `[3]` keeps the audio
thread on CPU 3. With `[3, 2, 0, 1]` the three bank helpers also stay on
CPUs 2, 0 and 1 respectively. Each entry must be distinct. A thread that
cannot use the requested CPU logs the reason and retains its inherited
CPU mask. This setting does not reserve cores, change interrupt handling,
or pin the separate amp and oversampling threads.

Keep the same preparation order and audio settings for both runs. Check
each thread's `Cpus_allowed_list` under `/proc`, then compare changes in
`se.nr_migrations`, worst block duration, missed deadlines and XRUNs.
Fewer migrations alone cannot establish more reliable audio. Remove the
setting before installing an older version.

## Three different timing questions

| Question                             | Quantity at 48 kHz                                     | How to verify                                                                                                   |
| ------------------------------------ | ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| Can the processor keep up?           | 64 frames give 1.33 ms per block.                      | Read the lifetime peak, deadline misses and ALSA XRUNs.                                                         |
| How much audio can the device queue? | Four periods hold 256 frames or 5.33 ms per direction. | Check the negotiated capture and playback parameters. Queue capacity alone cannot establish round-trip latency. |
| When does a note reach the player?   | Depends on the interface, graph, output and speaker.   | Measure the physical path with a repeatable input and a shared recording clock.                                 |

The [resident set](../crates/oxidal-engine/src/resident.rs) aligns rigs
with a delayed Oxidal Pitch separately from everything else. Each group
keeps its own largest reported delay. An enabled Pitch at zero semitones
still belongs to the delayed group. A powered-off Pitch reporting zero
belongs to the other group. Any other plugin delay still counts within
its group. The active rig reports its group's delay until recall completes.

For example, the [Pitch wrapper](../native/pitch/OxidalPitch.cpp) reports
the midpoint of a moving tap. At 48 kHz with a 30 ms window that is 768
frames. A bank containing that rig and an otherwise immediate dry rig
works as follows.

```text
                    steady playing          recall with tails
Pitch rig           768 frames mean         start its send ramp first
Direct rig            0 frames added        start 768 frames later
                                            |------16 ms------|
Pitch send                                  /-------------------->
Direct send                                                   \---->
```

When crossing groups, the faster send waits for the difference in reported
delays. Both returns keep ringing. The outgoing graph can run alongside the
incoming graph while its input is unchanged. Once the outgoing send must
fade, success of the incoming block is required first. To soften changes as
the tap moves, send ramps last at least twice the difference, capped at a
quarter second. A cut into a fresh slower rig instead allows extra time to
fill its history before blending outputs. The one-second switch limit still
applies. No delay line changes length while a rig plays.

A reported midpoint cannot predict the exact timing of a picked note.
Listen across both directions for changes in attack, level and phase.
The 20 ms Pitch window reports 528 frames or 11 ms. Audition chords and
low notes before choosing a shorter window.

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
