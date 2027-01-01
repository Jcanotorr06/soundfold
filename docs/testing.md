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
| [Web app](journeys.md#web-app) | The player and storage checks, and a few full journeys, in a real browser. Reading and repackaging FLAC is tested in code | Chromium on PRs that affect the web app. Firefox and WebKit too before a release |
| [Android app](journeys.md#android-app) | Maestro journeys on an emulator, on the owner's PC | [Only the journeys that a PR affects](journeys.md#which-journeys-to-run), and all of them before a release |
| [Audio output](measuring.md) | Measuring scripts, on real output | When a player changes, and every release |
| Listening, car and TV | [By the owner](#before-a-release) | Every release |

### Core

The hard cases need no phone or browser. A test starts two copies of the core against one pretend server, controls the clock, and cuts the connection when it likes.

For an app that was killed, stop the core after each save in turn, start it again from what was stored, and check that no Place, edit or Download is lost.

A test also plants made-up private details in Source replies and playback errors. It checks that passwords, keys and titles never reach the [diagnostics record](failures-and-diagnostics.md#what-may-be-written-to-it), and that addresses, account names and item IDs never reach an export.

### One set of checks per interface

Each interface the core needs has one shared set of checks. Every version of it must pass them: the real ones and the pretend ones. Otherwise the core could pass against a pretend server that behaves unlike the real one.

The Android versions need a device, so they run from a hidden screen in development builds. Build with `EXPO_PUBLIC_CORE_CHECKS=1`, which adds a test tone, open `soundfold://core-checks` and select **Run interface checks**. It runs the pretend adapters through the same checks as the core suite, and then the device's own player with music and with a two-file Book, SQLite, secure storage and cover store. For each failure, the screen gives the reason and the last interface check that passed. A player timeout also names the step in progress when known. The player needs real sound and real time, so it takes about a minute. The cover store needs the [Source fixtures](#sources). Each run creates disposable fixture data. To run just these checks, use the [Android journey command](journeys.md#android-app) with `EXPO_PUBLIC_CORE_CHECKS=1` and `--journey core-checks`. Android has only one player, so in such a build, the app itself has a silent one. The journey that plays an album is left out there.

The browser's own storage and cover store run from a page at `/core-checks/`, which the [journeys](journeys.md#web-app) open. That page also checks that a tab that was taken over can't write, and that storage works again after the listener clears the site's data.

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

Two sign-ins to Navidrome also share a Queue under two device names, and tell each other's playing apart.

The Navidrome fixture tests also check that a key that is rejected during playback shows as a sign-in problem, and that a Track the server doesn't have is skipped. They read play counts after dropping a submission reply and after an "ok" for a missing Track. They check that the next play still goes through and that Soundfold sends each submission only once.

Navidrome's fixtures have a playlist of the listener's own, a smart one, and a public one by `fixture-admin`. Before each Android journey round, the fixtures clear the test account's favourites and restore its own playlist to the original Tracks. The tests make other playlists and delete them again. They add 12,000 Tracks in parts, losing one of the replies, and check that a request over Navidrome's limit changes nothing.

Audiobookshelf's fixtures run outside UTC, where it misreads the times that other apps hand in after listening offline. The tests check that Soundfold neither misses nor overwrites such a Place. The fixtures have two libraries of Books and two of Shows. The tests expect to find each two as one. They also have a collection, a series, and a Book and an Episode that `fixture` has begun. Each run of `ready` forgets how far it got in the Books and the Show's Episodes that the Android journeys play. It also sets the date of one Episode to the day before, so that it is new, and gives it notes.

The Up Next checks on Audiobookshelf cover emptying and recreating a playlist, adding the same Episode twice, merging marked playlists while leaving a personal playlist alone, and applying an edit after changes in another library.

### Accessibility

These cover the [main journeys](accessibility-and-text.md#main-journeys):

- **Cover colors.** Tests in code check that text, icons and focus outlines reach their contrast across difficult covers: white, black, grey, very busy and strongly colored. On an item page's color they check every hue.
- **Web app.** The Playwright journeys run using only the keyboard, and [axe](https://github.com/dequelabs/axe-core) checks each screen they reach, in light and dark. axe can't judge text over a cover, so the color tests do.
- **Android app.** Maestro finds buttons by their spoken names, so a missing name fails the journey.

These find missing names and poor contrast, not whether the app is pleasant to use by ear. The [owner tries that](#before-a-release).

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
| Kotlin, the library patch or native settings | Native dependency licence generation, ktlint and the Kotlin compiler |

When the Android Kotlin check applies, local `pnpm verify` checks for a JDK before running any PR check. Set `JAVA_HOME` to the JDK directory if Java is unavailable.

While the repo is private, GitHub includes [$12 of build time a month](https://docs.github.com/en/billing/concepts/product-billing/github-actions), about 2,000 Linux minutes. Without a payment method, builds stop when it runs out.

- Aim for under 10 Linux minutes per PR. That is about 6 cents, or roughly 200 runs a month. One that compiles Kotlin takes longer, so a run is stopped only after 30 minutes.
- A new push cancels the PR's older run.
- A candidate, a release and a Soundfold Dev build each take 31 to 34 Linux minutes, about 20 cents, as measured on December 31, 2026. So a release with two candidates uses about 100 of the 2,000.
- Windows builds run only for a release.
- If the allowance runs out, an agent runs the same checks on the owner's PC and posts the result in the PR.

Public repos build for free, so revisit these limits when the repo goes public.

## Before a release

First, agents run everything above on the release candidate, for each app in the release, including every Android journey in every look. They also check Android Auto on Google's Desktop Head Unit.

Then the owner checks what an agent can't, for each app in the release:

- **Phone:** listen on the Pixel 9 with the screen locked, and use a headset.
- **Car:** use Android Auto in a real car.
- **Windows:** use the media keys and the volume mixer.
- **TV:** use a real TV with its remote.
- **Screen reader, when the release starts a new stage:** resume, find and play something, and use the player controls. Use TalkBack on the phone and TV, and NVDA in the browser and on Windows. For other releases, an agent checks spoken names and focus order.
