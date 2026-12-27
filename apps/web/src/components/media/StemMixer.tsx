// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

/**
 * Mute, Solo, level and an optional WAV download for each stem. Used by
 * the stem editor and by the backing player while stems play live, where
 * every change is heard at once and can be saved to the mix.
 *
 * @see docs/media.md#stem-mix-recipes
 */
import {
  ArrowUUpLeft,
  ArrowUUpRight,
  DownloadSimple,
  Faders,
} from '@phosphor-icons/react';
import { useId, useRef, useState } from 'react';

import { Button } from '@oxidal/design-system/components/button';
import { Caption } from '@oxidal/design-system/components/text';
import { StemFaders } from '@oxidal/design-system/widgets/stem-faders';

import { type PlayerSnapshot, saveSongMix, songView } from '../../api';
import { deviceSentence } from '../../lib/friendlyError';
import {
  mixSourceOf,
  useProtect,
  useSessionMedia,
  useStemMixSender,
} from './sessionMedia';
import {
  applyQuickMix,
  audible,
  controls,
  formatGain,
  GAIN_MAX,
  GAIN_MIN,
  matchingQuickMix,
  quickMixes,
  type Recipe,
  ROLE_ORDER,
  roleLabel,
  sameRecipe,
  type StemControls,
  type StemRole,
  withControls,
} from './stemMix';

export function StemMixer({
  roles,
  recipe,
  disabled,
  slow,
  download,
  onChange,
  onCommit,
}: {
  roles: StemRole[];
  recipe: Recipe;
  disabled: boolean;
  /** E-paper: 1 dB step buttons instead of sliders. */
  slow: boolean;
  download?: (role: StemRole) => string;
  /** `dragging` is true while a slider moves; `onCommit` ends the drag. */
  onChange: (next: Recipe, dragging: boolean) => void;
  onCommit: () => void;
}) {
  if (!slow)
    return (
      <StemFaders
        roles={roles}
        stems={Object.fromEntries(
          roles.map((role) => {
            const { gain_tenths_db, muted, solo } = controls(recipe, role);
            return [role, { level: gain_tenths_db / 10, muted, solo }];
          }),
        )}
        heard={(role) => audible(recipe, roles, role)}
        min={GAIN_MIN / 10}
        max={GAIN_MAX / 10}
        disabled={disabled}
        extra={
          download &&
          ((role) => <DownloadStem role={role} href={download(role)} />)
        }
        onChange={(role, next) => {
          const gain = Math.round(next.level * 10);
          onChange(
            withControls(recipe, role, {
              gain_tenths_db: gain,
              muted: next.muted,
              solo: next.solo,
            }),
            gain !== controls(recipe, role).gain_tenths_db,
          );
        }}
        onCommit={onCommit}
      />
    );
  return (
    <ul className="grid min-w-0 gap-3" aria-label="Stem controls">
      {roles.map((role) => (
        <StemRow
          key={role}
          role={role}
          settings={controls(recipe, role)}
          heard={audible(recipe, roles, role)}
          disabled={disabled}
          download={download?.(role)}
          onChange={(next) => onChange(withControls(recipe, role, next), false)}
        />
      ))}
    </ul>
  );
}

function DownloadStem({ role, href }: { role: StemRole; href: string }) {
  const label = `Download ${roleLabel(role)} WAV`;
  return (
    <Button variant="ghost" size="icon" asChild>
      <a href={href} download aria-label={label} title={label}>
        <DownloadSimple aria-hidden="true" />
      </a>
    </Button>
  );
}

