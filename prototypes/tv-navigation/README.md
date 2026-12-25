# Prototype: focus on TV with two navigation libraries

Throwaway. The same screens on Expo Router 58.1.2 and React Navigation 7, for the [TV interface](https://github.com/Jcanotorr06/soundfold/issues/33) ticket: where does focus land after Back, and does either library behave better with a remote? Expo 58.1.5 on `react-native-tvos` 0.88.2-0.

`shared/` holds the screens (copy `kit.js` and `art/` into each app). `run.mjs` presses remote buttons over adb and prints every focus change. `build.sh` builds a release APK. `results-emulator.txt` is the raw output.

## Results on an Android TV 16 emulator

Both libraries behaved the same in every scenario.

| Situation | Without our own focus memory | With it |
|---|---|---|
| Back from a page, up to three deep | Exact item | Exact item |
| Back to item 80 of a 3,000-item grid | Exact item | Exact item |
| Closing a list panel (`transparentModal`) | No focus event; the next press still moved | Exact button |
| Switching between top tabs | Starts again at the first item | Item last focused there |

- When moving fast down the grid (about 4 presses a second), some presses were lost while rows were being drawn: 30 presses moved 20 rows. Measured on an emulator only.
- Since SDK 58, Expo Router shows a blank screen if tabs aren't declared in the layout, and only warns in development builds. A custom tab bar gets `navigateToTab`, not `navigation`.
- Building on Windows needs very short paths, or the 32-bit native build fails.

Not yet run on a real TV.
