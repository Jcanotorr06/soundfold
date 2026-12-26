// Wording that every app shares: Medium names, dates, lengths and error messages.
import { i18n } from "@lingui/core";
import { t } from "@lingui/core/macro";
import type { Notice, SourceFailure, SourceKind } from "@soundfold/core";

import { messages } from "./locales/en.po";

/** Makes the app's words available. Call it once, before showing any text. */
export function loadText(): void {
  i18n.loadAndActivate({ locale: "en", messages });
}

/** Names a whole Medium, as in a heading. One item says what it is instead: "Book · Jane Austen". */
export function mediumHeading(medium: "music" | "audiobook" | "podcast"): string {
  switch (medium) {
    case "music":
      return t`Music`;
    case "audiobook":
      return t`Audiobooks`;
    case "podcast":
      return t`Podcasts`;
  }
}

/** What a notice says, and the button for what it offers. */
export function noticeWords(notice: Notice): { message: string; action?: string } {
  switch (notice.type) {
    case "queue-replaced":
      return { message: t`Queue replaced`, action: t`Undo` };
    case "continued":
      return { message: t`Continued from ${notice.device}`, action: t`Go back` };
    case "track-skipped":
      return { message: t`Skipped “${notice.title}”: the file can't be played` };
  }
}

/** Messages at the sign-in form, where the listener can still change what they entered. */
export function sourceSignInError(
  reason: SourceFailure["reason"],
  kind: SourceKind,
  browserOrigin?: string,
) {
  const audiobookshelf = kind === "books-and-shows";
  const server = audiobookshelf ? t`Audiobookshelf` : t`Navidrome`;
  switch (reason) {
    case "invalid-address":
      return t`Enter a server address that starts with https:// or http://.`;
    case "http-confirmation-required":
      return undefined;
    case "offline":
      return t`This device is offline. Connect to a network and try again.`;
    case "unreachable":
      if (!browserOrigin)
        return t`Soundfold couldn't reach ${server}. Check the server address and your network connection.`;
      return audiobookshelf
        ? t`The browser couldn't reach Audiobookshelf. Check the address, the server's certificate and local network permission. For a cross-origin connection, ask your administrator to add ${browserOrigin} to allowedOrigins.`
        : t`The browser couldn't reach Navidrome. Check the address, the server's certificate, local network permission, and whether the server allows cross-origin requests.`;
    case "untrusted-certificate":
      return t`This device doesn't trust the server's certificate. Check the server's HTTPS setup.`;
    case "server-error":
      return t`${server} returned a server error. Try again when the server is ready.`;
    case "unsupported-version":
      return audiobookshelf
        ? t`Soundfold needs Audiobookshelf v3 or later. Update your server and try again.`
        : t`Soundfold needs Navidrome 0.65.0 or later. Update your server and try again.`;
    case "sign-in-required":
      return audiobookshelf
        ? t`Audiobookshelf rejected the sign-in. Check your username and password.`
        : t`Navidrome rejected the sign-in. Check your API key or username and password.`;
    case "credential-storage":
      return t`Soundfold couldn't save your sign-in. Check device storage and try again.`;
    case "refused":
      return t`The server refused the connection. Check the address and the server's access settings.`;
    case "missing":
    case "invalid-reply":
      return audiobookshelf
        ? t`Check the address and make sure the server runs Audiobookshelf v3 or later.`
        : t`Check the address and make sure the server runs Navidrome 0.65.0 or later.`;
  }
}