function StemRow({
  role,
  settings,
  heard,
  disabled,
  download,
  onChange,
}: {
  role: StemRole;
  settings: StemControls;
  heard: boolean;
  disabled: boolean;
  download?: string;
  onChange: (next: StemControls) => void;
}) {
  const label = roleLabel(role);
  const gain = settings.gain_tenths_db;
  const set = (next: Partial<StemControls>) =>
    onChange({ ...settings, ...next });
  const step = (delta: number) =>
    set({
      gain_tenths_db: Math.min(GAIN_MAX, Math.max(GAIN_MIN, gain + delta)),
    });
  return (
    <li
      className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2 border-t border-border py-2 first:border-0 data-[silent]:text-muted-foreground sm:grid-cols-[minmax(4.5rem,1fr)_auto_minmax(6rem,1fr)_auto]"
      data-silent={!heard || undefined}
      data-download={download ? '' : undefined}
    >
      <span className="min-w-0 text-sm font-semibold break-words">{label}</span>
      <div className="flex min-w-0 flex-wrap items-center gap-1">
        <Button
          variant="outline"
          size="icon"
          className="min-h-touch"
          aria-label={`Mute ${label}`}
          aria-pressed={settings.muted}
          title={`Mute ${label}`}
          disabled={disabled}
          onClick={() => set({ muted: !settings.muted })}
        >
          M
        </Button>
        <Button
          variant="outline"
          size="icon"
          className="min-h-touch"
          aria-label={`Solo ${label}`}
          aria-pressed={settings.solo}
          title={`Solo ${label}`}
          disabled={disabled}
          onClick={() => set({ solo: !settings.solo })}
        >
          S
        </Button>
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-1">
        <Button
          variant="outline"
          size="icon"
          aria-label={`Lower ${label}`}
          disabled={disabled || gain <= GAIN_MIN}
          onClick={() => step(-10)}
        >
          −
        </Button>
        <Button
          variant="outline"
          size="icon"
          aria-label={`Raise ${label}`}
          disabled={disabled || gain >= GAIN_MAX}
          onClick={() => step(10)}
        >
          +
        </Button>
      </div>
      <button
        type="button"
        className="inline-flex min-h-touch items-center justify-center rounded-md px-2 font-mono text-sm whitespace-nowrap tabular-nums focus-visible:outline-2 disabled:opacity-50"
        aria-label={`${label} ${formatGain(gain)}. Reset to 0 dB`}
        title="Reset to 0 dB"
        disabled={disabled || gain === 0}
        onClick={() => set({ gain_tenths_db: 0 })}
      >
        {formatGain(gain)}
      </button>
      {download && <DownloadStem role={role} href={download} />}
    </li>
  );
}

type LiveStems = NonNullable<PlayerSnapshot['stems']>;

/** The player's Stems section, shown while a mix or song plays as stems. */
export function LiveStemsPanel({ faders = false }: { faders?: boolean }) {
  const { player } = useSessionMedia();
  const live = player?.stems;
  const track = player?.track;
  if (!live || !track) return null;
  return (
    <LiveStemsBody
      key={`${track.id}:${live.split}`}
      live={live}
      trackId={track.id}
      faders={faders}
    />
  );
}

