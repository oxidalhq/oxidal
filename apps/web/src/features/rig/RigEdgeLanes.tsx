import { type ReactNode, useEffect, useRef, useState } from 'react';

import {
  type EdgeFigure,
  EdgeLanes,
} from '@oxidal/design-system/patterns/edge-lanes';

import { midiDevices, type RigAudioState } from '../../api';
import { BoostControl } from '../../BoostControl';
import { useBeatFigure } from '../../components/media/useMetronome';
import { GuitarLane } from '../../GuitarSettings';
import { OutLevelButton } from '../../MasterLevel';
import { boostKey } from '../../presetChoices';
import { useResource } from '../../resourceContext';
import { requestScreen } from '../../screenNavigation';
import { useDockParts } from '../dock/dockParts';
import {
  type RigLoad,
  rigLoadTitle,
  rigLoadValue,
  useRigLoad,
} from './rigLoad';
import { useSideLabels } from './rigPlaybackPreferences';
import type { RigViewProps } from './useMixedRigSession';

const minus = (text: string) => text.replace('-', '−');
const SIGNAL_DB = -50;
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

/**
 * The Rig's edge lanes over the chain: the IN meter with the guitar under it
 * and the input peak and foot controller beside it; the OUT meter with the
 * output level (Mono and the preset's boost) under it and output peak, DSP,
 * CPU, temperature, xruns and clips beside it. Signal and active processing
 * come forward; zero counters and normal heat stay quiet. Every figure is one
 * the device already reports; a phone has no lanes and keeps the guitar and
 * level in the panel.
 * @see docs/interface.md
 */
export function DeviceEdgeLanes({
  midi,
  midiPort,
  boost,
  load,
  figuresFrom,
  figureBackdrop,
  className,
}: {
  /** The estimate beside DSP and CPU, shown only when the rig is heavy. */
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
  if (!resource) return null;
  const { readings, levels, running } = resource;
  const input = loudest(levels?.input);
  const output = loudest(levels?.output);
  const inputLive = input != null && input > SIGNAL_DB;
  const outputLive = output != null && output > SIGNAL_DB;
  const signalLive = inputLive || outputLive;
  const left: EdgeFigure[] = [];
  if (input != null)
    left.push({
      label: 'Input',
      value: minus(`${Math.round(input)} dBFS`),
      active: inputLive,
      light: inputLive ? 'on' : 'off',
      attention: input > -3,
    });
  // A port missing from the device list is a controller that is not
  // plugged in: say so rather than showing the raw port id.
  if (midiPort)
    left.push({
      label: 'MIDI',
      value: message ?? midiName ?? 'Not connected',
      light: midi?.connected ? 'on' : 'off',
      active: !!message,
      attention: !!midi?.error,
      title: `${midiName ?? midiPort} ${midi?.connected ? 'connected' : 'not connected'}. Open Settings › MIDI`,
      onOpen: () => requestScreen({ screen: 'settings', section: 'midi' }),
    });
  const right: EdgeFigure[] = [];
  if (resource.sceneName && resource.offset != null)
    left.push({
      label: 'Scene trim',
      value: minus(
        `${resource.offset > 0 ? '+' : ''}${resource.offset.toFixed(1)} dB`,
      ),
      title: resource.sceneName + ' · Even out and manual boosts',
      active: signalLive,
    });
  if (output != null)
    right.push({
      label: 'Output',
      value: resource.silentOutput
        ? 'Silent'
        : minus(`${Math.round(output)} dBFS`),
      title: resource.silentOutput
        ? 'Guitar input detected with no audible output. Check mute, the gate and path levels.'
        : undefined,
      active: outputLive,
      light: outputLive ? 'on' : 'off',
      attention: output > -3 || resource.silentOutput,
    });
  if (readings.dsp)
    right.push({
      label: 'DSP',
      title: resource.timing
        ? 'Processing time (p95) / buffer deadline · ' + resource.timing.text
        : undefined,
      value: `${Math.round(readings.dsp.p95 * 100)}%`,
      active: signalLive,
      attention: readings.dsp.peak > 0.9 || resource.timing?.over,
    });
  if (readings.cpu != null)
    right.push({
      label: 'CPU',
      value: `${Math.round(readings.cpu)}%`,
      active: signalLive,
      attention: readings.cpu > 85,
    });
  if (load)
    right.push({
      label: 'Load',
      value: rigLoadValue(load),
      title: rigLoadTitle(load),
      // It describes the rig, so it shows while trimming with audio stopped.
      stays: true,
      onOpen: () => requestScreen({ screen: 'settings', section: 'audio' }),
    });
  if (readings.temperature != null)
    right.push({
      label: 'Temp',
      value: `${Math.round(readings.temperature)} °C`,
      attention: readings.temperature >= 75,
      title:
        readings.temperature >= 75
          ? 'The device is running hot. Check airflow and cooling.'
          : 'Device temperature',
    });
  if (beat) right.push(beat);
  if (readings.xruns != null)
    right.push({
      label: 'Xruns',
      value:
        resource.presetXruns == null
          ? String(readings.xruns)
          : '+' + resource.presetXruns,
      title:
        'Since first observing this preset · ' +
        readings.xruns +
        ' total for this worker',
      attention: (resource.presetXruns ?? readings.xruns) > 0,
    });
  if (readings.clips != null)
    right.push({
      label: 'Clips',
      value: String(readings.clips),
      attention: readings.clips > 0,
    });
  // Shown only when they need attention.
  if (readings.ram && readings.ram.used / readings.ram.total > 0.9)
    right.push({
      label: 'RAM',
      value: `${Math.round((100 * readings.ram.used) / readings.ram.total)}%`,
      attention: true,
    });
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
        figures: left,
        control: (
          <span className="flex items-center gap-4">
            <GuitarLane />
            {strips?.left}
          </span>
        ),
      }}
      output={{
        level: output,
        figures: right,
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
 */
export function RigEdgeLanes({
  rig,
  vm,
  figuresFrom,
  figureBackdrop,
  className,
}: RigViewProps & {
  figuresFrom?: number;
  figureBackdrop?: boolean;
  className?: string;
}) {
  const { matching } = rig;
  const scene = vm.soundingScene;
  const load = useRigLoad(
    matching,
    vm.state.configured?.stream?.output?.period_frames,
  );
  return (
    <DeviceEdgeLanes
      className={className}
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
  );
}
