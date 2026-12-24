# Android playback engines for Expo

Research for [issue 6](https://github.com/Jcanotorr06/soundfold/issues/6). Checked 23 December 2026. The choice itself belongs to [issue 12](https://github.com/Jcanotorr06/soundfold/issues/12).

This is a reading of docs, source code and release notes. Nothing was built or run on a device. Where a claim comes from reading source, the link goes to the exact version read.

## Summary

- **No library does everything Soundfold needs.** None of the ones checked applies ReplayGain, and none presents a multi-file Book as one continuous timeline.
- **`expo-audio` cannot do Android Auto.** It has a media session but no browsable library, so it fails the second release stage.
- **`react-native-track-player` split in two.** The free v4 has no Android Auto library service and sits on the discontinued ExoPlayer 2. The new v5 (`@rntp/player`) does Android Auto, but its licence conflicts with an open-source app.
- **`react-native-audio-browser` is a strong candidate the ticket did not list.** It is MIT, built for Android Auto, supports search, and starts JavaScript by itself when the car connects. It lacks ReplayGain and arbitrary custom buttons. An existing Expo app runs a fork that added ReplayGain in about 230 lines.
- **A custom Expo module over Media3 can do all of it**, at the price of owning a few thousand lines of Kotlin, including the parts that are hardest to test.
- **Sideloading and Android Auto do work together**, but only after the listener turns on Android Auto's hidden developer mode and its "Unknown sources" option.

The evidence favours starting from `react-native-audio-browser` behind Soundfold's own TypeScript interface, with a custom Media3 module as the fallback. Its main risk is that nearly all of its code comes from one person.

## Background: the Android pieces

- **Media3** is Google's media library. **ExoPlayer** is the player inside it. Every current option here wraps ExoPlayer, so gapless, formats and speed are mostly the same everywhere. The differences are in what each wrapper exposes.
- A **service** is a part of an Android app that can run with no screen. Playback has to live in one to survive the app being closed.
- A **`MediaSession`** publishes what is playing and accepts commands. The notification, lock screen, headset buttons and car all talk to it.
- A **`MediaLibraryService`** is a session plus a browsable tree of items. This is what Android Auto needs. Android Auto draws the screens itself; the app only supplies data ([Media3 guide](https://developer.android.com/media/media3/session/serve-content)).
- **"The React side isn't running"** has two levels. The activity (the screen) may be closed while JavaScript still runs, or the whole process may be dead. From a dead process, Android starts the service, and the service must either answer natively or start JavaScript with no UI.

## Comparison

Versions read: `@rntp/player` 5.14.0, `react-native-track-player` 4.1.2, `expo-audio` 59.0.4 (stable is 58.0.12), `react-native-audio-browser` 1.1.0, `react-native-nitro-player` 1.11.1, Media3 1.11.2.

| | RNTP v5 (`@rntp/player`) | RNTP v4 | `expo-audio` | `react-native-audio-browser` | `react-native-nitro-player` | Custom module on Media3 |
| --- | --- | --- | --- | --- | --- | --- |
| Gapless | From ExoPlayer; vendor says "gapless-like" | From ExoPlayer 2 | Yes, via `AudioPlaylist` | From ExoPlayer | From ExoPlayer | Yes |
| ReplayGain | No | No | No | No (exists in a fork) | No | Possible; we write it |
| Pitch-corrected speed | Yes | Not checked | Yes, capped at 2× | Yes | Yes | Yes |
| Book as one timeline | No, one item per file | No | No | No, one item per file | No | Yes, `ConcatenatingMediaSource2` |
| Local files | Yes | Yes | Yes | Yes | Yes, with its own downloader | Yes |
| Auth headers | Per item | Per item | Per source | Per request, from JavaScript | Per track | Yes |
| Notification, lock screen, headset | Yes | Yes | Yes, once enabled per player | Yes | Yes | Yes |
| Resume after process death | Not found in source | Not checked | Not found in source | Yes | Yes | Yes; we write it |
| Android Auto tree | Yes, up to 4 levels, published whole | No | **No** | Yes, loaded on demand | Yes, loaded on demand | Yes |
| Car with a dead process | Yes, native, from saved tree | No | No | Yes, starts JavaScript | Yes, starts JavaScript | Yes; we choose how |
| Car search | Not found in source | No | No | Yes | Yes | Yes |
| Custom car buttons | No, fixed set | No | No | Fixed set plus favourite | Yes, any icon | Yes |
| Android TV | Not documented | Not documented | Listed by Expo | Not documented | Not documented | Media3 supports it |
| React Native 0.89 / SDK 59 beta | Not verified | Not verified | Yes | **Build currently broken** (Nitro) | **Build currently broken** (Nitro) | Yes |
| Licence | Non-commercial or paid | Apache-2.0 | MIT | MIT | MIT | Ours; Media3 is Apache-2.0 |
| Kotlin we own | None | None | None | Small fork or upstream patches | Small fork or upstream patches | All of it |

## What Media3 gives every option

- **Version.** Latest stable is 1.11.2, with 1.12.0-rc02 published on 21 December 2026 ([releases](https://github.com/androidx/media/releases)).
- **Gapless.** Transitions between playlist items are seamless and items may differ in format ([playlists guide](https://developer.android.com/media/media3/exoplayer/playlists)). Fixes still arrive: 1.11.0 corrected MP3 encoder delay and padding, and the 1.12 notes fix AAC files made by tools such as FFmpeg that played extra padding ([1.12.0-rc02 notes](https://github.com/androidx/media/blob/1.12.0-rc02/RELEASENOTES.md)). The Media3 version a wrapper uses therefore matters.
- **Speed.** Setting only the speed "time-stretches" audio and leaves pitch alone ([`PlaybackParameters`](https://developer.android.com/reference/androidx/media3/common/PlaybackParameters)). No upper limit is documented there.
- **Containers.** MP4/M4A, MP3, Ogg (Vorbis, Opus, FLAC), WAV, FLAC, ADTS AAC, Matroska and WebM ([supported formats](https://developer.android.com/media/media3/exoplayer/supported-formats)). Some MP3 and raw AAC streams seek only approximately, and only if a constant-bitrate flag is on.
- **Codecs** come from the phone, not from ExoPlayer ([same page](https://developer.android.com/media/media3/exoplayer/supported-formats)). Android phones and tablets include AAC, MP3, Vorbis, FLAC and Opus, while other devices may vary; ALAC is not in the platform's table ([platform formats](https://developer.android.com/media/platform/supported-formats)). ALAC needs the FFmpeg extension, which must be built by hand. For Tracks in unsupported formats, asking the server to transcode is the alternative.
- **Chapters.** Since 1.11.0, Media3 reads chapters embedded in MP4, M4A and M4B files ([release notes](https://github.com/androidx/media/blob/1.11.2/RELEASENOTES.md)).
- **Audio focus** (pausing for calls, ducking for navigation) and pausing on headphone unplug are built into ExoPlayer. RNTP v5, `react-native-audio-browser` and `react-native-nitro-player` use them; `expo-audio` manages focus itself.

### ReplayGain

Media3 does not apply ReplayGain. Version 1.9.1 began *reading* ReplayGain from LAME MP3 headers, and nothing more ([release notes](https://github.com/androidx/media/blob/1.11.2/RELEASENOTES.md)).

There are two ways to apply it:

1. **Set the player volume per Track.** This needs no Kotlin, but volume only goes from 0 to 1 ([`Player.setVolume`](https://github.com/androidx/media/blob/1.11.2/libraries/common/src/main/java/androidx/media3/common/Player.java)). It can make loud Tracks quieter, not quiet ones louder. Driven from JavaScript, the change also lands slightly after a gapless transition.
2. **Add an audio processor**, a small Kotlin class that multiplies samples. It can boost. Since 1.11.0 a processor is told which playlist item it is processing, which allows a switch at the exact boundary ([issue 418](https://github.com/androidx/media/issues/418)).

Two caveats on the second route. Boosting can clip, so it needs a limit based on the Track's peak. Processors work on decoded audio, so they should not be combined with audio offload, the battery-saving mode that leaves decoding to dedicated hardware.

### A Book made of many files

There are again two ways:

1. **One playlist item per file.** Every library works this way. TypeScript converts "3h 12m into the Book" into "file 7, 4m 05s". That is simple in the app, but the lock screen and car show the file's progress, not the Book's. Jumping back 30 seconds across a file boundary also needs handling.
2. **`ConcatenatingMediaSource2`**, which merges files into a single timeline ([source](https://github.com/androidx/media/blob/1.11.2/libraries/exoplayer/src/main/java/androidx/media3/exoplayer/source/ConcatenatingMediaSource2.java)). Every surface then sees one continuous Book, and seeking just works. It needs a duration estimate per file up front for formats that don't report one at once ([builder docs](https://developer.android.com/reference/androidx/media3/exoplayer/source/ConcatenatingMediaSource2.Builder)). It is marked unstable API, and only Kotlin can reach it.

## The options in detail

### `react-native-track-player` v5 (`@rntp/player`)

- **Licence is the blocker.** It is free only for "a private individual solely for personal, non-professional purposes" or for education. The licence forbids sharing or sub-licensing the software without written permission ([licence](https://unpkg.com/@rntp/player@5.14.0/license.txt)). The vendor adds that a commercial licence is required once an app containing it is "distributed" or "used by end users" ([vendor reference](https://www.rntp.dev/llms-full.txt)), at €99 a month or €999 a year for one app ([pricing](https://rntp.dev/pricing)). The owner's private use looks allowed. Publishing Soundfold's APKs and source for others does not. This is a plain reading, not legal advice; the vendor could be asked.
- **Android Auto:** a Media3 library service. The browse tree is published whole from JavaScript, saved natively and shown even when JavaScript never starts; nesting stops at 4 levels ([docs](https://rntp.dev/docs/android-auto)). An option starts JavaScript in the background to refresh it.
- **Gaps:** the [service source](https://unpkg.com/@rntp/player@5.14.0/android/src/main/java/com/doublesymmetry/trackplayer/TrackPlayerPlaybackService.kt) overrides neither the search nor the playback-resumption callbacks. Buttons are limited to seven fixed commands ([source](https://unpkg.com/@rntp/player@5.14.0/src/interfaces/PlayerCommand.ts)).
- **Health:** 5.14.0 was published on 13 December 2026 ([npm](https://www.npmjs.com/package/@rntp/player)). It uses Media3 1.11.0 ([build file](https://unpkg.com/@rntp/player@5.14.0/android/build.gradle)), needs React Native 0.76+ and the New Architecture ([README](https://unpkg.com/@rntp/player@5.14.0/README.md)).

### `react-native-track-player` v4

Apache-2.0, last published 12 August 2025 ([npm](https://www.npmjs.com/package/react-native-track-player)). It depends on KotlinAudio 2.1.0 ([build file](https://unpkg.com/react-native-track-player@4.1.2/android/build.gradle)), which uses the pre-Media3 ExoPlayer 2.19.0 ([source](https://github.com/doublesymmetry/KotlinAudio/blob/v2.1.0/kotlin-audio/build.gradle)). No media browser service was found in its source, so it offers no Android Auto library. Its behaviour on New-Architecture-only React Native was not verified. The vendor's effort has moved to v5.

### `expo-audio`

- **Good at playback:** part of the Expo SDK, MIT, works in the browser too, and has an `AudioPlaylist` documented as gapless ([docs](https://docs.expo.dev/versions/v59.0.0/sdk/audio/)). It takes request headers and local files.
- **No Android Auto:** its service is a plain `MediaSessionService` ([source](https://unpkg.com/expo-audio@59.0.4/android/src/main/java/expo/modules/audio/service/AudioControlsService.kt)). There is no library tree, search or car support.
- **Speed is capped at 2×** on Android ([source](https://unpkg.com/expo-audio@59.0.4/android/src/main/java/expo/modules/audio/AudioPlaylist.kt)), which is low for Books and Episodes.
- **Background:** without lock-screen controls enabled for the player, audio stops after about 3 minutes ([docs](https://docs.expo.dev/versions/v59.0.0/sdk/audio/)).
- **Other limits:** from SDK 59 it requests audio focus only when `interruptionMode` is set ([changelog](https://unpkg.com/expo-audio@59.0.4/CHANGELOG.md)). It pins Media3 1.9.1 ([build file](https://unpkg.com/expo-audio@59.0.4/android/build.gradle)), before the 1.10 and 1.11 fixes.

It could still serve the browser, or a throwaway phone prototype.

### `react-native-audio-browser`

Made by former RNTP maintainers for the Radio Garden apps, MIT ([README](https://github.com/radio-garden/react-native-audio-browser)).

- **Android Auto is the design centre.** The app defines routes in TypeScript, and the library turns them into the car's tree and loads pages when opened ([guide](https://audiobrowser.dev/guide/android-auto)). The same tree would drive CarPlay, which keeps iOS possible.
- **Dead process:** when the car connects, the service starts JavaScript with no UI ([service](https://github.com/radio-garden/react-native-audio-browser/blob/v1.1.0/android/src/main/java/com/audiobrowser/Service.kt)). A request waits up to 10 seconds for the app's configuration. Setup must run at the top of `index.js`, not in a component.
- **Search:** car search box and "Hey Google, play…" both reach one JavaScript function ([guide](https://audiobrowser.dev/guide/search)).
- **Buttons:** previous, next, jump back, jump forward and favourite only ([source](https://github.com/radio-garden/react-native-audio-browser/blob/v1.1.0/src/features/player/options.ts)). There is no speed, bookmark or "next chapter" button.
- **Resumption:** it saves the Track, position and speed natively, and resumes from a headset or car after the app was killed ([guide](https://audiobrowser.dev/guide/remote-controls)).
- **Playback:** files and authenticated streams both work. JavaScript can compute headers per request. It exposes embedded chapters, a sleep timer and an unclamped speed ([playback guide](https://audiobrowser.dev/guide/playback)).
- **Web:** the same API runs in the browser, without the car features ([guide](https://audiobrowser.dev/guide/getting-started)).
- **Expo:** no config plugin ships in the package, so Soundfold would write a short one for two manifest entries. [MissingCore/Music](https://github.com/MissingCore/Music) is a live example: an Expo 58 app on React Native 0.88.2 using a fork of this library ([package.json](https://github.com/MissingCore/Music/blob/main/mobile/package.json)).
- **ReplayGain precedent:** that fork added it in [one commit](https://github.com/MissingCore/react-native-audio-browser/commit/8900e386b4c69c3c4068bc8f062e52ad5fb2196a) of about 230 hand-written lines. It changes gain on the track-change event, and its docs admit a possible short spike at the start of a Track ([docs](https://github.com/MissingCore/Music/blob/main/docs/replaygain.md)). The library fork is MIT, but the app is AGPL-3.0, so app code must not be copied without accepting that licence.
- **Risks:**
  - About 98% of commits are by one person ([contributors](https://github.com/radio-garden/react-native-audio-browser/graphs/contributors)). It had 27 stars and about 1,600 weekly downloads when checked.
  - 1.1.0 came out on 19 December 2026, and a breaking 2.0 pre-release two days later ([releases](https://github.com/radio-garden/react-native-audio-browser/releases)).
  - Any installed app can currently browse the library and control playback ([issue 198](https://github.com/radio-garden/react-native-audio-browser/issues/198)).
  - Seeking from the car into another queue item can be misread as a position ([issue 518](https://github.com/radio-garden/react-native-audio-browser/issues/518)), which matters for multi-file Books.
- **In its favour:** it ships about 36,000 lines of Android tests for 22,000 lines of code (counted in the npm package), and uses Media3 1.11.1.

### `react-native-nitro-player`

MIT, first published in late 2025, latest 1.11.1 from 30 November 2026 ([npm](https://www.npmjs.com/package/react-native-nitro-player)).

- **Strong on paper:** an on-demand car tree, search, resumption, JavaScript started on demand ([Android Auto guide](https://nitroplayer.riteshshukla.in/docs/guides/android-auto)), a built-in downloader, an Expo config plugin, and custom buttons using any Media3 icon, including bookmark and speed ([source](https://github.com/riteshshukla04/react-native-nitro-player/blob/main/react-native-nitro-player/src/types/NotificationButtons.ts)).
- **Weak spots:**
  - Everything is shaped around playlists held inside the library. Car items must be named `playlistId:trackId`, so Books and Episodes would have to pose as playlists.
  - It pins Media3 1.9.3.
  - Browsing runs through the older `MediaBrowserServiceCompat`, separate from its playback service ([source](https://github.com/riteshshukla04/react-native-nitro-player/blob/main/react-native-nitro-player/android/src/main/java/com/margelo/nitro/nitroplayer/media/MediaBrowserService.kt)).
  - One main author, and no Android tests in the published package.

### A custom Expo module over Media3

- **Can meet every requirement**, including the two no library meets: precise ReplayGain and a Book as one timeline. It also allows any car button and a native cache of the car tree that works before JavaScript starts.
- **Fits Expo:** local modules are a supported path and work with the New Architecture by default ([Expo docs](https://docs.expo.dev/guides/new-architecture/)). Modules API 2.0, with plainer Kotlin, is in public beta in SDK 59 and may still change ([announcement](https://expo.dev/changelog/sdk-59-beta)).
- **Starting point:** Google's Media3 session demo shows a library service with browsing, search and resumption in about 500 lines ([service](https://github.com/androidx/media/blob/1.11.2/demos/session_service/src/main/java/androidx/media3/demo/session/DemoPlaybackService.kt), [callbacks](https://github.com/androidx/media/blob/1.11.2/demos/session_service/src/main/java/androidx/media3/demo/session/DemoMediaLibrarySessionCallback.kt)).

How much Kotlin that means, from non-test lines in the published packages:

| Codebase | Lines |
| --- | --- |
| Media3 session demo (two files) | about 500 |
| `expo-audio` (includes recording, no car) | about 5,200 |
| `@rntp/player` | about 6,300 |
| `react-native-nitro-player` | about 10,500 |
| `react-native-audio-browser` (includes Cast, Sonos) | about 22,400 |

My estimate for Soundfold's scope is 2,000 to 4,000 lines. That is a judgement, not a measurement. The size matters less than the kind of code: threads, service lifetimes, and differences between phones and cars. Those bugs show up only on real devices, and the owner could not easily review the fixes.

### Ruled out

- **`react-native-audio-pro`:** archived and no longer maintained ([repo](https://github.com/evergrace-co/react-native-audio-pro)).
- **`react-native-audio-api`:** active and MIT, but a Web Audio engine for processing sound. No media library service was found in its Android source ([repo](https://github.com/software-mansion/react-native-audio-api)).
- **`react-native-video`:** has a media session but no library service in its v7 release candidate ([repo](https://github.com/TheWidlarzGroup/react-native-video)).
- **`@iternio/react-native-auto-play`:** draws app screens in the car with Car App Library templates ([repo](https://github.com/Iternio-Planning-AB/react-native-auto-play)). It is not a player, and "Unknown sources" does not cover Car App Library apps (see below).

## Expo SDK, New Architecture and Android TV

- **SDK 58** (React Native 0.88.2) is the current stable release. **SDK 59** (0.89.1) is in beta, with stable planned for early January ([announcement](https://expo.dev/changelog/sdk-59-beta)).
- Since SDK 55 the New Architecture cannot be turned off ([Expo docs](https://docs.expo.dev/guides/new-architecture/)). Every option except RNTP v4 targets it.
- **Nitro does not build on React Native 0.89.** An open issue from 18 December reports the failure in a blank SDK 59 app; SDK 58 builds ([issue 2104](https://github.com/margelo/nitro/issues/2104)). A fix is proposed ([PR 2105](https://github.com/margelo/nitro/pull/2105)). It affects `react-native-audio-browser` and `react-native-nitro-player`, and is likely short-lived.
- All options except `expo-audio` need a development build rather than Expo Go, as any native code outside Expo Go does.
- **Android TV** uses the `react-native-tvos` fork of React Native, which targets phone and TV from one project ([Expo guide](https://docs.expo.dev/guides/building-for-tv/)). It already has a 0.89 release ([releases](https://github.com/react-native-tvos/react-native-tvos/releases)).
- `expo-audio` is on Expo's list of TV-supported libraries. None of the other libraries documents TV support. Since they contain no UI and use standard Media3, they will probably work, but that is unproven.
- A TV app that keeps playing in the background must publish a media session, which Android shows as a Now Playing card ([Android TV docs](https://developer.android.com/training/tv/playback/now-playing)).

## What Android Auto requires of a sideloaded app

**In the app.** Declare a media browser service and an `automotive_app_desc.xml` containing `<uses name="media"/>` ([Android Auto guide](https://developer.android.com/training/cars/media/auto), [manifest guide](https://developer.android.com/training/cars/media/configure-manifest)). No Google approval is needed to run it. The service must cope with starting before any screen has opened, with no screen available, and with nobody signed in ([testing guide](https://developer.android.com/training/cars/testing)). It must not start playing by itself when the car connects ([playback guide](https://developer.android.com/training/cars/media/enable-playback)).

**On the listener's phone.** In a real car, an app must come from a trusted source, listed as Google Play and ONE store ([Android Auto platform page](https://developer.android.com/training/cars/platforms/android-auto)). The one exception is a developer option ([testing guide](https://developer.android.com/training/cars/testing)):

1. Open Android Auto's settings and tap *Version*, then tap *Version and permission info* 10 times.
2. Accept the developer-settings dialog.
3. In the overflow menu, open developer settings and allow unknown sources.

The exception covers media apps. It does **not** cover apps built with the Android for Cars App Library, so Soundfold should stay a plain media app and not draw its own car screens.

**An alternative without a public listing.** Google says Internal App Sharing or an internal test track counts as trusted and skips Play review ([testing guide](https://developer.android.com/training/cars/testing)). That would spare the owner the developer option.

**Developer verification is coming for all sideloading.** Google will block apps from unverified developers on certified Android devices, not only in cars:

- It began on 30 September 2026 in Brazil, Indonesia, Singapore and Thailand for participating stores, and expands globally in 2027 ([overview](https://developer.android.com/developer-verification)). No exact 2027 date is given.
- Google's pages differ on scope. The [FAQ](https://developer.android.com/developer-verification/guides/faq) says direct sideloads are not yet affected; the [limited distribution page](https://developer.android.com/developer-verification/guides/limited-distribution) reads as if any unregistered app is blocked in those four countries.
- The options are a verified account with a $25 fee and identity check, a free limited account capped at 50 devices, or leaving listeners to complete a one-time "advanced flow" with a 24-hour wait ([FAQ](https://developer.android.com/developer-verification/guides/faq)). Installing over ADB is exempt.
- Fifty devices suits the owner, not a public open-source release.

## Doubts a prototype would have to settle

1. **Cold start in the car.** From a force-stopped app, how long until `react-native-audio-browser` shows a usable tree on a mid-range phone? Google's quality bar is 10 seconds to load ([car quality](https://developer.android.com/docs/quality-guidelines/car-app-quality)), the same as the library's own timeout.
2. **ReplayGain at a gapless boundary.** Can a processor using the 1.11 item information switch gain exactly between two Tracks of the same format?
3. **Multi-file Books.** Is a per-file progress bar in the car and on the lock screen acceptable? If not, can `ConcatenatingMediaSource2` be added to `react-native-audio-browser` in a small patch?
4. **Custom buttons.** How large is the patch for speed, bookmark or chapter buttons, and would the maintainer accept it and ReplayGain upstream?
5. **Gapless on real Tracks**, both original files and Navidrome transcodes, streamed and downloaded.
6. **Parking.** Switching from music to a Book swaps the whole queue. Does the saved session that a headset or car resumes always match the Medium last played?
7. **Android TV.** Does the chosen engine build and play against `react-native-tvos`?
8. **"Unknown sources" on the owner's phone and car**, and whether it survives Android Auto updates. Google's docs don't say.
9. **SDK 59.** Has the Nitro fix been released by the time the scaffold is built?
