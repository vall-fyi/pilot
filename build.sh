#!/bin/sh
# Release assets in dist/:
#   pilot-extension.zip   the built extension (unzip and Load unpacked, or upload to the Chrome Web Store)
#   pilot.js              the CLI as one file, run with bun
#   pilot-<os>-<arch>     the CLI as a standalone binary
set -eu
cd "$(dirname "$0")"
rm -rf dist && mkdir dist
bun extension/build.ts
(cd extension/dist && zip -qr ../../dist/pilot-extension.zip .)
bun build cli/pilot.ts --target bun --outfile dist/pilot.js
for t in linux-x64 linux-arm64 darwin-x64 darwin-arm64; do
  bun build cli/pilot.ts --compile --target "bun-$t" --outfile "dist/pilot-$t"
done
(cd dist && sha256sum * > SHA256SUMS)
ls -l dist
