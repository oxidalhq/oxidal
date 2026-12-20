import {
  RigPreferences as Panel,
  RigPreferencesButton as Trigger,
} from '@oxidal/design-system/patterns/rig-preferences';

import { useResource } from '../../resourceContext';
import { EvenOutPreset } from './EvenOutPreset';

/** @see docs/interface.md */
export function RigPreferences() {
  return (
    <Panel resource={useResource()}>
      <EvenOutPreset />
    </Panel>
  );
}
export function RigPreferencesButton() {
  return (
    <Trigger resource={useResource()}>
      <EvenOutPreset />
    </Trigger>
  );
}
