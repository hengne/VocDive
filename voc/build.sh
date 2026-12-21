#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
umask 022
# Never replace an approved application with a new ad hoc code hash.
identity=${VOCDIVE_SIGN_IDENTITY:-}
if ! [[ "$identity" =~ ^[0-9A-F]{40}$ ]] || ! /usr/bin/security find-identity -v -p codesigning |
    /usr/bin/awk -v id="$identity" '$2 == id && /"Developer ID Application: / { found=1 } END { exit !found }'; then
  echo 'Build paused. Set VOCDIVE_SIGN_IDENTITY to a valid Developer ID Application certificate fingerprint. Ad hoc signing is disabled.' >&2
  exit 3
fi
npm run test:plan > voc/offline.log
node_modules/.bin/electron voc/local-commands.cjs
node_modules/.bin/electron-builder --dir --mac --arm64 --publish never --config.mac.identity="$identity"
app=dist/mac-arm64/VocDive.app
chmod -R a+rX "$app"
codesign --verify --strict --deep --verbose=2 "$app" 2>&1 | tail -2
/usr/bin/codesign --verify --strict -R='anchor apple generic and certificate leaf[field.1.2.840.113635.100.6.1.13] exists and identifier "local.vocdive.plan.desktop"' "$app"
if [ -d /Applications/VocDive.app ] || [ -d "$HOME/Applications/VocDive.app" ]; then
  bash voc/check-update.sh "$app"
fi
