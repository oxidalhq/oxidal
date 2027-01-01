# Network, effect packs and power

Oxidal has no screen, so you set up its network, install effect packs and turn
it off from the browser.

| Task                                   | Where to go                                   |
| -------------------------------------- | --------------------------------------------- |
| Connect Oxidal to Wi-Fi                | **Settings → Network**                        |
| Connect a phone straight to the device | [Hotspot welcome page](#hotspot-welcome-page) |
| Install or remove effect packs         | **Settings → LV2 & stems**                    |
| Restart or shut down                   | **Settings → Device**                         |
| Lock storage against writes            | [Storage lock](storage-lock.md)               |
| Download the device certificate        | [Device certificate](#device-certificate)     |

For first start and your passwords, follow
the [setup guide](setup.md).

## How it is built

```mermaid
flowchart LR
    Browser -->|HTTPS, signed in| Nginx[nginx]
    Nginx --> Daemon["oxidald (no privileges)"]
    Daemon -->|"/run/oxidal-device/control.sock"| Helper["oxidal-device-service (root)"]
    Helper --> NM[NetworkManager]
    Helper --> Apt[apt, ten fixed packages]
    Helper --> Power[systemctl reboot or poweroff]
    Helper --> Boot[Storage mode in the boot command line]
```

The daemon has no system privileges. A separate root service does the four
things that need them, and nothing else.

| Protection                 | What it means                                                                                                      |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Fixed commands only        | The service accepts typed network, power, pack and storage requests. There is no shell.                            |
| No caller-chosen programs  | A request cannot name a program, file path, package or command option.                                             |
| Caller checked             | The service checks the user ID on its socket and accepts only the daemon or root.                                  |
| Bounded requests           | Messages are limited to 64 KiB, and every read, write and command has a time limit.                                |
| Passwords kept out of view | Passwords are never logged or put on a command line. One is returned only when someone signed in presses **Show**. |

### Effect packs on your own Linux system

On Debian or Ubuntu, Oxidal does not manage your network, power or storage.
`oxidal-device-service --packs-only` handles only the effect-pack list, install
and remove requests, and refuses everything else. It uses the same socket,
caller check and ten fixed packages.

`os/config/oxidal-packs.service` runs it. The unit cannot run beside
`oxidal-device.service`, and the Pi image does not include it. It needs the
`oxidal-control` group, and `OXIDAL_DEVICE_SOCKET` set for the daemon.

On an ordinary Linux install, where `OXIDAL_DEVICE_SOCKET` is not set, the
daemon reports that network administration is unavailable and changes nothing
on the host.

## Join a Wi-Fi network

Every network change is a trial that you confirm. If you do not confirm, the
device goes back to how it was.

```mermaid
sequenceDiagram
    participant You
    participant Oxidal
    You->>Oxidal: Review, then Apply
    Oxidal->>Oxidal: Save the old profile and a checkpoint
    Oxidal->>Oxidal: Try the new connection
    Note over You,Oxidal: Your phone may disconnect here
    You->>Oxidal: Reconnect and choose Keep this connection
    Oxidal->>Oxidal: Check the link, then make it permanent
    Note over Oxidal: No confirmation within 90 seconds: restore the old profile
```

1. Open **Settings → Network**. Nearby networks are listed first. **Scan**
   refreshes the list.
2. Choose a network, or enter one by hand, and review the change. The review
   tells you whether your phone will disconnect.
3. Apply. Then reconnect your phone and open `https://oxidal.local`, or
   `https://10.42.0.1` on the hotspot.
4. Choose **Keep this connection** within 90 seconds.

- The 90 seconds include preparation, activation and confirmation.
- No confirmation, a failed connection, **Cancel** or a restart of the root
  service all restore the previous profile. If no Wi-Fi link returns, the
  device brings its hotspot back.
- One radio usually cannot keep the hotspot up while it joins a router.
- A record of the change in progress blocks a second change until the first
  is finished or undone.

| Network type                              | Status                                                         |
| ----------------------------------------- | -------------------------------------------------------------- |
| WPA2 Personal                             | Supported. The password is 8 to 63 printable ASCII characters. |
| Open networks                             | Supported when the network is currently advertised as open.    |
| Enterprise, WPA3-only and hidden networks | Not tested.                                                    |

**Saved networks.** A saved network reconnects with its stored password.
**Forget** removes an inactive network that Oxidal saved. It cannot remove the
hotspot or a connection another program created. Two saved networks with the
same name stay separate.

**Passwords.** Under **Passwords**, **Show** reveals the password of the hotspot
or a saved network, so you can connect another phone. It hides again after 30
seconds or when you leave the page, and you can show it again any time. The
same list has the username and password for signing in to Oxidal. A card made
before Oxidal kept that password holds only a one-way code of it, which nobody
can read back. Use the `access.txt` in the folder from when you made the card.
AI assistants cannot read any of these passwords.

**Addresses.** The device service reads public addresses, the hotspot name and
channel, and managed Wi-Fi names through NetworkManager. A restricted audio
service account may have no system bus access. The API preserves the helper's
result and only tries its own read for older helpers. The Network screen shows up to eight IPv4 addresses for each
interface. If they cannot be read, the screen says so and never shows an old
address as current. The device certificate covers only `oxidal.local` and
`10.42.0.1`, so a browser will warn about a router-assigned address.

## Hotspot

Under the hotspot settings, **Name and password** and **Country and channel**
change the hotspot. It
stays on the 2.4 GHz band and keeps its address. The same 90-second
confirmation applies.

- The country must be in the system's country list and accepted by the kernel.
- A fixed channel must be allowed by the radio. Disabled, listen-only and
  radar channels are left out.
- The channel shown is the saved setting, not a measurement of the radio.

### When the hotspot turns on

Choose a setting under **Turn the hotspot on**.

| Setting                         | The hotspot is on                                 |
| ------------------------------- | ------------------------------------------------- |
| Always                          | All the time.                                     |
| Never                           | Never. You may need Ethernet to reach the device. |
| When Ethernet is disconnected   | When no cable is connected.                       |
| When home Wi-Fi is out of range | When your chosen home network is not in range.    |
| When no saved Wi-Fi is in range | When none of your saved networks is in range.     |

- "In range" means visible, not connected to the internet.
- The device acts only after two matching observations 30 seconds apart.
- A wrong password on a remembered network keeps the hotspot available.

### Keeping the hotspot available at a show

Select **Always** before the show, join the hotspot and confirm the change
within 90 seconds. If your phone warns about no internet, stay connected.
Open **https://10.42.0.1** once the phone has joined. That address cannot
fix a failed Wi-Fi join. After the show, restore your usual policy.

In automatic modes the device checks for hotspot clients every 15 seconds.
It gives a phone ten minutes from its last observed connection to rejoin before
trying remembered Wi-Fi. A very short connection can fall between checks.
Explicit network changes still take effect immediately.

### Getting back onto your Wi-Fi

The hotspot takes over when your Wi-Fi disappears, for example when the router
restarts. A single radio cannot scan while it broadcasts, so the device checks
for your network itself.

- On an unused hotspot, two to four minutes after it comes up, and only while no phone or
  laptop is joined to it, the device tries up to three saved networks.
- If one connects, the device is back on your Wi-Fi.
- If none does, the hotspot returns at once. The wait before the next try
  doubles each time, up to five minutes.
- Each try takes the hotspot down for a few seconds. A phone joining at that
  moment may need to retry.
- **Always**, **Never** and **When Ethernet is disconnected** without a cable
  leave the hotspot alone. **When home Wi-Fi is out of range** tries only the
  home network.

## Hotspot welcome page

When a phone joins the hotspot, it can show a welcome page with an
**Open Oxidal** link.

- The device answers the connection checks that Apple and Android phones make,
  and resolves `oxidal.local` itself. Other names are passed on as usual.
- The page is served over plain HTTP at `http://10.42.0.1/welcome`, only to
  devices on the hotspot. It offers the welcome text, the logo and the
  certificate download. It has no controls and takes no passwords.
- Whether the page appears on its own depends on the phone, its VPN and its
  private DNS settings. If it does not, open `https://oxidal.local` or
  `https://10.42.0.1` in a browser.
- An iPhone may ask whether to stay on a network without internet. Choose to
  stay.

How the welcome page appears on specific phones and e-paper readers has not
been tested on hardware.

## Device certificate

The interface uses HTTPS with a certificate authority made for your device.
Install that authority's public certificate on your phone or laptop to remove
the browser warning.

| Address                               | Reachable from          | Returns                      |
| ------------------------------------- | ----------------------- | ---------------------------- |
| `GET /api/v1/device/certificate`      | The signed-in interface | The public certificate (PEM) |
| `GET /api/v1/device/certificate.json` | The signed-in interface | Fingerprint and server names |
| `GET /certificate.crt`                | The hotspot, over HTTP  | The same certificate         |
| `GET /certificate.json`               | The hotspot, over HTTP  | The same details             |

Before you trust the certificate, compare its fingerprint with the original in
your setup folder, on a computer you trust:

```sh
openssl x509 -in /path/to/original-device-access/ca.crt -noout -fingerprint -sha256
```

A fingerprint shown over the same HTTP connection is a convenience, not proof.
For images made with `image.py`, the authority's private key stays in your setup
folder and is never on the device. With the `oxidal-web` package, the device
makes its own authority and renews its certificate. See
[HTTPS access](web-access.md#certificate).

## Effect packs

**Settings → LV2 & stems** installs and removes ten collections of LV2 effects from
Debian: Guitarix, Dragonfly Reverb, Calf, Invada, x42, MDA, SWH, FOMP, ZamAudio
and DISTRHO Ports. The list shows each pack's installed version, approximate
size and the number of plugins Oxidal can use. See the
[LV2 catalogue](lv2-plugins.md).

- The device needs an internet connection. A failed download is reported, not
  shown as an empty pack.
- One install or removal runs at a time, at low priority, with a 30-minute
  limit. You can leave the screen while it runs.
- Install and Remove are refused while audio is running.
- Removing a pack removes that package only. You can install it again.
- The browser can choose only from the ten packs. It cannot name a package.

Installing packages means the root service can write to the system and reach
the internet. Its systemd unit leaves out `NoNewPrivileges`, because apt must
switch to its own `_apt` account to download. The other protections in
[How it is built](#how-it-is-built) stay in force.

## Restart and shut down

**Settings → Device** restarts or shuts down the device after you confirm.

- The device shuts down in the normal way: the daemon stops, the audio workers
  clean up, and the power is not cut.
- A network change that is waiting for confirmation, or a pack install in
  progress, blocks the request.
- Save your edits first.
- "Accepted" means the request was made. The interface cannot prove that the
  device finished shutting down.

Changing the storage lock also needs a restart. That restart checks that the
mode you reviewed is still the one queued. See [storage lock](storage-lock.md).

## For developers

### API

| Address                                        | Purpose                                        |
| ---------------------------------------------- | ---------------------------------------------- |
| `GET` and `POST /api/v1/device/network`        | Read network state and send a network change.  |
| `POST /api/v1/device/password`                 | Read one saved password for someone signed in. |
| `GET /api/v1/packs`                            | List effect packs and the current job.         |
| `POST /api/v1/packs/{id}/install` or `/remove` | Start an install or removal.                   |
| `GET` and `PUT /api/v1/setup`                  | Read or save the first setup step.             |

Setup keeps its step in `setup.json` beside the presets, because the browser may
come back at another address after a Wi-Fi change. A missing or damaged file
only means setup starts from the beginning.

The `country` request changes the wireless country without restarting the
hotspot, so the browser stays connected and there is nothing to confirm. It goes
back if the radio refuses the country or the hotspot's fixed channel is not
allowed there. `hotspot_radio` changes the channel too, and restarts the hotspot.

The root service reports which newer requests it supports: `saved_connect`,
`open_join`, `hotspot_radio`, `country` and `guarded_power`. A daemon paired with an older
root service gets a clear "update the service" error for the ones it lacks.

### Updating the root service

`pnpm deploy:local device-service` updates the root service on a development
image. It needs the administrator password and briefly interrupts audio. Add
`--build-only` to build and review the archive first. See
[local deployment](../os/README.md#local-deployment).

- The installer accepts one ARM64 program at one fixed path.
- It refuses to run during a network change or a pack job.
- If the new service fails to start or to report its version, the installer
  puts the previous one back.

### Tests

| Command                       | Covers                                                                                                             |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `cargo test -p oxidal-device` | Message limits, passwords hidden from logs, the pack list, packs-only refusals, confirmation, expiry and recovery. |
| `cargo test -p oxidal-api`    | Hosts without the root service, strict requests, and passwords returned only by their own request.                 |
| Browser tests                 | Review, apply, reconnect and confirm, with a simulated network.                                                    |

To run against a real NetworkManager, use a disposable ARM64 container or
image, as root, with a system bus and NetworkManager already running:

```sh
cargo build --locked -p oxidal-device --bin oxidal-device-service
OXIDAL_TEST_DEVICE=1 OXIDAL_DEVICE_BINARY="$CARGO_TARGET_DIR/debug/oxidal-device-service" python3 -m unittest discover -s os/tests -p test_device.py -v
OXIDAL_TEST_DEVICE=1 cargo test --locked -p oxidal-device real_networkmanager_keyfile_roundtrip -- --ignored
```

This passed on NetworkManager 1.42.4.

### Not yet tested on hardware

- Switching one radio between hotspot and Wi-Fi.
- Hidden networks.
- Recovery when NetworkManager restarts during a change, or the radio
  disappears.
- Restart and shut down on a physical device.

### References

NetworkManager's
[checkpoint API](https://networkmanager.pages.freedesktop.org/NetworkManager/NetworkManager/gdbus-org.freedesktop.NetworkManager.html),
[checkpoint flags](https://www.networkmanager.dev/docs/api/latest/nm-dbus-types.html)
and
[nmcli](https://networkmanager.pages.freedesktop.org/NetworkManager/NetworkManager/nmcli.html).
