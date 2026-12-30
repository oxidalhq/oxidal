// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { CaretDown } from '@phosphor-icons/react';
import { type ReactNode, useId, useState } from 'react';

import { Button } from '../components/ui/button';

export type BankTool = { id: string; label: string; content: ReactNode };

/**
 * The other things to do with a bank, in one row above its list. Only the
 * pressed one opens, and it reads its data then.
 */
export function BankTools({ tools }: { tools: readonly BankTool[] }) {
  const [open, setOpen] = useState<string>();
  const panel = useId();
  const shown = tools.find((tool) => tool.id === open);
  if (!tools.length) return null;
  return (
    <div className="grid min-w-0 gap-2">
      <div
        role="group"
        aria-label="More for this bank"
        className="flex flex-wrap gap-2"
      >
        {tools.map(({ id, label }) => (
          <Button
            key={id}
            size="sm"
            variant={id === open ? 'secondary' : 'outline'}
            aria-expanded={id === open}
            aria-controls={id === open ? panel : undefined}
            onClick={() => setOpen(id === open ? undefined : id)}
          >
            {label}
            <CaretDown
              aria-hidden="true"
              className={id === open ? 'rotate-180' : undefined}
            />
          </Button>
        ))}
      </div>
      {shown && (
        <section
          id={panel}
          aria-label={shown.label}
          className="grid min-w-0 gap-3 rounded-lg bg-muted/50 p-3"
        >
          {shown.content}
        </section>
      )}
    </div>
  );
}
