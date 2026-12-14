/** Return a zoom multiplier, or null to pan. Keep pinch and Classic shortcuts. */
export function wheelZoom(event: WheelEvent, freePan: boolean) {
  if (event.ctrlKey || event.metaKey) return Math.exp(-event.deltaY * 0.01);
  if (!freePan || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return null;
  // A wheel can report pixels, lines or pages. Bound a single large step.
  const unit = event.deltaMode === 1 ? 32 : event.deltaMode === 2 ? 120 : 1;
  const pixels = Math.max(-160, Math.min(160, event.deltaY * unit));
  return Math.exp(-pixels * 0.0025);
}
