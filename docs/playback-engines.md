# Playback engines

What plays the audio on each client, and what it must get right. What plays next, and from where, is in [Listening](listening.md).

## Original or converted audio

Always play the original file. Ask the server to convert only what the device can't play, such as ALAC, WMA or AIFF in most browsers. Converted music may have gaps between Tracks. There is no lower-quality setting for cellular.

- **Navidrome.** Ask for originals with `format=raw`. Otherwise the server's own settings for that player can convert them.
- **Audiobookshelf.** Always send the types the device can play, because it converts everything when that list is missing. It gives every M4A the same type, ALAC included, so check the codec too.

## ReplayGain on every client

Use the album value while the Queue plays an album in order, and the Track value otherwise. A setting can force either one or turn ReplayGain off. Never boost a Track so far that it distorts, and play Tracks without values unchanged.

## Browser and Windows playback

Browser and Windows use the same React DOM player and web playback engine. Electron supplies Windows integration, including the app identity shown in the system media controls and volume mixer. [Electron decision](adr/0006-electron-and-shared-web-playback.md)

- **Music.** Use Media Source Extensions (MSE) for gapless FLAC on supported desktop playback paths. When the MSE path is unavailable, use two preloaded audio elements and allow audible gaps. MP3 transitions are best effort across browsers and Windows. [Gapless playback prototype](https://github.com/Jcanotorr06/soundfold/issues/24#issuecomment-8047873708)
- **Android browsers.** Playback through Track joins with the screen locked is best effort in v1. Chrome and Firefox continued on the supported paths tested on the Pixel 9, including with ReplayGain enabled. [Locked-screen listening results](https://github.com/Jcanotorr06/soundfold/issues/36#issuecomment-8056338211)
- **ReplayGain.** Apply the gain for the Track actually playing. Check that a pause and resume, seek, or buffering stall near a Track boundary keeps the gain correct on both sides of the join. [Pause and resume result](https://github.com/Jcanotorr06/soundfold/issues/24#issuecomment-8047594183)
- **Books and Episodes.** Use HTML media playback for spoken audio. On verified desktop playback paths, Book chapter jumps and resume must land within one second of the requested audio. Verify the decoded audio against a reference, including a long variable-bitrate MP3, because the reported playback time can match while the audio is off. Keep the Book playable and show when seeking is limited on an affected path. [Book seek measurements](https://github.com/Jcanotorr06/soundfold/issues/24#issuecomment-8047594183)

## Android playback

Android phone, Android Auto and Android TV use `react-native-audio-browser` with a thin patch. The app reaches it only through Soundfold's own playback interface. [Android playback decision](adr/0008-android-playback-on-a-patched-library.md)

- **Kotlin.** Our native module does three things: ReplayGain, playing a multi-file Book as one, and [extra car buttons](android-auto.md#playing). Everything else is TypeScript on the library's existing controls.
- **Speed.** The library keeps one speed for everything and restores it after a restart, so set the speed whenever the Medium changes.
- **Skip lengths.** Handle remote jumps in TypeScript. Otherwise headset, lock screen and car buttons use Media3's own lengths.
- **Interruptions.** When another app speaks, as navigation does, music gets quieter, while Books and Episodes pause and then carry on. Unplugging headphones pauses everything.
- **Lock screen and notification.** They show [the same buttons as the car](android-auto.md#playing), as far as Android allows.
- **Headset play after the app was killed.** On the Pixel 9, an ADB media Play command restarted Soundfold after its process stopped. TypeScript looked up a newer test Place and loaded the Book at 35 seconds. The saved session was at 2.3 seconds, and the first captured audio was from the second file. [Playback proof](testing.md#android-playback-proof)
- **Versions.** Use the latest stable library and Media3, never a pre-release, and pin exact versions. The library is pinned in the Android app manifest and Media3 in the native build plugin. pnpm fails an install if the playback patch no longer applies. Each update gets its own PR, which repeats the prototype's gapless, ReplayGain, Book and car checks on a real phone.
- **Gapless.** On the Pixel 9 with Media3 1.11.2, FLAC joined continuously within measurement precision. The two measured joins had 10.9 and 11.6 ms of quiet for MP3, 1.0 and 8.2 ms for Opus, and 10.5 and 16.3 ms for AAC. The 1.12 release candidate removed these gaps in the prototype. `0.1.0` doesn't wait for stable 1.12; if it ships without it, the changelog mentions the gaps. Gapless MP3, Opus and AAC must work by `1.0.0`. [Playback proof](testing.md#android-playback-proof) · [Prototype measurements](https://github.com/Jcanotorr06/soundfold/tree/prototype/android-playback/prototypes/android-playback)
