// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { expect, it, vi } from 'vitest';

import type { RestoreState } from '../api';
import { DeviceError } from './friendlyError';
import { LibraryLoader, type LoadTransport } from './libraryLoad';
import { CHUNK_BYTES } from './mediaUpload';

const fast = { retry: 5, poll: 1 };
const load = (change: Partial<RestoreState> = {}): RestoreState => ({
  id: 'r1',
  name: 'backup.tar',
  bytes: CHUNK_BYTES + 10,
  received: 0,
  phase: 'receiving',
  checked: 0,
  check_bytes: 0,
  review: null,
  reason: null,
  ...change,
});
const file = () => new File([new Uint8Array(CHUNK_BYTES + 10)], 'backup.tar');

/** A device that keeps what it received, as the real one does. */
function device() {
  let state: RestoreState | null = null;
  const api = {
    restoreStatus: vi.fn<LoadTransport['restoreStatus']>(async () => ({
      restore: state,
      unfinished: false,
    })),
    startRestore: vi.fn<LoadTransport['startRestore']>(async () => {
      state ??= load();
      return state;
    }),
    sendRestorePiece: vi.fn<LoadTransport['sendRestorePiece']>(
      async (_id, offset, piece) => {
        state ??= load();
        if (offset !== state.received) return state;
        const received = offset + piece.size;
        state = {
          ...state,
          received,
          phase: received === state.bytes ? 'checking' : 'receiving',
        };
        return state;
      },
    ),
    applyRestore: vi.fn<LoadTransport['applyRestore']>(async () => {
      state = load({ phase: 'done' });
      return { ...state, phase: 'restoring' };
    }),
    closeRestore: vi.fn<LoadTransport['closeRestore']>(async () => {
      state = null;
    }),
  };
  return { api, put: (next: RestoreState | null) => (state = next) };
}

it('sends the file in pieces from the place the device confirmed', async () => {
  const { api, put } = device();
  put(load({ received: CHUNK_BYTES }));
  const loader = new LibraryLoader(api, fast);
  await loader.send(file());
  expect(api.sendRestorePiece).toHaveBeenCalledOnce();
  expect(api.sendRestorePiece.mock.calls[0]?.[1]).toBe(CHUNK_BYTES);
  expect(loader.snapshot().status?.restore?.phase).toBe('checking');
  expect(loader.snapshot().sending).toBe(false);
});

it('carries on by itself after the connection was lost', async () => {
  const { api } = device();
  api.sendRestorePiece.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  const loader = new LibraryLoader(api, fast);
  const paused: boolean[] = [];
  loader.subscribe(() => paused.push(loader.snapshot().paused));
  await loader.send(file());
  expect(paused).toContain(true);
  expect(api.sendRestorePiece.mock.calls.map((call) => call[1])).toEqual([
    0,
    0,
    CHUNK_BYTES,
  ]);
  expect(loader.snapshot().paused).toBe(false);
  expect(loader.snapshot().error).toBeNull();
});

it('stops with the reason when the device refuses the file', async () => {
  const { api } = device();
  const refusal = new DeviceError('No space', 'storage', 507);
  api.startRestore.mockRejectedValueOnce(refusal);
  const loader = new LibraryLoader(api, fast);
  await loader.send(file());
  expect(loader.snapshot().error).toBe(refusal);
  expect(api.sendRestorePiece).not.toHaveBeenCalled();
});

it('cancels while a piece is on its way', async () => {
  const { api } = device();
  api.sendRestorePiece.mockImplementationOnce(
    (_id, _offset, _piece, signal) =>
      new Promise((_, reject) =>
        signal?.addEventListener('abort', () =>
          reject(new DOMException('aborted', 'AbortError')),
        ),
      ),
  );
  const loader = new LibraryLoader(api, fast);
  const sent = loader.send(file());
  await vi.waitFor(() => expect(api.sendRestorePiece).toHaveBeenCalled());
  await loader.close();
  await sent;
  expect(api.closeRestore).toHaveBeenCalledOnce();
  expect(loader.snapshot()).toMatchObject({
    sending: false,
    error: null,
    status: { restore: null },
  });
});

it('follows the load until it is done', async () => {
  const { api, put } = device();
  put(load({ phase: 'ready' }));
  const loader = new LibraryLoader(api, fast);
  loader.subscribe(() => {});
  await loader.refresh();
  await loader.add();
  expect(api.applyRestore).toHaveBeenCalledWith('r1');
  await vi.waitFor(() =>
    expect(loader.snapshot().status?.restore?.phase).toBe('done'),
  );
});
