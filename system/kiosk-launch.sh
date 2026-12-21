#!/bin/bash
# Launches the kiosk Electron app fullscreen under cage (Wayland kiosk compositor).
# Default: runs once, falls through to the console on exit.
# Lockdown mode (/etc/kiosk-lockdown present): relaunches forever on exit/crash.

export XDG_RUNTIME_DIR="/run/user/$(id -u)"
mkdir -p "$XDG_RUNTIME_DIR"
chmod 700 "$XDG_RUNTIME_DIR"

APP_DIR="/opt/kiosk-app"
ELECTRON_BIN="$APP_DIR/node_modules/.bin/electron"

cd "$APP_DIR"

if [ -f /etc/kiosk-lockdown ]; then
  while true; do
    cage -- "$ELECTRON_BIN" . --no-sandbox --ozone-platform=wayland
    sleep 1
  done
else
  cage -- "$ELECTRON_BIN" . --no-sandbox --ozone-platform=wayland
fi
