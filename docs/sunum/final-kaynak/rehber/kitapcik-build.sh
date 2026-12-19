#!/usr/bin/env bash
# Builds docs/sunum/KAPtan-Sifirdan-Ogren.pdf from kitapcik.html. Optional arg: folder for preview PNGs.
set -e
HERE="$(cd "$(dirname "$0")" && pwd -W 2>/dev/null || pwd)"
OUT="$HERE/../../KAPtan-Sifirdan-Ogren.pdf"
"/c/Program Files/Google/Chrome/Application/chrome.exe" --headless=new --disable-gpu --no-pdf-header-footer \
  --user-data-dir="${TEMP:-/tmp}/kaptan-chrome-profile" --print-to-pdf="$OUT" "file:///$HERE/kitapcik.html"
if [ -n "$1" ]; then mkdir -p "$1"; rm -f "$1"/p-*.png; pdftoppm -r 50 -png "$OUT" "$1/p"; fi
