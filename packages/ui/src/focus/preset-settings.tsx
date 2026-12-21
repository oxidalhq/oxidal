// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useState } from 'react';

import { Button } from '../components/ui/button';
import { useConfirm } from '../components/ui/confirm';
import { amp, gate, pitch } from '../patterns/rig.fixtures';
import { BlockFullEditor } from '../widgets/block-editor';
import { NamSize } from '../widgets/nam-size';
import { SceneChange } from '../widgets/scene-change';
import { nameOf } from './rig-model';
import { ToneGraph } from './tone-graph';
import type { Session } from './use-rig-history';
import type { Tool } from './workspace-tools';

const inputs = [
  'Stereo input',
  'Left input',
  'Right input',
  'Dual mono',
] as const;
const defaults = {
  description: '',
  categories: '',
  input: inputs[0] as (typeof inputs)[number],
  stereo: false,
  swapped: false,
  tone: amp('tone', 'Tone', 'plexi'),
  gate: gate('gate'),
  pitch: pitch('pitch'),
};
export type PresetSettings = typeof defaults;

export function PresetOptions({
  session: s,
  name,
  launch,
  clear,
  locked,
}: {
  session: Session;
  name: string;
  launch: (tool: Tool) => void;
  clear: () => void;
  locked: boolean;
}) {
  const settings = (s.compare ? s.saved : s.sound).settings ?? defaults;
  const sized = s.rig.filter((block) => block.namSize !== undefined);
  const [description, describe] = useState(settings.description);
  const [categories, categorize] = useState(settings.categories);
  const { ask, dialog } = useConfirm();
  function update(patch: Partial<PresetSettings>) {
    s.edit({ settings: { ...settings, ...patch } });
  }
  const tags = categories
    .split(',')
    .map((tag) => tag.trim())
    .filter(Boolean);
  const invalid = tags.length > 16 || tags.some((tag) => tag.length > 48);
  const changed =
    description !== settings.description || categories !== settings.categories;
  async function reset() {
    if (
      !(await ask({
        title: 'Reset chain?',
        body:
          'Remove every block and its scene settings from ' +
          name +
          '? Undo restores the chain.',
        confirm: 'Reset chain',
        destructive: true,
      }))
    )
      return;
    s.edit({
      route: [],
      balance: {},
      scenes: s.sound.scenes.map((m) => ({
        ...m,
        levels: {},
        values: {},
        on: {},
      })),
    });
    clear();
  }
  return (
    <div className="rf-settings grid gap-2">
      <h3 className="text-lg font-semibold">{name}</h3>
      <p className="mb-2 text-xs text-muted-foreground">
        {s.blocks.length} blocks · {s.sound.scenes.length} scenes ·{' '}
        {settings.stereo ? 'Stereo' : 'Mono'}
      </p>
      {sized.length > 0 && (
        <details open>
          <summary>NAM processing · {sized.length}</summary>
          <p className="text-xs text-muted-foreground">
            Saved with this preset across scenes. Lite uses less DSP. Full runs
            the complete model. Applying a change on the device briefly restarts
            audio.
          </p>
          {sized.map((block) => (
            <div key={block.id} className="grid gap-1 border-b py-2">
              <strong className="text-sm">{nameOf(block)}</strong>
              <NamSize
                name={nameOf(block)}
                locked={locked}
                size={block.namSize!}
                change={(namSize) => s.controls(block).update({ namSize })}
              />
            </div>
          ))}
          <p className="py-2 text-xs text-muted-foreground">
            Audio defaults apply to new models only.
          </p>
        </details>
      )}
      <details open>
        <summary>General</summary>
        <fieldset disabled={locked} className="grid min-w-0 gap-3 py-3">
          <label className="grid gap-1">
            Description
            <textarea
              className="min-h-20 resize-y rounded-lg border p-2"
              maxLength={4000}
              value={description}
              onChange={(e) => describe(e.target.value)}
            />
          </label>
          <label className="grid gap-1">
            Categories
            <input
              className="min-h-touch min-w-0 rounded-lg border p-2"
              value={categories}
              maxLength={800}
              placeholder="Clean, Ambient, Lead"
              onChange={(e) => categorize(e.target.value)}
            />
          </label>
          {invalid && (
            <p role="alert">Use up to 16 categories of 48 characters each.</p>
          )}
          <Button
            variant="outline"
            disabled={!changed || invalid}
            onClick={() => {
              const text = tags.join(', ');
              update({ description, categories: text });
              categorize(text);
            }}
          >
            Apply details
          </Button>
        </fieldset>
      </details>
      <details>
        <summary>Routing</summary>
        <div
          className="grid grid-cols-2 gap-2 py-2"
          role="group"
          aria-label="Input"
        >
          {inputs.map((input) => (
            <Button
              key={input}
              variant={input === settings.input ? 'default' : 'outline'}
              aria-pressed={input === settings.input}
              disabled={locked}
              onClick={() => update({ input })}
            >
              {input}
            </Button>
          ))}
        </div>
        <div className="grid gap-2 pb-3">
          <Button
            variant="outline"
            disabled={locked}
            onClick={() => update({ stereo: !settings.stereo, swapped: false })}
          >
            {settings.stereo ? 'Use mono chain' : 'Use stereo chains'}
          </Button>
          {settings.stereo && (
            <Button
              variant="outline"
              disabled={locked}
              aria-pressed={settings.swapped}
              onClick={() => update({ swapped: !settings.swapped })}
            >
              Swap left/right
            </Button>
          )}
          <Button
            variant="ghost"
            disabled={locked || !s.blocks.length}
            onClick={() => void reset()}
          >
            Reset chain
          </Button>
        </div>
      </details>
      {(['tone', 'gate', 'pitch'] as const).map((key) => {
        const block = settings[key];
        function adjust(values: Record<string, number>) {
          update({
            [key]: {
              ...block,
              controls: block.controls.map((c) => ({
                ...c,
                value: values[c.id] ?? c.value,
              })),
            },
          });
        }
        return (
          <details key={key}>
            <summary>{block.label}</summary>
            <div className="grid gap-3 py-3">
              <Button
                variant="outline"
                aria-pressed={block.on}
                disabled={locked}
                onClick={() => update({ [key]: { ...block, on: !block.on } })}
              >
                {block.on ? 'On' : 'Bypassed'}
              </Button>
              <BlockFullEditor
                block={{ ...block, source: undefined }}
                disabled={locked}
                visual={
                  <ToneGraph
                    model={block}
                    disabled={locked}
                    adjust={adjust}
                    full
                  />
                }
                onControl={(id, value) => adjust({ [id]: value })}
              />
            </div>
          </details>
        );
      })}
      <details>
        <summary>Scene changes</summary>
        <fieldset disabled={locked} className="min-w-0 py-3">
          <SceneChange
            value={s.sound.transition}
            onChange={(transition) => s.edit({ transition })}
          />
        </fieldset>
      </details>
      <Button
        variant="outline"
        disabled={locked}
        onClick={() => launch('Save & versions')}
      >
        Save & versions
      </Button>
      <div className="grid gap-2 py-3">
        <b>Engine · This device</b>
        <p className="text-xs text-muted-foreground">
          Calibration, loudness, oversampling and the pitch engine apply to
          every preset.
        </p>
        <Button variant="outline" onClick={() => launch('Audio')}>
          Audio settings
        </Button>
      </div>
      {dialog}
    </div>
  );
}
