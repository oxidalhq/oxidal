import { ArrowsClockwise } from '@phosphor-icons/react';

export function FocusLoading({
  label,
  detail,
}: {
  label: string;
  detail?: string;
}) {
  return (
    <div
      data-rig-switching=""
      className="pointer-events-none fixed inset-0 z-20 grid place-items-center p-4"
    >
      <div
        role="status"
        aria-live="polite"
        className="shadow-sm flex w-fit max-w-full items-center gap-3 rounded-xl border border-border bg-card px-4 py-3 text-sm"
      >
        <ArrowsClockwise
          aria-hidden="true"
          className="size-5 shrink-0 motion-safe:animate-spin"
        />
        <span className="grid min-w-0 gap-0.5 text-balance wrap-anywhere">
          <strong>{label}</strong>
          {detail && <small className="text-muted-foreground">{detail}</small>}
        </span>
      </div>
    </div>
  );
}
