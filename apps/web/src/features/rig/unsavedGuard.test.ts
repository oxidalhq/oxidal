import { afterEach, expect, it } from 'vitest';

import { confirmLeavingEdits, setUnsavedGuard } from './unsavedGuard';

afterEach(() => setUnsavedGuard(null));

it('lets a Library action through when no rig is asking', async () => {
  expect(await confirmLeavingEdits('Bridge')).toBe(true);
});

it('passes the answer of the rig that owns the unsaved edits', async () => {
  const asked: string[] = [];
  setUnsavedGuard(async (name) => {
    asked.push(name);
    return false;
  });
  expect(await confirmLeavingEdits('Bridge')).toBe(false);
  expect(asked).toEqual(['Bridge']);
});
