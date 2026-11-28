import { expect, it } from 'vitest';

import { sceneFollowTarget } from './sceneFollow';

it('follows the equivalent block when a scene makes another path sound', () => {
  expect(
    sceneFollowTarget(
      [
        {
          active: true,
          dim: false,
          blocks: [
            { id: 'plain::chorus', label: 'CS Chorus 2' },
            { id: 'plain::add', label: 'Add', empty: true },
          ],
        },
        {
          active: false,
          dim: true,
          blocks: [
            { id: 'velvet::pitch', label: 'Oxidal Pitch' },
            { id: 'velvet::chorus', label: 'CS Chorus 2' },
          ],
        },
      ],
      'velvet::chorus',
    ),
  ).toBe('plain::chorus');
});

it('keeps a selected block when its path is still sounding', () => {
  expect(
    sceneFollowTarget(
      [
        {
          active: true,
          dim: false,
          blocks: [{ id: 'wide::chorus', label: 'CS Chorus 2' }],
        },
      ],
      'wide::chorus',
    ),
  ).toBeUndefined();
});
