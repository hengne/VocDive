#!/bin/bash
set -euo pipefail
umask 022
cd "$(dirname "$0")/.."
export CSC_IDENTITY_AUTO_DISCOVERY=false
bash voc/build.sh
version=$(node -p 'require("./package.json").version')
app=dist/mac-arm64/VocDive.app
node_modules/.bin/electron voc/release-smoke.cjs "$app"
file="VocDive-${version}-macOS-arm64.dmg"
node_modules/.bin/electron-builder --mac dmg --arm64 --prepackaged "$PWD/$app" --publish never
hdiutil verify "dist/$file"
(cd dist && shasum -a 256 "$file" > "$file.sha256" && shasum -a 256 -c "$file.sha256")
