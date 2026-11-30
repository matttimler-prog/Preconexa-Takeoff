#!/usr/bin/env bash
# Builds the offline copy: ./Preconexa-Takeoff-Offline/{app,source,Start Takeoff.bat,serve.ps1,README-OFFLINE.txt}
set -euo pipefail
npm run build
OUT="Preconexa-Takeoff-Offline"; rm -rf "$OUT"; mkdir -p "$OUT/app" "$OUT/source"
cp -r dist/. "$OUT/app/"
cp standalone/serve.ps1 "standalone/Start Takeoff.bat" standalone/README-OFFLINE.txt "$OUT/"
git ls-files -z | xargs -0 -I{} cp --parents "{}" "$OUT/source/"
[ -f package-lock.json ] && cp package-lock.json "$OUT/source/"
(cd "$OUT" && zip -qr "../$OUT.zip" .)
echo "wrote $OUT.zip"
