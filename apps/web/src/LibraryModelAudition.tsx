// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useEffect, useRef, useState } from 'react';

import { Button } from '@oxidal/design-system/components/button';
import { FormField } from '@oxidal/design-system/components/form-layout';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@oxidal/design-system/components/select';
import { Caption } from '@oxidal/design-system/components/text';

import {
  type AudioState,
  playbackCommand,
  playbackState,
  rigAudioCommand,
  type RigAudioState,
  rigAudioState,
} from './api';
import {
  BLOCK_ENABLED_SUFFIX_OPTIONAL_LANE,
  laneName,
} from './features/rig/nativeLanes';
import { friendlyError } from './lib/friendlyError';
import { assertAuditionOwner } from './rigControls';

type Owner =
  | { kind: 'native'; state: AudioState }
  | { kind: 'mixed'; state: RigAudioState };
type Target = { key: string; target: string; node?: string; label: string };
function targets(owner: Owner): Target[] {
  const nodes =
    owner.kind === 'native'
      ? [{ node: undefined, status: owner.state.authoring }]
      : (owner.state.control?.authoring ?? []);
  return nodes.flatMap(({ node, status }) =>
    (['head', 'left', 'right', 'tail'] as const).flatMap((lane) =>
      (status?.layout[lane] ?? [])
        .filter((b) => !b.insert)
        .map((block) => {
          const parameter = `block:${block.id}:enabled`;
          const control =
            owner.kind === 'native'
              ? owner.state.controls.find((c) => c.target === parameter)
              : owner.state.control?.controls.find(
                  (c) =>
                    c.target.kind === 'native' &&
                    c.target.node === node &&
                    c.target.parameter === parameter,
                );
          const name =
            control?.label.replace(BLOCK_ENABLED_SUFFIX_OPTIONAL_LANE, '') ||
            block.id;
          return {
            key: `${node ?? ''}/${block.id}`,
            target: block.id,
            node,
            label: `${laneName(['left', 'right', 'head', 'tail'].indexOf(lane))} · ${name}`,
          };
        }),
    ),
  );
}

/** Uses the same revision-checked preparation operations as the Rig model picker.
 * @see docs/native-tone3000.md
 */
export function LibraryModelAudition({
  asset,
  onOpenRig,
}: {
  asset: string;
  onOpenRig: () => void;
}) {
  const [owner, setOwner] = useState<Owner | null>(null);
  const [choice, setChoice] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [applied, setApplied] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    void Promise.all([playbackState(), rigAudioState()])
      .then(([native, mixed]) => {
        if (!alive.current) return;
        const current: Owner | null =
          native.phase === 'running'
            ? { kind: 'native', state: native }
            : mixed.phase === 'running'
              ? { kind: 'mixed', state: mixed }
              : null;
        setOwner(current);
        setChoice('');
      })
      .catch((cause: unknown) => {
        if (alive.current)
          setError(friendlyError(cause, 'prepare the audition'));
      })
      .finally(() => {
        if (alive.current) setLoading(false);
      });
    return () => {
      alive.current = false;
    };
  }, []);
  const options = owner ? targets(owner) : [];
  async function audition() {
    const target = options.find((t) => t.key === choice);
    if (!owner || !target || busy || applied) return;
    setBusy(true);
    setError('');
    setMessage('Preparing audition…');
    try {
      let request: number | undefined;
      if (owner.kind === 'native') {
        const current = await playbackState();
        assertAuditionOwner(
          owner.state,
          current,
          undefined,
          current.model_change,
        );
        if (current.phase !== 'running')
          throw new Error(
            'The playing preset changed. Close and reopen this preview.',
          );
        const next = await playbackCommand(current, {
          kind: 'replace_model',
          assignment: { target: target.target, asset },
        });
        request = next.model_change?.request;
      } else {
        const current = await rigAudioState();
        assertAuditionOwner(
          owner.state,
          current,
          undefined,
          current.control?.model_change?.progress,
        );
        if (
          current.phase !== 'running' ||
          !current.control ||
          current.control.session !== owner.state.control?.session
        )
          throw new Error(
            'The playing preset changed. Close and reopen this preview.',
          );
        const next = await rigAudioCommand(current, {
          kind: 'model',
          command: {
            session: current.control.session,
            expected_revision: current.control.revision,
            node: target.node!,
            operation: {
              kind: 'prepare',
              assignment: { target: target.target, asset },
            },
          },
        });
        request = next.control?.model_change?.progress.request;
      }
      if (request == null)
        throw new Error('The playing preset did not accept this audition.');
      for (let i = 0; i < 150 && alive.current; i++) {
        const current =
          owner.kind === 'native'
            ? await playbackState()
            : await rigAudioState();
        const progress =
          'model_change' in current
            ? current.model_change
            : 'control' in current
              ? current.control?.model_change?.progress
              : null;
        if (
          current.session !== owner.state.session ||
          progress?.request !== request
        )
          throw new Error(
            'The playing preset changed. Open Rig to check its current sound.',
          );
        if (progress.phase === 'applied') {
          if (alive.current) {
            setApplied(true);
            setMessage(
              'Auditioning this model. Closing keeps the change; Undo in Rig restores it.',
            );
          }
          return;
        }
        if (progress.phase === 'failed' || progress.phase === 'cancelled')
          throw new Error(progress.error || 'Audition could not be prepared.');
        await new Promise((resolve) => setTimeout(resolve, 400));
      }
      if (alive.current)
        setMessage('Preparation is still running. Open Rig to check progress.');
    } catch (cause) {
      if (alive.current) {
        setError(friendlyError(cause, 'audition this sound'));
        setMessage('');
      }
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  return (
    <section
      className="grid gap-3 border-t border-border pt-4"
      aria-label="Audio audition"
    >
      <h3>Audio audition</h3>
      {loading ? (
        <Caption>Reading the playing preset…</Caption>
      ) : options.length ? (
        <>
          <Caption>
            Choose a block in the playing preset. Audition changes that block;
            Undo in Rig restores it.
          </Caption>
          <FormField>
            Replace block
            <Select
              value={choice || undefined}
              disabled={busy || applied}
              onValueChange={setChoice}
            >
              <SelectTrigger aria-label="Replace block">
                <SelectValue placeholder="Choose a block…" />
              </SelectTrigger>
              <SelectContent>
                {options.map((t) => (
                  <SelectItem key={t.key} value={t.key}>
                    {t.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={busy || applied || !choice}
              onClick={() => void audition()}
            >
              {busy ? 'Preparing…' : 'Audition'}
            </Button>
            <Button variant="ghost" onClick={onOpenRig}>
              Open Rig
            </Button>
          </div>
        </>
      ) : (
        <>
          <Caption>Start a native or mixed rig to audition this model.</Caption>
          <Button variant="outline" onClick={onOpenRig}>
            Open Rig
          </Button>
        </>
      )}
      {message && <Caption role="status">{message}</Caption>}
      {error && <Caption role="alert">{error}</Caption>}
    </section>
  );
}
