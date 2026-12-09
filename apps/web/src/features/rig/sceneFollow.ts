type FollowLane = {
  active?: boolean;
  dim?: boolean;
  blocks: { id: string; label: string; empty?: boolean }[];
};

/** The matching block on the newly sounding path, or its first real block. */
export function sceneFollowTarget(
  lanes: FollowLane[],
  selectedTile: string | undefined,
) {
  const from = lanes.find((lane) =>
    lane.blocks.some((block) => block.id === selectedTile),
  );
  if (!from?.dim) return undefined;
  const selected = from.blocks.find((block) => block.id === selectedTile);
  const candidates = lanes
    .filter((lane) => lane.active && !lane.dim)
    .flatMap((lane) => lane.blocks.filter((block) => !block.empty));
  return (
    candidates.find((block) => block.label === selected?.label) ?? candidates[0]
  )?.id;
}
