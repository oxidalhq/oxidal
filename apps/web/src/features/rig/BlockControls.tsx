import type { ReactNode } from 'react';

import { BlockContext, useBlockQueue } from './useBlockControls';
import type { RigViewProps } from './useMixedRigSession';
export function BlockControls({
  children,
  ...props
}: RigViewProps & { children: ReactNode }) {
  const controls = useBlockQueue(props);
  return (
    <BlockContext.Provider value={controls}>{children}</BlockContext.Provider>
  );
}
