# Kiosk app — dev notes

Electron app that shows hardware/network info and lets you change Wi-Fi, running
fullscreen under `cage` (a minimal Wayland kiosk compositor — there is no desktop
environment installed on this box).

## Where everything lives

| What | Path |
|---|---|
| App code (Electron) | `/opt/kiosk-app/` — `main.js` (main process + IPC), `preload.js` (context bridge), `index.html` + `renderer.js` (UI). Owned by `user`, no build step — edit and relaunch. |
| Electron runtime | `/opt/kiosk-app/node_modules/` (installed via `npm install` as `user`) |
| Wi-Fi apply helper (root-only) | `/usr/local/bin/kiosk-wifi-set.sh` — writes `/etc/netplan/20-wifi.yaml`, runs `netplan apply`. Called via `sudo` from `main.js`; password passed on stdin, never as an arg. |
| Launcher | `/usr/local/bin/kiosk-launch.sh` — runs `cage -- electron .`; loops forever if `/etc/kiosk-lockdown` exists, else runs once. |
| Lockdown toggle | `/usr/local/sbin/kiosk-lockdown-on` / `kiosk-lockdown-off` |
| Boot hook | bottom of `/home/user/.profile`, guarded to tty1-console-only (never fires over SSH) |
| Autologin | `/etc/systemd/system/getty@tty1.service.d/autologin.conf` |
| Flags | `/etc/kiosk-enabled` (kiosk-on-boot on/off), `/etc/kiosk-lockdown` (auto-relaunch + VT lock on/off) |
| Wi-Fi config | `/etc/netplan/20-wifi.yaml` (mode 600, root-only — has the password in plaintext) |

## Fastest way to iterate on the UI: develop off-device

This is a completely normal Electron app — the only TX6-specific code is the IPC
handlers in `main.js` (reading `/sys/class/thermal/...`, calling `iw`, calling the
sudo wifi helper). Everything else is plain HTML/CSS/JS. For UI work:

```
# on your laptop
scp -r user@<device-ip>:/opt/kiosk-app ./kiosk-app   # or git, if you set up a repo
cd kiosk-app
npm install
npm start     # normal windowed Electron on your desktop, full devtools
```

The hardware-specific calls will just return `n/a`/empty off-device — harmless.
Once you're happy with the UI, copy the changed files back to `/opt/kiosk-app/`
on the device.

## Testing on the actual hardware, without rebooting each time

The kiosk is normally glued to the physical console (tty1) via autologin, but you
can take it over from SSH directly — `seatd` is installed and running, so an SSH
session can grab the display too (it just can't run at the same time as the
console instance; only one process can hold the DRM device).

```bash
# stop whatever's currently on screen
pkill -f cage

# relaunch by hand, same way the real boot does it, output visible in your SSH session
export XDG_RUNTIME_DIR=/run/user/1000
mkdir -p "$XDG_RUNTIME_DIR"; chmod 700 "$XDG_RUNTIME_DIR"
cd /opt/kiosk-app
cage -- ./node_modules/.bin/electron . --no-sandbox --ozone-platform=wayland
```

This blocks in your SSH session and prints Electron/Chromium stdout+stderr
directly — much more useful for debugging than digging through logs. Ctrl+C
to stop it, edit files, run again. Exiting the app normally (its own "Exit to
Console" button, or `app.quit()`) returns you to the shell cleanly either way.

To grab a screenshot of what's on screen (e.g. to check over SSH without a
monitor handy):
```bash
export XDG_RUNTIME_DIR=/run/user/1000 WAYLAND_DISPLAY=wayland-0
grim /tmp/shot.png
```
(`WAYLAND_DISPLAY` may differ if something else already grabbed `wayland-0` —
check `ls $XDG_RUNTIME_DIR | grep wayland-`.)

When you're done testing by hand and want the console autologin session to
pick the app back up, just log into tty1 (physically, or leave it — it already
re-runs `kiosk-launch.sh` the next time that shell starts, e.g. on reboot).

## Permanent changes

Just edit the files in `/opt/kiosk-app/` in place — no build/compile step, no
service to restart. The next time `cage -- electron .` launches (next reboot,
or next manual run) it picks up the new code. Consider putting `/opt/kiosk-app`
under git for change tracking; there's no repo there yet.

## Gotchas / things that bit us during setup

- **`cage` only manages one fullscreen client.** It is not a window manager —
  don't expect floating windows, multiple windows, or a detached DevTools
  window to behave normally under it. Do DevTools-heavy work off-device (see
  above) instead.
- **Electron/Chromium needs real shared libs** (`libnss3`, `libgtk-3-0t64`,
  `libatk...`, etc.) beyond what a minimal server image ships with. They're
  already installed; if you ever rebuild the image from scratch, re-install
  them (`ldd node_modules/electron/dist/electron | grep 'not found'` tells you
  exactly what's missing).
- **The Wi-Fi helper is the only thing that needs root**, and it's invoked
  narrowly (`sudo /usr/local/bin/kiosk-wifi-set.sh <ssid>` with the password
  piped via stdin, not as a CLI arg) specifically so the password never shows
  up in `ps`. Keep new privileged operations scoped the same way rather than
  running the whole Electron process as root.
- **Any change to `/etc/kiosk-enabled`, `/etc/kiosk-lockdown`, autologin, or
  `.profile` only takes effect on the next login/boot of tty1** — not
  retroactively on the one currently running.
