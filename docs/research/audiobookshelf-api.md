# Audiobookshelf v3 API

Research for [issue #7](https://github.com/Jcanotorr06/soundfold/issues/7). Read on 2026-12-23.

**Question.** What does the Audiobookshelf v3 API allow a third-party client to do, and where are the traps?

**How to read this**

- The evidence is the server source at tag [`v3.0.1`](https://github.com/audiobookshelf/audiobookshelf/tree/v3.0.1) (commit `a77c777`). Links written as `File.js:10-20` go to that tag.
- `web/...` links are the first-party [React web client v1.1.0](https://github.com/audiobookshelf/audiobookshelf-client-react/tree/v1.1.0). `app/...` links are the [mobile app](https://github.com/advplyr/audiobookshelf-app) at commit `4fd4e4f` (2026-11-19).
- The server repo now lives at `audiobookshelf/audiobookshelf`. Old `advplyr/audiobookshelf` links redirect.
- **Nothing here was run against a live server.** "Inference" marks a conclusion drawn from the code that no source states.
- Paths omit the server's base path, which is `/audiobookshelf` by default ([details](#cors-base-path-and-browser-limits)).

## Summary

A third-party client can do almost everything Soundfold's map asks for, with an ordinary account.

- **Signing in** works with username and password, giving a 1-hour access token and a rotating 30-day refresh token. An API key also works but only an admin can create one. OpenID works for native apps after an admin allows Soundfold's redirect address. It does not work for a browser app on another origin.
- **Playback** goes through a session: open it, stream direct files or HLS, report progress every few seconds, close it.
- **Offline progress** has a dedicated endpoint. Conflicts are settled by last write wins, on the device's clock. The server never keeps the furthest position and never asks.
- **Libraries** can be paged, sorted, filtered and searched, one library at a time. There is no "changed since" query.
- **Subscribing** needs an admin account at every step except searching the directory. This confirms the map's note.
- **A browser app on another origin** is blocked until an admin adds its origin to the server's settings. Serving both from one origin avoids that.
- **Speed** is not stored on the server at all, so speed per Book and per Show cannot follow the listener between devices.
- **Stability** is not promised. The API has no version number and its official description covers 31 paths.

## Traps

1. **Old tokens are gone.** v3 refuses the permanent `user.token` that older clients and docs use. [#5900](https://github.com/audiobookshelf/audiobookshelf/issues/5900) shows a third-party app that broke this week for this reason.
2. **Refresh tokens rotate on every use.** Save the new one before using it. The old one keeps working for 10 minutes. ([Signing in](#signing-in-with-a-password))
3. **`?token=` media addresses die after an hour**, including later range requests on the same file. Use session track addresses. ([Media addresses](#media-and-cover-addresses))
4. **Leaving out `supportedMimeTypes` forces a transcode.** ([Direct play](#direct-play-and-transcoding))
5. **Sessions live in server memory.** A restart loses them, and both sync and audio then return 404. The client must open a new session. ([Sessions](#playback-sessions))
6. **Live session sync has no conflict check.** An old session left open on one device overwrites newer progress from another. ([Conflicts](#how-conflicts-are-resolved))
7. **The first offline sync of a never-played Book is stamped with the server's current time**, so older sessions later in the batch lose their position. ([Offline](#progress-made-offline))
8. **`lastUpdate` is stored wrongly on servers not set to UTC**, which can let old progress beat new. ([Offline](#progress-made-offline))
9. **Reopening a finished Book discards the position you send** and resets it to 0. ([Direct writes](#writing-progress-directly))
10. **Bookmarks cannot point at an Episode**, and have no id or edit time. ([Bookmarks](#bookmarks))
11. **Adding a Show downloads nothing**, and Episodes not yet on the server are visible only to an admin. ([Subscribing](#subscribing-to-a-show))
12. **`maxEpisodesToKeep` deletes the listener's progress** with the old Episode. ([Automatic downloads](#automatic-downloads))
13. **Collections are shared and read-only** for ordinary accounts. ([Collections](#series-collections-and-playlists))
14. **Returned media paths omit the base path.** Prefix the address the listener entered. ([Base path](#base-path))
15. **`Authorization` works across origins today only because browsers don't enforce the Fetch standard here.** ([CORS](#cors))

## Signing in and tokens

### Checking the server first

`GET /status` needs no sign-in and returns `app`, `serverVersion`, `isInit`, `language`, `authMethods` and `authFormData` ([`Server.js:419-435`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/Server.js#L419-L435)). It is enough to reject servers older than v3 and to decide which sign-in options to show.

### Signing in with a password

| Step | Call | Notes |
|---|---|---|
| Sign in | `POST /login` `{username, password}` with header `x-return-tokens: true` | Returns `user.accessToken` and `user.refreshToken`. Without the header the refresh token comes only as an httpOnly cookie. [`Auth.js:283-315`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/Auth.js#L283-L315) |
| Refresh | `POST /auth/refresh` with header `x-refresh-token` | Returns a new pair. The header wins over a cookie. Failure is 401. [`Auth.js:318-346`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/Auth.js#L318-L346) |
| Validate | `POST /api/authorize` | Same payload as sign-in, without tokens. [`MiscController.js:329-332`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/controllers/MiscController.js#L329-L332) |
| Sign out | `POST /logout`, or `/logout?allDevices=1` | Here the **cookie** wins over the header. [`Auth.js:472-513`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/Auth.js#L472-L513) |

- Access tokens last 1 hour and refresh tokens 30 days. The admin can change both by environment variable ([`TokenManager.js:15-22`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/auth/TokenManager.js#L15-L22)).
  - **Sources conflict:** the announcement, [discussion #4460](https://github.com/audiobookshelf/audiobookshelf/discussions/4460), says 12 hours and 7 days. The tagged source is right. A client should read `exp` from the token rather than assume either.
- Every refresh rotates the refresh token ([`TokenManager.js:188-247`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/auth/TokenManager.js#L188-L247)). For 10 minutes the old token still returns the already-rotated one, so a lost response or two simultaneous refreshes are recoverable ([`TokenManager.js:344-388`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/auth/TokenManager.js#L344-L388)). Open PR [#5869](https://github.com/audiobookshelf/audiobookshelf/pull/5869) lists remaining races, so refreshing one at a time is safer.
- Bearer tokens must have type `access` and an expiry. Legacy tokens and refresh tokens are refused ([`TokenManager.js:81-87`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/auth/TokenManager.js#L81-L87), [`TokenManager.js:285-289`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/auth/TokenManager.js#L285-L289)).
- Signing out does not cancel an access token already issued. It works until it expires ([`TokenManager.js:255-309`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/auth/TokenManager.js#L255-L309); inference).
- Changing the password signs out the user's other sessions ([`TokenManager.js:436-473`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/auth/TokenManager.js#L436-L473)).
- Sign-in and refresh return the whole user, including **all** progress and bookmarks ([`Auth.js:85-94`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/Auth.js#L85-L94), [`User.js:593-623`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/models/User.js#L593-L623)). That is useful for a first sync, and heavy for an hourly refresh.
- A refresh always sets the cookie as well, even when the header was used ([`TokenManager.js:241`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/auth/TokenManager.js#L241)). On a client with a cookie jar, a leftover cookie could make sign-out end the wrong session (inference). Not sending cookies avoids it.
- Failed sign-ins are limited to 40 per 10 minutes, counted **for the whole server**, then return 429 ([`rateLimiterFactory.js:8-9`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/utils/rateLimiterFactory.js#L8-L9), [`rateLimiterFactory.js:85-121`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/utils/rateLimiterFactory.js#L85-L121)). The limit is configurable. Someone else's failures can therefore lock the listener out.

### API keys

- Creating, listing and deleting keys is admin-only ([`ApiKeyController.js:205-212`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/controllers/ApiKeyController.js#L205-L212)).
- A key acts as one chosen user, with that user's permissions. Expiry is optional. The full key is shown once, at creation ([`ApiKeyController.js:50-115`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/controllers/ApiKeyController.js#L50-L115)).
- A key is accepted wherever an access token is, including `?token=` and sockets ([`TokenManager.js:255-309`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/auth/TokenManager.js#L255-L309), [`SocketAuthority.js:284-341`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/SocketAuthority.js#L284-L341)), and needs no refresh.
- The v3.0.0 release notes point integrations that used legacy tokens [to API keys](https://github.com/audiobookshelf/audiobookshelf/releases/tag/v3.0.0).
- For Soundfold a key is a workable fallback, for example where OpenID can't be used, but an ordinary listener must ask the admin for it.

### OpenID

The native-app flow is authorization code with PKCE ([`OidcAuthStrategy.js:252-319`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/auth/OidcAuthStrategy.js#L252-L319)):

1. The app calls `GET /auth/openid?response_type=code&redirect_uri=…&code_challenge=…&code_challenge_method=S256` **without following redirects**, and reads the `Location` header.
2. It opens that address in the system browser.
3. The provider returns to the server's `/auth/openid/mobile-redirect`, which forwards `code` and `state` to the app's own address ([`OidcAuthStrategy.js:491-518`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/auth/OidcAuthStrategy.js#L491-L518)).
4. The app calls `GET /auth/openid/callback?state=…&code=…&code_verifier=…` and gets the same payload as sign-in, with both tokens ([`Auth.js:349-442`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/Auth.js#L349-L442)).

Conditions:

- Steps 1 and 4 must share a cookie jar. The server keeps the flow in a session cookie backed by memory ([`Server.js:349-360`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/Server.js#L349-L360)), and a missing session returns 400 ([`Auth.js:375-383`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/Auth.js#L375-L383)). The official app uses native HTTP calls for this ([`app/ServerConnectForm.vue:291-308`](https://github.com/advplyr/audiobookshelf-app/blob/4fd4e4f2e16983fad7d21d9b8ed46a293d88c238/components/connection/ServerConnectForm.vue#L291-L308), [`app/ServerConnectForm.vue:384-400`](https://github.com/advplyr/audiobookshelf-app/blob/4fd4e4f2e16983fad7d21d9b8ed46a293d88c238/components/connection/ServerConnectForm.vue#L384-L400)).
- The redirect address must be on the server's allow-list, which contains only `audiobookshelf://oauth` by default ([`ServerSettings.js:106`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/objects/settings/ServerSettings.js#L106)). An admin must add Soundfold's.
- The allow-list check accepts `scheme://host/path` with no port and no hyphen in the scheme ([`MiscController.js:727-744`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/controllers/MiscController.js#L727-L744)). A Windows loopback address such as `http://127.0.0.1:1234` is refused. A custom scheme on Windows would be accepted.
- The web flow requires a callback on the server's own origin ([`OidcAuthStrategy.js:526-561`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/auth/OidcAuthStrategy.js#L526-L561)), so **a browser app on another origin cannot use OpenID** (inference; it might work when both share one origin).

### Default permissions

An ordinary account can download, but cannot update, delete or upload, and does not see explicit content. An admin can also update and upload ([`User.js:166-180`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/models/User.js#L166-L180)). A signed-in client receives these flags on `user.permissions` and the account type on `user.type`, which is what decides whether to show Subscribing.

### Media and cover addresses

| What | Address | Sign-in needed |
|---|---|---|
| Cover | `/api/items/:id/cover?width=&height=&format=&ts=` | **None** |
| Author image | `/api/authors/:id/image` | **None** |
| Track, while a session is open | `/public/session/:sessionId/track/:index` | **None**; the session id is the secret |
| HLS, while a session is open | `/hls/:sessionId/output.m3u8` | **None** |
| Any file | `/api/items/:id/file/:ino` | Bearer header or `?token=` |
| File download | `/api/items/:id/file/:ino/download` | Same, plus the `download` permission |

- Open covers and session audio are stated policy: see the project's [security page](https://audiobookshelf.org/docs/contributing/security#no-authentication-on-image-retrieval) and [`Auth.js:21-39`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/Auth.js#L21-L39).
- Covers can be resized up to 4096 px. `ts` turns on a 24-hour browser cache, so pass the item's `updatedAt`. `raw=1` returns the original ([`LibraryItemController.js:402-439`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/controllers/LibraryItemController.js#L402-L439)).
- `?token=` is accepted on `/api` routes ([`Auth.js:115`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/Auth.js#L115)), but an access token there expires after an hour and also lands in proxy logs.
- The first-party clients stream through `/public/session/…` ([`web/AudioTrack.ts:27-35`](https://github.com/audiobookshelf/audiobookshelf-client-react/blob/v1.1.0/src/lib/player/AudioTrack.ts#L27-L35), [`app/PlaybackSession.kt:193-207`](https://github.com/advplyr/audiobookshelf-app/blob/4fd4e4f2e16983fad7d21d9b8ed46a293d88c238/android/app/src/main/java/com/audiobookshelf/app/data/PlaybackSession.kt#L193-L207)). [`SessionController.js:279-330`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/controllers/SessionController.js#L279-L330) serves it.

## Playback and progress

### Playback sessions

**Open.** `POST /api/items/:id/play` for a Book, or `/play/:episodeId` for an Episode:

```json
{
  "deviceInfo": { "deviceId": "stable-uuid", "clientName": "…", "clientVersion": "…" },
  "supportedMimeTypes": ["audio/mpeg", "audio/mp4", "audio/ogg", "audio/flac"],
  "mediaPlayer": "…",
  "forceDirectPlay": false,
  "forceTranscode": false
}
```

- The response has the session `id`, `currentTime` to resume at, `playMethod`, `audioTracks`, `chapters`, `duration`, display names and the full library item ([`PlaybackSession.js:86-116`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/objects/PlaybackSession.js#L86-L116)).
- `playMethod` is 0 direct play, 1 direct stream, 2 transcode or 3 local ([`constants.js:29-34`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/utils/constants.js#L29-L34)).
- The resume point is the server's progress, or 0 if finished ([`PlaybackSessionManager.js:342-351`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/managers/PlaybackSessionManager.js#L342-L351)).
- Opening a session closes any other open session for the same user **and device** ([`PlaybackSessionManager.js:331-336`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/managers/PlaybackSessionManager.js#L331-L336)). Send a stable `deviceId`; without one every play registers a new device ([`PlaybackSessionManager.js:60-72`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/managers/PlaybackSessionManager.js#L60-L72)).

**Sync.** `POST /api/session/:id/sync` with `{currentTime, timeListened}`.

- `timeListened` is the seconds listened **since the last sync**. The server adds it up ([`PlaybackSession.js:238-249`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/objects/PlaybackSession.js#L238-L249)).
- The web client first syncs after 20 seconds of listening, then every 10 ([`web/usePlaybackSession.ts`](https://github.com/audiobookshelf/audiobookshelf-client-react/blob/v1.1.0/src/hooks/usePlaybackSession.ts)).

**Close.** `POST /api/session/:id/close`, with the same body to save a last position. An empty body writes no progress ([`SessionController.js:178-182`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/controllers/SessionController.js#L178-L182)).

**Lifetime.**

- Sessions are held in memory ([`PlaybackSessionManager.js:26`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/managers/PlaybackSessionManager.js#L26)). A restart loses them.
- A nightly job drops sessions with no listening for 36 hours ([`PlaybackSessionManager.js:506-514`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/managers/PlaybackSessionManager.js#L506-L514), [`CronManager.js:42-50`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/managers/CronManager.js#L42-L50)).
- When a session is gone, sync and audio return 404. [#5612](https://github.com/audiobookshelf/audiobookshelf/issues/5612) shows clients looping on that 404 after a long pause. A contributor there says handling the new session id is likely the client's job. This matters for a **Parked** Book.

### How conflicts are resolved

| Write | Rule |
|---|---|
| `session/:id/sync` and `/close` | **Always overwrites.** No time comparison. [`PlaybackSessionManager.js:390-429`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/managers/PlaybackSessionManager.js#L390-L429) |
| `session/local`, `session/local-all` | Newest `updatedAt` wins, comparing the device's time with the server's. [`PlaybackSessionManager.js:246-278`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/managers/PlaybackSessionManager.js#L246-L278) |
| `PATCH /api/me/progress/…` | **Always overwrites**, even if `lastUpdate` is older. [`MediaProgress.js:190-277`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/models/MediaProgress.js#L190-L277) |

The server never merges by furthest position and never reports a conflict beyond `progressSynced: false`. A client that wants to ask the listener, or to refuse a stale write, must read progress first and compare.

Open PR [#5867](https://github.com/audiobookshelf/audiobookshelf/pull/5867) would add a time check to live sync. It is not in v3.0.1.

### Progress made offline

`POST /api/session/local-all` with `{sessions: […], deviceInfo}` returns one result per session: `{id, success, progressSynced, error?, statusCode?}` ([`PlaybackSessionManager.js:103-118`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/managers/PlaybackSessionManager.js#L103-L118)). `POST /api/session/local` takes one.

- The client creates each session with its own UUID. The official app sends `id`, `libraryItemId`, `episodeId`, `mediaType`, `duration`, `playMethod`, `startedAt`, `updatedAt`, `timeListening`, `currentTime` and display fields ([`app/ApiHandler.kt:622-640`](https://github.com/advplyr/audiobookshelf-app/blob/4fd4e4f2e16983fad7d21d9b8ed46a293d88c238/android/app/src/main/java/com/audiobookshelf/app/server/ApiHandler.kt#L622-L640)).
- `timeListening` is a **total** here, unlike live sync. Sending the same id again replaces the earlier values, so retries are safe ([`PlaybackSessionManager.js:224-238`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/managers/PlaybackSessionManager.js#L224-L238)).
- If the server's progress is newer, the position is ignored but the listening time is still recorded ([`PlaybackSessionManager.js:248-264`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/managers/PlaybackSessionManager.js#L248-L264)).
- Sessions are handled one after another in the order sent ([`PlaybackSessionManager.js:108-113`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/managers/PlaybackSessionManager.js#L108-L113)).
- v3 checks that the user can still open the library ([`PlaybackSessionManager.js:149-157`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/managers/PlaybackSessionManager.js#L149-L157)).

Three weaknesses:

1. **Device clock.** `updatedAt` is the device's. A clock set ahead wins until real time catches up; one set behind loses (inference).
2. **New progress ignores the device's time.** If the Book has no progress yet, the row is stamped with the server's current time ([`User.js:813-839`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/models/User.js#L813-L839); open bug [#5701](https://github.com/audiobookshelf/audiobookshelf/issues/5701)). Later sessions in the same batch look older and lose their position.
3. **Time zone.** Updating existing progress stores `updatedAt` in the server's local time ([`MediaProgress.js:257-274`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/models/MediaProgress.js#L257-L274)). The open report [#5891](https://github.com/audiobookshelf/audiobookshelf/issues/5891) says servers behind UTC then read it back hours early, so an older session can overwrite newer progress. On servers ahead of UTC only sorting is wrong. A fix is open as [#5892](https://github.com/audiobookshelf/audiobookshelf/pull/5892).

Weaknesses 2 and 3 pull in opposite directions: newest-first order avoids 2 but is unsafe under 3 (inference). What the evidence favours is to send the batch, read the progress back, and correct it with a `PATCH` if the final position is wrong.

The JSON limit is 10 MB ([`Server.js:387`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/Server.js#L387)). [#4755](https://github.com/audiobookshelf/audiobookshelf/issues/4755) reports 413 errors at 266 KB with no settled cause, so small batches without embedded chapter lists are safer.

### Writing progress directly

- `PATCH /api/me/progress/:libraryItemId[/:episodeId]` accepts `duration`, `currentTime`, `progress`, `isFinished`, `hideFromContinueListening`, `finishedAt` and `lastUpdate` ([`MediaProgress.js:190-277`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/models/MediaProgress.js#L190-L277)). It is the way to mark something finished or unfinished.
- `PATCH /api/me/progress/batch/update` takes an array. It returns 200 even when some entries fail ([`MeController.js:297-319`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/controllers/MeController.js#L297-L319)).
- It records no listening time and does not send the progress socket event ([#4977](https://github.com/audiobookshelf/audiobookshelf/issues/4977)). A contributor there recommends sessions for continuous updates.
- Setting `isFinished: false` on something finished resets the position to 0 and drops any `currentTime` in the same request ([`MediaProgress.js:198-205`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/models/MediaProgress.js#L198-L205)). Send the position in a second request. A fix is open as [#5851](https://github.com/audiobookshelf/audiobookshelf/pull/5851).
- The server marks things finished by itself, by default with under 10 seconds left. The admin sets this per library ([`MediaProgress.js:224-253`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/models/MediaProgress.js#L224-L253), [`Library.js:55-80`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/models/Library.js#L55-L80)).
- Reading: `GET /api/me/progress` for everything, or `GET /api/me/progress/:libraryItemId[/:episodeId]`. There is no "since" option. Deleting uses the **progress** id, not the item id ([`MeController.js:239-265`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/controllers/MeController.js#L239-L265)).

A progress record holds `id`, `libraryItemId`, `episodeId`, `duration`, `progress` (0 to 1), `currentTime`, `isFinished`, `hideFromContinueListening`, `lastUpdate`, `startedAt` and `finishedAt` ([`MediaProgress.js:155-176`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/models/MediaProgress.js#L155-L176)).

## Data shapes

Dates are epoch milliseconds. Positions and durations are seconds, with decimals. Items come in three sizes: minified (lists), plain, and expanded ([`LibraryItem.js:987-1063`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/models/LibraryItem.js#L987-L1063)).

### Books, files and chapters

- `GET /api/items/:id?expanded=1&include=progress` returns one Book in full ([`LibraryItemController.js:71-102`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/controllers/LibraryItemController.js#L71-L102)).
- `POST /api/items/batch/get {libraryItemIds}` returns several. One id the user can't open fails the whole call with 403 ([`LibraryItemController.js:746-761`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/controllers/LibraryItemController.js#L746-L761)).
- **Minified** has counts, duration, size and joined strings: `authorName`, `narratorName`, `seriesName`. **Expanded** has arrays: `authors [{id,name}]`, `series [{id,name,sequence}]`, `narrators [string]`, plus `tracks` and `chapters` ([`Book.js:571-709`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/models/Book.js#L571-L709)).
- **A multi-file Book is one timeline.** Each entry in `tracks` has `index`, `startOffset`, `duration`, `mimeType`, `codec`, `ino` and `contentUrl` ([`Book.js:293-303`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/models/Book.js#L293-L303)). Progress, chapters and bookmarks all use the whole-Book position; the client works out which file it falls in.
- **Chapters** are `{id, start, end, title}` on the same whole-Book timeline and don't have to line up with files.

### Series, collections and playlists

- **Series**: `id`, `name`, `description`, `addedAt`, `updatedAt`, `libraryId` ([`Series.js:178-196`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/models/Series.js#L178-L196)). A Book's place is `sequence`, which is text (it can be `1.5` or empty) and lives on the Book.
- **Collections** hold Books only, in order, and are **shared by everyone with the library**. Creating or editing needs the `update` permission and deleting needs `delete` ([`CollectionController.js:437-460`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/controllers/CollectionController.js#L437-L460)), so ordinary accounts can only read them. Responses embed every Book in full, and paging is done in memory ([`LibraryController.js:820-850`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/controllers/LibraryController.js#L820-L850)).
- **Playlists** belong to one user, hold Books or Episodes, and need no special permission ([`PlaylistController.js:29-60`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/controllers/PlaylistController.js#L29-L60), [`PlaylistController.js:587-600`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/controllers/PlaylistController.js#L587-L600)). They are the only list an ordinary listener can edit.

### Shows and Episodes

- A Show is one library item. Its expanded form embeds **all** its Episodes, with no paging ([`Podcast.js:431-495`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/models/Podcast.js#L431-L495)).
- An Episode has `id`, `libraryItemId`, `title`, `season`, `episode`, `episodeType`, `description`, `publishedAt`, `chapters`, `enclosure`, `duration`, `size` and one `audioTrack` ([`PodcastEpisode.js:184-238`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/models/PodcastEpisode.js#L184-L238)).
- **Only Episodes already downloaded to the server exist in the API.** Others appear only in the admin-only feed call.
- Nothing plays the next Episode for you. The client orders Episodes itself.

### Bookmarks

- A bookmark is `{libraryItemId, time, title, createdAt}`, identified by item and time ([`User.js:855-927`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/models/User.js#L855-L927)).
- `POST` and `PATCH /api/me/item/:id/bookmark {time, title}`, `DELETE /api/me/item/:id/bookmark/:time`, `GET /api/me/bookmarks` ([`MeController.js:123-146`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/controllers/MeController.js#L123-L146), [`MeController.js:327-424`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/controllers/MeController.js#L327-L424)). A title is required.
- There is **no Episode id**. A bookmark in an Episode can only be saved against the Show, where it is ambiguous. Writing the Episode id into the title would be a workaround other clients won't understand.
- There is no edit time or deletion record, so bookmarks changed on two devices while offline can't be merged with certainty.

### Speed

The server stores no playback speed. A search of `server/` for `playbackRate` and `playbackSpeed` finds nothing. The web client keeps one speed for everything in the browser ([`web/usePlayerSettings.ts`](https://github.com/audiobookshelf/audiobookshelf-client-react/blob/v1.1.0/src/hooks/usePlayerSettings.ts)), and the mobile app does the same on the phone ([`app/MediaManager.kt:106-142`](https://github.com/advplyr/audiobookshelf-app/blob/4fd4e4f2e16983fad7d21d9b8ed46a293d88c238/android/app/src/main/java/com/audiobookshelf/app/media/MediaManager.kt#L106-L142)). Speed per Book and per Show is possible in Soundfold only as device storage.

## Streaming and downloads

### Direct play and transcoding

- The server plays directly when `forceDirectPlay` is set, or when **every** file's type is in `supportedMimeTypes`. Without that list it transcodes ([`PlaybackSessionManager.js:338`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/managers/PlaybackSessionManager.js#L338), [`Book.js:278-284`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/models/Book.js#L278-L284)).
- Types follow the file extension: M4B and M4A are `audio/mp4`, MP3 `audio/mpeg`, OGG and OPUS `audio/ogg`, FLAC `audio/flac` ([`constants.js:36-58`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/utils/constants.js#L36-L58)). Extensions say nothing about the codec inside, so an M4B with an unusual codec can pass this check and still fail to play.
- Transcoding produces HLS with 6-second MPEG-TS segments at `/hls/:sessionId/output.m3u8`. Most formats are only repackaged; FLAC, Opus, WMA and a few others become AAC ([`Stream.js`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/objects/Stream.js)).
- The playlist lists every segment at once, but unmade ones return 404. A far seek restarts the transcode and sends the `stream_reset` socket event ([`HlsRouter.js:51-98`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/routers/HlsRouter.js#L51-L98)). An HLS player must retry on 404, and a client without a socket won't learn about the restart.
- Direct play is therefore the simpler path. The evidence favours sending an accurate type list and treating HLS as a fallback.

### Range requests

Audio is served with Express `sendFile` ([`SessionController.js:329`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/controllers/SessionController.js#L329), [`LibraryItemController.js:1021`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/controllers/LibraryItemController.js#L1021)), which [uses the `send` library](https://github.com/expressjs/express/blob/4.x/lib/response.js). That library [accepts range requests by default](https://github.com/pillarjs/send#acceptranges), so seeking and resumed downloads should work. Proxy logs in [#5612](https://github.com/audiobookshelf/audiobookshelf/issues/5612) show 206 responses. With the optional `USE_X_ACCEL` setting the reverse proxy serves the file instead, and ranges depend on it.

### Downloading files

- Download each file with `/api/items/:id/file/:ino/download`. It needs the `download` permission, which ordinary accounts have by default ([`LibraryItemController.js:1091-1128`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/controllers/LibraryItemController.js#L1091-L1128)). The official app does this ([`app/AbsDownloader.kt:207`](https://github.com/advplyr/audiobookshelf-app/blob/4fd4e4f2e16983fad7d21d9b8ed46a293d88c238/android/app/src/main/java/com/audiobookshelf/app/plugins/AbsDownloader.kt#L207)).
- `/api/items/:id/download` builds a zip on the fly for a folder ([`LibraryItemController.js:170-198`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/controllers/LibraryItemController.js#L170-L198)), so it is a poor fit for resumable downloads (inference).
- `ino` is the file's inode number. Replacing or moving a file can change it (inference), so a client should refresh the item before resuming an old download.
- A background download can outlive the 1-hour access token. The downloader must be able to refresh.

## Browsing large libraries

### Lists and paging

`GET /api/libraries` lists the libraries; each has a `mediaType` of `book` or `podcast`. Everything else is **per library**. There is no search or home across libraries.

`GET /api/libraries/:id/items?limit=&page=&sort=&desc=1&filter=&collapseseries=1` ([`LibraryController.js:606-641`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/controllers/LibraryController.js#L606-L641)):

- `page` starts at 0. A missing or zero `limit` returns **everything**.
- Results are always minified.
- `filter` is `<group>.<base64 value>`. Groups include genres, tags, series, authors, narrators, progress and languages.
- Books sort by date added, title, author, duration, year, progress and others ([`libraryItemsBookFilters.js:257-304`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/utils/queries/libraryItemsBookFilters.js#L257-L304)).

Separate calls cover series, authors, narrators, collections, playlists and `filterdata` ([`ApiRouter.js:76-98`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/routers/ApiRouter.js#L76-L98)).

### Keeping a local copy up to date

There is **no sort by `updatedAt`, no "since" filter and no list of deletions**. A client can:

1. page through the minified list and compare `updatedAt` for each item, treating missing ids as deleted; and
2. apply socket events while connected.

Every reconnect needs step 1 again, because missed events are not replayed (inference: no replay code found).

### Home shelves

`GET /api/libraries/:id/personalized?limit=10` returns shelves as `{id, label, labelStringKey, type, entities, total}` and leaves out empty ones ([`LibraryItem.js:370-580`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/models/LibraryItem.js#L370-L580)).

- **Book library:** `continue-listening`, `continue-reading`, `continue-series`, `recently-added`, `recent-series`, `discover`, `listen-again`, `read-again`, `newest-authors`.
- **Show library:** `continue-listening`, `newest-episodes`, `recently-added`, `listen-again`. An entry's Episode is in `recentEpisode`.
- Results are cached for up to 30 minutes and cleared on changes ([`ApiCacheManager.js`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/managers/ApiCacheManager.js)). An open report says every progress save clears the whole cache, and measures about 1.1 seconds uncached for 4,800 Books ([#5893](https://github.com/audiobookshelf/audiobookshelf/issues/5893)).

### Continue listening

- `GET /api/me/items-in-progress?limit=25` is the one call that spans libraries. It **ignores** `hideFromContinueListening`, so filter the results ([`MeController.js:485-524`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/controllers/MeController.js#L485-L524)).
- Hiding is `GET /api/me/progress/:id/remove-from-continue-listening`: a GET that changes data, so nothing should prefetch it ([`MeController.js:570-590`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/controllers/MeController.js#L570-L590)). New progress un-hides it ([`MediaProgress.js:219-222`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/models/MediaProgress.js#L219-L222)).
- `GET /api/libraries/:id/recent-episodes?limit=&page=` lists unfinished Episodes, newest first ([`LibraryController.js:1289-1305`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/controllers/LibraryController.js#L1289-L1305)).

### Search

`GET /api/libraries/:id/search?q=&limit=12` ([`LibraryController.js:965-978`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/controllers/LibraryController.js#L965-L978)):

- Book library: `book`, `series`, `authors`, `narrators`, `tags`, `genres`.
- Show library: `podcast`, `episodes`, `tags`, `genres`.
- It has a limit but no paging. Searching both kinds means one call per library.

## Real-time events

The server uses socket.io 4 at `/socket.io` and at `<base>/socket.io`, and accepts any origin ([`SocketAuthority.js:165-185`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/SocketAuthority.js#L165-L185)).

1. Connect, then emit `auth` with an access token or API key.
2. Wait for `init`, or `auth_failed` with a message ([`SocketAuthority.js:284-377`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/SocketAuthority.js#L284-L377)).
3. Do this again on every reconnect, with a fresh token.

| Event | Meaning |
|---|---|
| `user_item_progress_updated` | Progress from a live or offline session, on any device. Includes `sessionId`, so a client can ignore its own. [`PlaybackSessionManager.js:419-424`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/managers/PlaybackSessionManager.js#L419-L424) |
| `user_updated` | The whole user. Sent after a direct progress write or a bookmark change. [`MeController.js:275-288`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/controllers/MeController.js#L275-L288) |
| `user_session_closed` | A playback session closed. |
| `item_added`, `item_updated`, `items_added`, `items_updated` | Full expanded items. [`SocketAuthority.js:115-145`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/SocketAuthority.js#L115-L145) |
| `item_removed` | `{id, libraryId}`. [`ApiRouter.js:408-415`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/routers/ApiRouter.js#L408-L415) |
| `episode_added`, `episode_download_queued`, `episode_download_started`, `episode_download_finished` | Episodes arriving on the server. [`PodcastManager.js:269-272`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/managers/PodcastManager.js#L269-L272) |
| `series_*`, `author_*`, `collection_*`, `playlist_*`, `library_*` | Changes to each. |
| `stream_open`, `stream_progress`, `stream_ready`, `stream_reset` | Transcode state. |

- v3 sends item events only to users who can open the library ([v3.0.0 notes](https://github.com/audiobookshelf/audiobookshelf/releases/tag/v3.0.0)).
- A client that listens only for `user_item_progress_updated` will miss direct writes. Listen for `user_updated` too.
- Phones drop sockets in the background. Logs in [#5612](https://github.com/audiobookshelf/audiobookshelf/issues/5612) show it. Treat events as a hint, and re-read progress before resuming.

## Subscribing to a Show

### Steps and the account they need

| Step | Call | Account |
|---|---|---|
| Search the directory (iTunes) | `GET /api/search/podcast?term=&country=` | **Any** [`SearchController.js:141-156`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/controllers/SearchController.js#L141-L156) |
| Find a library and folder | `GET /api/libraries` | **Any** [`LibraryController.js:188-215`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/controllers/LibraryController.js#L188-L215) |
| See which Shows are already added | `GET /api/libraries/:id/podcast-titles` | Admin [`LibraryController.js:1392-1400`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/controllers/LibraryController.js#L1392-L1400) |
| Read a feed and its Episodes | `POST /api/podcasts/feed {rssFeed}` | Admin [`PodcastController.js:450-466`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/controllers/PodcastController.js#L450-L466) |
| **Add the Show** | `POST /api/podcasts` | Admin [`PodcastController.js:290-439`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/controllers/PodcastController.js#L290-L439) |
| Download chosen Episodes | `POST /api/podcasts/:id/download-episodes` | Admin, who must also have `update` (on by default) [`PodcastController.js:617-630`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/controllers/PodcastController.js#L617-L630), [`PodcastController.js:1006-1012`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/controllers/PodcastController.js#L1006-L1012) |
| Check for new Episodes now | `GET /api/podcasts/:id/checknew` | Admin [`PodcastController.js:534-551`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/controllers/PodcastController.js#L534-L551) |
| Clear the download queue | `GET /api/podcasts/:id/clear-queue` | Admin [`PodcastController.js:561-570`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/controllers/PodcastController.js#L561-L570) |
| Import OPML | `POST /api/podcasts/opml/parse`, `/opml/create` | Admin [`PodcastController.js:476-524`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/controllers/PodcastController.js#L476-L524) |
| See the download queue | `GET /api/podcasts/:id/downloads` | **Any** [`PodcastController.js:578-584`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/controllers/PodcastController.js#L578-L584) |
| Change automatic downloads | `PATCH /api/items/:id/media` | Anyone with `update`, which admins have by default [`LibraryItemController.js:1238-1264`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/controllers/LibraryItemController.js#L1238-L1264) |
| Delete a Show or Episode | `DELETE /api/items/:id`, `/api/podcasts/:id/episode/:episodeId` | Anyone with `delete`; an admin account **lacks it by default**, only root has it [`User.js:166-180`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/models/User.js#L166-L180) |

"Admin" means account type `admin` or `root`. A permission for ordinary accounts has been requested since 2022 and is still open: [#1258](https://github.com/audiobookshelf/audiobookshelf/issues/1258).

### Adding

- Search results carry `title`, `artistName`, `cover`, `feedUrl`, `genres`, `trackCount` and `explicit` ([`iTunes.js:184-200`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/providers/iTunes.js#L184-L200)).
- The add request is `{libraryId, folderId, path, media: {metadata: {title, author, feedUrl, imageUrl, description, itunesId, …}, autoDownloadEpisodes, autoDownloadSchedule}}`.
- **The client chooses the folder on the server's disk.** `path` must be a full path inside the library folder. The web client joins the folder's path and a cleaned-up title ([`web/NewPodcastModal.tsx:116-124`](https://github.com/audiobookshelf/audiobookshelf-client-react/blob/v1.1.0/src/components/modals/NewPodcastModal.tsx#L116-L124)). A path already in use returns 400.
- `maxEpisodesToKeep` and `maxNewEpisodesToDownload` are ignored on creation and always start at 0 (keep all) and 3 ([`Podcast.js:111-115`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/models/Podcast.js#L111-L115)). Set them with a second call to `PATCH /api/items/:id/media`. A fix is open as [#5885](https://github.com/audiobookshelf/audiobookshelf/pull/5885).

### Automatic downloads

- Adding a Show downloads **no Episodes**, even with automatic downloads on. The first check looks only for Episodes published after the Show was added ([`PodcastManager.js:341-352`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/managers/PodcastManager.js#L341-L352), [`Podcast.js:113`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/models/Podcast.js#L113)).
- Later checks look for Episodes newer than the **newest one held**, up to `maxNewEpisodesToDownload` (0 means no limit) ([`PodcastManager.js:417-422`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/managers/PodcastManager.js#L417-L422)). Two effects follow (inference):
  - Downloading one old Episode first makes the next check fetch newer ones.
  - If more than three came out between checks, the first three in the feed are taken. When the feed lists newest first, the older ones are then skipped for good.
- The default schedule is hourly, and each Show can have its own.
- With automatic downloads off, new Episodes never arrive unless an admin asks for them.
- Repeated feed failures turn automatic downloads off, by default after 24 ([`PodcastManager.js:355-368`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/managers/PodcastManager.js#L355-L368)).
- `maxEpisodesToKeep` deletes the oldest Episode after an automatic download, along with **every listener's progress** on it and its playlist entries ([`PodcastManager.js:238-260`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/managers/PodcastManager.js#L238-L260)).

So "Subscribe" in Soundfold is really three calls: read the feed, add the Show with automatic downloads on, and download whichever existing Episodes the listener wants.

## CORS, base path and browser limits

### CORS

By default the server answers cross-origin requests only for covers and ebooks, and only from `http://localhost` and `capacitor://localhost` ([`Server.js:330-341`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/Server.js#L330-L341)). To let a browser app in, an admin must add its exact origin to `allowedOrigins`, in the web settings or through `PATCH /api/settings` ([`MiscController.js:183-210`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/controllers/MiscController.js#L183-L210)). Setting `ALLOW_CORS=1` on the server allows every origin.

Once allowed, it covers every route, including `/login`, `/hls` and `/public`. The rest depends on how the app sends requests:

- **Don't send cookies.** With credentials included, the server's `Access-Control-Allow-Headers: *` is taken literally and JSON or custom headers fail the preflight ([Fetch standard](https://fetch.spec.whatwg.org/#http-new-header-syntax)). The refresh cookie is also `SameSite=Lax` ([`TokenManager.js:65-73`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/auth/TokenManager.js#L65-L73)), so it isn't sent from another site.
- **So use headers:** `x-return-tokens` at sign-in, then `Authorization` and `x-refresh-token`. A third-party web client author reached the same answer in [#4784](https://github.com/audiobookshelf/audiobookshelf/issues/4784). The refresh token is then readable by any script on the page.
- **A risk for later:** the Fetch standard says `*` [does not cover `Authorization`](https://fetch.spec.whatwg.org/#cors-non-wildcard-request-header-name). [MDN's compatibility data](https://github.com/mdn/browser-compat-data/blob/main/http/headers/Access-Control-Allow-Headers.json) shows Chrome and Safari don't enforce this and Firefox does so only behind a setting. If that changes, cross-origin sign-in breaks until the server lists the header by name.
- Plain `<audio>` and `<img>` don't need CORS. HLS in JavaScript and Web Audio processing do.
- An app served over HTTPS can't call a server on plain HTTP, because browsers block mixed content (general browser behaviour, not researched here).

**Serving both from one origin** removes all of this, including the OpenID limit in principle. Soundfold's Docker image could do it by proxying to the Audiobookshelf server. The evidence favours that as the default, but the choice belongs to a later ticket.

### Base path

- The default is `/audiobookshelf`. An admin can change it with `ROUTER_BASE_PATH`, and an empty value means none ([v3.0.0 notes](https://github.com/audiobookshelf/audiobookshelf/releases/tag/v3.0.0)).
- The server adds the base path to any request that lacks it ([`Server.js:371-381`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/Server.js#L371-L381)), so both forms work when talking to it directly. A reverse proxy in front may pass only one.
- `contentUrl` values and HLS paths come back **without** it ([`Book.js:293-303`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/models/Book.js#L293-L303)). Always join them to the address the listener entered.
- `/internal-api/*` belongs to the web client. Don't use it.

## Stability and versioning

- **There is no API version**, in the address or in a header.
- The official OpenAPI file is marked `0.1.0` and covers 31 paths. It leaves out sign-in, `me`, play, sessions, search and sockets ([`docs/openapi.json`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/docs/openapi.json)).
- [api.audiobookshelf.org](https://api.audiobookshelf.org/) is out of date. Its [repo](https://github.com/audiobookshelf/audiobookshelf-api-docs) last changed in July 2025, before v3. A contributor calls it unmaintained and says using it causes mistakes ([#4977](https://github.com/audiobookshelf/audiobookshelf/issues/4977)).
- The serialisers are named "old" (`toOldJSON`), which suggests the shapes are meant to change some day (inference).
- Behaviour changes in minor releases. For example, [v2.39.0](https://github.com/audiobookshelf/audiobookshelf/releases/tag/v2.39.0) changed sign-in limits.
- The one large break, removing legacy tokens, was announced about 17 months ahead in [#4460](https://github.com/audiobookshelf/audiobookshelf/discussions/4460).
- I found no written compatibility promise. I searched discussions and docs, but not exhaustively.
- v3 is days old: [v3.0.0](https://github.com/audiobookshelf/audiobookshelf/releases/tag/v3.0.0) came out on 2026-12-20 and [v3.0.1](https://github.com/audiobookshelf/audiobookshelf/releases/tag/v3.0.1) on 2026-12-22. Several fixes cited here are open pull requests, so recheck these findings before building on them.

What the evidence favours: read `serverVersion` from `/status`, set a minimum version, validate responses at the edge, and tolerate unknown or missing fields.

## Open doubts to test on a real server

1. **Offline sync order.** Send several past sessions for a Book with no progress. Does only the first position stick, as the code suggests?
2. **Time zone.** Set the server's `TZ` behind UTC and repeat [#5891](https://github.com/audiobookshelf/audiobookshelf/issues/5891). Can an older offline session overwrite newer progress?
3. **Cross-origin sign-in.** With `allowedOrigins` set, do sign-in, refresh, `Authorization`, HLS and sockets work in current Chrome, Firefox and Safari?
4. **Same-origin proxy.** Do sockets, range requests, HLS and OpenID work through a proxy with a different base path?
5. **OpenID on Android and Windows.** Can Expo and the Windows shell make the first call without following redirects and keep its cookies for the last call? Does a custom scheme pass the allow-list?
6. **Cookies on React Native.** Does a refresh leave a cookie behind that changes how sign-out behaves?
7. **Range requests** on `/public/session/…`, on `/file/:ino/download`, and with `USE_X_ACCEL`.
8. **Long pauses.** Leave a session Parked for over 36 hours, and separately restart the server. Is 404 the only signal?
9. **HLS.** How do ExoPlayer and hls.js cope with the 404s for segments not made yet?
10. **Payload sizes.** How large are the sign-in response, a Show with 1,000 Episodes, and a page of 100 Books on a real library?
11. **413 errors** on offline sync ([#4755](https://github.com/audiobookshelf/audiobookshelf/issues/4755)): is the 10 MB limit really in force?
12. **Automatic downloads.** Are Episodes beyond `maxNewEpisodesToDownload` skipped for good?
