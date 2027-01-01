// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

export const OPEN_TOOL_EVENT = 'oxidal-open-tool';

/** The tools kept in the dock beside every screen. */
export type ToolId =
  'player' | 'stems' | 'sheet' | 'setlist' | 'tuner' | 'venue';

export type DockToolId = ToolId | 'library';
export type ToolRequest =
  | DockToolId
  | {
      id: DockToolId;
      side: 'left' | 'right';
    }
  | DockToolId[];

/**
 * Opens a docked tool from anywhere, such as the capsule's now-playing part
 * or a phone's mini player opening the Player. The dock owns where it shows.
 */
export function requestTool(id: DockToolId, side?: 'left' | 'right') {
  window.dispatchEvent(
    new CustomEvent<ToolRequest>(OPEN_TOOL_EVENT, {
      detail: side ? { id, side } : id,
    }),
  );
}

/** Opens several tools at once. A phone shows the first; the rest are its tabs. */
export function requestTools(ids: DockToolId[]) {
  if (!ids.length) return;
  window.dispatchEvent(
    new CustomEvent<ToolRequest>(OPEN_TOOL_EVENT, { detail: ids }),
  );
}
