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

## Verdict

Build on `react-native-audio-browser`, with small patches, on Media3 1.12. Tested on emulators and on a Pixel 9 (Android 17, Android Auto 18.2) shown on the Desktop Head Unit, not in a real car or on a real TV.

| Question | Pixel 9 | Emulators |
|---|---|---|
| Cold start after a force-stop, using `probe/` (6 rounds) | Menu 0.8–1.2 s, playing 1.1–1.5 s | Menu 0.4–0.7 s, playing 0.8–1.4 s |
| Gapless FLAC | Exact | Exact |
| Gapless MP3 | Exact, apart from 46 samples the test file carries | Same; 12 ms gap on Media3 1.11.1 |
| Gapless Opus | No silence | No silence; 5–9 ms on 1.11.1 |
| Gapless AAC | Exact | 23 ms of each Track missing; 11–17 ms of silence on 1.11.1 |
| ReplayGain changes on the next Track's first sample | Yes | Yes |
| Four files as one Book | Yes | Yes |
| Speed and bookmark buttons, for a Book only | Yes | Yes |
| Runs from a `react-native-tvos` build | Yes (phone build) | Yes (phone and TV builds) |

In real Android Auto, the menu appeared within about 1.5 s of opening the killed app. With the phone locked and the app killed, one press of play resumed the Book where it was.

![Menu](images/car-menu.png) ![Book](images/car-book.png) ![Music](images/car-music.png)

### What the app must handle

- Speed is one global value that is saved and restored. Music kept the Book's 1.5×, so set the speed whenever the Medium changes.
- Android 17 ignores an app that starts playing before its window is visible, and the player just stays paused.
- Remote jumps use Media3's own lengths. `handleRemoteJumpForward`/`Backward` with `seekBy` overrides them.
- One crash while connected recovers in about 1.6 s. A second one 5 s later makes Android wait 30 minutes; the car shows an error, and its icon didn't bring the app back.

### Open

- One press of play in the car did nothing, and repeating the steps did not reproduce it.
- After a force-stop while connected, Android Auto took from about 3 to more than 15 s to reconnect, and tapping the icon did not speed it up.
- Not tested: voice search, a real car, a real TV, AAC files from encoders other than FFmpeg.
