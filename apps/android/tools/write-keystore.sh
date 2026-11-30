#!/bin/sh
# Writes the release keystore from the ANDROID_KEYSTORE_B64 secret and exports ANDROID_KEYSTORE_PATH for the next steps.
#   apps/android/tools/write-keystore.sh <output.jks>
# Fails on a missing or undecodable secret, so a release never falls through to an unsigned or debug-signed build.
set -eu
out=${1:?usage: write-keystore.sh <output.jks>}
if [ -z "${ANDROID_KEYSTORE_B64:-}" ]; then
  echo "::error::The ANDROID_KEYSTORE_B64 secret is not set." >&2
  exit 1
fi
if ! printf '%s' "$ANDROID_KEYSTORE_B64" | base64 -d > "$out" 2>/dev/null || [ ! -s "$out" ]; then
  rm -f "$out"
  echo "::error::ANDROID_KEYSTORE_B64 is not valid base64 (on macOS make it with: base64 -i relife-release.jks)." >&2
  exit 1
fi
echo "ANDROID_KEYSTORE_PATH=$out" >> "${GITHUB_ENV:-/dev/null}"
