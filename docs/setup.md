# Set up a Raspberry Pi 5

This guide takes you from a built image to your first sound. To build the
image, see [Build the Raspberry Pi image](../os/README.md#build-the-raspberry-pi-image).

## What you need

| Item                    | Notes                                                          |
| ----------------------- | -------------------------------------------------------------- |
| Raspberry Pi 5          | 8 GB is the tested model.                                      |
| SD card                 | 16 GB or larger, and fresh. Writing the image erases it.       |
| USB audio interface     | Tested with a Hotone Jogg.                                     |
| Phone, tablet or laptop | Any device with a current browser.                             |
| Your setup folder       | `.local/device-access/` from the image build. Keep it private. |

The setup folder holds `access.txt`, with the web, Wi-Fi and recovery
passwords for this one image, and `ca.crt`, the device's public certificate.
Do not use one image or one set of passwords on several devices.

## First start

```mermaid
flowchart LR
    A[Write image to card] --> B[Connect interface, power on]
    B --> C[Join the Oxidal hotspot]
    C --> D[Trust the certificate]
    D --> E[Sign in at oxidal.local]
    E --> F[Choose interface, pick a sound, start audio]
```

1. **Write the image** to the SD card. Do not add Raspberry Pi Imager
   customisations; the image is already configured.
2. **Connect** the USB audio interface and power on the Pi.
3. **Join the hotspot.** Its name and password are in `access.txt`. Your phone
   may show a welcome page with an **Open Oxidal** link. You can also plug in
   Ethernet.
4. **Trust the certificate.** Copy `ca.crt` to your phone or laptop and install
   it as a trusted certificate. On the hotspot you can download it from
   `http://10.42.0.1/certificate.crt`; compare its fingerprint with your
   original first. See [device certificate](device-service.md#device-certificate).
5. **Sign in.** Open `https://oxidal.local`, or `https://10.42.0.1` on the
   hotspot. The user name is `oxidal`, and the password is in `access.txt`.
6. **Make sound.** Follow the [first setup](first-setup.md) to choose your
   interface, check your guitar level and play a sound. Keep the output level
   low the first time.

The certificate covers `oxidal.local` and `10.42.0.1`. If you reach the device
by another address, such as one your router assigned, the browser will warn
that the name does not match. Do not turn certificate checking off.

## What the image includes

| Included                                          | Not included                                                  |
| ------------------------------------------------- | ------------------------------------------------------------- |
| Oxidal, its ten effects and the LittleFly plugin  | LV2 effect packs. Install them in **Settings → LV2 & stems**. |
| The list of Oxidal sounds                         | TONE3000 captures and presets                                 |
| HTTPS, a Wi-Fi hotspot, Ethernet and SSH recovery | Stem-splitter model files                                     |

The library starts empty. **Library → Oxidal sounds** lists every sound with
any capture or effect pack it needs. You do not need an
account or an internet connection to play sounds already on the device.

## Add stem splitting

The Pi image includes the splitter program. You can import existing stems
without a model. To split a song on the device, connect it to the internet
and open **Effects and stem splitting** during setup. You can return later
directly through **Settings → LV2 & stems**. The links above the install
buttons show the Demucs project on GitHub and the exact model files on
Hugging Face. Opening a source link does not start a download.

1. Under **Stem splitting**, choose **Install** beside **Four stems** or
   **Six stems**. Choose six if you want a separate guitar part.
2. Review the publisher’s terms and the Demucs author’s guidance. If your
   use is covered, select **My use fits these terms** and **Download and install**.
   Choose **Not now** to skip the download.
3. Wait for **Installed**, then open **Library → Stems**. One model is enough.

See [Splitter runtime](media.md#splitter-runtime) for file names and model terms.

## Play at power-on

Once a sound plays the way you want, choose
**Library → Mine → ⋯ → Play when Oxidal starts**. The device then starts that
sound by itself, with no browser connected. If start-up audio fails, the device
reports the error and does not switch to another interface. See
[audio setup](audio.md#what-plays-at-power-on).

## Join your home Wi-Fi

Open **Settings → Network**. Every change is a 90-second trial that you
confirm, so a wrong password cannot lock you out. See
[network, effect packs and power](device-service.md).

## Maintain the device

| Task                          | How                                                                   |
| ----------------------------- | --------------------------------------------------------------------- |
| Restart or shut down          | **Settings → Device**                                                 |
| Run a command or open a shell | **Settings → Maintenance**. See [browser terminal](debug-console.md). |
| Back up your sounds           | [Save or load a Library backup](library.md#library-backup).           |
| Protect the card from writes  | [Storage lock](storage-lock.md)                                       |
| Sign in over SSH              | User `oxidal-admin`, with the recovery password in `access.txt`.      |

## If something goes wrong

```sh
systemctl status oxidald nginx NetworkManager
journalctl -u oxidald -b
sudo systemctl restart oxidald
```

To stop a sound from playing at power-on when it prevents a clean start:

```sh
sudo systemctl stop oxidald
sudo rm -f /var/lib/oxidal/presets/boot-audio.json
sudo systemctl start oxidald
```

Stopping `oxidald` disconnects the interface. **Stop audio** in the interface
is different: it stops sound and leaves the editor running.

Back up `/var/lib/oxidal` before you replace an image. Oxidal has no automatic
update, rollback or power-loss recovery yet. If a card will not start, rebuild
the image and write the card again.
