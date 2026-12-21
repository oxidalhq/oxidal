// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useState } from 'react';

import { Button } from '@oxidal/design-system/components/button';

import { AdjustmentDialog } from '../../AdjustmentDialog';
import { downloadVoice } from '../../api';
import { ModelPicker } from '../../ModelPicker';
import { type DraftEffect, lv2Effect, terminalEffect } from '../../rigDraft';
import { routeReplace } from '../../rigRoute';
import { SlotChooser } from '../../SlotChooser';
import type { RigViewProps } from './useMixedRigSession';

/**
 * The rig canvas's choosers: a gap's + offers Add effect or Split here;
 * either, "+ Add effect" on a path and Replace… then choose the effect.
 * @see docs/interface.md
 */
export function RigChainSurfaceChooser({ rig, vm }: RigViewProps) {
  const {
    canvasChoice: choice,
    editChain,
    insertBlock,
    matching,
    setCanvasChoice,
  } = rig;
  const { changed, fullRoute, state } = vm;
  const [format, setFormat] = useState<'nam' | 'ir' | null>(null);
  if (!choice || !state.configured) return null;
  const close = () => {
    setFormat(null);
    setCanvasChoice(null);
  };
  const insert = (effect: DraftEffect) =>
    choice.kind === 'replace'
      ? editChain((route) => routeReplace(route, choice.id, effect))
      : insertBlock(choice.at, effect, choice.kind === 'split');
  const inside = choice.kind === 'gap' ? choice.inside : undefined;
  if (format && inside && choice.kind === 'gap') {
    const stale =
      inside.opening.session !== state.session ||
      inside.opening.configured?.revision !== state.configured.revision ||
      inside.opening.control?.session !== state.control?.session ||
      inside.opening.control?.revision !== state.control?.revision;
    return (
      <AdjustmentDialog
        title={`Add ${format.toUpperCase()} after ${inside.after}`}
        onCancel={close}
      >
        {stale ? (
          <p role="alert">
            The rig changed. Close and choose the position again.
          </p>
        ) : (
          <div className="grid gap-2">
            <Button
              onClick={() => setCanvasChoice({ kind: 'add', at: choice.at })}
            >
              As a separate block
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                rig.setPicker({
                  opening: inside.opening,
                  node: inside.node,
                  target: inside.target,
                  name: 'Empty slot',
                  insert: true,
                  format,
                });
                close();
              }}
            >
              Inside the TONE3000 chain
            </Button>
          </div>
        )}
      </AdjustmentDialog>
    );
  }
  if (format)
    return (
      <ModelPicker
        name={rig.displayName ?? matching?.manifest.name ?? 'this rig'}
        intent="add"
        initialFormat={format}
        allowedFormat={format}
        onClose={close}
        onAudition={async () => {}}
        onTone={async (tone, model, name) => {
          const ready = await downloadVoice(tone, model, name);
          const current = rig.current.current;
          if (
            current?.session !== state.session ||
            current.configured?.revision !== state.configured?.revision
          )
            throw new Error(
              'The playing rig changed. Close and choose the insertion point again.',
            );
          const source = ready.capture.source;
          await insert({
            id: `native-${crypto.randomUUID()}`,
            kind: 'native',
            name,
            preset: source.preset,
            source: source.source,
          });
          close();
          return source.preset.sha256;
        }}
      />
    );
  return (
    <SlotChooser
      sampleRate={state.configured.stream.input.sample_rate}
      presetName={rig.displayName ?? matching?.manifest.name ?? 'this preset'}
      modified={!!changed}
      allowEffects
      modelsAllowed
      placement="here"
      parallelPath={choice.kind === 'split'}
      effectTitle={
        choice.kind === 'replace' ? 'Replace with…' : 'Add an effect'
      }
      onCancel={close}
      onBranch={
        choice.kind === 'gap'
          ? () => setCanvasChoice({ at: choice.at, kind: 'split' })
          : undefined
      }
      onModel={setFormat}
      onEffect={(plugin) => {
        close();
        // At the very end of the chain a Hold keeps the full spectrum.
        const end =
          choice.kind !== 'replace' &&
          choice.at.split === null &&
          choice.at.index >= (fullRoute?.length ?? 0);
        void insert(end ? terminalEffect(plugin) : lv2Effect(plugin));
      }}
    />
  );
}
