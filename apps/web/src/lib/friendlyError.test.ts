// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { describe, expect, it } from 'vitest';

import {
  DeviceError,
  deviceError,
  errorDetails,
  errorRecovery,
  friendlyError,
} from './friendlyError';

it('explains network failures without the raw Error prefix', () => {
  const message = friendlyError(new TypeError('Failed to fetch'), 'save');
  expect(message).toBe(
    'Could not save. Oxidal is not reachable. Check the Wi-Fi or cable connection, then try again.',
  );
  expect(message).not.toMatch(/Error:/);
});

it('turns stale-confirmation conflicts into a check-again instruction', () => {
  expect(
    friendlyError(
      new Error('Deletion preview changed; review it again'),
      'delete this file',
    ),
  ).toMatch(/^Could not delete this file\. Something changed on the device/);
});

it('words a rig state conflict as a check-again instruction, not a code', () => {
  expect(
    friendlyError(
      new Error('rig_audio_state_conflict; refresh status'),
      'update the rig',
    ),
  ).toMatch(/^Could not update the rig\. Something changed on the device/);
});

it('keeps a device sentence and finishes a fragment', () => {
  expect(
    friendlyError(
      new Error('This file is still used; remove it from what uses it first'),
      'delete',
    ),
  ).toBe(
    'Could not delete. This file is still used; remove it from what uses it first.',
  );
  expect(friendlyError('Error: Preset is busy.', 'play')).toBe(
    'Could not play. Preset is busy.',
  );
});

it('keeps the original text for Details', () => {
  expect(errorDetails(new Error('Error: raw cause'))).toBe('raw cause');
  expect(errorDetails(undefined)).toBe('Unknown error');
});

describe('device error codes', () => {
  it('keeps the code from a failed response and picks one recovery', () => {
    const conflict = deviceError(
      { error: 'Session changed', code: 'conflict' },
      409,
      'x',
    );
    expect(conflict).toBeInstanceOf(DeviceError);
    expect(errorRecovery(conflict)).toBe('refresh');
    expect(
      errorRecovery(deviceError({ error: 'Busy', code: 'busy' }, 409, 'x')),
    ).toBe('retry');
    expect(
      errorRecovery(
        deviceError({ error: 'Protect is on.', code: 'locked' }, 423, 'x'),
      ),
    ).toBe('unlock');
    expect(
      errorRecovery(deviceError({ error: 'Bad', code: 'invalid' }, 422, 'x')),
    ).toBeNull();
    expect(errorRecovery(new Error('plain'))).toBeNull();
    // A body without a code stays a plain error with the fallback text.
    expect(
      deviceError(null, 500, 'Preset operation failed'),
    ).not.toBeInstanceOf(DeviceError);
    expect(deviceError(null, 500, 'Preset operation failed').message).toBe(
      'Preset operation failed',
    );
  });
  it('explains terse device messages by their kind, keeps full sentences', () => {
    expect(
      friendlyError(
        deviceError(
          {
            error: 'Preset library operation already in progress',
            code: 'busy',
          },
          409,
          'x',
        ),
        'save the preset',
      ),
    ).toBe(
      'Could not save the preset. Another change is still running on the device. Try again when it finishes.',
    );
    expect(
      friendlyError(
        deviceError(
          {
            error: 'Protect is on. Turn Protect off to change this.',
            code: 'locked',
          },
          423,
          'x',
        ),
        'change the EQ',
      ),
    ).toBe(
      'Could not change the EQ. Protect is on. Turn Protect off to change this.',
    );
    expect(
      friendlyError(
        deviceError({ error: 'missing', code: 'not_found' }, 404, 'x'),
        'open this preset',
      ),
    ).toBe(
      'Could not open this preset. It is no longer on the device. Refresh to see what is there now.',
    );
  });
});

describe('every failure kind maps to one plain sentence and a fitting recovery (7.24)', () => {
  const coded = (
    code: ConstructorParameters<typeof DeviceError>[1],
    text = 'x',
  ) => new DeviceError(text, code, 500);
  it('storage: full, locked and read-only devices', () => {
    expect(friendlyError(coded('storage'), 'save')).toBe(
      'Could not save. Device storage is full or locked. Free space or unlock storage, then try again.',
    );
    expect(friendlyError(new Error('No space left on device'), 'save')).toMatch(
      /out of storage space/,
    );
    expect(friendlyError(new Error('Read-only file system'), 'save')).toMatch(
      /storage is locked/,
    );
    expect(errorRecovery(coded('storage'))).toBeNull();
  });
  it('capacity and engine: busy, timeout and a missing interface', () => {
    expect(errorRecovery(coded('busy'))).toBe('retry');
    expect(friendlyError(coded('timeout'), 'start audio')).toMatch(
      /took too long/,
    );
    expect(errorRecovery(coded('timeout'))).toBe('retry');
    expect(
      friendlyError(
        new Error(
          'Audio endpoint missing or direction unavailable; refresh devices',
        ),
        'start audio',
      ),
    ).toMatch(/audio interface is not available/);
  });
  it('provider and network: unavailable services retry, sign-in passes through', () => {
    expect(errorRecovery(coded('unavailable'))).toBe('retry');
    expect(
      friendlyError(
        new Error('Cannot reach TONE3000; local presets remain available'),
        'read the sounds',
      ),
    ).toBe(
      'Could not read the sounds. Cannot reach TONE3000; local presets remain available.',
    );
    expect(
      friendlyError(
        coded(
          'unavailable',
          'TONE3000 authorization expired; reconnect your account',
        ),
        'read the sounds',
      ),
    ).toMatch(/authorization expired; reconnect your account\.$/);
    expect(errorRecovery(new TypeError('Failed to fetch'))).toBeNull();
  });
  it('conflict and internal: refresh, and nothing pretends to be fixable', () => {
    expect(errorRecovery(coded('conflict'))).toBe('refresh');
    expect(errorRecovery(coded('internal'))).toBeNull();
    expect(friendlyError(coded('internal', 'worker panicked'), 'save')).toBe(
      'Could not save. Worker panicked.',
    );
  });
});

it('passes the refusal of an unknown TONE3000 routing through unchanged', () => {
  expect(
    friendlyError(
      deviceError(
        {
          error:
            'This preset uses a TONE3000 routing that this version of Oxidal cannot play yet.',
          code: 'invalid',
        },
        422,
        'fallback',
      ),
      'import the preset',
    ),
  ).toBe(
    'Could not import the preset. This preset uses a TONE3000 routing that this version of Oxidal cannot play yet.',
  );
});
