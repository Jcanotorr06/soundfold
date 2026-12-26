# Playback engines

What plays the audio on each client, and what it must get right. What plays next, and from where, is in [Listening](listening.md).

## Original or converted audio

Always play the original file. Ask the server to convert only what the device can't play, such as ALAC, WMA or AIFF in most browsers. Converted music may have gaps between Tracks. There is no lower-quality setting for cellular.

- **Navidrome.** Ask for originals with `format=raw`. Otherwise the server's own settings for that player can convert them. Ask `getTranscodeDecision` whether the device can play a file, because AAC and ALAC files have the same type. Ask for FLAC when it must convert and the device can play that, since it loses nothing and has no gaps. Otherwise ask for MP3.
- **Audiobookshelf.** Always send the types the device can play, because it converts everything when that list is missing. It gives every M4A the same type, ALAC included, so check the codec too.

## ReplayGain on every client

Use the album value while the Queue plays an album in order, and the Track value otherwise. A setting can force either one or turn ReplayGain off. Never boost a Track so far that it distorts, and play Tracks without values unchanged.

## Browser and Windows playback

Browser and Windows use the same React DOM player and web playback engine. Electron supplies Windows integration, including the app identity shown in the system media controls and volume mixer. [Electron decision](adr/0006-electron-and-shared-web-playback.md)

