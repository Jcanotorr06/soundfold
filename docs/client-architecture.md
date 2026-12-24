# Client architecture and parity

## Client boundaries

| Surface | Interface and platform responsibilities |
| --- | --- |
| Browser | A React DOM app owns screens, components, navigation and hooks. Browser adapters provide platform services. |
| Windows | Electron loads the same React DOM app and player. Shell adapters handle Windows integrations. |
| Android phone | The Expo app owns the touch interface and Android adapters. |
| Android Auto | The phone APK provides the car integration and uses the same listening rules. The car controls and browsing entry points belong to the Android integration. |
| Android TV | A separate build profile in the Expo project uses shared native controls where they suit remote input. TV owns its screens, focus and navigation. |

Browser and Windows builds, including their shared packages and build tooling, are free of Expo, React Native, React Native Web and Uniwind dependencies. Both sides can depend on plain TypeScript for domain types, design tokens and behavior such as Queue transitions, library sorting, playlist selection and cover color calculations. Shared code has no React, DOM or native dependencies. Apps implement platform services and connect them to the shared rules. If two clients implement the same rule, move it to shared code when changing it.

Use an Expo SDK and `react-native-tvos` version pair from the first Android scaffold. Before choosing the scaffold versions, verify that the selected playback engine works on the phone with the fork and that Android Auto can browse and control playback. The phone and TV profiles build separate APKs. TV screens follow the planned TV stage. [Expo's TV build guide](https://docs.expo.dev/guides/building-for-tv/)

## Browser and Windows playback

Browser and Windows use the same React DOM player and web playback engine. Electron supplies Windows integration, including the app identity shown in the system media controls and volume mixer. [Electron decision](adr/0006-electron-and-shared-web-playback.md)

- **Music.** Use Media Source Extensions (MSE) for gapless FLAC on supported desktop playback paths. When the MSE path is unavailable, use two preloaded audio elements and allow audible gaps. MP3 transitions are best effort across browsers and Windows. [Gapless playback prototype](https://github.com/Jcanotorr06/soundfold/issues/24#issuecomment-8047873708)
- **ReplayGain.** Apply the gain for the Track actually playing. Check that a pause and resume, seek, or buffering stall near a Track boundary keeps the gain correct on both sides of the join. [Pause and resume result](https://github.com/Jcanotorr06/soundfold/issues/24#issuecomment-8047594183)
- **Books and Episodes.** Use HTML media playback for spoken audio. On verified desktop playback paths, Book chapter jumps and resume must land within one second of the requested audio. Verify the decoded audio against a reference, including a long variable-bitrate MP3, because the reported playback time can match while the audio is off. Keep the Book playable and show when seeking is limited on an affected path. [Book seek measurements](https://github.com/Jcanotorr06/soundfold/issues/24#issuecomment-8047594183)

## UI and styling

Use Tailwind for the browser and Windows UI. Use Tailwind through Uniwind in the Expo app, with separate phone and TV build settings so TV-specific styles apply to the TV profile. Share token values such as color roles, spacing and typography. Each interface maps those values to its own styles. [Uniwind's Metro configuration](https://docs.uniwind.dev/api/metro-config#istv)

Reusable controls own their appearance and states. When a treatment is useful across features, give the control a named variant. Keep feature-specific styling with the feature and layout with the component arranging its children.

- **Browser and Windows** use semantic HTML and app-local primitives for common controls. Put Tailwind classes with the component that renders the element. Use CSS for runtime theme variables and cases such as animations or browser integration that component utilities cannot express. The Tracks table is rendered in the DOM, with keyboard navigation, pointer selection, context menus and drag and drop.
- **Android phone** uses native controls and app-local primitives styled with Uniwind. Screens use touch interactions.
- **Android TV** gives the focused control a visible state and makes every action reachable with a remote. Use TV-specific layouts and focus behavior where required.

Fluid uses one shared TypeScript algorithm for cover colors, text contrast and neutral fallback. Browser and Android adapters decode cover images and supply pixels. If sampling fails, keep displaying the cover with a neutral background. Cache the derived background per cover, and keep main text at a contrast ratio of at least 4.5:1. On Home and TV, color follows the cover in focus. Elsewhere it follows what is playing.

Keep covers whole and use Mona Sans at a wide width and regular weight. Use the agreed progress shape for each Medium, with the Track wave animating during playback. Honor reduced motion and keep the TV background still.

## Same-PR parity

A new feature or user-visible fix lands in one PR across all applicable surfaces from their scheduled release stages. Browser and Windows share the renderer from the first stage, so changes to it also reach the Windows UI before Windows ships. Use each surface's own interaction patterns while keeping the listener's task and result consistent.

In a PR that changes client behavior, include a **Surfaces** section with an entry for Android phone, Android Auto, browser, Windows and Android TV. For each surface, name what the PR covers, identify the later release stage, or explain the concrete platform-specific exception. For example, a download control is specific to Android phone in v1 because browser and TV stream and Windows downloads come later. Shared changes to playback progress still apply to every surface that supports the affected listening flow. If a shared rule changes, verify that each applicable surface uses the same implementation.
