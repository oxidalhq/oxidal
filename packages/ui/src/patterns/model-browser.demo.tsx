// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useRef, useState } from 'react';

import { DeleteFilesDialog, type FilesReview } from './delete-files-dialog';
import { ModelBrowser, type ModelChoice } from './model-browser';

/** Files on this device as Library › Tones and IRs keeps them: captures of
 * every TONE3000 gear type and cabinet IRs, in folders the player arranges. */
const GEAR_NAME: Record<string, string> = {
  amp: 'Amp head',
  'amp-cab': 'Amp + cab',
  pedal: 'Pedal',
  outboard: 'Outboard',
  cab: 'Cabinet',
  space: 'Spaces',
};
const PACK = 'Studio 4x12';
const DEVICE: ModelChoice[] = (
  [
    ['plexi', 'Plexi 50', 'amp', 'amp', 'Standard', 'Amps'],
    ['ac30', 'AC30 top boost', 'amp', 'amp-cab', 'Standard', 'Amps'],
    ['rec', 'Dual Rectifier red', 'amp', 'amp-cab', 'Lite', 'Amps'],
    ['ts9', 'TS9 tube screamer', 'pedal', 'pedal', 'Standard', 'Pedals'],
    ['la2a', 'LA-2A medium', 'pedal', 'outboard', 'Standard', ''],
    ['57', 'Greenback · 57 · on axis', 'cab', 'cab', '48 kHz', `${PACK}/57`],
    ['57b', 'Greenback · 57 · 22°', 'cab', 'cab', '48 kHz', `${PACK}/57`],
    ['121', 'Greenback · 121 · on axis', 'cab', 'cab', '48 kHz', `${PACK}/121`],
    ['plate', 'Plate reverb', 'cab', 'space', '48 kHz', 'Spaces'],
    ['hall', 'Concert hall', 'cab', 'space', '48 kHz', 'Spaces'],
  ] as const
).map(([id, label, kind, gear, size, folder]) => ({
  id,
  label,
  caption: `${GEAR_NAME[gear]} · ${size}`,
  kind,
  gear,
  size,
  folder: folder || undefined,
  from: 'mine' as const,
}));

const inside = (folder: string | undefined, path: string) =>
  !!folder && (folder === path || folder.startsWith(`${path}/`));

/** Library › Tones and IRs with sample files: Try, folders, Move and Delete.
 * Deleting a folder with its files checks them first; here the 57 on axis is
 * the one something still uses. */
export function DeviceFilesDemo() {
  const [models, setModels] = useState(DEVICE);
  const [selected, setSelected] = useState<string | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [review, setReview] = useState<FilesReview>({ state: 'checking' });
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const check = (path: string) => {
    setDeleting(path);
    setReview({ state: 'checking' });
    clearTimeout(timer.current);
    timer.current = setTimeout(
      () =>
        setReview({
          state: 'ready',
          files: models
            .filter((m) => inside(m.folder, path))
            .map((m) => ({
              id: m.id,
              name: m.label,
              bytes: 96 * 1024,
              usedBy: m.id === '57' ? ['Current audio session'] : [],
            })),
        }),
      600,
    );
  };
  const confirm = () => {
    if (review.state !== 'ready' || !deleting) return;
    const free = review.files.filter((f) => !f.usedBy.length).map((f) => f.id);
    setReview({ state: 'deleting', count: free.length });
    timer.current = setTimeout(() => {
      setModels((all) => all.filter((m) => !free.includes(m.id)));
      setSelected(null);
      setReview({
        state: 'done',
        deleted: free.length,
        kept: review.files.length - free.length,
      });
    }, 600);
  };
  const counts = new Map<string, number>();
  for (const m of models)
    if (m.folder) counts.set(m.folder, (counts.get(m.folder) ?? 0) + 1);
  return (
    <>
      <ModelBrowser
        models={models}
        only="mine"
        beside
        playing={playing}
        onTry={(m) => setPlaying(m.id)}
        folders={{
          list: [...counts].map(([path, files]) => ({ path, files })),
          selected,
          onSelect: setSelected,
          onCreate: () => {},
          onRename: () => {},
          onDelete: () => setSelected(null),
          onDeleteFiles: check,
        }}
        downloadHref={(choice) => `#download-${choice.id}`}
        onMove={() => {}}
        onDelete={(m) => setModels((all) => all.filter((x) => x.id !== m.id))}
      />
      {deleting && (
        <DeleteFilesDialog
          folder={deleting}
          open
          review={review}
          onConfirm={confirm}
          onOpenChange={(open) => !open && setDeleting(null)}
        />
      )}
    </>
  );
}
