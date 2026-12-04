import { useState } from 'react';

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
const PACK = 'MZero 69 4x12';
const DEVICE: ModelChoice[] = (
  [
    ['plexi', 'Plexi 50', 'amp', 'amp', 'Standard', 'Amps'],
    ['ac30', 'AC30 top boost', 'amp', 'amp-cab', 'Standard', 'Amps'],
    ['rec', 'Dual Rectifier red', 'amp', 'amp-cab', 'Lite', 'Amps'],
    ['ts9', 'TS9 tube screamer', 'pedal', 'pedal', 'Standard', 'Pedals'],
    ['la2a', 'LA-2A medium', 'pedal', 'outboard', 'Standard', ''],
    ['57', 'G12M25 · 57 · on axis', 'cab', 'cab', '48 kHz', `${PACK}/57`],
    ['57b', 'G12M25 · 57 · 22°', 'cab', 'cab', '48 kHz', `${PACK}/57`],
    ['121', 'G12M25 · 121 · on axis', 'cab', 'cab', '48 kHz', `${PACK}/121`],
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

/** Library › Tones and IRs with sample files: Try, folders, Move and Delete. */
export function DeviceFilesDemo() {
  const [models, setModels] = useState(DEVICE);
  const [selected, setSelected] = useState<string | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  const counts = new Map<string, number>();
  for (const m of models)
    if (m.folder) counts.set(m.folder, (counts.get(m.folder) ?? 0) + 1);
  return (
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
      }}
      onMove={() => {}}
      onDelete={(m) => setModels((all) => all.filter((x) => x.id !== m.id))}
    />
  );
}