function LiveStemsBody({
  live,
  trackId,
  faders,
}: {
  live: LiveStems;
  trackId: string;
  /** Start with the faders open. */
  faders: boolean;
}) {
  const [open, setOpen] = useState(faders);
  const [past, setPast] = useState<Recipe[]>([]);
  const [future, setFuture] = useState<Recipe[]>([]);
  // One drag or key press is one Undo step, however many values it passes.
  const gesture = useRef<Recipe | null>(null);
  const latest = useRef(live.recipe);
  const { tracks, slow, refreshLibrary } = useSessionMedia();
  const protect = useProtect();
  const titleId = useId();
  const sendMix = useStemMixSender();
  const [recipe, setRecipe] = useState(live.recipe);
  const [baseline, setBaseline] = useState(live.recipe);
  const [seenRecipe, setSeenRecipe] = useState(live.recipe);
  if (!sameRecipe(seenRecipe, live.recipe)) {
    setSeenRecipe(live.recipe);
    setRecipe(live.recipe);
  }
  const [state, setState] = useState('');
  const [saving, setSaving] = useState(false);
  // The logical mix stays the same across saves, though its render changes.
  const [mixId] = useState(() => {
    const asset = tracks.find((track) => track.id === trackId);
    const details = asset?.provenance as { splitMix?: { mix?: string } } | null;
    return asset && mixSourceOf(asset) === live.source
      ? (details?.splitMix?.mix ?? null)
      : null;
  });
  const song = tracks.find((track) => track.id === live.source);
  const changed = !sameRecipe(recipe, baseline);

  const roles = ROLE_ORDER.filter((role) => live.roles.includes(role));
  // The ready-made mixes that leave out one part at most.
  const quicks = quickMixes(roles).filter(
    ({ name, keep }) =>
      keep.length >= roles.length - 1 && name !== 'No other parts',
  );
  const quick = matchingQuickMix(recipe, roles, quicks);

  function record(before: Recipe) {
    setPast((all) => [...all.slice(-99), before]);
    setFuture([]);
  }
  function change(next: Recipe) {
    latest.current = next;
    setRecipe(next);
    setState('');
    void sendMix({ split: live.split, expected: recipe, recipe: next });
  }

  function edit(next: Recipe, dragging = false) {
    if (dragging) gesture.current ??= recipe;
    else record(recipe);
    change(next);
  }
  function endDrag() {
    const before = gesture.current;
    gesture.current = null;
    if (before && !sameRecipe(before, latest.current)) record(before);
  }
  function undo() {
    const before = past.at(-1);
    if (!before) return;
    setPast(past.slice(0, -1));
    setFuture([recipe, ...future]);
    change(before);
  }
  function redo() {
    const next = future[0];
    if (!next) return;
    setFuture(future.slice(1));
    setPast([...past, recipe]);
    change(next);
  }

  async function save() {
    setSaving(true);
    setState('');
    try {
      const view = await songView(live.source);
      const mix = mixId ? view.mixes.find((item) => item.id === mixId) : null;
      const row = await saveSongMix(live.source, {
        title: mix?.title ?? `${song?.title ?? 'Song'} mix`.slice(0, 120),
        split: live.split,
        recipe,
        replace: mix ? { id: mix.id, revision: mix.revision } : null,
      });
      setBaseline(recipe);
      setState(`Saved to “${row.title}”.`);
      refreshLibrary();
    } catch (cause) {
      setState(deviceSentence(cause, 'save the mix'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section
      className="grid min-w-0 content-start gap-3"
      aria-labelledby={titleId}
    >
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 [&>h2]:m-0 [&>h3]:m-0 [&>h3]:text-base [&>h3]:font-semibold">
        <h3 id={titleId} className="flex items-center gap-2">
          <Faders aria-hidden="true" /> Stems
        </h3>
        <Caption as="span">Changes are heard as you make them</Caption>
      </div>
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <div
          className="flex min-w-0 flex-wrap gap-1"
          role="group"
          aria-label="Mix"
        >
          {quicks.map((mix) => (
            <Button
              key={mix.name}
              size="sm"
              variant={mix.name === quick?.name ? 'default' : 'secondary'}
              aria-pressed={mix.name === quick?.name}
              onClick={() => edit(applyQuickMix(recipe, roles, mix))}
            >
              {mix.name}
            </Button>
          ))}
        </div>
        <div className="flex gap-1">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Undo mix change"
            title="Undo"
            disabled={!past.length}
            onClick={undo}
          >
            <ArrowUUpLeft aria-hidden="true" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Redo mix change"
            title="Redo"
            disabled={!future.length}
            onClick={redo}
          >
            <ArrowUUpRight aria-hidden="true" />
          </Button>
          <Button
            variant={open ? 'secondary' : 'ghost'}
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            <Faders aria-hidden="true" />
            Faders
          </Button>
        </div>
      </div>
      {open && (
        <div onPointerCancel={endDrag}>
          <StemMixer
            roles={roles}
            recipe={recipe}
            disabled={false}
            slow={slow}
            onChange={edit}
            onCommit={endDrag}
          />
        </div>
      )}
      {(changed || state) && (
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="flex-1" role="status">
            {state || (changed ? 'Not saved' : '')}
          </span>
          <Button
            variant="outline"
            disabled={!changed || saving || protect}
            title={protect ? 'Turn Protect off to save' : undefined}
            onClick={() => void save()}
          >
            {saving ? 'Saving…' : mixId ? 'Save to this mix' : 'Save as a mix'}
          </Button>
        </div>
      )}
    </section>
  );
}
