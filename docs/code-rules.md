# Code rules

The rules all Soundfold code meets, and what checks each one. Each package's job, and what it may import, is in the [client architecture guide](client-architecture.md#repo-layout-and-module-boundaries).

A rule either fails the check or is off: there are no warnings. To make an exception, disable the rule on that one line and give the reason in the same comment. A lint rule rejects one without a reason, or one that covers a whole file.

## Checks

| When | What runs |
| --- | --- |
| Commit | Format and lint the changed files, and check the commit message |
| PR | Format, lint and types across the whole repo, unused code, every commit message, the PR title, the [docs](#docs), the [English text file](accessibility-and-text.md#text), the few rules only `tools/check-repo.ts` can see, and the [tests the change affects](testing.md#ci) |

`pnpm check` runs format, lint and types across the repo. `pnpm fix` corrects what it can.

`pnpm verify` runs every PR check except the PR title, and shows the output of those that fail. Most run at the same time. The tests and the web journeys depend on real time and can fail on a busy computer, so each runs by itself after the others. It must pass before you open a PR. Commit first, because the tests a change affects are found by comparing commits with `origin/develop`. It reads its steps from `.github/workflows/pr.yml`. When you change `packages/sources` or its fixtures, it needs Docker running.

Markdown isn't formatted, because the formatter pads every table row and one changed cell would then rewrite the whole table.

- **Vite+ runs through Effect's checker.** Use `effect-tsgo vp check` in scripts, hooks and CI. It catches an Effect that is created and never run, such as a save that silently doesn't happen. Turn its rules on as `effecttsgo/*` in the lint block of the root `vite.config.ts`. Plain `vp check` then stops with an unknown plugin error instead of passing the code.
- **Unused code fails a PR.** knip finds files, exports and dependencies that nothing uses.
- **Rules of our own** live in a small local lint plugin, `tools/lint-plugin`. Three are borrowed from [T3 Code](https://github.com/pingdotgg/t3code/tree/main/oxlint-plugin-t3code) and keep its MIT notice: a disabled rule needs a reason, no hand-written `useMemo` or `useCallback`, and no JavaScript features that Hermes lacks in `apps/android` and the packages. The others cover package boundaries, files that only re-export, exceptions in the core and the Sources, "left" and "right" in styles, `dark:` classes and links inside a `Button` in the web app, and fixed waits and retries in tests.
- **Rules are proven by breaking them.** `tools/planted-violations.test.ts` breaks each rule on this page and each package boundary in a copy of the repo, and expects the check to fail. A tool update then can't turn one off unnoticed. Add a case with each new rule: the test fails for a rule in `vite.config.ts` without one. The exceptions are pnpm's own install rules under [Dependencies](#dependencies), which need the network and were tried by hand.
- **Hooks live in `.githooks`.** `pnpm install` turns them on by setting `core.hooksPath`. Vite+'s own hooks stay off, because they live in a generated folder that a new worktree doesn't have until it is installed. Until then nothing would check a commit. If packages aren't installed, the commit hooks stop and say to run `pnpm install`.
- **Keep checkouts at 100 characters or fewer on Windows.** At 115, type-aware linting failed with "The system cannot find the path specified". An Android build needs a shorter one still: it worked at 35 characters and failed at 56, where Android's compiler can no longer be started.

## Commit messages

commitlint checks them against the standard Conventional Commits rules. PRs skip merge commits, because GitHub fills those with the PR's description. A scope is optional, and is one of `core`, `sources`, `design`, `text`, `web`, `desktop` or `android`. Leave it out when a change covers several.

## TypeScript

- `strict`, `noImplicitReturns`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes` and `erasableSyntaxOnly` are on.
- `any`, `!`, unsafe `as` casts and enums fail the check. Tests may use casts.
- A `switch` over a union handles every case.

### Config files

Effect's settings have a file of their own, so that `apps/android` can use them together with Expo's. [T3 Code](https://github.com/pingdotgg/t3code/blob/main/tsconfig.effect.json) splits them the same way.

| File | Extends | Holds |
| --- | --- | --- |
| `tsconfig.effect.json` | | Effect's language service settings only |
| `tsconfig.base.json` | `tsconfig.effect.json` | The strict settings above |
| `apps/android/tsconfig.json` | `expo/tsconfig.base.json`, then `tsconfig.effect.json` | The strict settings again, because it doesn't extend our base |
| Every other app and package | `tsconfig.base.json` | Its own platform types |

T3 Code leaves `exactOptionalPropertyTypes` out of its mobile app. It is on in `apps/android`, because nothing in the types of React Native, Expo or Uniwind has needed it off so far.

## Files and names

- Group files by feature (`player`, `library`, `search`), not by kind (`hooks`, `utils`).
- File names are kebab-case.
- Use named exports. A default export is only for a tool that requires one.
- Each package has one public entry file, and no other file only re-exports.
- Names come from [GLOSSARY.md](../GLOSSARY.md): `Track`, never `Song`. Review checks this one.

## Effect

[Effect](adr/0013-effect-for-everything-that-does-work.md) runs everything that does work.

| Where | How it is written |
| --- | --- |
| `packages/core`, `packages/sources` | Effect throughout. `async`, `throw`, `try/catch`, direct timers and direct clock reads fail the check |
| Each app's player, storage, downloader and Electron code | Effect at the interface. Player internals that depend on exact timing may use plain callbacks behind it |
| Screens | Ordinary React |
| Pure rules, such as sorting and cover colors, and all of `packages/design` | Plain functions |

- **Imports.** Import one module at a time, as in `import * as Effect from "effect/Effect"`, so that the Android app doesn't load all of Effect.
- **Starting an Effect.** Only two places in each app may: its startup file and its command hook. The players are the exception, because the browser and the Android library call them back. They start those Effects in a `FiberSet` that their scope closes.
- **Failures.** An expected failure is a named, typed error, such as `SourceUnreachable`. A bug is a defect: let it surface, and never turn it into an expected failure or drop it.
- **Resources.** Anything opened, such as a player, timer or connection, belongs to a scope that closes it.
- **Server data.** `packages/sources` checks every reply with Effect's Schema. Ignore unknown fields. Skip and log a malformed item, so that one bad Track or Book can't break the library.
- **Network.** Requests go through our own small service around `fetch`, which is passed in from outside. The images of covers are the exception: each client's [cover store](client-architecture.md#what-the-core-needs-from-others) fetches those itself, straight into its own storage. The core gives them the same time limit and log entry. The web player also fetches audio itself, because it reads a Track while it arrives. It has [its own time limits](failures-and-diagnostics.md), and logs each request like any other. For a [conversion of a Book](playback-engines.md#browser-and-windows-playback), hls.js fetches the pieces, and only its start is logged. On Android the library fetches the audio that plays, and [our own Kotlin](adr/0017-own-kotlin-moves-downloads.md) the audio that is Downloaded. Our player asks the server itself only [why a Track couldn't be played](failures-and-diagnostics.md#one-item-is-broken), whether the address of a Book still works, and whether a conversion is ready.
- **Unstable parts.** Anything Effect labels unstable or experimental fails the check. That includes its HTTP client and its React state library. An exception needs the owner's approval. Tests may use `@effect/vitest` and `effect/testing`, which are labelled unstable.

### Logging

Log through Effect's logger, with a named span around each command and server request. Wrap passwords, tokens and keys in `Redacted`, so that they can't be printed. Nothing leaves the device by default.

A command or request that fails is written to the [diagnostics record](failures-and-diagnostics.md#the-diagnostics-record) by itself, because `requestServer` and `logOperation` do it. The command hook notes a failure that neither of them saw, but can't name the command. For a problem that no failure carries, such as a malformed item, use `logProblem` in `packages/core/src/observability.ts`. Ordinary log messages never reach the record. [Failures and diagnostics](failures-and-diagnostics.md#what-may-be-written-to-it) sets what an entry may hold, how long it is kept and what an export removes.

## State and React

- The core publishes its state through Zustand's base version, `zustand/vanilla`, which has no React in it. Only the core writes to it.
- Screens read the state through thin hooks that select only the values they use. They send commands through one command hook per app, which runs the command and returns its typed error.
- State that belongs to one screen, such as an open menu, is ordinary React state.
- The React rules on purity, refs, effects and hook dependencies are on.
- React Compiler is on in `apps/web` and `apps/android`. It skips needless redraws, so `useMemo` and `useCallback` aren't written by hand.

### Long lists

Long lists on Android use LegendList. [Measured](measuring.md#android-library) on the Pixel 9, with its screen at 60 Hz, on December 26, 2026, while scrolling quickly for 14 seconds:

| List | Late frames | 90% of frames took at most | Memory for the whole app |
| --- | --- | --- | --- |
| 1,005 albums, LegendList | 0 of 337 | 10 ms | 192 MB |
| 1,005 albums, FlatList | 1 of 317 | 8 ms | 249 MB |
| 50,000 Tracks, LegendList | 0 of 352 | 7 ms | 202 MB |
| 50,000 Tracks, FlatList | 0 of 337 | 9 ms | 258 MB |

Both scroll smoothly there and showed no empty patches in the albums. LegendList uses about 55 MB less memory.

Frames can be on time while rows are still missing, so also look at pictures taken while it scrolls. On December 28, 2026, the Tracks view, whose rows also have buttons, had 1 late frame of 1,138 when flicked hard for 20 seconds, but showed empty space until its rows had a height that is a multiple of 8 dp:

| 50,000 Tracks, flicked hard | Pictures with more than two rows missing |
| --- | --- |
| LegendList, rows about 62 dp high | 11 of 25 |
| LegendList, rows 64 dp high | 0 of 29 |

Such a height is a whole number of pixels on every screen. With others, the same row is a pixel higher in some places than in others, and LegendList moves all its rows for each new one. Titles have [one line](screens.md#long-names) at the normal text size. At larger ones they wrap, and with many long titles hard flicks still show empty space. FlatList showed none, but its memory grew to 800 MB while scrolling.

The browser app uses TanStack Virtual. [Measured](measuring.md#browser) on a PC at 60 Hz on December 27, 2026, in the table of 50,000 Tracks, for 5 seconds each:

| Late frames | Chromium | Edge | Firefox |
| --- | --- | --- | --- |
| Scrolling slowly, 20 pixels a frame | 0 of 299 | 0 of 299 | 4 of 297 |
| Scrolling fast, 400 pixels a frame | 0 of 299 | 0 of 299 | 62 of 233 |
| Jumping several windows a frame | 40 of 258 | 15 of 284 | 60 of 237 |

Sorting all of them took 0.12 to 0.28 seconds.

## Kotlin

- Anything new in Kotlin needs the owner's approval first. [Android playback](playback-engines.md#android-playback) describes what the native module does.
- Decisions stay in TypeScript, and Kotlin carries them out.
- ktlint checks our Kotlin, and compiler warnings in our native module are errors.
- After changing the library patch, or anything else that moves a package, run `pnpm --filter @soundfold/android prebuild` before Gradle. Otherwise Gradle still builds the library from its old folder, and our module fails with errors such as "overrides nothing".
- `prebuild` replaces the generated `android` folder. On Windows it can't while a terminal is open in that folder, so close the terminal or move it elsewhere.
- `pnpm patch-commit` needs Git to accept long paths on Windows. `pnpm install` turns that on for this repo.
- The owner doesn't read Kotlin. A PR that touches it says in plain words what changed and how it was tried on a phone.

## Accessibility and text

[Accessibility and text](accessibility-and-text.md) holds the rules themselves. Lint checks these:

- **Web:** Oxlint's built-in `jsx-a11y` rules.
- **Android:** three rules from `eslint-plugin-react-native-a11y`: a button or text box must say what it is, a button can't hold another button, and an accessibility action needs its handler. The plugin's other rules check the values of props, which the types already do, or ask for a hint on every label, which a screen reader would then read out each time. It is written for ESLint 8 but runs in Oxlint. It misses a button that has a role but no name. The [Maestro journeys](testing.md#accessibility) catch that.
- **Untranslated text:** `no-unlocalized-strings` from `eslint-plugin-lingui`, in the apps and `packages/text`. It can't tell one lowercase word from a value in code, so `jsx-no-literals` covers those on screens.
- **Left and right:** a rule of our own that rejects "left" and "right" where "start" and "end" would do, in Tailwind classes and in React Native's style objects. We found no ready-made one. `pnpm check:repo` does the same for CSS files, and rejects a color there that isn't a theme variable.
- **Named colors, Android:** lint rejects Tailwind classes that name a color missing from the app's `styles.css`. Write the whole class in source so lint and Uniwind can both see it.
- **Light and dark, web:** a rule of our own that rejects `dark:` classes, because they follow the device even when Settings forces a theme. `pnpm check:repo` does the same for the web app's CSS files, and fails when a component is missing from the [component sheet](journeys.md#web-app).
- **Links that look like buttons, web:** a rule of our own that rejects `<Button render={<Link />}>`, because Base UI announces it as a button. Use a `Link` with `buttonVariants`.

A PR also fails when the English text file doesn't match the code, or an app's `tokens.css` doesn't match the [design tokens](visual-design.md#building-it). `pnpm text` and `pnpm tokens` update them.

## Dependencies

Every app includes a generated list of the licences of the code it ships.

The browser build lists the modules and styles that Vite bundles. Android lists the modules that Metro bundles, the fonts that Expo registers, and the libraries on the APK variant's Gradle runtime classpath. Put a [licence notice catalogue](../packages/design/src/licence-notices.json) alongside borrowed source with the name, licence and notice file. The build includes those notices when it uses source from that directory.

Prebuilt libraries can include code that their dependency metadata omits. The build ties the notices for that code to the version it ships. Review the embedded notices when updating hls.js, React Native, Hermes, Fresco or the Android NDK.

`pnpm check:licences` checks npm packages, including build tools, against the approved licence list. For optional packages skipped on the current platform, it reads the licence of the pinned release from npm. Unknown licences and incompatible terms fail the check. Gradle checks the licences of the resolved Android libraries when it generates their notices.

To add one:

- Say in the PR why it is needed and what else was considered.
- Check that its licence fits GPL-3.0-or-later.
- Pin the exact version. If more than one package uses it, list the version once in pnpm's catalog. An install fails when packages need versions that don't fit together.
- Wait until the version is at least three days old. That avoids most hijacked releases. pnpm enforces the wait.
- Install scripts are blocked unless the package is on pnpm's allow list. Adding a package to the list needs a reason in the PR.
- Ask the owner first if it ships native code or shapes the architecture. Agents may add others themselves. `pnpm check:repo` fails on native code in the Android app that isn't on its list of approved packages, because one package can bring in another.

To update:

- GitHub's security alerts are on, and no bot opens update PRs.
- When the owner asks, about monthly, an agent updates everything in separate PRs: general packages, Expo and everything tied to it, Electron, and Vite+.
- Vite+, `effect` and `@effect/tsgo` move together. The checker's README lists the linter versions it supports, and each Vite+ version pins one, so a Vite+ update waits for it.
- React Native needs one exact version of React. pnpm's catalog holds that version, and the web app uses it too.
- `react-native-audio-browser` and Media3 each get a PR of their own and a check on a real phone.

## Borrowing code

Soundfold is GPL-3.0-or-later. Before copying or adapting code from another project, check its licence:

- **MIT, Apache 2.0, MPL 2.0 and similar:** borrow it, and keep its copyright and licence notices.
- **GPL-3.0, or GPL-2.0-or-later:** borrow it into files of its own. Start each file with the source URL, its copyright and licence, and the line `Borrowed under a copyleft licence: not covered by the App Store exception.`
- **AGPL-3.0:** ask the owner first, because its network clause would then apply to Soundfold.
- **Anything else, including no licence:** learn from it, and write your own.

The reasons are in [the licence decision](adr/0003-gpl-with-app-store-exception.md).

## Docs

A script checks the docs on every PR. It fails on:

- A link to a file or heading in the repo that doesn't exist.
- A guide directly in `docs/` with no row in the table in `AGENTS.md`. [Guides for listeners](installing-and-updating.md#guides-for-listeners) in `docs/setup/` have none.
- A guide that names a repo path that doesn't exist. `tools/check-docs.ts` lists the few that are planned, such as `apps/desktop`, and fails once one of them exists and is still listed.

It doesn't open links to other websites, because they would fail PRs at random. Whether a guide still matches how the app behaves is for the author and code review.

## Not built yet

Rules that apply only to an app arrive with that app. The web and Android apps have theirs. Still to come are what `apps/desktop` may import and the check on [where an app may start an Effect](#effect).
