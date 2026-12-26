# Android playback on a patched library

Android phone, Android Auto and Android TV play through `react-native-audio-browser`, a library over Android's own Media3 player, with a thin patch and a small native module of ours. The [prototype](https://github.com/Jcanotorr06/soundfold/issues/21#issuecomment-8050715001) showed that it starts quickly in the car, and that the three things it lacks can be added in about 200 lines: ReplayGain, playing a multi-file Book as one, and extra car buttons.

The patch only adds general hooks to the library, and since [a later decision](0016-the-library-patch-may-fix-bugs.md) also fixes for its bugs. Soundfold's Kotlin plugs into them from its own module. We offer the hooks to the library once, when building starts, and drop the patch if they are accepted. Don't count on that: the maintainer merges fixes from others, but has [declined](https://github.com/radio-garden/react-native-audio-browser/pull/536) [features](https://github.com/radio-garden/react-native-audio-browser/pull/537) that add work to everyone's playback path, as ReplayGain would.

Nearly all of the library is one person's work, so the app only talks to Soundfold's own playback interface. That keeps a change of engine affordable.

## Considered options

- **Our own Media3 module:** the same player underneath, plus an estimated 2,000 to 4,000 lines of Kotlin for the car, the queue and restoring playback. Write it only if a v1 must-have proves impossible on the library.
- **A fork:** means merging a very active project by hand. Fork only if the library is abandoned, or if it refuses a fix we need that won't fit in the patch.
- **`expo-audio`:** has no Android Auto support.
- **`react-native-track-player` v5:** its licence conflicts with open-sourcing Soundfold.
