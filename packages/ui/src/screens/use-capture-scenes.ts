// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useState } from 'react';

import type { RigRoute } from '../patterns/rig-surface';
import type { SceneModel } from '../widgets/scene-editor';
import { CAPTURE_ROUTE, CAPTURE_SCENES } from './four-captures.fixtures';
export function useCaptureScenes() {
  const [route, onRoute] = useState<RigRoute>(CAPTURE_ROUTE);
  const [scenes, onScenes] = useState<SceneModel[]>(CAPTURE_SCENES);
  const [open, onOpenChange] = useState(false);
  return { route, onRoute, scenes, onScenes, open, onOpenChange };
}
