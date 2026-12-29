// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.
import { useEffect, useState } from 'react';

import type { StemModel } from '../patterns/add-ons';
import { MODELS } from './setup-flow.fixtures';

export function useStemModelsDemo() {
  const [models, setModels] = useState(MODELS);
  const [download, setDownload] = useState<{
    mode: StemModel['mode'];
    done: number;
    total: number;
  }>();
  const mode = download?.mode;
  useEffect(() => {
    if (!mode) return;
    const tick = setInterval(
      () =>
        setDownload(
          (now) =>
            now && {
              ...now,
              done: Math.min(now.total, now.done + now.total / 10),
            },
        ),
      200,
    );
    const finish = setTimeout(() => {
      setDownload(undefined);
      setModels((all) =>
        all.map((model) =>
          model.mode === mode
            ? { ...model, installed: true, removable: true }
            : model,
        ),
      );
    }, 2200);
    return () => {
      clearInterval(tick);
      clearTimeout(finish);
    };
  }, [mode]);
  return {
    models,
    download,
    onInstall: (next: StemModel['mode']) =>
      setDownload({
        mode: next,
        done: 0,
        total: models.find((model) => model.mode === next)!.bytes,
      }),
    onRemove: (next: StemModel['mode']) => {
      setDownload(undefined);
      setModels((all) =>
        all.map((model) =>
          model.mode === next
            ? { ...model, installed: false, removable: false }
            : model,
        ),
      );
    },
  };
}
