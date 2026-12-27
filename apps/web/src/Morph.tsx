// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { Intersect } from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';

import { Button } from '@oxidal/design-system/components/button';
import { Caption } from '@oxidal/design-system/components/text';
import { ActionCard } from '@oxidal/design-system/widgets/action-card';

import { AdjustmentDialog } from './AdjustmentDialog';
import { morphProfiles, type RigAudioState } from './api';
import type { RigViewProps } from './features/rig/useMixedRigSession';
import type { MorphGesture, MorphProfile } from './generated/contract';
import { MorphPanel } from './MorphPanel';
type Scene = { id: string; name: string };
type Props = {
  state: RigAudioState;
  rig: RigViewProps['rig'];
  disabled: boolean;
  /** Among the Scenes panel's cards. */
  card?: boolean;
};
/** @see docs/morph.md */
export function Morph({ state, rig, disabled, card }: Props) {
  const c = state.control;
  if (
    !c?.scene ||
    !c.scenes ||
    c.scenes.scenes.length < 2 ||
    state.phase !== 'running'
  )
    return null;
  return (
    <MorphControl
      key={JSON.stringify([c.session, c.scene])}
      rig={rig}
      disabled={disabled}
      card={card}
      scenes={c.scenes.scenes}
      base={c.scene}
      control={c}
    />
  );
}
function MorphControl({
  rig,
  disabled,
  card,
  scenes,
  base,
  control: c,
}: Omit<Props, 'state'> & {
  scenes: Scene[];
  base: string;
  control: NonNullable<RigAudioState['control']>;
}) {
  const [open, setOpen] = useState(false);
  const [p, set] = useState<MorphProfile | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const next = useRef<MorphGesture | null>(null);
  const revision = c.source_revision;
  const [target, setTarget] = useState<string>();
  const fallback = scenes.find((s) => s.id !== base)?.id ?? '';
  const session = c.session;
  useEffect(() => {
    if (!open) return;
    const abort = new AbortController();

    morphProfiles(undefined, abort.signal)
      .then((rows) => {
        if (!abort.signal.aborted) {
          const saved = rows.find(
            (r) => r.revision === revision && r.base === base,
          );
          set(
            saved
              ? { ...saved, target: target || saved.target }
              : {
                  revision,
                  base,
                  target: target || fallback,
                  mode: 'toggle',
                  rise_ms: 1200,
                  fall_ms: 2000,
                  steps: 4,
                },
          );
        }
      })
      .catch(() => {
        if (!abort.signal.aborted)
          setError(
            'Could not load Morph settings. Check the device connection.',
          );
      });
    return () => abort.abort();
  }, [open, revision, base, session, target, fallback]);
  async function save(remove: boolean) {
    setBusy(true);
    setError('');
    try {
      await morphProfiles({ session, base, profile: remove ? null : p });
      setOpen(false);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : 'Could not save Morph settings',
      );
    } finally {
      setBusy(false);
    }
  }
  async function move(gesture: MorphGesture) {
    if (!p) return;
    next.current = gesture;
    if (sending.current) return;
    sending.current = true;
    setError('');
    try {
      while (next.current) {
        const control = rig.current.current?.control;
        if (!control || control.session !== session || control.scene !== base)
          break;
        const gesture = next.current;
        next.current = null;
        const ok = await rig.command(
          {
            kind: 'morph',
            command: {
              session,
              expected_revision: control.revision,
              base,
              target:
                control.morph &&
                (control.morph.position || control.morph.destination)
                  ? control.morph.target
                  : p.target,
              rise_ms: p.rise_ms,
              fall_ms: p.fall_ms,
              gesture,
            },
          },
          false,
        );
        if (!ok) {
          setError(
            'Morph unavailable. Check that the scenes differ in path levels or smooth LV2 controls and try again.',
          );
          break;
        }
      }
    } finally {
      sending.current = false;
    }
  }
  const percent = Math.round((c.morph?.position ?? 0) * 100) + '%';
  const show = () => {
    setTarget(
      c.morph && (c.morph.position || c.morph.destination)
        ? c.morph.target
        : '',
    );
    set(null);
    setError('');
    setOpen(true);
  };
  return (
    <>
      {card ? (
        <ActionCard
          icon={<Intersect />}
          title="Morph"
          value={c.morph ? percent : undefined}
          active={!!c.morph?.position}
          disabled={disabled}
          onClick={show}
        >
          Blend smoothly from {scenes.find((s) => s.id === base)?.name} into
          another scene
        </ActionCard>
      ) : (
        <Button variant="ghost" size="sm" disabled={disabled} onClick={show}>
          <Intersect aria-hidden="true" /> Morph
          {c.morph ? ' · ' + percent : ''}
        </Button>
      )}
      {open && (
        <AdjustmentDialog
          title="Morph"
          onCancel={() => setOpen(false)}
          description="Move between two sounds in the current rig."
        >
          {p ? (
            <MorphPanel
              profile={
                c.morph && (c.morph.position || c.morph.destination)
                  ? { ...p, target: c.morph.target }
                  : p
              }
              scenes={scenes}
              live={c.morph}
              inputs={c.midi?.input_ports ?? []}
              onChange={set}
              onMove={(g) => void move(g)}
              busy={busy}
              onSave={(remove) => void save(remove)}
            />
          ) : (
            !error && <Caption>Loading settings…</Caption>
          )}
          {error && <p role="alert">{error}</p>}
        </AdjustmentDialog>
      )}
    </>
  );
}
