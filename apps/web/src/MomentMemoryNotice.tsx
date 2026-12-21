// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

export function MomentMemoryNotice({ uri }: { uri?: string | null }) {
  if (!uri?.startsWith('urn:oxidal:plugin:moment#')) return null;
  return (
    <p className="text-sm text-muted-foreground">
      The caught loop lives in memory. Removing Moment or restarting the device
      clears it. Saving or exporting a preset keeps the control settings only.
      At full Clock, Moment holds four seconds. Turn Catch off to release the
      loop. It still plays when Mix is zero.
    </p>
  );
}
