// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  applyRestore,
  closeRestore,
  type RestoreState,
  type RestoreStatus,
  restoreStatus,
  sendRestorePiece,
  startRestore,
} from '../api';
import { DeviceError, isNetworkFailure } from './friendlyError';
import { CHUNK_BYTES } from './mediaUpload';

/** What the sender calls on the device; tests pass their own. */
export interface LoadTransport {
  restoreStatus: typeof restoreStatus;
  startRestore: typeof startRestore;
  sendRestorePiece: typeof sendRestorePiece;
  applyRestore: typeof applyRestore;
  closeRestore: typeof closeRestore;
}

export interface LoadView {
  status: RestoreStatus | null;
  /** This screen has the file and is sending it. */
  sending: boolean;
  /** The connection was lost; sending carries on by itself. */
  paused: boolean;
  /** What the device refused, for one notice. */
  error: unknown;
}

const defaults: LoadTransport = {
  restoreStatus,
  startRestore,
  sendRestorePiece,
  applyRestore,
  closeRestore,
};

const WORKING: RestoreState['phase'][] = ['receiving', 'checking', 'restoring'];

/** Worth waiting for: the network or a busy device, not a refusal. */
function transient(error: unknown) {
  return error instanceof DeviceError
    ? ['timeout', 'unavailable'].includes(error.code)
    : isNetworkFailure(error);
}

/**
 * Sends a backup to the device in pieces and follows the load. It lives
 * outside the Settings page, so opening another page does not stop it. The
 * load itself belongs to the device: every screen shows the same one, and
 * choosing the same file again carries on where the device stopped receiving.
 * @see docs/library.md#load-a-backup
 */
export class LibraryLoader {
  private view: LoadView = {
    status: null,
    sending: false,
    paused: false,
    error: null,
  };
  private listeners = new Set<() => void>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private abort: AbortController | null = null;

  constructor(
    private readonly api: LoadTransport = defaults,
    private readonly delays = { retry: 3000, poll: 700 },
  ) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
      if (!this.listeners.size) clearTimeout(this.timer);
    };
  };
  snapshot = () => this.view;

  private set(change: Partial<LoadView>) {
    this.view = { ...this.view, ...change };
    for (const listener of this.listeners) listener();
  }
  private show(restore: RestoreState | null) {
    this.set({
      status: { restore, unfinished: this.view.status?.unfinished ?? false },
    });
  }

  /** Reads the load, and keeps reading while someone watches work go on. */
  refresh = async () => {
    clearTimeout(this.timer);
    let again = true;
    try {
      const status = await this.api.restoreStatus();
      // A piece's own answer is newer than a status asked for before it.
      if (!this.view.sending) this.set({ status });
      again = !!status.restore && WORKING.includes(status.restore.phase);
    } catch (error) {
      if (!transient(error)) {
        this.set({ error });
        again = false;
      }
    }
    clearTimeout(this.timer);
    if (again && this.listeners.size && !this.view.sending)
      this.timer = setTimeout(() => void this.refresh(), this.delays.poll);
  };

  private wait() {
    return new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        window.removeEventListener('online', done);
        resolve();
      };
      const timer = setTimeout(done, this.delays.retry);
      window.addEventListener('online', done);
    });
  }

  /** Sends the file, or the rest of it when the device has a part already. */
  async send(file: File) {
    if (this.view.sending) return;
    const abort = new AbortController();
    this.abort = abort;
    this.set({ sending: true, paused: false, error: null });
    try {
      let state: RestoreState | null = null;
      while (!abort.signal.aborted) {
        try {
          // Asking again after a lost answer gives the confirmed place.
          state ??= await this.api.startRestore(file.name, file.size);
          if (abort.signal.aborted) break;
          this.set({ paused: false });
          this.show(state);
          if (state.phase !== 'receiving') break;
          const from: number = state.received;
          const next: RestoreState = await this.api.sendRestorePiece(
            state.id,
            from,
            file.slice(from, from + CHUNK_BYTES),
            abort.signal,
          );
          // The device is still writing the piece whose answer was lost.
          if (next.phase === 'receiving' && next.received === from)
            await this.wait();
          state = next;
        } catch (error) {
          if (abort.signal.aborted) break;
          if (!transient(error)) throw error;
          this.set({ paused: true });
          state = null;
          await this.wait();
        }
      }
    } catch (error) {
      if (!abort.signal.aborted) this.set({ error });
    } finally {
      if (this.abort === abort) {
        this.abort = null;
        this.set({ sending: false, paused: false });
        await this.refresh();
      }
    }
  }

  /** The player agreed to the review. */
  async add() {
    const id = this.view.status?.restore?.id;
    if (!id) return;
    this.set({ error: null });
    try {
      this.show(await this.api.applyRestore(id));
    } catch (error) {
      this.set({ error });
    }
    await this.refresh();
  }

  /** Cancels a load, or closes the message of one that is over. */
  async close() {
    this.abort?.abort();
    this.abort = null;
    this.set({ sending: false, paused: false, error: null });
    try {
      await this.api.closeRestore();
    } catch (error) {
      this.set({ error });
    }
    await this.refresh();
  }
}

/** One load at a time, shared by every page of this browser tab. */
export const libraryLoader = new LibraryLoader();
