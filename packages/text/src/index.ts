// Wording that every app shares: Medium names, dates, lengths and error messages.
import { i18n } from "@lingui/core";
import { plural, t } from "@lingui/core/macro";
import type {
  BookmarkSpot,
  DiagnosticsEntry,
  RecentProblem,
  RecoverablePlace,
  Medium,
  Notice,
  PlayerSnapshot,
  ProblemNotice,
  Offer,
  PlayerFailure,
  SearchResult,
  SearchState,
  Settings,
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

const GIGABYTE = 1_000_000_000;
const MEGABYTE = 1_000_000;

/** A size on the device, counted as Android does. It is rounded up, so that freeing that much is enough. */
export function sizeText(bytes: number): string {
  const megabytes = Math.ceil(bytes / MEGABYTE);
  if (megabytes < 1000) return t`${i18n.number(megabytes)} MB`;
  const gigabytes = Math.ceil((bytes / GIGABYTE) * 10) / 10;
  return t`${i18n.number(gigabytes, { maximumFractionDigits: 1 })} GB`;
}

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

const shortClock = (seconds: number) =>
  seconds % 60 === 0 ? t`${seconds / 60} min` : t`${seconds} s`;

/** How a Medium with speech plays, as in "1.2× · 15 s back, 30 s forward", and what a screen reader says. */
export function speechText(speed: number, backSeconds: number, forwardSeconds: number) {
  const words = (say: (seconds: number) => string) => {
    const [rate, back, forward] = [speedText(speed), say(backSeconds), say(forwardSeconds)];
    return t`${rate} · ${back} back, ${forward} forward`;
  };
  return { shown: words(shortClock), spoken: words(spokenClock) };
}

/** The choices of a theme, as in Settings. */
export const themeText = (theme: Settings["theme"]): string =>
  ({ device: t`System`, light: t`Light`, dark: t`Dark` })[theme];

/** What the row for music in Settings says about ReplayGain. */
export function replayGainText(replayGain: Settings["replayGain"]): string {
  const choice = { automatic: t`Automatic`, album: t`By album`, track: t`By Track`, off: t`Off` }[
    replayGain
  ];
  return t`ReplayGain: ${choice}`;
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

const placesWith = (places: RecoverablePlace, say: (seconds: number) => string) => {
  const device = say(places.device.positionSeconds);
  const server = say(places.server.positionSeconds);
  if (places.device.finished) return t`This device: finished. Server: ${server}.`;
  if (places.server.finished) return t`This device: ${device}. Server: finished.`;
  return t`This device: ${device}. Server: ${server}.`;
};
/** Where this device and the server have a Book or an Episode, for beside **Resume from this device**. */
export const placesText = (places: RecoverablePlace): string => placesWith(places, clockText);
/** What a screen reader says for `placesText`. */
export const spokenPlaces = (places: RecoverablePlace): string => placesWith(places, spokenClock);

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
      return {
        message:
          notice.device === undefined
            ? t`Continued from another device`
            : t`Continued from ${notice.device}`,
        action: t`Go back`,
      };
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
    case "saved-data-damaged":
      return {
        message: t`What Soundfold saved on this device was damaged. Some Places or unsent changes may have been lost.`,
      };
    case "completion-unsaved":
      return { message: t`Soundfold couldn't save whether the Book or Episode is finished.` };
    case "download-unsaved":
      return { message: t`The Download change could not be saved on this device.` };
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
    case "export-unshared":
      return { message: t`The diagnostics file couldn't be shared.` };
    case "export-uncopied":
      return { message: t`The browser didn't allow copying. Save the file instead.` };
    case "licences-unreadable":
      return { message: t`Android library licences couldn't be read.` };
    case "queue-full":
      return {
        message: plural(notice.leftOut, {
          one: "The Queue is full, so # Track wasn't added",
          other: "The Queue is full, so # Tracks weren't added",
        }),
      };
    case "gone-from-server":
      return { message: t`“${notice.title}” is no longer on your server.` };
    case "play-refused":
      return { message: t`Your server could not record the play.` };
    case "play-unsaved":
      return { message: t`The play could not be saved on this device.` };
    case "plays-damaged":
      return { message: t`Saved plays were damaged. Some unsent plays may have been lost.` };
    case "track-skipped":
      return { message: t`Skipped “${notice.title}”: the file can't be played` };
    case "download-failed":
      return { message: failedDownload(notice.title, notice.isGone), action: t`Try again` };
    case "download-waits":
      return {
        message:
          notice.of === "limit"
            ? t`Downloads are waiting, because they have reached their storage limit.`
            : t`Downloads are waiting, because this device is low on storage.`,
      };
    case "playback-stopped":
      return {
        message: stoppedMessage(notice),
        ...(notice.action && {
          action: notice.next === undefined ? t`Try again` : t`Play next Downloaded`,
        }),
      };
    case "resume-offered": {
      const name = sourceNameOf(notice.medium);
      return {
        message: t`Signed in to ${name} again. “${notice.title}” can go on.`,
        action: t`Resume`,
      };
    }
  }
}

