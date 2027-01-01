# SQLite and IndexedDB for stored data

Each app fills in the core's Storage with a database: `expo-sqlite` on Android, and IndexedDB in the browser and on Windows. Both hold the same simple records, so the core's rules for what is stored, and for upgrading it, are written once.

Storage has to save several changes together or not at all, even when the app is killed halfway, because a **Place** saved without the edit that goes with it is a wrong Place. Both databases do that by themselves. They can also hold the [library copy](0009-library-copy-on-every-device.md) of up to roughly 50,000 **Tracks**, which arrives later.

The owner approved `expo-sqlite`, because it adds native code to the Android app. Expo makes it and releases it with each SDK.

## Considered options

- **Files, through `expo-file-system`:** already in the Android app, so no new native code. But a format that survives being cut off halfway would be ours to build, and the library has no way to make sure that a file has reached the disk.
- **`localStorage` in the browser:** simpler, and ready before the first screen. But it holds only about 5 MB, and can't save several changes together.

## Consequences

- Moving to another database later means moving every listener's data.
- Reading takes a moment on both, so the first screen waits for the settings.
- IndexedDB lets several tabs write, so the browser app needs its own way to [keep to one](../client-architecture.md#the-core).
