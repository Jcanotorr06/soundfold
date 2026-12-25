#!/bin/bash
# build.sh <r|n>: builds one app and reports Gradle's own result
export JAVA_HOME="C:/Program Files/Android/Android Studio/jbr" ANDROID_HOME="C:/Android/Sdk" EXPO_TV=1 NODE_ENV=production
cd /c/sf/$1/android && ./gradlew :app:assembleRelease -PreactNativeArchitectures=${2:-armeabi-v7a,arm64-v8a,x86_64} --max-workers=4 --build-cache --console=plain > /c/sf/nav/gradle-$1.log 2>&1; c=$?
grep -E "BUILD|error:|went wrong" -A3 /c/sf/nav/gradle-$1.log | tail -12; ls -la app/build/outputs/apk/release/*.apk; exit $c
