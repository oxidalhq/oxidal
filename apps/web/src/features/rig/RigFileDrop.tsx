import {
  type DragEvent,
  type ReactNode,
  type Ref,
  useEffect,
  useRef,
  useState,
} from 'react';

import { Button } from '@oxidal/design-system/components/button';

import { AdjustmentDialog } from '../../AdjustmentDialog';
import { importPreset, type Preset } from '../../api';
import { friendlyError } from '../../lib/friendlyError';
import { modelFileFormat } from '../library/importFile';
import { rigBusy } from './mixedRigViewModel';
import type { RigViewProps } from './useMixedRigSession';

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
  const empty = vm.nodes.length === 0;
  const ready =
    enabled && !rigBusy(vm, rig) && !rig.awaitingControl && vm.running;
  const [hover, setHover] = useState<string>();
  const [error, setError] = useState('');
  const [file, setFile] = useState<File>();
  const [receipt, setReceipt] = useState<Preset>();
  const [busy, setBusy] = useState(false);
  const upload = useRef<AbortController | null>(null);
  useEffect(() => () => upload.current?.abort(), []);
  function close() {
    upload.current?.abort();
    upload.current = null;
    setFile(undefined);
    setReceipt(undefined);
    setError('');
    setBusy(false);
  }
  function select(files: FileList, tile?: string) {
    if (busy || file) return;
    setError('');
    try {
      if (!ready) throw new Error('Wait until the rig is ready.');
      const selected = files[0];
      if (!selected || files.length !== 1)
        throw new Error(
          'Drop one file at a time. Use Library for multiple files.',
        );
      if (/\.t3kpreset$/i.test(selected.name)) {
        if (!empty)
          throw new Error(
            'Drop a .t3kpreset on an empty rig or import it in Library.',
          );
        setFile(selected);
        return;
      }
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
            empty
              ? 'Drop a .t3kpreset to import'
              : target
                ? 'Change ' + target.name
                : 'Drop a NAM or IR file on its block',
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
          select(event.dataTransfer.files, blockAt(event));
        },
      }
    : {};
  return (
    <div ref={measure} className="relative h-full" {...handlers}>
      {children}
      {enabled && empty && !hover && (
        <label className="absolute top-[36%] left-1/2 z-10 flex min-h-touch -translate-x-1/2 cursor-pointer items-center rounded-lg border border-dashed border-border bg-background px-3 text-sm whitespace-nowrap focus-within:ring-2">
          Import .t3kpreset
          <input
            type="file"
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
      {hover && (
        <div
          role="status"
          className="pointer-events-none absolute top-1/3 left-1/2 z-20 -translate-x-1/2 rounded-lg bg-foreground p-3 text-sm text-background"
        >
          {hover}
        </div>
      )}
      {(file || error) && (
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
          {error && <p role="alert">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={close}>
              {busy ? 'Stop import' : file && !receipt ? 'Cancel' : 'Close'}
            </Button>
            {receipt ? (
              <Button
                disabled={!ready || !empty}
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
