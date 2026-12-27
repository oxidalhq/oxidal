// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { DownloadSimple } from '@phosphor-icons/react';
import { useState } from 'react';

import { Button } from '../components/ui/button';
import { retryPhotos } from '../lib/photo-retry';

/**
 * Downloads a capture's photo again. The device fetches and keeps it, and
 * every other photo that did not load tries again too.
 */
export function GetPhoto({ src }: { src: string }) {
  const [state, setState] = useState<'ready' | 'busy' | 'none' | 'failed'>(
    'ready',
  );
  async function get() {
    setState('busy');
    try {
      const reply = await fetch(src, { cache: 'reload' });
      if (!reply.ok) {
        setState(reply.status === 404 ? 'none' : 'failed');
        return;
      }
      // Read it to the end, so the picture is ready when it is shown.
      await reply.blob();
      setState('ready');
      retryPhotos();
    } catch {
      setState('failed');
    }
  }
  return (
    <div className="grid justify-items-start gap-1">
      {state !== 'none' && (
        <Button
          size="sm"
          variant="outline"
          disabled={state === 'busy'}
          onClick={() => void get()}
        >
          <DownloadSimple aria-hidden="true" />
          {state === 'busy' ? 'Getting photo…' : 'Get photo'}
        </Button>
      )}
      <span role="status" className="text-muted-foreground empty:hidden">
        {state === 'none'
          ? 'This capture has no photo on TONE3000.'
          : state === 'failed'
            ? 'Could not get the photo. Check that the device is online and signed in to TONE3000, then try again.'
            : ''}
      </span>
    </div>
  );
}
