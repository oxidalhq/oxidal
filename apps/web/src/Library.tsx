import { Plus, UploadSimple } from '@phosphor-icons/react';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';

import { Button } from '@oxidal/design-system/components/button';
import { useConfirm } from '@oxidal/design-system/components/confirm';
import {
  Segment,
  SegmentedControl,
} from '@oxidal/design-system/components/segmented';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@oxidal/design-system/components/select';
import { StateNotice } from '@oxidal/design-system/components/states';
import { Caption } from '@oxidal/design-system/components/text';
import { useRemembered } from '@oxidal/design-system/lib/use-remembered';
import { LIBRARY_SECTIONS } from '@oxidal/design-system/patterns/library-sections';
import {
  PresetCovers,
  type PresetSource,
  PresetSourceTabs,
} from '@oxidal/design-system/patterns/preset-covers';
import { PresetGearFilter } from '@oxidal/design-system/patterns/preset-gear-filter';
import { SettingNotice } from '@oxidal/design-system/patterns/settings-page';
import { Workspace } from '@oxidal/design-system/patterns/workspace';

import {
  type AudioState,
  importPreset,
  libraryCatalog,
  playbackState,
  type Preset,
  type PresetDetails,
  presetDetails,
  presetLibrary,
  publishRig,
  rigLibrary,
  rigNativeSources,
  type VersionSelection,
} from './api';
import { BackingTracks } from './components/media/BackingTracks';
import { DiReamps } from './components/media/DiReamps';
import { StemSongs } from './components/media/StemSongs';
import type { RowAction } from './components/RowMenu';
import { addToBank } from './features/library/addToBank';
import { BankSection } from './features/library/BankSection';
import { CreatedPreset } from './features/library/CreatedPreset';
import {
  missingModelAdvice,
  needsModelFiles,
} from './features/library/importFile';
import { LibrarySearch } from './features/library/LibrarySearch';
import { MineDialogs, type MineTarget } from './features/library/MineDialogs';
import { presetFromTone } from './features/library/newPreset';
import { NewPresetDialog } from './features/library/NewPresetDialog';
import { OfflineEditor } from './features/library/OfflineEditor';
import { OxidalSounds } from './features/library/oxidal';
import { PresetRow } from './features/library/PresetRow';
import { duplicatePreset } from './features/library/setList';
import { Songbook } from './features/library/Songbook';
import { Tone3000Browser } from './features/library/Tone3000Browser';
import {
  artworkPresetKey,
  cachedPresetPictures,
  matchesArtworkSource,
  presetGearOptions,
  usePresetArtwork,
} from './features/library/usePresetArtwork';
import { confirmLeavingEdits } from './features/rig/unsavedGuard';
import { GraphAuthor } from './GraphAuthor';
import { friendlyError } from './lib/friendlyError';
import { setReturnTarget } from './lib/sessionState';
import { useSessionState } from './lib/sessionState';
import { LibraryManagement } from './LibraryManagement';
import { requestMidiAssignments } from './midiNavigation';
import { ModelLibrary } from './ModelLibrary';
import { NativeEditor } from './NativeEditor';
import { playTone3000 } from './presetChoices';
import { PresetDetailsDialog } from './PresetDetails';
import { detailsKey, detailsMatch } from './presetMetadata';
import { blockKind } from './rigChain';
import {
  type PanelSelection,
  SavedRigs,
  type SetListControls,
} from './SavedRigs';
import {
  replaceWorkspaceLocation,
  useSectionLocation,
  useWorkspaceState,
  WORKSPACE_LOCATION_EVENT,
} from './workspaceMemory';

const sections = LIBRARY_SECTIONS.map(({ id }) => id);
type Section = (typeof sections)[number];
/** Links from before Sprint 12 keep working: they land on the new section. */
const legacySections: Record<string, Section> = {
  presets: 'mine',
  sounds: 'tones',
  discover: 'oxidal',
};
function legacySection(): Section | null {
  const [view = '', id = ''] = window.location.hash.slice(1).split('/');
  return view === 'library' ? (legacySections[id] ?? null) : null;
}
function migrateLegacyHash() {
  const next = legacySection();
  if (!next) return;
  const url = new URL(window.location.href);
  url.hash = `library/${next}`;
  replaceWorkspaceLocation(url);
}

