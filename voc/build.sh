#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
umask 022
export CSC_IDENTITY_AUTO_DISCOVERY=false
node --test voc/ark-config.test.cjs voc/plan.test.cjs test/{chat-stream,control-guard,input-guard,mac-controls,bar-bounds}.test.js > voc/offline.log
node_modules/.bin/electron voc/local-commands.cjs
node_modules/.bin/electron-builder --dir --mac --arm64
app=dist/mac-arm64/VocDive.app
chmod -R a+rX "$app"
codesign --force --sign - --deep --timestamp=none "$app"
codesign --verify --strict --deep --verbose=2 "$app" 2>&1 | tail -2
