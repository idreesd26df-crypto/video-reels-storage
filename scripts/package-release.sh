#!/usr/bin/env bash
# Builds the release files for the current version into release-out/<version>/:
#   video-library-extension-<v>.zip  (load unpacked, or upload to the Chrome Web Store)
#   video-library-web-<v>.zip        (upload to Cloudflare Pages: Workers & Pages > reels-video-library > Create deployment)
#                                    holds the web app + download.html + downloads/ (extension zip, and the APK if given)
#   <function>.js                    (single-file edge functions, see scripts/bundle-functions.sh)
# Usage: scripts/package-release.sh [path/to/video-library-android-<v>.apk]
# The production builds read only public values from apps/*/.env.production. Never put a key in those files.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
cd "$ROOT"
V=$(node -p "require('./package.json').version")
OUT="$ROOT/release-out/$V"
rm -rf "$OUT" && mkdir -p "$OUT"
npm run build
# Extension zip from WXT's build output
(cd apps/extension/.output/chrome-mv3 && zip -qr "$OUT/video-library-extension-$V.zip" .)
# Web zip with the download page and the files it links to
STAGE=$(mktemp -d)
cp -r apps/web/dist/. "$STAGE/"
cp packaging/download.html "$STAGE/download.html"
mkdir -p "$STAGE/downloads"
cp "$OUT/video-library-extension-$V.zip" "$STAGE/downloads/"
if [ $# -ge 1 ] && [ -f "$1" ]; then cp "$1" "$STAGE/downloads/video-library-android-$V.apk"; cp "$1" "$OUT/"; else echo "No APK given: downloads/ has the extension only"; fi
(cd "$STAGE" && zip -qr "$OUT/video-library-web-$V.zip" .)
rm -rf "$STAGE"
scripts/bundle-functions.sh >/dev/null && cp dist-functions/*.js "$OUT/"
echo "Release files in $OUT:"; ls -1 "$OUT"
