// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  ArrowRight,
  ArrowsClockwise,
  ArrowsSplit,
  CaretLeft,
  CaretRight,
  Info,
  Stack,
} from '@phosphor-icons/react';
import {
  type Ref,
  useContext,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';

import { Button } from '@oxidal/design-system/components/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@oxidal/design-system/components/select';
import { Loading } from '@oxidal/design-system/components/states';
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@oxidal/design-system/components/tabs';
import { Caption, Title } from '@oxidal/design-system/components/text';
import { useVerticalRig } from '@oxidal/design-system/lib/use-media';
import { useRemembered } from '@oxidal/design-system/lib/use-remembered';
import { BarSlotContext } from '@oxidal/design-system/patterns/dock-context';
import { PresetGearFilter } from '@oxidal/design-system/patterns/preset-gear-filter';
import { ArtworkMosaic } from '@oxidal/design-system/widgets/artwork-mosaic';
import {
  MidiPrograms,
  MidiProgramToggle,
  NewEmptyPresetButton,
  PresetNameButton,
  PresetSteps,
  PresetUnsaved,
} from '@oxidal/design-system/widgets/preset-steps';

import { AdjustmentDialog } from './AdjustmentDialog';
import { type AssetArtwork, publishRig, rigLibrary, setOrder } from './api';
import { CueLinkedMix } from './components/media/SongLinkControls';
import { allFactoryRecipes } from './factoryCatalog';
import type { FactoryRecipe } from './factoryRecipes';
import { requestTool } from './features/dock/toolNavigation';
import { LibrarySearch } from './features/library/LibrarySearch';
import { emptyPreset } from './features/library/newPreset';
import {
  builtName,
  complexityLabel,
  engineLabel,
  type LoadAdvisory,
  loadAdvisory,
  loadAdvisoryLine,
  sceneGuide,
  soundItems,
  soundSearchText,
} from './features/library/oxidal/oxidalSounds.model';
import {
  saveReadySound,
  unsavedReadySounds,
} from './features/library/oxidal/readySounds';
import {
  artworkPresetKey,
  cachedPresetPictures,
  matchesArtworkSource,
  presetGearOptions,
  usePresetArtwork,
} from './features/library/usePresetArtwork';
import { ReviewBuffer } from './features/rig/PresetBuffer';
import type { AudioPhase, RigPublish } from './generated/contract';
import { friendlyError } from './lib/friendlyError';
import { useSessionState } from './lib/sessionState';
import {
  choiceKey as key,
  choiceSource,
  choiceSummary,
  knownPresetChoices,
  loadPresetChoices,
  type PresetChoice as Choice,
} from './presetChoices';
import { PresetDetailsDialog } from './PresetDetails';
import { PresetManagement } from './PresetManagement';
import { detailsMatch } from './presetMetadata';
import { useResource } from './resourceContext';
import { requestScreen } from './screenNavigation';

type Source = Choice['origin'] | 'setlist';
/** Why a source is empty, and where its presets come from. */
const EMPTY: Record<Source, string> = {
  setlist: 'The set list is empty. Add presets to it from Library.',
  mine: 'Presets you save appear here.',
  oxidal_example: 'No Oxidal sounds are installed on this device.',
  tone3000: 'No TONE3000 presets yet. Find tones in Library → TONE3000.',
};
const SOURCES: [Source, string][] = [
  ['setlist', 'Set list'],
  ['mine', 'Mine'],
  ['oxidal_example', 'Oxidal sounds'],
  ['tone3000', 'TONE3000'],
];

/** One preset picker for every engine: the playing name opens a searchable list
 * of all presets, those with scenes first; a row plays it. Scenes are switched
 * by the pads under it, never from this list.
 * The active editor handles unsaved edits before accepting a recall.
 * @see docs/audio.md
 */
export function RigPresetSelector({
  current: playing,
  phase,
  disabled,
  onSelect,
  heading = false,
  pads = false,
  all = false,
  focus = false,
  requestEmptyPreset,
}: {
  phase?: AudioPhase;
  heading?: boolean;
  pads?: boolean;
  /** With pads: every preset on one scrolling page, with the steps first. */
  all?: boolean;
  /** The playing preset: its list key ('' for a draft), name and edit state. */
  current: {
    key: string;
    name: string | null | undefined;
    modified: boolean;
    /** Only the scene differs, so opening another preset loses nothing. */
    sceneOnly?: boolean;
    reason?: string;
    /** For an unsaved working copy, the list key of the preset it was made
     * from, so ‹ › keep stepping from that preset's place. */
    listedKey?: string;
    /** Changes when the list may have changed, such as after a save. */
    refresh?: unknown;
  };
  disabled: boolean;
  focus?: boolean;
  requestEmptyPreset?: Ref<() => void>;
  onSelect: (choice: Choice, discardEdits?: boolean) => void;
}) {
  // In the floating capsule the heading is compact: name and ‹ › at the
  // capsule's height; the rest of the picker goes in the opened capsule.
  const slots = useContext(BarSlotContext);
  const phone = useVerticalRig();
  const inCapsule = heading && !!slots?.capsule;
  const [bank, setBank] = useState<number | null>(null);
  // Back from Gig Mode or the Library, the list is still known: the name and
  // the arrows stay while it is read again. A copy saved since then is not in
  // it, so its name waits for the new list.
  const [items, setItems] = useState<Choice[]>(() => {
    const known = knownPresetChoices();
    return known.some((item) => key(item) === playing.key) ? known : [];
  });
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(!items.length);
  const [open, setOpen] = useState(false);
  const [confirmEmpty, setConfirmEmpty] = useState(false);
  const [creatingEmpty, setCreatingEmpty] = useState(false);
  const [emptyError, setEmptyError] = useState('');
  const emptyRequest = useRef<RigPublish | null>(null);
  // The Library's own search text for each Oxidal sound, by its saved name,
  // so the same words find the same sounds here and in the Library.
  const frames = useResource()?.frames;
  type Destination = { choice: Choice } | { recipe: FactoryRecipe };
  const [review, setReview] = useState<{
    name: string;
    advice: LoadAdvisory;
    destination: Destination;
  } | null>(null);
  /** Sounds the player chose to play anyway, with the buffer they heard. */
  const [allowed, setAllowed] = useRemembered<string[]>(
    'oxidal.capture-load-allowed',
    [],
  );
  const loadKey = (name: string, advice: LoadAdvisory) =>
    `${name}:${advice.frames}`;
  function play(destination: Destination) {
    if ('choice' in destination) onSelect(destination.choice);
    else void saveAndChoose(destination.recipe);
  }
  const sounds = useMemo(() => soundItems(allFactoryRecipes, [], []), []);
  function preflight(destination: Destination) {
    const name =
      'choice' in destination
        ? destination.choice.name
        : builtName(destination.recipe);
    const item = sounds.find((item) => builtName(item.recipe!) === name);
    const advice =
      item && frames && !pads ? loadAdvisory(item, { frames }) : null;
    // Asked once: a question between songs is worse than the risk.
    if (!advice || allowed.includes(loadKey(name, advice))) {
      play(destination);
      return;
    }
    setOpen(false);
    setRecipePreview(null);
    setReview({ name, advice, destination });
  }
  const soundText = useMemo(
    () =>
      new Map(
        sounds.map((item) => [builtName(item.recipe!), soundSearchText(item)]),
      ),
    [sounds],
  );
  const nativeChoices = useMemo(
    () => items.filter((item) => item.kind === 'tone3000'),
    [items],
  );
  const artwork = usePresetArtwork(nativeChoices, open && !pads);
  const [showPrograms, setShowPrograms] = useRemembered(
    'oxidal.show-preset-pc',
    false,
  );
  const [programs, setPrograms] = useState<Map<string, number[]>>();
  useEffect(() => {
    if (!open || !showPrograms) return;
    let active = true;
    void setOrder().then(
      (order) => {
        const byPreset = new Map<string, number[]>();
        order.entries.forEach(({ entry }, index) => {
          const { kind, id } = entry.preset;
          const idKey =
            kind === 'rig'
              ? 'scenes:' + id
              : (kind === 'owned' ? 'copy:' : 'original:') + id;
          const positions = byPreset.get(idKey) ?? [];
          positions.push(index);
          byPreset.set(idKey, positions);
        });
        if (active) setPrograms(byPreset);
      },
      () => {
        if (active) setPrograms(undefined);
      },
    );
    return () => {
      active = false;
    };
  }, [open, showPrograms, playing.refresh]);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [gear, setGear] = useState('');
  const [presetType, setPresetType] = useState('all');
  const [preview, setPreview] = useState<Choice | null>(null);
  const [recipePreview, setRecipePreview] = useState<FactoryRecipe | null>(
    null,
  );
  const searchInput = useRef<HTMLInputElement>(null);
  /** Oxidal sounds ready on this unit but not saved yet: saved when chosen. */
  const [unsaved, setUnsaved] = useState<FactoryRecipe[]>([]);
  const [saving, setSaving] = useState<string | null>(null);
  const [saveError, setSaveError] = useState('');
  useEffect(() => {
    if (pads || !open) return;
    let active = true;
    void unsavedReadySounds().then(
      (found) => {
        if (active) setUnsaved(found);
      },
      () => {},
    );
    return () => {
      active = false;
    };
  }, [pads, open, refresh]);
  // The playing row is scrolled into view once each time the list opens;
  // the rig view redraws constantly, and scrolling on every redraw would
  // pull the list back while the player scrolls it.
  const revealed = useRef(false);
  useEffect(() => {
    if (!open) revealed.current = false;
  }, [open]);
  // The chooser's source tab, kept for this browser tab (7.27).
  const [source, setSource] = useSessionState<Source | null>(
    'preset-chooser-source',
    null,
  );
  // A preset the list does not have yet, such as a new version. Switching
  // between listed presets never reads the whole list again.
  const unlisted =
    playing.key &&
    items.length > 0 &&
    !items.some((item) => key(item) === playing.key)
      ? playing.key
      : null;
  useEffect(() => {
    let active = true;
    void loadPresetChoices()
      .then((loaded) => {
        if (!active) return;
        setItems(loaded.items);
        setError(loaded.error);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [refresh, playing.refresh, unlisted, open]);
  const [lastRunning, setLastRunning] = useState<{
    key: string;
    name?: string | null;
  } | null>(null);
  if (
    phase === 'running' &&
    (lastRunning?.key !== playing.key || lastRunning.name !== playing.name)
  ) {
    setLastRunning({ key: playing.key, name: playing.name });
  }
  const preparing = phase === 'starting';
  const unconfirmed = preparing || phase === 'failed';
  const displayed = unconfirmed && lastRunning ? lastRunning : playing;
  const selected = displayed.key;
  const sounding = phase === undefined || phase === 'running';
  /** The Library set list, in its order. */
  const setList = items.filter((item) => item.inSetList);
  const inSource = (item: Choice, source: Source) =>
    source === 'setlist' ? !!item.inSetList : item.origin === source;
  // Pads step through the set list; with none yet, through Mine.
  const pickerItems = pads
    ? setList.length
      ? setList
      : items.filter((item) => item.origin === 'mine')
    : items;
  const playingIndex = pickerItems.findIndex((p) => key(p) === selected);
  // An edit's working copy is not in the list; step from its source.
  const index =
    playingIndex >= 0 || !playing.listedKey
      ? playingIndex
      : pickerItems.findIndex((p) => key(p) === playing.listedKey);
  const active = items.find((item) => key(item) === selected);
  const backingPreset =
    active?.kind === 'scenes'
      ? { kind: 'rig' as const, id: active.revision }
      : active?.owned
        ? { kind: 'owned' as const, id: active.id }
        : null;
  const size = all ? Math.max(pickerItems.length, 8) : 8;
  const currentBank = Math.min(
    Math.max(0, Math.ceil(pickerItems.length / size) - 1),
    bank ?? Math.max(0, Math.floor(index / size)),
  );
  function choose(item: Choice | undefined) {
    if (item && !disabled && !loading) preflight({ choice: item });
  }
  async function createEmpty(discardEdits = false) {
    if (disabled || creatingEmpty || saving) return;
    if (playing.modified && !playing.sceneOnly && !discardEdits) {
      setOpen(true);
      setConfirmEmpty(true);
      return;
    }
    setCreatingEmpty(true);
    setEmptyError('');
    try {
      if (!emptyRequest.current) {
        const { native_profile: profile } = await rigLibrary();
        if (!profile) throw new Error('Set up audio before creating a preset.');
        emptyRequest.current = emptyPreset('Empty preset', profile);
      }
      const created = await publishRig(emptyRequest.current);
      emptyRequest.current = null;
      setConfirmEmpty(false);
      setOpen(false);
      onSelect(
        {
          kind: 'scenes',
          revision: created.revision,
          name: created.manifest.name,
          scenes: [],
          topology: 'serial',
          nativeInstances: 0,
          lv2Instances: 0,
          origin: 'mine',
        },
        discardEdits,
      );
      setRefresh((value) => value + 1);
    } catch (cause) {
      setOpen(true);
      setEmptyError(friendlyError(cause, 'create an empty preset'));
    } finally {
      setCreatingEmpty(false);
    }
  }
  useImperativeHandle(requestEmptyPreset, () => () => void createEmpty());
  /** Save a ready Oxidal sound, then play it like any saved preset. */
  async function saveAndChoose(recipe: FactoryRecipe) {
    if (disabled || saving) return;
    setSaving(recipe.id);
    setSaveError('');
    try {
      const revision = await saveReadySound(recipe);
      setOpen(false);
      setRecipePreview(null);
      onSelect({
        kind: 'scenes',
        revision,
        name: builtName(recipe),
        scenes: recipe.scenes.map((scene) => scene.name),
        topology: recipe.topology === 'serial' ? 'serial' : 'scenes',
        nativeInstances: 0,
        lv2Instances: 0,
        origin: 'oxidal_example',
      });
      setRefresh((v) => v + 1);
    } catch (cause) {
      setSaveError(friendlyError(cause, `save ${recipe.name}`));
    } finally {
      setSaving(null);
    }
  }
  if (pads) {
    const previous = index > 0 ? pickerItems[index - 1] : undefined;
    const next = pickerItems[index + 1];
    const steps = (
      <div className="grid min-w-0 grid-cols-2 gap-2">
        <Button
          variant="outline"
          className="grid h-auto min-h-14 min-w-0 justify-start gap-0.5 text-left whitespace-normal [&>span]:text-xs [&>strong]:line-clamp-2"
          type="button"
          aria-label={
            previous ? `Previous preset: ${previous.name}` : 'Previous preset'
          }
          disabled={disabled || loading || !previous}
          onClick={() => choose(previous)}
        >
          <span>‹ Previous</span>
          <strong>{previous?.name ?? '—'}</strong>
        </Button>
        <Button
          variant="outline"
          className="grid h-auto min-h-14 min-w-0 justify-start gap-0.5 text-left whitespace-normal [&>span]:text-xs [&>strong]:line-clamp-2"
          type="button"
          aria-label={next ? `Next preset: ${next.name}` : 'Next preset'}
          disabled={disabled || loading || !next}
          onClick={() => choose(next)}
        >
          <span>Next ›</span>
          <strong>{next?.name ?? '—'}</strong>
        </Button>
      </div>
    );
    return (
      <div className="grid min-w-0 gap-3" aria-label="Preset pads">
        <h3 className="m-0 flex flex-wrap items-baseline justify-between gap-2 font-semibold [&>span]:font-mono [&>span]:text-xs [&>span]:font-medium">
          Presets
          <span>
            {pickerItems.length
              ? `${currentBank * size + 1}–${Math.min(pickerItems.length, currentBank * size + size)} of ${pickerItems.length}`
              : ''}
          </span>
        </h3>
        {all && steps}
        {backingPreset && active?.inSetList && (
          <CueLinkedMix
            preset={backingPreset}
            scope="set_list"
            disabled={disabled}
          />
        )}
        <div className="grid min-w-0 grid-cols-2 gap-2 md:grid-cols-4">
          {pickerItems
            .slice(currentBank * size, currentBank * size + size)
            .map((item, offset) => {
              const playingPad = sounding && key(item) === selected;
              const upcoming = !!next && key(item) === key(next);
              return (
                <Button
                  type="button"
                  key={key(item)}
                  variant={playingPad ? 'default' : 'outline'}
                  className="h-auto min-h-20 min-w-0 items-start justify-start gap-2 text-left whitespace-normal aria-pressed:disabled:opacity-100 data-[next]:border-dashed"
                  data-next={upcoming || undefined}
                  aria-pressed={playingPad}
                  disabled={disabled || loading || playingPad}
                  onClick={() => choose(item)}
                >
                  <span className="shrink-0 font-mono text-xs tabular-nums opacity-75">
                    {currentBank * size + offset + 1}
                  </span>
                  <span className="grid min-w-0 gap-1 break-words">
                    <strong data-slot="preset-pad-name">{item.name}</strong>
                    <span className="text-xs font-normal opacity-80">
                      {playingPad
                        ? 'Playing'
                        : upcoming
                          ? 'Next'
                          : choiceSummary(item)}
                    </span>
                  </span>
                </Button>
              );
            })}
        </div>
        {pickerItems.length > size && (
          <div className="flex items-center justify-center gap-3 font-mono text-sm tabular-nums">
            <Button
              variant="outline"
              size="icon"
              type="button"
              aria-label="Previous bank"
              disabled={currentBank === 0 || disabled}
              onClick={() => setBank(currentBank - 1)}
            >
              <CaretLeft aria-hidden="true" />
            </Button>
            <span>
              {currentBank + 1} / {Math.ceil(pickerItems.length / size)}
            </span>
            <Button
              variant="outline"
              size="icon"
              type="button"
              aria-label="Next bank"
              disabled={
                (currentBank + 1) * size >= pickerItems.length || disabled
              }
              onClick={() => setBank(currentBank + 1)}
            >
              <CaretRight aria-hidden="true" />
            </Button>
          </div>
        )}
        {!all && steps}
        {loading && <Loading label="Loading presets…" />}
        {error && (
          <div role="status">
            {error}
            <Button
              variant="ghost"
              onClick={() => {
                setLoading(true);
                setRefresh((v) => v + 1);
              }}
            >
              Retry presets
            </Button>
          </div>
        )}
        {!loading && !error && !pickerItems.length && (
          <p>No presets in the set list or Mine yet. Add one from Library.</p>
        )}
        <Caption>
          Changing presets can briefly interrupt audio. Scenes switch within the
          loaded rig.
        </Caption>
      </div>
    );
  }
  const current = pickerItems[index];
  // A saved copy can still have its source name inside the bundle.
  // Wait for the first catalogue lookup before labelling it in Focus.
  const resolvingName =
    focus &&
    loading &&
    !items.length &&
    !playing.modified &&
    !unconfirmed &&
    displayed.key.startsWith('scenes:');
  const name = resolvingName
    ? 'Loading presets…'
    : (current?.name ??
      displayed.name ??
      (loading ? 'Loading presets…' : 'Unsaved preset'));
  /** Set-list number (1-based) of a preset, or 0 when it is not in the set list. */
  const number = (item: Choice | undefined) =>
    item ? setList.findIndex((p) => key(p) === key(item)) + 1 : 0;
  const playingNumber = number(current);
  const found = query.trim().toLowerCase();
  const shownSource: Source =
    source ??
    (current?.inSetList
      ? 'setlist'
      : (current?.origin ?? (setList.length ? 'setlist' : 'mine')));
  const sourcesOf = (item: Choice) =>
    item.kind === 'tone3000' ? (artwork[artworkPresetKey(item)] ?? []) : [];
  const filterGear =
    presetType === 'tone3000' ||
    (presetType === 'all' && (shownSource === 'tone3000' || !!found));
  const gearOptions = filterGear
    ? presetGearOptions(nativeChoices.map(sourcesOf))
    : [];
  const activeGear = gearOptions.some(({ value }) => value === gear)
    ? gear
    : '';
  const categories = [
    ...new Set([
      ...items.flatMap((item) => item.details?.categories ?? []),
      ...items.flatMap((item) => item.details?.metadata?.genres ?? []),
      ...unsaved.flatMap((recipe) => recipe.genres),
    ]),
  ].sort((a, b) => a.localeCompare(b));
  const filteredItems = items.filter(
    (item) =>
      (detailsMatch(item.name, item.details, found) ||
        !!soundText.get(item.name)?.includes(found) ||
        matchesArtworkSource(sourcesOf(item), found) ||
        (item.details?.metadata?.genres ?? []).some((genre) =>
          genre.toLowerCase().includes(found),
        )) &&
      (!category ||
        [
          ...(item.details?.categories ?? []),
          ...(item.details?.metadata?.genres ?? []),
        ].includes(category)) &&
      (presetType === 'all' || item.kind === presetType) &&
      (!activeGear || sourcesOf(item).some((item) => item.gear === activeGear)),
  );
  const unsavedShown =
    (found || shownSource === 'oxidal_example') &&
    presetType !== 'tone3000' &&
    !activeGear
      ? unsaved.filter(
          (r) =>
            (soundText.get(builtName(r)) ?? r.name.toLowerCase()).includes(
              found,
            ) &&
            (!category || r.genres.some((genre) => genre === category)),
        )
      : [];
  // Include catalogue hits that are not ready to play. Let Library explain
  // which captures or packs the unit needs without changing the current rig.
  const availableNames = new Set([
    ...items.map((item) => item.name),
    ...unsaved.map(builtName),
  ]);
  const libraryMatches =
    found && !activeGear && presetType !== 'tone3000'
      ? sounds.flatMap(({ recipe }) =>
          recipe &&
          !availableNames.has(builtName(recipe)) &&
          !availableNames.has(recipe.name) &&
          (!category || recipe.genres.some((genre) => genre === category)) &&
          soundText.get(builtName(recipe))?.includes(found)
            ? [recipe]
            : [],
        )
      : [];
  // A search lists presets named with the words before those that only
  // mention them in their details, keeping the catalogue order otherwise.
  const shown = found
    ? [...filteredItems].sort(
        (a, b) =>
          Number(!a.name.toLowerCase().includes(found)) -
          Number(!b.name.toLowerCase().includes(found)),
      )
    : shownSource === 'setlist'
      ? filteredItems.filter((item) => item.inSetList)
      : filteredItems.filter((item) => inSource(item, shownSource));
  // Step in set-list order for members, or within the playing preset's source.
  // A playing preset the list does not know (a draft, or one still being
  // saved) steps through the set list rather than jumping into Mine.
  const neighbours =
    current?.inSetList || (!current && setList.length)
      ? setList
      : items.filter((item) => item.origin === (current?.origin ?? 'mine'));
  const cursor = neighbours.findIndex(
    (item) => key(item) === (current ? key(current) : selected),
  );
  const previous = cursor > 0 ? neighbours[cursor - 1] : undefined;
  const next = neighbours[cursor + 1];
  const entryOf = (item: Choice) => ({
    kind:
      item.kind === 'scenes'
        ? ('rig' as const)
        : item.owned
          ? ('owned' as const)
          : ('original' as const),
    id: item.kind === 'scenes' ? item.revision : item.id,
    name: item.name,
  });
  const nameButton = (
    <PresetNameButton
      name={name}
      label={
        unconfirmed
          ? lastRunning
            ? 'Last playing preset'
            : preparing
              ? 'Preparing preset'
              : 'Unavailable preset'
          : phase === 'stopped'
            ? 'Choose preset to play'
            : undefined
      }
      className={
        inCapsule
          ? 'inline-flex min-h-control-xs max-w-[20rem] min-w-0 items-center gap-1.5 rounded-lg px-1.5 font-serif text-lg font-semibold hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50 max-md:text-base [@media(pointer:coarse)]:min-h-touch'
          : heading
            ? 'inline-flex min-h-control max-w-full items-center gap-2 [@media(pointer:coarse)]:min-h-touch'
            : 'inline-flex min-h-control min-w-0 items-center gap-2 border-b border-foreground text-left focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50 min-[760px]:border-0 [&_svg]:size-5 [@media(pointer:coarse)]:min-h-touch'
      }
      disabled={disabled || preparing || (loading && !items.length)}
      onOpen={() => {
        // Focus opens the Library beside the rig: every source, search and
        // filter, compact and as it was left. Classic keeps the quick list.
        if (focus) {
          requestTool('library');
          return;
        }
        setQuery('');
        setOpen(true);
      }}
    >
      {heading ? (
        <span className="truncate">
          {/* A phone's capsule keeps the room for the sound's own name. */}
          {inCapsule && name.startsWith('Oxidal · ') ? (
            <>
              <span data-preset-prefix="" className="max-sm:hidden">
                Oxidal ·{' '}
              </span>
              {name.slice('Oxidal · '.length)}
            </>
          ) : (
            name
          )}
        </span>
      ) : (
        <>
          {playingNumber > 0 && (
            <span className="min-w-[2ch] shrink-0 text-center font-mono text-sm tabular-nums">
              {playingNumber}
            </span>
          )}{' '}
          <span className="grid min-w-0 flex-1">
            <span className="flex min-w-0 items-baseline gap-2 font-display text-xl font-semibold">
              <span className="truncate">{name}</span>{' '}
              {playing.modified && (
                <span className="inline-flex items-center gap-1 text-sm font-medium text-brand">
                  <span
                    className="size-2 rounded-full bg-brand"
                    aria-hidden="true"
                    title="This playing sound has unsaved edits"
                  />
                  edited
                </span>
              )}
            </span>{' '}
            <span className="truncate text-sm text-muted-foreground">
              {unconfirmed
                ? preparing
                  ? 'Preparing sound…'
                  : 'Audio failed'
                : current
                  ? choiceSummary(current)
                  : selected
                    ? phase === 'stopped'
                      ? 'Remembered preset'
                      : 'Device preset'
                    : 'Not saved yet'}
              {playingNumber > 0
                ? ` · Set list ${playingNumber} of ${setList.length}`
                : current
                  ? ` · ${choiceSource(current)}`
                  : ''}
            </span>
          </span>
        </>
      )}
    </PresetNameButton>
  );
  // The picker and the details open the same way from the capsule and the page.
  const dialogs = (
    <>
      {review && (
        <AdjustmentDialog title={review.name} onCancel={() => setReview(null)}>
          <div className="grid gap-3">
            <p>{loadAdvisoryLine(review.advice)}</p>
            <ReviewBuffer
              name={review.name}
              advice={review.advice}
              close={() => setReview(null)}
            />
            <Button
              disabled={disabled || loading || !!saving}
              onClick={() => {
                setReview(null);
                setAllowed([
                  ...allowed.slice(-49),
                  loadKey(review.name, review.advice),
                ]);
                play(review.destination);
              }}
            >
              Play anyway
            </Button>
            <Button variant="ghost" onClick={() => setReview(null)}>
              Cancel
            </Button>
          </div>
        </AdjustmentDialog>
      )}
      {preview && (
        <PresetDetailsDialog
          entry={entryOf(preview)}
          onCancel={() => setPreview(null)}
        >
          {current && key(preview) === key(current) && (
            <PresetManagement
              entry={entryOf(current)}
              disabled={disabled}
              label="Manage preset"
              onChanged={() => setRefresh((v) => v + 1)}
            />
          )}
        </PresetDetailsDialog>
      )}
      {recipePreview && (
        <RecipeDetailsDialog
          recipe={recipePreview}
          disabled={disabled || !!saving}
          saving={saving === recipePreview.id}
          onCancel={() => setRecipePreview(null)}
          onPlay={() => preflight({ recipe: recipePreview })}
        />
      )}
      {confirmEmpty && (
        <AdjustmentDialog
          title="Discard edits and play an empty preset?"
          description="Starting an empty preset discards your unsaved edits and switches the playing rig."
          onCancel={() => {
            if (creatingEmpty) return;
            setConfirmEmpty(false);
            setEmptyError('');
          }}
        >
          {emptyError && <p role="alert">{emptyError}</p>}
          <div className="flex flex-wrap gap-3">
            <Button
              variant="outline"
              disabled={creatingEmpty}
              onClick={() => {
                setConfirmEmpty(false);
                setEmptyError('');
              }}
            >
              Back
            </Button>
            <Button
              loading={creatingEmpty}
              disabled={disabled}
              onClick={() => void createEmpty(true)}
            >
              Discard and play
            </Button>
          </div>
        </AdjustmentDialog>
      )}
      {open && !confirmEmpty && !preview && !recipePreview && (
        <AdjustmentDialog
          title="Choose a preset"
          className="focus-preset-picker sm:max-w-2xl [&_[data-slot=dialog-body]]:grid-cols-1"
          onCancel={() => {
            if (creatingEmpty) return;
            setEmptyError('');
            setOpen(false);
          }}
          initialFocus={() => searchInput.current}
        >
          <div className="flex flex-wrap items-center gap-3 [&>div]:min-w-[min(12rem,100%)] [&>div]:flex-1">
            <LibrarySearch
              label="Find a preset"
              clearLabel="Clear preset search"
              placeholder="Find a preset or sound…"
              value={query}
              onChange={setQuery}
              inputRef={searchInput}
            />
            {focus && (
              <NewEmptyPresetButton
                disabled={disabled || !!saving}
                loading={creatingEmpty}
                onClick={() => void createEmpty()}
              />
            )}
          </div>
          {emptyError && <p role="alert">{emptyError}</p>}

          <div className="flex flex-wrap gap-2">
            <Select value={presetType} onValueChange={setPresetType}>
              <SelectTrigger
                aria-label="Preset type"
                size="sm"
                className="w-auto"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All types</SelectItem>
                <SelectItem value="scenes">Oxidal rigs</SelectItem>
                <SelectItem value="tone3000">TONE3000 chains</SelectItem>
              </SelectContent>
            </Select>
            {categories.length > 0 && (
              <Select
                value={category || '__all__'}
                onValueChange={(value) =>
                  setCategory(value === '__all__' ? '' : value)
                }
              >
                <SelectTrigger
                  aria-label="Category or genre"
                  size="sm"
                  className="w-auto"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__all__">
                    All categories and genres
                  </SelectItem>
                  {categories.map((value) => (
                    <SelectItem key={value} value={value}>
                      {value}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            <PresetGearFilter
              options={gearOptions}
              value={activeGear}
              onChange={setGear}
            />
          </div>

          <MidiProgramToggle shown={showPrograms} onChange={setShowPrograms} />
          <Tabs
            value={shownSource}
            onValueChange={(id) => {
              setSource(id as Source);
              if (
                (id === 'oxidal_example' && presetType === 'tone3000') ||
                (id === 'tone3000' && presetType === 'scenes')
              ) {
                setPresetType('all');
                setGear('');
              }
            }}
          >
            {/* A search covers every source, so the tabs step aside; they
                keep their place so the chooser does not jump. */}
            {
              <TabsList
                aria-label="Preset source"
                aria-hidden={found ? true : undefined}
                className={`max-sm:grid max-sm:grid-cols-2 max-sm:[mask-image:none] max-sm:px-0 max-sm:[&>button]:px-1 ${found ? 'invisible' : ''}`}
              >
                {SOURCES.map(([origin, label]) => (
                  <TabsTrigger key={origin} value={origin}>
                    {label}{' '}
                    <span className="font-mono text-xs tabular-nums">
                      {items.filter((item) => inSource(item, origin)).length +
                        (origin === 'oxidal_example' ? unsaved.length : 0)}
                    </span>
                  </TabsTrigger>
                ))}
              </TabsList>
            }
            <TabsContent
              value={shownSource}
              {...(found
                ? {
                    role: 'region',
                    'aria-label': 'Matching presets',
                    'aria-labelledby': undefined,
                  }
                : {})}
            >
              {/* One height for every tab, so switching tabs never resizes the
                  chooser; the list scrolls inside it. */}
              <div className="h-[min(28rem,55dvh)] overflow-y-auto overscroll-contain">
                {!loading &&
                  !shown.length &&
                  !unsavedShown.length &&
                  !libraryMatches.length && (
                    <div className="grid justify-items-start gap-2 py-4">
                      <p role="status">
                        {found || category || activeGear || presetType !== 'all'
                          ? 'No presets match.'
                          : EMPTY[shownSource]}
                      </p>
                      {(found ||
                        category ||
                        activeGear ||
                        presetType !== 'all') && (
                        <Button
                          variant="outline"
                          onClick={() => {
                            setQuery('');
                            setCategory('');
                            setGear('');
                            setPresetType('all');
                          }}
                        >
                          Clear preset filters
                        </Button>
                      )}
                    </div>
                  )}
                <ul
                  className="grid min-w-0 list-none border-t border-border p-0"
                  aria-label={
                    found
                      ? 'Matching presets'
                      : (SOURCES.find(([o]) => o === shownSource)?.[1] ?? '')
                  }
                >
                  {shown.map((p) => {
                    const currentRow = key(p) === selected;
                    const playingRow = sounding && currentRow;
                    const n = number(p);
                    return (
                      <li
                        key={key(p)}
                        className="flex min-w-0 items-center gap-2 border-b border-border"
                      >
                        <span
                          className="min-w-[2ch] shrink-0 text-center font-mono text-sm tabular-nums"
                          aria-hidden="true"
                        >
                          {n || ''}
                        </span>
                        <PresetThumb choice={p} artwork={sourcesOf(p)} />
                        <Button
                          variant={playingRow ? 'default' : 'ghost'}
                          className="grid h-auto min-w-0 flex-1 grid-cols-[minmax(0,1fr)] justify-stretch justify-items-start gap-1 p-2 text-left whitespace-normal [&>span:first-child]:w-full [&>span:first-child]:break-words"
                          data-preset={key(p)}
                          aria-pressed={playingRow}
                          disabled={disabled || loading}
                          ref={(element) => {
                            if (currentRow && element && !revealed.current) {
                              revealed.current = true;
                              element.scrollIntoView({ block: 'center' });
                            }
                          }}
                          onClick={() => {
                            setOpen(false);
                            if (!playingRow) choose(p);
                          }}
                        >
                          <span>{p.name}</span>
                          {showPrograms && (
                            <MidiPrograms
                              positions={programs?.get(key(p)) ?? []}
                            />
                          )}
                          <span
                            className={
                              playingRow
                                ? 'text-xs font-medium'
                                : 'text-xs text-muted-foreground'
                            }
                          >
                            {playingRow ? 'Playing · ' : ''}
                            {choiceSummary(p)}
                            {found && ` · ${choiceSource(p)}`}
                          </span>
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="shrink-0"
                          aria-label={`Details: ${p.name}`}
                          title="Details"
                          onClick={() => setPreview(p)}
                        >
                          <Info aria-hidden="true" />
                        </Button>
                      </li>
                    );
                  })}
                  {unsavedShown.map((recipe) => (
                    <li
                      key={`unsaved:${recipe.id}`}
                      className="flex min-w-0 items-center gap-2 border-b border-border"
                    >
                      <span
                        className="min-w-[2ch] shrink-0 text-center font-mono text-sm tabular-nums"
                        aria-hidden="true"
                      />
                      <PresetThumb recipe={recipe} />
                      <Button
                        variant="ghost"
                        className="grid h-auto min-w-0 flex-1 grid-cols-[minmax(0,1fr)] justify-stretch justify-items-start gap-1 p-2 text-left whitespace-normal [&>span:first-child]:w-full [&>span:first-child]:break-words"
                        data-preset={`unsaved:${recipe.id}`}
                        disabled={disabled || loading || !!saving}
                        onClick={() => preflight({ recipe })}
                      >
                        <span>{builtName(recipe)}</span>
                        <span className="text-xs text-wrap text-muted-foreground">
                          {saving === recipe.id
                            ? 'Saving…'
                            : `${recipe.scenes.length} scenes · saved when chosen`}
                          {found && ' · Oxidal sounds'}
                        </span>
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="shrink-0"
                        aria-label={`Details: ${builtName(recipe)}`}
                        title="Details"
                        onClick={() => setRecipePreview(recipe)}
                      >
                        <Info aria-hidden="true" />
                      </Button>
                    </li>
                  ))}
                  {libraryMatches.map((recipe) => (
                    <li key={'library:' + recipe.id}>
                      <Button
                        variant="ghost"
                        className="grid h-auto w-full justify-start gap-1 p-2 text-left whitespace-normal"
                        onClick={() => {
                          setOpen(false);
                          requestScreen({
                            screen: 'oxidal',
                            query: recipe.name,
                          });
                        }}
                      >
                        <span>{builtName(recipe)}</span>
                        <span className="text-xs text-muted-foreground">
                          Check requirements in Library
                        </span>
                      </Button>
                    </li>
                  ))}
                </ul>
              </div>
            </TabsContent>
          </Tabs>
          {saveError && <p role="alert">{saveError}</p>}
          <Caption>
            Editing starts an unsaved Oxidal preset. Save to keep your changes.
          </Caption>
        </AdjustmentDialog>
      )}
    </>
  );
  if (inCapsule)
    return (
      <div className="flex min-w-0 items-center" aria-label="Preset navigation">
        {/* The page's heading is the playing preset, as before the capsule. */}
        <h2 className="sr-only">{name}</h2>
        {/* As C2 draws it: ‹ name ⌄ ›. Unsaved edits show on the chain bar
            (its change count and Edited/Saved); a screen reader still hears it. */}
        <PresetSteps
          size="xs"
          only="previous"
          previous={previous?.name}
          next={next?.name}
          disabled={disabled || loading || preparing}
          onStep={(direction) => choose(direction < 0 ? previous : next)}
        />
        {nameButton}
        {playing.modified &&
          (focus ? (
            <PresetUnsaved reason={playing.reason} />
          ) : (
            <span className="sr-only">Edited</span>
          ))}
        <PresetSteps
          size="xs"
          only="next"
          previous={previous?.name}
          next={next?.name}
          disabled={disabled || loading || preparing}
          onStep={(direction) => choose(direction < 0 ? previous : next)}
        />
        {error &&
          (() => {
            const retry = (
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label="Retry presets"
                title={error}
                onClick={() => {
                  setLoading(true);
                  setRefresh((v) => v + 1);
                }}
              >
                <ArrowsClockwise aria-hidden="true" />
              </Button>
            );
            // A phone's capsule keeps the room for the name: Retry waits in
            // the opened capsule's tray.
            return phone && slots?.extras
              ? createPortal(retry, slots.extras)
              : retry;
          })()}
        {backingPreset &&
          slots?.extras &&
          createPortal(
            <CueLinkedMix
              preset={backingPreset}
              scope="rig"
              disabled={disabled}
              compact
            />,
            slots.extras,
          )}
        {dialogs}
      </div>
    );
  return (
    <div
      className={
        heading
          ? 'flex min-w-0 flex-wrap items-center gap-2'
          : 'grid min-w-0 gap-1'
      }
      aria-label="Preset navigation"
    >
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-1">
        {heading ? (
          <Title size="md" className="truncate" aria-label={name}>
            {nameButton}
          </Title>
        ) : (
          nameButton
        )}
        <PresetSteps
          previous={previous?.name}
          next={next?.name}
          disabled={disabled || loading || preparing}
          onStep={(direction) => choose(direction < 0 ? previous : next)}
        />
      </div>
      {heading && playing.modified && (
        <span className="text-xs text-brand">Edited</span>
      )}
      {backingPreset && (
        <CueLinkedMix preset={backingPreset} scope="rig" disabled={disabled} />
      )}
      {error && (
        <div
          className="col-span-full flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground"
          role="status"
        >
          <span>{error}</span>
          <Button
            variant="ghost"
            onClick={() => {
              setLoading(true);
              setRefresh((v) => v + 1);
            }}
          >
            <ArrowsClockwise aria-hidden="true" /> Retry presets
          </Button>
        </div>
      )}
      {dialogs}
    </div>
  );
}

/**
 * A chooser row's picture: a TONE3000 preset's model pictures as a small
 * mosaic, or for a preset with scenes or paths a glyph of how it is built.
 */
function PresetThumb({
  choice,
  recipe,
  artwork = [],
}: {
  choice?: Choice;
  recipe?: FactoryRecipe;
  artwork?: AssetArtwork[];
}) {
  const art =
    choice?.kind === 'tone3000' ? cachedPresetPictures(choice, artwork) : [];
  const Glyph = recipe
    ? recipe.topology === 'serial'
      ? ArrowRight
      : recipe.topology === 'routed'
        ? ArrowsSplit
        : Stack
    : choice?.kind === 'scenes'
      ? choice.topology === 'scenes'
        ? Stack
        : choice.topology === 'parallel'
          ? ArrowsSplit
          : ArrowRight
      : null;
  return (
    <span
      data-slot="preset-thumb"
      aria-hidden={!art.length || undefined}
      className="relative grid size-11 shrink-0 place-items-center overflow-hidden rounded-md border border-border bg-card text-muted-foreground [&_svg]:size-5"
    >
      <ArtworkMosaic
        sources={art}
        fallback={
          Glyph ? (
            <Glyph />
          ) : (
            <span className="font-display text-lg font-semibold">
              {(choice?.name ?? (recipe ? builtName(recipe) : '')).slice(0, 1)}
            </span>
          )
        }
      />
    </span>
  );
}

/** Details for a ready Oxidal sound that has not been saved on this unit yet. */
function RecipeDetailsDialog({
  recipe,
  disabled,
  saving,
  onCancel,
  onPlay,
}: {
  recipe: FactoryRecipe;
  disabled: boolean;
  saving: boolean;
  onCancel: () => void;
  onPlay: () => void;
}) {
  return (
    <AdjustmentDialog title={builtName(recipe)} onCancel={onCancel}>
      <div className="grid min-w-0 gap-4 [overflow-wrap:anywhere]">
        <Caption>
          {recipe.genres.join(' · ')} · {engineLabel(recipe.engine)} ·{' '}
          {complexityLabel(recipe.complexity)}
        </Caption>
        <p>{recipe.description}</p>
        <Button disabled={disabled} onClick={onPlay}>
          {saving ? 'Saving…' : `Save and play ${recipe.name}`}
        </Button>
        {recipe.inspiration && <p>{recipe.inspiration}</p>}
        <section aria-label="How to play it">
          <h3 className="font-semibold">How to play it</h3>
          {recipe.performance && <p>{recipe.performance}</p>}
          <ol className="ml-5 list-decimal">
            {sceneGuide(recipe).map((scene) => (
              <li key={scene.name}>
                <strong>{scene.name}</strong>
                <span> · {scene.detail}</span>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </AdjustmentDialog>
  );
}
