#!/bin/sh
# PROTOTYPE. Records the library changes as a readable diff. Usage: save-patch.sh <pristine android/src>
cd "$(dirname "$0")/.."
git -c core.safecrlf=false diff --no-index --no-color "$1" node_modules/react-native-audio-browser/android/src > patches/react-native-audio-browser+1.1.0.patch
git -c core.safecrlf=false diff --no-index --stat "$1" node_modules/react-native-audio-browser/android/src
