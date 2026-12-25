# Testing

What is tested where, what CI runs, and what needs the owner.

## What earns a test

- Keep a test only if it catches a realistic mistake that the types and lint would miss. There is no coverage target.
- Every bug fix shows proof in its PR that it works. It adds a permanent test when the bug could lose a Place, an edit or a Download, or stop playback.
- A PR that changes a screen includes before and after images. There are no screenshot-comparison tests.
- Fix or remove a test that fails at random, with a ticket. Never retry it automatically.
- Wait for the event a test needs, never for a fixed time. Lint checks this and retries.

## Where each part is tested

| Part | How | When |
| --- | --- | --- |
| Core | In code, against pretend players, Sources, storage and network, with a controlled clock | Every PR |
| Sources | Against real servers in containers | PRs that change `packages/sources`, and every release |
| Web app | The player and storage checks, and a few full journeys, in a real browser | Chromium on PRs that affect the web app. Firefox and WebKit too before a release |
| Android app | Maestro journeys on an emulator, on the owner's PC | PRs that change Android behavior, and every release |
| Audio output | Measuring scripts, on real output | When a player changes, and every release |
| Listening, car and TV | [By the owner](#before-a-release) | Every release |

### Core

The hard cases need no phone or browser. A test starts two copies of the core against one pretend server, controls the clock, and cuts the connection when it likes.

For an app that was killed, stop the core after each save in turn, start it again from what was stored, and check that no Place, edit or Download is lost.

A test also plants made-up private details in Source replies and playback errors. It checks that passwords, keys and titles never reach the [diagnostics record](failures-and-diagnostics.md#what-may-be-written-to-it), and that addresses, account names and item IDs never reach an export.

### One set of checks per interface

Each interface the core needs has one shared set of checks. Every version of it must pass them: the real ones and the pretend ones. Otherwise the core could pass against a pretend server that behaves unlike the real one.

The Android versions need a device, so they run from a hidden screen in development builds.

### Sources

CI runs Navidrome and Audiobookshelf in containers. PRs use one pinned recent version of each. A release also tests the oldest versions we support.

From the repo root, with Docker running and the Docker Compose plugin installed, start both recent servers and wait for the small library to be indexed:

```sh
docker compose -f tools/source-fixtures/compose.yaml run --rm ready
```

Navidrome is at `http://127.0.0.1:14533`, and Audiobookshelf is at `http://127.0.0.1:14378`. Sign in to either as `fixture` with password `soundfold-test`. Use `fixture-admin` with the same password for fixture administration. The stack publishes ports only on loopback and uses its own Docker volumes.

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

### Web app

Playwright runs about five journeys: sign in, play an album, resume a Book, search, and edit a playlist. They use [only the keyboard](#accessibility). So far there is one, which opens the app at a wrong address and gets home.

They also open the component sheet, a page with every component in every variant and size that isn't part of the app. axe checks it in light and dark, and with the pointer over each variant. It also fails if a button is under 24 pixels, if an icon button loses its shape in a full row, or if one class overrides another.

They run against the finished build. `pnpm --filter @soundfold/web journeys` builds the app and runs them in Chromium, and `journeys:every-browser` adds Firefox and WebKit. If Playwright says a browser is missing, run `pnpm --filter @soundfold/web exec playwright install`.

### Android app

An agent runs a few Maestro journeys on an emulator and puts the result in the PR. CI has no emulator, because it is slow and would use up the build allowance. So far there is one journey, which opens the app, follows a wrong address and gets home.

They run against a release build, because a development build needs a bundler running beside it. You need the Android SDK, a JDK 17 or later and [Maestro](https://docs.maestro.dev/getting-started/installing-maestro):

1. Run `pnpm --filter @soundfold/android prebuild` to generate the native project. Repeat it only after changing `apps/android/app.json`, a plugin or a dependency.
2. In the `android` folder it made, run `./gradlew :app:assembleRelease -PreactNativeArchitectures=x86_64`. Leave the option out to build for real devices too.
3. Install `app/build/outputs/apk/release/app-release.apk` with `adb install -r`.
4. Run `pnpm --filter @soundfold/android journeys`.

A journey can pass on a screen with no colors, so look at a screenshot too, in light and in dark.

### Accessibility

These cover the [main journeys](accessibility-and-text.md#main-journeys):

- **Cover colors.** Tests in code check that text, icons and focus outlines reach their contrast across difficult covers: white, black, grey, very busy and strongly colored.
- **Web app.** The Playwright journeys run using only the keyboard, and [axe](https://github.com/dequelabs/axe-core) checks each screen they reach, in light and dark. axe can't judge text over a cover, so the color tests do.
- **Android app.** Maestro finds buttons by their spoken names, so a missing name fails the journey.

These find missing names and poor contrast, not whether the app is pleasant to use by ear. The [owner tries that](#before-a-release).

### Audio output

The measuring scripts from the [Android](https://github.com/Jcanotorr06/soundfold/tree/prototype/android-playback/prototypes/android-playback) and [browser](https://github.com/Jcanotorr06/soundfold/tree/prototype/browser-gapless/prototypes/browser-gapless) prototypes become permanent tools. They measure gaps, ReplayGain and Book seeking on real output. Run them in the browser when the web player changes. Run them on the Pixel 9 when the Android player, `react-native-audio-browser` or Media3 changes.

## Test data

Tests use only made-up libraries and generated audio, from a script in the repo. **Automated tests never connect to the owner's servers,** because they change progress and playlists.

To generate media outside Docker, run `node tools/source-fixtures/generate-library.ts small <new-output-directory>` with FFmpeg on PATH. Use `large` for exactly 50,000 Tracks, including the small music library.

- **Music:** five two-Track albums in FLAC, MP3, Opus, AAC and ALAC, with square covers. Each album splits the same waveform at sample 246,000. Compare playback against `reference/gapless.flac` at 48 kHz. The FLAC and Opus albums have different Track and album ReplayGain values, including a positive Track gain.
- **Books:** a two-file Book, a 12-minute variable-bitrate MP3 and a PDF ebook without audio, with tall covers. The long MP3 has a frequency sweep starting at 220 Hz and rising 0.8 Hz per second, with noise during the first two seconds of every ten-second interval.
- **Shows:** one Show with two locally generated Episodes. Names across the Libraries include accents, numbers and leading articles.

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

While the repo is private, GitHub includes [$12 of build time a month](https://docs.github.com/en/billing/concepts/product-billing/github-actions), about 2,000 Linux minutes. Without a payment method, builds stop when it runs out.

- Aim for under 10 Linux minutes per PR. That is about 6 cents, or roughly 200 runs a month.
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
