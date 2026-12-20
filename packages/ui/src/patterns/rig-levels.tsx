import { Button } from '../components/ui/button';

/** @see docs/audio.md */
export function EvenOutPresetPanel({
  preset,
  pending,
  running,
  measure,
  job,
  error,
}: {
  preset?: { id: string; kind: string } | null;
  pending: boolean;
  running: boolean;
  measure: () => void;
  job?: {
    running: boolean;
    current?: string | null;
    done: number;
    total: number;
    measured: number;
    error?: string | null;
    failed?: string[];
  };
  error?: string;
}) {
  return (
    <section className="grid gap-2 text-sm" aria-label="Preset loudness">
      <Button
        variant="outline"
        disabled={!preset || pending || running}
        onClick={() => void measure()}
      >
        Even out this preset
      </Button>
      <p className="text-xs text-muted-foreground">
        {preset
          ? `Measures saved version ${preset.id.slice(0, 10)}${preset.kind === 'rig' ? ' and all its scenes' : ''}. Save first to include live edits. The output level can change when measurement finishes.`
          : 'Save and play the preset first.'}
      </p>
      {job && (
        <p role="status">
          {job.running
            ? `Measuring ${job.current ?? '…'} · ${job.done}/${job.total}`
            : job.error ||
              job.failed?.join(' · ') ||
              `Measured ${job.measured} of ${job.total}`}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}

/** @see docs/audio.md */
export function MatchedComparisonPanel({
  ready,
  side,
  play,
  stop,
  busy,
  disabled,
  prepare,
  error,
}: {
  ready: boolean;
  side?: number;
  play: (side: number) => void;
  stop: () => void;
  busy: boolean;
  disabled: boolean;
  prepare: () => void;
  error?: string;
}) {
  return (
    <section
      aria-label="Matched comparison"
      className="grid gap-2 rounded-md border p-2 text-xs"
    >
      <p>
        Same reference phrase at matched loudness. Plays in this browser.
        Preparing uses Pi processing time.
      </p>
      {ready ? (
        <div className="flex flex-wrap gap-1">
          {['A · Saved', 'B · Edited'].map((label, i) => (
            <Button
              key={label}
              size="sm"
              variant={side === i ? 'default' : 'outline'}
              aria-pressed={side === i}
              onClick={() => play(i)}
            >
              {label}
            </Button>
          ))}
          <Button
            variant="ghost"
            size="sm"
            disabled={side == null}
            onClick={stop}
          >
            Stop
          </Button>
        </div>
      ) : (
        <Button
          variant="outline"
          disabled={busy || disabled}
          onClick={() => void prepare()}
        >
          {busy ? 'Preparing A/B…' : 'Prepare matched A/B'}
        </Button>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
