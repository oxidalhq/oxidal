import { Segment, SegmentedControl } from '../components/ui/segmented';

export function NamSize({
  name,
  size,
  display,
  locked,
  change,
}: {
  name: string;
  size: number;
  display?: string;
  locked: boolean;
  change: (value: number) => void;
}) {
  return (
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 text-xs">
      <span>
        NAM size
        {size !== 0 && size !== 1
          ? ' · ' + (display || Number((100 * size).toFixed(1)) + '%')
          : ''}
      </span>
      <SegmentedControl
        size="sm"
        aria-label={'NAM size · ' + name}
        disabled={locked}
        value={String(size)}
        onValueChange={(next) => {
          if (!locked && next && Number(next) !== size) change(Number(next));
        }}
      >
        <Segment value="0">Lite</Segment>
        <Segment value="1">Full</Segment>
      </SegmentedControl>
    </div>
  );
}
