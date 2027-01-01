// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { ReactNode } from 'react';

import { Button } from '@oxidal/design-system/components/button';
import type { ChainCanvasControl } from '@oxidal/design-system/lib/chain-canvas-control';
import {
  CompactRig,
  type RigNotice,
} from '@oxidal/design-system/patterns/compact-rig';
import { ZenButton } from '@oxidal/design-system/patterns/dock-zones';
import { BlockStyleMenu } from '@oxidal/design-system/widgets/block-style-menu';
import { FocusZoom } from '@oxidal/design-system/widgets/focus-zoom';

import { useResource } from '../../resourceContext';
import { requestScreen } from '../../screenNavigation';

export function PhoneMeters({
  show,
  notice,
}: {
  notice?: RigNotice;
  show: (side: 'input' | 'output') => void;
}) {
  const data = useResource();
  const dsp = data?.readings.dsp;
  return (
    <CompactRig
      className="focus-peaks"
      notice={notice}
      input={data?.levels?.input}
      output={data?.levels?.output}
      cpu={data?.readings.cpu}
      dsp={dsp ? dsp.p95 * 100 : null}
      guitar={() => show('input')}
      levels={() => show('output')}
      processing={() => requestScreen({ screen: 'settings', section: 'audio' })}
    />
  );
}

export function FocusCanvasTools({
  phone,
  map,
  tidy,
  canvas,
  onScenes,
  onChainView,
  options,
}: {
  phone: boolean;
  map: boolean;
  tidy: () => void;
  canvas: ChainCanvasControl;
  onScenes?: () => void;
  onChainView?: (view: 'map' | 'tree') => void;
  options?: ReactNode;
}) {
  return (
    <div className="focus-strip">
      {map && (
        <Button variant="ghost" onClick={tidy}>
          Tidy
        </Button>
      )}
      <Button
        variant="ghost"
        onClick={() => onChainView?.(map ? 'tree' : 'map')}
      >
        {map ? 'Tree' : 'Map'}
      </Button>
      <BlockStyleMenu />
      <FocusZoom canvas={canvas} compact={phone} />
      <ZenButton onScenes={onScenes} />
      {options}
    </div>
  );
}