- **Music.** Use Media Source Extensions (MSE) for gapless FLAC on supported desktop playback paths. The engine repackages the original FLAC as fragmented MP4 while it arrives, without decoding it, and puts Tracks that follow each other in one buffer. When the MSE path is unavailable, and for every other type, use two preloaded audio elements and allow audible gaps. MP3 transitions are best effort across browsers and Windows. [Gapless playback prototype](https://github.com/Jcanotorr06/soundfold/issues/24#issuecomment-8047873708)
- **Gaps.** With the [measuring tool](testing.md#audio-output), Chromium 161, Edge 159 and Firefox 162 joined FLAC with no quiet and no shift in the wave, and so did ALAC that Navidrome converted. The other joins had 3 to 6 ms of quiet for MP3 and AAC and 10 to 12 ms for Opus in Chromium and Edge, and 14 to 55 ms in Firefox. Safari's MSE path is untested, because Playwright's WebKit for Windows has no MSE.
- **Sample rates.** Chromium and Edge also join FLAC with different sample rates. In Firefox, such a Track gets the other audio element, with a gap of 10 to 20 ms. In one buffer, Firefox counts all that it has played again at the new rate and stays silent until the time is right: 1.6 seconds after 3 seconds of music, so minutes after a long Track.
- **Android browsers.** Playback through Track joins with the screen locked is best effort in v1. Chrome and Firefox continued on the supported paths tested on the Pixel 9, including with ReplayGain enabled. [Locked-screen listening results](https://github.com/Jcanotorr06/soundfold/issues/36#issuecomment-8056338211)
- **ReplayGain.** Apply the gain for the Track actually playing. Check that a pause and resume, seek, or buffering stall near a Track boundary keeps the gain correct on both sides of the join. A browser can't tie a gain to a place in the audio, so the engine plans the gain again a few times a second. Firefox's playback time can be up to 60 ms old, but is never ahead of what is heard. So the engine goes by the most advanced time of the last second. It uses the lower of the two gains for 20 ms on each side of a join. When measured, no Track was more than 0.02 dB louder than its own gain, and the louder one was too quiet for at most 33 ms at a join. [Pause and resume result](https://github.com/Jcanotorr06/soundfold/issues/24#issuecomment-8047594183)
- **Pausing and starting in Firefox.** After a pause, Firefox plays the FLAC frame it stopped in from its start, so the sound is up to a frame late, about 93 ms at 44.1 kHz. About 3 in 100 first starts did the same. Seek to the same place when pausing, and before the first start, which puts it right.
- **Opening the sound output.** The engine closes the output half a second after playback stops, because an open one can keep a computer awake. Wait until it is open again before playing. Firefox otherwise drops the first 10 to 200 ms.
- **Hidden tabs.** Browsers slow down the timers of a hidden, silent tab, in Chrome to once a minute. There, the [time limits for a lost connection](failures-and-diagnostics.md) can end up to a minute late. This is untested.
- **Books and Episodes.** Use HTML media playback for spoken audio. On verified desktop playback paths, Book chapter jumps and resume must land within one second of the requested audio. Verify the decoded audio against a reference, including a long variable-bitrate MP3, because the reported playback time can match while the audio is off. Keep the Book playable and show when seeking is limited on an affected path. [Book seek measurements](https://github.com/Jcanotorr06/soundfold/issues/24#issuecomment-8047594183) An audio element that seeks by itself doesn't meet this yet. In the fixture's long MP3, it landed up to 1.6 seconds early in Chromium and Edge and up to 1.5 seconds early in Firefox.
- **Media keys.** Media keys, headset buttons and the browser's own controls all arrive through the [Media Session API](https://developer.mozilla.org/en-US/docs/Web/API/Media_Session_API). In Chromium, Edge and Firefox on Windows, the system's media controls showed the Track, and play, pause, next, previous and seeking worked from there.

## Android playback

Android phone, Android Auto and Android TV use `react-native-audio-browser` with a thin patch. The app reaches it only through Soundfold's own playback interface. [Android playback decision](adr/0008-android-playback-on-a-patched-library.md)

- **Kotlin.** Our native module does three things: ReplayGain, playing a multi-file Book as one, and [extra car buttons](android-auto.md#playing). Everything else is TypeScript on the library's existing controls.
- **Originals.** Android plays FLAC, MP3, AAC, Opus, Vorbis and WAV as they are, and the server converts the rest. On an emulator with Android 17, FLAC and WAV up to 24 bits and 96 kHz played with the right gain.
- **Conversions.** The player drops the last 40 to 75 ms of a Track that Navidrome converts to FLAC, although the browser plays all of it. There is no quiet at the join, but the wave jumps. A conversion can start partway.
- **Speed.** The library keeps one speed for everything and restores it after a restart, so set the speed whenever the Medium changes.
- **Skip lengths.** Handle remote jumps in TypeScript. Otherwise headset, lock screen and car buttons use Media3's own lengths.
- **Interruptions.** When another app speaks, as navigation does, music gets quieter, while Books and Episodes pause and then carry on. Unplugging headphones pauses everything. Swiping the app away doesn't stop it.
- **Lock screen and notification.** They show [the same buttons as the car](android-auto.md#playing), as far as Android allows.
- **Headset play after the app was killed.** On the Pixel 9, an ADB media Play command restarted Soundfold after its process stopped. TypeScript looked up a newer test Place and loaded the Book at 35 seconds. The saved session was at 2.3 seconds, and the first captured audio was from the second file. The [measuring tool](testing.md#android-player) repeats this for music.
- **Versions.** Use the latest stable library and Media3, never a pre-release, and pin exact versions. The library is pinned in the Android app manifest and Media3 in the native build plugin. pnpm fails an install if the playback patch no longer applies. Each update gets its own PR, which repeats the prototype's gapless, ReplayGain, Book and car checks on a real phone.
- **Gapless.** On the Pixel 9 with Media3 1.11.2, FLAC joined continuously within measurement precision. The two measured joins had 10.9 and 11.6 ms of quiet for MP3, 1.0 and 8.2 ms for Opus, and 10.5 and 16.3 ms for AAC. The 1.12 release candidate removed these gaps in the prototype. `0.1.0` doesn't wait for stable 1.12; if it ships without it, the changelog mentions the gaps. Gapless MP3, Opus and AAC must work by `1.0.0`. [Measuring tool](testing.md#android-player) · [Prototype measurements](https://github.com/Jcanotorr06/soundfold/tree/prototype/android-playback/prototypes/android-playback)
