# Client architecture and parity

Which app or package owns what, how they fit together, and how a change reaches every client.

## Client boundaries

| Surface | Interface and platform responsibilities |
| --- | --- |
| Browser | A React DOM app owns screens, components, navigation and hooks. Browser adapters provide platform services. |
| Windows | Electron loads the same React DOM app and player. Shell adapters handle Windows integrations. |
| Android phone | The Expo app owns the touch interface and Android adapters. |
| Android Auto | The phone APK provides the car integration and uses the same listening rules. The car controls and browsing entry points belong to the Android integration. [Android Auto](android-auto.md) |
| Android TV | A separate build profile in the Expo project uses shared native controls where they suit remote input. TV owns its screens, focus and navigation. [TV interface](tv-interface.md) |

Browser and Windows builds, including their shared packages and build tooling, are free of Expo, React Native, React Native Web and Uniwind dependencies. Both sides can depend on plain TypeScript for domain types, design tokens and behavior such as Queue transitions, library sorting, playlist selection and cover color calculations. Shared code has no React, DOM or native dependencies. Apps implement platform services and connect them to the shared rules. If two clients implement the same rule, move it to shared code when changing it.

The Expo project uses `react-native-tvos`, a fork of React Native, at the version that matches its Expo SDK. The pair in `apps/android/package.json` played on the Pixel 9 and supported Android Auto browsing and playback on Google's Desktop Head Unit. [Expo's TV build guide](https://docs.expo.dev/guides/building-for-tv/)

The phone and TV profiles build separate APKs. TV screens follow the planned TV stage.

## Repo layout and module boundaries

| Folder | Holds | May import from this repo |
| --- | --- | --- |
| `apps/web` | The React DOM interface and the web playback engine | All four packages |
| `apps/desktop` | The Electron shell and Windows integrations | All four packages, plus the one exception below |
| `apps/android` | The Expo project for phone, Android Auto and TV | All four packages |
| `packages/core` | The running core, the listening and library rules, and the interfaces that others fill in | Nothing |
| `packages/sources` | Navidrome and Audiobookshelf: their formats, sign-in and quirks | `core` |
| `packages/design` | Design tokens, the [icons](visual-design.md#icons), the cover color calculation, the covers it is tested with, and the [app icon's source](visual-design.md#app-icon) | Nothing |
| `packages/text` | [Wording that every app shares](accessibility-and-text.md#text): Medium names, dates, lengths and error messages | `core`, types only |

`tools` holds the repo's own lint rules, check scripts, and the scripts that draw the icons and [write the theme variables](visual-design.md#building-it). No app or package imports it.

Apps never import each other, with one exception. `apps/web` defines a short list of desktop services, such as secure credential storage and update notices. `apps/desktop` fills in that list and packages the finished build of `apps/web`. The web app uses its browser version of a service when the desktop one is absent.

### The core

[One running core](adr/0011-one-shared-running-core.md) does the listening on every client: it follows the rules in [Listening](listening.md) and holds [edits](library-data.md#edits) until a server accepts them. It has no React in it.

- **What an app can do with it.** Read the current state and send commands such as "play this Book". Both are grouped by area: player, library, search, home, playlists, Downloads, Sources, settings and notices. The state is published through [Zustand](code-rules.md#state-and-react), and each app adds thin React hooks, so that a screen redraws only when something it reads has changed. Screens never use a player, a server or storage directly.
- **When it runs.** It starts with the app, not with a screen, so that Android Auto and background work need no screen open. On Android it can count on running in the background only while a foreground service is on, as it is during playback. Without one, its timers stopped soon after the screen locked and carried on when the app came back. With one, timers, requests, retries and time limits kept working through 10 minutes of deep sleep. These results are from the Pixel 9 and from emulators with Android 10 and 17. Jobs for [Downloads](downloads.md#in-the-background) keep it running in the same way for as long as Android allows them. So do [checks for new Episodes](downloads.md#checks-while-the-app-is-closed), for up to 10 minutes.
- **Notices and settings start on their own.** Notices need nothing else, so the strip can still say that the rest of the core didn't start. Settings need only Storage, and are read before the first screen is drawn, so that the app opens in the listener's theme.
- **One at a time.** It is the only user of a device's stored data. In the browser, a second tab says that Soundfold is open in another tab and offers **Use it here**, which pauses the first tab and takes over. That tab only reads the settings, to follow the listener's theme. Stopping the core pauses its player. A tab knows whose turn it is from a [web lock](https://developer.mozilla.org/en-US/docs/Web/API/Web_Locks_API), and every write also checks it inside the database, because a tab can be taken over before it notices. A new tab gives the browser up to 200 ms to finish releasing a closed tab's lock before it offers **Use it here**.

### What the core needs from others

| Interface | Filled in by | Responsible for |
| --- | --- | --- |
| Player | `apps/web`, `apps/android` | Playing the list it is given, joining its items, and reporting what happens. Told to unload, it keeps nothing of the list, also not in what a library or the system saves of it. When it gives up, it reports the failed state first and then the reason |
| Last listening | Only an Android development build, for the [cold-start measurement](measuring.md) | A made-up newer Place. Everywhere else, the core [asks the Sources itself](listening.md#checking-for-a-newer-place) |
| Music on the device | Each client's start-up, from other parts of the core | Whose music it is, its covers, [what the device is called](listening.md#the-shared-queue), the Storage that [keeps the Queue](listening.md#the-queue), where the core records each [play](library-data.md#edits), what is [Downloaded](downloads.md), and which Tracks [the server no longer has](listening.md#what-the-server-no-longer-has) |
| Books and Shows on the device | Each client's start-up, from other parts of the core | Whose Books and Shows they are, the library they are in, the Storage that [keeps their Places](listening.md#places-and-parking) and each Show's speed and auto-play, their settings, what is [Downloaded](downloads.md), and the notices |
| Music Source | `packages/sources` | Music, playlists, favourites, lyrics, the shared Queue and reporting plays |
| Books and Shows Source | `packages/sources` | Books, Shows, Episodes, progress, bookmarks, Up Next, Subscribing and Fetching |
| Storage | Each client | Saving and loading the library copy, Places, pending edits, settings and the [diagnostics record](failures-and-diagnostics.md#the-diagnostics-record) |
| Run mark | The core, in Storage. The browser app keeps its own | Whether the app is in use, for the [diagnostics record](failures-and-diagnostics.md#the-diagnostics-record) |
| Cover store | Each client | Fetching the images of covers, keeping them on the device, and giving each one a local address that a screen can show and read colors from |
| Secure storage | Each client, as set out in [Connecting Sources](connecting-sources.md#signing-in) | Credentials only |
| Downloader | `apps/android`, phone only | Moving one file at a time for each request, also [in the background](downloads.md#in-the-background), carrying on from where it stopped, saying which files are there, and reporting progress, whether there is an allowed network, and the space used and left. The core says how much is left, so that the system keeps the app running or starts it again, and decides what to Download, when, and whether to try again |
| Checks while closed | `apps/android`, phone only | Having Android start a [check for new Episodes](downloads.md#checks-while-the-app-is-closed) from time to time, or no longer, and keeping the app until the core says that it is unused. The core decides whether checks are wanted and what one does |

Clocks and network access are passed in too. That keeps the shared packages free of platform code and lets tests control time and failures. These interfaces are [Effect](code-rules.md#effect) services, so each one names the failures it can report.

- **Player.** The core hands over the whole list, where to start, and each item's gain and speed. The player then handles every join, so gapless playback doesn't depend on our TypeScript waking up in time. It can swap every item but the current one while that one plays on, and it repeats an item or the list by itself. It reports item changes, position, pauses, errors, the end of the list, and buttons pressed on a headset or in the car. The core decides what plays after the list ends.
- **Books are one item,** however many files they have.
- **The core knows what a button means.** The player only reports which one was pressed. How far a skip goes, and that Next skips forward in a Book or an Episode, is decided in the core.
- **Addresses are looked up late.** The player asks for an item's address just before loading it. A renewed sign-in then reaches a long Queue, and a Download can stand in for the stream.
- **A library arrives in parts.** A Source gives its whole library as a stream of parts, and hides how the server pages it. It names the items it couldn't read. The core [decides what to remove](library-data.md#keeping-the-copy-up-to-date).
- **Two kinds of Source.** The two servers share little, so one common interface would be half "not supported". The two interfaces share only connecting, sign-in state and reachability, and the core works with either one missing.

The Player's start and seek positions are measured in seconds from the beginning of the logical item. The plan carries gain and speed for each item and the ordered part lengths for a multi-file Book. That lets Android build one native timeline using placeholder addresses, then resolve the actual addresses and headers as the media requests open. The browser can map a logical position to a file or its MSE timeline and resolve addresses when preloading. Item and position changes, pauses, reconnecting, limited seeking and list completion are reported through player state. Failures and remote requests are events.

A seek or reload changes the position revision on the first affected snapshot. Ordinary playback keeps that revision, so the core can count audio heard from changes in position.

Commands to the player take effect in order, and none waits for an earlier one. A listener can pause while a play command still waits for the first sound. A play command ends once something is heard, the player gives up, or another command replaces it. Play also works while a list is still loading. The core counts on that, because a browser wants to hear soon after a tap that it leads to sound.

The core chooses the [sleep timer](listening.md#sleep-timer)'s deadline or Place. The player owns the fade and pause, and reports when the timer changes and whether it paused playback.

The browser development server exposes `/core-development`. On Android, open `soundfold://core-development` in a debug build. Both screens use the same silent Player and made-up Sources. The development server also has `/player-development`, which gives the app's own player lists that the app can't make, such as an album with each Track's own gain. Android has [the same](measuring.md#android-player). See [Testing](testing.md#one-set-of-checks-per-interface) for the Android check runner.

### Stored data

[SQLite on Android and IndexedDB in the browser](adr/0015-sqlite-and-indexeddb-for-stored-data.md) keep the same simple records, each with an area and a key. A write saves all its changes or none. The browser keeps two marks outside of it, in `localStorage`. One says that the app is in use, which tells the next start whether [it closed unexpectedly](failures-and-diagnostics.md#the-diagnostics-record). A page that is closing can still change that, but not a database. The other says that the database held Places or unsent edits, which tells whether [the browser lost them](failures-and-diagnostics.md#soundfold-itself-breaks).

- **Each record belongs to one Source or to none.** `packages/core/src/source-storage.ts` tells whose it is by its area and key, so that [Disconnect](connecting-sources.md#recovering-or-removing-a-source) can remove all of a Source's and nothing else. A new kind of record gets its key there. What holds a Source's data writes through the Storage of that Source's connection, which drops writes that arrive after it was disconnected.
- **Android keeps no copy of a reply.** React Native would save each one with its whole address, which holds a credential for a cover. Every request from TypeScript goes through `apps/android/src/sources/device-fetch.ts`, which prevents that. Our Kotlin for [Downloads](downloads.md#in-the-background) asks for the same itself, and keeps only the file.
- **It has a version,** one for everything a device stores, saved along with every write. When a new version of Soundfold stores something another way, add a step to `packages/core/src/stored-data.ts` that turns the old records into the new ones. Never change a step that was released.
- **An upgrade that is cut off** carries on from its last finished step.
- **An older Soundfold leaves newer data alone.** It runs without storage instead.
- **What to Download is a record, and the files are apart from it.** The record never says that a file is there, because the app can be killed between the two. `packages/core/src/source-downloads.ts` compares them at each start. What kind of audio each file is, why a file failed, which notices were dismissed and which Shows have automatic Downloads are in records of their own, so that the list isn't saved again for each Track of a long playlist. Each Source has its own records, apart from whether the one notice about storage was dismissed, and the name of a file tells what it belongs to, so that a lost record can be made again. `packages/core/src/downloads.ts` joins the two Sources, which share one Downloader. `packages/core/src/automatic-downloads.ts` decides which Episodes come and go by themselves, and holds the [check](downloads.md#checks-while-the-app-is-closed) that Android starts through `apps/android/src/downloads/episode-checks.ts`. `packages/core/src/gone-downloads.ts` decides what goes because the server no longer has it. The library copy keeps when it was last compared with the whole list, what couldn't be read then and whether a library was suddenly empty, so that this is also known after a restart.
- **A damaged version** costs only the library, which is read from the servers again. The rest stays, as each record is checked when it is read.
- **Without storage,** as when a browser refuses it, the app still opens. [Settings says](failures-and-diagnostics.md#soundfold-itself-breaks) that nothing is saved.

### Native code

Soundfold's Kotlin is in two local Expo modules in `apps/android/modules/`, one for playback and one for [Downloads](adr/0017-own-kotlin-moves-downloads.md), because only that app uses it. The library patch is in `patches/` at the repo root, managed by pnpm. Expo generates the rest of the native project, which is never committed or edited by hand. `apps/android/plugins` holds the changes that the generated project needs, such as those that let it build from a long path or one with a space on Windows.

### Tools

[pnpm and Vite+](adr/0012-pnpm-and-vite-plus.md), with Vite+ as a project dependency at an exact version. The [code rules](code-rules.md#checks) say what runs when, and why Vite+'s checks run through Effect's checker.

| Where | Vite+ does | Something else does |
| --- | --- | --- |
| Whole repo | Linting, formatting, type checking, running tasks | pnpm installs and patches |
| `apps/web`, the packages and `tools` | Building the web app, and tests | Playwright runs the web app's [journeys](journeys.md#web-app) |
| `apps/android` | Starting its scripts | Expo bundles and builds, and Maestro [tests](journeys.md#android-app) |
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

## Same-PR parity

A new feature or user-visible fix lands in one PR across all applicable surfaces from their scheduled release stages. Browser and Windows share the renderer from the first stage, so changes to it also reach the Windows UI before Windows ships. Use each surface's own interaction patterns while keeping the listener's task and result consistent.

In a PR that changes client behavior, include a **Surfaces** section with an entry for Android phone, Android Auto, browser, Windows and Android TV. For each surface, name what the PR covers, identify the later release stage, or explain the concrete platform-specific exception. For example, a download control is specific to Android phone in v1 because browser and TV stream and Windows downloads come later. Shared changes to playback progress still apply to every surface that supports the affected listening flow. If a shared rule changes, verify that each applicable surface uses the same implementation.
