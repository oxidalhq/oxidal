/** Space that open docks cover at each side of the canvas. */
export type DockSides = { left: number; right: number };

/**
 * Which dock space Fit rig keeps clear. Docks are kept clear while the rig
 * still fits at least half as large as it would across the whole canvas;
 * when they leave only a narrow gap, the rig fits the whole canvas and the
 * docks overlap it.
 */
export function fitClearOf(
  width: number,
  beside: DockSides,
  scaleIn: (width: number) => number,
): DockSides {
  const clear = scaleIn(width - beside.left - beside.right);
  return clear >= scaleIn(width) / 2 ? beside : { left: 0, right: 0 };
}
