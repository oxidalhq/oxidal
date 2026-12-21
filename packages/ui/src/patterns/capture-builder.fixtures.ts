// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { CaptureChoice } from './capture-builder';

export const models: CaptureChoice[] = [
  { id: 'clean', name: 'Clean combo', role: 'full_rig' },
  { id: 'crunch', name: 'Crunch head', role: 'amp' },
  { id: 'lead', name: 'Lead stack', role: 'full_rig' },
  { id: 'dirt', name: 'Untitled capture' },
];
