// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { AssistantAddress } from '@oxidal/design-system/patterns/ai-assistants';

const HOTSPOT = '10.42.0.1';

/**
 * Every address that programs can use, best first. `covered` holds the names in
 * the device certificate; without one, only the page's own address is known.
 */
export function assistantAddresses(
  page: { origin: string; protocol: string; port: string },
  covered: readonly string[],
  local: readonly string[],
): AssistantAddress[] {
  const own = {
    label: page.origin.replace(/^https?:\/\//, ''),
    url: `${page.origin}/mcp`,
    hint: 'The address of this page.',
    covered: true,
  };
  if (page.protocol !== 'https:' || !covered.length) return [own];
  const at = (host: string, hint: string): AssistantAddress => ({
    label: host,
    url: `https://${host}${page.port ? `:${page.port}` : ''}/mcp`,
    hint,
    covered: covered.includes(host),
  });
  const name = covered.find((host) => host.endsWith('.local'));
  return [
    ...(name
      ? [at(name, 'Try this first. It keeps working when your router changes.')]
      : []),
    ...local
      .filter((address) => address !== HOTSPOT)
      .map((address) =>
        at(
          address,
          `If ${name ?? 'the name'} is not found. Your router can change it.`,
        ),
      ),
    ...(covered.includes(HOTSPOT)
      ? [at(HOTSPOT, "While that computer is on Oxidal's own hotspot.")]
      : []),
  ];
}

/** "5 minutes ago"; the device's clock may be slightly ahead of this one. */
export function usedAgo(then: number, now: number): string {
  const minutes = Math.floor(Math.max(0, now - then) / 60_000);
  if (minutes < 1) return 'just now';
  const words = new Intl.RelativeTimeFormat('en', { numeric: 'always' });
  if (minutes < 60) return words.format(-minutes, 'minute');
  if (minutes < 60 * 24) return words.format(-Math.floor(minutes / 60), 'hour');
  return words.format(-Math.floor(minutes / 60 / 24), 'day');
}
