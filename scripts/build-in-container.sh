#!/bin/bash
# Gira dentro il container debian:trixie lanciato da ../build.sh
set -euo pipefail

ROOT=/work
export DEBIAN_FRONTEND=noninteractive

echo "==> Installo gli strumenti di build"
apt-get update
apt-get install -y --no-install-recommends \
	live-build debootstrap squashfs-tools xorriso mtools dosfstools \
	grub-pc-bin grub-efi-amd64-bin grub-common rsync ca-certificates

cd "$ROOT/live"

echo "==> Copio il codice dell'assistente nel sistema"
DEST=config/includes.chroot_after_packages/opt/kosmora/src
rm -rf "$DEST"
mkdir -p "$DEST"
rsync -a --exclude tests --exclude '__pycache__' --exclude '*.egg-info' --exclude '.pytest_cache' \
	"$ROOT/assistant/" "$DEST/"

echo "==> Copio l'interfaccia (Kosmora Shell e app) in /usr/share/kosmora/ui"
UI_DEST=config/includes.chroot_after_packages/usr/share/kosmora/ui
rm -rf "$UI_DEST"
mkdir -p "$UI_DEST"
rsync -a "$ROOT/ui/" "$UI_DEST/"

echo "==> Preparo il menu di avvio"
mkdir -p config/bootloaders
for bl in grub-pc grub-efi; do
	if [ -d "/usr/share/live/build/bootloaders/$bl" ]; then
		rm -rf "config/bootloaders/$bl"
		cp -rL "/usr/share/live/build/bootloaders/$bl" "config/bootloaders/$bl"
		cp "$ROOT/bootloader/grub.cfg" "config/bootloaders/$bl/grub.cfg"
	fi
done

chmod +x auto/* config/hooks/normal/*.hook.chroot \
	config/includes.chroot_after_packages/usr/local/bin/*

echo "==> Build della ISO (ci vuole un po': 20-60 minuti)"
lb clean
lb config
lb build

ISO_SRC=$(ls -1 ./*.iso | head -n1)
mkdir -p "$ROOT/out"
ISO_DST="$ROOT/out/kosmora-$(date +%Y%m%d)-amd64.iso"
mv "$ISO_SRC" "$ISO_DST"
(cd "$ROOT/out" && sha256sum "$(basename "$ISO_DST")" > "$(basename "$ISO_DST").sha256")

if [ -n "${HOST_UID:-}" ]; then
	chown -R "$HOST_UID:${HOST_GID:-$HOST_UID}" "$ROOT/out"
fi

echo "==> Fatto: $ISO_DST"
