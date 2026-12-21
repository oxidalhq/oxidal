// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { Info, Stack } from '@phosphor-icons/react';
import { useState } from 'react';

import { Button } from '../components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogHeader,
} from '../components/ui/dialog';
import { Caption } from '../components/ui/text';
import { blocksOf } from '../lib/route';
import { useRemembered } from '../lib/use-remembered';
import { EFFECTS } from '../patterns/block-chooser.data';
import { NamBlockToolsDemo } from '../patterns/nam-block.demo';
import { PresetGearFilter } from '../patterns/preset-gear-filter';
import {
  PARALLEL_ROUTE,
  pitch,
  SCENES,
  SERIAL_ROUTE,
} from '../patterns/rig.fixtures';
import { RigAudioUnavailable } from '../patterns/rig-audio-unavailable';
import { RigSurface } from '../patterns/rig-surface';
import { PresetRow } from '../patterns/rig-top-bar';
import { useModelDownloads, useToneSelect } from '../patterns/swap.demo';
import { BLOCK_TYPES, MODELS } from '../patterns/swap.fixtures';
import { useRigDemo } from '../patterns/use-rig.demo';
import { ParallelListeningDemo } from '../widgets/parallel-listening.demo';
import {
  MidiPrograms,
  MidiProgramToggle,
  PresetNameButton,
  PresetSteps,
} from '../widgets/preset-steps';
import {
  type StompAssignment,
  StompAssignmentDialog,
} from '../widgets/stomp-group';
import {
  CAPTURE_ROUTE,
  CAPTURE_SCENES,
  CAPTURE_STOMP_KEY,
  CAPTURE_WET,
} from './four-captures.fixtures';

const PRESETS = ['Rhythm section', 'Echo lead', 'Parallel amps'] as const;
const CHOOSER_PRESETS = [
  ...PRESETS,
  'Arena Chime',
  'Bell Clean',
  'Bell Foundry',
  'Blue Hour',
  'Breakup Point',
  'Glass and Teeth',
  'Low Gravity',
  'Night Conveyor',
  'Rotor Choir',
] as const;
const IMPORTED_PRESETS = [
  { name: 'Bogner Fullstack', gear: 'amp', label: 'Amp head' },
  { name: 'Marshall 4×12', gear: 'cab', label: 'Cabinet' },
];

/**
 * The Rig screen: the rig surface, or the card that says why audio is not
 * playing. With `chainView="map"` the chain is a map with the chain bar, and
 * the slim preset row takes the heading's place.
 */
