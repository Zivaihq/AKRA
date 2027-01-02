#!/bin/bash
# Build, verify and package AKRA.app for a GitHub Release.
# Output: dist/release/AKRA-<version>.zip and dist/release/latest.json
# Usage: scripts/release-macos.sh [version]
# Env: AKRA_RELEASE_NOTES (one line), AKRA_RELEASE_DRY_RUN=1
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$PWD"
VERSION="${1:-${AKRA_VERSION:-$(node -p "require('./package.json').version")}}"
VERSION="${VERSION#v}"
NOTES="${AKRA_RELEASE_NOTES:-$(git log -1 --pretty=%s 2>/dev/null || echo 'AKRA update')}"
NOTES="$(printf '%s' "$NOTES" | head -n 1 | tr -d '\r')"
OUT="$ROOT/dist/release"
ZIP="$OUT/AKRA-$VERSION.zip"

if ! printf '%s' "$VERSION" | grep -Eq '^[0-9]+(\.[0-9]+)*$'; then
  echo "[release-macos] version must look like 1.2.3 (got: $VERSION)" >&2
  exit 1
fi

echo "[release-macos] building AKRA.app version $VERSION"
AKRA_VERSION="$VERSION" AKRA_SKIP_INSTALL=1 "$ROOT/scripts/build-macos.sh"

echo "[release-macos] verifying the bundle has AA's AKRA changes"
node "$ROOT/scripts/verify-release-bundle.js" "$ROOT/dist/AKRA.app" "$VERSION"

echo "[release-macos] signing and zipping the bundle"
codesign --force --sign - "$ROOT/dist/AKRA.app"
mkdir -p "$OUT"
rm -f "$ZIP" "$OUT/latest.json"
ditto -c -k --keepParent "$ROOT/dist/AKRA.app" "$ZIP"

node - "$VERSION" "$NOTES" "$ZIP" "$OUT/latest.json" <<'NODE'
const crypto = require('crypto');
const fs = require('fs');
const [version, notes, zip, out] = process.argv.slice(2);
const bytes = fs.readFileSync(zip);
const json = {
  version,
  notes,
  url: 'https://github.com/Zivaihq/AKRA/releases/download/v' + version + '/AKRA-' + version + '.zip',
  size: bytes.length,
  sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
  publishedAt: new Date().toISOString(),
};
fs.writeFileSync(out, JSON.stringify(json, null, 2) + '\n');
console.log('[release-macos] latest.json: ' + out);
NODE

echo "[release-macos] artifact: $ZIP"
if [ "${AKRA_RELEASE_DRY_RUN:-0}" = "1" ]; then
  echo "[release-macos] dry run: no tag, no upload"
else
  echo "[release-macos] ready to publish version $VERSION"
fi
