# Run Oxidal OS from a card or USB drive

Oxidal OS is a small system that only runs Oxidal. It starts from its own card
or USB drive.

> In development. Started in an emulator, not yet on a real Pi or PC.

**Use a spare card or drive of 8 GB or more. Writing erases everything on it.**

## 1. Download

1. Sign in to GitHub and open
   [Platform builds](https://github.com/oxidalhq/oxidal/actions/workflows/platform.yml).
2. Open the newest run with a green tick.
3. Under **Artifacts**, click the file for your computer, then unzip it:

| Computer                  | File                   |
| ------------------------- | ---------------------- |
| Raspberry Pi 5            | `oxidal-os-rpi5-arm64` |
| Intel or AMD laptop or PC | `oxidal-os-pc-amd64`   |

GitHub keeps each file for 14 days.

## 2. Write it

1. Open [Raspberry Pi Imager](https://www.raspberrypi.com/software/). It also
   writes the PC image.
2. For the device, choose **Raspberry Pi 5**, or **No filtering** for a PC.
3. Choose **Use custom**, then the file that ends in `.img.xz`.
4. Choose your spare card or USB drive.
5. If it offers to customise the settings, say **No**.

## 3. Start it

- **Pi:** put the card in and connect power.
- **PC:** plug in the USB drive, switch the PC on and open its start-up menu,
  often with F12, F10 or Esc. Choose the USB drive. The PC's own drive is not
  mounted or changed.

The first start takes a few minutes. It makes passwords for this device and shows
them on a connected screen.

**No screen?** Wait five minutes and switch the device off. Put the card or drive
in another computer and open `oxidal-passwords.txt` on the small drive that
appears. Delete the file after you copy the passwords.

## 4. Open Oxidal

1. On your phone, join the Oxidal hotspot with the password from the list.
2. Open `https://10.42.0.1` and sign in. Your browser warns about the certificate
   the first time.
3. Follow the [setup guide](first-setup.md).

**No hotspot?** Some PC Wi-Fi adapters cannot make one. Connect a network cable
and open `https://oxidal.local` from a computer on the same network.

Setup first asks which country you are in, because Wi-Fi rules differ. Until you
answer, the hotspot uses New Zealand's rules.

## Build your own from Ubuntu

This makes the same small system for a PC from Ubuntu 26.04 packages. We do not
offer it as a download, because Canonical's
[policy](https://canonical.com/legal/intellectual-property-policy) limits sharing
a changed Ubuntu. Keep the result for yourself.

**You need** Docker, Git and about 15 GB of free space. Download
`oxidal-deb-amd64` to your **Downloads** folder as in step 1, without unzipping
it. Then paste:

```sh
git clone --depth 1 https://github.com/oxidalhq/oxidal.git
cd oxidal
sh os/images/ubuntu/build.sh ~/Downloads/oxidal-deb-amd64.zip
```

The last line shows the finished file. Write it as in step 2.
