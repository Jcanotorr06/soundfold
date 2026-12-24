# PROTOTYPE: Android playback in the car and on the phone

Throwaway. Answers "Android playback in the car and on the phone" (issue 21): is
`react-native-audio-browser` good enough to build on, or does Soundfold need its own Media3 module?

Expo 58 on `react-native-tvos` 0.88.2-0, `react-native-audio-browser` 1.1.0, Media3 1.12.0-rc02 (the library asks for 1.11.1, which has gaps between MP3s).

- `native/Soundfold.kt`: ReplayGain, one-timeline Books, extra buttons, and the recorder used to measure.
- `patches/`: everything changed in the library, as a diff.
- `player.js`: test library, queues and setup. `App.js`: one button per test, with the player state below.
- `probe/`: a small app that connects the way Android Auto does and times each step.
- `scripts/measure.sh`: plays a queue, pulls the recorded samples, checks them with `analyse.mjs`.

All audio is generated tones. To run, from a path that is short and has no spaces:

```sh
npm install --legacy-peer-deps && node node_modules/ffmpeg-static/install.js
npm run media
npx expo prebuild -p android --no-install      # EXPO_TV=1 for the TV build
cd android && ./gradlew :app:installRelease -PAudioBrowser_media3Version=1.12.0-rc02    # needs JAVA_HOME and ANDROID_HOME
cd .. && npm run serve                         # and: adb reverse tcp:8099 tcp:8099
```