function failedDownload(title: string | undefined, isGone: boolean): string {
  if (isGone)
    return title === undefined
      ? t`A Download failed: your server doesn't have the files.`
      : t`The Download of “${title}” failed: your server doesn't have the files.`;
  return title === undefined
    ? t`A Download failed after several attempts.`
    : t`The Download of “${title}” failed after several attempts.`;
}

function stoppedMessage({
  reason,
  medium,
  title,
}: Extract<Notice, { type: "playback-stopped" }>): string {
  if (reason === "several-broken")
    return t`Playback stopped, because several Tracks in a row can't be played.`;
  const name = sourceNameOf(medium);
  if (reason === "not-downloaded")
    return t`“${title}” isn't Downloaded, and ${name} can't be reached.`;
  if (reason !== "sign-in-required")
    return playbackProblem(reason, title) ?? t`“${title}” couldn't be played.`;
  return t`${name} rejected the sign-in. Sign in again in Settings.`;
}

/**
 * What stands in place of the artist, the author or the Show while playback has a problem, on screens, the
 * lock screen and in the car.
 */
export function playbackStatusText(
  status: PlayerSnapshot["status"] | undefined,
  /** Why it failed, if it did. */
  reason?: PlayerFailure["reason"],
): string | undefined {
  if (status === "reconnecting") return t`Reconnecting…`;
  if (status !== "failed") return undefined;
  return reason === "not-downloaded" ? t`Not Downloaded` : t`Try again`;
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
    case "replacement-confirmation-required":
    case "removal-failed":
    case "unsupported-version":
    case "credential-storage":
    case "refused":
    case "invalid-reply":
      return t`The notes couldn't be loaded.`;
  }
}

/** Names a server, as its makers write it. */
export const sourceName = (kind: SourceKind) =>
  kind === "music" ? t`Navidrome` : t`Audiobookshelf`;
const sourceNameOf = (medium: Medium) =>
  sourceName(medium === "music" ? "music" : "books-and-shows");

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
    case "replacement-confirmation-required":
    case "removal-failed":
    case "invalid-address":
    case "invalid-reply":
    case "missing":
    case "refused":
      return t`${name} couldn't answer the check. Showing your saved library.`;
  }
}

let clockFormat: Intl.DateTimeFormat | undefined;

/** The time of day, as the device's region writes it. */
const timeOfDay = (time: number) =>
  (clockFormat ??= dateFormat({ hour: "numeric", minute: "2-digit" })).format(time);

