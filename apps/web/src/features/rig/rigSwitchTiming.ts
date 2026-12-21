// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { RigAudioState } from '../../api';

const entry = 'oxidal.rig.switch';
type Origin = 'picker' | 'prepared' | 'observed';
type Step =
  | 'requested'
  | 'observed'
  | 'request-failed'
  | 'readback-failed'
  | 'document-ready'
  | 'document-failed'
  | 'worker-confirmed'
  | 'graph-committed'
  | 'superseded'
  | 'unavailable'
  | 'stopped'
  | 'failed';

function settings(state: RigAudioState) {
  const output = state.configured?.stream?.output;
  return {
    scene: state.control?.scene ?? null,
    sampleRate: output?.sample_rate,
    bufferFrames: output?.period_frames,
  };
}

// Browser time only. External recalls start at the first observed change.
// Keep names, session tokens and error bodies out of the performance timeline.
export class RigSwitchTiming {
  private active?: {
    started: number;
    origin: Origin;
    source?: string;
    target: string;
    cached: boolean;
    prepared: boolean;
  };
  private confirmedSession?: string;
  private readonly available = new Set<string>();

  private mark(step: Step, state?: RigAudioState) {
    if (!this.active) return;
    try {
      performance.mark(entry, {
        detail: {
          ...this.active,
          step,
          elapsedMs: performance.now() - this.active.started,
          ...(state && settings(state)),
        },
      });
    } catch {
      // Older browsers may not support User Timing with details.
    }
  }

  start(before: RigAudioState, target: string, origin: Origin) {
    this.mark('superseded');
    this.active = undefined;
    this.confirmedSession = undefined;
    try {
      if (performance.getEntriesByName(entry, 'mark').length >= 160)
        performance.clearMarks(entry);
      this.active = {
        started: performance.now(),
        origin,
        source: before.control?.source_revision ?? before.configured?.revision,
        target,
        cached: this.available.has(target),
        prepared: !!before.control?.prepared?.some(
          (row) => row.revision === target && !row.error,
        ),
      };
    } catch {
      return;
    }
    this.mark(origin === 'observed' ? 'observed' : 'requested', before);
    if (this.active.cached) this.mark('document-ready');
  }

  document(revision: string, ready: boolean) {
    if (ready) this.available.add(revision);
    if (this.active?.target === revision)
      this.mark(ready ? 'document-ready' : 'document-failed');
  }

  failed(step: 'request-failed' | 'readback-failed') {
    this.mark(step);
  }

  accept(previous: RigAudioState | null, next: RigAudioState) {
    const revision = next.configured?.revision;
    if (
      next.phase === 'failed' ||
      next.phase === 'stopped' ||
      next.phase === 'unavailable' ||
      !revision
    ) {
      this.mark(
        next.phase === 'failed' || next.phase === 'stopped'
          ? next.phase
          : 'unavailable',
      );
      this.active = undefined;
      return;
    }
    const changed = previous && previous.configured?.revision !== revision;
    if (
      previous &&
      (this.active?.target !== revision ||
        (this.confirmedSession &&
          this.confirmedSession !== next.control?.session))
    ) {
      if (changed || (this.active && this.confirmedSession))
        this.start(previous, revision, 'observed');
      else if (this.active) {
        this.mark('superseded');
        this.active = undefined;
      }
    }
    if (
      this.active?.target === revision &&
      !this.confirmedSession &&
      next.phase === 'running' &&
      next.control?.source_revision === revision
    ) {
      this.confirmedSession = next.control.session;
      this.mark('worker-confirmed', next);
    }
  }

  // React committed a matching graph model. This does not measure display paint.
  committed(revision: string, session: string) {
    if (this.active?.target !== revision || this.confirmedSession !== session)
      return;
    this.mark('graph-committed');
    this.active = undefined;
  }
}
