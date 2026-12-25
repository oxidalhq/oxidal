// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Message } from './generated/contract';

/** What a switch sent, in the words MIDI pedals use. */
export const messageText = (message: Message) =>
  message.kind === 'program'
    ? `Program ${message.program + 1}`
    : `CC ${message.controller} · value ${message.value}`;
