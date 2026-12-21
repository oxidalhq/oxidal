// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { SourceCard } from '@oxidal/design-system/widgets/block-source';

import type { Lv2Plugin } from './api';
import { usePluginSource } from './usePluginSource';

export function PluginSourceDetails({ plugin }: { plugin: Lv2Plugin }) {
  const source = usePluginSource(plugin);
  return source ? <SourceCard source={source} /> : null;
}
