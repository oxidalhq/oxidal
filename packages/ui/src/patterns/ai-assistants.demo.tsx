// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useState } from 'react';

import { useConfirm } from '../components/ui/confirm';
import {
  AiAssistants,
  type Assistant,
  type AssistantAddress,
} from './ai-assistants';

const ADDRESSES: AssistantAddress[] = [
  {
    label: 'oxidal.local',
    url: 'https://oxidal.local/mcp',
    hint: 'Try this first. It keeps working when your router changes.',
    covered: true,
  },
  {
    label: '192.168.1.20',
    url: 'https://192.168.1.20/mcp',
    hint: 'If oxidal.local is not found. Your router can change it.',
    covered: false,
  },
  {
    label: '10.42.0.1',
    url: 'https://10.42.0.1/mcp',
    hint: "While that computer is on Oxidal's own hotspot.",
    covered: true,
  },
];

/** A stand-in for the device: the key shown here opens nothing. */
export function AiAssistantsDemo({
  on = false,
  start = [],
  connects = false,
}: {
  on?: boolean;
  start?: Assistant[];
  connects?: boolean;
}) {
  const [enabled, setEnabled] = useState(on);
  const [assistants, setAssistants] = useState(start);
  const { ask, dialog } = useConfirm();
  return (
    <>
      <AiAssistants
        enabled={enabled}
        onEnabledChange={setEnabled}
        assistants={assistants}
        addresses={ADDRESSES}
        onCreate={async (choice) => {
          const id = crypto.randomUUID();
          setAssistants((all) => [...all, { ...choice, id }]);
          // Stands in for the program's first request.
          if (connects)
            setTimeout(
              () =>
                setAssistants((all) =>
                  all.map((a) => (a.id === id ? { ...a, lastUsed: 'now' } : a)),
                ),
              1500,
            );
          return { id, key: 'oxidal_example-key-from-storybook' };
        }}
        onRemove={async (assistant) => {
          const yes = await ask({
            title: `Remove ${assistant.name}?`,
            body: 'It loses access at once. Presets it made stay in Mine.',
            confirm: 'Remove',
            destructive: true,
          });
          if (yes)
            setAssistants((all) => all.filter((a) => a.id !== assistant.id));
        }}
        onCertificate={() => {}}
      />
      {dialog}
    </>
  );
}
