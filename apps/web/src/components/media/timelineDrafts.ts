// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { createContext } from 'react';

import type { SongChange } from '@oxidal/design-system/lib/song-changes';

import { songTimeline, type SongTimelineView } from '../../api';
import { deviceSentence } from '../../lib/friendlyError';

type DeviceChange = SongTimelineView['timeline']['changes'][number];
type Role = DeviceChange['room'][number]['role'];

/** Wait for the end of a drag before saving. */
const SAVE_AFTER = 400;

export const partName = (role: Role) => role[0]!.toUpperCase() + role.slice(1);

export const fromDevice = (change: DeviceChange): SongChange => ({
  id: change.id,
  at: change.atMs / 1000,
  preset: change.preset.id,
  savedPreset: change.preset,
  ...(change.morphTarget ? { morphTarget: change.morphTarget } : {}),
  scene: change.scene ?? '',
  room: Object.fromEntries(
    change.room.map(({ role, db }) => [partName(role), db ?? 'mute']),
  ),
  rest: change.rest,
  fade: change.fadeMs / 1000,
});

function toDevice(change: SongChange, view: SongTimelineView): DeviceChange {
  const choice = view.presets.find((p) => p.preset.id === change.preset);
  const preset =
    change.savedPreset?.id === change.preset
      ? change.savedPreset
      : choice?.preset;
  if (!preset) throw new Error('That preset is no longer loaded');
  return {
    id: change.id,
    atMs: Math.round(change.at * 1000),
    preset,
    ...(change.morphTarget ? { morphTarget: change.morphTarget } : {}),
    scene: change.scene || null,
    room: Object.entries(change.room).map(([part, level]) => ({
      role: part.toLowerCase() as Role,
      db: level === 'mute' ? null : level,
    })),
    rest: change.rest,
    fadeMs: Math.round(change.fade * 1000),
  };
}

export interface TimelineDraft {
  view: SongTimelineView;
  changes: SongChange[];
  following: boolean;
  status: 'idle' | 'pending' | 'failed' | 'saved';
  error: string;
  /** Reset the clip selection and Undo history only on an explicit reload. */
  generation: number;
}

function fromView(view: SongTimelineView, generation = 0): TimelineDraft {
  return {
    view,
    changes: view.timeline.changes.map(fromDevice),
    // A new timeline is on as soon as it has something to follow.
    following: view.timeline.revision === 0 || view.timeline.following,
    status: 'idle',
    error: '',
    generation,
  };
}

/**
 * One editor per player session. A song and its rendered mixes share a source.
 * Closing drains pending writes. Keep refused drafts until the player decides
 * what to do, and only a receipt for a saved song after the editor closes.
 * @see docs/media.md
 */
export class TimelineDrafts {
  private sources = new Map<string, string>();
  private drafts = new Map<string, TimelineDraft>();
  private receipts = new Map<string, number>();
  private listeners = new Set<() => void>();
  private saving = new Set<string>();
  private timers = new Map<string, number>();
  private openAsset = '';
  private read = 0;
  private loadError = '';

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private publish() {
    for (const listener of this.listeners) listener();
  }

  private source(asset: string) {
    return this.sources.get(asset) ?? asset;
  }

  snapshot(asset: string) {
    if (this.openAsset !== asset) return null;
    return this.drafts.get(this.source(asset)) ?? (this.loadError || null);
  }

  status(asset: string) {
    const source = this.source(asset);
    const draft = this.drafts.get(source);
    if (draft?.status === 'failed') return 'failed';
    if (draft?.status === 'pending') return 'pending';
    return this.receipts.get(source);
  }

