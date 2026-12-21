#!/bin/bash
# The normal local update path never resets TCC or changes the Keychain.
set -euo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd)
if [ "$#" -ne 1 ]; then
  echo "Usage: bash voc/update-mac.sh /path/to/VocDive.app" >&2
  exit 2
fi
sourceApp=$1
dest=/Applications/VocDive.app
if [ ! -d "$dest" ]; then dest="$HOME/Applications/VocDive.app";fi
if [ -L "$dest" ] || [ ! -d "$dest" ] || [ "$sourceApp" -ef "$dest" ];then
  echo 'Update paused. A distinct candidate and one installed app are required.' >&2
  exit 3
fi
# Check before closing anything or writing to the Applications directory.
bash "$here/check-update.sh" "$sourceApp"
/usr/bin/codesign --verify --strict -R='anchor apple generic and identifier "local.vocdive.plan.desktop"' "$sourceApp"
require_idle() {
  if /usr/bin/pgrep -x VocDive >/dev/null;then
    echo 'Update paused. Quit VocDive before installing this compatible build.' >&2
    exit 3
  fi
}
require_idle
stage=$(/usr/bin/mktemp -d "$(dirname "$dest")/.VocDive-update.XXXXXX")
staged="$stage/VocDive.app"
/usr/bin/ditto "$sourceApp" "$staged"
bash "$here/check-update.sh" "$staged"
require_idle
# Both directories are on the same volume. Exchange them in one operation.
# Never use in-place file copying or leave a partially replaced application.
xcrun swift - "$staged" "$dest" <<'SWIFT'
import Darwin
guard renamex_np(CommandLine.arguments[1], CommandLine.arguments[2], UInt32(RENAME_SWAP)) == 0 else {
  perror("Atomic replacement failed")
  exit(1)
}
SWIFT
mv "$staged" "$stage/previous.bundle-backup"
printf 'Installed at %s. Prior bundle retained at %s.\n' "$dest" "$stage/previous.bundle-backup"
