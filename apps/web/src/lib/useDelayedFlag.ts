import { useEffect, useState } from 'react';

/**
 * True once `active` has held for `delayMs`, false at once when it ends. A
 * change that applies in a moment never flashes a busy state.
 */
export function useDelayedFlag(active: boolean, delayMs = 300): boolean {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!active) return;
    const timer = setTimeout(() => setShown(true), delayMs);
    return () => {
      clearTimeout(timer);
      setShown(false);
    };
  }, [active, delayMs]);
  return active && shown;
}
