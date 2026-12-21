// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

export function modelFileFormat(file: File) {
  if (!/\.(nam|wav)$/i.test(file.name))
    throw new Error('Choose .nam captures or .wav IRs');
  if (!file.size || file.size > 32 * 1024 * 1024)
    throw new Error('Each file must contain 1 byte to 32 MB');
  return /\.nam$/i.test(file.name) ? 'nam' : 'ir';
}

// A referenced capture is not playable just because its preset parsed.
export function needsModelFiles(preset: {
  block_count: number;
  embedded_bytes: number;
}) {
  return preset.block_count > 0 && preset.embedded_bytes === 0;
}

export const missingModelAdvice =
  'No model files are bundled. Load the captures in the TONE3000 plugin, then export again with the models included.';
