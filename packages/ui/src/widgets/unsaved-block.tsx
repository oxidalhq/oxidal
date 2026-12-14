/** A fixed corner marker leaves the drag grip and the signal ports clear. */
export function UnsavedBlock() {
  return (
    <span
      data-slot="unsaved-block"
      title="Unsaved changes"
      className="pointer-events-none absolute -top-2 left-2 z-10 rounded-full border border-background bg-brand px-1.5 font-sans text-2xs leading-4 font-semibold text-brand-foreground!"
    >
      Unsaved
    </span>
  );
}
