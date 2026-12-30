// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  CaretDown,
  CaretLeft,
  CaretRight,
  Check,
  Guitar,
  List,
  MusicNote,
  SquaresFour,
} from '@phosphor-icons/react';
import { useState } from 'react';

import '../screens/gig-mode.css';
import { Button } from '../components/ui/button';
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetHeader,
} from '../components/ui/sheet';
import { FocusPresetList } from '../patterns/focus-preset-list';
import { SegmentMeter } from '../widgets/segment-meter';
import { FullscreenButton } from './fullscreen-button';
import { ScreenAwakeButton } from './screen-awake';

type Source = 'Library' | 'Set list' | 'Favourites';
type Choice = { id: string; name: string; detail?: string };
export type GigProps = {
  name: string;
  badge: string;
  status?: string;
  role: string;
  midi: string;
  guitar?: string;
  offline: boolean;
  disabled?: boolean;
  /** Scenes stay open while one fades in, so the last tap wins. Left out: as `disabled`. */
  scenesDisabled?: boolean;
  full: boolean;
  onFull: (full: boolean) => void;
  readings: string[];
  input?: number;
  output?: number;
  current: number;
  scenes: { title: string; cue?: string }[];
  onScene: (index: number) => void;
  bank: (Choice & { slot: string; waiting?: boolean })[];
  bankIndex: number;
  library: Choice[];
  favourites: Choice[];
  songs: Choice[];
  active: string;
  onPreset: (id: string, source: Source) => void;
  onRig: () => void;
  onTuner: () => void;
  openPicker?: boolean;
  onTools?: () => void;
};
export function GigMode({
  name,
  badge,
  status,
  role,
  midi,
  guitar,
  offline,
  disabled,
  scenesDisabled = disabled,
  full: details,
  onFull: setDetails,
  readings,
  input,
  output,
  current,
  scenes: choices,
  onScene,
  bank,
  bankIndex,
  library,
  favourites,
  songs,
  active,
  onPreset,
  onRig,
  onTuner,
  openPicker,
  onTools,
}: GigProps) {
  const [source, setSource] = useState<Source | null>(
    openPicker ? 'Library' : null,
  );
  const [help, setHelp] = useState(false);
  const [bankOpen, setBankOpen] = useState(false);
  const [page, setPage] = useState(0);
  const [lastBank, setLastBank] = useState(0);
  if (bankIndex >= 0 && lastBank !== bankIndex) setLastBank(bankIndex);
  const pages = Math.max(1, Math.ceil(bank.length / 4));
  const shown = Math.min(page, pages - 1);
  const loaded = bank.length
    ? bank.filter((row) => !row.waiting).length + '/' + bank.length + ' loaded'
    : '';
  const items =
    source === 'Set list'
      ? songs
      : source === 'Favourites'
        ? favourites
        : library;
  const scene = choices[current];
  const alert = offline ? 'Connection lost · Last known sound' : status;
  function openBank() {
    setPage(Math.floor(lastBank / 4));
    setSource(null);
    setBankOpen(true);
  }
  function choose(id: string, from: Source) {
    if (offline || disabled) return;
    setSource(null);
    setBankOpen(false);
    onPreset(id, from);
  }
  if (bankOpen)
    return (
      <section className="gig-study" aria-label="Gapless Bank">
        <header>
          <button onClick={() => setBankOpen(false)}>
            <CaretLeft />
            Back
          </button>
          <b>Gapless Bank</b>
          <span className="gig-loaded">{loaded}</span>
        </header>
        {offline && <p role="status">Connection lost · Last known sound</p>}
        {pages > 1 && (
          <nav className="gig-pages" aria-label="Bank pages">
            <button
              aria-label="Previous page"
              onClick={() => setPage((shown + pages - 1) % pages)}
            >
              <CaretLeft aria-hidden="true" />
            </button>
            {Array.from({ length: pages }, (_, i) => (
              <button
                key={i}
                aria-label={
                  'Page ' +
                  (i + 1) +
                  (Math.floor(bankIndex / 4) === i ? ', playing' : '')
                }
                aria-current={shown === i ? 'page' : undefined}
                data-playing={Math.floor(bankIndex / 4) === i || undefined}
                onClick={() => setPage(i)}
              >
                {i + 1}
              </button>
            ))}
            <button
              aria-label="Next page"
              onClick={() => setPage((shown + 1) % pages)}
            >
              <CaretRight aria-hidden="true" />
            </button>
          </nav>
        )}
        {bank.length ? (
          <div className="gig-pads gig-bank">
            {bank.slice(shown * 4, shown * 4 + 4).map((row) => (
              <button
                key={row.id}
                aria-pressed={row.id === active}
                data-waiting={row.waiting || undefined}
                disabled={offline || disabled}
                onClick={() => choose(row.id, 'Library')}
              >
                <b>{row.slot}</b>
                <span>
                  {row.name}
                  {row.waiting && <small>{row.detail ?? 'Not loaded'}</small>}
                </span>
                {row.id === active && <Check aria-hidden="true" />}
              </button>
            ))}
          </div>
        ) : (
          <p>No bank entries. Add presets to the bank in Library.</p>
        )}
      </section>
    );
  return (
    <section
      className="gig-study"
      data-scenes={choices.length}
      aria-label="Gig Mode"
    >
      <header className="gig-header">
        <button onClick={onRig}>
          <CaretLeft />
          Rig
        </button>
        {onTools ? (
          <button aria-label="Gig Mode tools" onClick={onTools}>
            Gig Mode
            <CaretDown />
          </button>
        ) : (
          <b>Gig Mode</b>
        )}
        <div role="group" aria-label="Display controls">
          <ScreenAwakeButton />
          <FullscreenButton />
          {['Essentials', 'Full'].map((v, i) => (
            <button
              key={v}
              aria-pressed={details === Boolean(i)}
              onClick={() => setDetails(Boolean(i))}
            >
              {v}
            </button>
          ))}
        </div>
      </header>
      <div className="gig-preset">
        <button
          disabled={offline || disabled}
          aria-haspopup="dialog"
          onClick={() => setSource('Library')}
        >
          <span className="sr-only">Choose preset</span>
          <b>{badge} </b>
          <span>{name}</span>
          <CaretDown aria-hidden="true" className="shrink-0" />
        </button>
        {alert ? (
          <strong role="status">{alert}</strong>
        ) : (
          <strong>{loaded}</strong>
        )}
      </div>

      <div className="gig-live">
        <div className="gig-cue">
          {scene && <b>Scene {String.fromCharCode(65 + current)}</b>}
          <h1>{scene?.title ?? name}</h1>
          {scene?.cue && <p aria-label="How to play it">{scene.cue}</p>}
          {guitar && (
            <div>
              <Guitar aria-hidden="true" />
              {guitar}
            </div>
          )}{' '}
        </div>
        {details && (
          <div className="gig-info">
            <div className="grid gap-2">
              <SegmentMeter label="In" value={offline ? undefined : input} />
              <SegmentMeter label="Out" value={offline ? undefined : output} />
            </div>
            <div className="gig-facts">
              {readings.map((v) => (
                <span key={v}>{v}</span>
              ))}
            </div>
          </div>
        )}
      </div>
      <div className="gig-role">
        <span>{role}</span>
        <span>{offline ? 'MIDI unknown' : midi}</span>{' '}
      </div>
      <div className="gig-pads">
        {choices.map(({ title }, i) => (
          <button
            key={i}
            disabled={offline || scenesDisabled}
            aria-pressed={current === i}
            onClick={() => onScene(i)}
          >
            <b>{String.fromCharCode(65 + i)}</b>
            {title}
            {current === i && <Check aria-hidden="true" />}
          </button>
        ))}
      </div>
      <footer>
        <button onClick={openBank}>
          <SquaresFour />
          Gapless Bank
        </button>
        {offline ? (
          <button onClick={() => setHelp(true)}>Reconnect</button>
        ) : (
          <button disabled={disabled} onClick={() => setSource('Set list')}>
            <List />
            Set list
          </button>
        )}
        <button onClick={onTuner}>
          <MusicNote />
          Tuner
        </button>
      </footer>
      {help && (
        <Sheet open onOpenChange={setHelp}>
          <SheetContent onOpenChange={setHelp}>
            <SheetHeader
              title={offline ? 'Reconnect to Oxidal' : 'Connected again'}
              description={
                offline
                  ? 'This screen is showing the last known sound.'
                  : 'Check the playing scene before switching.'
              }
            />
            <SheetBody>
              {offline && (
                <ol className="grid list-decimal gap-3 pl-5">
                  <li>
                    Open Wi-Fi settings and rejoin the same network as Oxidal.
                  </li>
                  <li>
                    If using the Oxidal hotspot, stay connected when the phone
                    says there is no internet.
                  </li>
                  <li>
                    Return here. If the hotspot is connected but the page is
                    still offline, open{' '}
                    <a className="underline" href="https://10.42.0.1">
                      https://10.42.0.1
                    </a>
                    .
                  </li>
                </ol>
              )}
              <Button onClick={() => setHelp(false)}>Back to Gig Mode</Button>
            </SheetBody>
          </SheetContent>
        </Sheet>
      )}
      {source && (
        <Sheet
          open
          onOpenChange={(open) => {
            if (!open) setSource(null);
          }}
        >
          <SheetContent
            onOpenChange={(open) => {
              if (!open) setSource(null);
            }}
          >
            <SheetHeader
              title="Choose preset"
              description={'Playing · ' + name + ' · ' + (loaded || 'Library')}
            />
            <SheetBody>
              <div
                className="grid grid-cols-2 gap-2"
                role="group"
                aria-label="Preset source"
              >
                {(['Library', 'Favourites', 'Set list'] as const).map((tab) => (
                  <Button
                    key={tab}
                    variant={tab === source ? 'default' : 'outline'}
                    aria-pressed={tab === source}
                    onClick={() => setSource(tab)}
                  >
                    {tab}
                  </Button>
                ))}
                <Button variant="outline" onClick={openBank}>
                  Gapless Bank
                </Button>
              </div>
              {!items.length && <p>No presets here</p>}
              <FocusPresetList
                key={source}
                presets={items}
                active={items.find((row) => row.id === active)}
                choose={(item) => choose(item.id, source)}
                detail={(row) =>
                  row.id === active ? 'Playing' : (row.detail ?? 'Ready')
                }
              />
            </SheetBody>
          </SheetContent>
        </Sheet>
      )}
    </section>
  );
}