export function Rig({
  audio = true,
  chainView = 'route',
  className,
  presetChooserOpen = false,
  importedPresets = false,
}: {
  audio?: boolean;
  chainView?: 'route' | 'map';
  className?: string;
  /** Opens the long preset list for its Storybook visual contract. */
  presetChooserOpen?: boolean;
  /** Opens the chooser on its imported TONE3000 source in Storybook. */
  importedPresets?: boolean;
}) {
  const [showPrograms, setShowPrograms] = useRemembered(
    'oxidal.show-preset-pc',
    false,
  );
  const [muted, setMuted] = useState(false);
  const [protectedPreset, setProtected] = useState(false);
  const [position, setPosition] = useState(0);
  const [searching, setSearching] = useState(presetChooserOpen);
  const [query, setQuery] = useState('');
  const [gear, setGear] = useState('');
  const [details, setDetails] = useState('');
  const presetName = PRESETS[position]!;
  const [stomp, saveStomp] = useRemembered<StompAssignment | null>(
    CAPTURE_STOMP_KEY,
    CAPTURE_WET,
  );
  const [assigning, setAssigning] = useState(false);
  const rhythm = useRigDemo(CAPTURE_ROUTE, CAPTURE_SCENES);
  const echo = useRigDemo([...SERIAL_ROUTE, pitch('pitch')]);
  const parallel = useRigDemo(PARALLEL_ROUTE);
  const rig = [rhythm, echo, parallel][position]!;
  const store = useModelDownloads(MODELS);
  const toneSelect = useToneSelect(store);
  if (!audio) return <RigAudioUnavailable />;
  const chooserPresets = (
    importedPresets
      ? IMPORTED_PRESETS.filter((item) => !gear || item.gear === gear).map(
          ({ name }) => name,
        )
      : CHOOSER_PRESETS
  ).filter((name) => name.toLowerCase().includes(query.toLowerCase().trim()));
  const search = (
    <Dialog open={searching} onOpenChange={setSearching}>
      <DialogContent>
        <DialogHeader title="Choose a preset" closeLabel="Close" />
        <DialogBody className="grid gap-2">
          <input
            type="search"
            aria-label="Find a preset"
            placeholder="Find a preset…"
            className="min-h-touch rounded-md border px-3"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {importedPresets && (
            <PresetGearFilter
              options={IMPORTED_PRESETS.map(({ gear: value, label }) => ({
                value,
                label,
              }))}
              value={gear}
              onChange={setGear}
            />
          )}
          <MidiProgramToggle shown={showPrograms} onChange={setShowPrograms} />
          {chooserPresets.map((name) => {
            const i = PRESETS.indexOf(name as (typeof PRESETS)[number]);
            return (
              <div
                key={name}
                className="flex min-w-0 items-center gap-2 border-b border-border"
              >
                <span
                  data-slot="preset-thumb"
                  className="grid size-11 shrink-0 place-items-center rounded-md border border-border text-muted-foreground"
                  aria-hidden="true"
                >
                  <Stack />
                </span>
                <Button
                  variant="ghost"
                  className="h-auto min-w-0 flex-1 justify-start py-2 text-left"
                  aria-pressed={i === position}
                  onClick={() => {
                    const next = PRESETS.indexOf(
                      name as (typeof PRESETS)[number],
                    );
                    if (next >= 0) setPosition(next);
                    setSearching(false);
                  }}
                >
                  {name}
                  {showPrograms && i >= 0 && <MidiPrograms positions={[i]} />}
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="shrink-0"
                  aria-label={`Details: ${name}`}
                  onClick={() => setDetails(name)}
                >
                  <Info aria-hidden="true" />
                </Button>
              </div>
            );
          })}
          {details && <p role="status">Details for {details}</p>}
          {!chooserPresets.length && <p>No matching presets.</p>}
          <Caption>
            Editing starts an unsaved Oxidal preset. Save to keep your changes.
          </Caption>
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
  const map = chainView === 'map';
  return (
    <>
      {map && search}
      <RigSurface
        chainView={chainView}
        className={className}
        header={
          map ? (
            <PresetRow
              name={presetName}
              presets={[...PRESETS]}
              onPick={(name) =>
                setPosition(PRESETS.indexOf(name as (typeof PRESETS)[number]))
              }
              previousName={PRESETS[position - 1]}
              nextName={PRESETS[position + 1]}
              onPrevious={
                position > 0 ? () => setPosition(position - 1) : undefined
              }
              onNext={
                position < PRESETS.length - 1
                  ? () => setPosition(position + 1)
                  : undefined
              }
              muted={muted}
              onMute={setMuted}
              onSearch={() => {
                setQuery('');
                setSearching(true);
              }}
              onTuner={() => undefined}
              onPerform={() => undefined}
              protectedPreset={protectedPreset}
              onProtect={setProtected}
              onStopAudio={() => undefined}
            />
          ) : undefined
        }
        blockTools={(b) => b.kind === 'amp' && <NamBlockToolsDemo />}
        models={store.models}
        blockTypes={BLOCK_TYPES}
        effects={EFFECTS}
        downloads={store.downloads}
        onGetModel={store.onGet}
        catalogue={store.catalogue}
        toneSelect={toneSelect}
        key={position}
        presetName={presetName}
        presetTitle={
          <PresetNameButton
            name={presetName}
            className="inline-flex min-h-touch items-center gap-2"
            onOpen={() => {
              setQuery('');
              setSearching(true);
            }}
          />
        }
        presetSteps={
          <>
            {!map && search}
            <PresetSteps
              previous={PRESETS[position - 1]}
              next={PRESETS[position + 1]}
              onStep={(dir) =>
                setPosition((n) =>
                  Math.max(0, Math.min(PRESETS.length - 1, n + dir)),
                )
              }
            />
          </>
        }
        stompControls={
          position === 2 ? (
            <ParallelListeningDemo />
          ) : (
            position === 0 && (
              <div className="px-page">
                <Button variant="outline" onClick={() => setAssigning(true)}>
                  {stomp
                    ? 'Edit ' + stomp.name + ' switch'
                    : 'Assign a stomp switch'}
                </Button>
                {assigning && (
                  <StompAssignmentDialog
                    initial={stomp ?? undefined}
                    blocks={blocksOf(rig.route).map((b) => ({
                      id: b.id,
                      name: b.label,
                    }))}
                    disabled={false}
                    onClose={() => setAssigning(false)}
                    onRemove={
                      stomp
                        ? () => {
                            saveStomp(null);
                            setAssigning(false);
                          }
                        : undefined
                    }
                    onSave={(name, nodes) => {
                      saveStomp({ id: 'wet', name, nodes });
                      setAssigning(false);
                    }}
                  />
                )}
              </div>
            )
          )
        }
        playing
        route={rig.route}
        saved={rig.saved}
        onRoute={rig.onRoute}
        onDiscard={rig.discard}
        onUndo={rig.undo}
        onRedo={rig.redo}
        versions={rig.versions}
        currentVersion={rig.current}
        onVersion={rig.onVersion}
        onSaveVersion={rig.onSaveVersion}
        onSaveVersionAs={rig.onSaveVersionAs}
        onMakeDefault={rig.onMakeDefault}
        scenes={rig.settings ?? (position === 0 ? CAPTURE_SCENES : SCENES)}
        sceneSettings={rig.settings}
        savedSceneSettings={rig.savedSettings}
        onSceneSettings={rig.setSettings}
        activeScene={rig.scene}
        onScene={rig.onScene}
        sceneChanged={rig.sceneChanged}
        levels={rig.levels}
        inputLevel={rig.input}
        onAudition={rig.onAudition}
        onAdd={rig.onAdd}
      />
    </>
  );
}
