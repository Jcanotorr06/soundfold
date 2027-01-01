# Our own Kotlin moves Downloads

On Android, **Downloads** are moved by a small Kotlin module of our own, `apps/android/modules/soundfold-downloads`. Expo's `expo-background-task` starts the check for new **Episodes** while the app is closed. What to Download, when to try again and what a failure means stays in TypeScript.

Android lets an app work without a screen only in ways that it controls, and no single one fits every version. The module therefore asks for the best one that Android allows at that moment:

| When | What Android offers | Its limits |
| --- | --- | --- |
| The app is open, Android 14 and later | A user-initiated transfer job | Made for this. No daily quota. Needs a notification, and can't be started while the app is closed |
| The app is open, Android 10 to 13 | A foreground service for data, and an ordinary job that starts the app again | No time limit on these versions |
| The app is closed | An ordinary job | About 10 minutes at a time, then again later. Android gives rarely opened apps less |

[Downloads](../downloads.md#in-the-background) says what this means for a listener, and what was measured.

Android starts the app again after it was killed. The core then looks up the address of each unfinished file again, so neither an address nor a password is stored with a transfer.

The owner approved the Kotlin, `expo-background-task` with the two packages it brings, `expo-task-manager` and `unimodules-app-loader`, and these permissions: user-initiated jobs, starting again after a reboot, and notifications. Only the last one is asked for on the screen.

## Considered options

- **`expo-file-system`:** already in the app, but has nothing that keeps a transfer going once the screen is locked.
- **`react-native-background-downloader`:** the closest ready-made one, and it uses the same ways. But it is about 10,000 lines of Kotlin, keeps the server's sign-in details unencrypted on the phone to resume with, and doesn't check that the server still has the same file before it carries on.
- **Android's own DownloadManager:** runs outside the app, so it would be handed the sign-in details. Its documentation offers only external storage and the shared Downloads folder for the files.
- **A foreground service on every version:** stops after 6 hours a day for apps made for Android 15 or later, and can't be started while the app is closed.
- **The check in our own Kotlin too:** fewer packages, and it could wait for Wi-Fi. The owner chose Expo's package, which leaves us less Kotlin to keep.

## Consequences

- Expo's check waits for any network, not for Wi-Fi. The core has to look at the network itself before it uses one.
- Expo plans each check when the one before it ends. It can't be relied on for an exact time.
- On Android 12 and 13, a transfer that lost its network while the app was closed goes on in turns of about 10 minutes until the app is opened.
