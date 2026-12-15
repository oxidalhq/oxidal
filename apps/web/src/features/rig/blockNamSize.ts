import type { LiveControl } from '../../generated/contract';

export function blockNamSize(
  settings: readonly LiveControl[] | undefined,
  block: string | undefined,
) {
  if (!block) return undefined;
  return settings?.find(
    (setting) => setting.target === `block:${block}:slimSize`,
  );
}
