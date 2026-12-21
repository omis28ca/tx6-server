#!/bin/bash
# Usage: kiosk-wifi-set.sh <ssid>   (password read from stdin)
set -euo pipefail

SSID="${1:-}"
if [ -z "$SSID" ]; then
  echo "usage: $0 <ssid>  (password on stdin)" >&2
  exit 1
fi

PASSWORD="$(cat -)"

yaml_escape() {
  # escape backslash and double-quote for a YAML double-quoted scalar
  printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g'
}

SSID_ESC="$(yaml_escape "$SSID")"
PASS_ESC="$(yaml_escape "$PASSWORD")"

cat > /etc/netplan/20-wifi.yaml <<EOF
network:
  version: 2
  renderer: networkd
  wifis:
    wlan0:
      dhcp4: true
      dhcp6: true
      access-points:
        "${SSID_ESC}":
          password: "${PASS_ESC}"
EOF

chmod 600 /etc/netplan/20-wifi.yaml
netplan generate
netplan apply
