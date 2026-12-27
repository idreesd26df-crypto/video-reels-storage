#!/usr/bin/env bash
# Builds the Android app with free tools only: javac, aapt2, dx (or d8), zipalign and apksigner.
# Needs: a JDK, the Android build tools (Ubuntu: apt install aapt apksigner zipalign dalvik-exchange) and
# an android.jar for API 34 (ANDROID_JAR=...; the Android SDK's platforms/android-34/android.jar, or Robolectric's android-all-14).
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
OUT=${OUT:-$HERE/build}
JAR=${ANDROID_JAR:?set ANDROID_JAR to an API 34 android.jar}
AAPT2=${AAPT2:-$(command -v aapt2 || echo /usr/lib/android-sdk/build-tools/debian/aapt2)}
KEYSTORE=${KEYSTORE:-$HERE/signing.keystore}
VERSION=0.4.0
rm -rf "$OUT" && mkdir -p "$OUT/gen" "$OUT/classes"
"$AAPT2" compile --dir "$HERE/res" -o "$OUT/res.zip"
"$AAPT2" link -o "$OUT/base.apk" -I "$JAR" --manifest "$HERE/AndroidManifest.xml" --java "$OUT/gen" \
  --min-sdk-version 26 --target-sdk-version 34 --version-code 4 --version-name "$VERSION" "$OUT/res.zip"
javac -nowarn --release 8 -Xlint:-options -cp "$JAR" -d "$OUT/classes" $(find "$HERE/src" "$OUT/gen" -name '*.java')
if command -v d8 >/dev/null; then d8 --min-api 26 --output "$OUT" $(find "$OUT/classes" -name '*.class');
else dalvik-exchange --dex --min-sdk-version=26 --output="$OUT/classes.dex" "$OUT/classes"; fi
(cd "$OUT" && cp base.apk unsigned.apk && zip -q -j unsigned.apk classes.dex)
zipalign -f -p 4 "$OUT/unsigned.apk" "$OUT/aligned.apk"
if [ ! -f "$KEYSTORE" ]; then
  # A signing key of your own, made on first build. Keep it to install updates over the old app.
  keytool -genkeypair -keystore "$KEYSTORE" -storepass "${KEYSTORE_PASS:-videolibrary}" -keypass "${KEYSTORE_PASS:-videolibrary}" \
    -alias saver -keyalg RSA -keysize 3072 -validity 10000 -dname "CN=Video Library Saver" >/dev/null 2>&1
fi
apksigner sign --ks "$KEYSTORE" --ks-pass "pass:${KEYSTORE_PASS:-videolibrary}" --ks-key-alias saver --out "$OUT/video-library-android-$VERSION.apk" "$OUT/aligned.apk"
apksigner verify "$OUT/video-library-android-$VERSION.apk"
echo "Built $OUT/video-library-android-$VERSION.apk"
