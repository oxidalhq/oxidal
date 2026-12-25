// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { ReactNode } from 'react';

import { Button } from '@oxidal/design-system/components/button';
import type { BlockControl } from '@oxidal/design-system/widgets/block-editor';
import { EffectKnobs } from '@oxidal/design-system/widgets/effect-knobs';

type Props = {
  label: string;
  /** The kind of effect, which picks its picture. */
  role?: string;
  controls: BlockControl[];
  /** The saved preset's values, which a knob goes back to. */
  saved: Record<string, number>;
  on: boolean;
  disabled: boolean;
  credit: ReactNode;
  power: ReactNode;
  onChange: (id: string, value: number) => void;
  onAll: () => void;
  onRouting: () => void;
};

// The panel only changes how the selected plugin is presented. BlockBox
// resolves each port, queues writes and checks the worker's revision.
export function FocusEffect({
  label,
  role,
  controls,
  saved,
  on,
  disabled,
  credit,
  power,
  onChange,
  onAll,
  onRouting,
}: Props) {
  return (
    <div className="focus-effect">
      {credit && <div className="mb-2 flex px-1.5">{credit}</div>}
      <EffectKnobs
        name={label}
        role={role}
        controls={controls}
        saved={saved}
        on={on}
        disabled={disabled}
        onChange={onChange}
      />
      <div className="flex flex-wrap items-center border-t border-border">
        <Button variant="ghost" onClick={onAll}>
          All controls
        </Button>
        <Button variant="ghost" onClick={onRouting}>
          Routing
        </Button>
        <div className="ml-auto">{power}</div>
      </div>
    </div>
  );
}
