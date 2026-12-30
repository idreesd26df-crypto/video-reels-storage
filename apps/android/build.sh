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
VERSION=0.19.0
VERSION_CODE=15
# The built-in library (public values only; the public key is fetched at run time from CONFIG_URL)
SUPABASE_URL=${SUPABASE_URL-https://uscxrjuwvhhoufkdkpnf.supabase.co}
CONFIG_URL=${CONFIG_URL-https://video-library-config.idreesd26df.workers.dev/config}
if [ -n "$SUPABASE_URL" ] && ! [[ "$SUPABASE_URL" =~ ^https://[a-z0-9-]+\.supabase\.co$ ]]; then echo "SUPABASE_URL should look like https://abcd.supabase.co" >&2; exit 1; fi
if [ -n "$CONFIG_URL" ] && ! [[ "$CONFIG_URL" =~ ^https://[A-Za-z0-9.-]+/[A-Za-z0-9._/-]*$ ]]; then echo "CONFIG_URL should be an https address" >&2; exit 1; fi
rm -rf "$OUT" && mkdir -p "$OUT/gen/app/videolibrary/saver" "$OUT/classes"
cat > "$OUT/gen/app/videolibrary/saver/BuildValues.java" <<JAVA
package app.videolibrary.saver;
/** Written by build.sh. */
final class BuildValues {
  static final String SUPABASE_URL = "$SUPABASE_URL";
  static final String CONFIG_URL = "$CONFIG_URL";
  private BuildValues() {}
}
JAVA
"$AAPT2" compile --dir "$HERE/res" -o "$OUT/res.zip"
"$AAPT2" link -o "$OUT/base.apk" -I "$JAR" -A "$HERE/assets" --manifest "$HERE/AndroidManifest.xml" --java "$OUT/gen" \
  --min-sdk-version 26 --target-sdk-version 34 --version-code "$VERSION_CODE" --version-name "$VERSION" "$OUT/res.zip"
# The generated BuildValues replaces the empty checked-in one
javac -encoding UTF-8 -nowarn --release 8 -Xlint:-options -cp "$JAR" -d "$OUT/classes" $(find "$HERE/src" "$OUT/gen" -name '*.java' ! -path "$HERE/src/*/BuildValues.java")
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
