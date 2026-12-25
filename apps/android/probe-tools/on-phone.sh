#!/system/bin/sh
# PROTOTYPE. on-phone.sh <mode name> <1 with the service, 0 without> <server address> <seconds locked>
# The same steps as lock-test.sh, but run by the phone, so that a wireless adb connection may drop.
# Push it to /data/local/tmp and start it with nohup. It writes to /data/local/tmp/<mode name>.txt.
MODE=$1 KEEP=$2 HOST=$3 LOCKED=$4 P=io.github.jcanotorr06.soundfold.probe OUT=/data/local/tmp/$1.txt
restore() { dumpsys deviceidle unforce > /dev/null; dumpsys battery reset; }
trap restore EXIT
note() { echo "$(date +%s) $1 $(dumpsys power | grep -o 'mWakefulness=[A-Za-z]*' | head -1) deep=$(dumpsys deviceidle get deep) app=$(pidof $P)" >> $OUT; }
echo > $OUT
am force-stop $P; logcat -c
am start -W -a android.intent.action.VIEW -d "sfprobe://probe?mode=$MODE&keep=$KEEP&host=$HOST" $P >> $OUT
sleep 10; note opened
dumpsys battery unplug; input keyevent KEYCODE_SLEEP; sleep 2; dumpsys deviceidle force-idle >> $OUT; note locked
s=0; while [ $s -lt $LOCKED ]; do sleep 30; s=$((s + 30)); note asleep; done
note ending; restore; input keyevent KEYCODE_WAKEUP; note awake
sleep 5; logcat -d -s ReactNativeJS:V AndroidRuntime:E | cut -c1-400 | head -40 >> $OUT
echo finished >> $OUT
