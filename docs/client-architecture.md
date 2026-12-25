# Client architecture and parity

## Client boundaries

| Surface | Interface and platform responsibilities |
| --- | --- |
| Browser | A React DOM app owns screens, components, navigation and hooks. Browser adapters provide platform services. |
| Windows | Electron loads the same React DOM app and player. Shell adapters handle Windows integrations. |
| Android phone | The Expo app owns the touch interface and Android adapters. |
| Android Auto | The phone APK provides the car integration and uses the same listening rules. The car controls and browsing entry points belong to the Android integration. [Android Auto](android-auto.md) |
| Android TV | A separate build profile in the Expo project uses shared native controls where they suit remote input. TV owns its screens, focus and navigation. |

Browser and Windows builds, including their shared packages and build tooling, are free of Expo, React Native, React Native Web and Uniwind dependencies. Both sides can depend on plain TypeScript for domain types, design tokens and behavior such as Queue transitions, library sorting, playlist selection and cover color calculations. Shared code has no React, DOM or native dependencies. Apps implement platform services and connect them to the shared rules. If two clients implement the same rule, move it to shared code when changing it.

Use an Expo SDK and `react-native-tvos` version pair from the first Android scaffold. Before choosing the scaffold versions, verify that the selected playback engine works on the phone with the fork and that Android Auto can browse and control playback. The phone and TV profiles build separate APKs. TV screens follow the planned TV stage. [Expo's TV build guide](https://docs.expo.dev/guides/building-for-tv/)

## Repo layout and module boundaries

| Folder | Holds | May import from this repo |
| --- | --- | --- |
| `apps/web` | The React DOM interface and the web playback engine | All four packages |
| `apps/desktop` | The Electron shell and Windows integrations | All four packages, plus the one exception below |
| `apps/android` | The Expo project for phone, Android Auto and TV | All four packages |
| `packages/core` | The running core, the listening and library rules, and the interfaces that others fill in | Nothing |
| `packages/sources` | Navidrome and Audiobookshelf: their formats, sign-in and quirks | `core` |
| `packages/design` | Design tokens and the cover color calculation | Nothing |
| `packages/text` | [Wording that every app shares](accessibility-and-text.md#text): Medium names, dates, lengths and error messages | `core`, types only |

Apps never import each other, with one exception. `apps/web` defines a short list of desktop services, such as secure credential storage and update notices. `apps/desktop` fills in that list and packages the finished build of `apps/web`. The web app uses its browser version of a service when the desktop one is absent.

### The core

[One running core](adr/0011-one-shared-running-core.md) does the listening on every client: it Parks and resumes, checks for a newer Place, saves progress and holds edits until a server accepts them. It has no React in it.

- **What an app can do with it.** Read the current state and send commands such as "play this Book". Both are grouped by area: player, library, search, home, playlists, Downloads, Sources and settings. The state is published through [Zustand](code-rules.md#state-and-react), and each app adds thin React hooks, so that a screen redraws only when something it reads has changed. Screens never use a player, a server or storage directly.
- **When it runs.** It starts with the app, not with a screen, so that Android Auto and background work need no screen open.
- **One at a time.** It is the only user of a device's stored data. In the browser, a second tab says that Soundfold is open in another tab and offers **Use it here**, which pauses the first tab and takes over.

### What the core needs from others

| Interface | Filled in by | Responsible for |
| --- | --- | --- |
| Player | `apps/web`, `apps/android` | Playing the list it is given, joining its items, and reporting what happens |
| Music Source | `packages/sources` | Music, playlists, favourites, lyrics, the shared Queue and reporting plays |
| Books and Shows Source | `packages/sources` | Books, Shows, Episodes, progress, bookmarks, Up Next, Subscribing and Fetching |
| Storage | Each client | Saving and loading the library copy, Places, pending edits, settings and the [diagnostics record](failures-and-diagnostics.md#the-diagnostics-record) |
| Secure storage | Each client, as set out in [Connecting Sources](#connecting-sources) | Credentials only |
| Downloader | `apps/android`, phone only | Moving files in the background and reporting space used. The core decides what to Download and when |

Clocks and network access are passed in too. That keeps the shared packages free of platform code and lets tests control time and failures. These interfaces are [Effect](code-rules.md#effect) services, so each one names the failures it can report.

- **Player.** The core hands over the whole list, where to start, and each item's gain and speed. The player then handles every join, so gapless playback doesn't depend on our TypeScript waking up in time. It reports item changes, position, pauses, errors, the end of the list, and buttons pressed on a headset or in the car. The core decides what plays after the list ends.
- **Books are one item,** however many files they have.
- **Addresses are looked up late.** The player asks for an item's address just before loading it. A renewed sign-in then reaches a long Queue, and a Download can stand in for the stream.
- **Two kinds of Source.** The two servers share little, so one common interface would be half "not supported". The two interfaces share only connecting, sign-in state and reachability, and the core works with either one missing.

### Native code

Soundfold's Kotlin is a local Expo module in `apps/android/modules/`, because only that app uses it. The library patch is in `patches/` at the repo root, managed by pnpm. Expo generates the rest of the native project, which is never committed or edited by hand.

### Tools

[pnpm and Vite+](adr/0012-pnpm-and-vite-plus.md), with Vite+ as a project dependency at an exact version. The [code rules](code-rules.md#checks) say what runs when, and why Vite+'s checks run through Effect's checker.

| Where | Vite+ does | Something else does |
| --- | --- | --- |
| Whole repo | Linting, formatting, type checking, running tasks | pnpm installs and patches |
| `apps/web` and the packages | Building the web app, and tests | |
| `apps/android` | Starting its scripts | Expo bundles and builds, and Maestro [tests](testing.md#android-app) |
| `apps/desktop` | Building the TypeScript | electron-builder makes the installer |

Apps use the packages directly as TypeScript, so the packages have no build step.

To run a task only where something changed, use pnpm's filter, such as `pnpm --filter "...[origin/develop]" run <task>`. Vite+ has no such filter: `vp run --filter "[origin/develop]"` matches nothing and still reports success. Add `--fail-if-no-match` to any `vp run --filter` in CI.

### Enforcing the boundaries

Each of these fails the checks on a PR:

- Importing a package that isn't declared, or reaching past another package's public entry point.
- An import that the table above doesn't allow, or a circular one.
- Using browser, Node or React Native features in `core`, `sources`, `design` or `text`. They are type-checked without those types.
- Importing `react-native-audio-browser` anywhere in `apps/android` except its playback folder.
- Importing Expo, React Native, React Native Web or Uniwind in `apps/web` or `apps/desktop`.

## Browser hosting and server access

Serve the React app as static files on localhost or at an HTTPS URL. Both options are Docker-free. The browser connects directly to the listener's existing Navidrome and Audiobookshelf servers using the URLs entered when connecting each Source.

For an HTTPS deployment, use HTTPS URLs for the connected servers so browsers can load API responses and media. Servers can stay on a private network as long as the listener's browser can reach them. The browser may ask for local network access. Document these requirements for both local and hosted use, including any HTTPS setup needed at an existing reverse proxy. [Mixed content](https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Mixed_content) · [Local network access](https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Local_network_access)

- **Navidrome.** The OpenSubsonic endpoints allow cross-origin requests by default. If an existing reverse proxy is in front of Navidrome, ensure it preserves the CORS headers on API and media responses. [Navidrome API docs](https://www.navidrome.org/docs/developers/subsonic-api/#quick-reference)
- **Audiobookshelf.** For a cross-origin connection, an administrator adds the Soundfold app's exact origin to `allowedOrigins`. Use the scheme, hostname and port, as in `http://localhost:5173` or `https://soundfold.example.com`. If the listener uses both, add both origins. [Audiobookshelf v3.0.1 CORS behavior](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/Server.js#L330-L354)

Before releasing the browser app, verify sign-in and streaming from localhost and from an HTTPS deployment against both servers. For Audiobookshelf, also verify session refresh and authenticated cross-origin requests in supported browsers. Document the setup steps and any version-specific configuration required by those checks.

## Android and browser updates

While releases are private, testers sign in to GitHub in their browser and get the signed APK or static browser bundle from [GitHub Releases](https://github.com/Jcanotorr06/soundfold/releases). Android testers install the APK over the existing app. Browser testers replace their local or hosted build.

Once releases are public, Settings offers **Check for updates** on Android and in the browser. A manual check contacts GitHub immediately and reports a clear error if it fails. Automatic checks are off by default. If a listener opts in, Soundfold checks on open at most once every 24 hours per Android installation or browser profile. Settings shows a quiet notice when GitHub Releases has a newer stable build for that app. Release candidates are excluded.

- **Android phone and Android Auto.** Settings links to the official APK. The listener installs it through Android's usual prompt. Android Auto updates with the phone app. Obtainium is optional.
- **Android TV.** When the TV APK ships, Settings shows a QR code for the official release page so the listener can open the install guide on their phone.
- **Browser.** Settings shows the running build's version and links to the newer static bundle and deployment instructions when an update is available. Whoever hosts Soundfold replaces the entire static build at the same address, whether on localhost or HTTPS. Open tabs keep running, and listeners reload when convenient after deployment.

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

[Failures and diagnostics](failures-and-diagnostics.md#a-source-cant-be-reached) covers a Source that can't be reached. This section covers a rejected sign-in and disconnecting.

Refresh Audiobookshelf sessions silently while playable audio continues. When a Source definitively rejects credentials, keep its Place and offer **Sign in again** for that Source. Let the current audio play as long as it can. If it stops, offer **Resume** after sign-in and the usual check for a newer Place. Keep the other Source usable and keep the existing sign-in when a request fails because the server is unreachable.

Signing in again to the same account on the same server keeps that Source's device data. **Disconnect** in Settings asks for confirmation before removing its credentials, library copy, local Places, Recent Queues, speeds, unsent edits, diagnostics entries and Downloads from the device. If some edits haven't been sent, the confirmation says so. Replacing a Source with a different account or server requires the same confirmation.

## Library data

### What is shared and what stays separate

Tracks, albums, Books, Shows and Episodes each keep their own types, fields and rules. Where Mediums mix, as in home, search and Parked covers, they share only a small summary: Medium, title, second line, cover, dates and what a tap does. Only the code that talks to a server knows that server's formats. The rules are shared TypeScript, and each app supplies storage and network access.

- **One Library per Medium.** Merge a server's separate libraries of the same kind. A setting on each device can hide one of them from browsing, search and home.
- **Ebooks.** Leave out Audiobookshelf items that have no audio.
- **Other people's playlists.** Show Navidrome playlists that others made public, with the owner's name. They can be played but not edited, and don't appear on home.

### The copy on each device

Every client keeps a [copy of the library list](adr/0009-library-copy-on-every-device.md), and search, sorting and home use it. It holds Episode titles, dates and durations. Episode notes load when the Episode is opened. The browser's copy survives a reload and is used again after signing in to the same account.

While the app runs, the core holds the list in memory, and storage only saves and loads it. 50,000 made-up Tracks took 15 to 31 MB and under 5 ms for a plain text search on a PC. The first library ticket must measure the real thing on the Pixel 9, and the TV stage on a TV. Playback never waits for the list to load, so that the car starts quickly.

On a new device, fill home first with a few quick requests so that something can be played, then load the rest behind a thin progress line. Search covers what has arrived and says that it is still loading. One slow server never holds up the other's results.

Cache covers by the server's cover ID or the item's last change, not by address. Password sign-in to Navidrome puts a new salt in every address.

### Keeping the copy up to date

Show stored data at once and update it in place, without a spinner. Check when the app is opened or returned to. Pulling down, or a refresh button, forces a full check. Background checks are limited to Shows with automatic Downloads turned on.

| Data | When it is read again |
| --- | --- |
| Progress, bookmarks, favourites, the Queue, Up Next and playlists | Every time the app is opened or returned to |
| The music list | When Navidrome's `getScanStatus` shows that a new scan has finished |
| The Books and Shows lists | At most once an hour, comparing each item's `updatedAt` |

While the app is open, listen to Audiobookshelf's live events and ask Navidrome every few minutes. Events can be missed, so treat them only as a prompt to check. Read a Show's Episodes again only when the Show itself has changed.

Never treat a failed or unexpectedly empty reply as "everything was deleted". Navidrome's search hides its own errors, and its order of artist roles changes between reads, so sort those before comparing.

When something is gone from the server, it quietly leaves lists, Queues and home. If it was playing or Parked, a short notice says so. Confirmed removals also remove the Download after any ongoing playback finishes. Don't match it to a similar item: [Tracks keep their IDs](https://github.com/Jcanotorr06/soundfold/issues/29#issuecomment-8051537493) through renames, title and Track number edits, and moves.

### Search

One ranked list for all three Mediums, ignoring capitals and accents. No Medium gets a head start.

1. The exact name, then names that start with the words, then names that contain them, then near misses for small typos.
2. Within each step, a match on the item's own name beats one on its artist, author, narrator or series.
3. Between equals, recently played or favourited items come first. After that, artists, albums, Books and Shows come before single Tracks and Episodes.

Episodes match by title only, not by their notes.

### Sorting names

Sort by the name the server supplies for sorting, so that its own choice of ignored words stands. The two servers differ:

| Server | Field | Leading words ignored by default |
| --- | --- | --- |
| Navidrome | `sortName` | The El La Los Las Le Les Os As O A |
| Audiobookshelf | `titleIgnorePrefix`, or `nameIgnorePrefix` for a series | The A |

So "La Bamba" sorts under B in music and under L in Books. Audiobookshelf may write the name as "Good Book, The". Where a server supplies none, ignore a leading "The", "A" or "An".

Ignore capitals and accents, and compare numbers by value, so that "Track 2" comes before "Track 10". The order is the same on every device, whatever its language.

### Mixed rows on home

- **Pick up again.** Unfinished Books and Episodes from any device and this device's Recent Queues, latest first.
- **New Episodes.** Episodes published in the last 30 days that haven't been started, newest first. An old Episode that was just Fetched doesn't appear.
- **Just added.** The 20 newest albums and Books, by the date the server got them. A large import can fill the row for a while.

Dismissing a Book or Episode applies on every device, because Audiobookshelf stores it. It also leaves "continue listening" in Audiobookshelf's own apps, and playing it again brings it back. Audiobookshelf's `items-in-progress` call ignores this, so filter its results. Dismissing music applies to that device only.

To decide which Medium was listened to last on any device, compare the times the two servers give. Correct for a wrong server clock only where its current time can be read. A mistake here only changes which line is the big one, because nothing starts by itself.

### Edits

An edit shows at once and is stored on the device until the server accepts it, even if the app closes. If the server refuses it, undo it and show a short notice. Retry after a failed connection, never after a refusal.

- **Playlists.** Adding Tracks can wait for a connection. Removing or reordering them, and deleting a playlist, need one, because Navidrome removes Tracks by position and a late removal could hit the wrong one. Check that the playlist hasn't changed just before writing. Soundfold uses [only Navidrome's public API](adr/0010-public-navidrome-api-only.md).
- **Long lists.** Navidrome takes just under 10,000 Tracks in one request. A longer playlist can be extended in parts, but a longer Queue can't be saved there.
- **Plays.** A Track counts as played after half its length or four minutes, whichever comes first. Navidrome counts a repeated report twice, and answers "ok" even when it failed. When a reply is lost, check the Track's last-played time before sending again. If that doesn't settle it, don't resend: missing a play is better than counting it twice.

### The shared Queue

The [rules for who saves](adr/0001-most-recent-listening-wins.md) need each device to notice the others.

- Each device saves under its own name, such as "Soundfold on Pixel 9", as the client name (`c`). The listener can change it in Settings. A notice can then say "Continued from Pixel 9".
- When it starts, resumes or changes the Queue, a device reads who saved last and when. A save by another Subsonic app counts like one from another device.
- While playing, it checks `getNowPlaying` instead, because reading a long Queue every 30 seconds is wasteful. This is untested, so the ticket that builds it must prove on a real server that two devices of one account can tell each other apart, with an API key and with a password.
- A Queue can read as empty while another device is saving it, so read again before believing it.

### Up Next

[Up Next](adr/0002-up-next-as-audiobookshelf-playlist.md) is a playlist named "Up Next" with the marker "Managed by Soundfold" in its description. Devices look for the marker, so a listener's own playlist with the same name is left alone. If two devices each made one, merge them. If it was deleted elsewhere, Up Next is empty.

On the phone, additions, removals and moves work offline. On reconnect, read the latest Up Next and apply the pending edits by Episode identity. Keep unrelated changes from other devices. A move only affects an Episode still in Up Next. An Episode that finishes offline leaves Up Next under the same rules as one that finishes online.

### Episodes the server doesn't hold

For admins, a Show's page opens at once with the Episodes the server holds and the last feed that was read, then reads the feed again. Auto-play uses the stored feed for its "Skipped 2 Episodes" notice and never waits for a new one. With no stored feed there is no notice.

## Downloads and offline listening on Android phone

- **What to Download.** Offer individual Tracks, albums, playlists, full Books and individual Episodes that the Source holds. Download from the item's page or the player's more menu. An album or playlist Download takes the Tracks listed when the listener starts it. Use the original audio when the Source provides it. A Book is available offline when all its audio files are ready.
- **Network.** Downloads can continue in the Android background. Use Wi-Fi by default. On cellular, start or resume transfers only when **Downloads over cellular** is enabled in Settings. Pause pending transfers when the network stops meeting that setting and resume when it meets it again.
- **Automatic Downloads.** Downloads start in manual mode. The listener can opt in per Show. Check opted-in Shows in the background when the network allows, and Download Episodes published after opt-in once the Source has Fetched them. Older Episodes can be Downloaded on request. Remove an automatic Download when the listener finishes the Episode. Keep unfinished Episodes and manual Downloads until the listener removes them, unless the Source confirms that the audio is gone.
- **Storage.** Use private app storage with a configurable limit of 10 GB by default. If a Download would exceed the limit or Android reports low storage, pause it and show what needs to be freed. Freeing space or increasing the limit lets pending Downloads continue. Display how much space Downloads use in Settings. [Stalled and failed Downloads](failures-and-diagnostics.md#a-download-stalls) each show a state.
- **While a Source is unreachable.** Keep cached Library results visible, mark playable Downloads, and keep the **Downloaded** filter one tap away in each Library. A failed refresh keeps the Downloads. If playback reaches an unavailable Track or Episode in the Queue or Up Next, stop there, preserve the order, and offer to jump to the next Downloaded entry when there is one.

### Syncing listening after reconnecting

Use the [most recent listening rule](adr/0001-most-recent-listening-wins.md). These rules apply to any client that lost its connection while playing, though only the phone can start listening offline. Keep the device's Place, when the listening happened, and the last known server state. Read the current Place before writing any offline progress. When reliable evidence shows which listening was most recent, use that Place. A server write time can differ from the time someone listened. If the order is unclear, keep the server's Place as the shared Place and retain the device's Place for recovery. Reconnecting never changes audio that is already playing.

- **Music.** Compare offline listening with the latest Navidrome Queue before saving. Read a temporarily empty Queue again as in the shared Queue rules. Treat the last save time as a server write time, and use the previously read Queue and any reliable listening evidence to resolve the conflict. If the device loses the comparison, keep its Queue as a Recent Queue. Report offline plays independently of which Queue wins, using the original play times and the existing retry rules.
- **Books and Episodes.** For each Book or Episode whose position on the device wins, send only its latest winning position and read the saved position and time back. [Testing Audiobookshelf](https://github.com/Jcanotorr06/soundfold/issues/29#issuecomment-8051537493) found that it can stamp the first offline progress with server time and can misread times on a server outside UTC. Sending one position avoids an earlier position taking that first write. If the order is unclear or the saved result cannot be verified, preserve the device's Place. Any later write needs a fresh comparison that establishes that Place as newer. Keep progress pending through connection failures and compare again on reconnect.
- **Recovery.** On an affected Book or Episode, offer [**Resume from this device**](failures-and-diagnostics.md#progress-cant-be-verified) and show both positions before the listener taps. A displaced Queue is available through Recent Queues. Resuming either one starts a new listening session under the usual sync rules.

## Browser and Windows playback

Browser and Windows use the same React DOM player and web playback engine. Electron supplies Windows integration, including the app identity shown in the system media controls and volume mixer. [Electron decision](adr/0006-electron-and-shared-web-playback.md)

- **Music.** Use Media Source Extensions (MSE) for gapless FLAC on supported desktop playback paths. When the MSE path is unavailable, use two preloaded audio elements and allow audible gaps. MP3 transitions are best effort across browsers and Windows. [Gapless playback prototype](https://github.com/Jcanotorr06/soundfold/issues/24#issuecomment-8047873708)
- **Android browsers.** Playback through Track joins with the screen locked is best effort in v1. Chrome and Firefox continued on the supported paths tested on the Pixel 9, including with ReplayGain enabled. [Locked-screen listening results](https://github.com/Jcanotorr06/soundfold/issues/36#issuecomment-8056338211)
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

[Accessibility and text](accessibility-and-text.md) sets what every screen must meet for contrast, motion, text size, screen readers and keyboards.

Use Tailwind for the browser and Windows UI. Use Tailwind through Uniwind in the Expo app, with separate phone and TV build settings so TV-specific styles apply to the TV profile. Share token values such as color roles, spacing and typography. Each interface maps those values to its own styles. [Uniwind's Metro configuration](https://docs.uniwind.dev/api/metro-config#istv)

Reusable controls own their appearance and states. When a treatment is useful across features, give the control a named variant. Keep feature-specific styling with the feature and layout with the component arranging its children.

- **Browser and Windows** use semantic HTML and app-local primitives for common controls. The primitives start as [shadcn](https://ui.shadcn.com/) components on Base UI, copied into `apps/web` and restyled for Fluid. Its linter, `@shadcn/lint`, rejects hardcoded colors and restyling a primitive from a screen. Cover colors reach components through theme variables. TanStack Router handles pages and links. Put Tailwind classes with the component that renders the element. Use CSS for runtime theme variables and cases such as animations or browser integration that component utilities cannot express. The Tracks table is rendered in the DOM, with keyboard navigation, pointer selection, context menus and drag and drop.
- **Android phone and TV** both use [Expo Router](adr/0014-expo-router-with-our-own-focus-memory.md) and share one list of routes.
- **Android phone** uses native controls and app-local primitives styled with Uniwind. Screens use touch interactions.
- **Android TV** gives the focused control a visible state and makes every action reachable with a remote. It draws its own screens, set out in [TV interface](tv-interface.md).

Fluid uses one shared TypeScript algorithm for cover colors, text contrast and neutral fallback. Browser and Android adapters decode cover images and supply pixels. If sampling fails, keep displaying the cover with a neutral background. Cache the derived background per cover, and meet the [contrast levels](accessibility-and-text.md#design-rules). On Home and TV, color follows the cover in focus. Elsewhere it follows what is playing.

Keep covers whole and use Mona Sans, from its Fontsource package, at a wide width and regular weight. Use the agreed progress shape for each Medium, with the Track wave animating during playback. Honor [reduced motion](accessibility-and-text.md#design-rules) and keep the TV background still.

## Same-PR parity

A new feature or user-visible fix lands in one PR across all applicable surfaces from their scheduled release stages. Browser and Windows share the renderer from the first stage, so changes to it also reach the Windows UI before Windows ships. Use each surface's own interaction patterns while keeping the listener's task and result consistent.

In a PR that changes client behavior, include a **Surfaces** section with an entry for Android phone, Android Auto, browser, Windows and Android TV. For each surface, name what the PR covers, identify the later release stage, or explain the concrete platform-specific exception. For example, a download control is specific to Android phone in v1 because browser and TV stream and Windows downloads come later. Shared changes to playback progress still apply to every surface that supports the affected listening flow. If a shared rule changes, verify that each applicable surface uses the same implementation.
