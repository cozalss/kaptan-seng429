#!/usr/bin/env bash
# Builds docs/sunum/KAPtan-Final-Sinav-Rehberi.pdf from rehber.html (headless Chrome).
# Usage: bash build.sh [preview-dir]   (preview-dir: optional folder for page PNGs, needs pdftoppm)
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd -W 2>/dev/null || pwd)"
OUT="$HERE/../../KAPtan-Final-Sinav-Rehberi.pdf"
CHROME="/c/Program Files/Google/Chrome/Application/chrome.exe"
PROFILE="${TMPDIR:-/tmp}/kaptan-rehber-chrome"
"$CHROME" --headless=new --disable-gpu --no-pdf-header-footer --user-data-dir="$PROFILE" \
  --print-to-pdf="$OUT" "file:///$HERE/rehber.html"
if [ "${1:-}" != "" ]; then
  mkdir -p "$1"; rm -f "$1"/p-*.png
  pdftoppm -r 50 -png "$OUT" "$1/p"
fi
