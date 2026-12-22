# Flashing this image onto another TX6 board's eMMC via FEL

## What's in this folder

| File | What it is | Confidence |
|---|---|---|
| `boot-region.img` | Raw bytes 0–4194303 (sectors 0–8191) of the source device's SD card: the MBR/partition table **and** the U-Boot SPL+proper (sunxi puts U-Boot at sector 16 / byte 8192). Goes straight onto the target's eMMC starting at sector 0. | Extracted directly from the live, working source device — verified (starts with the correct MBR; the U-Boot portion verified below). |
| `u-boot-sunxi-with-spl.bin` | Just the U-Boot portion of the above (same bytes, from offset 8192 onward) — this is what you hand to `sunxi-fel` to FEL-boot the target. | Verified: starts with the `eGON.BT0` magic header, the correct signature for a sunxi SPL image. |
| `rootfs.pcl.gz` | A `partclone` image (gzip-compressed) of the root ext4 filesystem — only the ~3GB actually in use, not the full 15GB card. | Verified: cloned successfully, no partclone errors. |
| `partition-table.txt` | `sfdisk -d` dump of the source partition table, for reference. Not strictly needed for restore — `boot-region.img` already contains this MBR — but useful if you ever need to recreate it by hand. |
| `tx6-flash.sh` | Automates everything below except the one step that genuinely needs a human watching a serial console (confirming the eMMC's `mmc` index and starting USB mass-storage mode). Run it with no arguments and follow its prompts. |

### Why not OpenixSuit / PhoenixSuit?

Those tools flash the legacy Allwinner **IMAGEWTY** firmware container (`boot0` + `eGON`-wrapped U-Boot + `script.fex` partition table) — the format this board's *original stock Android firmware* used (see `W:\tanix-tx6-qplus219\` for that backup). Checked directly against the [OpenixSuit](https://github.com/YuzukiTsuru/OpenixSuit) and [OpenixCLI](https://github.com/YuzukiTsuru/OpenixCLI) READMEs: both only document converting an IMAGEWTY package *to* raw components, and flashing a complete pre-built IMAGEWTY package — there's no documented path to pack a generic/mainline-U-Boot Linux image (like this Armbian build) *into* IMAGEWTY in the first place. `sunxi-fel` (used below) is the correct, standard open-source tool for flashing mainline U-Boot/Armbian onto Allwinner boards via FEL.

**Important caveat:** the first three files above are solid, verified artifacts pulled from the real running device. The step-by-step FEL+UMS procedure below is the standard, documented way this is done for Allwinner/sunxi boards — but I don't have a second TX6 board here to test the full end-to-end flash against, so treat the procedure itself as "best-known-method, not yet proven on this exact hardware" rather than something I've personally confirmed works. The most likely thing to need adjusting is which `mmc` index is the eMMC on the **target** board (step 5) — everything else should be standard.

## What you need

- A target TX6 (H6) board, currently blank or whose eMMC you're willing to overwrite.
- A **USB-A to USB-A cable** (the target's OTG port looks like a normal USB-A port in FEL mode, so a regular USB-A to USB-C/micro cable won't work — you need A-to-A, or a USB-C to USB-A cable if the port is actually USB-C OTG).
- A **USB-to-serial (UART) adapter** (CP2102/CH340/FTDI, a few dollars) wired to the board's debug UART header (TX/RX/GND) — needed to interact with U-Boot's prompt. Check the board for a labeled debug UART header; if unlabeled, the forum/wiki page for this board model usually documents the pinout.
- A Linux environment with USB device access: on Windows, the practical route is **WSL2 + [usbipd-win](https://github.com/dorssel/usbipd-win)** to pass the USB device through, or a Linux VM/live-USB. Inside it, install: `sudo apt install sunxi-tools partclone gzip`.
- This folder's 4 files, copied into that Linux environment.

## Quick path: run the script

Once you've got the prerequisites below (FEL mode entered, serial console wired up, Linux env with `sunxi-tools`/`partclone` installed), just run:

```
./tx6-flash.sh
```

It FEL-boots U-Boot automatically, pauses with exact instructions for the one manual serial-console step, then auto-detects the resulting USB disk (with a size sanity-check) and requires you to type the device path to confirm before writing anything. Run `./tx6-flash.sh --help` for the flags (`--target`, `--yes`, `--skip-fel`).

The manual step-by-step below is what the script automates — useful as a reference or if something about your setup needs a different approach.

## Procedure

1. **Enter FEL mode on the target board.** On this board family there's a small recovery button near the SD card slot (often labeled `SW001` on the PCB — barely visible through the vent slots). Hold it down while powering the board on (or while pressing reset), then connect the USB-A-to-A cable to your PC.

2. **Verify FEL is detected:**
   ```
   sunxi-fel ver
   ```
   This should print the SoC's BootROM version. If nothing shows up, check the USB cable/port and that the button was held through power-on.

3. **Connect the serial console** (115200 8N1) to the UART header, open it in a terminal (PuTTY can do serial directly: Session type "Serial", set the COM port and speed).

4. **FEL-boot U-Boot** (runs entirely from DRAM — does not touch the target's eMMC yet):
   ```
   sunxi-fel uboot u-boot-sunxi-with-spl.bin
   ```
   Watch the serial console; U-Boot should start booting. Press any key during its countdown to stop autoboot and get a `=>` prompt.

5. **Find the eMMC device index** at the U-Boot prompt:
   ```
   => mmc list
   ```
   Note which index is the eMMC (not the SD slot). On the source device this was `mmc2`; it may differ on blank hardware with no SD card inserted — if there's no SD card in the target, eMMC is likely index 0 or 1.

6. **Expose the eMMC as a USB drive to your PC:**
   ```
   => ums 0 mmc <index>
   ```
   (`<index>` from the previous step.) The target board now shows up as a plain removable USB disk on your PC — find its device path (e.g. `/dev/sdX` in Linux/WSL; **be very careful to pick the right device**, this is a raw-disk-overwrite operation).

7. **From your Linux/WSL host, write the boot region first** (replace `/dev/sdX` with the actual device — not a partition, the whole disk):
   ```
   sudo dd if=boot-region.img of=/dev/sdX bs=4M conv=fsync
   sudo partprobe /dev/sdX   # or unplug/replug so the kernel re-reads the new partition table
   ```

8. **Restore the root filesystem onto the new partition** (should now show up as `/dev/sdX1`):
   ```
   gunzip -c rootfs.pcl.gz | sudo partclone.restore -s - -o /dev/sdX1
   ```

9. **Unplug, remove power, power the board on normally** (no button held this time). It should boot the same Armbian + kiosk setup from its internal eMMC.

10. On first boot, Wi-Fi will need reconnecting (the SSID/password are specific to this install — see the main repo's `kiosk-app/README.md`), and you'll likely want to check `hostname`/machine-id uniqueness if deploying several boards (Armbian normally regenerates these on first boot automatically via its "first boot" fixups — this should Just Work, but worth a glance per board).

## A note on image size / where this lives

Everything in this folder except `rootfs.pcl.gz` is checked into the `tx6-server` repo under `firmware/`. `rootfs.pcl.gz` is ~1.1GB — too large to put in git sensibly (and binary blobs don't belong in git history anyway) — so it's kept alongside this folder as a plain file (currently `W:\tanix-tx6-armbian\rootfs.pcl.gz`); grab it from there (or wherever you've copied it) and drop it next to the other files before running `tx6-flash.sh`.
