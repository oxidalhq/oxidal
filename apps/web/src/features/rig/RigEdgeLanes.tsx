// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { type ReactNode, useEffect, useRef, useState } from 'react';

import { useSideLabels } from '@oxidal/design-system/lib/rig-preferences';
import {
  BankDetails,
  type BankSwitching,
} from '@oxidal/design-system/patterns/bank-progress';
import { EdgeLanes } from '@oxidal/design-system/patterns/edge-lanes';
import {
  arrangeFigures,
  matchFigure,
  rigContextFigures,
  rigFigures,
} from '@oxidal/design-system/patterns/rig-figures';
import { RigLevelDetails } from '@oxidal/design-system/patterns/rig-levels';
import { processingFigures } from '@oxidal/design-system/patterns/rig-processing';

import {
  type AudioState,
  midiDevices,
  type MidiMap,
  midiMap,
  previewLevel,
  type RigAudioState,
} from '../../api';
import { BoostControl } from '../../BoostControl';
import { useBeatFigure } from '../../components/media/useMetronome';
import { GuitarLane } from '../../GuitarSettings';
import { useBankProgress } from '../../lib/bankLoadingFeed';
import { OutLevelButton, OutputModeControl } from '../../MasterLevel';
import { boostKey } from '../../presetChoices';
import { useResource } from '../../resourceContext';
import { requestScreen } from '../../screenNavigation';
import { useDockParts } from '../dock/dockParts';
import { loadBankWaits } from './bankWords';
import { EvenOutPreset } from './EvenOutPreset';
import { rigBusy } from './mixedRigViewModel';
import {
  type RigLoad,
  rigLoadFor,
  rigLoadTitle,
  type RigParts,
  rigPartsTitle,
  rigPartsValue,
  useRigParts,
  useTone3000Blocks,
} from './rigLoad';
import { shortPort } from './shortPort';
import { useBankControllers, useBankOrder } from './useBankControllers';
import type { RigViewProps } from './useMixedRigSession';
import { usePerformanceEditor } from './usePerformanceEditor';

const loudest = (pair?: [number | null, number | null] | null) => {
  const values = (pair ?? []).flatMap((v) => (v == null ? [] : [v]));
  return values.length ? Math.max(...values) : null;
};

/** The pointer or a drag is moving: the edge figures fade further. */
function useMoving() {
  const [moving, setMoving] = useState(false);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const on = () => {
      setMoving(true);
      clearTimeout(t);
      t = setTimeout(() => setMoving(false), 800);
    };
    window.addEventListener('pointermove', on);
    window.addEventListener('wheel', on);
    return () => {
      clearTimeout(t);
      window.removeEventListener('pointermove', on);
      window.removeEventListener('wheel', on);
    };
  }, []);
  return moving;
}

/**
 * The controller's own name for a port such as "hw:SINCO,0,0", once known.
 * Asked again when the controller connects, so a controller plugged in
 * later gets its name; null while the port is not in the device list.
 */
function usePortName(port: string | undefined, connected: boolean) {
  const [names, setNames] = useState<Record<string, string>>({});
  const asked = useRef('');
  useEffect(() => {
    const ask = `${port}|${connected}`;
    if (!port || asked.current === ask) return;
    asked.current = ask;
    midiDevices()
      .then((d) =>
        setNames(Object.fromEntries(d.inputs.map((i) => [i.id, i.name]))),
      )
      .catch(() => {});
  }, [port, connected]);
  return port ? (names[port] ?? null) : undefined;
}

type RigMidi = NonNullable<RigAudioState['control']>['midi'];

/** "Program 3" or "CC 64 · 127" for a moment after a controller sends it. */
function useMidiMessage(midi: RigMidi | undefined) {
  const [shown, setShown] = useState<string | null>(null);
  const events = useRef(midi?.events);
  useEffect(() => {
    const before = events.current;
    events.current = midi?.events;
    const last = midi?.last;
    if (before === undefined || midi?.events === before || !last) return;
    setShown(
      last.kind === 'program'
        ? `Program ${last.program + 1}`
        : `CC ${last.controller} · ${last.value}`,
    );
    const t = setTimeout(() => setShown(null), 1500);
    return () => clearTimeout(t);
  }, [midi?.events, midi?.last]);
  return shown;
}

