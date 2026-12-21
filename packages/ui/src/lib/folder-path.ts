// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

/** A folder path as it reads: "Pack › 57". */
export const folderLabel = (path: string) => path.split('/').join(' › ');

/**
 * Each folder by the shortest end of its path that no other folder shares,
 * so a pack's microphone folders read "57", "121" rather than the same long
 * pack name each time.
 */
export function shortFolderLabels(paths: string[]): Map<string, string> {
  const parts = paths.map((path) => path.split('/'));
  const labels = new Map<string, string>();
  paths.forEach((path, i) => {
    const own = path.split('/');
    let take = 1;
    while (
      take < own.length &&
      parts.some(
        (other, j) =>
          j !== i &&
          other.slice(-take).join('/') === own.slice(-take).join('/'),
      )
    )
      take++;
    labels.set(path, own.slice(-take).join(' › '));
  });
  return labels;
}
