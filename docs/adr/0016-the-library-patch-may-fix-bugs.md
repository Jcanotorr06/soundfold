# The library patch may also fix bugs

Our patch to `react-native-audio-browser` may fix a bug in the library as well as add general hooks. This widens [Android playback on a patched library](0008-android-playback-on-a-patched-library.md), which allowed only hooks. The rest of that decision stands.

The first such fix moves one line. The library connected to Android's player before its own set-up was done. When a headset had just woken the app, it could then lose every button press until the next start. Nothing outside the library can prevent that, and a headset that does nothing breaks a promise of v1.

A fix belongs in the patch only if our own code can't work around the bug. The owner approves each one first, like all new Kotlin. It is offered to the library, and leaves the patch once a release has it.

## Considered options

- **Wait for the library to fix it:** the smallest patch, but a listener's headset would fail now and then until that release.
- **A fork:** more work than one moved line is worth, for the reasons in the first decision.