  async open(asset: string): Promise<void> {
    const read = ++this.read;
    this.openAsset = asset;
    this.loadError = '';
    const source = this.source(asset);
    const existing = this.drafts.get(source);
    const recover =
      existing?.status === 'pending' || existing?.status === 'failed';
    if (!recover) this.drafts.delete(source);
    this.publish();
    if (!asset || recover) return;
    try {
      const view = await songTimeline(asset);
      if (read !== this.read) return;
      this.sources.set(asset, view.source);
      // A mix may have opened a draft first started on the original song.
      if (!this.drafts.has(view.source)) {
        const saved = this.receipts.get(view.source);
        if (saved !== undefined && saved !== view.timeline.revision) {
          // A write can finish while the first read of a mix is finding its
          // original song. Read once more with the source now known.
          if (source !== view.source) return this.open(asset);
          this.receipts.delete(view.source);
        }
        this.drafts.set(view.source, fromView(view));
      }
    } catch (cause) {
      if (read !== this.read) return;
      this.loadError = deviceSentence(cause, 'open the timeline');
    }
    this.publish();
  }

  close(asset: string) {
    if (asset !== this.openAsset) return;
    ++this.read;
    this.openAsset = '';
    const source = this.source(asset);
    const draft = this.drafts.get(source);
    if (draft?.status === 'pending') void this.flush(source);
    else if (draft?.status !== 'failed') this.drafts.delete(source);
  }

  edit(source: string, changes: SongChange[], following: boolean) {
    const draft = this.drafts.get(source);
    if (!draft) return;
    // After refusal, even new edits stay local until an explicit retry.
    const status = draft.status === 'failed' ? 'failed' : 'pending';
    this.drafts.set(source, { ...draft, changes, following, status });
    if (status === 'pending' && !this.saving.has(source)) {
      window.clearTimeout(this.timers.get(source));
      this.timers.set(
        source,
        window.setTimeout(() => void this.flush(source), SAVE_AFTER),
      );
    }
    this.publish();
  }

  discard(draft: TimelineDraft, device: SongTimelineView) {
    if (this.drafts.get(device.source) !== draft || draft.status !== 'failed')
      return;
    this.drafts.set(device.source, fromView(device, draft.generation + 1));
    this.receipts.delete(device.source);
    this.publish();
  }

  retry(draft: TimelineDraft, expected = draft.view.timeline.revision) {
    const source = draft.view.source;
    if (this.drafts.get(source) !== draft || draft.status !== 'failed') return;
    this.drafts.set(source, { ...draft, status: 'pending', error: '' });
    this.publish();
    void this.flush(source, expected);
  }

  private async flush(source: string, expected?: number) {
    window.clearTimeout(this.timers.get(source));
    this.timers.delete(source);
    const draft = this.drafts.get(source);
    if (draft?.status !== 'pending' || this.saving.has(source)) return;
    this.saving.add(source);
    try {
      const revision = expected ?? draft.view.timeline.revision;
      const next = await songTimeline(source, {
        expected: revision,
        following: draft.following,
        changes: draft.changes.map((change) => toDevice(change, draft.view)),
      });
      if (
        next.source !== source ||
        next.timeline.revision !== (revision + 1) >>> 0
      )
        throw new Error('The device did not confirm this timeline revision');
      // A save can remove the last reference to an unloaded preset.
      // Keep its identity until the editor closes so Undo can still restore it.
      const ids = new Set(next.presets.map((choice) => choice.preset.id));
      const earlier = draft.view.presets
        .filter((choice) => !ids.has(choice.preset.id))
        .map((choice) => ({ ...choice, loaded: false }));
      const view = { ...next, presets: [...next.presets, ...earlier] };
      const latest = this.drafts.get(source)!;
      this.receipts.set(source, next.timeline.revision);
      if (latest !== draft) {
        // A later edit was based on this write. Keep it and advance only its base.
        this.drafts.set(source, { ...latest, view });
      } else if (this.source(this.openAsset) === source) {
        this.drafts.set(source, { ...draft, view, status: 'saved' });
      } else this.drafts.delete(source);
    } catch (cause) {
      this.drafts.set(source, {
        ...this.drafts.get(source)!,
        status: 'failed',
        error: deviceSentence(cause, 'save the timeline'),
      });
    } finally {
      this.saving.delete(source);
    }
    this.publish();
    if (this.drafts.get(source)?.status === 'pending') void this.flush(source);
  }
}

export const TimelineDraftContext = createContext(new TimelineDrafts());
