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
