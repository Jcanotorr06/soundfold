// Wording that every app shares: Medium names, dates, lengths and error messages.
import { i18n } from "@lingui/core";
import { plural, t } from "@lingui/core/macro";
import type {
  BookmarkSpot,
  Medium,
  Notice,
  Offer,
  SearchResult,
  SearchState,
  SleepTimerEnd,
  SourceFailure,
  SourceKind,
  SourceStatus,
} from "@soundfold/core";

import { messages } from "./locales/en.po";

/** Makes the app's words available. Call it once, before showing any text. */
export function loadText(): void {
  i18n.loadAndActivate({ locale: "en", messages });
}

/** The action in the menu of a Book or an Episode that changes whether it is finished. */
export const completionAction = (finished: boolean) =>
  finished ? t`Mark as unfinished` : t`Mark as finished`;

export const completionDone = (finished: boolean) =>
  finished ? t`Marked as finished` : t`Marked as unfinished`;

/** Names a whole Medium, as in a heading. One item says what it is instead: "Book · Jane Austen". */
export function mediumHeading(medium: Medium): string {
  switch (medium) {
    case "music":
      return t`Music`;
    case "audiobook":
      return t`Audiobooks`;
    case "podcast":
      return t`Podcasts`;
  }
}

/** Names what a Medium's Library holds, where the listener chooses one of them. */
export function libraryHeading(medium: Medium): string {
  switch (medium) {
    case "music":
      return t`Music`;
    case "audiobook":
      return t`Books`;
    case "podcast":
      return t`Shows`;
  }
}

/**
 * Says what one item of a mixed list is, and whose or how much is in it, as in "Book · Jane Austen". The
 * word also tells its Medium.
 */
export function kindText(kind: SearchResult["kind"] | "queue", more: string): string {
  const name = kindName(kind);
  return more === "" ? name : t`${name} · ${more}`;
}

function kindName(kind: SearchResult["kind"] | "queue"): string {
  switch (kind) {
    case "queue":
      return t`Queue`;
    case "artist":
      return t`Artist`;
    case "album":
      return t`Album`;
    case "track":
      return t`Track`;
    case "playlist":
      return t`Playlist`;
    case "genre":
      return t`Genre`;
    case "book":
      return t`Book`;
    case "author":
      return t`Author`;
    case "series":
      return t`Series`;
    case "collection":
      return t`Collection`;
    case "show":
      return t`Show`;
    case "episode":
      return t`Episode`;
  }
}

/**
 * What goes with a search result's kind: who made it, its Show, or how much is in it. Until the library of
 * music is whole, the server's count of a playlist's Tracks is the better one.
 */
export function resultDetail(result: SearchResult, isMusicWhole: boolean): string {
  switch (result.kind) {
    case "album":
    case "track":
      return result.item.artist;
    case "artist":
    case "genre":
      return plural(result.item.albums.length, { one: "# album", other: "# albums" });
    case "playlist": {
      const { owner, tracks, trackCount } = result.item;
      if (owner !== undefined) return t`By ${owner}`;
      return plural(isMusicWhole ? tracks.length : trackCount, {
        one: "# Track",
        other: "# Tracks",
      });
    }
    case "book":
      return namesText(result.item.authors);
    case "author":
    case "series":
    case "collection":
      return plural(result.item.books.length, { one: "# Book", other: "# Books" });
    case "show":
      return result.item.author ?? "";
    case "episode":
      return result.item.show.title;
  }
}

/** The lines below the search box: how much was found, and whether there may be more. None without words. */
export function searchStatus(state: SearchState): ReadonlyArray<string> {
  if (state.words.trim() === "") return [];
  const found = foundText(state);
  return [
    ...(found === undefined ? [] : [found]),
    ...(state.isLoading
      ? [t`Your library is still loading. Search covers what has arrived so far.`]
      : []),
  ];
}

