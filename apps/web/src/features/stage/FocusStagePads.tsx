// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { type ReactNode, useEffect, useRef, useState } from 'react';

import { Button } from '@oxidal/design-system/components/button';
import { FootswitchPad } from '@oxidal/design-system/widgets/footswitches';

import { recallOccurrence, type SetOrder, setOrder } from '../../api';
import { friendlyError } from '../../lib/friendlyError';

const BANK = 10;

export function FocusStagePads({
  label,
  count,
  active = -1,
  children,
}: {
  label: string;
  count: number;
  active?: number;
  children: (index: number) => ReactNode;
}) {
  const [bank, setBank] = useState<number>();
  const last = Math.max(0, Math.ceil(count / BANK) - 1);
  const page = Math.min(last, bank ?? Math.floor(Math.max(0, active) / BANK));
  const start = page * BANK;
  return (
    <>
      <div
        className="grid min-w-0 flex-1 auto-rows-fr grid-cols-2 gap-2 sm:grid-cols-5 [&>button]:rounded-xl"
        role="group"
        aria-label={label}
      >
        {Array.from({ length: Math.min(BANK, count - start) }, (_, offset) =>
          children(start + offset),
        )}
      </div>
      {last > 0 && (
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button
            variant="outline"
            disabled={page === 0}
            onClick={() => setBank(page - 1)}
          >
            Previous bank
          </Button>
          <span className="font-mono text-sm">
            {page + 1} / {last + 1}
          </span>
          <Button
            variant="outline"
            disabled={page === last}
            onClick={() => setBank(page + 1)}
          >
            Next bank
          </Button>
        </div>
      )}
    </>
  );
}

// A song can appear twice with different scenes or sheets. Its position in
// the saved set names the pad, and only its entry ID can recall that occurrence.
export function FocusSetPads({
  active,
  disabled,
  children,
}: {
  active?: string;
  disabled: boolean;
  children: ReactNode;
}) {
  const [order, show] = useState<SetOrder>();
  const [error, setError] = useState('');
  const [reload, refresh] = useState(0);
  const [pending, setPending] = useState<string>();
  const sending = useRef(false);
  useEffect(() => {
    let live = true;
    void setOrder().then(
      (next) => {
        if (live) show(next);
      },
      (cause) => {
        if (live) setError(friendlyError(cause, 'read the Set list'));
      },
    );
    return () => {
      live = false;
    };
  }, [reload]);
  async function recall(id: string) {
    if (!order || disabled || sending.current) return;
    sending.current = true;
    setPending(id);
    try {
      await recallOccurrence(id, order.revision);
    } catch (cause) {
      show(undefined);
      setError(friendlyError(cause, 'recall this Set-list entry'));
    } finally {
      setPending(undefined);
      sending.current = false;
    }
  }
  if (error)
    return (
      <div role="alert">
        {error}{' '}
        <Button
          variant="outline"
          onClick={() => {
            setError('');
            refresh((n) => n + 1);
          }}
        >
          Refresh Set list
        </Button>
      </div>
    );
  if (!order) return <p role="status">Reading the Set list…</p>;
  if (!order.entries.length) return children;
  return (
    <>
      <FocusStagePads
        label="Set-list presets"
        count={order.entries.length}
        active={order.entries.findIndex((row) => row.entry.id === active)}
      >
        {(index) => {
          const { entry, name } = order.entries[index]!;
          return (
            <FootswitchPad
              key={entry.id}
              name={String(index + 1)}
              label={name}
              accessibleName={`${index + 1} · ${name}`}
              scene
              pressed={entry.id === active}
              disabled={disabled || !!pending}
              onTap={() => void recall(entry.id)}
            />
          );
        }}
      </FocusStagePads>
      {pending && (
        <p role="status">
          Recalling{' '}
          {order.entries.find((row) => row.entry.id === pending)?.name}…
        </p>
      )}
      {!!order.waiting?.length && (
        <p className="text-sm text-muted-foreground">
          {order.waiting.length} waiting for tones or effects
        </p>
      )}
    </>
  );
}
