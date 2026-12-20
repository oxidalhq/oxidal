import { useEffect, useState } from 'react';

import { Button } from '@oxidal/design-system/components/button';
import { CollapsibleSection } from '@oxidal/design-system/components/collapsible';
import { Caption } from '@oxidal/design-system/components/text';
import { BankLevelsPanel } from '@oxidal/design-system/patterns/bank-levels';

import { calibration, type CalibrationState } from './api';

type Selection = { revision: string; name: string; scene?: string | null };

/** Read existing measurements only when opened. No calibration command is sent.
 * @see docs/audio.md
 */
export function BankLevels({ entries }: { entries: readonly Selection[] }) {
  if (!entries.length) return null;
  return (
    <CollapsibleSection title="Preview bank levels">
      <Readings entries={entries} />
    </CollapsibleSection>
  );
}

function Readings({ entries }: { entries: readonly Selection[] }) {
  const [state, setState] = useState<CalibrationState | null>();
  const [refresh, setRefresh] = useState(0);
  const [all, setAll] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void calibration(undefined, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setState(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setState(null);
      });
    return () => controller.abort();
  }, [refresh]);
  if (state === undefined)
    return <Caption role="status">Reading saved levels…</Caption>;

  const rows = new Map<string, CalibrationState['entries']>();
  for (const sound of state?.entries ?? []) {
    const rig = sound.verified_rig;
    if (
      !rig ||
      !Number.isFinite(sound.lufs + sound.offset_db) ||
      sound.lufs <= -70
    )
      continue;
    const list = rows.get(rig.revision) ?? [];
    list.push(sound);
    rows.set(rig.revision, list);
  }
  const missing: string[] = [];
  const sounds = entries.flatMap((entry) => {
    const matching = (rows.get(entry.revision) ?? []).filter(
      ({ verified_rig: rig }) =>
        all || (entry.scene ? rig?.scene === entry.scene : rig?.opening),
    );
    if (!matching.length) missing.push(entry.name);
    return matching;
  });
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            setState(undefined);
            setRefresh((n) => n + 1);
          }}
        >
          Refresh levels
        </Button>
        {state && !state.progress.running && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-pressed={all}
            onClick={() => setAll(!all)}
          >
            All measured scenes
          </Button>
        )}
      </div>
      {!state ? (
        <Caption role="status">Saved levels unavailable.</Caption>
      ) : state.progress.running ? (
        <Caption role="status">
          Even out is measuring. Refresh when it finishes.
        </Caption>
      ) : (
        <BankLevelsPanel sounds={sounds} missing={missing} />
      )}
    </>
  );
}
