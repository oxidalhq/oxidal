# Sound Check and monitoring

Use **Sound Check** while setting up a rig. Open **Monitor** for more detail
and to review recorded history.

| Reading                     | How to use it                                                                            |
| --------------------------- | ---------------------------------------------------------------------------------------- |
| Input and output level      | Check signal and headroom on each channel. These are digital levels in dBFS.             |
| Clips                       | A rising count means samples are reaching full scale. Lower the level and check again.   |
| DSP p95 / deadline          | Shows how much of one audio period processing usually takes. Check the session peak too. |
| Xruns                       | Where reported, watch for changes while playing or switching scenes.                     |
| CPU, memory and temperature | Check the host alongside the audio readings when a rig struggles.                        |

Processing time covers DSP work. Use a physical loopback to measure total
round-trip latency. See [audio setup](audio.md#buffer-times).

The shared monitor also reports the actual saved preset identity of the
running audio owner. Unsaved drafts and stopped owners have no saved identity.
Stage and chord-sheet tools use this typed reference instead of guessing from
a display name or retaining a page's previous selection. Reading monitoring
never loads a preset or changes playback.

## Recorded device history

The local recorder keeps up to 500 MB in 100 rotating files of 5 MB each. It takes a reading about every five seconds and adds readings when it observes a change of preset, scene, audio owner, xrun count, deadline misses or clipped samples. Rapid changes between worker reports can be combined. The JSON export includes dropped and skipped record counts. The dashboard and CSV use the most recent 720 readings. Download the full JSON history before older sessions rotate out.

Use preset ID, scene ID, control revision and elapsed time to group readings. Treat a falling frame counter or a new owner as a new run. DSP percentage is the 95th percentile processing time divided by one period. A late block may fit in the buffers without an ALSA xrun. The CSV keeps these counters separate and includes channel peaks, RMS levels, clips, master gain and the current tone offset. Scene names are local metadata. No instrument audio is recorded.

- Use recorded history to look back at device load and audio health.
- Freeze pauses the displayed history while live resource status continues updating.
- E-paper mode uses a slower refresh and skips chart animation.
- On Linux, per-core CPU load is measured between successive operating-system samples.
- Select a CPU number in recorded history to follow its load.
- Audio thread CPU shows where the active render thread last reported from.
- The scheduler may move it between readings.
- Missing or stale audio leaves that reading unavailable.
- CSV exports append the observed audio CPU and the load of each reported CPU.
- Earlier device records leave the new readings blank.

## Control request audit

Open **Monitor → Control audit** to filter recorded actions by operation,
outcome or time range and export the matching records.

## References

- [Live monitoring](../crates/oxidal-api/src/monitor.rs)
- [Device history](../crates/oxidal-api/src/monitor_history.rs)
- [Control audit](../crates/oxidal-api/src/audit.rs)

## Troubleshooting a crackle during a bank switch

At 48 kHz a 64-frame block has about 1.33 ms to finish. A delayed block can use up some buffer headroom without causing an xrun. Check both counters.

When the rig worker misses that budget, it writes a summary to the worker log at most once every two seconds. The first late block in each interval includes its starting frame, elapsed time, time waiting for the rig lock and the first eight characters of each participating preset revision.

- **Active** is the rig you were playing at the start of the block.
- **Priming**, **crossfade** or **spillover** identifies an incoming rig and how it joins the signal.
- A **tail** still contributes sound. A **draining** rig processes silence to clear its internal history without adding its output.
- Ready rigs at rest are omitted. No audio samples are logged.

The elapsed time includes the lock wait. For example, a long wait points to contention with another operation. A short wait with several tails points to processing or scheduling pressure. The device meter also covers work outside the rig, so its late-block count can be higher.

## Rig health in Focus

**Device health** counts xruns since audio started. Switching prepared rigs can keep that audio session running. The **Xruns** label on the rig shows the increase since this browser started observing that preset. If two xruns occur on Blue Hammer and you switch to Mesa, Device health can show 2 while Mesa shows +0. Check the incident times in Rig health before attributing a dropout to a particular scene.

Click the health dot beside Mute, then **Rig health**. On a phone, open **Preset actions (…)** first. Hover over the dot for the current status or over a meter for help with that reading.

The report takes a snapshot of recent device history. Choose **Refresh** after playing another passage. Opening the report leaves audio and scene selection alone.

| Question                                     | What to check                                                                                                                   |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Did the crackle happen around a change?      | **Across a switch** counts new xruns between two readings with different scenes or presets. Either side could have contributed. |
| Which scene needed the most processing time? | Compare the highest **DSP p95** values. Each is the share of an audio period used by the 95th percentile processing time.       |
| Is a scene clipping?                         | Check output clips and peaks. Peaks in dBFS show headroom. Use **Even out** for perceived loudness.                             |
| How much did I play?                         | Observed time includes silence while the rig ran. A dash means there was too little data to compare.                            |

Oxidal groups the latest recorder session's available readings by preset and scene ID, including repeat visits and live adjustments. It reads up to 720 records. Samples at least three seconds old are ignored. Time and incident counts skip audio restarts and gaps longer than 15 seconds. Fast changes between samples may go unrecorded. **Export device history** downloads all retained monitoring data, including other rigs.