/** What one server's row in Settings says, and how the dot before it is colored. */
export function sourceStatus({
  source,
  remembered,
  reachability,
  pendingEdits = 0,
  pendingPositions = 0,
}: SourceStatus): {
  readonly words: string;
  readonly tone: "good" | "quiet" | "bad" | "none";
  /** What the server doesn't have yet, which only matters while something is wrong. */
  readonly waiting?: string;
} {
  if (!source && !remembered) return { words: t`Not connected`, tone: "none" };
  const failure = reachability?.failure;
  if (source && (reachability?.checking || (!failure && reachability?.lastReached === undefined)))
    return { words: t`Checking…`, tone: "quiet" };
  if (source && !failure) return { words: t`Connected`, tone: "good" };
  const count = pendingEdits + pendingPositions;
  const waiting = count > 0 && {
    waiting: plural(count, { one: "# change waiting", other: "# changes waiting" }),
  };
  if (!source || failure === "sign-in-required")
    return { words: t`Sign in again`, tone: "bad", ...waiting };
  if (failure === "offline") return { words: t`Offline`, tone: "quiet", ...waiting };
  if (failure === "unreachable") return { words: t`Can't be reached`, tone: "quiet", ...waiting };
  return { words: t`Needs attention`, tone: "bad", ...waiting };
}

/** What Settings and Diagnostics say about one account and the work still waiting for it. */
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
  let reachedAt = t`Not yet`;
  if (lastReached !== undefined) {
    const date = dateText(lastReached, Date.now());
    const time = timeOfDay(lastReached);
    last = t`Last reached ${date} at ${time}`;
    reachedAt = t`${date} at ${time}`;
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
    case "replacement-confirmation-required":
    case "removal-failed":
    case "missing":
    case "invalid-reply":
      message = t`${name} didn't give the expected reply. Check the server address and configuration.`;
      break;
  }
  return {
    message,
    last,
    reachedAt,
    /** How much is waiting to be sent, where that is known. */
    waiting: knowsPending
      ? { edits: pendingEdits ?? 0, positions: pendingPositions ?? 0 }
      : undefined,
  };
}

/**
 * What the listener reads before a Source's data is removed from this device, also when another account
 * takes its place.
 */
export function sourceRemoval(
  kind: SourceKind,
  { pendingEdits = 0, pendingPositions = 0 }: SourceStatus,
  isReplaced = false,
  /** How many this device has, unfinished ones included. */
  downloads = 0,
) {
  const name = sourceName(kind);
  return {
    title: isReplaced ? t`Use another ${name} account?` : t`Disconnect ${name}?`,
    action: isReplaced ? t`Use another account` : t`Disconnect ${name}`,
    done: t`Disconnected ${name}`,
    removes:
      kind === "music"
        ? t`This removes your Navidrome sign-in and saved library from this device, with your Queue, its Place and your Recent Queues. Nothing on your server changes.`
        : t`This removes your Audiobookshelf sign-in and saved library from this device, with your Places and speeds. Nothing on your server changes.`,
    downloads:
      downloads > 0
        ? plural(downloads, {
            one: `Your Download from ${name} will be removed too.`,
            other: `Your # Downloads from ${name} will be removed too.`,
          })
        : undefined,
    unsent: [
      ...(pendingEdits > 0
        ? [
            plural(pendingEdits, {
              one: "# edit hasn't been sent to your server and will be lost.",
              other: "# edits haven't been sent to your server and will be lost.",
            }),
          ]
        : []),
      ...(pendingPositions > 0
        ? [
            plural(pendingPositions, {
              one: "# position hasn't been sent to your server and will be lost.",
              other: "# positions haven't been sent to your server and will be lost.",
            }),
          ]
        : []),
    ],
    /** If it couldn't be done. */
    error: removalError(kind),
  };
}

function removalError(kind: SourceKind) {
  const name = sourceName(kind);
  return t`Soundfold couldn't remove everything from ${name}. Try again.`;
}

function unreachableAtSignIn(kind: SourceKind, browserOrigin?: string) {
  if (!browserOrigin)
    return t`Soundfold couldn't reach ${sourceName(kind)}. Check the server address and your network connection.`;
  return kind === "books-and-shows"
    ? t`The browser couldn't reach Audiobookshelf. Check the address, the server's certificate and local network permission. For a cross-origin connection, ask your administrator to add ${browserOrigin} to allowedOrigins.`
    : t`The browser couldn't reach Navidrome. Check the address, the server's certificate, local network permission, and whether the server allows cross-origin requests.`;
}

