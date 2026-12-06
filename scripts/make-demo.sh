#!/bin/bash
# Prepara in out/demo/ la demo navigabile (sistema simulato): shell Orbita (index.html) e Terminale (terminale.html).
set -euo pipefail
cd "$(dirname "$0")/.."

DEST=out/demo
rm -rf "$DEST"
mkdir -p "$DEST"
cp -r ui/shells ui/sdk ui/apps ui/system "$DEST/"

FONTS='<link rel="preconnect" href="https://fonts.googleapis.com">\n  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Sans:wght@300;400;500;600\&family=Noto+Sans+Mono\&display=swap">'

# Una pagina di demo per shell: percorsi riportati alla radice, ponte simulato, strato di sistema incluso
make_page() {
	local id="$1" out="$2" css="$3" js="$4"
	sed -e "s#href=\"$css\"#href=\"shells/$id/$css\">\n  <link rel=\"stylesheet\" href=\"system/overlay.css\"#" \
	    -e 's#src="\.\./\.\./sdk/#src="sdk/#' \
	    -e "s#src=\"$js\"#src=\"shells/$id/$js\"#" \
	    -e "s#</title>#</title>\n  $FONTS#" \
	    -e 's#<script src="sdk/shell-bridge.js">#<script>window.KOSMORA_BASE = "./";</script>\n  <script src="system/overlay.js"></script>\n  <script src="sdk/shell-bridge.js">#' \
	    "ui/shells/$id/index.html" > "$DEST/$out"
}
make_page orbita index.html shell.css shell.js
make_page terminale terminale.html terminale.css terminale.js

echo "Demo pronta: $DEST/index.html (Orbita) e $DEST/terminale.html (Terminale)"
