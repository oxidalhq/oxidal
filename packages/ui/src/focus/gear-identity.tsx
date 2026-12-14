import { useState } from 'react';

import type { Gear } from './rig-model';
export function GearIdentity({
  gear,
  compact = false,
}: {
  gear: Gear;
  compact?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  return (
    <span className="rf-identity">
      <strong>{gear.name}</strong>
      {gear.maker &&
        (gear.logo && !compact && !failed ? (
          <img
            src={gear.logo}
            alt={gear.maker}
            onError={() => setFailed(true)}
          />
        ) : (
          <span className="rf-maker">{gear.maker}</span>
        ))}
    </span>
  );
}
