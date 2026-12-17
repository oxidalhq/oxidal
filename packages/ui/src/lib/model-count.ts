/**
 * The model count for a tone: how many TONE3000 lists and, when fewer are on
 * this device, how many of them are here.
 */
export function modelCount(models?: number, onDevice?: number) {
  if (!models) return undefined;
  const all = models + (models === 1 ? ' model' : ' models');
  if (onDevice == null || onDevice >= models) return all;
  return `${onDevice} of ${all} on this device`;
}