/**
 * Library: two groups. Sounds holds Mine (rigs and your TONE3000 chains in one
 * list), Oxidal sounds, TONE3000, Gapless Bank, the Set list and Tones and IRs; Media holds
 * Backing tracks, Stems and DI and reamps. Each section has its own link
 * (`#library/tones`); earlier links (`presets`, `sounds`, `discover`) land on
 * the section that replaced them.
 * @see docs/presets/format.md
 */
export function Library({
  connected,
  onOpenRig,
  docked = false,
  playingRevision,
}: {
  docked?: boolean;
  playingRevision?: string | null;
  connected: boolean;
  onOpenRig: () => void;
}) {
  useState(migrateLegacyHash);
  const [section, setSection] = useSectionLocation<Section>(
    'library',
    sections,
    'mine',
    docked,
  );
  useEffect(() => {
    if (docked) return;
    const redirect = () => {
      const next = legacySection();
      if (next) setSection(next);
    };
    window.addEventListener(WORKSPACE_LOCATION_EVENT, redirect);
    return () => {
      window.removeEventListener(WORKSPACE_LOCATION_EVENT, redirect);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Over the rig the Library opens compact: one line per preset. The choice
  // is remembered; the full page keeps every detail.
  const [density, setDensity] = useRemembered<'compact' | 'full'>(
    'oxidal.library.density',
    'compact',
  );
  const compact = docked && density === 'compact';
  const [refresh, setRefresh] = useState(0);
  // Search survives a reload (this tab), so Mine opens as you left it.
  const [query, setQuery] = useSessionState('library-mine-query', '');
  const [toneQuery, setToneQuery] = useSessionState(
    'library-tone3000-query',
    '',
  );
  const [mineDialog, setMineDialog] = useState<MineTarget | null>(null);
  const [composer, setComposer] = useWorkspaceState<
    null | 'effects' | 'tone3000'
  >('library-composer', null);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<{
    revision: string;
    selection?: VersionSelection;
  } | null>(null);
  const [created, setCreated] = useState<{
    name: string;
    revision: string;
  } | null>(null);
  const [showArtwork, setShowArtwork] = useState(() => {
    try {
      return localStorage.getItem('oxidal-library-artwork') === 'true';
    } catch {
      return false;
    }
  });
  const [details, setDetails] = useState<Record<string, PresetDetails>>({});
  const [detailsError, setDetailsError] = useState('');
  const [savedCategory, setCategory] = useSessionState(
    'library-preset-category',
    '',
  );
  const toneSearch = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<{
    kind: 'original' | 'owned' | 'rig';
    id: string;
    name: string;
  } | null>(null);
  const categories = [
    ...new Set(Object.values(details).flatMap((d) => d.categories)),
  ].sort((a, b) => a.localeCompare(b));
  const category = categories.includes(savedCategory) ? savedCategory : '';
  const [presets, setPresets] = useState<Preset[]>([]);
  const presetFile = useRef<HTMLInputElement>(null);
  // TONE3000 opens on the browser; imported preset files have their own tab.
  const [toneTab, setToneTab] = useRemembered<'browse' | 'imported'>(
    'oxidal.library.tone3000.tab',
    'browse',
  );
  const [gear, setGear] = useSessionState('library-tone3000-gear', '');
  const [presetSource, setPresetSource] = useSessionState<PresetSource>(
    'library-tone3000-source',
    'all',
  );
  const imported = useMemo(
    () => presets.map(({ sha256: id }) => ({ id, owned: false })),
    [presets],
  );
  const originalArt = usePresetArtwork(
    imported,
    section === 'tone3000' && toneTab === 'imported',
  );
  const [busy, setBusy] = useState(true);
  const [importMessage, setImportMessage] = useState('');
  const [importError, setImportError] = useState('');
  const [error, setError] = useState('');
  const [copyMessage, setCopyMessage] = useState('');
  const [copiesError, setCopiesError] = useState('');
  const generation = useRef(0);
  const importing = useRef<AbortController | null>(null);
  const loading = useRef(false);
  const [playing, setPlaying] = useState<AudioState | null>(null);
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [owned, setOwned] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    let active = true;
    void presetDetails()
      .then((c) => {
        if (active) {
          setDetails(
            Object.fromEntries(
              c.entries.map((e) => [detailsKey(e.entry), e.details]),
            ),
          );
          setDetailsError('');
        }
      })
      .catch(() => {
        if (active) setDetailsError('Preset details could not be read.');
      });
    void playbackState()
      .then((s) => {
        if (active) setPlaying(s);
      })
      .catch(() => {});
    void libraryCatalog()
      .then((s) => {
        if (active) {
          setOwned(
            s.items
              .filter((p) => p.kind === 'owned' && !p.archived && !p.superseded)
              .map((p) => ({ id: p.id, name: p.name })),
          );
          setCopiesError('');
        }
      })
      .catch(() => {
        if (active) setCopiesError('Saved copies could not be read.');
      });
    return () => {
      active = false;
    };
  }, [refresh]);
  async function play(id: string, isOwned = false, openMidi = false) {
    if (loading.current) return;
    const original = !isOwned && presets.find((p) => p.sha256 === id);
    const name =
      (original && original.name) ||
      owned.find((p) => p.id === id)?.name ||
      'this preset';
    if (!(await confirmLeavingEdits(name))) return;
    if (original && needsModelFiles(original)) {
      setError(original.name + ' — ' + missingModelAdvice);
      return;
    }
    loading.current = true;
    setLoadingId(id);
    setError('');
    try {
      const next = await playTone3000(id, isOwned);
      setPlaying(next);
      if (openMidi) requestMidiAssignments();
      onOpenRig();
    } catch (cause) {
      setError(friendlyError(cause, 'play this preset'));
      void playbackState()
        .then(setPlaying)
        .catch(() => {});
    } finally {
      loading.current = false;
      setLoadingId(null);
    }
  }
  /** Duplicate a saved TONE3000 chain: "Name copy" in Mine, not in the set list. */
  async function duplicateOwned(id: string) {
    setError('');
    setCopyMessage('');
    try {
      const { copy } = await duplicatePreset({ kind: 'owned', id });
      setCopyMessage(`"${copy.name}" is in Mine. It is not in the set list.`);
      setRefresh((value) => value + 1);
    } catch (cause) {
      setError(friendlyError(cause, 'duplicate this preset'));
    }
  }
  const { ask, dialog } = useConfirm();
  async function bankTone(id: string, name: string, isOwned: boolean) {
    if (
      loading.current ||
      !(await ask({
        title: 'Create a rig for Gapless Bank?',
        body: `Save “${name}” as a new rig in Mine and add it to the bank. The original TONE3000 chain stays unchanged.`,
        confirm: 'Create and add',
      }))
    )
      return;
    loading.current = true;
    setLoadingId(id);
    setError('');
    setCopyMessage('');
    try {
      const [sources, library] = await Promise.all([
        rigNativeSources(),
        rigLibrary(),
      ]);
      const tone = sources.find(
        (t) =>
          t.source.kind === (isOwned ? 'owned' : 'original') &&
          'preset' in t.source &&
          t.source.preset === id,
      );
      if (!tone)
        throw new Error(
          'This chain cannot be prepared as a rig. Check that all model files are installed.',
        );
      if (needsModelFiles(tone.preset)) throw new Error(missingModelAdvice);
      const saved = await publishRig(
        presetFromTone(
          Array.from(name).slice(0, 80).join(''),
          tone,
          library.native_profile,
        ),
      );
      setRefresh((v) => v + 1);
      setCopyMessage(`“${saved.manifest.name}” is saved in Mine.`);
      await addToBank(saved.revision);
      setCopyMessage(
        `“${saved.manifest.name}” is saved in Mine and Gapless Bank.`,
      );
    } catch (cause) {
      setError(friendlyError(cause, 'create a rig for Gapless Bank'));
    } finally {
      loading.current = false;
      setLoadingId(null);
    }
  }
  /** The ⋯ menu of a TONE3000 row; the details panel offers the same. */
  function toneActions(
    id: string,
    name: string,
    isOwned: boolean,
    download: string,
    setList?: SetListControls,
  ): RowAction[] {
    const inSetList = setList?.isMember(id) ?? null;
    return [
      {
        label: 'MIDI',
        onSelect: () => void play(id, isOwned, true),
        disabled: !connected || loadingId !== null,
      },
      {
        label: 'Add to Gapless Bank…',
        onSelect: () => void bankTone(id, name, isOwned),
        disabled:
          !connected ||
          loadingId !== null ||
          (!isOwned &&
            presets.some((p) => p.sha256 === id && needsModelFiles(p))),
      },
      { label: 'Download', href: download, download: true },
      ...(isOwned
        ? [
            {
              label: 'Duplicate',
              onSelect: () => void duplicateOwned(id),
              disabled: !connected || loadingId !== null,
            },
          ]
        : []),
      ...(setList && inSetList !== null
        ? [
            inSetList
              ? {
                  label: 'Remove from set list',
                  onSelect: () => setList.toggle(id, name, false),
                  disabled: !connected || setList.disabled,
                }
              : {
                  label: 'Add to set list',
                  onSelect: () => setList.toggle(id, name, true),
                  disabled: !connected || setList.disabled,
                },
          ]
        : []),
      ...(!isOwned
        ? [
            {
              label: 'Delete…',
              onSelect: () =>
                setMineDialog({
                  action: 'delete',
                  kind: 'original',
                  id,
                  name,
                }),
              disabled: !connected || loadingId !== null,
            },
          ]
        : []),
      ...(isOwned
        ? [
            {
              label: 'Rename',
              onSelect: () =>
                setMineDialog({
                  action: 'rename',
                  kind: 'owned',
                  id,
                  name,
                }),
              disabled: !connected || loadingId !== null,
            },
            {
              label: 'Delete…',
              onSelect: () =>
                setMineDialog({
                  action: 'delete',
                  kind: 'owned',
                  id,
                  name,
                }),
              disabled: !connected || loadingId !== null,
            },
          ]
        : []),
    ];
  }
  function toneRow(
    id: string,
    name: string,
    isOwned: boolean,
    meta: string,
    download: string,
    setList?: SetListControls,
    favourite?: ReactNode,
    panel?: PanelSelection | null,
  ) {
    const active =
      playing?.phase === 'running' &&
      playing.configured?.preset_id === id &&
      playing.configured.owned === isOwned;
    const incomplete =
      !isOwned && presets.some((p) => p.sha256 === id && needsModelFiles(p));
    const inSetList = setList?.badge(id);
    // An imported original's own blocks: their gear and model names.
    const preset = { id, owned: isOwned };
    const art = originalArt[artworkPresetKey(preset)] ?? [];
    return (
      <PresetRow
        artwork={cachedPresetPictures(preset, art)[0]?.src}
        chain={art.map((block) => {
          const kind = blockKind(block.gear, block.title);
          return { kind: kind === 'other' ? 'lv2' : kind, label: block.title };
        })}
        key={`${isOwned ? 'owned' : 'original'}-${id}`}
        testId={isOwned ? undefined : `preset-${id}`}
        name={name}
        favourite={favourite}
        meta={incomplete ? missingModelAdvice : meta}
        badges={inSetList ? [inSetList] : []}
        playing={active}
        loading={loadingId === id}
        disabled={incomplete || !connected || loadingId !== null}
        onPlay={() => void play(id, isOwned)}
        selected={panel?.selected}
        hideMenu={!!panel}
        onDetails={
          panel
            ? panel.onSelect
            : () =>
                setPreview({ kind: isOwned ? 'owned' : 'original', id, name })
        }
        actions={toneActions(id, name, isOwned, download, setList)}
      />
    );
  }
  useEffect(() => {
    const lifecycle = generation;
    const request = ++lifecycle.current;
    void presetLibrary()
      .then((items) => {
        if (request !== lifecycle.current) return;
        setPresets(items);
      })
      .catch((cause: unknown) => {
        if (request === lifecycle.current)
          setError(friendlyError(cause, 'read the TONE3000 presets'));
      })
      .finally(() => {
        if (request === lifecycle.current) setBusy(false);
      });
    return () => {
      lifecycle.current++;
    };
  }, [refresh]);
  async function upload(file: File) {
    const request = ++generation.current;
    const controller = new AbortController();
    importing.current = controller;
    setBusy(true);
    setImportError('');
    setImportMessage('Importing…');
    try {
      const imported = await importPreset(file, controller.signal);
      const items = await presetLibrary();
      if (request !== generation.current) return;
      setPresets(items);
      setImportMessage(
        `Added ${imported.name} to TONE3000. The original file is kept unchanged.`,
      );
    } catch (cause) {
      if (request === generation.current) {
        // A device that already had the whole file may still finish (7.21).
        setImportError(
          controller.signal.aborted
            ? 'Import stopped. If the device had already received the whole file, the preset may still appear in TONE3000.'
            : friendlyError(cause, 'import the preset'),
        );
        if (controller.signal.aborted)
          void presetLibrary()
            .then((items) => {
              if (request === generation.current) setPresets(items);
            })
            .catch(() => {});
        setImportMessage('');
      }
    } finally {
      if (importing.current === controller) importing.current = null;
      if (request === generation.current) setBusy(false);
    }
  }
  const gearOptions = presetGearOptions(
    imported.map((preset) => originalArt[artworkPresetKey(preset)] ?? []),
  );
  const activeGear = gearOptions.some(({ value }) => value === gear)
    ? gear
    : '';
  const originalsShown = presets.filter((p) => {
    const sources =
      originalArt[artworkPresetKey({ id: p.sha256, owned: false })] ?? [];
    const matchesText = detailsMatch(
      p.name,
      details[`original:${p.sha256}`],
      toneQuery,
      category,
    );
    const matchesSource = matchesArtworkSource(sources, toneQuery);
    return (
      (presetSource === 'all' ||
        (presetSource === 'factory') === !!p.factory) &&
      (matchesText ||
        (matchesSource &&
          detailsMatch(
            p.name,
            details[`original:${p.sha256}`],
            '',
            category,
          ))) &&
      (!activeGear || sources.some((source) => source.gear === activeGear))
    );
  });
  if (composer)
    return (
      <section className="min-w-0" aria-label="Library">
        <Button variant="ghost" onClick={() => setComposer(null)}>
          ← Back to Library
        </Button>
        {composer === 'effects' ? (
          <GraphAuthor connected={connected} onOpenRig={onOpenRig} />
        ) : (
          <NativeEditor
            presets={presets}
            connected={connected}
            onSaved={(document) => {
              setComposer(null);
              setRefresh((value) => value + 1);
              setCreated({
                name: document.manifest.name,
                revision: document.revision,
              });
            }}
          />
        )}
      </section>
    );
  const categorySelect = categories.length > 0 && (
    <Select
      value={category || '__all__'}
      onValueChange={(value) => setCategory(value === '__all__' ? '' : value)}
    >
      <SelectTrigger aria-label="Category" size="sm" className="w-auto">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="__all__">All categories</SelectItem>
        {categories.map((c) => (
          <SelectItem key={c} value={c}>
            {c}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
  const viewToggle = (
    <SegmentedControl
      size="sm"
      value={showArtwork ? 'artwork' : 'list'}
      aria-label="Library view"
      onValueChange={(value) => {
        if (!value) return;
        setShowArtwork(value === 'artwork');
        try {
          localStorage.setItem(
            'oxidal-library-artwork',
            String(value === 'artwork'),
          );
        } catch {
          /* storage unavailable */
        }
      }}
    >
      <Segment value="list">List</Segment>
      <Segment value="artwork">Artwork</Segment>
    </SegmentedControl>
  );
  function search(
    value: string,
    set: (value: string) => void,
    placeholder: string,
    extra?: ReactNode,
  ) {
    return (
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-[1_1_12rem]">
          <LibrarySearch
            label="Search presets"
            clearLabel="Clear preset search"
            inputRef={toneSearch}
            placeholder={placeholder}
            value={value}
            onChange={set}
          />
        </div>
        {extra}
      </div>
    );
  }
  return (
    <section
      className="min-w-0"
      aria-label="Library"
      data-library-density={compact ? 'compact' : undefined}
    >
      {dialog}
      <Workspace
        label="Library"
        className="px-0"
        sections={LIBRARY_SECTIONS}
        current={section}
        pickerAction={
          docked && (
            <Button
              size="sm"
              variant="ghost"
              className="shrink-0"
              aria-pressed={!compact}
              onClick={() => setDensity(compact ? 'full' : 'compact')}
            >
              Show details
            </Button>
          )
        }
        onSelect={(id) => {
          if (sections.includes(id as Section)) setSection(id as Section);
        }}
      >
        {detailsError && (
          <StateNotice kind="error" title="Preset details unavailable">
            {detailsError}
          </StateNotice>
        )}
        {error && (
          <StateNotice kind="error" title="Something went wrong">
            {error}
          </StateNotice>
        )}
        {copyMessage && <p role="status">{copyMessage}</p>}
        {preview && (
          <PresetDetailsDialog
            entry={preview}
            file={(() => {
              const p =
                preview.kind === 'original'
                  ? presets.find((item) => item.sha256 === preview.id)
                  : undefined;
              return p
                ? { blocks: p.block_count, modelBytes: p.embedded_bytes }
                : undefined;
            })()}
            onEditVersion={(selection) => {
              setPreview(null);
              setEditing({ revision: selection.expected_content, selection });
            }}
            editable
            onChanged={() => setRefresh((v) => v + 1)}
            onCancel={() => setPreview(null)}
          />
        )}
        <MineDialogs
          target={mineDialog}
          onClose={() => setMineDialog(null)}
          onChanged={() => setRefresh((v) => v + 1)}
        />
        {section === 'mine' && (
          <div className={docked ? 'grid min-w-0 gap-4' : undefined}>
            {created && (
              <CreatedPreset
                key={created.revision}
                {...created}
                connected={connected}
                onOpenRig={() => {
                  setRefresh((v) => v + 1);
                  onOpenRig();
                }}
                onDismiss={() => setCreated(null)}
                onEdit={() => {
                  setEditing({ revision: created.revision });
                  setCreated(null);
                }}
              />
            )}
            {editing && (
              <OfflineEditor
                revision={editing.revision}
                selection={editing.selection}
                connected={connected}
                onCancel={() => setEditing(null)}
                onRefresh={() => {
                  setEditing(null);
                  setRefresh((v) => v + 1);
                }}
                onSaved={() => {
                  setEditing(null);
                  setRefresh((v) => v + 1);
                }}
              />
            )}
            {creating && (
              <NewPresetDialog
                connected={connected}
                onCancel={() => setCreating(false)}
                onAdvanced={(kind) => {
                  setCreating(false);
                  setComposer(kind);
                }}
                onPlayingCopied={(name) => {
                  setCreating(false);
                  setRefresh((v) => v + 1);
                  setCopyMessage(
                    `Created ${name} in Mine from the playing sound.`,
                  );
                }}
                onCreated={(created) => {
                  setCreating(false);
                  setRefresh((v) => v + 1);
                  setCreated({
                    name: created.manifest.name,
                    revision: created.revision,
                  });
                }}
              />
            )}
            <SavedRigs
              docked={docked}
              playingRevision={playingRevision}
              connected={connected}
              onOpenRig={onOpenRig}
              refresh={refresh}
              query={query}
              category={category}
              details={details}
              origin="mine"
              title=""
              onDetails={(id, name) => setPreview({ kind: 'rig', id, name })}
              onEdit={(revision) => setEditing({ revision })}
              onManage={(action, entry) => setMineDialog({ action, ...entry })}
              onQuery={setQuery}
              primary={
                <Button disabled={!connected} onClick={() => setCreating(true)}>
                  <Plus aria-hidden="true" /> New preset
                </Button>
              }
              toolbarEnd={categorySelect}
              owned={owned.map((p) => {
                const download = `/api/v1/presets/owned/${p.id}/download`;
                return {
                  ...p,
                  caption: 'TONE3000 chain',
                  actions: (setList) =>
                    toneActions(p.id, p.name, true, download, setList),
                  onDetails: () =>
                    setPreview({ kind: 'owned', id: p.id, name: p.name }),
                  render: (setList, favourite, panel) =>
                    toneRow(
                      p.id,
                      p.name,
                      true,
                      'TONE3000 chain',
                      download,
                      setList,
                      favourite,
                      panel,
                    ),
                };
              })}
              empty={
                <StateNotice kind="empty" title="No presets yet">
                  Create one with New preset, or start from Oxidal sounds.
                </StateNotice>
              }
            />
            {copiesError && (
              <StateNotice
                kind="error"
                title="Saved copies unavailable"
                action={
                  <Button
                    variant="outline"
                    onClick={() => setRefresh((value) => value + 1)}
                  >
                    Try again
                  </Button>
                }
              >
                {copiesError}
              </StateNotice>
            )}
          </div>
        )}
        {section === 'oxidal' && (
          <div>
            <OxidalSounds
              connected={connected}
              onOpenRig={onOpenRig}
              onChanged={() => setRefresh((v) => v + 1)}
            />
          </div>
        )}
        {section === 'tone3000' && (
          <div className="grid min-w-0 gap-4">
            <SegmentedControl
              size="sm"
              aria-label="TONE3000"
              value={toneTab}
              onValueChange={(value) =>
                setToneTab(value as 'browse' | 'imported')
              }
              className="justify-self-start"
            >
              <Segment value="browse">Browse TONE3000</Segment>
              <Segment value="imported">
                Imported presets ({presets.length})
              </Segment>
            </SegmentedControl>
            {toneTab === 'browse' ? (
              <Tone3000Browser
                connected={connected}
                onOpenRig={onOpenRig}
                onPlay={(id, owned) => play(id, owned)}
                onSignIn={() => {
                  setReturnTarget({
                    hash: window.location.hash || '#library/tone3000',
                    label: 'TONE3000',
                  });
                  window.location.hash = 'settings/accounts';
                }}
              />
            ) : (
              <section
                aria-label="Imported preset files"
                className="grid min-w-0 gap-2"
              >
                <input
                  ref={presetFile}
                  type="file"
                  accept=".t3kpreset"
                  aria-label="TONE3000 preset file"
                  className="sr-only"
                  tabIndex={-1}
                  disabled={!connected}
                  onChange={(event) => {
                    const chosen = event.target.files?.[0] ?? null;
                    event.target.value = '';
                    // Choosing a file imports it: no second step.
                    if (chosen) void upload(chosen);
                  }}
                />
                {search(
                  toneQuery,
                  setToneQuery,
                  'Find a preset…',
                  <>
                    {categorySelect}
                    <PresetGearFilter
                      options={gearOptions}
                      value={activeGear}
                      onChange={setGear}
                    />
                    {viewToggle}
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!connected || importMessage === 'Importing…'}
                      title="Import a .t3kpreset file. The original file is kept unchanged; importing the same file twice keeps one copy. Up to 32 MiB."
                      onClick={() => presetFile.current?.click()}
                    >
                      <UploadSimple aria-hidden="true" /> Import…
                    </Button>
                  </>,
                )}
                <PresetSourceTabs
                  value={presetSource}
                  onChange={setPresetSource}
                  factoryLabel="TONE3000 factory"
                  counts={{
                    all: presets.length,
                    factory: presets.filter((p) => p.factory).length,
                    imported: presets.filter((p) => !p.factory).length,
                  }}
                />
                {importMessage && (
                  <SettingNotice
                    live
                    action={
                      importMessage === 'Importing…' && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => importing.current?.abort()}
                        >
                          Cancel import
                        </Button>
                      )
                    }
                  >
                    {importMessage}
                  </SettingNotice>
                )}
                {importError && (
                  <SettingNotice tone="error">{importError}</SettingNotice>
                )}
                {busy && !presets.length ? (
                  <StateNotice
                    kind="loading"
                    title="Reading TONE3000 presets…"
                  />
                ) : !originalsShown.length ? (
                  <Caption role="status">
                    {toneQuery.trim() || category || activeGear
                      ? 'No TONE3000 presets match these filters.'
                      : 'No TONE3000 presets yet. Import a preset file with Import….'}
                  </Caption>
                ) : showArtwork ? (
                  // Storybook's artwork view: square cover cards in a grid,
                  // each with its preset's picture, name and contents;
                  // opening one shows its details and every source.
                  <PresetCovers
                    label="TONE3000 presets"
                    playDisabled={!connected || loadingId !== null}
                    onOpen={(id) =>
                      setPreview({
                        kind: 'original',
                        id,
                        name: presets.find((p) => p.sha256 === id)?.name ?? '',
                      })
                    }
                    onPlay={(id) => void play(id, false)}
                    covers={originalsShown.map((preset) => {
                      const source = { id: preset.sha256, owned: false };
                      const art = cachedPresetPictures(
                        source,
                        originalArt[artworkPresetKey(source)] ?? [],
                      );
                      return {
                        id: preset.sha256,
                        name: preset.name,
                        caption: needsModelFiles(preset)
                          ? 'Missing model files'
                          : `${preset.block_count} blocks${art.length ? ` · ${art.length} with artwork` : ''}`,
                        pictures: art,
                        playing:
                          playing?.phase === 'running' &&
                          playing.configured?.preset_id === preset.sha256 &&
                          !playing.configured.owned,
                      };
                    })}
                  />
                ) : (
                  <ul className="m-0 grid list-none gap-2 p-0">
                    {originalsShown.map((preset) =>
                      toneRow(
                        preset.sha256,
                        preset.name,
                        false,
                        `Original · ${preset.block_count} blocks${preset.framing === 'legacy' ? ' · legacy format' : ''}`,
                        `/api/v1/presets/${preset.sha256}/original`,
                      ),
                    )}
                  </ul>
                )}
              </section>
            )}
          </div>
        )}
        {section === 'gapless' && (
          <BankSection connected={connected} onOpenRig={onOpenRig} />
        )}
        {section === 'setlist' && (
          <div>
            <LibraryManagement
              connected={connected}
              onOpenRig={onOpenRig}
              onChanged={() => setRefresh((v) => v + 1)}
            />
            <details className="border-y border-border py-1 text-sm [&>p]:mb-3 [&>p]:text-muted-foreground [&>summary]:flex [&>summary]:min-h-touch [&>summary]:cursor-pointer [&>summary]:items-center [&>summary]:justify-between [&>summary]:gap-3 [&>summary]:font-medium [&>summary]:after:text-lg [&>summary]:after:text-muted-foreground [&>summary]:after:content-['›'] open:[&>summary]:after:content-['−']">
              <summary>Gapless scene and preset switching</summary>
              <p>
                Scenes change the sound within one rig. To switch whole rigs,
                open Gapless Bank. Save any edits, then use Prepare &amp;
                restart audio if prompted.
              </p>
              <p>
                Look for Ready beside each preset. Oxidal crossfades between
                loaded rigs. Switching to an unloaded preset can interrupt
                audio.
              </p>
            </details>
          </div>
        )}
        {section === 'tones' && (
          <ModelLibrary connected={connected} onOpenRig={onOpenRig} />
        )}
        {section === 'di' && (
          <div>
            <DiReamps connected={connected} />
          </div>
        )}
        {section === 'backing' && (
          <div>
            <BackingTracks connected={connected} />
          </div>
        )}
        {section === 'stems' && (
          <div>
            <StemSongs connected={connected} />
          </div>
        )}
        {section === 'songbook' && (
          <div>
            <Songbook connected={connected} />
          </div>
        )}
      </Workspace>
    </section>
  );
}
