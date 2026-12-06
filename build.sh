#!/bin/sh
# Release assets in dist/:
#   pilot-extension.zip   the built extension (unzip and Load unpacked, or upload to the Chrome Web Store)
set -eu
cd "$(dirname "$0")"
rm -rf dist && mkdir dist
bun extension/build.ts
(cd extension/dist && zip -qr ../../dist/pilot-extension.zip .)
(cd dist && sha256sum * > SHA256SUMS)
ls -l dist
