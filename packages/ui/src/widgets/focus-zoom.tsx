// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { CornersOut, Minus, Plus } from '@phosphor-icons/react';

import './focus-corners.css';
import { Button } from '../components/ui/button';
import type { ChainCanvasControl } from '../lib/chain-canvas-control';

export function FocusZoom({
  canvas,
  compact,
}: {
  canvas: ChainCanvasControl;
  compact: boolean;
}) {
  const scale = Math.round(canvas.zoom * 100) + '%';
  return (
    <>
      {!compact && (
        <Button
          variant="ghost"
          size="icon"
          aria-label="Zoom out"
          onClick={canvas.zoomOut}
        >
          <Minus />
        </Button>
      )}
      <Button
        variant="ghost"
        aria-label="Fit rig"
        title={'Fit rig · ' + scale}
        onClick={canvas.fit}
      >
        <CornersOut />
        {!compact && <span>Fit rig</span>}
        {!compact && (
          <span aria-hidden="true" className="focus-scale">
            {scale}
          </span>
        )}
      </Button>
      {!compact && (
        <Button
          variant="ghost"
          size="icon"
          aria-label="Zoom in"
          onClick={canvas.zoomIn}
        >
          <Plus />
        </Button>
      )}
    </>
  );
}

export function FocusHint() {
  return <span className="focus-gesture">Drag to pan · Scroll to zoom</span>;
}
