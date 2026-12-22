# tx6-server

Code running on a Tanix TX6 (Allwinner H6, Armbian/Ubuntu 26.04 arm64) set up as:

- A fullscreen Electron kiosk showing hardware/network info and Wi-Fi settings,
  booting directly to the display with no desktop environment (`cage`, a
  minimal Wayland kiosk compositor).
- A headless Node.js service managed by `pm2`.

The reference device now boots this entirely from its internal eMMC (no SD
card needed) — it was originally set up on an SD card, then moved over with
Armbian's built-in `armbian-install`, which overwrote the board's original
stock Android firmware (backed up separately, see `firmware/FLASHING.md`).

## Layout

| Dir | What |
|---|---|
| `kiosk-app/` | The Electron kiosk app. Deployed to `/opt/kiosk-app/` on the device. See `kiosk-app/README.md` for how it's wired up and how to develop on it. |
| `node-app/` | Placeholder headless Node server (Express), deployed to `/opt/node-app/` and run under `pm2` as `node-app`. Replace `server.js` with the real service; the `/health` endpoint shape is what the kiosk's "Node Service" card polls. |
| `system/` | The supporting shell scripts and systemd drop-in that make the kiosk boot automatically, as deployed on the device (not run from this repo — copy to the paths noted below if redeploying). |
| `firmware/` | Boot artifacts + a script (`tx6-flash.sh`) for flashing this exact setup onto a *different* TX6 board's eMMC over USB FEL mode, for deploying to additional units. See `firmware/FLASHING.md` — note it needs one more file (a ~1.1GB root filesystem image) that isn't in git; the doc says where to get it. |

## System files — deployed paths

| File | Deployed to |
|---|---|
| `system/kiosk-wifi-set.sh` | `/usr/local/bin/kiosk-wifi-set.sh` (root-only, mode 700 — writes `/etc/netplan/20-wifi.yaml` and applies it) |
| `system/kiosk-launch.sh` | `/usr/local/bin/kiosk-launch.sh` (runs `cage -- electron .`; loops forever if `/etc/kiosk-lockdown` exists) |
| `system/kiosk-lockdown-on.sh` | `/usr/local/sbin/kiosk-lockdown-on` |
| `system/kiosk-lockdown-off.sh` | `/usr/local/sbin/kiosk-lockdown-off` |
| `system/getty-tty1-autologin.conf` | `/etc/systemd/system/getty@tty1.service.d/autologin.conf` |

Boot flow: `multi-user.target` (text boot) → autologin as `user` on tty1 only →
a guarded block at the bottom of `/home/user/.profile` runs
`kiosk-launch.sh` → `cage` runs the Electron app fullscreen. Exiting the app
drops back to a normal console session unless `/etc/kiosk-lockdown` is set.

See `kiosk-app/README.md` for day-to-day development instructions (fastest
iteration is off-device with plain `npm start`, since it's a normal Electron
app).
