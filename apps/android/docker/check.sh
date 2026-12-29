#!/usr/bin/env bash
# Runs the app's real screens on Android 14's own code (Robolectric), against a made-up local save address.
# From apps/android (a folder for the downloads, about 600 MB, outside the repo):
#   python docker/fetch.py ~/vl-android-test && docker build -t vl-android docker
#   docker run --rm --network none -v "$PWD:/app:ro" -v ~/vl-android-test:/t:ro -v "$PWD/build:/out" vl-android bash /app/docker/check.sh
# On Windows, copy the downloads into a Docker volume first and mount that at /t: reading them from the drive takes minutes.
set -euo pipefail
JAR=$(ls /t/all/android-all-14-robolectric-*.jar)
W=$(mktemp -d); mkdir -p "$W/gen" "$W/classes/com/android/tools"
AAPT2=$(command -v aapt2 || echo /usr/lib/android-sdk/build-tools/debian/aapt2)
"$AAPT2" compile --dir /app/res -o "$W/res.zip"
"$AAPT2" link -o "$W/res.apk" -I "$JAR" -A /app/assets --manifest /app/AndroidManifest.xml --java "$W/gen" --min-sdk-version 26 --target-sdk-version 34 "$W/res.zip"
sed 's|package="app.videolibrary.saver">|package="app.videolibrary.saver"><uses-sdk android:minSdkVersion="26" android:targetSdkVersion="34" />|' /app/AndroidManifest.xml > "$W/AndroidManifest.xml"
cat > "$W/classes/com/android/tools/test_config.properties" <<P
android_merged_manifest=$W/AndroidManifest.xml
android_resource_apk=$W/res.apk
android_custom_package=app.videolibrary.saver
P
keytool -genkeypair -keystore "$W/tls.p12" -storetype PKCS12 -storepass madeup -alias t -keyalg RSA -validity 2 -dname CN=localhost >/dev/null 2>&1
javac -encoding UTF-8 -nowarn -cp "/t/lib/*:$JAR" -d "$W/classes" $(find /app/src "$W/gen" /app/test/device -name '*.java') 2>&1 | grep -v '^Note' || true
java -Dtls="$W/tls.p12" -Dshots=/out -Drobolectric.offline=true -Drobolectric.dependency.dir=/t/all -cp "$W/classes:/t/lib/*:$JAR" org.junit.runner.JUnitCore app.videolibrary.saver.DeviceTest 2>&1 | grep -vE "^\s+at (org\.junit|java\.base|jdk|org\.robolectric)"
