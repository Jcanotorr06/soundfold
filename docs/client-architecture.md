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

## Browser hosting and server access

Serve the React app as static files on localhost or at an HTTPS URL. Both options are Docker-free. The browser connects directly to the listener's existing Navidrome and Audiobookshelf servers using the URLs entered when connecting each Source.

For an HTTPS deployment, use HTTPS URLs for the connected servers so browsers can load API responses and media. Servers can stay on a private network as long as the listener's browser can reach them. The browser may ask for local network access. Document these requirements for both local and hosted use, including any HTTPS setup needed at an existing reverse proxy. [Mixed content](https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Mixed_content) · [Local network access](https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Local_network_access)

- **Navidrome.** The OpenSubsonic endpoints allow cross-origin requests by default. If an existing reverse proxy is in front of Navidrome, ensure it preserves the CORS headers on API and media responses. [Navidrome API docs](https://www.navidrome.org/docs/developers/subsonic-api/#quick-reference)
- **Audiobookshelf.** For a cross-origin connection, an administrator adds the Soundfold app's exact origin to `allowedOrigins`. Use the scheme, hostname and port, as in `http://localhost:5173` or `https://soundfold.example.com`. If the listener uses both, add both origins. [Audiobookshelf v3.0.1 CORS behavior](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/Server.js#L330-L354)

Before releasing the browser app, verify sign-in and streaming from localhost and from an HTTPS deployment against both servers. For Audiobookshelf, also verify session refresh and authenticated cross-origin requests in supported browsers. Document the setup steps and any version-specific configuration required by those checks.

## Connecting Sources

With no Sources set up, open a **Connect a Source** screen. After the first successful connection, open Home. Home, Search and Library show the Mediums supplied by the connected Sources. The listener can connect the second Source in Settings. Each install can connect to one Navidrome account and one Audiobookshelf account.

- **Navidrome 0.65.0 or later.** Recommend an API key created under **Players & API keys**, with a separate key per install. Also offer a username and password. Use OpenSubsonic's token-and-salt authentication for the password option, with a fresh salt for each request. [Navidrome authentication](https://navidrome.org/docs/developers/subsonic-api/#authentication) · [OpenSubsonic authentication](https://opensubsonic.github.io/docs/api-reference/#authentication)
- **Audiobookshelf v3 or later.** Sign in with a local username and password, discard the password after sign-in, and use the server's access and rotating refresh tokens. Defer OpenID Connect. [Audiobookshelf token flow](https://github.com/advplyr/audiobookshelf/discussions/4460)
- **Server addresses.** Prefer HTTPS and validate server certificates. Allow plain HTTP for a local server only after the listener confirms the exact address and when the platform permits it. The HTTPS deployment of the browser app follows the server URL requirements above.
- **Credential storage.** Keep credentials in Android Keystore-backed storage on phone and TV, and use Electron's OS-backed storage on Windows. In the browser, remember the server address and account name. Keep credentials in page memory and ask the listener to sign in again after a reload. [Expo SecureStore](https://docs.expo.dev/versions/latest/sdk/securestore/) · [Electron safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage)

### Android TV setup

Offer a one-time QR code on the TV that Soundfold on an Android phone can scan when both devices are on the same local network. The listener chooses the Sources, checks the prefilled addresses and account names, supplies fresh sign-in details for the TV, and approves the transfer. Authenticate the TV and encrypt the transfer directly between devices. The QR code carries pairing information only. The TV signs in directly to each server, using a separate Navidrome key when the listener chooses key authentication and starting its own Audiobookshelf session. End pairing when setup finishes or the request expires.

Verify both Sources on a real TV before shipping QR pairing. Keep manual sign-in available with the remote and the on-screen keyboard. It also serves as the release fallback if the QR approach falls short. [Google TV phone remote keyboard](https://support.google.com/googletv/answer/11136134?hl=en)

### Recovering or removing a Source

Refresh Audiobookshelf sessions silently while playable audio continues. When a Source definitively rejects credentials, keep its Place and offer **Sign in again** for that Source. Let the current audio play as long as it can. If it stops, offer **Resume** after sign-in and the usual check for a newer Place. Keep the other Source usable and keep the existing sign-in when a request fails because the server is unreachable.

Signing in again to the same account on the same server keeps that Source's device data. **Disconnect** in Settings asks for confirmation before removing its credentials, cached library, local Places and Downloads from the device. Replacing a Source with a different account or server requires the same confirmation.

## Browser and Windows playback

Browser and Windows use the same React DOM player and web playback engine. Electron supplies Windows integration, including the app identity shown in the system media controls and volume mixer. [Electron decision](adr/0006-electron-and-shared-web-playback.md)

- **Music.** Use Media Source Extensions (MSE) for gapless FLAC on supported desktop playback paths. When the MSE path is unavailable, use two preloaded audio elements and allow audible gaps. MP3 transitions are best effort across browsers and Windows. [Gapless playback prototype](https://github.com/Jcanotorr06/soundfold/issues/24#issuecomment-8047873708)
- **ReplayGain.** Apply the gain for the Track actually playing. Check that a pause and resume, seek, or buffering stall near a Track boundary keeps the gain correct on both sides of the join. [Pause and resume result](https://github.com/Jcanotorr06/soundfold/issues/24#issuecomment-8047594183)
- **Books and Episodes.** Use HTML media playback for spoken audio. On verified desktop playback paths, Book chapter jumps and resume must land within one second of the requested audio. Verify the decoded audio against a reference, including a long variable-bitrate MP3, because the reported playback time can match while the audio is off. Keep the Book playable and show when seeking is limited on an affected path. [Book seek measurements](https://github.com/Jcanotorr06/soundfold/issues/24#issuecomment-8047594183)

## Android playback

Android phone, Android Auto and Android TV use `react-native-audio-browser` with a thin patch. The app reaches it only through Soundfold's own playback interface. [Android playback decision](adr/0008-android-playback-on-a-patched-library.md)

- **Kotlin.** Our native module does three things: ReplayGain, playing a multi-file Book as one, and extra car buttons. Everything else is TypeScript on the library's existing controls.
- **Speed.** The library keeps one speed for everything and restores it after a restart, so set the speed whenever the Medium changes.
- **Skip lengths.** Handle remote jumps in TypeScript. Otherwise headset, lock screen and car buttons use Media3's own lengths.
- **Headset play after the app was killed.** The library's source suggests that TypeScript can check for a newer Place first. This is untested, so the first playback ticket must prove it on a real phone.
- **Versions.** Use the latest stable library and Media3, never a pre-release, and pin exact versions. Each update gets its own PR, which repeats the prototype's gapless, ReplayGain, Book and car checks on a real phone.
- **Gapless.** FLAC is exact on Media3 1.11.1. MP3, Opus and AAC have gaps of about 5 to 17 ms, which the 1.12 release candidate fixed on a Pixel 9. `0.1.0` doesn't wait for stable 1.12; if it ships without it, the changelog mentions the gaps. Gapless MP3, Opus and AAC must work by `1.0.0`. [Measurements](https://github.com/Jcanotorr06/soundfold/tree/prototype/android-playback/prototypes/android-playback)

## Playback rules on every client

- **ReplayGain.** Use the album value while the Queue plays an album in order, and the Track value otherwise. A setting can force either one or turn ReplayGain off. Never boost a Track so far that it distorts, and play Tracks without values unchanged.
- **Sleep timer.** A timer in minutes fades out over its last 30 seconds. A timer set to the end of a chapter, Episode or Track stops exactly there, at full volume.
- **Checking for a newer Place.** Resuming within a minute of pausing is instant. After a longer pause, or when the app has just started, check first and show playback as loading, for up to about a second.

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
