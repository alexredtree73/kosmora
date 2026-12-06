#!/bin/bash
# Avvia l'ultima ISO in QEMU, con audio (microfono e casse dell'host).
# Uso: ./scripts/test-vm.sh [--uefi]
# Richiede: qemu-system-x86, e per --uefi il pacchetto ovmf.
set -euo pipefail
cd "$(dirname "$0")/.."

ISO=$(ls -1t out/*.iso | head -n1)
DISK=out/test-disk.qcow2
[ -f "$DISK" ] || qemu-img create -f qcow2 "$DISK" 30G

FIRMWARE=()
if [ "${1:-}" = "--uefi" ]; then
	FIRMWARE=(-bios /usr/share/ovmf/OVMF.fd)
fi

exec qemu-system-x86_64 \
	-enable-kvm -cpu host -smp 4 -m 4096 \
	"${FIRMWARE[@]}" \
	-cdrom "$ISO" -boot order=d \
	-drive file="$DISK",if=virtio \
	-audiodev pa,id=snd0 -device intel-hda -device hda-duplex,audiodev=snd0 \
	-device virtio-vga -display gtk \
	-nic user,model=virtio-net-pci
