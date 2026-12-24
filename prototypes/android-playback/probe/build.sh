#!/bin/sh
# PROTOTYPE. Builds probe/build/probe.apk with the SDK tools alone.
set -e
cd "$(dirname "$0")"
SDK=${ANDROID_HOME:-C:/Android/Sdk}; BT=$SDK/build-tools/37.0.0; JAR=$SDK/platforms/android-37.0/android.jar
export JAVA_HOME="${JAVA_HOME:-C:/Program Files/Android/Android Studio/jbr}"; J="$JAVA_HOME/bin"
rm -rf build; mkdir -p build/classes
"$BT/aapt2" link -I "$JAR" --manifest AndroidManifest.xml -o build/base.apk
"$J/javac" -nowarn --release 17 -cp "$JAR" -d build/classes src/Probe.java
(cd build && "$J/jar" cf classes.jar -C classes .)
"$J/java" -cp "$BT/lib/d8.jar" com.android.tools.r8.D8 --lib "$JAR" --min-api 26 --output build build/classes.jar
(cd build && "$J/jar" uf base.apk classes.dex)
"$BT/zipalign" -f 4 build/base.apk build/aligned.apk
[ -f build/../../android/app/debug.keystore ] && KS=../android/app/debug.keystore
"$J/java" -jar "$BT/lib/apksigner.jar" sign --ks "$KS" --ks-pass pass:android --out build/probe.apk build/aligned.apk
ls -la build/probe.apk