/** While it looks, this is about the results of the search before, which are still there. */
function foundText({ results: { length }, hasMore, isLooking, isLoading }: SearchState) {
  if (length === 0) {
    if (isLooking) return undefined;
    return isLoading ? t`Nothing found yet` : t`Nothing found`;
  }
  return hasMore
    ? t`The best ${length} results`
    : plural(length, { one: "# result", other: "# results" });
}

/** How long something is, as in "3 h 12 min". */
export function lengthText(seconds: number): string {
  const total = Math.round(seconds);
  if (total < 60) return t`${total} s`;
  const minutes = Math.round(total / 60);
  if (minutes < 60) return t`${minutes} min`;
  const [hours, rest] = [Math.floor(minutes / 60), minutes % 60];
  return rest === 0 ? t`${hours} h` : t`${hours} h ${rest} min`;
}

/** Several authors or narrators, as in "Ana Núñez, Ben Ode". */
export const namesText = (names: ReadonlyArray<string>): string => names.join(", ");

/** Which Book of a series one is, as in "Book 2 of The Atlas". */
export const seriesText = (title: string, sequence: string | undefined): string =>
  sequence === undefined ? title : t`Book ${sequence} of ${title}`;

/** What a Chapter is called. Not every file names them. */
export const chapterText = (title: string, number: number): string =>
  title.trim() || t`Chapter ${number}`;

function clockParts(seconds: number) {
  const total = Math.floor(seconds);
  return {
    hours: Math.floor(total / 3600),
    minutes: Math.floor(total / 60) % 60,
    rest: total % 60,
  };
}

const pad = (part: number) => String(part).padStart(2, "0");

/** A position, or how long a Track or a Chapter is, as in "3:05" or "1:02:45". */
export function clockText(seconds: number): string {
  const { hours, minutes, rest } = clockParts(seconds);
  return hours === 0 ? `${minutes}:${pad(rest)}` : `${hours}:${pad(minutes)}:${pad(rest)}`;
}

export function sleepEndText(end: SleepTimerEnd): string {
  switch (end) {
    case "chapter":
      return t`End of chapter`;
    case "episode":
      return t`End of Episode`;
    case "track":
      return t`End of Track`;
  }
}

export const sleepMinutesText = (minutes: number): string =>
  plural(minutes, { one: "# minute", other: "# minutes" });

export const sleepRemainingText = (seconds: number): string => t`${spokenClock(seconds)} left`;

/** The suggested title for a bookmark, using the Chapter and its position in the Book. */
export function bookmarkTitle({ positionSeconds, chapter, savedTitle }: BookmarkSpot): string {
  if (savedTitle) return savedTitle;
  const time = clockText(positionSeconds);
  if (!chapter) return t`Bookmark at ${time}`;
  const name = chapterText(chapter.title, chapter.number);
  return t`${name} · ${time}`;
}

/** What a screen reader says for `clockText`, as in "1 hour 2 minutes". */
export function spokenClock(seconds: number): string {
  const { hours, minutes, rest } = clockParts(seconds);
  if (hours === 0 && minutes === 0) return plural(rest, { one: "# second", other: "# seconds" });
  // One message, so that a translator can change the order. A part that is 0 is left out.
  const all = t`${plural(hours, { 0: "", one: "# hour", other: "# hours" })} ${plural(minutes, { 0: "", one: "# minute", other: "# minutes" })} ${plural(rest, { 0: "", one: "# second", other: "# seconds" })}`;
  return all.replace(/\s+/gu, " ").trim();
}

/** Names the buttons that skip. The number is the one on the button, so that it can also be said. */
export const skipText = (direction: "back" | "forward", seconds: number): string =>
  direction === "back"
    ? plural(seconds, { one: "Back # second", other: "Back # seconds" })
    : plural(seconds, { one: "Forward # second", other: "Forward # seconds" });

