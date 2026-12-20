#!/bin/bash
# Read-only preflight. Compare a proposed build to the identity of the app
# already granted access. Do not change either signature or privacy settings.
set -euo pipefail
if [ "$#" -lt 1 ] || [ "$#" -gt 2 ]; then
  echo 'Usage: bash voc/check-update.sh PROPOSED.app [INSTALLED.app]' >&2
  exit 2
fi
candidate=$1
installed=${2:-"$HOME/Applications/VocDive.app"}
for bundle in "$installed" "$candidate"; do
  test -d "$bundle/Contents" || { echo "App bundle missing: $bundle" >&2; exit 2; }
  test "$(/usr/bin/plutil -extract CFBundleIdentifier raw "$bundle/Contents/Info.plist")" = local.vocdive.plan.desktop || { echo 'Unexpected application identifier.' >&2; exit 2; }
  /usr/bin/codesign --verify --deep --strict "$bundle"
done
requirement=$(/usr/bin/codesign -dr - "$installed" 2>&1 | /usr/bin/sed -nE 's/^([#] )?designated => (.+)$/\2/p')
if [ -z "$requirement" ] || ! /usr/bin/codesign --verify --strict -R="$requirement" "$candidate"; then
  echo 'Update paused. The candidate does not match the installed signing identity.' >&2
  echo 'Keep the active installation. A replacement may require new privacy and Keychain approvals.' >&2
  exit 3
fi
echo "Signing identity matches. No app or privacy settings changed."
