# Sharing UI across phone, TV, browser and desktop

Research for [issue 11](https://github.com/Jcanotorr06/soundfold/issues/11). Sources checked 23 December 2026. This file reports evidence; the choice belongs to a later ticket.

## Summary

- **One codebase can cover all four targets, and most of the code can be shared.** Bluesky and Expensify ship phone and web from one React Native source tree. In both, files marked web-only or native-only are about 5% of the source ([measurements](#what-real-apps-show)).
- **The high-share apps still write separate web versions of the hard parts**: lists, menus, dialogs, drag and drop, and desktop-only screens.
- **TV shares data, state, playback and small components, but not screens.** Streamyfin, an open-source media client on Expo, builds phone and TV from one project and keeps a separate TV interface.
- **Phone and TV need one project, not two.** The best-evidenced setup produces two APKs from that project, chosen by an environment variable.
- **TV has a repo-wide cost.** `react-native` must be replaced by the `react-native-tvos` fork in every Expo app in the monorepo ([Expo](https://docs.expo.dev/guides/building-for-tv/)).
- **`react-native-web` has recovered but depends heavily on one person.** It went more than 10 months without a commit, then moved to the React Foundation and shipped 0.22.0 on 14 December 2026.
- **Styling libraries differ most on TV.** Unistyles 3 rules TV out. Uniwind and Tamagui document TV selectors.

**What the evidence favours:** one Expo project on `react-native-web`, with DOM-only `.web.tsx` files where desktop quality matters, and TV screens branched from the phone screens. Fully separate DOM and native interfaces are the fallback if a prototype shows that desktop quality needs more than a handful of web-only components.

## The approaches compared

| | A. `react-native-web` everywhere | B. A, plus DOM files for hard parts | C. Separate DOM and native UI, shared logic | D. React Strict DOM | E. Expo DOM components |
|---|---|---|---|---|---|
| **How it works** | React Native components render as DOM elements | Same, but chosen components have a `.web.tsx` version in plain React DOM | Two UI layers over shared packages | Write an HTML subset; it maps to React Native | Web components run in a web view inside the phone app |
| **UI shared, phone and browser** | Nearly all | Most; about 95% of source in two large apps | None; logic only | Nearly all, in principle | All for that component |
| **Desktop quality** | Limited by React Native's component set | As good as the DOM files you write | Full DOM control | Good on web | Good on web, weaker on phone |
| **Your React web skills** | Partly transfer | Transfer for the DOM files | Transfer fully on web | Transfer well | Transfer fully |
| **Cost** | Fighting the abstraction in places | Two versions of some components, kept in step | Every screen built twice | Native side unfinished | Async bridge, slower start |
| **Shipped by** | X | Bluesky, Expensify, Handoff | Discord until now | Meta | No large app found |
| **Main risk** | Lists and menus feel like a phone app | Unclear rules on when to split | The two apps drift apart | No release since January 2026 | Expo itself advises native views |

TV is a separate question: in all five, TV needs its own screens on top of the React Native layer.

## Versions to plan around

| Package | Stable | Notes |
|---|---|---|
| Expo SDK | 58 (React Native 0.88, React 19.3.0) | [Version table](https://docs.expo.dev/versions/v58.0.0/) |
| Expo SDK 59 | Beta; stable planned for early January | React Native 0.89 and `react-native-web` 0.22 ([beta notes](https://expo.dev/changelog/sdk-59-beta)) |
| `react-native-web` | 0.22.0, 14 Dec 2026 | SDK 58 still pins 0.21 ([pins](https://github.com/expo/expo/blob/sdk-58/packages/expo/bundledNativeModules.json)) |
| `react-native-tvos` | 0.89.0-0, 12 Dec 2026 | Also 0.88.2-0 for SDK 58 ([npm](https://www.npmjs.com/package/react-native-tvos?activeTab=versions)) |

Expo plans four SDK releases in 2027, one for each React Native version ([beta notes](https://expo.dev/changelog/sdk-59-beta)). By the time the build starts, SDK 59 is likely to be the natural base.

## Browser and desktop

### `react-native-web` today

**What it is.** A compatibility layer that renders `View`, `Text` and similar components as DOM elements and compiles styles to atomic CSS ([styling docs](https://github.com/react/react-native-web/blob/master/packages/react-native-web-docs/src/pages/docs/concepts/styling.md)). Expo calls it optional on web but recommends it for sharing code ([Expo web guide](https://docs.expo.dev/workflow/web/)).

**Health.**

- 0.22.0 is the first release under the React Foundation. It is rewritten in TypeScript, ships only ES modules and requires React 19 ([release notes](https://github.com/react/react-native-web/releases/tag/0.22.0)).
- The repository had no commits between 16 October 2025 and at least the end of August 2026 ([commits](https://github.com/react/react-native-web/commits/master/)).
- 95 of the latest 100 commits, all since 17 November 2026, are by one contributor. Funding and backup maintainers are not stated anywhere I found.
- The release is nine days old. Expensify carries patches against 0.22.0, one of them undoing a new default on `Text` that made text overflow its row ([patch notes](https://github.com/Expensify/App/blob/main/patches/react-native-web/details.md)).

**Gaps that matter here** ([compatibility table](https://github.com/react/react-native-web/blob/master/packages/react-native-web-docs/src/pages/docs/getting-started/react-native-compatibility.md)):

- `Alert.alert()` does nothing.
- `RefreshControl` (pull to refresh) is not implemented.
- `Animated` has no native driver, so those animations run in JavaScript.
- There is no direct support for CSS selectors, pseudo-classes or `@` rules in its style API ([styling docs](https://github.com/react/react-native-web/blob/master/packages/react-native-web-docs/src/pages/docs/concepts/styling.md)).

### Expo Router output

Expo Router serves the browser from the same route files. Two SDK 58 changes matter for a static Docker image and a desktop web view:

- **The default is now a running server.** SDK 58 uses `web.output: "server"` when nothing is set ([SDK 58 notes](https://expo.dev/changelog/sdk-58)). Set `single` (one `index.html`) or `static` instead ([config reference](https://docs.expo.dev/versions/v58.0.0/config/app/#output)).
- **`static` does not handle unknown IDs.** Routes such as `/album/[id]` need their IDs at build time ([static rendering](https://docs.expo.dev/router/web/static-rendering/)). Library IDs come from the listener's server, so `single` looks like the fit.

Routes are split into separate JavaScript files by default on web since SDK 58 ([async routes](https://docs.expo.dev/router/web/async-routes/)).

### Desktop-quality behaviour

| Need | With `react-native-web` | With DOM files |
|---|---|---|
| **Large lists** | Its own docs warn that the built-in lists "are not optimized for the web" and suggest Legend List ([lists](https://github.com/react/react-native-web/blob/master/packages/react-native-web-docs/src/pages/docs/components/lists.md)) | [Legend List](https://legendapp.com/open-source/list/v3/overview/) has a DOM build and a React Native build; [TanStack Virtual](https://www.npmjs.com/package/@tanstack/react-virtual) is DOM-only |
| **Hover** | `Pressable` reports `hovered`, `focused` and `pressed` ([Pressable](https://github.com/react/react-native-web/blob/master/packages/react-native-web-docs/src/pages/docs/components/pressable.md)) | Plain CSS |
| **Keyboard** | `onKeyDown` and `onKeyUp` on views ([interactions](https://github.com/react/react-native-web/blob/master/packages/react-native-web-docs/src/pages/docs/concepts/interactions.md)); arrow-key movement in lists is yours to build | [React Aria](https://react-aria.adobe.com/GridList) provides keyboard navigation and multi-select |
| **Right-click** | `onContextMenu` is supported (same page); the menu is yours to build | React Aria's menu has a [context-menu trigger](https://react-aria.adobe.com/Menu) |
| **Drag and drop** | No drag props are passed through to the DOM ([source](https://github.com/react/react-native-web/blob/master/packages/react-native-web/src/modules/forwardedProps/index.ts)) | React Aria supports mouse, touch, keyboard and screen readers ([docs](https://react-aria.adobe.com/dnd)) |
| **Accessibility** | `role` and a wide set of `aria-*` props map to HTML ([accessibility](https://github.com/react/react-native-web/blob/master/packages/react-native-web-docs/src/pages/docs/concepts/accessibility.md)) | Native HTML semantics |

Playlist editing makes drag and drop a real requirement. Handoff ships it on desktop web, mobile web and native from one Expo codebase, and calls the mobile web version painful ([Handoff](https://handoff.ai/tech/shipping-a-universal-expo-app-to-web-ios-and-android-in-production-lessons-from-handoff)).

[Zeego](https://github.com/nandorojo/zeego), often suggested for shared menus, last released in March 2025.

### Bundle size

- **The layer itself is modest.** Every export of 0.22.0 is 64.4 kB gzipped, and `View`, `Text` and `StyleSheet` alone are 20 kB. Both figures exclude React and React DOM ([release notes](https://github.com/react/react-native-web/releases/tag/0.22.0)).
- **Real apps get big anyway.** I measured the JavaScript linked from the start page: about 2.7 MB gzipped for bsky.app and 4.1 MB for new.expensify.com, where 0.14 MB is a third-party testing script. These are whole apps, so the numbers show missing code splitting, not the cost of `react-native-web`.
- **It matters less here.** Desktop loads from disk, and a self-hosted browser app is usually on a home network. That is my judgement, not a sourced claim.

### React Strict DOM and Expo DOM components

**React Strict DOM** reverses the direction: you write HTML-like elements and CSS, and it renders them on React Native. Meta uses it, but the docs call it "under development" with gaps on native ([introduction](https://github.com/react/react-strict-dom/blob/main/packages/website/docs/learn/index.md)). The last release is 0.0.55 from January 2026, though commits continue ([changelog](https://github.com/react/react-strict-dom/blob/main/packages/react-strict-dom/CHANGELOG.md)). I found no documented TV support.

**Expo DOM components** run a web component inside a web view on the phone. Data crosses an asynchronous bridge, and Expo recommends "truly native views whenever possible" ([guide](https://docs.expo.dev/guides/dom-components/)). They suit an isolated widget, not an app shell.

## Android TV

### State of the fork

`react-native-tvos` is a full fork of React Native that adds TV support and still builds phone apps ([README](https://github.com/react-native-tvos/react-native-tvos)).

- **It keeps pace.** The TV versions of 0.86 to 0.89 each arrived two to five days after core ([npm](https://www.npmjs.com/package/react-native-tvos?activeTab=versions)). Patch releases can lag more: 0.88.2 took nine days.
- **It leans on one maintainer**, who authored 98 commits on `main` in 2026 ([commits](https://github.com/react-native-tvos/react-native-tvos/commits/main/?author=douglowder)). Others contribute fixes, and three people can publish it to npm.
- **An experimental build** aims to stop replacing `react-native` altogether. It is marked not for production ([0.88.101-tv.0](https://github.com/react-native-tvos/react-native-tvos/releases/tag/v0.88.101-tv.0)).

### Expo's TV support

- Expo documents TV builds and has a [Router example](https://github.com/expo/examples/tree/master/with-router-tv) covering phone, TV and web. The example is still on SDK 57.
- Since SDK 56, upgrading the SDK also upgrades the TV fork ([guide](https://docs.expo.dev/guides/building-for-tv/)).
- Not every Expo library works on TV. The guide lists supported ones, including video, audio, SQLite, secure storage, images and Reanimated.
- **If one app in a monorepo targets TV, every Expo app in it must use the fork** (same guide). So the phone app ships on the fork too, unless TV is added later as a deliberate switch.
- The config plugin's README still says `expo-router` is unsupported on Apple TV, which conflicts with Expo's own Router example. The README looks out of date, and Soundfold targets only Android TV.

### Focus

A TV has no pointer. One element holds focus and the remote's arrows move it.

**What the fork provides** ([README](https://github.com/react-native-tvos/react-native-tvos)):

- `Pressable` fires `onFocus`, `onBlur` and `onPress` from the remote.
- `TVFocusGuideView` groups controls, remembers the last focused child and can trap focus.
- `FlatList` keeps focus from escaping while rows are still loading.

**What Streamyfin learned the hard way** ([TV conventions](https://github.com/streamyfin/streamyfin/blob/develop/docs/conventions/tv.md)):

- Use `FlatList`, not FlashList, which it says has focus problems on TV.
- Never use React Native's `Modal` for full-screen modals; use a route instead.
- Don't disable a control in the same update that asks for its focus, or the request is lost.
- One press of the remote can fire `onPress` twice on Android TV.

An open issue reports focus flickering between two items on Fire TV devices, on 0.87 ([#1162](https://github.com/react-native-tvos/react-native-tvos/issues/1162)).

**JavaScript focus libraries** replace the built-in engine:

- [Norigin Spatial Navigation](https://github.com/NoriginMedia/Norigin-Spatial-Navigation) is active, comes from browser-based TVs and now has a React Native package.
- [React TV Space Navigation](https://github.com/bamlab/react-tv-space-navigation) says React 19 support with Expo is unfinished and that long lists of rows have a known bug. Its last release was July 2025.

For Android TV only, the built-in engine is the simpler start.

### One app or two?

| Setup | How | Evidence |
|---|---|---|
| **One APK for both** | Check `Platform.isTV` while running | Android allows it: mark the TV and touchscreen features as not required ([Android](https://developer.android.com/training/tv/get-started/create)). The Expo plugin does that by default ([source](https://github.com/react-native-tvos/config-tv/blob/main/packages/config-tv/src/withTVAndroidManifest.ts)), but also removes the phone's portrait lock |
| **One project, two APKs** | Build again with `EXPO_TV=1` | Expo's documented path. Streamyfin attaches separate phone and TV APKs to its [releases](https://github.com/streamyfin/streamyfin/releases) |
| **Two Expo apps in the monorepo** | Shared packages, two app folders | Amazon's [sample layout](https://developer.amazon.com/apps-and-games/blogs/2026/05/sharing-your-vega-app-across-platforms) does this for its own TV system, which needs its own toolchain. Both apps must still use the fork |

The middle option fits GitHub Releases well. Two practical notes:

- Switching between phone and TV means regenerating the native folders with `prebuild --clean` ([guide](https://docs.expo.dev/guides/building-for-tv/)).
- `.tv.tsx` files are picked up only with extra bundler configuration and `EXPO_TV=1`. Streamyfin avoids relying on this because it "silently disappears" when the variable is missing; it branches explicitly on `Platform.isTV`.

## Styling and component libraries

| Library | Latest | Licence | Web output | TV | Assessment |
|---|---|---|---|---|---|
| **`StyleSheet`** (built in) | with React Native | MIT | Atomic CSS through `react-native-web` | Works | No added risk; you write theming and hover yourself |
| **[Uniwind](https://docs.uniwind.dev/)** | 1.14.1, Dec 2026 | MIT; paid Pro version | Tailwind 4 | `tv:` and `android-tv:` selectors, plus `focus:` | Best documented TV fit; young, and some features are Pro-only |
| **[Tamagui](https://tamagui.dev/)** | 3.3.3, Nov 2026 | MIT | Compiles to CSS; components can render real HTML tags | `tv:` and `androidtv:` modifiers | Widest scope: styles plus components. A TV press [fix](https://github.com/tamagui/tamagui/pull/3980) has been open since spring |
| **[NativeWind](https://www.nativewind.dev/)** | 4.2.7, Sep 2026; 5.0 is a release candidate | MIT | Tailwind 3 in v4, Tailwind 4 in v5 | No TV guide found; the fork's README says `focus:` and `active:` work | Popular, but between major versions |
| **[Unistyles](https://unistyl.es/)** | 3.9.1, Dec 2026 | MIT | Own CSS generator with pseudo-classes | **Not supported in v3** ([FAQ](https://www.unistyl.es/llms-full.txt)); docs point to v2 | Strong elsewhere, but ruled out by TV |
| **[gluestack-ui](https://github.com/gluestack/gluestack-ui)** | 5.0.4, Dec 2026 | MIT | Through NativeWind 5 or Uniwind | None documented | v5 dropped Next.js, and its maintainers say users prefer it for native ([v5 notes](https://github.com/gluestack/gluestack-ui/releases/tag/v5.0.0)) |
| **[RN Primitives](https://github.com/roninoss/rn-primitives)** | 1.5.2, Jul 2026 | MIT | Unstyled components for web and native | None documented | Behaviour without looks; pairs with any styling choice |

Versions and licences are from npm. "None documented" means I searched the docs and found nothing, not that it fails.

[Expo UI](https://docs.expo.dev/versions/v58.0.0/sdk/ui/universal/) also offers shared components for Android, iOS and web, using Jetpack Compose on Android. Its web side was described as experimental when it launched in [SDK 56](https://expo.dev/changelog/sdk-56), and I found no later statement that this has changed.

## React versions and monorepo friction

- **React Native decides your React version.** It ships its own renderer, and its docs say you can't move `react` ahead of it ([renderer README](https://github.com/react/react-native/blob/main/packages/react-native/Libraries/Renderer/README.md)). On the web, `react` and `react-dom` must match exactly or the app throws ([source](https://github.com/react/react/blob/main/packages/react-dom/src/shared/ensureCorrectIsomorphicReactVersion.js)).
- **In practice:** SDK 58 pins `react` and `react-dom` to 19.3.0, while npm's latest is 19.3.1. A separate web app sharing components should use Expo's version, not the latest.
- **One React Native version for the repo.** Expo does not support two in one monorepo, and two React copies in one app break at runtime ([monorepo guide](https://docs.expo.dev/guides/monorepos/)).
- **pnpm works, with a caveat.** Expo has supported pnpm's default isolated installs since SDK 54, but some React Native libraries still fail; the fallback is `nodeLinker: hoisted` (same guide).
- **Type-checking needs two passes.** Expensify checks its code once with web files and once with native files, because each platform loads different files and globals ([cross-platform rules](https://github.com/Expensify/App/blob/main/contributingGuides/philosophies/CROSS-PLATFORM.md)).
- **Separate apps don't remove the problem.** Discord wrote that its web team upgraded React and shared tools faster than its iOS team, and that a web-only tool upgrade once broke the iOS build ([Discord](https://discord.com/blog/why-discord-is-sticking-with-react-native)).

Keeping one `package.json` for phone, TV and web, as options A and B allow, avoids most of this.

## What real apps show

### Measured from source

I classified source files by file and folder name on 23 December 2026 and summed their sizes. Tests and translations are excluded.

| App | Shared | Web-only | Native-only | TV |
|---|---|---|---|---|
| [Bluesky](https://github.com/bluesky-social/social-app) (`3556c054`) | 95.2% | 3.9% | 0.9% | none |
| [Expensify](https://github.com/Expensify/App) (`9c40d187`) | 95.5% | 2.3% | 2.2% | none |
| [Streamyfin](https://github.com/streamyfin/streamyfin) (`53928454`) | 81.1% | under 0.1% | none | 18.9% |

**Read these as upper bounds on sharing.** "Shared" means only that the file name names no platform. It includes files that branch inside, and in Streamyfin it includes the phone-only screens that TV never shows.

### What the teams report

- **Bluesky (A/B).** Phone and web from one Expo app. It wrote its own [web list](https://github.com/bluesky-social/social-app/blob/main/src/view/com/util/List.web.tsx) and [virtualiser](https://github.com/bluesky-social/social-app/blob/main/src/view/com/util/useListVirtualizer.web.ts), which even keeps the browser's find-in-page working. Menus are dropdowns on web and bottom sheets on phones ([agent notes](https://github.com/bluesky-social/social-app/blob/main/AGENTS.md)).
- **Expensify (A/B).** Aims for "Cross Platform 99.9999%" and allows platform code only in dedicated files. It also patches `react-native-web`, including for right-click, switch keyboard behaviour and focus trapping.
- **Handoff (B).** A small team, 18 months with one Expo app on web, iOS and Android. Platform differences live in route files, adapters and the design system. It built a desktop-only Gantt chart inside the same app ([write-up](https://handoff.ai/tech/shipping-a-universal-expo-app-to-web-ios-and-android-in-production-lessons-from-handoff)).
- **Noona (C to B).** A product maintained by one developer moved from separate Next.js and Expo apps to one Expo app, because features drifted apart. It took months and kept web-specific versions of about ten components ([write-up](https://expo.dev/blog/from-a-brownfield-react-native-and-next-js-stack-to-one-expo-app)).
- **Discord (C).** For years it shared stores and logic between React on web and desktop and React Native on phones. Its CTO has now announced a Rust rewrite that drops both Electron and React Native, citing memory, start-up time and speed ([InfoQ, quoting the CTO](https://www.infoq.com/news/2026/11/discord-rust-rewrite-gpui-zed/)). InfoQ is a secondary source.
- **Zattoo (TV).** One React Native codebase now covers Android TV and Amazon's TV system. It reports about 95% consistency in the TV experience and some features going from months to about a week ([Amazon case study](https://developer.amazon.com/apps-and-games/blogs/2026/03/how-vega-enabled-zattoo-streamline-tv-app-development)). Playback, sign-in and input still need platform-specific care ([Callstack](https://www.callstack.com/blog/ai-assisted-react-native-migration-for-tv-lessons-from-zattoo)). Both accounts are published by vendors.
- **Plex.** Rewrote its apps on one codebase and says development sped up ([Plex](https://www.plex.tv/blog/the-new-plex-experience/)). Plex's post doesn't name the technology. A [press interview](https://www.lowpass.cc/p/plex-apple-tv-app-relaunch-tvos-react-native) reportedly names React Native, but I could not open it.
- **X (A).** Expo says `react-native-web` powers the whole X website ([Expo](https://docs.expo.dev/workflow/web/)). I found no recent account from X itself.

Vendor estimates of sharing vary: Amazon says 70–85% [between TV systems](https://developer.amazon.com/apps-and-games/blogs/2026/05/sharing-your-vega-app-across-platforms), and Callstack says 60–80% [from phone to TV](https://www.callstack.com/blog/cross-platform-tv-apps-with-react-native-for-tvos-android-tv-and-tizen). Neither explains how it measured.

I found no production app that ships phone, Android TV, browser and a desktop web view from one React Native codebase. Soundfold would be combining two proven halves.

## What a prototype has to settle

1. **A music library table on the web.** Around 10,000 Tracks with sorting, multi-select, arrow keys, right-click and drag to a playlist. Build it once with `react-native-web` and once as a DOM file. This decides between B and C.
2. **Legend List on both sides.** Whether its React Native build is good enough on web, and whether it holds focus on TV. Two TV focus issues are closed ([#310](https://github.com/LegendApp/legend-list/issues/310), [#430](https://github.com/LegendApp/legend-list/pull/430)), but I found no TV documentation.
3. **The phone app on the TV fork.** Whether the chosen playback engine, Android Auto support and other native libraries build and run on `react-native-tvos`. If they don't, sharing one repo with TV gets much harder.
4. **Focus on a real TV device.** Home screen with rows, player and a long list, on cheap hardware. Emulators won't show performance problems.
5. **The styling library.** Try Uniwind and Tamagui on the same card and player bar across phone, web and TV.
6. **Static export in a desktop web view.** `web.output: "single"` with deep links and async route files, loaded from Tauri or Electron. I did not find this combination documented.

## Not verified

- I ran none of these libraries. Claims about behaviour come from docs, source and issue trackers.
- The Plex Apple TV interview and an XITE article on TV focus blocked automated reading, so I did not use them.
- Zattoo's conference talk promises detail on sharing between web and TV, but no transcript is available yet.
- TV support in gluestack-ui, RN Primitives and React Strict DOM is undocumented rather than tested.
