# Connecting Sources

How a listener signs in to each server, keeps that sign-in, and disconnects.

## Signing in

With no Source connected, Soundfold opens its **welcome**: the [wordmark](visual-design.md#wordmark), "All your audio, together." and one card for each server. Both cards look alike, and say "Music" and "Audiobooks & podcasts" instead of Library names, because someone new hasn't met those. A card opens that server's form. The back button there, or Android's own, returns to the cards. The [prototype](https://github.com/Jcanotorr06/soundfold/tree/prototype/onboarding-settings/prototypes/onboarding-settings) shows both.

- **Signing in again.** With one remembered Source, its form opens directly, titled "Sign in again to Navidrome". With both, the welcome says "Welcome back." and the cards show the account names. In the browser this happens on every reload.
- **The form** has the server address, then **API key** or **Password** for Navidrome, and the fields for that choice. Errors appear directly above **Connect**, which stays grey until the fields are filled in.
- **In a wide window,** both are one narrow, centered column.

After the first successful connection, open Home. Home, Search and Library show the Mediums supplied by the connected Sources. The listener can connect the second Source in [Settings](screens.md#settings), with the same form. It goes back to Settings once connected. Each install can connect to one Navidrome account and one Audiobookshelf account.

- **Navidrome 0.65.0 or later.** Recommend an API key created under **Players & API keys**, with a separate key per install. Also offer a username and password. Use OpenSubsonic's token-and-salt authentication for the password option, with a fresh salt for each request. [Navidrome authentication](https://navidrome.org/docs/developers/subsonic-api/#authentication) · [OpenSubsonic authentication](https://opensubsonic.github.io/docs/api-reference/#authentication)
- **Audiobookshelf v3 or later.** Sign in with a local username and password, discard the password after sign-in, and use the server's access and rotating refresh tokens. Defer OpenID Connect. [Audiobookshelf token flow](https://github.com/advplyr/audiobookshelf/discussions/4460)
- **Server addresses.** Prefer HTTPS and validate server certificates. An address typed without a scheme is taken as HTTPS, and never falls back to HTTP by itself. If it can't be reached, the error says how to start the address of a local server without HTTPS. Allow plain HTTP for a local server only after the listener confirms the exact address and when the platform permits it. The HTTPS deployment of the browser app follows the [server URL requirements below](#server-access-from-the-browser-app).
- **Credential storage.** Keep credentials in Android Keystore-backed storage on phone and TV, and use Electron's OS-backed storage on Windows. In the browser, remember the server address and account name. Keep credentials in page memory and ask the listener to sign in again after a reload. [Expo SecureStore](https://docs.expo.dev/versions/latest/sdk/securestore/) · [Electron safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage)

On the form, the listener confirms the local HTTP address as entered. Changing it clears the confirmation. After sign-in, [the server's page](screens.md#the-page-of-a-server) in Settings shows its address and account name. On a browser reload, the form starts with the remembered address and account name and asks for the key or password again.

## Android TV setup

Offer a one-time QR code on the TV that Soundfold on an Android phone can scan when both devices are on the same local network. The listener chooses the Sources, checks the prefilled addresses and account names, supplies fresh sign-in details for the TV, and approves the transfer. Authenticate the TV and encrypt the transfer directly between devices. The QR code carries pairing information only. The TV signs in directly to each server, using a separate Navidrome key when the listener chooses key authentication and starting its own Audiobookshelf session. End pairing when setup finishes or the request expires.

Verify both Sources on a real TV before shipping QR pairing. Keep manual sign-in available with the remote and the on-screen keyboard. It also serves as the release fallback if the QR approach falls short. [Google TV phone remote keyboard](https://support.google.com/googletv/answer/11136134?hl=en)

## Recovering or removing a Source

[Failures and diagnostics](failures-and-diagnostics.md#a-source-cant-be-reached) covers a Source that can't be reached. This section covers a rejected sign-in and disconnecting.

Refresh Audiobookshelf sessions silently while playable audio continues. Refresh when the access token expires or an authenticated request needs a new one. Run only one refresh at a time. Save the rotated token pair before retrying with it. If the response didn't make it to storage, the saved refresh token can recover the rotated pair during the server's grace period. After that window, a rejected session needs a new sign-in. [Audiobookshelf refresh rotation](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/auth/TokenManager.js) When a Source definitively rejects credentials, keep its Place and offer **Sign in again** on that server's page, which opens its form. Let the current audio play as long as it can. If it stops, a notice offers **Resume** after sign-in, with the usual [check for a newer Place](listening.md#checking-for-a-newer-place). Meanwhile Downloads still play, and what the listener does is saved for that account: Places, the Queue, plays, and edits such as those to Up Next. After signing in to it again, it is compared and sent as [after reconnecting](listening.md#syncing-listening-after-reconnecting). Keep the other Source usable and keep the existing sign-in when a request fails because the server is unreachable.

Signing in again to the same account on the same server keeps that Source's device data.

**Disconnect**, at the end of [the server's page](screens.md#the-page-of-a-server), asks for confirmation before removing its credentials, library copy, local Places, Recent Queues, speeds, unsent edits, diagnostics entries and Downloads from the device. If some edits haven't been sent, the confirmation says so. On Android phone it also says how many Downloads will be removed, unfinished ones included. Which of the server's libraries [are hidden](screens.md#hiding-a-servers-libraries) stays, like the other settings. Replacing a Source with a different account or server requires the same confirmation, after the new server accepts the sign-in and before anything is removed.

The Mediums of a disconnected Source leave the app. The other Source keeps everything and goes on playing. If the disconnected one was playing, it stops, and what the other had [Parked](listening.md#places-and-parking) is current again, paused. Settings opens again, or the welcome with no Sources left. The servers keep what they have, so connecting the same account again brings back what they hold.

If the device can't remove everything, the confirmation says so, and the account stays in Settings for another try.

## Server access from the browser app

The browser app is [served as static files](installing-and-updating.md#browser) on localhost or at an HTTPS URL. It connects directly to the listener's existing Navidrome and Audiobookshelf servers using the URLs entered when connecting each Source.

The [server address requirements](setup/browser.md#make-your-servers-reachable) apply to API requests and media. A reverse proxy can supply HTTPS for existing servers on a private network.

- **Navidrome.** The OpenSubsonic endpoints allow cross-origin requests by default. If an existing reverse proxy is in front of Navidrome, ensure it preserves the CORS headers on API and media responses. [Navidrome API docs](https://www.navidrome.org/docs/developers/subsonic-api/#quick-reference)
- **Audiobookshelf.** For a cross-origin connection, an administrator adds the Soundfold app's exact origin to `allowedOrigins`. Use the scheme, hostname and port, as in `http://localhost:5173` or `https://soundfold.example.com`. If the listener uses both, add both origins. If the browser can't reach Audiobookshelf, the sign-in form shows the exact origin to give the administrator. [Audiobookshelf v3.0.1 CORS behavior](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/Server.js#L330-L354)

Audiobookshelf's live events come over a WebSocket at `/socket.io/`. A reverse proxy that doesn't pass WebSockets through only delays changes until [the next check](library-data.md#keeping-the-copy-up-to-date).

Audiobookshelf 3.0.0 and 3.0.1 return `Access-Control-Allow-Headers: *` for an allowed origin. A browser preflight still needs `Authorization` explicitly listed, so sign-in or token refresh can work while authenticated library and playback requests fail. The server's API cache can also reuse a response carrying a different `Access-Control-Allow-Origin` when the same account makes a request from another origin. The [browser setup guide](setup/browser.md#audiobookshelf) shows how to set both response headers for an exact list of Soundfold origins and add `Vary: Origin`. Audiobookshelf still receives the preflight and checks its own allowlist. The refresh request uses `X-Refresh-Token` and receives the rotated tokens in the response body. [Fetch header rules](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Access-Control-Allow-Headers) · [Audiobookshelf API cache](https://audiobookshelf.org/docs/documentation/server-management/caching/) · [Audiobookshelf 3.0.0](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.0/server/Server.js#L330-L354)
