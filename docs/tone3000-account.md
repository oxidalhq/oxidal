# Connect a TONE3000 account

You can use local presets, NAM captures and IRs offline. Connect an account
when you want to browse and download models from TONE3000.

1. Open **Settings → Accounts → TONE3000**.
2. Enter your application's publishable client ID and choose **Sign in to TONE3000**.
   Keep the secret key private.
3. Open the displayed provider link and enter the code. The device needs internet
   access while it waits for authorization.
4. Return to Oxidal. The connection status updates when authorization completes.

The account card uses the same pattern as Storybook, with actual device state.
It shows the issued verification link, code and expiry, offers Cancel while waiting,
and keeps expired/error and reconnecting states visible. Reset connection clears
an unsuccessful session. The device API does not return a user name, so a completed
connection says signed in on this device. Account tokens never reach the browser.
If Library sent you here, its return action appears after sign-in.

## Catalog selection

- Use **Library** to download a model for later.
- Use **Change model** on a supported running block to audition a capture or IR.
- Save a copy after auditioning if you want to recall the new tone offline.

### Images and details

A tone may include a description and a creator image. The browser requests the signed-in profile image at `/api/v1/tone3000/profile/image` and creator images at `/api/v1/tone3000/tones/{id}/creator-image`. The device resolves these from the provider account or tone. The browser never supplies a remote image address. Older captures can omit both fields. Keep the creator name and any supplied profile link visible if an image is unavailable.

### Find more on TONE3000

Library › TONE3000 and **Change** in the Rig offer **Open TONE3000**. It opens
TONE3000's own catalogue page (its Select flow) with all its filters, in a
window over Oxidal, or in a tab on a phone. In **Change** the catalogue only
shows gear and formats that fit the block.

- The first time, sign in to TONE3000 in that window. The browser remembers it.
- The page returns to `/tone3000-picked.html` on this device, which passes the
  picked tone's number to the Oxidal tab that opened it and closes. The tab
  only accepts the pick it asked for.
- The device downloads the tone with its existing sign-in. The one-time code
  TONE3000 adds to the return address is never used and is dropped from it.
- In **Change**, the picked capture plays at once. If the sheet closes while
  another capture is playing, the picked one is deleted again, unless a preset
  uses it. In Library the picked capture is kept.
- If the browser blocks the window, **Open in a tab** opens the same page.
- The return address must be allowed for the publishable key. TONE3000 allows
  any return address while none is registered for the key.

If TONE3000 supplies a creator profile URL on the tone's user record, Oxidal
shows it in tone details. Only HTTPS profile links on TONE3000 are accepted.
Downloaded model metadata keeps the supplied link available offline.

## Disconnect or move to another device

**Sign out** clears the saved account tokens on this device. Local files
remain available and playback continues. Tokens are stored on the device with
owner-only file permissions and are excluded from library backups.

## References

- [TONE3000 API documentation](https://www.tone3000.com/api)
- [TONE3000 API terms](https://www.tone3000.com/api/terms)
- [Account and provider implementation](../crates/oxidal-api/src/provider)
- [Local library](library.md)
