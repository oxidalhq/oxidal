import type { EdgeFigure } from './edge-lanes';
const minus = (text: string) => text.replace('-', '−');
export const rigLevel = (db: number) => minus(`${Number(db.toFixed(1))} dBFS`);
const SIGNAL_DB = -50;
export function rigFigures(
  input: number | null,
  output: number | null,
  resource: {
    readings: {
      dsp?: { p95: number; peak: number } | null;
      cpu?: number | null;
      xruns?: number | null;
    };
    sceneName?: string | null;
    offset?: number | null;
    timing?: { text: string; over: boolean } | null;
    presetXruns?: number | null;
    silentOutput?: boolean;
    muted?: boolean;
  },
) {
  const { readings } = resource;
  const inputLive = input != null && input > SIGNAL_DB;
  const outputLive = output != null && output > SIGNAL_DB;
  const signalLive = inputLive || outputLive;
  const left: EdgeFigure[] = [];
  if (input != null)
    left.push({
      label: 'Input',
      value: rigLevel(input),
      active: inputLive,
      light: inputLive ? 'on' : 'off',
      attention: input > -3,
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
      value: resource.muted
        ? 'Muted'
        : resource.silentOutput
          ? 'Silent'
          : rigLevel(output),
      title: resource.silentOutput
        ? 'Guitar input detected with no audible output. Check mute, the gate and path levels.'
        : undefined,
      active: outputLive,
      light: outputLive ? 'on' : 'off',
      attention: resource.muted || output > -3 || resource.silentOutput,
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

  return { left, right };
}
