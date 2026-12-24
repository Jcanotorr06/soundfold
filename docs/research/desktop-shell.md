# Tauri or Electron as the Windows shell

Research for [issue 10](https://github.com/Jcanotorr06/soundfold/issues/10). Sources were read on 23 December 2026. The choice itself belongs to a later ticket.

How to read the claims:

- A link beside a claim is its source: vendor docs, source code, release data or a first-party issue tracker.
- **Inference** marks my conclusion from sources that don't state it outright.
- **Unverified** marks something no primary source settled. Nothing here was tested by running an app.

## Summary

- **Both can ship Soundfold.** Each loads the same exported web app, has a tray, extra windows, global shortcuts and hiding to the tray, and updates itself from GitHub Releases.
- **The sharpest difference on Windows is audio identity.** Tauri plays sound through Microsoft's WebView2, a separate program. Windows then shows the app as "Unknown app" in its media controls and as "Microsoft Edge WebView2" in the volume mixer. There is also an open report of one WebView2 app starting muted because another, Teams, had been muted. Microsoft's last staff reply on the mixer issue, in September 2024, said no work was happening.
- **The second difference is who can maintain it.** An Electron shell is TypeScript throughout. A Tauri shell can be nearly all TypeScript until it needs its own media controls or credential storage, and those mean Rust.
- **Tauri's clear win is download size.** One Navidrome client that moved from Tauri to Electron went from a 13 MiB to a 101 MiB Windows installer.
- **Memory and start-up are not settled.** I found no current first-party Windows figures comparing the two.
- **Tauri 3, now in alpha, can bundle Chromium instead of using WebView2.** That gives up the size win, and its stock Chromium build lacks AAC, the usual audiobook codec.
- **Neither shell removes SmartScreen warnings.** Signing options are the same for both.

On this evidence, **Electron fits Soundfold better**, because playback identity and an all-TypeScript codebase matter more here than installer size. Tauri becomes the stronger option if a small download matters most and a small piece of agent-written Rust is acceptable.

## Comparison

| | Tauri 2.13 | Electron 45 |
| --- | --- | --- |
| Web engine on Windows | WebView2, shared and updated by Microsoft | Its own Chromium 156, updated only when you ship |
| Audio formats | Expected to match Edge; **unverified** | MP3, AAC/M4B, FLAC, Opus, Vorbis, WAV |
| Media keys and controls from web code | Work, but labelled "Unknown app" | Work; expected to carry the app's name (**inference**) |
| Volume mixer | "Microsoft Edge WebView2" | Expected to be the app itself (**inference**) |
| Tray, mini player, global shortcuts | Yes, from JavaScript | Yes, from the main process in TypeScript |
| Playing with the window hidden | Yes, but throttling can't be switched off on Windows | Yes, and throttling can be switched off |
| Reuse of the Expo web build | Static export | Static export |
| Getting past CORS | Rust-backed `fetch` plugin | Main-process requests or header rewriting |
| Encrypted credentials | No maintained official plugin today | `safeStorage`, built in |
| Local audio files with seeking | Built-in asset protocol handles ranges | Custom protocol; you handle ranges carefully |
| Installer and updates | NSIS or MSI, official updater plugin | NSIS with `electron-updater`, or Squirrel |
| Real installer sizes | 13 to 60 MiB | 101 to 178 MiB |
| Shell language | Rust, with much reachable from JavaScript | TypeScript on Node |
| macOS and Linux later | Different engines: WebKit | Same Chromium everywhere |

## Current versions

| Project | Stable | In progress |
| --- | --- | --- |
| Tauri | [2.13.1, 12 December 2026](https://github.com/tauri-apps/tauri/releases/tag/tauri-v2.13.1) | [3.0.0-alpha.7, 13 December 2026](https://github.com/tauri-apps/tauri/releases/tag/tauri-v3.0.0-alpha.7) |
| Tauri's official plugins | [Released 30 November 2026](https://github.com/tauri-apps/plugins-workspace/releases) | A `v3` branch exists |
| Electron | [45.8.2, 18 December 2026](https://github.com/electron/electron/releases/tag/v45.8.2), with [Chromium 156 and Node 24](https://releases.electronjs.org/releases.json) | 46 in beta |
| electron-builder and electron-updater | [26.18.1 and 6.8.12, 26 October 2026](https://github.com/electron-userland/electron-builder/releases) | 27 and 7 in alpha |
| Electron Forge | [8.1.2, 17 December 2026](https://github.com/electron/forge/releases/tag/v8.1.2) | |

Both projects are active. The maintenance burden differs:

- **Electron** releases a major version [every 8 weeks and supports only the latest three](https://www.electronjs.org/docs/latest/tutorial/electron-timelines). Staying on patched Chromium means upgrading, and shipping an update, a few times a year.
- **WebView2** is [preinstalled on Windows 11, was pushed to eligible Windows 10 devices, and updates itself](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/evergreen-vs-fixed-version). Browser patches arrive without a release from you, but the engine can also change under a version you already shipped.

### Tauri 3 and bundled Chromium

Tauri 3 adds a second engine option, CEF, which is Chromium packaged for embedding. Its [latest alpha](https://github.com/tauri-apps/tauri/blob/tauri-runtime-cef-v3.0.0-alpha.8/crates/tauri-runtime-cef/CHANGELOG.md) uses CEF 156. For Soundfold:

- It is an alpha, and I found no stable date. The [3.0 milestone](https://github.com/tauri-apps/tauri/milestones) has no due date.
- It is in real use: the ebook reader Readest reports [shipping all its Linux builds on it](https://github.com/tauri-apps/tauri/issues/14963) while keeping WebView2 on Windows.
- A CEF copy [will not be shared between apps in the foreseeable future](https://github.com/tauri-apps/tauri/issues/14963), so each app carries its own. The compressed Windows package alone is [about 136 MiB](https://cef-builds.spotifycdn.com/index.html).
- [CEF builds leave out AAC and H.264 by default](https://github.com/chromiumembedded/cef/issues/3559) for patent-licensing reasons. M4B Books are normally AAC, so stock CEF probably could not play them (**inference**). A custom CEF build would be needed.

## Audio

### What the web view can play

**Electron.** The build sets [`proprietary_codecs = true` and `ffmpeg_branding = "Chrome"`](https://github.com/electron/electron/blob/main/build/args/all.gn). With those on, Chromium's [supported type list](https://github.com/chromium/chromium/blob/main/media/base/mime_util_internal.cc) covers MP3, AAC in MP4/M4A, FLAC, Ogg, WebM, WAV and Matroska audio. Apple Lossless (ALAC) is absent from that list, so ALAC files need the server to convert them.

**WebView2.** Microsoft says [most features work the same as in Edge](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/browser-features) and lists no audio codec among the differences. I found no Microsoft page listing WebView2's codecs, so treat parity as **unverified** and check it with `canPlayType`.

**Gapless and ReplayGain.** Both shells offer the same Chromium web audio tools as the browser app, so one web player could serve browser and Windows. One trap applies to both: if audio from another origin lacks CORS headers, routing it through Web Audio [outputs silence](https://www.w3.org/TR/webaudio-1.1/). A plain `<audio>` element still plays it. This matters for Audiobookshelf; see [Network access](#network-access).

### Playing natively instead

This means decoding and playing outside the web view. It buys more formats, such as ALAC, and full control of output. It costs a second playback engine that the browser app can't use.

| | Tauri | Electron |
| --- | --- | --- |
| Usual route | Rust audio libraries in the app | A separate `mpv` program, or a native add-on |
| Real example | [Psysonic](https://github.com/Psychotoxical/psysonic), a Navidrome client using [`rodio` and `symphonia`](https://github.com/Psychotoxical/psysonic/blob/main/src-tauri/Cargo.toml) | [Feishin](https://github.com/jeffvli/feishin), a Navidrome client using [its own fork of `node-mpv`](https://github.com/jeffvli/feishin/blob/development/package.json) alongside web playback |
| Size of the job | Psysonic's audio crate is about 1.1 MB of Rust in 118 files, tests included | Mostly TypeScript control code, plus shipping or finding `mpv` |

You would then own streaming, seeking, gapless joins, output-device changes and Windows media controls. Psysonic also [carries patched copies](https://github.com/Psychotoxical/psysonic/tree/main/src-tauri/patches) of some libraries it depends on. Nothing in the v1 requirements clearly needs native playback on Windows: gapless and ReplayGain are possible in the web view, though their quality needs testing.

## Windows integration

### Media keys and System Media Transport Controls

System Media Transport Controls (SMTC) is the Windows panel showing the current track, artwork and buttons. Web code reaches it through the standard Media Session API, and the browser engine does the Windows part.

**Tauri.** It works, but Windows 11 shows [the right track under the name "Unknown app"](https://github.com/tauri-apps/tauri/issues/14955). Tauri [points to WebView2 as the cause](https://github.com/tauri-apps/tauri/issues/13352). Related WebView2 issues:

- The volume mixer shows ["Microsoft Edge WebView2" instead of the app](https://github.com/MicrosoftEdge/WebView2Feedback/issues/2236). Open since 2022. A Microsoft member wrote in September 2024 that no work was happening. Users there also report that per-app audio capture misses the sound.
- An August 2026 report says [muting Teams made another WebView2 app start muted](https://github.com/MicrosoftEdge/WebView2Feedback/issues/5667). It is open, with no confirmation from Microsoft.

The workaround for the media panel is to drive SMTC from Rust:

- [`souvlaki`](https://github.com/Sinono3/souvlaki) is the usual library. It was [last released in October 2026](https://github.com/Sinono3/souvlaki/releases), and its README says an unstable rewrite is waiting to be merged.
- Psysonic's [set-up file](https://github.com/Psychotoxical/psysonic/blob/main/src-tauri/src/startup/platform_media.rs) is about 6 KB of Rust, but Psysonic also plays its audio natively.
- If audio stays in the web view, WebView2 would publish its own entry as well. Preventing that probably needs the `HardwareMediaKeyHandling` browser flag (**inference**), and Microsoft says [production apps should not use these flags](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/webview-features-flags).
- This fixes the media panel only, not the volume mixer.

I found no official Tauri media-session plugin. The community [`tauri-plugin-media-session`](https://crates.io/crates/tauri-plugin-media-session) had 918 downloads and no release since February 2026.

**Electron.** The Media Session API works through Chromium. The browser process is the app's own executable, and the app can set the [identity Windows uses](https://www.electronjs.org/docs/latest/api/app#appsetappusermodelidid-windows), so the correct name should appear (**inference**; no Electron page promises it). It isn't trouble-free: Feishin has an open report that [controls stop responding after skipping while paused](https://github.com/jeffvli/feishin/issues/2650). That could equally affect the browser app and Tauri, since the engine is shared.

### Everything else

| Need | Tauri | Electron |
| --- | --- | --- |
| Tray icon and menu | [From JavaScript or Rust](https://v2.tauri.app/learn/system-tray/) | [From the main process](https://www.electronjs.org/docs/latest/tutorial/tray) |
| Mini player | Second always-on-top window, [settable from JavaScript](https://github.com/tauri-apps/tauri/blob/dev/packages/api/src/window.ts) | Second always-on-top [`BrowserWindow`](https://www.electronjs.org/docs/latest/api/browser-window) |
| Global shortcuts | [Official plugin](https://v2.tauri.app/plugin/global-shortcut/); its library [accepts media keys](https://github.com/tauri-apps/global-hotkey/blob/dev/src/hotkey.rs) | [Built in](https://www.electronjs.org/docs/latest/api/global-shortcut), [including media keys](https://www.electronjs.org/docs/latest/tutorial/keyboard-shortcuts) |

In both, a mini player is a separate page. One window has to own the audio, and the others have to receive its state by messages.

### Playing while the window is closed

In both shells the approach is the same: catch the close event, hide the window and leave the tray icon. The page keeps running.

- Hidden pages get slower timers. Chrome's [harshest throttling](https://developer.chrome.com/blog/timer-throttling-in-chrome-88) applies only once a page has been silent for at least 30 seconds, so playing audio avoids it. A long-paused page may wake about once a minute.
- **Electron** can turn this off with [`backgroundThrottling: false`](https://www.electronjs.org/docs/latest/api/structures/web-preferences).
- **Tauri's** equivalent is [unsupported on Windows](https://github.com/tauri-apps/wry/blob/dev/src/lib.rs). Hiding a Tauri window [marks the web view invisible](https://github.com/tauri-apps/wry/blob/dev/src/webview2/mod.rs), and Microsoft says Chromium then [runs some tasks less often](https://learn.microsoft.com/en-us/microsoft-edge/webview2/reference/win32/icorewebview2controller).

Timing-sensitive work such as progress sync and the sleep timer should follow audio events and the clock, not count timer ticks.

## Reusing the browser app

Both shells take a folder of static files:

- Expo can produce it with [`npx expo export -p web`](https://docs.expo.dev/guides/publishing-websites/). Tauri describes itself as [a static web host](https://v2.tauri.app/start/frontend/) and does not support server rendering.
- **Set the output mode explicitly.** Expo's templates [default to `web.output: "server"` from SDK 58](https://docs.expo.dev/guides/publishing-websites/), which a shell can't use. Choose `single` or `static`.
- [React Native for web is optional](https://docs.expo.dev/workflow/web/) in Expo, so this holds whether screens use React Native components or plain React DOM.
- I found no official Expo guide for either shell, and Expo isn't among Tauri's listed frameworks. Community templates exist, but I did not assess them.

In the monorepo, the shell becomes a thin package that depends on the web build. Platform features such as credentials, downloads, tray and updates should sit behind one TypeScript interface with browser and desktop versions. That also keeps the shell replaceable. Reuse does not separate the two options.

## Network access

### What the servers allow

| Server | Cross-origin access |
| --- | --- |
| Navidrome | [Allows any origin](https://github.com/navidrome/navidrome/blob/master/server/middlewares.go), without credentials mode. Direct calls work from either shell. |
| Audiobookshelf 3.0.1 | [Off by default](https://github.com/advplyr/audiobookshelf/blob/v3.0.1/server/Server.js) apart from ebook and cover routes. An administrator can add origins in the `allowedOrigins` setting, or set `ALLOW_CORS=1`. |

When Audiobookshelf's setting is on, it answers `Access-Control-Allow-Headers: *`. The Fetch standard says [that wildcard does not cover `Authorization`](https://fetch.spec.whatwg.org/#cors-non-wildcard-request-header-name), so signed-in calls may still fail in a browser. Whether Chromium enforces this today is **unverified**.

### How each shell gets past CORS

**Tauri**

- The official [HTTP plugin](https://v2.tauri.app/plugin/http-client/) offers a `fetch` lookalike that runs in Rust, outside CORS. Allowed addresses go in a permissions file. Servers are chosen by the listener, so the rule must be broad.
- It covers API calls, not `<audio>` elements. Web Audio on Audiobookshelf files needs the server setting or a small proxy in Rust.
- A Rust proxy is less convenient than it sounds: Tauri's protocol handler [returns each response as one complete block](https://github.com/tauri-apps/tauri/blob/dev/crates/tauri/src/app.rs), so long files must be served in ranges.

**Electron**

- The main process can make requests itself, [serve a custom protocol that proxies them](https://www.electronjs.org/docs/latest/api/protocol), or [rewrite response headers](https://www.electronjs.org/docs/latest/api/web-request). All are TypeScript and can cover audio too.
- Don't turn off `webSecurity`. Electron says [never to do so in production](https://www.electronjs.org/docs/latest/tutorial/security#6-do-not-disable-websecurity).

### Origins and plain HTTP servers

Home servers are often reached over plain `http://`.

- **Tauri** serves the app from `http://tauri.localhost` on Windows. The [`useHttpsScheme`](https://github.com/tauri-apps/tauri/blob/dev/crates/tauri-utils/src/config.rs) option would block plain HTTP servers. Changing it later also loses stored browser data, so leave it at its default from the start.
- **Electron** recommends [a custom protocol over `file://`](https://www.electronjs.org/docs/latest/tutorial/security#18-avoid-usage-of-the-file-protocol-and-prefer-usage-of-custom-protocols). Chromium's blocking [targets `https` pages](https://github.com/chromium/chromium/blob/main/third_party/blink/renderer/core/loader/mixed_content_checker.cc), so an `app://` page should reach HTTP servers (**inference**).
- Chromium's newer local-network permission prompt is off in both: [disabled in WebView2](https://learn.microsoft.com/en-us/microsoft-edge/webview2/release-notes/sdk/1-0-3848-prerelease), with permission controls planned, and [force-disabled in Electron](https://github.com/electron/electron/blob/main/shell/browser/feature_list.cc). It does affect ordinary browsers.

### Cookies

Audiobookshelf sets its refresh cookie to [`SameSite=Lax`](https://github.com/advplyr/audiobookshelf/blob/v3.0.1/server/auth/TokenManager.js), so it won't travel on background requests from a shell's own origin. The server also accepts the token in an [`x-refresh-token` header](https://github.com/advplyr/audiobookshelf/blob/v3.0.1/server/Auth.js), and `x-return-tokens` asks it to return tokens in the response. Use the headers and avoid cookies in both shells.

### Storing credentials

**Electron** has [`safeStorage`](https://www.electronjs.org/docs/latest/api/safe-storage). On Windows it uses the system's DPAPI encryption, which protects against other users of the PC but not against other programs run by the same user. It only encrypts; you store the result yourself. The older synchronous version is removed in Electron 46, so use the async one.

**Tauri** has a gap:

- The official Stronghold plugin is [deprecated and won't be in Tauri 3](https://github.com/tauri-apps/plugins-workspace/issues/3494).
- Its keychain-based replacement is [still an open pull request](https://github.com/tauri-apps/plugins-workspace/pull/2900).
- Until then the choice is a community plugin, which Tauri says it can't vouch for, or a small amount of your own Rust. [`tauri-plugin-keyring-store`](https://crates.io/crates/tauri-plugin-keyring-store) was updated in November 2026; I did not audit it.

## Local files for later downloads

Both can write files and play them back with seeking.

- **Tauri:** the [asset protocol](https://v2.tauri.app/security/asset-protocol/) exposes chosen folders to the page, and its code [handles range requests](https://github.com/tauri-apps/tauri/blob/dev/crates/tauri/src/protocol/asset.rs) in pieces of about 1 MB. The [upload plugin](https://github.com/tauri-apps/plugins-workspace/tree/v2/plugins/upload) and file-system plugin are official. How well they handle pausing and resuming large downloads is **unverified**.
- **Electron:** Node has full file access, so download, resume and clean-up logic is TypeScript. Playback goes through a custom protocol where you answer range requests. Seeking there has [a long, still-open issue](https://github.com/electron/electron/issues/38749): one regression was [fixed in 2025](https://github.com/electron/electron/pull/47703), and an October 2026 comment traces a remaining failure to how responses are built rather than to Electron. Test it early with a long M4B.

## Installers, signing and updates

### Signing and SmartScreen

This is a Windows matter and is the same for both shells.

| Option | Cost and eligibility | First downloads |
| --- | --- | --- |
| No signature | Free | Warning on every version; Smart App Control can block it outright |
| Azure Artifact Signing | [About $9.99 a month](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/code-signing-options); **individuals only in the US and Canada** | Warning until reputation builds |
| OV certificate | [$150 to $300 a year](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/code-signing-options), worldwide, key kept on hardware | Same |
| EV certificate | [$400 or more a year](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/code-signing-options) | Same; the instant bypass ended in 2024 |
| SignPath Foundation | [Free for open-source projects that qualify](https://signpath.org/terms.html). The project must already be released, and SignPath is named as publisher | Same, for an OV-level certificate |

- Microsoft says reputation can take [several weeks and hundreds of clean installs](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation). A small project may never get there.
- Signing consistently lets reputation carry between versions. [Unsigned files start again each time](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation).
- **Sources conflict.** Electron's guide says Azure signing ["gets rid of SmartScreen warnings"](https://www.electronjs.org/docs/latest/tutorial/code-signing). Microsoft says it does not, and Microsoft owns the feature.
- Microsoft's pages also disagree on which countries' *organisations* qualify. They agree on the limit for individuals.

### Installers and auto-update

| | Tauri | Electron |
| --- | --- | --- |
| Installer | [NSIS `.exe` or MSI](https://v2.tauri.app/distribute/windows-installer/) | [NSIS](https://www.electron.build/docs/nsis) through electron-builder; Squirrel, MSI or MSIX through Forge |
| Update from GitHub Releases | [Official plugin](https://v2.tauri.app/plugin/updater/) reads a `latest.json` file in the release; [the official GitHub Action](https://github.com/tauri-apps/tauri-action) generates it | [`electron-updater`](https://www.electron.build/docs/features/auto-update) reads generated metadata, or the free [update.electronjs.org](https://github.com/electron/update.electronjs.org) for public repos |
| Works without a Windows certificate | Yes. Updates use Tauri's own key, and [that check can't be disabled](https://v2.tauri.app/plugin/updater/) | Yes. `electron-updater` compares Windows signatures; the [version 27 docs](https://www.electron.build/docs/features/code-signing/code-signing-win) require an explicit opt-out for unsigned apps |
| Watch out for | Losing the update key means existing installs [can never update](https://v2.tauri.app/plugin/updater/) | An unsigned app has no signature check on updates |

Both close the app to install. Simple GitHub-hosted updates need the release files to be public, which fits the plan to open the repository at first daily use, before Windows. Electron-builder's site documents version 27, still in alpha, so check details against 26.

## Size, memory and start-up

### Size: measured

Installer sizes from each project's GitHub release files:

| App | Shell | Windows x64 installer |
| --- | --- | --- |
| [Aonsoku 0.9.1](https://github.com/victoralvesf/aonsoku/releases/tag/v0.9.1), Navidrome client | Tauri | 13 MiB |
| [Aonsoku 0.10.2](https://github.com/victoralvesf/aonsoku/releases/tag/v0.10.2), after moving shell | Electron | 101 MiB |
| [Psysonic 1.57.0](https://github.com/Psychotoxical/psysonic/releases/tag/app-v1.57.0), Navidrome client | Tauri | 37 MiB |
| [Readest 0.12.26](https://github.com/readest/readest/releases/tag/v0.12.26), ebook reader | Tauri | 60 MiB |
| [Feishin 1.17.0](https://github.com/jeffvli/feishin/releases/tag/v1.17.0), Navidrome client | Electron | 178 MiB |

- Aonsoku is the closest to a like-for-like comparison, though other changes landed between those versions.
- The baseline: [Electron 45.8.2 for Windows x64](https://github.com/electron/electron/releases/tag/v45.8.2) is a 151 MiB zip before any app code. A Tauri hello-world program is [2.9 MB](https://github.com/tauri-apps/benchmark_results/blob/HEAD/tauri-recent-windows.json).
- Tauri stays small by relying on WebView2. If a PC lacks it, the installer [downloads it](https://v2.tauri.app/distribute/windows-installer/); bundling the offline installer adds about 127 MB.

### Memory and start-up: mostly unmeasured

Tauri publishes [automated benchmarks](https://github.com/tauri-apps/benchmark_results) of hello-world apps on GitHub's machines. "Load time" runs from launch until the page reports it has loaded.

| | Load time | Peak memory | Date |
| --- | --- | --- | --- |
| Tauri, Windows | 0.39 s | Not recorded | 23 December 2026 |
| Tauri, Linux | 0.70 s | 281 MB | 23 December 2026 |
| Electron, Linux | 0.48 s | 476 MB | **24 September 2023** |

These don't settle the Windows question:

- There is no Electron figure for Windows and no Tauri memory figure for Windows.
- The Electron numbers are three years old and come from a different engine on Linux.
- They come from Tauri, so they aren't neutral, although on load time they favour Electron.

Microsoft confirms WebView2 [uses several processes that add memory and start-up overhead](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/performance). It adds that start-up improves when Edge is already running at the same version. Treat "Tauri uses far less memory" as a marketing claim on Windows until measured: both run a full Chromium-family engine.

## How much native code Soundfold would own

| Job | Tauri | Electron |
| --- | --- | --- |
| Start the app, load plugins | A short Rust file | A short TypeScript file |
| Windows, tray, close-to-tray | JavaScript | TypeScript |
| Bridge between page and system | Built-in commands and permission files | A preload script you write and must keep narrow |
| API calls past CORS | Plugin, from JavaScript | TypeScript |
| Proper media controls | **Rust** | None expected |
| Encrypted credentials | **Rust**, or a community plugin | TypeScript |
| Audio proxy, if needed | **Rust** | TypeScript |
| Downloads | Plugins, perhaps **some Rust** | TypeScript |
| Updates | Plugin and configuration | Package and configuration |

- **Tauri's minimum** is tens of lines of Rust, mostly plugin registration. Correct media controls and credential storage would likely bring it to a few hundred lines (**my estimate**, not measured).
- **The issue is less volume than review.** Coding agents can write that Rust, but it sits in the two places where mistakes hurt most, playback and credentials, and the owner couldn't readily check it.
- **Tooling:** Tauri needs [Rust and Microsoft's C++ Build Tools](https://v2.tauri.app/start/prerequisites/) on developer machines and in CI. Electron needs Node only, unless native add-ons come in.
- **Electron's security is more in your hands.** Its page is more tightly linked to a powerful Node process, so the [security checklist](https://www.electronjs.org/docs/latest/tutorial/security) matters. Tauri [grants the page system access through explicit permissions](https://v2.tauri.app/security/capabilities/).

What others chose:

- **Aonsoku** [moved from Tauri to Electron](https://github.com/victoralvesf/aonsoku/pull/254) in December 2025. The pull request gives no reason; its owner later confirmed that [Linux text-rendering fixes were no longer needed](https://github.com/victoralvesf/aonsoku/pull/248).
- **OpenCode** [moved from Tauri to Electron](https://dev.to/brendonovich/moving-opencode-desktop-to-electron-4hip), citing WebKit's speed and inconsistencies on macOS and Linux, and a codebase that was all TypeScript. In December 2026 it [left Electron too](https://github.com/anomalyco/opencode/releases/tag/v2.6.0) for a native Rust interface, claiming lower memory use. That rewrite isn't comparable to reusing a web app.
- **Psysonic** shows a full Navidrome client works well on Tauri, with [about 7.5 MB of Rust](https://github.com/Psychotoxical/psysonic) in the repository.

## Room for macOS and Linux

- **Electron** uses the same Chromium everywhere, so formats and layout stay the same.
- **Tauri** uses Apple's WebKit on macOS and WebKitGTK on Linux: two more engines to test for audio and layout. Linux is the weak spot, as Readest, Aonsoku and OpenCode all describe above. Tauri 3's bundled Chromium is aimed at this, subject to the codec gap.
- **macOS** needs Apple's paid developer programme, signing and notarisation with either. Electron's updater [won't work on macOS unsigned](https://www.electronjs.org/docs/latest/tutorial/code-signing).
- **Media controls:** `souvlaki` covers macOS and Linux as well as Windows. Electron relies on Chromium's own support.

## What a prototype would have to settle

Build the same small page in both shells, then package and install it on Windows 11.

1. **Identity.** What name and icon appear in the media panel and the volume mixer? Does muting Teams mute the Tauri build? In Tauri, can Rust-driven controls replace WebView2's entry without a browser flag?
2. **Formats.** Do MP3, FLAC, Opus and a long, chaptered M4B play and seek in WebView2, from both servers and from disk?
3. **Gapless and ReplayGain** through Web Audio against both servers, including Audiobookshelf's CORS behaviour with `Authorization`.
4. **Hours hidden in the tray.** Do track changes, progress sync and the sleep timer stay on time, including after a long pause?
5. **Memory and cold start** of the installed builds on the owner's PC, counting every child process, with Edge both open and closed.
6. **An update** from one GitHub release to the next, unsigned, noting each warning.

Items 1 and 5 are the most likely to change the recommendation.
