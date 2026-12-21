#!/bin/bash
# Build for this Mac only. Never modify the running installation or the keychain.
set -euo pipefail
cd "$(dirname "$0")/.."
umask 022
if [ "$#" -gt 1 ] || { [ "$#" = 1 ] && ! [[ "$1" =~ ^[1-9][0-9]{0,3}$ ]]; }; then
  echo 'Usage: bash voc/build-dev.sh [numeric-build-number]' >&2
  exit 2
fi
identity=${VOCDIVE_DEV_IDENTITY:-}
ids=$(/usr/bin/security find-identity -v -p codesigning |
  /usr/bin/awk '/"Apple Development: / {print $2}')
if [ -z "$identity" ]; then identity=$ids; fi
if ! [[ "$identity" =~ ^[0-9A-F]{40}$ ]] || ! grep -Fxq "$identity" <<<"$ids"; then
  echo 'Local build paused. Select one valid Apple Development identity using VOCDIVE_DEV_IDENTITY. No temporary signing fallback.' >&2
  exit 3
fi
npm run test:plan
mkdir -p dist
out=$(mktemp -d "$PWD/dist/dev.XXXXXX")
opts=(--dir --mac --arm64 --publish never --config.directories.output="$out"
  --config.mac.type=development --config.mac.identity="$identity" --config.mac.forceCodeSigning=true)
if [ "$#" -eq 1 ]; then opts+=("--config.buildVersion=$1"); fi
node_modules/.bin/electron-builder "${opts[@]}"
app="$out/mac-arm64/VocDive.app"
/usr/bin/codesign --verify --deep --strict "$app"
/usr/bin/codesign --verify --strict -R='anchor apple generic and identifier "local.vocdive.plan.desktop"' "$app"
metadata=$(/usr/bin/codesign -dv --verbose=4 "$app" 2>&1)
grep -q '^Authority=Apple Development: ' <<<"$metadata"
grep -Eq '^TeamIdentifier=[A-Z0-9]{10}$' <<<"$metadata"
# Check the selected leaf certificate without copying any private key material.
/usr/bin/codesign -d --extract-certificates="$out/public-cert-" "$app" 2>/dev/null
leaf=$(/usr/bin/shasum -a 1 "$out/public-cert-0" | awk '{print toupper($1)}')
test "$leaf" = "$identity" || { echo 'Unexpected signing certificate.' >&2; exit 3; }
printf 'Verified development build at %s\n' "$app"
if [ -d /Applications/VocDive.app ] || [ -d "$HOME/Applications/VocDive.app" ]; then
  bash voc/check-update.sh "$app"
fi
