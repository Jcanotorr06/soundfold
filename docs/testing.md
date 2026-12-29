# Testing

What is tested where, what CI runs, and what needs the owner.

## What earns a test

- Keep a test only if it catches a realistic mistake that the types and lint would miss. There is no coverage target.
- Every bug fix shows proof in its PR that it works. It adds a permanent test when the bug could lose a Place, an edit or a Download, or stop playback.
- A PR that changes a screen includes before and after images. Capture the before images before the first change to the screen. [Add both sets to the PR](branching-and-releases.md#pictures-in-a-pr). There are no screenshot-comparison tests.
- Fix or remove a test that fails at random, with a ticket. Never retry it automatically.
- Wait for the event a test needs, never for a fixed time. Lint checks this and retries.

## Where each part is tested

| Part | How | When |
| --- | --- | --- |
| Core | In code, against pretend players, Sources, storage and network, with a controlled clock | Every PR |
| Sources | Against real servers in containers | PRs that change `packages/sources`, and every release |
| Web app | The player and storage checks, and a few full journeys, in a real browser. Reading and repackaging FLAC is tested in code | Chromium on PRs that affect the web app. Firefox and WebKit too before a release |
| Android app | Maestro journeys on an emulator, on the owner's PC | PRs that change Android behavior, and every release |
| Audio output | Measuring scripts, on real output | When a player changes, and every release |
| Listening, car and TV | [By the owner](#before-a-release) | Every release |

### Core

The hard cases need no phone or browser. A test starts two copies of the core against one pretend server, controls the clock, and cuts the connection when it likes.

For an app that was killed, stop the core after each save in turn, start it again from what was stored, and check that no Place, edit or Download is lost.

A test also plants made-up private details in Source replies and playback errors. It checks that passwords, keys and titles never reach the [diagnostics record](failures-and-diagnostics.md#what-may-be-written-to-it), and that addresses, account names and item IDs never reach an export.

### One set of checks per interface

Each interface the core needs has one shared set of checks. Every version of it must pass them: the real ones and the pretend ones. Otherwise the core could pass against a pretend server that behaves unlike the real one.

The Android versions need a device, so they run from a hidden screen in development builds. Build with `EXPO_PUBLIC_CORE_CHECKS=1`, which adds a test tone, open `soundfold://core-checks` and select **Run interface checks**. It runs the pretend adapters through the same checks as the core suite, and then the device's own player with music and with a two-file Book, SQLite, secure storage and cover store. The player needs real sound and real time, so it takes about a minute. The cover store needs the [Source fixtures](#sources). Each run creates disposable fixture data. To run them from a journey, use the Android journey command with `EXPO_PUBLIC_CORE_CHECKS=1`. Android has only one player, so in such a build, the app itself has a silent one. The journey that plays an album is left out there.

The browser's own storage and cover store run from a page at `/core-checks/`, which the [journeys](#web-app) open. That page also checks that a tab that was taken over can't write, and that storage works again after the listener clears the site's data.

The web player runs from the same page with FLAC and with WAV, which takes the path with two audio elements, each time with music and with a two-file Book. Its sound comes from a server that the journey starts, so the journey can cut the connection. The checks need real sound and real time, so each run takes about half a minute. If the shared Player checks reach their 55-second deadline, they report the check that was in progress.

### Sources

CI runs Navidrome and Audiobookshelf in containers. PRs use one pinned recent version of each. A release also tests the oldest versions we support.

From the repo root, with Docker running and the Docker Compose plugin installed, start both recent servers and wait for the small library to be indexed:

```sh
docker compose -f tools/source-fixtures/compose.yaml run --rm ready
```

Navidrome is at `http://127.0.0.1:14533`, and Audiobookshelf is at `http://127.0.0.1:14378`. Sign in to either as `fixture` with password `soundfold-test`. Use `fixture-admin` with the same password for fixture administration. The stack publishes ports only on loopback and uses its own Docker volumes. To run the shared checks of connections, Books and Shows and the Audiobookshelf rotation and restart check against it, set `SOUNDFOLD_SOURCE_FIXTURES=1` and run `pnpm --filter @soundfold/tools test`.

For release checks, select the oldest versions from [Connecting Sources](connecting-sources.md#signing-in):

```sh
docker compose --env-file tools/source-fixtures/oldest.env -f tools/source-fixtures/compose.yaml run --rm ready
```

For measurements against the large library:

```sh
docker compose --env-file tools/source-fixtures/large.env -f tools/source-fixtures/compose.yaml run --rm ready
```

Each variant has its own project and volumes. They share the same host ports, so run one at a time. Use the same Compose arguments with `down` in place of `run --rm ready` to stop a variant. After changing the generator, use `down --volumes` to clear that variant's generated media, accounts and listening state. The next start regenerates the fixtures.

Behavior that [testing the servers](https://github.com/Jcanotorr06/soundfold/issues/29#issuecomment-8051537493) turned up becomes permanent tests. Examples are Audiobookshelf stamping the first offline progress with its own time, and Navidrome briefly returning an empty Queue while another device saves.

The Navidrome fixture tests also read play counts after dropping a submission reply and after an "ok" for a missing Track. They check that the next play still goes through and that Soundfold sends each submission only once.

Navidrome's fixtures have a playlist of the listener's own, a smart one, and a public one by `fixture-admin`. The tests make other playlists and delete them again. They add 12,000 Tracks in parts, losing one of the replies, and check that a request over Navidrome's limit changes nothing.

Audiobookshelf's fixtures have two libraries of Books and two of Shows. The tests expect to find each two as one. They also have a collection, a series, and a Book and an Episode that `fixture` has begun. Each run of `ready` sets the date of one Episode to the day before, so that it is new, and gives it notes.

### Web app

Playwright runs the sign-in journey from the keyboard. Start the [Source fixtures](#sources) and set `SOUNDFOLD_SOURCE_FIXTURES=1` to check sign-in against both servers and test Audiobookshelf's origin setting in Chromium. The shell journeys use a made-up server response. Book resume, search, and removing and reordering in a playlist get journeys as those features arrive. Album pages and the library use a made-up library of 60 albums. The journeys so far open the app at a wrong address and get home, move between the pages with links, reload, the back button and Ctrl+K, and take the app over in a second tab. They also change settings, then reload, crash the browser, clear its storage, or have it refuse storage. In the library, they check that albums load behind the progress line, sort in each order, open from the keyboard, keep their place on the way back, are there at once after a reload, and show Greek, Cyrillic and accented titles in the app's own font. They open artists and genres and follow **Go to artist**. With a made-up Audiobookshelf, they browse Books, authors, series and collections, open a Book, follow its menu, and check that neither library waits for the other's server. They also browse Shows and new Episodes, leave out finished ones, scroll through a Show with hundreds, and open an Episode whose notes try to run scripts and break the page. In the table of Tracks, they sort by its columns, select with the pointer and the keyboard, use the menus and drag to the Queue. They play and shuffle playlists, sort one, and add to one from the menus of an album, a playlist and the player, from the selection bar, and from a Track with only the keyboard. They check that only the player takes the color of what plays, that an album's page takes the color of its own cover, and that light turns to dark at once. They play an album from **Play** and from a Track, use the bottom bar and the full player with a pointer and with the keyboard, check that the card of a narrow window leaves the end of the page and what has focus in reach, and keeps its edge and progress in a Windows contrast theme, and find the Queue paused at its Place after a reload. They change the Queue from menus, from the keyboard and by dragging, also in a Queue of many screens, and record the sound to check that the current Track plays on without a gap. They replace a Queue, and bring it back with **Undo**, from the library and from the Queue list, also after a reload.

They also open the component sheet, a page with every component in every variant and size that isn't part of the app. axe checks it in light and dark, and with the pointer over each variant. It also fails if a button is under 24 pixels, if an icon button loses its shape in a full row, or if one class overrides another. On a page lit by made-up covers, at `/cover-light/`, they check that covers stay whole, and what reduced motion and more contrast change. At `/notices/`, a page in the app's own frame, they show made-up notices and control the clock. The last checks load every icon that the page and its manifest name, and the licence of the [icons that the app draws](visual-design.md#icons).

At `/player-development`, a page for development, they play a made-up album with the real player. They record what it sends to the speakers, and check the gain around joins after a pause, a jump and a stall. They also check that addresses are looked up late, that the browser's media controls work, and what happens just below and above both [time limits](failures-and-diagnostics.md#the-connection-drops). To listen yourself, run `pnpm --filter @soundfold/web dev`, connect a Navidrome server and open that address from the browser's console with `history.pushState({}, "", "/player-development")` followed by `dispatchEvent(new PopStateEvent("popstate"))`. Reloading would forget the sign-in.

They run against the finished build. `pnpm --filter @soundfold/web journeys` builds the app and runs them in Chromium, and `journeys:every-browser` adds Firefox and WebKit. If Playwright says a browser is missing, run `pnpm --filter @soundfold/web exec playwright install`.

### Android app

An agent runs a few Maestro journeys on an emulator and puts the result in the PR. Start the [Source fixtures](#sources) before running the Android journeys. They connect both fixture Sources through ADB port forwarding and check that Settings remembers them after restart. CI has no emulator, because it is slow and would use up the build allowance. So far one journey opens the app, follows a wrong address and gets home, another moves between the screens, a third changes settings and kills the app, a fourth browses albums and finds them there after a restart, a fifth plays an album to its end and finds the Queue there after a restart, a sixth adds to the Queue and changes it, a seventh brings back a Queue that was replaced, an eighth browses artists, genres and Tracks, a ninth plays playlists and adds a Track to one, a tenth browses Books and finds them there after a restart, and an eleventh does the same with Shows and Episodes, and reads an Episode's notes.

With `ANDROID_HOME` set to the Android SDK, a JDK 17 or later available through `JAVA_HOME` or on PATH, and the [Maestro CLI](https://docs.maestro.dev/maestro-cli/how-to-install-maestro-cli) available, run `pnpm --filter @soundfold/android journeys`. The command checks for Java and Android SDK Platform-Tools before it touches a device. Connect one test device, or set `ANDROID_SERIAL` to select one from `adb devices`. The command generates the native project, builds a release APK for that device's processor, installs it and runs the journeys. It prints the output folder, which holds screenshots in light and dark at standard text size, and in dark at 200% text size. It restores the device's theme and text size even if a journey fails. Look at the screenshots as well as the test results, since a journey can pass on a screen with no colors.

#### Temporary emulator

In Android Studio's SDK Manager, install Android Emulator, Android SDK Platform-Tools, Android SDK Command-line Tools and a phone system image for your computer's architecture. Use the installed image's package ID. For example, with the Google Play x86-64 image for Android API 37.0, run:

```sh
pnpm --filter @soundfold/tools emulator:start 'system-images;android-37.0;google_apis_playstore;x86_64'
```

The command creates an Android Virtual Device (AVD) in the system's temporary directory, prints its generated name and log path, and starts it without a window on a free port. When Android finishes booting, it prints the serial, such as `emulator-5556`. Set `ANDROID_SERIAL` to that value in the terminal where you run the journeys. When you finish, pass the name printed at startup to the removal command:

```sh
pnpm --filter @soundfold/tools emulator:remove soundfold-avd-ABC123
```

The command stops the emulator with that name if it is running and removes the temporary AVD and its log. Keep the name to remove the temporary files if startup fails.

#### Cover light

Run the Android journey command with `EXPO_PUBLIC_COVER_LIGHT=1` to build a screen lit by made-up covers and run its journey too. Open `soundfold://cover-light` to see it. To measure how smoothly the phone draws it, leave it open and run `pnpm --filter @soundfold/tools measure:android-frames 20`.

#### Library measurements

Start the [large library](#sources), and build with `EXPO_PUBLIC_LIBRARY_MEASUREMENTS=1`. Connect Navidrome, and wait for the progress line to go. Then open `soundfold://library-measurements` and select **measure**. To see how long a view waits when it first opens, do so right after starting the app. The results appear on the screen and in Android's log. To compare long lists, open it with `?list=flat-albums`, `legend-tracks` or `flat-tracks`, or open the library itself, and measure frames while scrolling.

#### Notices

Run the Android journey command with `EXPO_PUBLIC_NOTICES=1` to build a screen that shows made-up notices and run its journey too. Open `soundfold://notices` to see it, such as to try it with TalkBack.

#### Connecting the phone

Use USB with debugging enabled, or turn on **Wireless debugging** on the phone while it is on Wi-Fi. Wireless debugging also works over Tailscale. Use the phone's Tailscale address in place of the Wi-Fi address Android shows.

1. In **Pair device with pairing code**, use the address and port in `adb pair <address>:<pairing-port>` and enter the code shown on the phone.
2. Back on the main **Wireless debugging** screen, use its port in `adb connect <address>:<connection-port>`. The pairing and connection ports differ. Swapping them can give `protocol fault`.
3. Check `adb devices -l` for the phone in the `device` state.

If Windows Firewall blocks a local test server, get the owner's OK to run `tailscale serve --bg --tcp <port> tcp://localhost:<port>`. The phone can then reach the server at the PC's Tailscale address. Afterwards, `tailscale serve --tcp=<port> off` removes that forwarding rule.

For long locked-screen tests, [run the steps on the phone](https://github.com/Jcanotorr06/soundfold/blob/prototype/android-lock-test/apps/android/probe-tools/on-phone.sh) so they continue if adb disconnects.

#### Android player

Build and install the app with `EXPO_PUBLIC_PLAYER_DEVELOPMENT=1` and the Android journey command. Start the [Source fixtures](#sources), run `adb reverse tcp:14533 tcp:14533` and `adb reverse tcp:14378 tcp:14378`, and connect the app to Navidrome at `http://localhost:14533` and to Audiobookshelf at `http://localhost:14378`. Playing an album in the app uses the same player. To choose the start or the gain, play a made-up album with this link:

```sh
adb shell "am start -a android.intent.action.VIEW -d 'soundfold://player-development?album=The%20%C3%89choes%202&run=1'"
```

A new number for `run` starts again. `album` takes several titles with `%7C` between them. `gain=track` uses each Track's own gain, `index` and `at` choose the Track and the second to start from, and `paused=1` only loads it.

For a Book or an Episode, give its `title` instead of `album`. Or give the address of an MP3 as `book` and its length in seconds as `duration`; several with `%7C` between them are one Book. `at` and `paused` work here too, `speed` sets the speed, and `back` and `forward` set the skip lengths in seconds. With none of the three, `seek=<seconds>` and `speed=<number>` change what plays.

With `adb` and [scrcpy](https://github.com/Genymobile/scrcpy) on PATH, and Android 13 or later on the phone, run `pnpm --filter @soundfold/tools measure:android` with one of these:

| Word | What it measures |
| --- | --- |
| `joins` | Quiet, shift and change in level at the join of each album. It plays them once with each Track's own gain, and once with the album's gain and the screen locked |
| `cut 60` | What the lock screen is told while the connection is cut for that many seconds during playback, and after it returns. Try less and more than 2 minutes |
| `cut-before-start 20` | The same, with the connection cut before the first sound. Add `silent` to either one for a server that takes requests and never answers, as when it is out of reach |
| `cold-start` | Whether Play on a headset, after Android closed the app, looks for a newer Place before any sound |
| `seeking` | How far from the original a Book resumes and jumps: AAC, ALAC that Audiobookshelf converts, a 12-minute MP3, two MP3 files as one Book, and a three-hour MP3 |
| `speeds` | How fast and how high a rising tone sounds at 0.5× to 3×, and that music after it plays at normal speed, also after a restart |
| `skips` | How far the buttons of a headset move a Book, with the screen locked |
| `interruption` | How loud music and a Book are while a notification sounds. Turn off Do Not Disturb first |

Unlock the phone before each one, because `joins` and `skips` lock it. A headset's buttons go to the app that last played, so the tool stops rather than press one in an app of the phone's owner.

It records what the app plays, before the phone's volume. The FLAC and Opus albums should change by 0 dB with the album's gain, and by 9 dB with each Track's own. The whole recording should last just under 50 seconds. If it is longer, something disturbed the phone, so measure again.

### Accessibility

These cover the [main journeys](accessibility-and-text.md#main-journeys):

- **Cover colors.** Tests in code check that text, icons and focus outlines reach their contrast across difficult covers: white, black, grey, very busy and strongly colored. On an item page's color they check every hue.
- **Web app.** The Playwright journeys run using only the keyboard, and [axe](https://github.com/dequelabs/axe-core) checks each screen they reach, in light and dark. axe can't judge text over a cover, so the color tests do.
- **Android app.** Maestro finds buttons by their spoken names, so a missing name fails the journey.

These find missing names and poor contrast, not whether the app is pleasant to use by ear. The [owner tries that](#before-a-release).

### Audio output

The measuring tools record real output and measure gaps, ReplayGain and Book seeking. Run them in the browser when the web player changes. Run [those for Android](#android-player) on the Pixel 9 when the Android player, `react-native-audio-browser` or Media3 changes.

For the browser, start the [Source fixtures](#sources) and run `pnpm --filter @soundfold/web measure`. It needs Edge installed. In Chromium, Edge and Firefox, it plays through `/player-development`, records what the page sends to the speakers, and prints a table to paste into the PR. It also measures how a made-up library of 50,000 Tracks loads, sorts and scrolls. That part needs no fixtures, so to run it alone, add `long-list`. For each join, the table has the quiet and how far the wave shifted. It also shows how loud each Track was compared with its own gain.

Add `spoken` to measure jumps in the AAC and the converted ALAC Book, and how fast and how high a rising tone sounds at 0.5× to 3×. Add `book-seek` to run just the MP3 measurements. These compare the decoded output with the original frequency sweeps in the 12-minute fixture and in a three-hour MP3 made with FFmpeg in Docker. For a cold seek near the end of the three-hour file, they time how long the seek takes to be ready and count the audio bytes read by the engine. The tool also checks that playback continues with limited seeking when the frame reader rejects the file or the browser cannot open an MP3 buffer.

After connecting a Source in a development build, open `/player-development?book=<encoded-audio-url>&duration=<seconds>` to try an MP3 Book. The audio URL must allow browser requests from the app's origin. Several addresses and lengths with `|` between them are one Book. Add `&resume=<seconds>` to start at a saved position, `&type=` for another type of audio, `&speed=` for the speed, and `&back=` and `&forward=` for the skip lengths in seconds. For a Book or an Episode of the connected Audiobookshelf, give its `title` instead of `book` and `duration`.

## Test data

Tests use only made-up libraries and generated audio, from a script in the repo. **Automated tests never connect to the owner's servers,** because they change progress and playlists.

To generate media outside Docker, run `node tools/source-fixtures/generate-library.ts small <new-output-directory>` with FFmpeg on PATH. Use `large` for exactly 50,000 Tracks, including the small music library.

- **Music:** five two-Track albums in FLAC, MP3, Opus, AAC and ALAC, with square covers. Two have genres. Each album splits the same waveform at sample 246,000. Compare playback against `reference/gapless.flac` at 48 kHz. The FLAC and Opus albums have different Track and album ReplayGain values, including a positive Track gain.
- **Books:** a two-file Book, a 12-minute variable-bitrate MP3 and a PDF ebook without audio, with tall covers. A second library has five short Books, two of them in a series and one without a cover. One is an AAC file, and one is two ALAC files, which most devices need converted. Both rise in pitch like the long MP3. The long MP3 has a frequency sweep starting at 220 Hz and rising 0.8 Hz per second, with noise during the first two seconds of every ten-second interval.
- **Shows:** one Show with two locally generated Episodes, and one with a single Episode in a second library. Names across the Libraries include accents, numbers and leading articles.

## Tools

Vite+ runs the tests for `apps/web`, the packages and `tools`, with `@effect/vitest` for code written with Effect. Point pnpm's `vite` override at the Vite+ core version that the pinned Vite+ uses. Without it, `@effect/vitest` loads a second copy of the test runner, and every test file fails with `Cannot read properties of undefined (reading 'config')`.

## CI

Every PR runs the [checks in the code rules](code-rules.md#checks) and the core tests. The tests of any other package run when it, or one it uses, changes, and all of them run when a shared settings file or dependency changes. The rest runs only when the PR affects it:

| A PR that changes | Also runs |
| --- | --- |
| `packages/sources` or the Source fixtures | Start and verify both test servers before running tests |
| The web app, or a package it uses | The browser checks and journeys in Chromium |
| The Android app, or a package it uses | A check that the app bundles |
| Kotlin, the library patch or native settings | ktlint and the Kotlin compiler |

When the Android Kotlin check applies, local `pnpm verify` checks for a JDK before running any PR check. Set `JAVA_HOME` to the JDK directory if Java is unavailable.

While the repo is private, GitHub includes [$12 of build time a month](https://docs.github.com/en/billing/concepts/product-billing/github-actions), about 2,000 Linux minutes. Without a payment method, builds stop when it runs out.

- Aim for under 10 Linux minutes per PR. That is about 6 cents, or roughly 200 runs a month. One that compiles Kotlin takes longer, so a run is stopped only after 30 minutes.
- A new push cancels the PR's older run.
- Windows builds run only for a release.
- If the allowance runs out, an agent runs the same checks on the owner's PC and posts the result in the PR.

Public repos build for free, so revisit these limits when the repo goes public.

## Before a release

First, agents run everything above on the release candidate, for each app in the release. They also check Android Auto on Google's Desktop Head Unit.

Then the owner checks what an agent can't, for each app in the release:

- **Phone:** listen on the Pixel 9 with the screen locked, and use a headset.
- **Car:** use Android Auto in a real car.
- **Windows:** use the media keys and the volume mixer.
- **TV:** use a real TV with its remote.
- **Screen reader, when the release starts a new stage:** resume, find and play something, and use the player controls. Use TalkBack on the phone and TV, and NVDA in the browser and on Windows. For other releases, an agent checks spoken names and focus order.
