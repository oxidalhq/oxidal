import { SourceCard } from '@oxidal/design-system/widgets/block-source';

import type { Lv2Plugin } from './api';
import { usePluginSource } from './usePluginSource';

export function PluginSourceDetails({ plugin }: { plugin: Lv2Plugin }) {
  const source = usePluginSource(plugin);
  return source ? <SourceCard source={source} /> : null;
}