/** How fast speech plays, as in "1.2×". */
export function speedText(speed: number): string {
  const number = new Intl.NumberFormat(i18n.locale, { maximumFractionDigits: 1 }).format(speed);
  return t`${number}×`;
}

/** What a screen reader says for `lengthText`, as in "3 hours 12 minutes". */
export function spokenLength(seconds: number): string {
  return spokenClock(seconds < 59.5 ? Math.round(seconds) : Math.round(seconds / 60) * 60);
}

/** What a screen reader says for a progress line, as in "12 minutes of 3 hours". */
export function spokenPosition(seconds: number, totalSeconds: number): string {
  // To the minute where more would only take longer to hear.
  const say = totalSeconds < 3600 ? spokenClock : spokenLength;
  const [position, whole] = [say(seconds), say(totalSeconds)];
  return t`${position} of ${whole}`;
}

/** A position in what it is in, as in "1:05 of 2:00". `spokenPosition` says the same. */
export function positionText(seconds: number, totalSeconds: number): string {
  const [position, whole] = [clockText(seconds), clockText(totalSeconds)];
  return t`${position} of ${whole}`;
}

/** Names the button that goes on with a Parked Medium. */
export const resumeText = (title: string): string => t`Resume ${title}`;

/** What a screen says of what was played, once other things are offered in its place. A Queue has no title. */
export const endedText = (title: string | undefined): string =>
  title === undefined ? t`The Queue has ended` : t`${title} has ended`;

/** Names the button that goes on with an offer. What comes next may not have been begun. */
export const offerText = (title: string, { positionSeconds }: Offer): string =>
  positionSeconds > 0 ? resumeText(title) : t`Play ${title}`;

/** Why something is offered. What was only Parked needs no reason. */
export function offerReason({ isNext, series }: Offer): string | undefined {
  if (series) return t`Next in ${series.title}`;
  return isNext ? t`Next Episode` : undefined;
}

/** Names the button that Dismisses a Parked Medium. */
export const dismissText = (title: string): string => t`Dismiss ${title}`;

/** What a screen reader says once it is done. */
export const dismissedText = (title: string): string => t`Dismissed ${title}`;

/** In the app's language, in the order that the device's region writes a date. */
function dateFormat(options: Intl.DateTimeFormatOptions) {
  const { region } = new Intl.Locale(Intl.DateTimeFormat().resolvedOptions().locale);
  return new Intl.DateTimeFormat(
    region === undefined ? i18n.locale : `${i18n.locale}-${region}`,
    options,
  );
}
let dateFormats: Record<"thisYear" | "otherYear", Intl.DateTimeFormat> | undefined;

/** A date as in "Today", "Yesterday" or "12 Mar". The year appears only when it isn't this one. */
export function dateText(time: number, now: number): string {
  const [date, today] = [new Date(time), new Date(now)];
  const isOn = (day: Date) => date.toDateString() === day.toDateString();
  if (isOn(today)) return t`Today`;
  if (isOn(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1)))
    return t`Yesterday`;
  // Kept, because making one is slow.
  dateFormats ??= {
    thisYear: dateFormat({ day: "numeric", month: "short" }),
    otherYear: dateFormat({ day: "numeric", month: "short", year: "numeric" }),
  };
  const isThisYear = date.getFullYear() === today.getFullYear();
  return dateFormats[isThisYear ? "thisYear" : "otherYear"].format(date);
}

