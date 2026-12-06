#!/bin/bash
# Genera la ISO di Kosmora dentro un container Debian.
# Requisiti: Docker (o Podman con alias docker), ~25 GB liberi, connessione internet.
set -euo pipefail
cd "$(dirname "$0")"

docker run --rm --privileged \
	-e HOST_UID="$(id -u)" -e HOST_GID="$(id -g)" \
	-v "$PWD":/work -w /work \
	debian:trixie bash /work/scripts/build-in-container.sh

echo
echo "ISO pronta nella cartella out/"
echo "Per provarla in una macchina virtuale: ./scripts/test-vm.sh"
