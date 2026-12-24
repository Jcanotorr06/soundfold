#!/bin/bash
# PROTOTYPE. coldstart.sh <serial> [rounds]   From a force-stopped app: connect like a car, open Music, tap a Track.
ADB=${ADB:-/c/Android/Sdk/platform-tools/adb.exe}; S=$1; N=${2:-6}; PKG=dev.soundfold.playbackproto; P=dev.soundfold.carprobe
export MSYS_NO_PATHCONV=1
a() { "$ADB" -s "$S" "$@"; }
a reverse tcp:8099 tcp:8099 >/dev/null
printf 'round connected  tabs  page  playing (ms from connecting)\n'
for n in $(seq "$N"); do
  a shell "am force-stop $PKG; am force-stop $P; logcat -c; am start -n $P/.Probe --es tab 1 --es play 0" >/dev/null
  for i in $(seq 40); do L=$(a shell logcat -d -s CARPROBE:I | tr -d '\r'); grep -qE "state=3|FAILED|ERROR" <<<"$L" && break; sleep 0.3; done
  t() { grep -m1 -E "$1" <<<"$L" | sed -E 's/.*\+([0-9]+)ms.*/\1/'; }
  printf '%5s %9s %5s %5s %8s\n' "$n" "$(t ' connected')" "$(t 'children of /:|children of [^ ]*: \[Home\]')" "$(t 'children of .*Tone')" "$(t 'state=3')"
done
echo "$L" | sed -E 's/.*CARPROBE: ?//'
