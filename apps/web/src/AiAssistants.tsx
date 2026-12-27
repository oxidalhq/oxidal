// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useCallback, useEffect, useState } from 'react';

import { Button } from '@oxidal/design-system/components/button';
import { useConfirm } from '@oxidal/design-system/components/confirm';
import { AiAssistants as AiAssistantsPattern } from '@oxidal/design-system/patterns/ai-assistants';
import { SettingNotice } from '@oxidal/design-system/patterns/settings-page';

import {
  assistants as request,
  type AssistantsCommand,
  type AssistantsState,
  deviceCertificate,
  deviceNetwork,
} from './api';
import { assistantAddresses, usedAgo } from './assistantConnection';

/** Settings › AI assistants, with the keys and switch that the device holds.
 * @see docs/ai-assistants.md
 */
export function AiAssistants({ onCertificate }: { onCertificate: () => void }) {
  const [state, setState] = useState<AssistantsState | null>(null);
  const [readAt, setReadAt] = useState(0);
  const [problem, setProblem] = useState('');
  const [addresses, setAddresses] = useState(() =>
    assistantAddresses(window.location, [], []),
  );
  const { ask, dialog } = useConfirm();
  const read = useCallback(
    () =>
      request().then(
        (next) => {
          setState(next);
          setReadAt(Date.now());
          setProblem('');
        },
        () => setProblem('Oxidal did not answer.'),
      ),
    [],
  );
  useEffect(() => {
    void read();
    // Shows a program as connected soon after its first request.
    const timer = setInterval(() => {
      if (!document.hidden) void read();
    }, 3000);
    return () => clearInterval(timer);
  }, [read]);
  useEffect(() => {
    let active = true;
    void Promise.all([
      deviceCertificate().then(
        (certificate) => certificate.server_names,
        () => [],
      ),
      deviceNetwork().then(
        (network) => network.interfaces.flatMap((each) => each.addresses ?? []),
        () => [],
      ),
    ]).then(([covered, local]) => {
      if (active)
        setAddresses(assistantAddresses(window.location, covered, local));
    });
    return () => {
      active = false;
    };
  }, []);
  const change = async (command: AssistantsCommand) => {
    const next = await request(command);
    setState({ ...next, key: undefined });
    return next;
  };
  const attempt = (command: AssistantsCommand) =>
    void change(command).then(
      () => setProblem(''),
      () => setProblem('That was not saved. Try again.'),
    );
  return (
    <>
      {problem && (
        <SettingNotice
          tone="warning"
          action={
            <Button size="sm" variant="outline" onClick={() => void read()}>
              Read again
            </Button>
          }
        >
          {problem}
        </SettingNotice>
      )}
      {state ? (
        <AiAssistantsPattern
          enabled={state.enabled}
          onEnabledChange={(on) => attempt({ action: 'enable', on })}
          assistants={state.assistants.map(({ last_used_ms, ...each }) => ({
            ...each,
            lastUsed:
              last_used_ms == null ? undefined : usedAgo(last_used_ms, readAt),
          }))}
          addresses={addresses}
          onCreate={async (choice) => {
            const next = await change({ action: 'add', ...choice });
            const added = next.assistants.at(-1);
            if (!next.key || !added) throw new Error('No key');
            return { id: added.id, key: next.key };
          }}
          onRemove={async (assistant) => {
            const yes = await ask({
              title: `Remove ${assistant.name}?`,
              body: 'It loses access at once. Presets it made stay in Mine.',
              confirm: 'Remove',
              destructive: true,
            });
            if (yes) attempt({ action: 'remove', id: assistant.id });
          }}
          onCertificate={onCertificate}
        />
      ) : (
        !problem && <SettingNotice live>Reading AI assistants…</SettingNotice>
      )}
      {dialog}
    </>
  );
}
