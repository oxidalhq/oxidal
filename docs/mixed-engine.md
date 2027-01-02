# Mixed rigs and scenes

A mixed rig puts native tones and supported LV2 effects in one signal chain.
Oxidal prepares the graph before playback and runs it in a supervised worker.

| Choose            | When you want                                                      |
| ----------------- | ------------------------------------------------------------------ |
| Serial chain      | Saved native tones and effects arranged in order.                  |
| Split amp and cab | An effect between the amp and cabinet stages of a compatible tone. |
| Scenes            | Preloaded branches with a shared output chain.                     |

## Morph

[Morph](morph.md) uses the playing rig’s prepared path gains and continuous LV2 scene ports. One device-side gesture moves the entire group. The audio worker measures progress in rendered frames. The browser displays the last confirmed position and can close during a footswitch ramp. Recalling a scene clears the overlay. A saved copy keeps the underlying control values.

## Spillover and scene blend

For a mixed rig, open the gear labelled **Ask** or **Auto-discard** in Rig,
or find **Rig spillover** in **Tools**. Set the policy on the outgoing rig.
**Preserve** fades its guitar input and mixes the remaining return until quiet.
**Cut** fades the whole output. A long tail can add processing load and
temporarily prevent a different starting scene on that rig.

An outgoing rig stops after two quiet seconds. With **Preserve**, a rig using
Oxidal Echo waits half a second longer than its echo time when that is more.
A sleeping scene branch follows the same rule while its tail is heard.
Other delay plugins with gaps over two seconds can still lose their repeats.
**Prepare Bank** waits for tails to end and names the rig that is still ringing.

**Apply and reload** interrupts playback to edit a working copy. Save it,
then check that the saved revision is in the prepared bank. Factory originals
stay unchanged. Reloading an unprepared rig or restarting audio loses tails.

For changes inside one preset, open the scene row **⋯ → Scene change**.
The normal choice is **Trails** or **Cut**, depending on the scene routing.
**Blend** extends the outgoing fade from 0.5 to 10 seconds. The device
remembers the time per preset. Returning to the normal choice turns Blend
off. This does not change the rig spillover setting or the bank fade time.
For shared ambience, keep delay and reverb active after the scene paths join.

## Three ways a sound changes

- **Scenes inside a prepared rig:** a scene change adjusts path gains, bypasses
  and supported controls with sample-smoothed fades. Prepared processors stay
  running, and delay or reverb placed after the path mix can keep its tail.
- **Prepared whole rigs:** **Gapless Bank** loads a group of alternatives
  before playback, on the same audio stream. Switching primes the incoming rig
  and crossfades to it without loading a plugin during the switch. Supported
  outgoing tails can continue until quiet.
- **Rigs that load on recall:** a rig that was not prepared is checked in an
  isolated worker and replaces the current stream only after it produces
  audio. This path can reopen the audio device, so it can interrupt the sound.

The prepared paths have automated coverage. Whether a switch is free of
dropouts on real hardware still depends on the computer, the USB audio
interface, the buffer size and the rig load. See [audio setup](audio.md).

## Restore one LV2 block's defaults

