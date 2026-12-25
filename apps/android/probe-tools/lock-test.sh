#!/bin/bash
# PROTOTYPE. lock-test.sh <device> <mode name> <1 with the service, 0 without> <server address> [seconds locked]
# Runs the probe in front for 10 s, then locked, on battery and in deep sleep, then in front again.
A=${ADB:-/c/Android/Sdk/platform-tools/adb.exe}; D=$1 MODE=$2 KEEP=$3 HOST=$4 LOCKED=${5:-60}
P=io.github.jcanotorr06.soundfold.probe; HERE=$(dirname "$0"); LOG=${LOG:-probe.log}
sh_() { "$A" -s "$D" shell "$@"; }; now() { node -p 'Date.now()'; }
sh_ input keyevent KEYCODE_WAKEUP; sh_ wm dismiss-keyguard; sh_ am force-stop $P; sh_ logcat -c
sh_ "am start -W -a android.intent.action.VIEW -d 'sfprobe://probe?mode=$MODE&keep=$KEEP&host=$HOST' $P" | grep -E "Status|TotalTime"
sleep 10; t1=$(now)
sh_ dumpsys battery unplug; sh_ input keyevent KEYCODE_SLEEP; sleep 2; sh_ dumpsys deviceidle force-idle | tail -1
echo "locked: $(sh_ dumpsys power | grep -oE 'mWakefulness=\w+' | head -1), $(sh_ dumpsys deviceidle get deep)"
sleep $((LOCKED - 2)); t2=$(now); sh_ pidof $P > /dev/null && echo "still running" || echo "process gone"
sh_ dumpsys deviceidle unforce > /dev/null; sh_ dumpsys battery reset; sh_ input keyevent KEYCODE_WAKEUP; sh_ wm dismiss-keyguard
sleep 6; t3=$(now)
echo "in front:"; node "$HERE/summary.mjs" "$LOG" "$MODE" 0 $t1
echo "locked for $LOCKED s:"; node "$HERE/summary.mjs" "$LOG" "$MODE" $t1 $t2
echo "in front again:"; node "$HERE/summary.mjs" "$LOG" "$MODE" $t2 $t3
sh_ logcat -d -s ReactNativeJS:V AndroidRuntime:E | grep -vE "beginning of" | cut -c1-600 | head -20
[ -n "$KEEP_RUNNING" ] || sh_ am force-stop $P
