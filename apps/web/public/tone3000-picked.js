// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

/* global window, document, URLSearchParams, BroadcastChannel, setTimeout */
// TONE3000's Select page returns here with the picked tone's number, or
// canceled=true when its window was closed. Pass that to the Oxidal tab that
// opened TONE3000 (it checks `state`), then close this window.
// See docs/tone3000-account.md.
(() => {
  const query = new URLSearchParams(window.location.search);
  const tone = Number(query.get('tone_id'));
  const pick = {
    kind: 'oxidal-tone3000-pick',
    state: query.get('state') ?? '',
    tone: Number.isSafeInteger(tone) && tone > 0 ? tone : null,
    canceled: query.get('canceled') === 'true',
    error: query.get('error'),
  };
  // The address also holds a one-time TONE3000 sign-in code. Oxidal does not
  // use it, so it is dropped from the address and the history.
  window.history.replaceState(null, '', window.location.pathname);
  try {
    const channel = new BroadcastChannel('oxidal-tone3000');
    channel.postMessage(pick);
    channel.close();
  } catch {
    // Older browsers: the message to the opener below still arrives.
  }
  try {
    window.opener?.postMessage(pick, window.location.origin);
  } catch {
    // The opener is gone; the channel above still reaches other Oxidal tabs.
  }
  const message = document.getElementById('message');
  if (message)
    message.textContent = pick.tone
      ? 'Picked. You can close this and go back to Oxidal.'
      : 'You can close this and go back to Oxidal.';
  setTimeout(() => window.close(), 150);
})();
