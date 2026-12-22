#!/bin/bash
# tx6-flash.sh - Flash this folder's TX6 Armbian image onto a target board's
# eMMC over USB FEL mode. Run from a Linux environment with direct USB access
# to the target (WSL2 + usbipd-win, a Linux VM, or a live USB), with
# sunxi-tools, partclone, and expect installed:
#   sudo apt install sunxi-tools partclone expect
#
# What this script automates vs. what stays manual:
#   - FEL detection and FEL-booting U-Boot onto the target: automated.
#   - The one-time U-Boot console interaction to confirm the eMMC's `mmc`
#     index and start USB mass-storage mode: left as a manual step you do
#     over a serial console, since that index can vary board to board and
#     is far safer to eyeball once than to guess programmatically.
#   - Detecting the resulting USB disk, confirming it, writing the boot
#     region, and restoring the root filesystem: automated, with a
#     size-based sanity check and an explicit typed confirmation before
#     anything destructive happens.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BOOT_IMG="$SCRIPT_DIR/boot-region.img"
UBOOT_BIN="$SCRIPT_DIR/u-boot-sunxi-with-spl.bin"
ROOTFS_GZ="$SCRIPT_DIR/rootfs.pcl.gz"

TARGET_DEV=""
YES=0
SKIP_FEL=0

usage() {
  cat <<'EOF'
Usage: tx6-flash.sh [--target /dev/sdX] [--yes] [--skip-fel]

  --target /dev/sdX  Block device for the target's eMMC (once it's in USB
                     mass-storage mode). Skips auto-detection.
  --yes              Skip the final typed confirmation before writing.
  --skip-fel         Skip the FEL-boot step (use if you already FEL-booted
                     U-Boot and are past that point).

Run with no arguments to go through the whole flow interactively.
EOF
  exit 1
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --target) TARGET_DEV="$2"; shift 2 ;;
    --yes) YES=1; shift ;;
    --skip-fel) SKIP_FEL=1; shift ;;
    -h|--help) usage ;;
    *) echo "Unknown argument: $1" >&2; usage ;;
  esac
done

need() { command -v "$1" >/dev/null 2>&1 || { echo "Missing required tool: $1 (sudo apt install $2)" >&2; exit 1; }; }

for f in "$BOOT_IMG" "$ROOTFS_GZ"; do
  [[ -f "$f" ]] || { echo "Missing required file: $f - run this script from the folder it was built in." >&2; exit 1; }
done

need partclone.restore partclone

### Phase 1: FEL-boot U-Boot onto the target ##############################

if [[ "$SKIP_FEL" -ne 1 ]]; then
  need sunxi-fel sunxi-tools
  [[ -f "$UBOOT_BIN" ]] || { echo "Missing required file: $UBOOT_BIN" >&2; exit 1; }

  echo "==> Checking for a target board in FEL mode (hold its recovery button through power-on, USB-A-to-A cable connected)..."
  if ! sunxi-fel ver >/dev/null 2>&1; then
    echo "No FEL device detected. Put the target in FEL mode and connect it, then re-run this script." >&2
    exit 1
  fi
  sunxi-fel ver

  echo "==> FEL-booting U-Boot on the target..."
  sunxi-fel uboot "$UBOOT_BIN"
  echo "    Done - U-Boot is now running from the target's DRAM (nothing written to its eMMC yet)."
else
  echo "==> Skipping FEL-boot step (--skip-fel)."
fi

### Phase 2: manual step - confirm eMMC index, start USB mass storage ######

cat <<'EOF'

==> Over your serial console (115200 8N1) connected to the target's UART,
    at the U-Boot "=>" prompt, run:

        mmc list

    to see the available mmc devices, then start USB mass-storage mode on
    whichever index is the eMMC (not an SD slot):

        ums 0 mmc <index>

    The target will then show up as a plain USB disk on this machine.
EOF
read -r -p "Press Enter once 'ums 0 mmc <index>' is running and the disk has appeared... "

### Phase 3: detect / confirm the target block device ######################

if [[ -z "$TARGET_DEV" ]]; then
  echo "==> Looking for a whole-disk USB device sized like this board's eMMC (10-20 GiB)..."
  CANDIDATES=()
  while read -r name bytes; do
    gib=$((bytes / 1024 / 1024 / 1024))
    if (( gib >= 10 && gib <= 20 )); then
      CANDIDATES+=("/dev/$name|${gib}GiB")
    fi
  done < <(lsblk -ndbo NAME,SIZE -d 2>/dev/null)

  if [[ ${#CANDIDATES[@]} -eq 0 ]]; then
    echo "No matching device found. Run 'lsblk' yourself to check, then re-run with --target /dev/sdX --skip-fel." >&2
    exit 1
  elif [[ ${#CANDIDATES[@]} -gt 1 ]]; then
    echo "Multiple matching devices found - re-run with --target /dev/sdX --skip-fel to pick one:" >&2
    for c in "${CANDIDATES[@]}"; do echo "  ${c%%|*} (${c##*|})" >&2; done
    exit 1
  fi
  TARGET_DEV="${CANDIDATES[0]%%|*}"
fi

echo "==> Target device: $TARGET_DEV"
lsblk "$TARGET_DEV"

if [[ "$YES" -ne 1 ]]; then
  echo
  read -r -p "This will PERMANENTLY ERASE $TARGET_DEV. Type the device path exactly to confirm: " CONFIRM
  [[ "$CONFIRM" == "$TARGET_DEV" ]] || { echo "Confirmation did not match - aborting, nothing written." >&2; exit 1; }
fi

### Phase 4: write ###########################################################

echo "==> Writing boot region (MBR + U-Boot) to $TARGET_DEV..."
sudo dd if="$BOOT_IMG" of="$TARGET_DEV" bs=4M conv=fsync status=progress

echo "==> Re-reading partition table..."
sudo partprobe "$TARGET_DEV" 2>/dev/null || true
sleep 2

TARGET_PART="${TARGET_DEV}1"
if [[ ! -b "$TARGET_PART" ]]; then
  echo "Expected partition $TARGET_PART not found after partprobe." >&2
  echo "Check 'lsblk $TARGET_DEV' - you may need to unplug/replug the target, then run:" >&2
  echo "  gunzip -c '$ROOTFS_GZ' | sudo partclone.restore -s - -o <the partition>" >&2
  exit 1
fi

echo "==> Restoring root filesystem onto $TARGET_PART (several minutes)..."
gunzip -c "$ROOTFS_GZ" | sudo partclone.restore -s - -o "$TARGET_PART"

cat <<EOF

==> Done. Power off the target, disconnect the FEL/USB and serial cables,
    and power it on normally - it should boot the same Armbian + kiosk
    setup from its internal eMMC.
EOF
