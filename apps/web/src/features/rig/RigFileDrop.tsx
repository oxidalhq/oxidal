// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  type DragEvent,
  type ReactNode,
  type Ref,
  useEffect,
  useRef,
  useState,
} from 'react';

import { Button } from '@oxidal/design-system/components/button';
import { ImportPresetsChoice } from '@oxidal/design-system/patterns/import-presets-choice';

import { AdjustmentDialog } from '../../AdjustmentDialog';
import { importPreset, type Preset, presetBlocks } from '../../api';
import { friendlyError } from '../../lib/friendlyError';
import { MAX_PATHS, type RouteAt } from '../../rigRoute';
import {
  missingModelAdvice,
  modelFileFormat,
  needsModelFiles,
} from '../library/importFile';
import { rigBusy, rigEditBusy } from './mixedRigViewModel';
import { rigLoadFor, rigLoadLine, useTone3000Blocks } from './rigLoad';
import type { RigViewProps } from './useMixedRigSession';

function gapAt(event: DragEvent) {
  return event.target instanceof Element
    ? event.target.closest<HTMLElement>('[data-preset-gap]')?.dataset.presetGap
    : undefined;
}

function blockAt(event: DragEvent) {
  return event.target instanceof Element
    ? event.target.closest<HTMLElement>('[data-block]')?.dataset.block
    : undefined;
}

// Resolve the tile under the file, never a different selected or pinned block.
function modelTarget({ rig, vm }: RigViewProps, tile?: string) {
  const at = tile && vm.laneTarget(tile);
  if (!at) return;
  const node = vm.nodes.find((n) => n.id === at.node && n.kind === 'tone3000');
  if (!node) return;
  const blocks =
    vm.state.control?.eq?.find((row) => row.node === node.id)?.blocks ?? [];
  const block = at.block
    ? blocks.find((b) => b.block_id === at.block)
    : blocks.length === 1
      ? blocks[0]
      : undefined;
  if (!block) return;
  const role = rig.matching?.manifest.tone3000.instances.find(
    (i) => i.id === node.instance,
  )?.processingRole;
  const name =
    vm.nativeTiles(node).find((t) => t.id === tile)?.label ??
    vm.describeNode(node).block.label;
  return { node: node.id, target: block.block_id, name, role };
}

