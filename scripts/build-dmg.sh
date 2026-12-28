#!/bin/bash
# Builds the Mac app and its disk image, ad-hoc signed and with no Apple account, then checks what a
# person will download and writes its checksum next to it. The build and signing are in
# packages/desktop/pack/make.ts, so `pnpm package` makes the same image.
set -euo pipefail
cd "$(dirname "$0")/.."
[[ "$(uname)" == Darwin ]] || { echo "The disk image can only be built on a Mac." >&2; exit 1; }

pnpm package

version=$(node -p 'require("./packages/desktop/package.json").version')
dmg="RightThere-$version-$(node -p process.arch).dmg"
mounted=$(mktemp -d)
hdiutil attach "packages/desktop/dist/$dmg" -nobrowse -readonly -mountpoint "$mounted" >/dev/null
trap 'hdiutil detach "$mounted" >/dev/null && rmdir "$mounted"' EXIT

codesign --verify --deep --strict --verbose=2 "$mounted/RightThere.app"
test -L "$mounted/Applications"
test -f "$mounted/READ ME - How to Open.txt"
(cd packages/desktop/dist && shasum -a 256 "$dmg" >"$dmg.sha256")
echo "Disk image: packages/desktop/dist/$dmg"
