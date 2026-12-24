# Browser playback limits

Research for [issue 9](https://github.com/Jcanotorr06/soundfold/issues/9). Checked on 23 December 2026 against Chrome 159, Edge 159, Firefox 162 and Safari 27.3, the current releases in [MDN's compatibility data 8.1.14](https://unpkg.com/@mdn/browser-compat-data@8.1.14/data.json) ("BCD" below). Server behaviour is read from Navidrome v0.66.0 and Audiobookshelf v3.0.1.

How to read the claims:

- A linked claim comes from that source.
- **Inference** marks a conclusion drawn from the sources, not stated by one.
- **Unverified** marks something no primary source settled.
- Engine source is read from each project's main branch, which can run slightly ahead of the released browser.

## Summary

1. **Books and Episodes are easy.** A plain `<audio>` element streams long files in bounded memory, seeks with HTTP ranges, and changes speed with the pitch corrected, in all four browsers.
2. **Gapless music is possible but is the expensive part.** `<audio>` cannot promise it. The two routes that can are Media Source Extensions (MSE) and decoding into Web Audio. Both need Soundfold to fetch the audio itself.
3. **No single gapless route covers every browser and format as is.** Firefox does not accept MP3 or raw AAC in MSE outside Nightly, and no browser's MSE takes a `.flac` file directly. MSE therefore needs repackaging into MP4 in the page.
4. **ReplayGain needs CORS.** Lowering volume works on any stream. Raising it needs Web Audio, which outputs silence for cross-origin audio served without CORS headers.
5. **Deployment decides whether playback works at all.** Navidrome allows every origin. Audiobookshelf allows none by default, so the owner must add Soundfold's address to its `allowedOrigins`. An HTTPS Soundfold page cannot reliably reach plain-HTTP servers, and Chrome, Edge and Firefox now ask permission when a public page contacts the home network.
6. **Lossless originals are the easy case.** FLAC, MP3, AAC, Opus and Vorbis play in all four. ALAC plays only in Safari. WMA and AIFF need transcoding.

The evidence favours one `<audio>` element for Books and Episodes, and MSE for music with a two-element fallback. That choice belongs to the later playback ticket.

## Playback approaches compared

| | One `<audio>` | Two `<audio>` elements, swapped | MSE feeding one `<audio>` | Web Audio, whole file decoded | Web Audio, decoded as it streams |
|---|---|---|---|---|---|
| Gapless | No | Close, not guaranteed | Yes, with trimming | Yes, sample-accurate | Yes, sample-accurate |
| Memory | Small, browser-managed | Small, twice | Capped: about 12 to 30 MiB compressed | About 21 MB per minute of stereo | Small, if Soundfold manages it |
| Starts before download ends | Yes | Yes | Yes | No | Yes |
| Formats | Everything the browser plays | Same | Fewer, may need repackaging | Everything the browser plays | Whatever decoder is available |
| Pitch-corrected speed | Built in | Built in | Built in | Not built in | Not built in |
| ReplayGain above 0 dB | Needs Web Audio and CORS | Same | Needs Web Audio | Yes | Yes |
| Needs CORS | Only for Web Audio | Same | Always | Always | Always |
| Works over plain HTTP | Yes | Yes | Yes | Yes | Partly: WebCodecs and AudioWorklet need HTTPS |
| Lock-screen and media keys | Reliable | Reliable | Reliable | Differs per browser | Differs per browser |
| Effort | Low | Low to medium | High | Medium | Highest |
| Fits | Books, Episodes | Music fallback | Music | Short sounds only | Music, if MSE fails |

Sources for each cell are in the sections below.

## Gapless playback

### Why a gap exists

Two separate problems cause it.

- **Padding inside the file.** Lossy encoders add silence at both ends. In [Chrome's worked example](https://developer.chrome.com/blog/media-source-extensions-for-audio) LAME adds 576 samples at each end of each MP3. The exact amount is recorded in the file's metadata, so it can be trimmed.
- **Handover between files.** Even with perfect files, something must start track 2 at the exact sample track 1 ends. JavaScript events are not that precise.

Browsers already handle the first problem for normal playback: [Chromium](https://github.com/chromium/chromium/blob/main/media/filters/ffmpeg_demuxer.cc) applies the discard padding its demuxer reports, and [Firefox](https://github.com/mozilla-firefox/firefox/blob/main/dom/media/mp3/MP3Demuxer.cpp) reads encoder delay and padding from the MP3 header. Safari's trimming is **unverified**.

### `<audio>` elements

The [HTML media specification](https://html.spec.whatwg.org/multipage/media.html) defines no way to queue a second file for a sample-accurate start. The usual workaround preloads the next track in a second element and starts it near the end of the first. [Feishin](https://github.com/jeffvli/feishin/blob/development/src/renderer/features/player/audio-player/web-player.tsx), a Navidrome client, does this in its web player: it starts preparing the swap 2 seconds before the end.

The result depends on timers and on how fast `play()` takes effect, so the gap varies by device (**inference**). Its size needs measuring.

### Media Source Extensions

MSE lets the page feed bytes to one `<audio>` element, so consecutive tracks become one continuous stream. `appendWindowStart`, `appendWindowEnd` and `timestampOffset` trim the padding and place each track, as [Chrome's gapless guide](https://developer.chrome.com/blog/media-source-extensions-for-audio) shows with MP3. Soundfold must read the padding values from each file itself.

**Support.** Chrome, Edge, Firefox and Safari on desktop and Android have it (BCD, `api.MediaSource`). iPhone has only the `ManagedMediaSource` variant, from iOS 17.1 (BCD, `api.ManagedMediaSource`).

**Formats are the catch.** The [MSE registry](https://w3c.github.io/mse-byte-stream-format-registry/) lists WebM, MP4, MPEG-TS and raw MP3/AAC. It has no FLAC file or Ogg entry.

| Input to MSE | Chrome and Edge | Firefox 162 | Safari |
|---|---|---|---|
| Raw MP3 (`audio/mpeg`) | Yes | No, [Nightly only](https://github.com/mozilla-firefox/firefox/blob/main/modules/libpref/init/StaticPrefList.yaml) | Yes, per [Mozilla](https://bugzilla.mozilla.org/show_bug.cgi?id=1169485) |
| Raw AAC (`audio/aac`) | Yes | No, Nightly only (same file) | Unverified |
| AAC in MP4 | Yes | Yes | Yes |
| MP3 in MP4 | No | Unverified; [Mozilla](https://bugzilla.mozilla.org/show_bug.cgi?id=1169485) describes it as the existing workaround | Unverified |
| FLAC in MP4 | Yes | Unverified | Unverified |
| Opus in MP4 or WebM | Yes | Unverified | Unverified |
| `.flac` or `.ogg` file | No | No | No |

The Chrome and Edge column was run with `MediaSource.isTypeSupported()` in headless Edge 159 on Windows. Chrome shares the engine and its [parser list](https://github.com/chromium/chromium/blob/main/media/filters/stream_parser_factory.cc) agrees, but Chrome itself was not run. Firefox's AAC in MP4 entry follows its [accepted type list](https://github.com/mozilla-firefox/firefox/blob/main/dom/media/mediasource/MediaSource.cpp) and depends on the operating system's AAC decoder. Safari's is general knowledge, not checked here. The unverified cells need the same one-minute probe.

So FLAC, the likeliest format in a self-hosted library, must be repackaged from `.flac` into MP4 in the page. That moves bytes without re-encoding, so quality is untouched. [Mediabunny](https://github.com/Vanilagy/mediabunny) reads FLAC, MP3 and Ogg, writes MP4, and supports repackaging without transcoding.

Switching codec between tracks uses `SourceBuffer.changeType()`, supported in all four (BCD). Whether that switch is gapless is **unverified**.

**Memory.** Buffers hold compressed audio and are capped:

| Engine | Audio cap | 320 kbps MP3 | 900 kbps FLAC |
|---|---|---|---|
| [Chromium, normal device](https://github.com/chromium/chromium/blob/main/media/base/demuxer_memory_limit.h) | 12 MiB | About 5 min | Under 2 min |
| Chromium, constrained Android (same file) | 5, 2 or 1 MiB | About 2 min to 26 s | About 47 to 9 s |
| [Firefox](https://github.com/mozilla-firefox/firefox/blob/main/dom/media/mediasource/TrackBuffersManager.cpp) | 20 MiB | Nearly 9 min | About 3 min |
| [WebKit](https://github.com/WebKit/WebKit/blob/main/Source/WebCore/page/SettingsBase.cpp) | About 30 MiB, [10% of 304 MiB](https://github.com/WebKit/WebKit/blob/main/Source/WebCore/Modules/mediasource/SourceBuffer.cpp) | About 13 min | Under 5 min |

Durations are arithmetic from the cap. A full FLAC track often will not fit, so Soundfold must append in pieces and handle the `QuotaExceededError` that the [MSE specification](https://w3c.github.io/media-source/) raises when the buffer is full.

### Web Audio

`AudioBufferSourceNode` starts sound at an exact time on the audio clock, with sub-sample precision ([specification](https://webaudio.github.io/web-audio-api/)), so joins are exact.

The simple form, `decodeAudioData()`, [needs the complete file](https://developer.mozilla.org/en-US/docs/Web/API/BaseAudioContext/decodeAudioData) and expands it to [32-bit samples](https://webaudio.github.io/web-audio-api/#AudioBuffer). At 44.1 kHz stereo that is 352,800 bytes per second:

| Length | Decoded size |
|---|---|
| 4-minute Track | About 85 MB |
| 60-minute mix | About 1.3 GB |
| 10-hour Book | About 12.7 GB |

MDN describes these buffers as meant for [snippets under 45 seconds](https://developer.mozilla.org/en-US/docs/Web/API/AudioBuffer).

The better form decodes a few seconds at a time as bytes arrive. Browsers' own decoder API for this, WebCodecs `AudioDecoder`, is in Chrome 94, Edge 94, Firefox 130 and Safari 26, but not Firefox for Android (BCD), and it [requires HTTPS](https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Secure_Contexts/features_restricted_to_secure_contexts). Without it a WebAssembly decoder is needed.

## ReplayGain and speed

### ReplayGain

No browser API for ReplayGain was found, so Soundfold applies it. Navidrome returns [track and album gain](https://github.com/navidrome/navidrome/blob/v0.66.0/server/subsonic/helpers.go) with each Track.

- **Turning a Track down** works by setting `audio.volume`. The property is limited to [0.0 to 1.0](https://html.spec.whatwg.org/multipage/media.html). On iPhone it is fixed at 1 (BCD, `HTMLMediaElement.volume`).
- **Turning a Track up** needs a Web Audio `GainNode`, plus peak data to avoid distortion.
- A cheaper alternative keeps everything at or below full volume by applying a fixed negative offset, at the cost of overall loudness (**inference**).

With MSE, two Tracks share one element, so the gain must change exactly at the join. That is scheduled on the Web Audio clock (**inference**, worth prototyping).

### Cross-origin audio and Web Audio

A plain `<audio>` element plays cross-origin files without any CORS setup. Connecting it to Web Audio changes that: the node ["MUST output silence"](https://webaudio.github.io/web-audio-api/#MediaElementAudioSourceOptions-security) if the audio was not loaded with CORS approval. Chromium [logs "outputs zeroes due to CORS access restrictions"](https://github.com/chromium/chromium/blob/main/third_party/blink/renderer/modules/webaudio/media_element_audio_source_handler.cc).

It fails silently: the player looks as if it is playing. To avoid it, set [`crossorigin="anonymous"`](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Attributes/crossorigin) before setting the source, and the server must send matching headers. If it does not, the load then fails outright, which is easier to detect.

### Speed

`playbackRate` with pitch correction is built in. The [specification](https://html.spec.whatwg.org/multipage/media.html) makes correction the default, and `preservesPitch` is supported from Chrome and Edge 86, Firefox 101 and Safari 17.2 (BCD).

- Chrome accepts [0.0625 to 16](https://github.com/chromium/chromium/blob/main/third_party/blink/renderer/core/html/media/html_media_element.h). Firefox [clamps to the same range](https://github.com/mozilla-firefox/firefox/blob/main/dom/media/mediaelement/HTMLMediaElement.cpp).
- Firefox mutes at extremes. [MDN](https://developer.mozilla.org/en-US/docs/Web/API/HTMLMediaElement/playbackRate) says outside 0.25 to 4; the current [source preference](https://github.com/mozilla-firefox/firefox/blob/main/modules/libpref/init/StaticPrefList.yaml) sets the threshold at 8. Normal Book speeds, 0.5 to 3, are safe either way.
- Quality differs per engine and must be judged by ear.

Raw Web Audio has no equivalent: raising a buffer's `playbackRate` raises the pitch. It would need a library such as Signalsmith Stretch or SoundTouchJS. This is a strong reason to keep Books and Episodes on `<audio>`.

## Long Books

**Memory is not a problem on `<audio>`.** Chromium streams by byte range and targets about [10 seconds ahead, between 2 and 50 MB](https://github.com/chromium/chromium/blob/main/third_party/blink/renderer/platform/media/multi_buffer_data_source.cc). Firefox uses a [disk-backed cache of up to 500 MB](https://github.com/mozilla-firefox/firefox/blob/main/modules/libpref/init/StaticPrefList.yaml). Safari's figure is **unverified**. Never pass a Book through `decodeAudioData()`.

**Seeking needs range support.** Audiobookshelf serves originals through [`sendFile`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/controllers/SessionController.js), which handles ranges.

**MP3 Books may seek imprecisely in Chrome and Edge.** Chromium deliberately enables ["fast, but inaccurate seeks for MP3"](https://github.com/chromium/chromium/blob/main/media/filters/ffmpeg_glue.cc). A chapter or bookmark in a long variable-bitrate MP3 could land off target. The size of the error is **unverified**. M4B files carry an index of sample positions, so they should not be affected (**inference**).

**Multi-file Books.** Soundfold needs one timeline over many files: convert a Book position to a file and an offset, and preload the next file in a second element. Audiobookshelf already returns a [`startOffset` per file](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/models/Book.js). A small gap at a file boundary matters far less in speech than in music.

**Transcoded Books arrive as HLS.** When a file cannot be played directly, Audiobookshelf produces [6-second MPEG-TS segments](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/objects/Stream.js). [hls.js](https://github.com/video-dev/hls.js) plays that through MSE.

## Media Session, autoplay and background playback

### Media Session

This is the API behind lock-screen controls, media keys and the Windows media overlay. Chrome, Edge, Firefox and Safari all support metadata, action handlers and position (BCD, `api.MediaSession`).

It is dependable when an `<audio>` element makes the sound, including with MSE. When only Web Audio makes sound, browsers disagree, according to a [September 2026 W3C issue](https://github.com/w3c/mediasession/issues/378) by a Firefox engineer:

| Browser | Web Audio without a media element |
|---|---|
| Chrome, Edge | Works while audible and `playbackState` is not `"none"`; dropped after about 2 seconds of silence |
| Safari | Needs `navigator.audioSession.type = "playback"`; bypasses the page's play and pause handlers |
| Firefox | Not in 162; [fixed for Firefox 163](https://bugzilla.mozilla.org/show_bug.cgi?id=2067534) |

The common workaround is a silent looping `<audio>` element, which [gapless.js](https://github.com/RelistenNet/gapless.js/blob/master/src/Queue.ts) uses.

Sources conflict on Firefox for Android: BCD says it exposes the API without any media controls, but Firefox's own source has a [media notification service](https://github.com/mozilla-firefox/firefox/blob/main/mobile/android/fenix/app/src/main/java/org/mozilla/fenix/media/MediaSessionService.kt). Test on a phone.

### Autoplay

Sound needs a user action first, in every browser ([MDN](https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Autoplay)).

- Chrome allows it after any interaction with the site, for sites the user often plays media on (desktop), or [once installed as an app](https://developer.chrome.com/blog/autoplay).
- An `AudioContext` created before interaction starts suspended and needs `resume()` (same page).
- Safari [blocks by default on most sites](https://webkit.org/blog/7734/auto-play-policy-changes-for-macos/), with a per-site user setting.

For Soundfold: resuming a Parked Book on page load needs a click. Moving to the next Track or Episode in a session the listener started should be fine (**inference**). Always handle a rejected `play()` promise.

### Background tabs

Playing audio protects the page. Chrome [does not throttle timers](https://developer.chrome.com/blog/timer-throttling-in-chrome-88) while the page has made sound in the last 30 seconds. After that, timers run once per second, then once per minute after 5 hidden minutes. Firefox [does not throttle](https://developer.mozilla.org/en-US/docs/Web/API/Window/setTimeout) tabs with an `AudioContext`. Chrome also avoids [discarding tabs that play audio](https://developer.chrome.com/docs/web-platform/page-lifecycle-api).

Consequences:

- Schedule by media events, not timers.
- A paused background tab can be slowed or discarded, so save progress on pause, not only on an interval.
- A sleep timer works while audio plays, and should compare clock times instead of counting ticks.

### Mobile browsers

On Android, playback started in the foreground is expected to continue with the screen off, but no current primary source was found for its limits (**unverified**). The Android app covers this need better.

iPhone is out of scope for v1. For the record, it lacks standard MSE and ignores `volume`, so today's likely design would need changes there but is not ruled out.

## Formats and transcoding

| Format | Chrome, Edge | Firefox | Safari |
|---|---|---|---|
| MP3 | Yes | Yes | Yes |
| AAC in M4A/M4B | Yes | Yes, through the operating system | Yes |
| FLAC | Yes | Yes | Yes |
| Opus or Vorbis in Ogg | Yes | Yes | [From 18.4](https://webkit.org/blog/16574/webkit-features-in-safari-18-4/) |
| WAV | Yes | Yes | Yes |
| ALAC in M4A | **No** | **No** | Yes |
| AIFF | No | Unverified | Unverified |
| WMA | No | Unverified | Unverified |

Edge results come from a `canPlayType()` run in headless Edge 159. The rest is from [MDN's codec guide](https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Formats/Audio_codecs), except where linked. MDN is out of date on two points: it says Edge lacks Ogg support, which the run contradicts, and that Safari lacks Vorbis, which WebKit's release notes contradict. Firefox and Safari WAV support is general knowledge, not checked here.

`.m4a` does not say whether the content is AAC or ALAC, so decide by codec, not extension.

**When to transcode:** ALAC outside Safari, WMA, AIFF, and slow connections. Otherwise play the original.

**What transcoding costs:**

- **Navidrome.** A live transcode is sent with [`Accept-Ranges: none`](https://github.com/navidrome/navidrome/blob/v0.66.0/core/stream/media_streamer.go), so the browser cannot seek in it freely. Seeking means a new request with [`timeOffset`](https://github.com/navidrome/navidrome/blob/v0.66.0/server/subsonic/stream.go). Finished, cached transcodes are seekable.
- **Gapless.** Navidrome's [default MP3 transcode](https://github.com/navidrome/navidrome/blob/v0.66.0/consts/consts.go) is piped from FFmpeg, which [skips the header holding the padding values](https://github.com/FFmpeg/FFmpeg/blob/master/libavformat/mp3enc.c) when output is not seekable. Gapless joins are then guesswork. FLAC is a better target when lossless is acceptable.
- **Choosing.** Navidrome accepts the client's supported formats through [`getTranscodeDecision`](https://github.com/navidrome/navidrome/blob/v0.66.0/server/subsonic/transcode.go). Audiobookshelf takes [`supportedMimeTypes`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/managers/PlaybackSessionManager.js), but [labels every M4A as `audio/mp4`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/utils/constants.js), so an ALAC file could be sent directly to a browser that cannot play it. Soundfold should check the codec itself.

## Different origins: authentication, CORS, mixed content

The browser app is its own Docker image, so Soundfold, Navidrome and Audiobookshelf normally sit on three origins.

### Authenticated streams

`<audio>` has no way to attach an `Authorization` header. The options are credentials in the URL, a service worker that adds headers, or fetching the bytes for MSE.

- **Navidrome** reads its [credentials from query parameters](https://github.com/navidrome/navidrome/blob/v0.66.0/server/subsonic/middlewares.go), so stream URLs work directly. They carry credentials, so keep them out of logs.
- **Audiobookshelf** also accepts [`?token=`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/Auth.js), but access tokens [last 1 hour by default](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/auth/TokenManager.js). A Book outlasts that, and a later range request would presumably fail.
- Its [`/public/session/:id/track/:index`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/routers/PublicRouter.js) route needs only an open playback session, which avoids the expiry. Sessions are [held in memory](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/managers/PlaybackSessionManager.js), so a server restart breaks the stream and Soundfold must reopen one.

### CORS

| | Navidrome v0.66.0 | Audiobookshelf v3.0.1 |
|---|---|---|
| Default | [Any origin](https://github.com/navidrome/navidrome/blob/v0.66.0/server/middlewares.go) | [No web origin](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/Server.js), except `http://localhost` for covers and ebooks |
| Setup needed | None | Add Soundfold's origin to the `allowedOrigins` setting, or set `ALLOW_CORS=1` |
| Affects | Nothing | Every API call, not only audio |

Without that Audiobookshelf setting, the browser app cannot even sign in. This belongs in the install guide and in the connection error message.

One latent risk: Audiobookshelf answers `Access-Control-Allow-Headers: *`. By the standard, [`*` does not cover `Authorization`](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Access-Control-Allow-Headers). Browsers let it through today, and only Firefox has the strict behaviour, behind a flag (BCD). The wildcard also stops working for requests sent with cookies.

### Mixed content

An HTTPS page loading HTTP audio has the request [upgraded to HTTPS](https://w3c.github.io/webappsec-mixed-content/), and it fails if the server has no HTTPS. `fetch()` calls are blocked outright.

| Soundfold page | Servers | Result |
|---|---|---|
| HTTPS | HTTPS | Works everywhere |
| HTTP | HTTP on the same network | Works, but without service workers, WebCodecs or AudioWorklet |
| HTTPS | HTTP by private IP or `.local` name | Chrome and Edge only, with a permission prompt when the page is public |
| HTTPS | HTTP by ordinary domain name | Fails, apart from Chrome and Edge `fetch()` calls marked `targetAddressSpace: "local"` |

The Chrome exception is documented in [Chrome's announcement](https://developer.chrome.com/blog/local-network-access), and [Chromium's source](https://github.com/chromium/chromium/blob/main/third_party/blink/renderer/core/loader/mixed_content_checker.cc) applies it to media as well as `fetch()`. No equivalent was found in [Firefox's mixed-content code](https://github.com/mozilla-firefox/firefox/blob/main/dom/security/nsMixedContentBlocker.cpp). WebKit has it [off by default](https://github.com/WebKit/WebKit/blob/main/Source/WTF/Scripts/Preferences/UnifiedWebPreferences.yaml).

### Local network permission

This is new since late 2025. When a page loaded from a **public** address contacts a **private** one, the browser asks the user first.

- Chrome: [from 142](https://developer.chrome.com/release-notes/142), HTTPS pages only, [split into local-network and loopback permissions in 145](https://developer.chrome.com/release-notes/145). Edge matches (BCD).
- Firefox: [rolling out from 151](https://www.firefox.com/en-US/firefox/151.0/releasenotes/), [on for everyone in 153](https://www.firefox.com/en-US/firefox/153.0/releasenotes/).
- Safari: no (BCD).

A Soundfold container on the home network is itself private, so contacting servers beside it [does not trigger the prompt](https://github.com/chromium/chromium/blob/main/services/network/local_network_access_checker.cc) today. Chrome [plans to extend the rule](https://developer.chrome.com/blog/local-network-access) to requests between local devices. Tailscale-style `100.64.0.0/10` addresses count as [local](https://wicg.github.io/local-network-access/).

### Same origin removes all of this

If the Docker image's web server also forwarded requests to both servers, everything would share one HTTPS origin: no CORS, mixed content, network prompt or silent Web Audio. Whether that fits "pure client" is a decision for another ticket.

## Libraries

Health was checked on 23 December 2026 from GitHub and npm.

| Library | Use | Licence | Latest release | Health and limits |
|---|---|---|---|---|
| [Mediabunny](https://github.com/Vanilagy/mediabunny) | Read, repackage and decode audio | MPL-2.0 | 1.66.8, Dec 2026 | Very active, 100+ commits this year, 6 authors. Not a player |
| [hls.js](https://github.com/video-dev/hls.js) | Audiobookshelf transcodes | Apache-2.0 | 1.7.5, Dec 2026 | Very active, 27+ authors. Mature |
| [Shaka Player](https://github.com/shaka-project/shaka-player) | HLS and DASH | Apache-2.0 | 5.4.0, Dec 2026 | Very active. More than Soundfold needs |
| [gapless.js](https://github.com/RelistenNet/gapless.js) (npm `gapless`) | Gapless queue, streamed decoding | MIT | 4.4.3, Sep 2026 | Active, 59 stars, 2 authors. Gapless for **MP3 only**, no speed control while gapless |
| [Gapless-5](https://github.com/regosen/Gapless-5) | Gapless queue | MIT | 1.6.3, Dec 2026 | Light activity, 173 stars. Decodes whole files into memory |
| [howler.js](https://github.com/goldfire/howler.js) | General audio | MIT | 2.2.4, Sep 2023 | 25,505 stars, but no commits in a year. Avoid |
| [Signalsmith Stretch](https://github.com/Signalsmith-Audio/signalsmith-stretch) | Speed inside Web Audio | MIT | npm 1.3.2, Jun 2025 | Small, slow-moving. Best between 0.75x and 1.5x by its own README |
| [SoundTouchJS](https://github.com/cutterbl/SoundTouchJS) | Speed inside Web Audio | MPL-2.0 (`audio-worklet` package) | 2.1.1, Aug 2026 | Active. The older `soundtouchjs` package is LGPL-2.1 |

- **No library was found that provides gapless FLAC and MP3 across all four browsers.** Expect to own a small music engine, probably on Mediabunny.
- MPL-2.0 is compatible with an open-source app. Changes to the library's own files must be published.
- [Feishin](https://github.com/jeffvli/feishin) is useful to study but is GPL-3.0, so copying code would bind Soundfold's licence.
- [expo-audio](https://docs.expo.dev/versions/latest/sdk/audio/) has web support. Its gapless behaviour on the web was not checked.

## What carries over to desktop

Both desktop options use Chromium, so the Chrome column applies: approaches, MSE formats and caps, codecs, Web Audio, speed and Media Session.

| | WebView2 (used by Tauri on Windows) | Electron |
|---|---|---|
| Engine version | [Evergreen](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/distribution), updates itself | Pinned per release: [45.8.2 has Chromium 156](https://electronjs.org/headers/index.json) |
| MP3 and AAC | Expected to match Edge, **unverified** | Yes, [built with proprietary codecs](https://github.com/electron/electron/blob/main/build/args/all.gn) |
| ALAC | No (**inference**) | No (**inference**) |
| Autoplay | [`autoplay-policy` flag](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/webview-features-flags) | [No gesture required by default](https://github.com/electron/electron/blob/main/docs/api/structures/web-preferences.md) |
| Background throttling | Tauri's setting is [unsupported on Windows](https://v2.tauri.app/reference/config/); playing audio still protects | [`backgroundThrottling: false`](https://github.com/electron/electron/blob/main/docs/api/structures/web-preferences.md) |
| CORS | Still applies to page requests; native code can fetch instead | Still applies; can be handled in the main process |
| Local network prompt | [Off by default](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/webview-features-flags) | [Auto-approved](https://github.com/electron/electron/blob/main/docs/tutorial/security.md) unless the app adds a handler |
| Mixed content | Tauri serves pages from [`http://` by default](https://v2.tauri.app/reference/config/) on Windows, which avoids it | Depends on how the app is served |

The main difference is that a desktop shell can sidestep the cross-origin problems with native code. The gapless work does not go away in either shell unless playback itself moves to native code.

## Doubts a prototype should settle

1. How large is the gap with two swapped `<audio>` elements, per browser and format? If it is inaudible on FLAC, MSE may be unnecessary.
2. Does repackaged FLAC in MP4 play gaplessly through MSE in Firefox and Safari, including 24-bit/96 kHz files?
3. Is a join between different codecs or sample rates gapless with `changeType()`?
4. Can the ReplayGain change land exactly on the join when both Tracks share one element?
5. How far off are chapter seeks in long variable-bitrate MP3 Books in Chrome and Edge?
6. How does speech sound at 1.5x, 2x and 3x in each browser?
7. Does playback continue with the screen off in Chrome and Firefox for Android, across a Track change?
8. Does a Book survive Audiobookshelf's 1-hour token on the direct file route, and a server restart on the session route?