/** What a notice says, and the button for what it offers. */
export function noticeWords(notice: Notice): { message: string; action?: string } {
  switch (notice.type) {
    case "queue-replaced":
      return { message: t`Queue replaced`, action: t`Undo` };
    case "continued":
      return { message: t`Continued from ${notice.device}`, action: t`Go back` };
    case "jumped":
      return {
        message:
          notice.to === "bookmark" ? t`You moved to a bookmark` : t`You moved to another Chapter`,
        action: t`Go back`,
      };
    case "places-damaged":
      return {
        message: t`Where you were in your Books and Episodes was damaged on this device. Some Places may have been lost.`,
      };
    case "completion-unsaved":
      return { message: t`Soundfold couldn't save whether the Book or Episode is finished.` };
    case "bookmark-refused":
      return { message: t`Your server refused the bookmark change.` };
    case "bookmark-unsaved":
      return { message: t`The bookmark change could not be saved on this device.` };
    case "bookmarks-damaged":
      return { message: t`Saved bookmarks were damaged. Some unsent changes may have been lost.` };
    case "up-next-damaged":
      return { message: t`Saved Up Next was damaged. Some unsent changes may have been lost.` };
    case "up-next-refused":
      return { message: t`Your server refused the Up Next change.` };
    case "up-next-unsaved":
      return { message: t`The Up Next change could not be saved on this device.` };
    case "favourite-refused":
      return { message: t`Your server refused the favourite change.` };
    case "favourite-unsaved":
      return { message: t`The favourite change could not be saved on this device.` };
    case "favourites-damaged":
      return { message: t`Saved favourites were damaged. Some unsent changes may have been lost.` };
    case "playlist-refused":
      return { message: t`Your server refused the playlist change.` };
    case "playlist-unsaved":
      return { message: t`The playlist change could not be saved on this device.` };
    case "playlists-damaged":
      return { message: t`Saved playlists were damaged. Some unsent changes may have been lost.` };
    case "recent-queues-unreadable":
      return { message: t`Some Recent Queues could not be read on this device.` };
    case "link-unopened":
      return { message: t`No app on this device could open the link.` };
    case "licences-unreadable":
      return { message: t`Android library licences couldn't be read.` };
    case "queue-full":
      return {
        message: plural(notice.leftOut, {
          one: "The Queue is full, so # Track wasn't added",
          other: "The Queue is full, so # Tracks weren't added",
        }),
      };
    case "play-refused":
      return { message: t`Your server could not record the play.` };
    case "play-unsaved":
      return { message: t`The play could not be saved on this device.` };
    case "plays-damaged":
      return { message: t`Saved plays were damaged. Some unsent plays may have been lost.` };
    case "track-skipped":
      return { message: t`Skipped “${notice.title}”: the file can't be played` };
  }
}

/** Why an Episode's notes aren't there. */
export function notesError(reason: SourceFailure["reason"]): string {
  switch (reason) {
    case "offline":
      return t`This device is offline, so the notes couldn't be loaded.`;
    case "unreachable":
      return t`Soundfold couldn't reach Audiobookshelf to load the notes.`;
    case "untrusted-certificate":
      return t`This device doesn't trust the server's certificate, so the notes couldn't be loaded.`;
    case "sign-in-required":
      return t`Audiobookshelf rejected the sign-in, so the notes couldn't be loaded.`;
    case "server-error":
      return t`Audiobookshelf returned an error instead of the notes.`;
    case "missing":
      return t`Your server doesn't have this Episode any more.`;
    case "invalid-address":
    case "http-confirmation-required":
    case "unsupported-version":
    case "credential-storage":
    case "refused":
    case "invalid-reply":
      return t`The notes couldn't be loaded.`;
  }
}

const sourceName = (kind: SourceKind) => (kind === "music" ? t`Navidrome` : t`Audiobookshelf`);

/** The quiet line shown beside the saved Library. */
export function sourceLibraryStatus(kind: SourceKind, failure: SourceFailure["reason"]): string {
  const name = sourceName(kind);
  switch (failure) {
    case "offline":
      return t`This device is offline. Showing your saved library from ${name}.`;
    case "unreachable":
      return t`Can't reach ${name}. Showing your saved library.`;
    case "untrusted-certificate":
      return t`This device doesn't trust the certificate from ${name}. Showing your saved library.`;
    case "unsupported-version":
      return t`${name} needs an update. Showing your saved library.`;
    case "server-error":
      return t`${name} reported a server error. Showing your saved library.`;
    case "sign-in-required":
      return t`${name} rejected the sign-in. Sign in again in Settings.`;
    case "credential-storage":
    case "http-confirmation-required":
    case "invalid-address":
    case "invalid-reply":
    case "missing":
    case "refused":
      return t`${name} couldn't answer the check. Showing your saved library.`;
  }
}

