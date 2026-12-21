// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { ReactNode } from 'react';

import { SpilloverContext } from './spillover';
import { BlockContext, useBlockQueue } from './useBlockControls';
import type { RigViewProps } from './useMixedRigSession';
export function BlockControls({
  children,
  ...props
}: RigViewProps & { children: ReactNode }) {
  const controls = useBlockQueue(props);
  return (
    <SpilloverContext.Provider value={props}>
      <BlockContext.Provider value={controls}>{children}</BlockContext.Provider>
    </SpilloverContext.Provider>
  );
}
