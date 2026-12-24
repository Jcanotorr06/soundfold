# Navidrome and OpenSubsonic API

Research for [issue 8](https://github.com/Jcanotorr06/soundfold/issues/8): what OpenSubsonic, and Navidrome's implementation of it, let a client do, and where the traps are.

**Read on 2026-12-23 from:**

- Navidrome [v0.66.0](https://github.com/navidrome/navidrome/releases/tag/v0.66.0), released 2026-12-22 (commit `759695a`).
- The [OpenSubsonic spec](https://opensubsonic.netlify.app/docs/) at commit [`916f080`](https://github.com/opensubsonic/opensubsonic.github.io/tree/916f0804861c85b2fa019bc163d03629df275419).
- Navidrome's own docs at commit [`9cb5397`](https://github.com/navidrome/website/tree/9cb539749127f1607a27b0a6aa4df832dc6cad0d), mainly its [Subsonic API page for client developers](https://www.navidrome.org/docs/developers/subsonic-api/).

Everything here comes from reading source and docs. **No server was run or contacted.** Points marked *inferred* follow from the code but no source states them. Endpoint and field names are the API's own, so "song" there means a Track.

## Summary

- The Subsonic API covers almost every music must-have: Tracks, playlists, favourites, ratings, lyrics, ReplayGain, similar Tracks, scrobbling, now-playing and a saved queue.
- **API keys** arrived in v0.65.0 (2026-11-29). They are revocable, belong to one device's "player", and are the best credential for stream and cover URLs. The token/salt login still works, but a leaked URL stays valid until the password changes.
- **Music resume across devices works, with limits.** There is one queue per user, each save replaces it whole, the last write wins, and nothing is pushed to other devices.
- **Gapless playback needs original files.** Originals support byte ranges and arrive untouched. Navidrome's MP3 transcodes lack the data a player needs to trim encoder silence.
- **There is no change feed.** A client can cheaply tell that a scan finished, but must page through the whole library to learn what was edited or removed.
- **A browser app on another origin works with no server setup**, using credentials in parameters. Cookies and reverse-proxy login do not work for it.
- **The native API** adds playlist reordering, smart-playlist rules, position-only queue saves and live events. It takes a password login, not an API key, and the docs offer no stability promise. Its planned successor is off by default and marked not ready.

## Traps

1. **Long ID lists fail near 10,000, not 50,000.** The docs promise 50,000 songs per playlist request, but Go rejects any form with more than 10,000 parameters. The queue has the same cap and no way to append. [Details](#playlists)
2. **Two devices can overwrite each other's queue.** No revision or conflict check exists. [Details](#play-queue)
3. **`savePlayQueue` silently picks the first Track** when `current` is missing or unknown. Use the by-index calls. [Details](#play-queue)
4. **A retried `scrobble` counts twice**, and `scrobble` answers `ok` even when it fails. [Details](#scrobbling-and-now-playing)
5. **Using `scrobble` and `reportPlayback` for the same play counts it twice**, unless `ignoreScrobble=true`. [Details](#scrobbling-and-now-playing)
6. **Reordering a playlist means replacing it.** That drops Tracks hidden because their files are missing, and overwrites edits made elsewhere. [Details](#playlists)
7. **`createPlaylist` with no `songId` does not empty a playlist.** It changes nothing. [Details](#playlists)
8. **`estimateContentLength=true` cuts or zero-pads the audio** to fit the estimate. Do not use it for gapless playback. [Details](#streaming-transcoding-and-downloads)
9. **`timeOffset` is ignored without an error** when the original file is served. [Details](#streaming-transcoding-and-downloads)
10. **Server-side player settings can force transcoding.** Only `format=raw` guarantees the original. [Details](#streaming-transcoding-and-downloads)
11. **Errors on `stream` arrive as HTTP 200** with a JSON or XML body. Check `Content-Type` before playing. [Details](#streaming-transcoding-and-downloads)
12. **Failed logins lock out correct ones too.** Never retry automatically after error 40 or 44. [Details](#authentication)
13. **A new salt per request defeats image caching**, because the credentials are part of the URL. [Details](#cover-art)
14. **`getIndexes.lastModified` moves when a scan starts**, before its changes are in. Use `getScanStatus.lastScan`. [Details](#detecting-library-changes)
15. **`search3` hides its own failures.** An empty page may be an error, so do not treat it as "everything was deleted". [Details](#detecting-library-changes)
16. **Similar Tracks may weaken soon.** The default source is Deezer, whose public API may close as early as January 2027. [Details](#similar-tracks-and-radio)

## Authentication

| Method | Parameters | Notes |
| --- | --- | --- |
| API key | `apiKey` | Recommended by the spec and by Navidrome. No username needed |
| Token and salt | `u`, `t`, `s` | `t` = md5(password + salt) |
| Password | `u`, `p` | Plain, or hex with an `enc:` prefix |
| API key as password | `u`, `p` | For clients that only have a password field |
| Reverse proxy | set by the proxy | Not usable from another origin |

Sources: [docs: subsonic-api.md L44-57](https://github.com/navidrome/website/blob/9cb539749127f1607a27b0a6aa4df832dc6cad0d/content/en/docs/developers/subsonic-api.md?plain=1#L44-L57), [middlewares.go L106-294](https://github.com/navidrome/navidrome/blob/v0.66.0/server/subsonic/middlewares.go#L106-L294), [spec: api-reference.md](https://github.com/opensubsonic/opensubsonic.github.io/blob/916f0804861c85b2fa019bc163d03629df275419/content/en/docs/api-reference.md).

### API keys

- **Format and lifetime.** `nds_` plus 22 letters or digits, with no expiry ([docs: subsonic-api.md L59-64](https://github.com/navidrome/website/blob/9cb539749127f1607a27b0a6aa4df832dc6cad0d/content/en/docs/developers/subsonic-api.md?plain=1#L59-L64)). The server stores only a SHA-256 hash ([player_repository.go L174-179](https://github.com/navidrome/navidrome/blob/v0.66.0/persistence/player_repository.go#L174-L179)).
- **Added in v0.65.0** ([v0.65.0 release notes](https://github.com/navidrome/navidrome/releases/tag/v0.65.0)). Older servers do not advertise `apiKeyAuthentication`, and the spec says a client must check for it before asking for a key ([spec: api-reference.md](https://github.com/opensubsonic/opensubsonic.github.io/blob/916f0804861c85b2fa019bc163d03629df275419/content/en/docs/api-reference.md)).
- **One key, one player.** A key binds the request to a single player, so each device gets its own now-playing entry and its own settings ([middlewares.go L296-342](https://github.com/navidrome/navidrome/blob/v0.66.0/server/subsonic/middlewares.go#L296-L342)).
- **Do not mix it.** Sending `apiKey` with `u`, `p`, `t`, `s` or `jwt` returns error 43 ([middlewares.go L196-203](https://github.com/navidrome/navidrome/blob/v0.66.0/server/subsonic/middlewares.go#L196-L203)). `tokenInfo` returns the username.
- **How a listener gets one.** They create it in the web UI, under **Players & API keys** ([docs: subsonic-api.md L59-64](https://github.com/navidrome/website/blob/9cb539749127f1607a27b0a6aa4df832dc6cad0d/content/en/docs/developers/subsonic-api.md?plain=1#L59-L64)).
- **A client could also create one itself**, by logging in once to the native API and posting a player with a key the client generated ([player_repository.go L127-152](https://github.com/navidrome/navidrome/blob/v0.66.0/persistence/player_repository.go#L127-L152), [native_api.go L82](https://github.com/navidrome/navidrome/blob/v0.66.0/server/nativeapi/native_api.go#L82)). *Inferred:* no doc describes this for third-party apps.

### Security of each option

- **Token and salt can be replayed.** The server only checks that `t` matches the password and the `s` that was sent ([middlewares.go L285-287](https://github.com/navidrome/navidrome/blob/v0.66.0/server/subsonic/middlewares.go#L285-L287)). It does not track used salts, so a captured URL works until the password changes. MD5 also makes weak passwords easy to guess offline.
- **It forces reversible password storage.** The spec calls this bad practice ([spec: api-reference.md](https://github.com/opensubsonic/opensubsonic.github.io/blob/916f0804861c85b2fa019bc163d03629df275419/content/en/docs/api-reference.md)). Navidrome encrypts passwords with `PasswordEncryptionKey`, or with a built-in default key if the administrator set none ([auth.go L198-205](https://github.com/navidrome/navidrome/blob/v0.66.0/core/auth/auth.go#L198-L205)).
- **An API key limits the damage.** It is random, can be revoked alone, and does not open the native API or web login.
- **Accounts created by single sign-on or a proxy** get a random password the listener never sees ([auth.go L390-403](https://github.com/navidrome/navidrome/blob/v0.66.0/server/auth.go#L390-L403)). *Inferred:* an API key is their only practical login here.
- **Spec difference.** The spec recommends dropping token/salt once API keys exist ([spec: apiKeyAuth.md](https://github.com/opensubsonic/opensubsonic.github.io/blob/916f0804861c85b2fa019bc163d03629df275419/content/en/docs/Extensions/apiKeyAuth.md)). Navidrome keeps it.

### How stream and cover URLs are authenticated

- There is no `Authorization` header for the Subsonic API. Credentials are ordinary parameters.
- `POST` form bodies are accepted and merged into the query, up to 10 MB ([middlewares.go L31-49](https://github.com/navidrome/navidrome/blob/v0.66.0/server/subsonic/middlewares.go#L31-L49)). This keeps credentials out of proxy logs for normal calls.
- An HTML `<audio>` or `<img>` element can only issue a `GET`, so **its URL carries the credential**. The evidence favours putting only an API key there.
- Navidrome redacts `t`, `s`, `p`, `jwt` and `apiKey` in its own logs ([log.go L51-63](https://github.com/navidrome/navidrome/blob/v0.66.0/log/log.go#L51-L63)). A reverse proxy in front of it may not.
- Artist and album images from `artistImageUrl`, `getArtistInfo` and `getAlbumInfo` are signed public URLs that need no login ([publicurl.go L20-34](https://github.com/navidrome/navidrome/blob/v0.66.0/core/publicurl/publicurl.go#L20-L34)). The token has no expiry. The host comes from `ShareURL`, `BaseUrl` or the request, so a misconfigured proxy can make them unreachable.

### Failed-login limit

By default, 5 failures in 20 seconds from one IP with the same username or key block further attempts, **including correct ones**, with the same error ([docs: subsonic-api.md L66-70](https://github.com/navidrome/website/blob/9cb539749127f1607a27b0a6aa4df832dc6cad0d/content/en/docs/developers/subsonic-api.md?plain=1#L66-L70)). `/auth/login` has its own limit per IP ([server.go L213-232](https://github.com/navidrome/navidrome/blob/v0.66.0/server/server.go#L213-L232)).

### Players

Without an API key, Navidrome finds the player by a cookie, then by username, `c` and the browser or app name plus operating system from `User-Agent` ([players.go L35-65](https://github.com/navidrome/navidrome/blob/v0.66.0/core/players.go#L35-L65), [middlewares.go L344-351](https://github.com/navidrome/navidrome/blob/v0.66.0/server/subsonic/middlewares.go#L344-L351)). Two phones of the same kind can therefore share one player. Keep `c` constant and never put a version in it.

`c` must also not match `DSub` or `SubMusic`, the default legacy and minimal clients, which receive fewer fields ([configuration.go L1224-1225](https://github.com/navidrome/navidrome/blob/v0.66.0/conf/configuration.go#L1224-L1225)).

## Extensions

Source: [opensubsonic.go L9-28](https://github.com/navidrome/navidrome/blob/v0.66.0/server/subsonic/opensubsonic.go#L9-L28). `getOpenSubsonicExtensions` needs no login.

| Extension | Navidrome v0.66.0 | Gives |
| --- | --- | --- |
| `apiKeyAuthentication` | 1 | API keys, `tokenInfo` |
| `formPost` | 1 | Parameters in a `POST` body |
| `indexBasedQueue` | 1 | Queue by position, safe with duplicates |
| `playbackReport` | 1 | `reportPlayback` |
| `songLyrics` | 1, 2 | Synced lyrics, then word timing and translations |
| `topSongsByArtistId` | 1 | `getTopSongs` by `id` |
| `transcodeOffset` | 1 | `timeOffset` on `stream` |
| `transcoding` | 1 | `getTranscodeDecision`, `getTranscodeStream` |
| `sonicSimilarity` | 1, **only with a plugin** | Similarity from audio analysis |
| `getPodcastEpisode` | No | Not needed by Soundfold |

Podcast and user-management calls return HTTP 501. `search`, `hls`, chat and video calls return 410 ([api.go L230-238](https://github.com/navidrome/navidrome/blob/v0.66.0/server/subsonic/api.go#L230-L238)).

**Response basics.** The default format is XML, so send `f=json`. API errors are HTTP 200 with a code in the body. Navidrome uses codes 0, 10, 40, 43, 44, 50 and 70, and never returns `helpUrl`, 41 or 42, which the spec describes ([docs: subsonic-api.md L91-119](https://github.com/navidrome/website/blob/9cb539749127f1607a27b0a6aa4df832dc6cad0d/content/en/docs/developers/subsonic-api.md?plain=1#L91-L119)).

## Music data

### ReplayGain

- Each Track has `trackGain`, `albumGain`, `trackPeak` and `albumPeak`. A field is left out when the file has no value ([helpers.go L270-275](https://github.com/navidrome/navidrome/blob/v0.66.0/server/subsonic/helpers.go#L270-L275)).
- **`baseGain` and `fallbackGain` are never filled in**, though the spec defines them ([spec: ReplayGain.md](https://github.com/opensubsonic/opensubsonic.github.io/blob/916f0804861c85b2fa019bc163d03629df275419/content/en/docs/Responses/ReplayGain.md)). Soundfold must choose its own fallback for untagged Tracks.
- Files with only R128 tags (common in Opus) are converted to the ReplayGain level by adding 5 dB ([map_mediafile.go L122-140](https://github.com/navidrome/navidrome/blob/v0.66.0/model/metadata/map_mediafile.go#L122-L140)). Do not add it again.
- *Inferred:* the original file keeps its own tags. A player that also applies those tags would apply gain twice.

### Lyrics

- `getLyricsBySongId` returns a list, each entry with `lang`, `synced`, optional `offset`, and lines. Synced lines have `start` in milliseconds ([lyrics.go L35-71](https://github.com/navidrome/navidrome/blob/v0.66.0/server/subsonic/lyrics.go#L35-L71)).
- `enhanced=true` adds word timing, singers, translations and pronunciation. Without it, only the main lyrics are returned.
- **Spec difference:** version 2 allows an exact `end` per line ([spec: line.md](https://github.com/opensubsonic/opensubsonic.github.io/blob/916f0804861c85b2fa019bc163d03629df275419/content/en/docs/Responses/line.md)). Navidrome's line has no such field ([responses.go L549-552](https://github.com/navidrome/navidrome/blob/v0.66.0/server/subsonic/responses/responses.go#L549-L552)).
- Lyrics come from files beside the Track and from embedded tags. The first source with a result wins ([configuration.go L1164](https://github.com/navidrome/navidrome/blob/v0.66.0/conf/configuration.go#L1164)). **Nothing is fetched online** unless a plugin does it.
- The older `getLyrics` matches by artist and title and returns plain text only.

### Similar Tracks and radio

- `getSimilarSongs` and `getSimilarSongs2` return the same result in Navidrome ([browsing.go L357-389](https://github.com/navidrome/navidrome/blob/v0.66.0/server/subsonic/browsing.go#L357-L389)).
- They accept the ID of a Track, album, artist, playlist or genre. The spec only names artist, album and song. The default is 50 results and the maximum is 500 ([provider_similarsongs.go L20-90](https://github.com/navidrome/navidrome/blob/v0.66.0/core/external/provider_similarsongs.go#L20-L90)).
- Navidrome asks its outside agents, matches the answers to the library, then tops up from similar artists or seed Tracks. **The list can be short or empty**, and differs between calls. *Inferred:* it can be slow, because it waits for outside services.
- The default agents are `deezer,listenbrainz` ([configuration.go L1229](https://github.com/navidrome/navidrome/blob/v0.66.0/conf/configuration.go#L1229)). Last.fm left the defaults in v0.65.0 ([v0.65.0 release notes](https://github.com/navidrome/navidrome/releases/tag/v0.65.0)). Navidrome warns that Deezer may close its public API as soon as January 2027 ([v0.66.0 release notes](https://github.com/navidrome/navidrome/releases/tag/v0.66.0)).
- `getSonicSimilarTracks` and `findSonicPath` return HTTP 404 unless a plugin provides them ([sonic_similarity.go L12-56](https://github.com/navidrome/navidrome/blob/v0.66.0/server/subsonic/sonic_similarity.go#L12-L56)).
- `getRandomSongs`, with genre and year filters, and `getSongsByGenre` are fallbacks that need no outside service. Both return up to 500.

### Favourites and ratings

- `star` and `unstar` accept many IDs per call. Unknown IDs are skipped and the answer is still `ok` ([media_annotation.go L119-171](https://github.com/navidrome/navidrome/blob/v0.66.0/server/subsonic/media_annotation.go#L119-L171)).
- `setRating` takes one ID and a value from 0 to 5, where 0 clears it ([media_annotation.go L23-48](https://github.com/navidrome/navidrome/blob/v0.66.0/server/subsonic/media_annotation.go#L23-L48)).
- Both also accept playlists, which the spec does not mention. `getStarred2` does not return starred playlists.
- `getStarred2` returns everything at once, with no paging ([album_lists.go L127-209](https://github.com/navidrome/navidrome/blob/v0.66.0/server/subsonic/album_lists.go#L127-L209)).
- Repeating `star` or `setRating` gives the same end state, so offline retries are safe. *Inferred:* an old queued change can still overwrite a newer one from another device.

### Scrobbling and now-playing

**`scrobble`** ([media_annotation.go L173-219](https://github.com/navidrome/navidrome/blob/v0.66.0/server/subsonic/media_annotation.go#L173-L219))

- Accepts several `id` and `time` values, in milliseconds. If times are sent, the counts must match. This suits plays made offline.
- Every accepted submission raises the play counts and adds a history entry ([play_tracker.go L483-539](https://github.com/navidrome/navidrome/blob/v0.66.0/core/scrobbler/play_tracker.go#L483-L539)). **Nothing removes duplicates**, so a retry after a lost reply counts again.
- It returns `ok` even if the Track does not exist or saving failed.
- Navidrome queues submissions to Last.fm and ListenBrainz itself. A player setting can switch that off, but local counts still rise.
- The client decides what counts as a play. `stream` and `download` never count.

**`reportPlayback`** ([play_tracker.go L281-459](https://github.com/navidrome/navidrome/blob/v0.66.0/core/scrobbler/play_tracker.go#L281-L459))

- States are `starting`, `playing`, `paused` and `stopped`, with a position in milliseconds.
- `stopped` at 50% or 4 minutes, whichever is first, counts as a play dated *now*. It cannot carry a past time, so it does not suit offline plays.
- A session that expires without `stopped` never counts.
- **Spec difference:** the spec tells servers to keep listening until 30 minutes after the planned end ([spec: reportplayback.md](https://github.com/opensubsonic/opensubsonic.github.io/blob/916f0804861c85b2fa019bc163d03629df275419/content/en/docs/Endpoints/reportplayback.md)). Navidrome drops a playing session about 5 seconds after it ([play_tracker.go L272-279](https://github.com/navidrome/navidrome/blob/v0.66.0/core/scrobbler/play_tracker.go#L272-L279)). A paused one lasts 30 minutes.

**Recommended pairing.** Navidrome's docs advise `reportPlayback` with `ignoreScrobble=true` for display, plus `scrobble` for every play, online or offline ([docs: subsonic-api.md L172-175](https://github.com/navidrome/website/blob/9cb539749127f1607a27b0a6aa4df832dc6cad0d/content/en/docs/developers/subsonic-api.md?plain=1#L172-L175)).

**`getNowPlaying`** shows every user's playback. `playerId` is only the row number, so it cannot identify a device ([album_lists.go L211-236](https://github.com/navidrome/navidrome/blob/v0.66.0/server/subsonic/album_lists.go#L211-L236)). Sessions are kept per user and player, or per `X-ND-Client-Unique-Id` header if sent.

## Playlists

**Reading**

- `getPlaylists` returns the listener's own and other users' public playlists. An administrator gets all of them, so filter by `owner`.
- `getPlaylist` returns all Tracks at once. Tracks whose files are missing are hidden. The count in `getPlaylists` still includes them, so the two numbers can differ ([playlist_repository.go L178-195](https://github.com/navidrome/navidrome/blob/v0.66.0/persistence/playlist_repository.go#L178-L195), [playlist_repository.go L334-366](https://github.com/navidrome/navidrome/blob/v0.66.0/persistence/playlist_repository.go#L334-L366)).
- `changed` moves on every edit. For a smart playlist it also moves on every refresh.

**Editing** ([playlists.go L149-253](https://github.com/navidrome/navidrome/blob/v0.66.0/core/playlists/playlists.go#L149-L253))

| Task | Call | Watch out for |
| --- | --- | --- |
| Create | `createPlaylist` with `name` | Returns the new playlist |
| Rename, comment, publish | `updatePlaylist` | |
| Append | `updatePlaylist` with `songIdToAdd` | Duplicates are allowed |
| Remove | `updatePlaylist` with `songIndexToRemove` | Counts from 0 in the visible list. Runs before additions |
| Reorder or insert | `createPlaylist` with `playlistId` and all Tracks | Replaces everything, and ignores `name` |
| Empty | `updatePlaylist`, removing every index | `createPlaylist` without `songId` keeps the Tracks |

- **No conflict check.** An index refers to the list as it is now, so a stale index removes the wrong Track. Comparing `changed` just before a write narrows the gap but does not close it.
- **A full replace drops hidden Tracks**, because the client never saw them.
- Unknown IDs are dropped without an error ([playlist_repository.go L314-332](https://github.com/navidrome/navidrome/blob/v0.66.0/persistence/playlist_repository.go#L314-L332)).
- Only the owner or an administrator can edit. `readonly` is `true` for anyone else, and for smart and file-synced playlists. An edit then returns error 50.

**Size limit: sources conflict.** The docs say both calls accept 50,000 songs ([docs: subsonic-api.md L371-372](https://github.com/navidrome/website/blob/9cb539749127f1607a27b0a6aa4df832dc6cad0d/content/en/docs/developers/subsonic-api.md?plain=1#L371-L372)), matching Navidrome's own check ([configuration.go L1277](https://github.com/navidrome/navidrome/blob/v0.66.0/conf/configuration.go#L1277)). But Navidrome v0.66.0 builds with Go 1.27 ([go.mod L3](https://github.com/navidrome/navidrome/blob/v0.66.0/go.mod#L3), [Dockerfile L46](https://github.com/navidrome/navidrome/blob/v0.66.0/Dockerfile#L46)), whose form parser rejects more than 10,000 parameters by default ([url.go](https://github.com/golang/go/blob/go1.27.0/src/net/url/url.go#L958-L984)). Navidrome does not override this and returns error 0 ([middlewares.go L31-38](https://github.com/navidrome/navidrome/blob/v0.66.0/server/subsonic/middlewares.go#L31-L38)). *Inferred:* the real limit is just under 10,000 IDs. Appending in batches gets past it, but not as one atomic change.

**Smart playlists**

- They look like normal playlists with `readonly: true`. The Subsonic API cannot show, create or edit their rules.
- Navidrome refreshes one only when **its owner** calls `getPlaylist` after `validUntil` ([smart_playlist_repository.go L89-103](https://github.com/navidrome/navidrome/blob/v0.66.0/persistence/smart_playlist_repository.go#L89-L103)). The default delay is 5 seconds ([consts.go L37](https://github.com/navidrome/navidrome/blob/v0.66.0/consts/consts.go#L37)).
- So Tracks can change between two reads. A download of a smart playlist needs its own rule for when to refresh.
- Rules can be edited through the native API, the web UI or `.nsp` files.

## Play queue

Source: [bookmarks.go L81-225](https://github.com/navidrome/navidrome/blob/v0.66.0/server/subsonic/bookmarks.go#L81-L225) and [playqueue_repository.go L36-109](https://github.com/navidrome/navidrome/blob/v0.66.0/persistence/playqueue_repository.go#L36-L109).

**What is stored:** the ordered Track IDs, the current index, the position in milliseconds, the client name and the save time.

**What is not stored:** shuffle, repeat, the order before shuffling, playing or paused, playback speed, and where the queue came from. Soundfold can only keep those on the device.

- **One queue per user.** All apps and devices of that user share it, and both pairs of calls use the same one ([docs: subsonic-api.md L400-412](https://github.com/navidrome/website/blob/9cb539749127f1607a27b0a6aa4df832dc6cad0d/content/en/docs/developers/subsonic-api.md?plain=1#L400-L412)).
- **Every save replaces the whole queue.** Updating only the position means sending every ID again.
- **Last write wins.** There is no revision number and no error when another device saved in between.
- **`changedBy` is the `c` value.** Two devices running the same app look identical unless `c` differs, and `c` also affects player matching. `changed` is the server's time, so it is safe to compare with an earlier value from the same server.
- **Nothing is pushed.** Another device must call `getPlayQueueByIndex` to notice a change. The native event stream does not report queue saves either.
- **Use the by-index calls.** They handle repeated Tracks and reject a bad index. `savePlayQueue` with a missing or unknown `current` silently stores index 0, though the spec says `current` is required ([spec: saveplayqueue.md](https://github.com/opensubsonic/opensubsonic.github.io/blob/916f0804861c85b2fa019bc163d03629df275419/content/en/docs/Endpoints/saveplayqueue.md)).
- **Missing Tracks are dropped on read.** If the current one is gone, the next remaining Track becomes current at position 0.
- **Empty queue.** The answer has no `entry`, and `changed` is `0001-01-01T00:00:00Z`. A position of 0 is left out of the JSON.
- **Size.** No limit is documented. *Inferred:* the 10,000-parameter cap above applies, and unlike a playlist, the queue cannot be appended to. Use a `POST` form.

*Inferred for two active devices:* if both save on a timer, each keeps replacing the other's queue. The evidence favours saving only from the device that is playing, and reading `changed` before taking over or overwriting.

Navidrome's web UI does not appear to use this queue: no call to it was found in `ui/src`. Other Subsonic apps can overwrite it.

**Bookmarks** also store a position per Track, with a comment, and do not clash between Tracks. They hold no queue.

## Streaming, transcoding and downloads

### What each request returns

| Request | Range requests | Length | Gapless |
| --- | --- | --- | --- |
| `stream?format=raw` | Yes | Exact | Best case. Encoder data is untouched |
| `stream` with no format | Yes, if not forced to transcode | Exact | Same, but player settings can change it |
| Transcode in progress | No, `Accept-Ranges: none` | None | See below |
| Same transcode, fully cached | Yes | Exact | Same audio as the first time |

Source: [media_streamer.go L158-238](https://github.com/navidrome/navidrome/blob/v0.66.0/core/stream/media_streamer.go#L158-L238), [legacy_client.go L60-93](https://github.com/navidrome/navidrome/blob/v0.66.0/core/stream/legacy_client.go#L60-L93), [docs: subsonic-api.md L185-215](https://github.com/navidrome/website/blob/9cb539749127f1607a27b0a6aa4df832dc6cad0d/content/en/docs/developers/subsonic-api.md?plain=1#L185-L215).

- **`format=raw` skips every server-side setting.** Without it, a transcoding format or bitrate limit set on the player applies.
- **`maxBitRate` alone** transcodes to `DefaultDownsamplingFormat`, which is Opus by default. An unavailable format falls back to the same one. Always read `Content-Type`.
- **Seeking.** Use `Range` when `Accept-Ranges` is `bytes`, and `timeOffset` in whole seconds when it is `none`. Navidrome ignores `timeOffset` on originals.
- **`X-Content-Duration`** on `stream` gives the full length in seconds ([stream.go L49-50](https://github.com/navidrome/navidrome/blob/v0.66.0/server/subsonic/stream.go#L49-L50)).
- **`estimateContentLength=true`** makes Navidrome cut the audio or pad it with zeros to match its estimate.
- **Errors** come as HTTP 200 with a Subsonic body, except HTTP 429 with `Retry-After: 5` when the server limits transcodes ([api.go L323-338](https://github.com/navidrome/navidrome/blob/v0.66.0/server/subsonic/api.go#L323-L338)). That limit is off by default.

### Gapless playback

The spec and the Navidrome docs do not cover gapless playback. This follows from the code and the format specifications.

- **Each Track is a separate request**, so the player must fetch the next one early and join them.
- **Originals** are sent byte for byte. Gapless then depends on the file's own data and on the playback engine.
- **MP3 transcodes are not reliably gapless.** ffmpeg writes MP3 delay and padding only when it can seek back in its output ([mp3enc.c](https://github.com/FFmpeg/FFmpeg/blob/n8.0/libavformat/mp3enc.c#L145-L163)), and Navidrome uses a pipe ([consts.go L183-215](https://github.com/navidrome/navidrome/blob/v0.66.0/consts/consts.go#L183-L215)). Navidrome adds a header since v0.65.0, but it holds only a frame count ([mp3_xing.go L119-142](https://github.com/navidrome/navidrome/blob/v0.66.0/core/ffmpeg/mp3_xing.go#L119-L142)).
- **AAC transcodes** are sent as a raw ADTS stream, which has no standard place for this data (*format knowledge, not sourced here*).
- **Opus** records the samples to skip at the start in its header, and marks the exact end ([RFC 7845, section 4](https://datatracker.ietf.org/doc/html/rfc7845#section-4)). **FLAC** is lossless and adds no silence. These are the better transcode targets for gapless.
- **FLAC length is approximate.** Navidrome computes the total from the Track's stored duration ([flac_streaminfo.go L13-41](https://github.com/navidrome/navidrome/blob/v0.66.0/core/ffmpeg/flac_streaminfo.go#L13-L41)), so a player should trust the decoded audio instead.
- **Fetching ahead can use a second transcoding slot**, which matters if the server sets a limit per user.

### Format negotiation

`getTranscodeDecision` takes a description of what the client can play. It answers whether to play the original or a transcode, and why ([transcode.go L236-356](https://github.com/navidrome/navidrome/blob/v0.66.0/server/subsonic/transcode.go#L236-L356)). It also returns codec, sample rate, bit depth and channels.

- It must be a `POST` with a JSON body, so the credentials go in the URL.
- Bitrates here are in **bits** per second. `stream` uses kilobits.
- **AAC transcoding profiles are ignored on purpose.** Offer Opus, MP3 or FLAC.
- Only plain HTTP is ever chosen. HLS is accepted but never selected.
- Player settings still apply.
- `getTranscodeStream` then plays it. The decision lasts 48 hours. After that, or if the file changed, the answer is HTTP 410 and the client must ask again.
- `getTranscodeStream` reports errors as HTTP statuses, unlike `stream`. A transcoding limit appears as 500, not 429.

This suits a client that runs on several platforms, since each can describe its own codecs.

### Downloads for offline use

- `download` returns the original by default. For one Track it supports ranges, so an interrupted download can resume ([stream.go L56-139](https://github.com/navidrome/navidrome/blob/v0.66.0/server/subsonic/stream.go#L56-L139)).
- `AutoTranscodeDownload` can change the default, so send `format=raw`.
- `format` and `bitrate` on `download` are Navidrome additions. The spec describes only `id` ([spec: download.md](https://github.com/opensubsonic/opensubsonic.github.io/blob/916f0804861c85b2fa019bc163d03629df275419/content/en/docs/Endpoints/download.md)). The name is `bitrate`, not `maxBitRate`.
- An album, artist or playlist arrives as a ZIP that cannot resume. Downloading Track by Track is the better fit.
- An administrator can turn downloads off, giving error 50. `stream?format=raw` has no such check in the code. Whether to use it then is a product decision, because it sidesteps the administrator's choice.
- A changed file keeps its Track ID in most cases. *Inferred:* compare `size` to spot a replaced file, since Tracks carry no "updated" time.

### Cover art

- Use the `coverArt` value exactly as given. When it is absent, the item has no art ([helpers.go L97-104](https://github.com/navidrome/navidrome/blob/v0.66.0/server/subsonic/helpers.go#L97-L104)).
- The value usually ends in a hash of the image. With a current hash, the image may be cached for a year; otherwise it must be revalidated. Placeholders must not be cached ([headers.go L24-60](https://github.com/navidrome/navidrome/blob/v0.66.0/server/imghttp/headers.go#L24-L60)).
- **HTTP caches key on the full URL.** An API key, or one fixed salt, keeps the URL stable. Otherwise, cache by the `coverArt` value.
- Too many image requests at once return HTTP 429 with no `Retry-After`. The docs suggest about 4 at a time ([docs: subsonic-api.md L117](https://github.com/navidrome/website/blob/9cb539749127f1607a27b0a6aa4df832dc6cad0d/content/en/docs/developers/subsonic-api.md?plain=1#L117)).

## Browsing, search and library changes

### Browsing and paging

| Call | Paging |
| --- | --- |
| `getArtists` | None. Returns all album artists |
| `getArtist`, `getAlbum` | None. Returns all albums, or all Tracks |
| `getAlbumList2` | `size` up to 500, `offset`. Total in the `X-Total-Count` header |
| `getSongsByGenre` | `count` up to 500, `offset` |
| `getRandomSongs` | `size` up to 500, no `offset` |
| `search3` | `offset` for each type, no maximum |

Sources: [album_lists.go L19-125](https://github.com/navidrome/navidrome/blob/v0.66.0/server/subsonic/album_lists.go#L19-L125), [album_lists.go L238-294](https://github.com/navidrome/navidrome/blob/v0.66.0/server/subsonic/album_lists.go#L238-L294), [browsing.go L33-132](https://github.com/navidrome/navidrome/blob/v0.66.0/server/subsonic/browsing.go#L33-L132).

- `getAlbumList2` covers newest, recent, frequent, starred, highest rated, random, by name, by artist, by year and by genre.
- "Newest" depends on the server's `RecentlyAddedBy` option. Since v0.65.0 it means the time Navidrome first found the album ([v0.65.0 release notes](https://github.com/navidrome/navidrome/releases/tag/v0.65.0)).
- **Sources conflict on an empty library.** The docs say `getArtists` and `getIndexes` return error 70 ([docs: subsonic-api.md L142-143](https://github.com/navidrome/website/blob/9cb539749127f1607a27b0a6aa4df832dc6cad0d/content/en/docs/developers/subsonic-api.md?plain=1#L142-L143)). The v0.66.0 code and release notes say an empty list ([browsing.go L53-56](https://github.com/navidrome/navidrome/blob/v0.66.0/server/subsonic/browsing.go#L53-L56), [v0.66.0 release notes](https://github.com/navidrome/navidrome/releases/tag/v0.66.0)). The code wins; handle both for older servers.

### Search

- `search3` matches the start of words. A single letter returns nothing ([docs: subsonic-api.md L351-363](https://github.com/navidrome/website/blob/9cb539749127f1607a27b0a6aa4df832dc6cad0d/content/en/docs/developers/subsonic-api.md?plain=1#L351-L363)).
- Artists include composers and other contributors. Check `roles` to find album artists.
- Errors inside a search are logged on the server and hidden from the client ([searching.go L47-64](https://github.com/navidrome/navidrome/blob/v0.66.0/server/subsonic/searching.go#L47-L64)).

### Detecting library changes

**A full copy.** `search3` with an empty query returns everything, in pages. The spec requires this for offline sync ([spec: search3.md](https://github.com/opensubsonic/opensubsonic.github.io/blob/916f0804861c85b2fa019bc163d03629df275419/content/en/docs/Endpoints/search3.md)), and Navidrome recommends it. The order follows internal row order ([sql_search.go L76-80](https://github.com/navidrome/navidrome/blob/v0.66.0/persistence/sql_search.go#L76-L80)). *Inferred:* a scan during paging can shift pages, so check the scan state before and after.

**Signals that something changed**

| Signal | Tells you | Limits |
| --- | --- | --- |
| `getScanStatus.lastScan` | When a library scan last finished | Navidrome extra, not in the spec. Moves even if nothing changed |
| `getScanStatus.count` | Total Tracks | Misses edits, and an equal number of additions and removals |
| `getIndexes.lastModified` | When the last scan **started** | Moves before the changes are in |
| `getAlbumList2?type=newest` | Added albums | Misses edits, removals and Tracks added to old albums |
| `getPlaylists` `changed` | Playlist edits | |

Sources: [library_scanning.go L16-37](https://github.com/navidrome/navidrome/blob/v0.66.0/server/subsonic/library_scanning.go#L16-L37), [controller.go L109-126](https://github.com/navidrome/navidrome/blob/v0.66.0/scanner/controller.go#L109-L126), [scanner.go L151-152](https://github.com/navidrome/navidrome/blob/v0.66.0/scanner/scanner.go#L151-L152), [scanner.go L371-399](https://github.com/navidrome/navidrome/blob/v0.66.0/scanner/scanner.go#L371-L399), [browsing.go L33-60](https://github.com/navidrome/navidrome/blob/v0.66.0/server/subsonic/browsing.go#L33-L60), [spec: scanStatus.md](https://github.com/opensubsonic/opensubsonic.github.io/blob/916f0804861c85b2fa019bc163d03629df275419/content/en/docs/Responses/scanStatus.md).

- **No call lists what was edited or deleted**, and Tracks carry no "updated" time. Finding those needs a full comparison.
- Favourites, ratings and play counts do not move any of these. Read `getStarred2` again for favourites. Ratings and play counts only show in the item data.
- By default Navidrome watches the folders and scans at startup, with no timed scan ([configuration.go L1206-1210](https://github.com/navidrome/navidrome/blob/v0.66.0/conf/configuration.go#L1206-L1210)). So `lastScan` usually moves when files change or the server restarts.

*What the evidence favours:* poll `getScanStatus`. When `lastScan` moves and `scanning` is false, page through `search3` and compare. Treat an unexpected empty page as an error, not as deletions.

**IDs are mostly stable.** A Track or album ID survives rescans and file moves. Navidrome works out identity from MusicBrainz IDs, or from album, disc, track number and title ([docs: persistent-ids.md L36-50](https://github.com/navidrome/website/blob/9cb539749127f1607a27b0a6aa4df832dc6cad0d/content/en/docs/usage/configuration/persistent-ids.md?plain=1#L36-L50)). *Inferred:* changing those tags, or the server's ID settings, can produce new IDs, so a download or saved position must cope with an ID that is gone.

## Browser app on another origin

Source: [middlewares.go L92-107](https://github.com/navidrome/navidrome/blob/v0.66.0/server/middlewares.go#L92-L107), with [go-chi/cors v1.2.2](https://github.com/go-chi/cors/blob/v1.2.2/cors.go).

- **Any origin is allowed**, for all the methods needed and any request header. No server option changes this.
- **Credentials mode is off.** Cookies do not work across origins, so use an API key in the parameters. A request made with `credentials: "include"` fails.
- **Audio can feed the Web Audio API.** With `crossorigin="anonymous"`, the `*` answer lets the app process the sound, for example to apply ReplayGain (*inferred from the headers*).
- **Scripts can read only a few headers:** `X-Content-Duration`, `X-Total-Count`, `X-ND-Authorization` and the [browser's standard set](https://fetch.spec.whatwg.org/#cors-safelisted-response-header-name), such as `Content-Type` and `Content-Length`. They **cannot read** `Accept-Ranges`, `Content-Range`, `Retry-After` or `ETag`. So the documented check of `Accept-Ranges` before seeking does not work in a browser script. Use `getTranscodeDecision` instead.
- **Preflights.** Navidrome sets no cache time for them. Plain `GET`s and form `POST`s avoid them. The JSON `getTranscodeDecision` call needs one each time the short browser default runs out.
- **Reverse-proxy login does not work across origins.** Navidrome ignores the proxy's user header on such requests since v0.65.0 ([auth.go L193-234](https://github.com/navidrome/navidrome/blob/v0.66.0/server/auth.go#L193-L234)). A proxy that demands its own login would also block the app's calls.
- **HTTPS and HTTP do not mix.** A page served over HTTPS cannot call an HTTP Navidrome ([Mixed Content](https://www.w3.org/TR/mixed-content/)). The two need matching setups.
- **Serving both from one origin** through a proxy would remove the header and preflight limits. That is a deployment choice, not a requirement.

## Navidrome's native API

This is the API behind Navidrome's own web UI, under `/api`. Sources: [native_api.go L66-220](https://github.com/navidrome/navidrome/blob/v0.66.0/server/nativeapi/native_api.go#L66-L220), [auth.go L35-103](https://github.com/navidrome/navidrome/blob/v0.66.0/server/auth.go#L35-L103).

**What only it offers to a listener**

| Need | Native call |
| --- | --- |
| Move one Track in a playlist | `PUT /api/playlist/{id}/tracks/{pos}` with `insert_before` |
| Create or edit smart-playlist rules | `POST` or `PUT /api/playlist` with `rules` |
| Upload a playlist cover | `POST /api/playlist/{id}/image` |
| Find the playlists that hold a Track | `GET /api/song/{id}/playlists` |
| Save only the position or current index | `PUT /api/queue` ([queue.go L173-284](https://github.com/navidrome/navidrome/blob/v0.66.0/server/nativeapi/queue.go#L173-L284)) |
| Read listening history | `GET /api/scrobble` |
| Sort and filter long lists | `/api/song`, `/api/album`, `/api/artist` |
| Create an API key | `POST /api/player` |
| Live events | `GET /api/events` |

**Live events** are server-sent events for scan progress, changed items and the now-playing count ([server.go L195-203](https://github.com/navidrome/navidrome/blob/v0.66.0/server/server.go#L195-L203)). They report favourites, ratings and plays, but not queue saves. Each connection buffers a single event, and extra ones are dropped ([sse.go L277-285](https://github.com/navidrome/navidrome/blob/v0.66.0/server/events/sse.go#L277-L285)). They can prompt a check but cannot replace one. The browser's `EventSource` cannot send headers, so the token would go in the URL.

**Login.** `POST /auth/login` with username and password returns a token that lasts 48 hours by default and renews with each call ([auth.go L358-371](https://github.com/navidrome/navidrome/blob/v0.66.0/server/auth.go#L358-L371)). API keys do not work. The app would have to keep the password or stay in regular use, which gives up the main benefit of API keys.

**Is relying on it reasonable?**

- Navidrome's developer section documents the Subsonic, Jellyfin and v1 APIs, but **not this one**. No stability promise was found in the docs or the repository. That absence is the evidence; no source says "do not use it".
- It changes in ordinary releases. For example, v0.66.0 began rejecting request bodies over 1 MiB on most routes ([v0.66.0 release notes](https://github.com/navidrome/navidrome/releases/tag/v0.66.0)).
- Its planned successor, **API v1**, is off by default (`DevAPIv1`, [configuration.go L1275](https://github.com/navidrome/navidrome/blob/v0.66.0/conf/configuration.go#L1275)). The docs call it "not ready for implementation yet" ([docs: api-v1.md L10-14](https://github.com/navidrome/website/blob/9cb539749127f1607a27b0a6aa4df832dc6cad0d/content/en/docs/developers/api-v1.md?plain=1#L10-L14)). At v0.66.0 it covers library reading, not playlists or the queue ([paths](https://github.com/navidrome/navidrome/tree/v0.66.0/api/openapi/paths)).

*What the evidence favours:* build on the Subsonic API alone. Treat the native API as an optional extra that may break, with creating an API key once at setup as the strongest case for it.

## Spec and Navidrome compared

| Topic | Spec | Navidrome v0.66.0 |
| --- | --- | --- |
| Token/salt beside API keys | Recommends removing it | Still accepted |
| Errors 41, 42 and `helpUrl` | Defined | Never returned |
| `baseGain`, `fallbackGain` | Defined | Never set |
| Lyric line `end` | Version 2 | Not returned |
| `getSimilarSongs2` | Artist ID | Any item ID |
| `reportPlayback` after the Track ends | Wait 30 minutes | Drops it after about 5 seconds |
| `savePlayQueue` without `current` | Required if there are IDs | Accepted, uses the first Track |
| `download` | Original only | Can transcode, and can send a ZIP |
| `scrobble` position | Not defined | Optional `position`, in seconds |
| `getScanStatus` | `scanning`, `count` | Adds `lastScan`, `folderCount`, `scanType` and more |

## Minimum version

- **v0.65.0** is the first with API keys. It also fixes ten security vulnerabilities ([v0.65.0 release notes](https://github.com/navidrome/navidrome/releases/tag/v0.65.0)).
- **v0.66.0** fixes nine more, two rated High ([v0.66.0 release notes](https://github.com/navidrome/navidrome/releases/tag/v0.66.0)).
- Both are under a month old. Listeners on an older server would need the token/salt login, so supporting them is a decision for a later ticket.

## Open doubts to test on a real server

1. **The 10,000-parameter cap.** Save a queue and a playlist with 9,900 and 10,100 Tracks. Do the larger ones fail with error 0?
2. **Gapless by format.** Play a continuous album as original MP3, FLAC, AAC and Opus, then as Opus, FLAC and MP3 transcodes, on each playback engine.
3. **First play and cached play of a transcode.** Does the player notice that ranges become available, and does its reported length change?
4. **Queue contention.** Let two devices save every few seconds. Can a read ever see an empty queue? The save deletes and then inserts, and no transaction was seen around it.
5. **Full sync cost.** How long does paging through `search3` take on a library the size Soundfold expects, and which page size works best?
6. **Similar Tracks.** How long do calls take, and how often are they short, with the default agents and with Deezer off?
7. **ID changes.** Which edits change a Track's ID: title, track number, adding MusicBrainz IDs, or moving the file?
8. **Browser behaviour.** Do seeking, Web Audio and image caching work from another origin, on Chrome, Firefox and Safari? Does a browser on a public address prompt before reaching a home server?
9. **Creating an API key through the native login.** Does it work for a normal user, and what happens with single sign-on accounts?
10. **Events.** How often are native events dropped during a burst of changes?
