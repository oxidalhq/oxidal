import { expect, it } from 'vitest';

import { cardLine } from './cardActions';
import type { CardState, SoundItem } from './oxidalSounds.model';
import type { OxidalSounds } from './useOxidalSounds';

const ready = { kind: 'ready' } as CardState;
const unit = {} as OxidalSounds;
const sound = (sceneNames: string[]) => ({ sceneNames }) as SoundItem;

it('lists the scenes of a ready sound and leaves the line out without any', () => {
  expect(cardLine(sound(['Clean', 'Lead']), ready, unit)).toMatch(/^Scenes: /);
  expect(cardLine(sound([]), ready, unit)).toBe('');
});
