// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { ArrowLeft, CaretRight, X } from '@phosphor-icons/react';
import {
  lazy,
  type ReactNode,
  Suspense,
  useEffect,
  useRef,
  useState,
} from 'react';

import { Button } from '../components/ui/button';
import { Caption } from '../components/ui/text';
import { matchesRigPreferences } from '../lib/rig-preferences';
import { LIBRARY_SECTIONS } from '../patterns/library-sections';
import { SETTINGS_SECTIONS } from '../patterns/settings-sections';
import { CaptureArtworkSetting } from '../widgets/capture-cover';
import { Meter } from '../widgets/meter';
import { previewLevels } from './rig-model';
import { PreviewPreferences } from './rig-preferences.demo';

const Settings = lazy(async () => ({
  default: (await import('../screens/settings')).Settings,
}));
const Library = lazy(async () => ({
  default: (await import('../screens/library')).Library,
}));
const Guitars = lazy(async () => ({
  default: (await import('../screens/guitars')).Guitars,
}));
const Levels = lazy(async () => ({
  default: (await import('../screens/levels')).Levels,
}));
const pages = ['Settings', 'Library', 'Guitars', 'Levels'] as const;
export type Tool =
  | (typeof pages)[number]
  | 'Input levels'
  | 'Output levels'
  | 'Presets'
  | 'Preset settings'
  | 'Diagnostics'
  | 'MIDI'
  | 'Audio'
  | 'Edit scenes'
  | 'Save & versions'
  | 'All controls'
  | 'Tuner'
  | 'Routing'
  | 'Soundcheck'
  | 'My controls'
  | 'Copy blocks'
  | 'Graph'
  | 'Tools'
  | 'Tone details'
  | 'Scenes'
  | 'Player'
  | 'Blocks';
type Target = { tool: Tool; section?: string };
const destinations: (Target & { label: string })[] = [
  ...(['Soundcheck', 'My controls', 'Copy blocks'] as const).map((tool) => ({
    tool,
    label: tool,
  })),
  ...SETTINGS_SECTIONS.map((s) => ({
    label: s.label,
    tool: 'Settings' as const,
    section: s.id,
  })),
  ...LIBRARY_SECTIONS.map((s) => ({
    label: s.label,
    tool: 'Library' as const,
    section: s.id,
  })),
];
export function ToolSheet({
  tool,
  onClose,
  children,
  left,
  onNavigate,
  show,
  muted,
}: {
  tool: Tool;
  onClose: () => void;
  children: ReactNode;
  left: boolean;
  onNavigate: (tool: Tool) => void;
  show: boolean;
  muted: boolean;
}) {
  const [query, search] = useState('');
  const [section, setSection] = useState<string>();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, [tool, section]);
  const filtered = destinations.filter((d) =>
    d.label.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const detail =
    tool === 'Audio' ||
    tool === 'MIDI' ||
    tool === 'Diagnostics' ||
    !!section ||
    tool === 'Guitars' ||
    tool === 'Levels';
  function go(next: Tool, id?: string) {
    setSection(id);
    onNavigate(next);
  }
  function back() {
    go(section ? tool : 'Tools');
  }
  return (
    <section
      className="rf-tools rf-paper"
      data-detail={detail}
      data-side={left ? 'left' : 'right'}
      data-tool={tool}
      role="region"
      aria-label={tool}
      onKeyDown={(e) => {
        if (
          e.key !== 'Escape' ||
          e.defaultPrevented ||
          !e.currentTarget.contains(e.target as Node)
        )
          return;
        e.stopPropagation();
        if (section) back();
        else onClose();
      }}
    >
      <div className="rf-row border-b border-border">
        {tool !== 'Tools' && (
          <Button variant="ghost" size="icon" aria-label="Back" onClick={back}>
            <ArrowLeft />
          </Button>
        )}
        <h2
          className="min-w-0 flex-1 truncate px-2 text-base font-semibold"
          tabIndex={-1}
          ref={heading}
        >
          {tool}
        </h2>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Close tools"
          onClick={onClose}
        >
          <X />
        </Button>
      </div>
      <div key={tool + section} data-slot="scroll-area" className="rf-body">
        {tool === 'Tools' && (
          <>
            <div className="grid gap-2 py-2">
              <Meter label="Input" value={previewLevels.input} size="sm" />
              <Meter
                label="Output"
                value={muted ? -60 : previewLevels.output}
                size="sm"
              />
              <Caption>
                CPU {previewLevels.cpu}% · DSP {previewLevels.dsp}% · Simulated
              </Caption>
            </div>
            <input
              className="min-h-touch w-full rounded-lg border border-input bg-background px-3"
              type="search"
              aria-label="Find a tool"
              placeholder="Find a tool or setting"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            {matchesRigPreferences(query) && <PreviewPreferences />}
            {'nam block artwork capture photos'.includes(
              query.trim().toLowerCase(),
            ) && <CaptureArtworkSetting />}
            {!query.trim() &&
              [
                ...pages,
                'Presets' as const,
                'My controls' as const,
                'Soundcheck' as const,
                'Copy blocks' as const,
                'Tuner' as const,
                'Graph' as const,
                'Blocks' as const,
                ...(show ? ['Player' as const, 'Scenes' as const] : []),
              ].map((page) => (
                <Button
                  key={page}
                  variant="ghost"
                  className="w-full justify-between px-2"
                  onClick={() => go(page)}
                >
                  {page}
                  <CaretRight />
                </Button>
              ))}
          </>
        )}
        {!detail &&
          (tool === 'Library' ||
            tool === 'Settings' ||
            (tool === 'Tools' && query.trim())) && (
            <>
              {filtered
                .filter((d) => tool === 'Tools' || d.tool === tool)
                .map((d) => (
                  <Button
                    variant="ghost"
                    className="w-full justify-start px-2"
                    key={d.tool + d.section}
                    onClick={() => go(d.tool, d.section)}
                  >
                    {d.label}
                    {tool === 'Tools' && (
                      <span className="ml-auto text-xs">{d.tool}</span>
                    )}
                  </Button>
                ))}
              {!filtered.length && <Caption>No matching section</Caption>}
            </>
          )}
        {(tool === 'Input levels' || tool === 'Output levels') && (
          <div className="grid gap-3 py-3">
            <Meter
              unit="dBFS"
              label={tool === 'Input levels' ? 'Input peak' : 'Output peak'}
              value={
                tool === 'Input levels'
                  ? previewLevels.input
                  : muted
                    ? -120
                    : previewLevels.output
              }
            />
            <Caption>Simulated</Caption>
            <Button variant="outline" onClick={() => go('Levels')}>
              All levels
            </Button>
          </div>
        )}
        {tool === 'Levels' && (
          <Button
            className="mb-3 w-full"
            variant="outline"
            onClick={() => go('Soundcheck')}
          >
            Soundcheck · Even Out
          </Button>
        )}
        {detail && (
          <Suspense fallback={<Caption>Opening {tool}…</Caption>}>
            {tool === 'Library' && <Library section={section} />}
            {tool === 'Diagnostics' && <Levels view="diagnostics" />}
            {tool === 'MIDI' && <Settings section="midi" />}
            {tool === 'Audio' && <Settings section="audio" />}
            {tool === 'Settings' && <Settings section={section} />}
            {tool === 'Guitars' && <Guitars />}
            {tool === 'Levels' && <Levels />}
          </Suspense>
        )}
        {children}
      </div>
    </section>
  );
}
