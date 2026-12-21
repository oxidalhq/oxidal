// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { CaretDown, CaretLeft, CaretRight, Plus } from '@phosphor-icons/react';
import type { ReactNode } from 'react';

import { Button, type ButtonProps } from '../components/ui/button';

export function NewEmptyPresetButton(
  props: Pick<ButtonProps, 'onClick' | 'disabled' | 'loading'>,
) {
  return (
    <Button type="button" variant="outline" {...props}>
      <Plus aria-hidden="true" /> New empty preset
    </Button>
  );
}

export function PresetUnsaved({ reason }: { reason?: string } = {}) {
  return (
    <span
      role="status"
      data-slot="preset-unsaved"
      aria-label="Unsaved preset changes"
      title={reason ?? 'Unsaved preset changes'}
      className="inline-flex shrink-0 items-center gap-1 px-1 text-xs font-medium text-brand"
    >
      <span aria-hidden="true" className="size-2 rounded-full bg-brand" />
      <span aria-hidden="true" className="hidden min-[900px]:inline">
        Unsaved
        {reason && (
          <span className="hidden min-[1280px]:inline"> · {reason}</span>
        )}
      </span>
    </span>
  );
}

export function MidiProgramToggle({
  shown,
  onChange,
}: {
  shown: boolean;
  onChange: (shown: boolean) => void;
}) {
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      aria-pressed={shown}
      onClick={() => onChange(!shown)}
    >
      MIDI PC numbers
    </Button>
  );
}

export function MidiPrograms({ positions }: { positions: readonly number[] }) {
  if (!positions.length) return null;
  return (
    <span className="font-mono text-xs text-muted-foreground">
      {positions
        .map((index) =>
          index >= 128
            ? `Bank ${Math.floor(index / 128)} · PC ${index % 128}`
            : `PC ${index}`,
        )
        .join(', ')}
    </span>
  );
}

export function PresetNameButton({
  name,
  label = 'Playing preset',
  disabled,
  className,
  onOpen,
  children,
}: {
  name: string;
  label?: string;
  disabled?: boolean;
  className?: string;
  onOpen: () => void;
  children?: ReactNode;
}) {
  return (
    <button
      type="button"
      className={className}
      aria-haspopup="dialog"
      title={name}
      disabled={disabled}
      onClick={onOpen}
    >
      <span className="sr-only">{label}:</span> {children ?? name}
      <CaretDown aria-hidden="true" />
    </button>
  );
}

/** Quick recall leaves the chain in view. The caller supplies confirmed neighbours. */
export function PresetSteps({
  previous,
  next,
  disabled = false,
  size = 'sm',
  only,
  onStep,
}: {
  previous?: string;
  next?: string;
  disabled?: boolean;
  /** `xs` in the floating capsule: borderless, the capsule's height. */
  size?: 'sm' | 'xs';
  /** One arrow on its own, so the two can flank the preset's name. */
  only?: 'previous' | 'next';
  onStep: (direction: -1 | 1) => void;
}) {
  const arrow = (direction: -1 | 1) => {
    const label = direction < 0 ? 'Previous preset' : 'Next preset';
    const name = direction < 0 ? previous : next;
    const Icon = direction < 0 ? CaretLeft : CaretRight;
    return (
      <Button
        key={direction}
        size={size === 'xs' ? 'icon-xs' : 'icon-sm'}
        variant={size === 'xs' ? 'ghost' : 'outline'}
        aria-label={name ? label + ': ' + name : label}
        title={name ? label + ': ' + name : label}
        data-preset-step=""
        data-no-neighbour={!name || undefined}
        disabled={disabled || !name}
        onClick={() => onStep(direction)}
      >
        <Icon aria-hidden="true" />
      </Button>
    );
  };
  if (only) return arrow(only === 'previous' ? -1 : 1);
  return (
    <div
      role="group"
      aria-label="Switch preset"
      className={
        size === 'xs'
          ? 'inline-flex shrink-0 items-center'
          : 'inline-flex shrink-0 items-center gap-1'
      }
    >
      {([-1, 1] as const).map(arrow)}
    </div>
  );
}
