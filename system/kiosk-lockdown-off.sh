#!/bin/bash
set -e
sudo rm -f /etc/kiosk-lockdown
for n in 2 3 4 5 6; do
  sudo systemctl unmask "getty@tty${n}.service" 2>/dev/null || true
  sudo systemctl start "getty@tty${n}.service" 2>/dev/null || true
done
echo "Kiosk lockdown DISABLED. Exiting the app now returns you to the console."
