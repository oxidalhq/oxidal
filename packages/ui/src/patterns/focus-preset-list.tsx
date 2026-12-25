// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useState } from 'react';

import { Button } from '../components/ui/button';

export function FocusPresetList<T extends { id: string; name: string }>({
  presets,
  active,
  choose,
  steps = false,
  detail,
}: {
  presets: T[];
  active: T | undefined;
  choose: (preset: T) => void;
  steps?: boolean;
  detail?: (preset: T) => string;
}) {
  const [q, search] = useState('');
  const index = active ? presets.indexOf(active) : -1;
  const found = presets.filter((p) =>
    p.name.toLowerCase().includes(q.toLowerCase().trim()),
  );
  return (
    <div className="grid gap-2">
      {steps && index >= 0 && (
        <div className="grid grid-cols-2 gap-2 min-[680px]:hidden">
          <Button
            variant="outline"
            disabled={index === 0}
            onClick={() => choose(presets[index - 1]!)}
          >
            Previous preset
          </Button>
          <Button
            variant="outline"
            disabled={index === presets.length - 1}
            onClick={() => choose(presets[index + 1]!)}
          >
            Next preset
          </Button>
        </div>
      )}
      <input
        aria-label="Find a preset"
        className="min-h-touch rounded-pad border px-3"
        placeholder="Find a preset…"
        type="search"
        value={q}
        onChange={(e) => search(e.target.value)}
      />
      {found.map((p) => (
        <Button
          key={p.id}
          className="justify-between"
          aria-pressed={active === p}
          variant={p === active ? 'default' : 'ghost'}
          onClick={() => choose(p)}
        >
          {p.name}
          {detail && <span className="text-xs">{detail(p)}</span>}
        </Button>
      ))}
      {!found.length && <p>No matching presets</p>}
    </div>
  );
}