The running rig exposes **Restore factory defaults** for a selected LV2 block.
It uses the worker's exact node and control revision, and refuses while the rig
is preparing, switching, or fading a scene. The worker applies one
[verified control update](lv2.md#restore-factory-defaults). The
finished update appears in the rig's confirmed controls and is included in the
next explicit Save. The saved preset and any stored scene settings keep their
values until explicitly edited and saved.

From **Changes → Discard all changes…** on the chain bar, confirm **Discard edits and reload**
to reopen the playing preset version with its saved values. Audio restarts and
releases any caught loop. The device keeps the stream configuration and MIDI
mapping. If another viewer edits the rig during confirmation, reopen Discard to
review the current state.

## The rig canvas

Rig draws every topology with one renderer: a straight chain, any routing tree
and scene lanes. Blocks sit on a wire with a **+** in every gap. The **+** offers
**Add effect** or **Split here**. Split here makes two paths: the effect you
choose goes on Path 1 and Path 2 starts dry, with **+ Add effect** to fill it.

- **Paths.** A split stacks its paths, each captioned with its level and pan.
  Each path has a level, a pan and **Invert polarity**. Use **Add path** to
  add another and the path levels dialog to copy or remove one. There is no
  separate path or nesting limit: a rig holds up to 1024 nodes in all
  (`MAX_RIG_NODES` in `crates/oxidal-graph`), and the device's DSP and CPU
  load set the practical limit well before that.
- **Align paths** and **Match paths** work on paths that play together. Oxidal
  plays a test riff through the current sound in the background and compares
  the paths where they join. Playing continues while it listens.
  - **Align paths** compares each path with Path 1. It turns over a path that is
    upside down and lets the earlier paths wait, so that two captures of one amp
    add up instead of cancelling. It changes the whole preset, with a short
    restart. Paths that share too little stay as they are.
  - **Match paths** turns the louder paths down until all are equally loud. It
    changes the current sound only, and keeps each path's pan and polarity.
  - **Undo** takes either back. **Remove delay** clears a saved delay.
- **Moving blocks.** Drag a block to any gap, within a path or across paths.
  Without a pointer, focus the block and press Alt with an arrow key.
- **E-paper.** With the E-paper display setting the chain is a numbered list
  with path labels and buttons only. There is no dragging; level and pan use
  raise and lower steps.
- **Scenes.** In a scene preset each scene is a path of the scene split. Effects
  can go ahead of the scenes (shared by every scene), inside a scene after its
  tone, and after the scenes (shared again).
- **Read-only drawings.** A preset whose routing the editor cannot read is still
  drawn with its blocks and paths, but it cannot be rearranged there.

## Serial composition from saved tones

Open **Library → New preset**, add saved tones and installed effects, then
arrange them in order. For a mono effect, choose left, right or an average of
both inputs. Start playback to check the chain before saving.

## Separate amp/cab authoring

A compatible saved tone can be turned into linked amp and cab stages. The
supported split runs at 48 kHz and retains the exact saved source. Choose the
input and confirm the amp-head stage before adding effects between the two.

## Preloaded scenes and shared effects

- Select a scene to recall its branch mix. Toggle individual branches to try a
  different mix, then use **Update scene** to keep it.
- Put delay or reverb after the selector if you want its existing tail to carry
  through the switch.
- Branches remain ready and can use CPU even when muted. Check processing health
  with the full rig running.
- Use MIDI program changes or CC mappings for supported scene and branch controls.
- A scene can also set effect controls, such as a swell or delay time. Smooth
  controls glide over the preset's scene fade; stepped ones (modes, switches,
  note divisions) change while their branch is silent. See
  [scene changes and stepped controls](lv2.md#scene-changes).
  The scene's settings list marks each control **glides** or **switches when
  silent**, and a scene keeps up to 32 control values. To rename, reorder,
  duplicate, delete or copy scenes, see [scene management](library.md#scene-management).

- Version 3 scenes can also bypass nodes in a serial chain or a split.
- They name the same native or LV2 processor nodes in every scene, up to 128 nodes.
- The bypass transition blends each processor's output with its latency-aligned input over the preset's scene fade.
- The processor keeps running so its history is ready when the next scene switches it back on.
- Selecting another scene during the fade starts from the blend already reached.
- A bypassed processor still uses CPU.
- Direct bypass edits to the same nodes use that fade too.

The mixed worker confirms the target bypass values in its normal controls as
soon as it accepts the scene. Save retains the scene definitions and writes the
confirmed bypass values as the new preset defaults. Resume also restores those
confirmed targets. An in-flight blend and DSP history end with the session.

The shared `/api/v1/scene-draft` response includes a revision. When a draft
contains bypass or native capture edits, updating or clearing it requires that revision as
`expected_revision` in the PUT body. A stale revision returns HTTP 409 and
leaves the draft intact. Scene draft changes stay in the daemon until saved
to a preset.

- Version 4 scenes also set the input gain, output gain and mix of specific NAM and IR captures.
- The mixed worker validates the outer processor node and the capture's stable native ID, then writes the confirmed targets in one owner-thread operation.
- The native 50 ms smoothers continue from their current audio values.
- The preset's merge and bypass fades have their own timing.
- Working recovery restores confirmed targets, and Save keeps the capture IDs in the embedded tone or the derived amp/cab recipe.

The worker reports `capture_defaults` from the immutable saved bundle when it
can report the complete list. Working changes and the startup scene can
change the current controls without changing those saved defaults. A version 4
preset can name its startup scene, which the worker applies before audio starts.

### Selective stomp groups

A stomp group switches only its listed blocks. For example, assign Echo and
Bloom to **Wet**. Pressing Wet turns both on when either is off and turns both
off when both are on. A manually changed TS9 stays where the player put it
until another action changes it. Recalling a named scene restores that scene's
saved settings, including its assignments for the grouped blocks.

- The required portable extension `urn:oxidal:stomp-groups:1` stores a `groups` array of 1–16 entries, each with an `id`, `name` and `nodes`.
- IDs start with an ASCII letter and contain at most 64 ASCII letters, digits, underscores or hyphens.
- Names are trimmed and at most 80 UTF-8 bytes.
- Each group lists 1–16 distinct graph processor IDs present in the saved bypass targets of every scene.
- Eligible targets include LV2 processors and whole native graph nodes.
- Switching a block inside a native node uses the separate native scene format below.

`POST /api/v1/rig-audio` accepts `stomp_group` with a group ID and the
current worker session and revision. The worker checks every target before
starting their latency-aligned bypass ramps at the same stream position.
Readback reports group **On**, **Off** or **Mixed** from the confirmed target
states and keeps the last selected named scene separately.

Use the playing rig's MIDI controls to map a CC to a stomp group. The
device-local binding uses the group's ID and `toggle` mode. A press at 64
or above invokes the same worker command as touch. Lower values leave the
sound alone. Protect allows the performance action from either input and
guards assignment edits.

### Warm bypass inside a native tone

Version 5 scenes can switch a prepared NAM or IR inside a native block. The
native processor keeps running the capture and its EQ and gains while its
audible output fades to dry. Returning to the capture uses the history built
while it was bypassed. An outer bypass on the same block also keeps the inner
processors running.

Version 5 reports the actual native fade and scalar glide. Reapplying settled
controls leaves the scene ready. A scalar change on a cold, silent block settles
immediately. A pending model preparation blocks a scene change without committing
that preparation. If an armed block fails during rendering, the worker reports
the failure and releases the audio stream.

The worker distinguishes saved `native_bypass_defaults` from the live keys
in `native_bypass_armed`. The same inner power controls work as warm
adjustments once a version 5 scene preset has prepared them. Save keeps the
confirmed power settings and scene definitions in the new preset. An extracted
amp/cab pair keeps its exact source bytes.

- An armed lane keeps the same loaded NAM positions for calibration and IR channel selection while scenes change.
- At 1× the bypass endpoint uses the direct chain input.
- At 2×, 4×, and 8× an armed IR runs a second resampling island on its dry input.
- Both islands keep independent filter history.
- The bypass retains that filter response.
- The whole preset uses one host rate conversion for both endpoints.
- Arming counts all resident warm buffers against one 32 MiB limit before reserving the additional adapter storage.

With version 5, extracted Amp and Cab each convert at their own host-facing
ports. The two stages use the same optional oversampling factor and can have
LV2 processing between them. Their separate conversion paths have their own
delay and filter response. Legacy pairs still require 48 kHz at 1×.

For an armed node, model replacement and whole-native structure, settings and
Undo edits first build an isolated candidate. The device checks all dependent
scene IDs and the resident memory budget while the current worker still owns
audio. Removing an armed target is refused. After an accepted edit the device
fades out the previous worker, starts the re-armed replacement and retains
the previous working state if that startup fails. Pi timing and physical
input/output still need qualification.

### Sleeping scene branches

A preset with the required `urn:oxidal:sleep-branches:1` extension can stop
processing independent muted branches. Each branch starts at its declared
mono Gain nodes and ends at the return gain ports in its scene branch entry.
Preparation refuses overlapping routes, hidden inputs, undeclared outputs,
and scene changes to processing inside the tail path. A shared downstream
processor remains active and can still have its own scene controls.

Saved rigs with older scene declarations can preview a sleep plan from their
existing return routes. The plan places unity sends on the exact edges that
enter an independent processing branch. Shared and dry paths stay scheduled.
Publication applies the plan only when explicitly requested, and writes a new
immutable revision. The preview checks routing. Plugin compatibility and
buffer admission are checked when the revised rig prepares to play.

| Stage        | What happens to the branch                                                                                                 |
| ------------ | -------------------------------------------------------------------------------------------------------------------------- |
| **Trails**   | Sends fade out. The return keeps its previous level so the tail can ring.                                                  |
| **Blend**    | Input continues until the return fade finishes, then the sends close.                                                      |
| **Draining** | The processor keeps running until its sends reach zero and the output stays quiet for two seconds plus the prepared delay. |
| **Asleep**   | Processing stops. Processors and memory stay loaded.                                                                       |

Quiet output stays below 1e-5 full scale and moves by less than 2e-7 within each block. A small constant offset from the TONE3000 DC filter can count as quiet. A held level or continuous feedback tail keeps the branch running.

**When you change scenes**

1. The old scene plays while Oxidal primes the sleeping branch with live input for the prepared graph delay plus one period.
2. The device reports requested and active scene IDs separately. A later request can replace a pending one.
3. If preparation fails, the old scene keeps playing. The failed branch needs another preparation attempt.

Turning sleep off prepares muted branches before a new return uses them. Save and working recovery retain the confirmed setting.

**At startup, retry or a buffer change**

Unused branches start asleep, avoiding the cost of draining all branches together. The owner thread first runs each sleeping native model through 8,192 frames of silence. Models already bound to the render thread are left alone.

This warm-up brings the first wake close to a continuously running model. Without it, the difference reached about 0.08 for the first 30 ms. See the [first-wake comparison](capacity.md#switching-to-a-sleeping-scene).

**Processing limits**

The worker counts active, priming and draining branches against the same limit as when every branch runs. On one Pi, [nine presets used as scenes](capacity.md#scenes-with-sleeping-branches) took about a fifth of the processing time of all nine playing together. Test other rigs and devices before relying on sleep to run larger rigs.

## Changes since saved

- Every confirmed control in the rig state carries `saved` while its playing value differs from what the saved preset holds.
- With scenes, the saved value is the playing scene's own value when the scene sets that control, so recalling a scene is never reported as an edit.
- Effect settings, bypass, path levels and capture settings all use the same field, so a client lists the changes, plays the saved sound (send each `saved` value as an ordinary control command) and undoes one change without reading the preset file.

## Preset list blocks

`GET /api/v1/presets/rigs` answers with 20 presets. `limit` raises that to at
most 500, and `after` continues behind the revision in `next`.

Each entry of `GET /api/v1/presets/rigs` carries `blocks`: the preset's capture
(`tone3000`) and effect (`lv2`, with its `plugin_uri`) blocks in signal order,
each path of a split in turn before what follows the paths, with `bypassed` for
a block saved turned off. A library list draws a preset's chain from it without
opening the preset; it names effects from its own plugin catalog.

`GET /api/v1/presets/rigs/{revision}/blocks` lists the NAM and IR blocks inside
each TONE3000 preset the rig carries, keyed by the preset's SHA-256. It reads
the rig's own copies, so the preset library does not need to hold them.

## Whole-native authoring and portable instance settings

Whole-native blocks support live control and EQ edits, NAM and IR audition, and
saving an independent copy. Some settings, including oversampling, require a
fresh preparation step. Portable saves can retain native resources and supported
LV2 state. See [LV2 compatibility](lv2.md) for plugin limits.

## Confirmed session recovery

Use **Resume** to reopen a supported session after a restart. Boot playback is a
separate choice in Audio settings. See [audio setup](audio.md#what-plays-at-power-on).

## Realtime render thread

The worker prepares processors and routing before opening the audio stream.
The render thread owns the duplex stream. Control and model changes are handled
by the worker outside the render loop. Plugin-reported delay is used for
supported graph alignment. Measure physical latency and dropouts on the device
with your intended interface and rig.

The parallel renderer assigns consecutive prepared rigs to the audio thread
and up to three helpers in turn. Native ports stay on their original threads.
Dormant rigs assigned to the audio thread warm up during pre-roll, before
ALSA starts. Queue storage is reserved when preparing the bank.

For preserved tails, the incoming rig must succeed before the outgoing
guitar feed can fade. Older returns receive silence, so they can run beside
either rig. At each block the renderer estimates the time needed on each
thread from recent processing times. It puts each independent return into the
batch that adds less time to the longest thread. It still processes each
return once, mixes in the same order and waits for both batches before reusing
any buffers. A failed switch leaves the previous feed at full strength.
Cut switches and pending starting scenes retain their existing timing.
A silent send uses positive zero even during a different rig's fade. This
keeps the sign of the incoming guitar from restarting constant-input detection
on a settled NAM return. A closed scene send follows the same rule. A fixed
single gain processes the buffer as one block, while a moving gain still
advances per sample. Echoes and other effects continue to run.

On Linux with ALSA, the render lock requests priority inheritance. This lets
the control thread finish its current operation at the waiting audio thread’s
priority. If the system lacks support, the worker logs the reason and keeps
the standard Rust mutex.

For a prepared bank, the owner checks two rigs at a time and releases the
render lock between groups. It still checks every session on each maintenance
pass. A status request captures the playing rig, tail states and errors
together. For banks with more than four residents, the owner then takes
references to prepared controls in groups of up to four. It releases the
lock between groups and compares controls and EQ outside the lock. A switch
during this work does not change which slot was active at capture. If
another owner takes write access during the read, the worker captures the
whole reply again under one lock. A cached comparison remains valid only
while the controls, baselines and sleep setting still match.

A repeated tempo and tap division refresh the active and incoming rigs and
any returns that are still processing. Changing or clearing the tempo reaches
the whole bank. In parallel graphs without sleeping branches, the worker
prepares ready gains and filters before grouping independent amps. Each
cabinet still runs after its head. Merge inputs keep their original order.

For controller recall, the owner holds a reference to the prepared target
list. It checks MIDI bindings after releasing the audio lock, then verifies
the session and revision under the lock before switching. Bank, scene,
tempo, host utility and status work near the next expected live block can
release the lock once and wait for the boundary. The requested delay is
limited to one fifth of a period or 200 µs, whichever is smaller. The owner
may wake later under load. The render thread never sleeps for this policy.
The worker reports its longest lock wait from 100 µs per reporting interval,
with the last overlapping operation if known.

Look at both the audio deadline counter and the device XRUN counter. For
each late callback, the worker records the frame and times for host input,
the rig, host output and the output guard. Lock wait is included in rig time.
The control thread logs up to 64 records every two seconds. If the buffer
is full or busy, the worker counts omitted records separately. Recording
stops when the stream closes, so use the device counters for totals.

The worker journal also shows the first late rig render in each interval,
including time spent waiting for the rig lock. It gives each sounding rig's
render thread, elapsed microseconds, native and LV2 times and slowest
processor or parallel group. A group label identifies the first scheduled
node. The slowest member can be elsewhere in the group. These intervals include preemption
and any internal parallel work, so they can overlap. Several outgoing rigs can
still be rendering their tails while the next rig starts.

## References

- [Routing and rendering code](../crates/oxidal-engine/src)
- [Mixed engine qualification](../crates/oxidal-engine/examples/qualify_mixed.rs)
- [Worker and API tests](../crates/oxidal-api/tests/rig_playback.rs)

## Starting scenes in the set list

Two set entries can recall the same saved revision with different starting
scenes. Set-list recall, Next and Previous, and Program Change use the entry's
resolved revision and scene. A prepared alternative stays inaudible while its
starting scene settles and the worker verifies its output. A refusal leaves the
current resident playing and preserves the current set-list position. If the
alternative is still contributing an earlier tail, the worker refuses a
different starting scene until that tail has finished.

A rig that loads on recall checks its saved starting scene in an isolated
worker before replacing the current sound. The new stream starts at that scene
and confirms processed frames before the device reports the entry as selected.
This path reopens the audio device. Protect allows recalls of the current rig
or an already prepared alternative.

## Build a rig from captures

The Library builds an owned rig from four verified NAM assets and their
confirmed roles. Enter the captures in Clean, Crunch, Lead, Dirt order. The
rig starts on Clean. Each scene opens one capture return and keeps the
shared Echo and Bloom after the returns. The capture processors run at 1×
oversampling and stay warm during scene changes.

A separate WAV cabinet processes the amp returns together. Full-rig returns
join after the cabinet. The build refuses role mismatches and checks the
embedded native files, routing, native loading and all four scenes in an
isolated worker before publishing. Existing audio keeps running during the
build. The saved rig owns its embedded captures and cabinet.

A retry with the same request ID and inputs returns the same saved revision.
Change the request ID when starting a different build. The isolated 48 kHz
check verifies preparation and rendering. Playback still checks the selected
device configuration and the rig's resource needs.
