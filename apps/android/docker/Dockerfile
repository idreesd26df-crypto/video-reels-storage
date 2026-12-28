# Builds the Android app and runs its screen checks with free tools only (no Android Studio, no emulator). See check.sh.
FROM ubuntu:24.04
RUN apt-get update -q && DEBIAN_FRONTEND=noninteractive apt-get install -yq --no-install-recommends openjdk-17-jdk-headless aapt apksigner zipalign dalvik-exchange zip unzip >/dev/null