let lastReachedFormat: Intl.DateTimeFormat | undefined;

/** What Settings says about one account and the work still waiting for it. */
export function sourceSettingsStatus(
  kind: SourceKind,
  { source, reachability, pendingEdits, pendingPositions }: SourceStatus,
  browserOrigin?: string,
) {
  const name = sourceName(kind);
  const lastReached = reachability?.lastReached;
  const knowsPending =
    source !== undefined ||
    pendingEdits !== undefined ||
    pendingPositions !== undefined ||
    reachability?.failure === "sign-in-required";
  let last = t`No successful connection recorded yet.`;
  if (lastReached !== undefined) {
    const date = dateText(lastReached, Date.now());
    const time = (lastReachedFormat ??= dateFormat({ hour: "numeric", minute: "2-digit" })).format(
      lastReached,
    );
    last = t`Last reached ${date} at ${time}`;
  }
  const failure = reachability?.failure;
  let message: string;
  switch (failure) {
    case undefined:
      message = !source
        ? t`Sign in required.`
        : reachability?.checking || lastReached === undefined
          ? t`Checking the connection…`
          : t`Connected.`;
      break;
    case "offline":
      message = t`This device is offline.`;
      break;
    case "unreachable":
      message = browserOrigin
        ? kind === "books-and-shows"
          ? t`The browser couldn't reach Audiobookshelf. Check whether the server is running, its address and HTTPS certificate, and local network permission. For a cross-origin connection, ask your administrator to add ${browserOrigin} to allowedOrigins.`
          : t`The browser couldn't reach Navidrome. Check whether the server is running, its address and HTTPS certificate, local network permission, and whether cross-origin requests are allowed.`
        : t`${name} isn't answering. Check that the server is running and you can reach it from this network.`;
      break;
    case "sign-in-required":
      message = t`${name} rejected the sign-in. Sign in again to reconnect.`;
      break;
    case "server-error":
      message = t`${name} reported a server error.`;
      break;
    case "untrusted-certificate":
      message = t`This device doesn't trust the server's certificate. Check the server's HTTPS setup.`;
      break;
    case "unsupported-version":
      message =
        kind === "books-and-shows"
          ? t`Soundfold needs Audiobookshelf v3 or later. Update your server and try again.`
          : t`Soundfold needs Navidrome 0.65.0 or later. Update your server and try again.`;
      break;
    case "refused":
      message = t`${name} refused the connection. Check the server's access settings.`;
      break;
    case "credential-storage":
      message = t`Soundfold couldn't save the refreshed sign-in. Check device storage and try again.`;
      break;
    case "invalid-address":
    case "http-confirmation-required":
    case "missing":
    case "invalid-reply":
      message = t`${name} didn't give the expected reply. Check the server address and configuration.`;
      break;
  }
  return {
    message,
    last,
    edits: knowsPending
      ? plural(pendingEdits ?? 0, {
          one: "# edit waiting to be sent",
          other: "# edits waiting to be sent",
        })
      : undefined,
    positions: knowsPending
      ? plural(pendingPositions ?? 0, {
          one: "# position waiting to be sent",
          other: "# positions waiting to be sent",
        })
      : undefined,
    retryLabel: t`Try again with ${name}`,
  };
}

/** Messages at the sign-in form, where the listener can still change what they entered. */
export function sourceSignInError(
  reason: SourceFailure["reason"],
  kind: SourceKind,
  browserOrigin?: string,
) {
  const audiobookshelf = kind === "books-and-shows";
  const server = sourceName(kind);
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
