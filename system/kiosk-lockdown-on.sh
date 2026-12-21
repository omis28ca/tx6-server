#!/bin/bash
# Enable kiosk lockdown: app auto-relaunches on exit, and other VTs are masked
# so Ctrl+Alt+F2..F6 can't be used to escape to another console. SSH is unaffected.
set -e
sudo touch /etc/kiosk-lockdown
for n in 2 3 4 5 6; do
  sudo systemctl mask --now "getty@tty${n}.service" 2>/dev/null || true
done
echo "Kiosk lockdown ENABLED. The app will auto-relaunch on exit and other VTs are masked."
echo "SSH access is unaffected."
