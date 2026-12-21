#!/bin/bash
# Read-only preflight. Compare a proposed build to the identity of the app
# already granted access. Do not change either signature or privacy settings.
set -euo pipefail
if [ "$#" -lt 1 ] || [ "$#" -gt 2 ]; then
  echo 'Usage: bash voc/check-update.sh PROPOSED.app [INSTALLED.app]' >&2
  exit 2
fi
candidate=$1
if [ "$#" -eq 2 ]; then
  installed=$2
elif [ -d /Applications/VocDive.app ]; then
  installed=/Applications/VocDive.app
  if [ -d "$HOME/Applications/VocDive.app" ] && ! [ "$installed" -ef "$HOME/Applications/VocDive.app" ]; then
    echo 'Update paused. Multiple VocDive installations found.' >&2
    exit 3
  fi
else
  installed="$HOME/Applications/VocDive.app"
fi
for bundle in "$installed" "$candidate"; do
  test -d "$bundle/Contents" || { echo "App bundle missing: $bundle" >&2; exit 2; }
  test "$(/usr/bin/plutil -extract CFBundleIdentifier raw "$bundle/Contents/Info.plist")" = local.vocdive.plan.desktop || { echo 'Unexpected application identifier.' >&2; exit 2; }
  /usr/bin/codesign --verify --deep --strict "$bundle"
done
matches_identity() {
  local requirement
  requirement=$(/usr/bin/codesign -dr - "$1" 2>&1 | /usr/bin/sed -nE 's/^([#] )?designated => (.+)$/\2/p')
  [ -n "$requirement" ] && /usr/bin/codesign --verify --strict -R="$requirement" "$2"
}
if ! matches_identity "$installed" "$candidate" || ! matches_identity "$candidate" "$installed"; then
  echo 'Update paused. The candidate does not match the installed signing identity.' >&2
  echo 'Keep the active installation. A replacement may require new privacy and Keychain approvals.' >&2
  exit 3
fi
# Verify helpers as well. A newly signed host with an incompatible media
# helper is not a safe in-place update.
for suffix in "" " (GPU)" " (Plugin)" " (Renderer)"; do
  part="Contents/Frameworks/VocDive Helper$suffix.app"
  if ! matches_identity "$installed/$part" "$candidate/$part" ||
     ! matches_identity "$candidate/$part" "$installed/$part"; then
    echo "Update paused. Incompatible or missing VocDive Helper$suffix." >&2
    exit 3
  fi
done
echo "Application and helper identities match. No app or privacy settings changed."
