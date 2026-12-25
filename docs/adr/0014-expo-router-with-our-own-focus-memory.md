# Expo Router on Android, with our own focus memory

The Android app uses Expo Router on both phone and TV. The two share one list of routes, and each draws its own screens. On TV, Soundfold itself remembers which item had focus on each screen and tab.

We built the same small TV app with Expo Router and with React Navigation, and drove both by remote keys on an Android TV 16 emulator. Focus behaved the same in both. Switching tabs lost the listener's place, and closing a list over the player left it unclear which button had focus, until we added our own memory. Focus therefore doesn't decide between them. Expo Router is Expo's own, and it gives every screen a link without extra setup.

## Considered options

- **React Navigation:** the same focus behavior, but a second navigation library to keep in step with Expo's updates. Since SDK 56 Expo Router has its own copy of it, so the two are no longer one choice.
- **A different library for each:** phone and TV would then keep two lists of routes in one Expo project.

## Consequences

- Route files need default exports, which the [code rules](../code-rules.md) allow for tools that require them. Keep each one thin.
- Since SDK 58, every tab must be declared in its layout. One that isn't draws nothing, and warns only in development.
- The test ran only in an emulator. The TV stage starts by repeating it on a real Google TV, as the [TV interface](../tv-interface.md#still-to-prove) describes.
