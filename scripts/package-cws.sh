#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

VERSION="$(node -p "require('./manifest.json').version")"
OUT_DIR="$ROOT_DIR/dist"
OUT_ZIP="$OUT_DIR/chatsettled-v${VERSION}.zip"

mkdir -p "$OUT_DIR"
rm -f "$OUT_ZIP"

zip -r "$OUT_ZIP" \
  manifest.json \
  icons \
  popup \
  src \
  -x "*.DS_Store" \
  -x "*/.DS_Store" \
  -x "*.map" \
  -x "*.test.*"

echo "Packaged: $OUT_ZIP"
unzip -l "$OUT_ZIP"
