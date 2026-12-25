// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useContext, useRef, useState } from 'react';

import { Button } from '../components/ui/button';
import { CONTROLLERS, type SwitchAction } from '../widgets/controllers';
import { Footswitches, FootswitchPad } from '../widgets/footswitches';
import { Meter } from '../widgets/meter';
import { KnobView } from './knob-view';
import { SimulatedMeter } from './meter-audiocn.demo';
import { type Preset, presets } from './session-model';
import { ScenePads, TuningButton } from './stage-audiocn.demo';
import type { useBacking } from './use-backing';
import type { Session } from './use-rig-history';
import type { Tool } from './workspace-tools';

export type PerformMode = 'Play' | 'Presets';
export function PerformView({
  session,
  preset,
  choose,
  mode,
  setMode,
  media,
  chart,
  launch,
  muted,
}: {
  session: Session;
  preset: Preset;
  choose: (p: Preset) => void;
  mode: PerformMode;
  setMode: (mode: PerformMode) => void;
  media: ReturnType<typeof useBacking>;
  chart: boolean;
  launch: (t: Tool) => void;
  muted: boolean;
}) {
  const [layout, setLayout] = useState('ten');
  const [boost, setBoost] = useState(false);
  const [loop, setLoop] = useState(false);
  const { bpm, setBpm } = media;
  const tapped = useRef(0);
  const [bank, setBank] = useState(0);
  const audiocn = useContext(KnobView) !== null;
  const { scene, sound, blocks, stomp, recall } = session;
  const idx = presets.indexOf(preset);
  const toggle = (id: string) => {
    const b = blocks.find((b) => b.id === id);
    if (b) stomp(id, !b.on);
  };
  function action(a: SwitchAction) {
    switch (a.kind) {
      case 'scene':
        recall(a.scene);
        break;
      case 'tuner':
        launch('Tuner');
        break;
      case 'play':
        media.play(!media.playing);
        break;
      case 'boost':
        setBoost(!boost);
        break;
      case 'loop':
        setLoop(!loop);
        break;
      case 'block':
        toggle(a.block);
        break;
      case 'next':
      case 'previous': {
        const p = presets[idx + (a.kind === 'next' ? 1 : -1)];
        if (p) choose(p);
        break;
      }
      case 'tap': {
        const now = performance.now(),
          ms = now - tapped.current;
        if (tapped.current && ms > 220 && ms < 2000)
          setBpm(Math.round(60000 / ms));
        tapped.current = now;
        break;
      }
    }
  }
  const bind = (a: SwitchAction): SwitchAction => {
    if (a.kind === 'scene') {
      const target = sound.scenes[a.scene.charCodeAt(0) - 97];
      return target ? { kind: 'scene', scene: target.id } : { kind: 'none' };
    }
    if (a.kind === 'block') {
      const target =
        a.block === 'echo'
          ? (blocks.find((b) => b.id === 'echo-B') ??
            blocks.find((b) => b.role === 'delay'))
          : blocks.find((b) => b.id === 'drive' || b.kind === 'pedal');
      return target ? { kind: 'block', block: target.id } : { kind: 'none' };
    }
    return a;
  };
  const controller =
    CONTROLLERS.find((c) => c.id === layout) ?? CONTROLLERS[0]!;
  const profile = {
    ...controller,
    switches: controller.switches.map((sw) => ({
      ...sw,
      tap: bind(sw.tap),
      hold: sw.hold && bind(sw.hold),
    })),
  };
  const list = mode === 'Presets' ? presets : blocks;
  const start = bank < list.length ? bank : 0;
  return (
    <section className="rf-perform" data-chart={chart} aria-label="Perform">
      <div className="rf-stage-bar">
        <div className="rf-row rf-paper" role="group" aria-label="Perform view">
          {(['Play', 'Presets'] as const).map((m) => (
            <Button
              key={m}
              variant={mode === m ? 'default' : 'ghost'}
              aria-pressed={mode === m}
              onClick={() => {
                setMode(m);
                setBank(0);
              }}
            >
              {m}
            </Button>
          ))}
        </div>
        {mode === 'Play' && (
          <select
            className="rf-paper"
            aria-label="On-screen controller layout"
            value={layout}
            onChange={(e) => {
              setLayout(e.target.value);
              setBank(0);
            }}
          >
            <option value="pads">Rig pads</option>
            <option value="four">Four switches</option>
            <option value="ten">Ten switches</option>
          </select>
        )}
        {audiocn && (
          <TuningButton muted={muted} openTuner={() => launch('Tuner')} />
        )}
        {!audiocn && (
          <Button variant="outline" onClick={() => launch('Tuner')}>
            Tuner
          </Button>
        )}
        <Button variant="outline" onClick={() => launch('Levels')}>
          Level
        </Button>
      </div>
      {audiocn &&
        mode === 'Play' &&
        layout === 'pads' &&
        sound.scenes.length > 0 && (
          <ScenePads scenes={sound.scenes} active={scene?.id} recall={recall} />
        )}
      {!audiocn && mode === 'Play' && sound.scenes.length > 0 && (
        <div className="rf-bank" aria-label="Scene pads">
          {sound.scenes.map((s, i) => (
            <Button
              className="truncate"
              key={s.id}

              variant={scene?.id === s.id ? 'default' : 'outline'}
              aria-pressed={scene?.id === s.id}
              onClick={() => recall(s.id)}
            >
              <span className="sr-only">Recall </span>
              <span className="font-mono">{i + 1} </span>
              <span className="truncate">{s.name}</span>
            </Button>
          ))}
        </div>
      )}
      {mode === 'Play' && layout !== 'pads' ? (
        <Footswitches
          profile={profile}
          state={{
            scene: scene?.id ?? null,
            scenes: sound.scenes,
            playing: media.playing,
            tuner: false,
            loop,
            boost,
            bpm,
            blocks: Object.fromEntries(
              blocks.map((b) => [b.id, { label: b.label, on: b.on }]),
            ),
          }}
          onAction={action}
        />
      ) : (
        <>
          <div className="rf-stage-pads">
            {list.slice(start, start + 10).map((p, i) => (
              <FootswitchPad
                key={p.id}
                name={String(start + i + 1)}
                label={'label' in p ? p.label : p.name}
                pressed={'on' in p ? p.on : p === preset}
                onTap={() => ('on' in p ? toggle(p.id) : choose(p))}
              />
            ))}
            {!list.length && <p>No blocks. Return to Edit to add one.</p>}
          </div>
          {list.length > 10 && (
            <div className="rf-row">
              <Button disabled={!start} onClick={() => setBank(start - 10)}>
                Previous bank
              </Button>
              <Button
                disabled={start + 10 >= list.length}
                onClick={() => setBank(start + 10)}
              >
                Next bank
              </Button>
            </div>
          )}
        </>
      )}
      <div className="rf-stats">
        {audiocn ? (
          <SimulatedMeter label="In" level={-12} orientation="horizontal" />
        ) : (
          <Meter label="In" value={-18.2} size="sm" />
        )}
        <small>
          {boost ? 'Boost · ' : ''}
          {loop ? 'Loop · ' : ''}
          {bpm} BPM · Simulated
        </small>
        {audiocn ? (
          <SimulatedMeter
            label="Out"
            level={-3.2}
            muted={muted}
            orientation="horizontal"
          />
        ) : (
          <Meter label="Out" value={muted ? -60 : -6.4} size="sm" />
        )}
      </div>
    </section>
  );
}
