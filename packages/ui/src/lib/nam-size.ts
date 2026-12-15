export function namSizeLabel(size: number, display?: string) {
  if (size === 0) return 'Lite';
  if (size === 1) return 'Full';
  return display || Number((100 * size).toFixed(1)) + '%';
}
