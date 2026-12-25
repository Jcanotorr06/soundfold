#!/bin/bash
# PROTOTYPE. measure.sh <serial> <out dir> <run>...   Plays each run from a killed app and checks the recording.
ADB=${ADB:-/c/Android/Sdk/platform-tools/adb.exe}; S=$1; OUT=$2; shift 2; PKG=dev.soundfold.playbackproto
export MSYS_NO_PATHCONV=1; mkdir -p "$OUT"; HERE="$(cd "$(dirname "$0")" && pwd -W)"
a() { "$ADB" -s "$S" "$@"; }
a reverse tcp:8099 tcp:8099 >/dev/null
for r in "$@"; do
  a shell "am force-stop $PKG; rm -f /sdcard/Android/data/$PKG/files/*.pcm; logcat -c"
  # Open first, play second: Android 17 ignores a play sent before the window is visible.
  a shell "am start -W $PKG/.MainActivity; sleep 1; am start -W -a android.intent.action.VIEW -d sfproto://$r $PKG" >/dev/null 2>&1
  # Ends as soon as the queue ends; 30 s at most.
  for i in $(seq 60); do a shell "logcat -d -s ReactNativeJS:I" | grep -qE "'(ended|error)'" && break; sleep 0.5; done
  a shell am force-stop $PKG
  a logcat -d -v time -s SFPROTO:I ReactNativeJS:I AndroidRuntime:E > "$OUT/$r.log"
  f=$(a shell "ls /sdcard/Android/data/$PKG/files/*.pcm" | tr -d '\r' | head -1)
  a pull "$f" "$OUT/$r.pcm" >/dev/null 2>&1
  echo "== $r: outputs opened $(grep -c 'audiotrack opened' "$OUT/$r.log"), underruns $(grep -c UNDERRUN "$OUT/$r.log"), errors $(grep -cE "'error'|FATAL" "$OUT/$r.log")"
  node "$HERE/analyse.mjs" "$OUT/$r.pcm" "$OUT/$r.log"
done
