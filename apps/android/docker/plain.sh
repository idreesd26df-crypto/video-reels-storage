#!/usr/bin/env bash
# The app's rules without a phone (links, times, the outbox, recent saves), in the same image and folders as check.sh.
set -euo pipefail
W=$(mktemp -d); CP="/t/lib/*:$(ls /t/all/android-all-14-robolectric-*.jar)"
javac -encoding UTF-8 -nowarn -cp "$CP" -d "$W" $(find /app/src /app/test -maxdepth 4 -name '*.java' ! -path '*/device/*') /app/src/app/videolibrary/saver/*.java 2>&1 | grep -v '^Note' || true
for t in $(ls /app/test/*Check.java | grep -v SaverCheck); do  # SaverCheck needs a running quick-save
  java -cp "$W:$CP" "$(basename "$t" .java)" | tail -1; done