/** Messages at the sign-in form, where the listener can still change what they entered. */
export function sourceSignInError(
  reason: SourceFailure["reason"],
  kind: SourceKind,
  {
    browserOrigin,
    isHttpsAssumed = false,
  }: {
    readonly browserOrigin?: string;
    /** Whether the address was typed without a scheme, and a local server may not have HTTPS. */
    readonly isHttpsAssumed?: boolean;
  } = {},
): string | undefined {
  const audiobookshelf = kind === "books-and-shows";
  const server = sourceName(kind);
  switch (reason) {
    case "invalid-address":
      return t`Enter a server address, such as https://music.example.com.`;
    case "http-confirmation-required":
    case "replacement-confirmation-required":
      return undefined;
    case "removal-failed":
      return removalError(kind);
    case "offline":
      return t`This device is offline. Connect to a network and try again.`;
    case "unreachable": {
      const problem = unreachableAtSignIn(kind, browserOrigin);
      return isHttpsAssumed
        ? t`${problem} If it is a local server without HTTPS, start its address with http://.`
        : problem;
    }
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

/** When a problem was there, as in "Today at 14:02" or "Yesterday at 23:50 to Today at 0:10". */
export function problemTime({ from, until }: RecentProblem, now: number): string {
  const [firstDate, firstClock] = [dateText(from, now), timeOfDay(from)];
  const [lastDate, lastClock] = [dateText(until, now), timeOfDay(until)];
  if (firstDate !== lastDate)
    return t`${firstDate} at ${firstClock} to ${lastDate} at ${lastClock}`;
  return firstClock === lastClock
    ? t`${lastDate} at ${lastClock}`
    : t`${lastDate} at ${firstClock} to ${lastClock}`;
}

/** Says what went wrong. The title of what it is about comes from the library copy, if that has it. */
export function problemText(entry: DiagnosticsEntry, title?: string): string | undefined {
  const { operation, error, reason, source } = entry;
  if (operation === "app.closed-unexpectedly")
    return t`Soundfold closed unexpectedly. It noticed when it was opened again.`;
  if (operation === "screen.crashed") return t`A screen stopped working.`;
  if (operation === "reply.malformed")
    return t`Soundfold couldn't read part of what your server sent.`;
  if (operation.startsWith("notice.")) return noticeProblem(operation.slice("notice.".length));
  if (operation === "download.failed") return failedDownload(title, reason === "missing");
  // It is tried again by itself, and has another entry if that doesn't help.
  if (operation === "download.retry") return undefined;
  if (operation === "download.transfer" && reason === "space")
    return t`This device had no room left for a Download.`;
  if (operation === "server.cover") return t`Some covers couldn't be loaded.`;
  switch (error) {
    case undefined:
      return undefined;
    case "PlayerFailure":
      return playbackProblem(reason, title);
    case "SourceFailure":
      // A server also rejects a sign-in that only has to be renewed.
      if (reason === "sign-in-required" && operation.startsWith("server.")) return undefined;
      // A command fails because of a request, and that one says more.
      return source === undefined ? undefined : sourceProblem(source, reason);
    case "StorageFailure":
      return storageProblem(reason);
    case "SecureStorageFailure":
      return t`Soundfold couldn't use this device's secure storage.`;
    // The server is still looking for changed files, which ends by itself.
    case "ServerBusy":
    case "SourceMissing":
      return undefined;
    default:
      return t`Something went wrong in Soundfold.`;
  }
}

/** Every one there is, by what the record calls it. */
const problemNotices: Readonly<Record<ProblemNotice["type"], ProblemNotice>> = {
  "favourite-refused": { type: "favourite-refused" },
  "favourite-unsaved": { type: "favourite-unsaved" },
  "favourites-damaged": { type: "favourites-damaged" },
  "playlist-refused": { type: "playlist-refused" },
  "playlist-unsaved": { type: "playlist-unsaved" },
  "playlists-damaged": { type: "playlists-damaged" },
  "recent-queues-unreadable": { type: "recent-queues-unreadable" },
  "places-damaged": { type: "places-damaged" },
  "saved-data-damaged": { type: "saved-data-damaged" },
  "completion-unsaved": { type: "completion-unsaved" },
  "download-unsaved": { type: "download-unsaved" },
  "bookmark-refused": { type: "bookmark-refused" },
  "bookmark-unsaved": { type: "bookmark-unsaved" },
  "bookmarks-damaged": { type: "bookmarks-damaged" },
  "up-next-damaged": { type: "up-next-damaged" },
  "up-next-refused": { type: "up-next-refused" },
  "up-next-unsaved": { type: "up-next-unsaved" },
  "link-unopened": { type: "link-unopened" },
  "export-unshared": { type: "export-unshared" },
  "export-uncopied": { type: "export-uncopied" },
  "licences-unreadable": { type: "licences-unreadable" },
  "play-refused": { type: "play-refused", cause: "" },
  "play-unsaved": { type: "play-unsaved", cause: "" },
  "plays-damaged": { type: "plays-damaged", cause: "" },
};

function noticeProblem(type: string): string | undefined {
  const notice = Object.values(problemNotices).find((one) => one.type === type);
  return notice && noticeWords(notice).message;
}

// The reasons below come from storage, so one from another version of Soundfold can be among them.

/** Without a title, the library no longer has it, or nobody knows which one it was. */
function playbackProblem(reason: string | undefined, title: string | undefined) {
  switch (reason) {
    case "connection":
      return title === undefined
        ? t`Something couldn't go on, because the connection was lost.`
        : t`“${title}” couldn't go on, because the connection was lost.`;
    case "not-downloaded":
      return title === undefined
        ? t`Something that isn't Downloaded couldn't be played, because the server couldn't be reached.`
        : t`“${title}” isn't Downloaded, and the server couldn't be reached.`;
    case "media-missing":
      return title === undefined
        ? t`Something couldn't be played: the server doesn't have the file.`
        : t`“${title}” couldn't be played: the server doesn't have the file.`;
    case "unsupported-media":
      return title === undefined
        ? t`Something couldn't be played: the file is broken or not supported here.`
        : t`“${title}” couldn't be played: the file is broken or not supported here.`;
    case "sign-in-required":
      return title === undefined
        ? t`Something couldn't be played: the server rejected the sign-in.`
        : t`“${title}” couldn't be played: the server rejected the sign-in.`;
    // A mistake of our own, which the technical entries have.
    case "invalid-position":
      return undefined;
    case undefined:
    default:
      return title === undefined
        ? t`Something couldn't be played.`
        : t`“${title}” couldn't be played.`;
  }
}

function sourceProblem(kind: SourceKind, reason: string | undefined): string | undefined {
  const name = sourceName(kind);
  switch (reason) {
    case "offline":
      return t`This device was offline, so ${name} couldn't be reached.`;
    case "unreachable":
      return t`${name} couldn't be reached.`;
    case "untrusted-certificate":
      return t`This device didn't trust the certificate from ${name}.`;
    case "server-error":
      return t`${name} reported a server error.`;
    case "unsupported-version":
      return t`${name} was too old for Soundfold.`;
    case "sign-in-required":
      return t`${name} rejected the sign-in.`;
    case "credential-storage":
      return t`The sign-in to ${name} couldn't be saved on this device.`;
    case "refused":
      return t`${name} refused something that Soundfold asked for.`;
    case "missing":
      return t`${name} no longer had something that Soundfold asked for.`;
    // The sign-in form asks for something else.
    case "invalid-address":
    case "http-confirmation-required":
    case "replacement-confirmation-required":
      return undefined;
    case "removal-failed":
      return t`Something from ${name} couldn't be removed from this device.`;
    case undefined:
    default:
      return t`${name} sent an answer that Soundfold couldn't read.`;
  }
}

function storageProblem(reason: string | undefined): string {
  switch (reason) {
    case "full":
      return t`This device had no room left for what Soundfold saves.`;
    case "damaged":
      return t`Something that Soundfold had saved on this device was damaged.`;
    case "newer-version":
      return t`What is saved on this device is from a newer version of Soundfold.`;
    case undefined:
    default:
      return t`Soundfold couldn't use its storage on this device.`;
  }
}