export function RigFileDrop({
  enabled,
  measure,
  children,
  ...props
}: RigViewProps & {
  enabled: boolean;
  measure: Ref<HTMLDivElement>;
  children: ReactNode;
}) {
  const { rig, vm } = props;
  // A preset on its way is not an empty rig.
  const empty = vm.nodes.length === 0 && !vm.performSwitching;
  // Presets drop into a stopped rig's draft too; model files need live audio.
  const ready =
    enabled &&
    !rig.awaitingControl &&
    (vm.running ? !rigBusy(vm, rig) : vm.draft && !rigEditBusy(vm, rig));
  const [hover, setHover] = useState<string>();
  const [error, setError] = useState('');
  const [file, setFile] = useState<File>();
  const [group, setGroup] = useState<{
    files: File[];
    at: RouteAt;
    opening: typeof vm.state;
    presets?: Preset[];
  }>();
  const [progress, setProgress] = useState(0);
  // How several presets play together; parallel paths unless the player picks.
  const [form, setForm] = useState<'paths' | 'scenes'>('paths');
  const [receipt, setReceipt] = useState<Preset>();
  const [busy, setBusy] = useState(false);
  const upload = useRef<AbortController | null>(null);
  useEffect(() => () => upload.current?.abort(), []);
  function close() {
    upload.current?.abort();
    upload.current = null;
    setFile(undefined);
    setGroup(undefined);
    setProgress(0);
    setReceipt(undefined);
    setForm('paths');
    setError('');
    setBusy(false);
  }
  function select(files: FileList, tile?: string, gap?: string) {
    if (busy || file || group) return;
    setError('');
    try {
      if (!ready) throw new Error('Wait until the rig is ready.');
      const selected = files[0];
      if (!selected) return;
      if (files.length > 1) {
        const batch = Array.from(files);
        const invalid = batch.filter((f) => !/\.t3kpreset$/i.test(f.name));
        if (invalid.length)
          throw new Error(
            'Only .t3kpreset files can share a drop. Remove: ' +
              invalid.map((f) => f.name).join(', '),
          );
        if (batch.length > MAX_PATHS)
          throw new Error(`Choose at most ${MAX_PATHS} paths.`);
        if (!empty && !gap)
          throw new Error(
            'Drop the presets on a connection’s + to insert parallel paths.',
          );
        const at: RouteAt = empty
          ? { split: null, path: 0, index: 0 }
          : JSON.parse(gap!);
        setGroup({ files: batch, at, opening: vm.state });
        return;
      }
      if (/\.t3kpreset$/i.test(selected.name)) {
        if (!empty)
          throw new Error(
            'Drop a .t3kpreset on an empty rig or import it in Library.',
          );
        setFile(selected);
        return;
      }
      if (!vm.running) throw new Error('Resume audio to change a model.');
      const format = modelFileFormat(selected);
      const target = modelTarget(props, tile);
      if (
        !target ||
        (target.role === 'cab' && format !== 'ir') ||
        (target.role === 'amp' && format !== 'nam')
      )
        throw new Error(
          format === 'ir'
            ? 'Drop a .wav IR on a cab block.'
            : 'Drop a .nam file on a capture block.',
        );
      rig.setPicker({
        opening: vm.state,
        node: target.node,
        target: target.target,
        name: target.name,
        insert: false,
        format,
        allowedFormat: format,
        droppedFile: selected,
      });
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : 'Could not read that file.',
      );
    }
  }
  const unchanged =
    group &&
    group.opening.session === vm.state.session &&
    group.opening.configured?.revision === vm.state.configured?.revision;
  const missing = group?.presets?.some(needsModelFiles);
  const scenes = form === 'scenes' && empty;
  // What the rig would play once these paths join it, against this device.
  const existingBlocks = useTone3000Blocks(rig.matching);
  const [groupCounts, setGroupCounts] = useState<Record<string, number>>({});
  const imported = group?.presets;
  useEffect(() => {
    if (!imported) return;
    let live = true;
    void Promise.all(
      imported.map((preset) =>
        Promise.resolve()
          .then(() => presetBlocks(preset.sha256))
          .then((rows) => [preset.sha256, rows.length] as const)
          .catch(() => null),
      ),
    ).then((rows) => {
      if (live)
        setGroupCounts(
          Object.fromEntries(rows.flatMap((row) => (row ? [row] : []))),
        );
    });
    return () => {
      live = false;
    };
  }, [imported]);
  const groupLoad = imported
    ? rigLoadFor(
        existingBlocks +
          imported.reduce(
            (sum, preset) => sum + (groupCounts[preset.sha256] ?? 0),
            0,
          ),
        vm.state.configured?.stream?.output?.period_frames,
      )
    : null;
  const missingSingle = receipt && needsModelFiles(receipt);
  async function importGroup() {
    if (!group || upload.current || !ready || !unchanged) return;
    const controller = new AbortController();
    upload.current = controller;
    setBusy(true);
    setError('');
    const presets: Preset[] = [];
    try {
      for (const input of group.files) {
        setProgress(presets.length + 1);
        const preset = await importPreset(input, controller.signal);
        if (controller.signal.aborted) return;
        presets.push(preset);
      }
      setGroup({ ...group, presets });
    } catch (cause) {
      if (!controller.signal.aborted)
        setError(
          group.files[presets.length]?.name +
            ' — ' +
            friendlyError(cause, 'import the preset') +
            ' The rig has not changed. Earlier imports remain in Library.',
        );
    } finally {
      if (upload.current === controller) {
        upload.current = null;
        setBusy(false);
      }
    }
  }
  async function add() {
    if (!file || !ready || !empty || upload.current) return;
    const controller = new AbortController();
    upload.current = controller;
    setBusy(true);
    setError('');
    try {
      const preset = await importPreset(file, controller.signal);
      if (!controller.signal.aborted) setReceipt(preset);
    } catch (cause) {
      if (!controller.signal.aborted)
        setError(friendlyError(cause, 'import the preset'));
    } finally {
      if (upload.current === controller) {
        upload.current = null;
        setBusy(false);
      }
    }
  }
  const handlers = enabled
    ? {
        onDragOverCapture(event: DragEvent) {
          if (!event.dataTransfer.types.includes('Files')) return;
          event.preventDefault();
          event.stopPropagation();
          event.dataTransfer.dropEffect = 'copy';
          const target = modelTarget(props, blockAt(event));
          setHover(
            gapAt(event)
              ? 'Drop presets here to add parallel paths'
              : empty
                ? 'Drop one preset or several in parallel'
                : target
                  ? 'Change ' + target.name
                  : 'Drop presets on a + or a NAM or IR on its block',
          );
        },
        onDragLeave(event: DragEvent) {
          if (!(
            event.relatedTarget instanceof Node &&
            event.currentTarget.contains(event.relatedTarget)
          ))
            setHover(undefined);
        },
        onDropCapture(event: DragEvent) {
          if (!event.dataTransfer.types.includes('Files')) return;
          event.preventDefault();
          event.stopPropagation();
          setHover(undefined);
          select(event.dataTransfer.files, blockAt(event), gapAt(event));
        },
      }
    : {};
  return (
    <div ref={measure} className="relative h-full" {...handlers}>
      {children}
      {enabled && empty && (
        <label className="absolute top-[36%] left-1/2 z-10 flex min-h-touch -translate-x-1/2 cursor-pointer items-center rounded-lg border border-dashed border-border bg-background px-3 text-sm whitespace-nowrap focus-within:ring-2">
          {hover ?? 'Import .t3kpreset'}
          <input
            type="file"
            multiple
            accept=".t3kpreset"
            disabled={!ready || busy}
            className="sr-only"
            onChange={(e) => {
              if (e.target.files?.length) select(e.target.files);
              e.target.value = '';
            }}
          />
        </label>
      )}
      {hover && !empty && (
        <div
          role="status"
          className="pointer-events-none absolute top-1/3 left-1/2 z-20 -translate-x-1/2 rounded-lg bg-foreground p-3 text-sm text-background"
        >
          {hover}
        </div>
      )}
      {group && (
        <AdjustmentDialog
          title={
            group.presets && !missing && empty
              ? 'Add the presets'
              : 'Parallel TONE3000 paths'
          }
          onCancel={close}
        >
          {group.presets ? (
            <ImportPresetsChoice
              names={group.files.map((input) => input.name)}
              form={scenes ? 'scenes' : 'paths'}
              onForm={setForm}
              canChoose={!missing && empty}
              rowNotes={group.presets.map((preset, i) => {
                const duplicate = group.presets?.findIndex(
                  (p) => p.sha256 === preset.sha256,
                );
                return (
                  <>
                    {needsModelFiles(preset) && (
                      <strong className="block text-sm text-destructive">
                        Missing model files
                      </strong>
                    )}
                    {duplicate != null && duplicate < i && (
                      <span> · Same tone as path {duplicate + 1}</span>
                    )}
                  </>
                );
              })}
              note={
                missing
                  ? missingModelAdvice +
                    ' The files are in Library. Your rig is unchanged.'
                  : (scenes
                      ? 'One preset plays at a time. Each scene takes its preset’s name. The others stay silent but keep using processing time until you prepare sleeping branches in the scene editor.'
                      : 'All paths play together. Each starts at ' +
                        (100 / group.files.length).toFixed(1) +
                        '% level.') +
                    (groupLoad ? ' ' + rigLoadLine(groupLoad) : '')
              }
              addDisabled={missing || !unchanged || !ready}
              onCancel={close}
              onAdd={() => {
                if (missing || !group.presets || !unchanged || !ready) return;
                const effects = group.presets.map((preset) => ({
                  id: 'native-' + crypto.randomUUID(),
                  kind: 'native' as const,
                  name: preset.name,
                  preset,
                  source: {
                    kind: 'original' as const,
                    preset: preset.sha256,
                  },
                }));
                close();
                if (scenes) void rig.addScenes(effects);
                else void rig.insertBlock(group.at, effects);
              }}
            >
              {!unchanged && (
                <p role="alert">The rig changed. Drop the files again.</p>
              )}
              {error && <p role="alert">{error}</p>}
            </ImportPresetsChoice>
          ) : (
            <>
              <ol className="grid max-h-[35dvh] gap-2 overflow-y-auto">
                {group.files.map((input, i) => (
                  <li key={i} className="break-words">
                    Path {i + 1} · {input.name}
                  </li>
                ))}
              </ol>
              <p>
                Import to Library in order. Your rig stays unchanged until you
                add the paths.
              </p>
              {!unchanged && (
                <p role="alert">The rig changed. Drop the files again.</p>
              )}
              {error && <p role="alert">{error}</p>}
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" onClick={close}>
                  {busy ? 'Stop import' : 'Cancel'}
                </Button>
                <Button
                  disabled={busy || !ready || !unchanged}
                  onClick={() => void importGroup()}
                >
                  {busy
                    ? `Importing ${progress} of ${group.files.length}…`
                    : 'Import presets'}
                </Button>
              </div>
            </>
          )}
        </AdjustmentDialog>
      )}
      {!group && (file || error) && (
        <AdjustmentDialog
          title={file ? 'Import TONE3000 preset' : 'File not imported'}
          onCancel={close}
        >
          {file && (
            <p className="break-words">
              {receipt ? 'Added ' + receipt.name + ' to TONE3000.' : file.name}{' '}
              The original file is kept unchanged. Importing does not change the
              playing sound.
            </p>
          )}
          {missingSingle && <p role="alert">{missingModelAdvice}</p>}
          {error && <p role="alert">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={close}>
              {busy ? 'Stop import' : file && !receipt ? 'Cancel' : 'Close'}
            </Button>
            {receipt ? (
              <Button
                disabled={missingSingle || !ready || !empty}
                onClick={() => {
                  close();
                  void rig.choose({
                    kind: 'tone3000',
                    id: receipt.sha256,
                    name: receipt.name,
                    owned: false,
                    origin: 'tone3000',
                  });
                }}
              >
                Play preset
              </Button>
            ) : (
              file && (
                <Button
                  disabled={!ready || !empty || busy}
                  onClick={() => void add()}
                >
                  {busy ? 'Importing…' : 'Import preset'}
                </Button>
              )
            )}
          </div>
        </AdjustmentDialog>
      )}
    </div>
  );
}
