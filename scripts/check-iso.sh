#!/bin/bash
# Controlla una ISO di Kosmora: elenca i file di avvio e verifica che ogni kernel/initrd
# citato nel menu GRUB esista davvero dentro la ISO. Uso: scripts/check-iso.sh kosmora-*.iso
set -euo pipefail
ISO="$1"
command -v 7z >/dev/null || { sudo apt-get update -qq && sudo apt-get install -y -qq p7zip-full; }

echo "==> File in /live"
7z l -ba "$ISO" 'live/*' | awk '{print $NF}'

echo "==> Menu di avvio (/boot/grub/grub.cfg)"
7z e -so "$ISO" boot/grub/grub.cfg | tee /tmp/grub.cfg

missing=0
for f in $(grep -E '^\s*(linux|initrd)\s' /tmp/grub.cfg | awk '{print $2}' | sort -u); do
	if 7z l -ba "$ISO" "${f#/}" | grep -q .; then
		echo "OK      $f"
	else
		echo "MANCA   $f"
		missing=1
	fi
done
[ "$missing" = 0 ] && echo "==> Menu di avvio corretto" || { echo "==> ERRORE: il menu cita file inesistenti"; exit 1; }