function useAutoScene(control?: RigAudioState['control']) {
  const session = control?.session;
  const mapped = !!control?.midi?.input_ports?.length;
  const [mapping, setMapping] = useState<MidiMap>();
  const controllers = useBankControllers(mapped ? mapping : undefined, control);
  useEffect(() => {
    if (!mapped) return;
    let request = 0;
    function refresh() {
      const current = ++request;
      void midiMap()
        .then((map) => {
          if (current === request) setMapping(map);
        })
        .catch(() => {
          if (current === request) setMapping(undefined);
        });
    }
    refresh();
    window.addEventListener('oxidal-bank-change', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      request++;
      window.removeEventListener('oxidal-bank-change', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [session, mapped]);
  const automatic = controllers.filter((c) => c.autoScene);
  const active = automatic.find((c) => c.autoScene !== 'Rigs') ?? automatic[0];
  return active?.autoScene
    ? {
        value:
          controllers.length > 1
            ? `${active.source + 1}·${active.autoScene}`
            : active.autoScene,
        title: automatic
          .map((c) => [c.label, c.hint].filter(Boolean).join('. '))
          .join(' · '),
      }
    : undefined;
}

/** Input and system readings on the left, output and signal health on the right.
 * @see docs/interface.md
 */
export function DeviceEdgeLanes({
  parts,
  nativeStatus,
  mixed,
  midi,
  midiPort,
  boost,
  load,
  figuresFrom,
  figureBackdrop,
  className,
}: {
  /** What is on the rig: NAM captures, IRs and effects. */
  parts?: RigParts | null;
  nativeStatus?: AudioState['authoring'];
  mixed?: {
    /** The bank order its workspace already reads; undefined while unknown. */
    bank: readonly string[] | undefined;
    context: Parameters<typeof rigContextFigures>[0];
    /** Leave out where the bank cannot be loaded again. */
    onLoadBank?: () => void;
    /** Why it cannot be loaded again now. */
    loadWaits?: string;
    switching?: BankSwitching;
    activeScene?: Parameters<typeof rigFigures>[2]['activeScene'];
    cursor?: RigAudioState['control'];
    instanceCount: number;
    openProcessing?: () => void;
    scene?: string | null;
    factory: boolean;
    draft: boolean;
    save: () => void;
  };
  /** The estimate added to the rig's count, only when the rig is heavy. */
  load?: RigLoad | null;
  /** The sounding engine's MIDI status, when it listens to a controller. */
  midi?: RigMidi;
  /** The configured MIDI input port, such as "hw:SINCO,0,0". */
  midiPort?: string;
  /** The boost beside the OUT level, for the sounding preset. */
  boost?: ReactNode;
  figuresFrom?: number;
  figureBackdrop?: boolean;
  className?: string;
}) {
  const resource = useResource();
  const { percent } = useSideLabels();
  const moving = useMoving();
  const midiName = usePortName(midiPort, !!midi?.connected);
  const message = useMidiMessage(midi);
  // The folded dock icons sit in the lanes' bottom rows, beside the guitar
  // and the output level, never over a meter (as in Storybook's Rig).
  const strips = useDockParts()?.strips;
  const beat = useBeatFigure();
  const autoScene = useAutoScene(mixed?.cursor);
  const ownBank = useBankOrder(undefined, !mixed);
  const bank = mixed ? mixed.bank : ownBank;
  if (!resource) return null;
  const { levels, running } = resource;
  const input = loudest(levels?.input);
  const output = loudest(levels?.output);
  const { left, right } = rigFigures(input, output, {
    ...resource,
    mode: running
      ? {
          value: resource.outputMode,
          details: (
            <OutputModeControl
              mode={resource.outputMode}
              locked={resource.protected}
            />
          ),
        }
      : undefined,
    activeScene: mixed ? mixed.activeScene : running ? 0 : undefined,
    autoScene: running ? autoScene : undefined,
  });
  const processing = processingFigures(
    {
      running,
      stream: resource.stream,
      instances: nativeStatus
        ? [nativeStatus]
        : mixed?.cursor?.authoring?.map((row) => row.status),
      expected: mixed?.instanceCount,
    },
    mixed?.openProcessing ??
      (() => requestScreen({ screen: 'settings', section: 'audio' })),
  );
  right.splice(output == null ? 0 : 1, 0, ...processing);
  const partsValue = parts && rigPartsValue(parts);
  if (parts && partsValue)
    left.push({
      label: 'Rig',
      value: partsValue,
      title: rigPartsTitle(parts) + (load ? ' ' + rigLoadTitle(load) : ''),
      attention: !!load,
      // It describes the rig, so it shows while trimming with audio stopped.
      stays: true,
    });
  // A port missing from the device list is a controller that is not
  // plugged in: say so rather than showing the raw port id.
  if (midiPort)
    left.push({
      label: 'MIDI',
      value: message ?? (midiName ? shortPort(midiName) : 'Not connected'),
      light: midi?.connected ? 'on' : 'off',
      active: !!message,
      attention: !!midi?.error,
      title: `${midiName ?? midiPort} ${midi?.connected ? 'connected' : 'not connected'}. Open Settings › MIDI`,
      onOpen: () => requestScreen({ screen: 'settings', section: 'midi' }),
    });
  const loading = mixed?.context.loading;
  const bankFigure = (figures: ReturnType<typeof rigContextFigures>) => {
    const slot = figures.find((item) => item.label === 'Gapless Bank');
    if (slot) {
      slot.details = loading ? (
        <BankDetails
          progress={loading}
          summary={loading.state === 'ready'}
          onRetry={mixed?.onLoadBank}
          retryWaits={mixed?.loadWaits}
          switching={mixed?.switching}
        />
      ) : (
        <p>Switch to a ready rig or prepare the bank in Library.</p>
      );
      slot.onOpen = () => requestScreen({ screen: 'gapless' });
    }
    return figures;
  };
  // Without sound, only a bank that loads or did not load has news.
  if (!running && loading)
    left.push(...bankFigure(rigContextFigures({ loading })));
  if (running) {
    const kind = resource.preset?.kind;
    const context =
      mixed?.context ??
      (kind === 'graph'
        ? { source: 'Mine' as const, lv2: true }
        : kind === 'owned'
          ? { source: 'Mine' as const, native: true }
          : kind === 'original'
            ? { source: 'TONE3000' as const, native: true }
            : undefined);
    if (context)
      left.push(...bankFigure(rigContextFigures({ ...context, bank })));
  }
  if (beat) right.push(beat);
  if (running && resource.preset?.kind !== 'graph') {
    const current = resource.rigLevel;
    const preset = resource.preset;
    const cursor = mixed?.cursor;
    const stale =
      !!cursor &&
      (cursor.source_revision !== preset?.id ||
        (resource.levelScene ?? null) !== (mixed?.scene ?? null));
    const modified = !!(current?.modified || mixed?.draft || !preset);
    const reading =
      current?.lufs == null
        ? undefined
        : { lufs: current.lufs, offset_db: current.offset_db };
    const level = matchFigure({
      reading,
      target: current?.target,
      factory: mixed?.factory,
      modified,
      pending: current?.pending,
      unavailable: stale || !current,
    });
    if (!stale && (cursor || preset)) {
      level.details = (
        <RigLevelDetails
          key={cursor ? cursor.session + ':' + cursor.revision : preset?.id}
          reading={modified ? undefined : reading}
          target={current?.target}
          save={!modified && mixed?.factory ? mixed.save : undefined}
          inspect={
            cursor && (!mixed?.factory || modified)
              ? () => previewLevel(cursor)
              : undefined
          }
        >
          {!mixed?.factory && !modified && preset && (
            <EvenOutPreset key={preset.id} />
          )}
        </RigLevelDetails>
      );
    }
    right.splice(output == null ? 0 : 1, 0, level);
  }
  const sides = arrangeFigures({ left, right });
  return (
    <EdgeLanes
      figureScale={percent / 100}
      className={className}
      figuresFrom={figuresFrom}
      figureBackdrop={figureBackdrop}
      stopped={!running}
      playing={running}
      moving={moving}
      input={{
        level: input,
        figures: sides.left,
        control: (
          <span className="flex items-center gap-4">
            <GuitarLane />
            {strips?.left}
          </span>
        ),
      }}
      output={{
        level: output,
        figures: sides.right,
        control: (
          <span className="flex items-center gap-4">
            {strips?.right}
            <OutLevelButton boost={boost} />
          </span>
        ),
      }}
    />
  );
}

/**
 * The mixed Rig's edge lanes: the device lanes with its controller and the
 * Boost of the sounding preset and scene.
 * @see docs/interface.md
 */
export function RigEdgeLanes({
  rig,
  vm,
  bank,
  onScenes,
  figuresFrom,
  figureBackdrop,
  className,
}: RigViewProps & {
  bank: readonly string[] | undefined;
  onScenes?: () => void;
  figuresFrom?: number;
  figureBackdrop?: boolean;
  className?: string;
}) {
  const { matching } = rig;
  const internal =
    matching?.manifest.extensions['urn:oxidal:authoring']?.internal_nodes;
  const nodes = matching?.manifest.oxidal?.graph.nodes.filter(
    (node) => !Array.isArray(internal) || !internal.includes(node.id),
  );
  const scene = vm.soundingScene;
  const blocks = useTone3000Blocks(matching);
  const parts = useRigParts(matching);
  const load = rigLoadFor(
    blocks,
    vm.state.configured?.stream?.output?.period_frames,
  );
  const performance = usePerformanceEditor({ rig, vm });
  const loading = useBankProgress(vm.state);
  return (
    <>
      {performance.sheet}
      <DeviceEdgeLanes
        className={className}
        mixed={{
          bank,
          onLoadBank: () => void rig.command({ kind: 'restart' }),
          loadWaits: loadBankWaits({ rig, vm }),
          switching: vm.running
            ? {
                ids: new Set(
                  (vm.state.control?.prepared ?? [])
                    .filter((p) => !p.error)
                    .map((p) => p.revision),
                ),
                waits: rigBusy(vm, rig),
                to: (revision) => void rig.switchPrepared(revision),
              }
            : undefined,
          context: {
            loading,
            revision: vm.state.configured?.revision,
            prepared: vm.state.control?.prepared,
            source: !matching
              ? undefined
              : rig.copyOnEdit?.copy === matching.revision
                ? 'Mine'
                : rig.sourceOrigin === 'oxidal_example'
                  ? 'Oxidal'
                  : rig.sourceOrigin === 'tone3000'
                    ? 'TONE3000'
                    : 'Mine',
            native: nodes?.some((node) => node.kind === 'tone3000'),
            lv2: nodes?.some((node) => node.kind === 'lv2'),
          },
          openProcessing: vm.running ? performance.open : undefined,
          cursor: vm.state.control,
          instanceCount: matching?.manifest.tone3000.instances.length ?? 0,
          scene: scene?.id,
          activeScene:
            scene && vm.running
              ? {
                  position: vm.sceneList.indexOf(scene) + 1,
                  total: vm.sceneList.length,
                  name: scene.name,
                  open: onScenes,
                }
              : matching && !vm.sceneList.length
                ? 0
                : undefined,
          factory:
            matching?.manifest.extensions['urn:oxidal:authoring']?.origin ===
            'oxidal_example',
          draft:
            !!vm.draft ||
            vm.draftCount > 0 ||
            matching?.manifest.extensions['urn:oxidal:authoring']?.draft ===
              true,
          save: () => rig.openSave(vm.state),
        }}
        parts={parts}
        load={load}
        figuresFrom={figuresFrom}
        figureBackdrop={figureBackdrop}
        midi={vm.state.control?.midi}
        midiPort={vm.state.configured?.midi?.input || undefined}
        boost={
          matching ? (
            <BoostControl
              targets={[
                {
                  key: boostKey.scenes(matching.manifest.id),
                  label: matching.manifest.name,
                },
                ...(scene
                  ? [
                      {
                        key: boostKey.scene(matching.manifest.id, scene.id),
                        label: `Scene · ${scene.name}`,
                      },
                    ]
                  : []),
              ]}
            />
          ) : undefined
        }
      />
    </>
  );
}
