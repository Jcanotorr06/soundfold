import {
  audioReplyFailure,
  defaultSkips,
  HLS,
  idlePlayer,
  isSleepItem,
  isSpoken,
  type PlaybackFile,
  type PlaybackItem,
  type PlaybackMedia,
  type PlaybackStart,
  type PlayerEvent,
  PlayerFailure,
  isOutOfReach,
  playerFailure,
  type PlayerSnapshot,
  type RemoteCommand,
  type Repeat,
  silenceLimits,
  sleepFadeSeconds,
  type SleepTimer,
} from "@soundfold/core";
import { playbackStatusText } from "@soundfold/text";
import * as Redacted from "effect/Redacted";
import { File } from "expo-file-system";
import { AppState } from "react-native";
import {
  add,
  type BrowserConfiguration,
  clearPersistedSession,
  clearSleepTimer,
  configureBrowser,
  getActiveTrackIndex,
  getPlayback,
  getPlaybackError,
  getPlayWhenReady,
  getProgress,
  getRate,
  getSleepTimer,
  handleRemoteJumpBackward,
  handleRemoteJumpForward,
  handleRemoteNext,
  handleRemotePause,
  handleRemotePlay,
  handleRemotePrevious,
  handleRemoteSeek,
  handleRemoteStop,
  move,
  onActiveTrackChanged,
  onFavoriteChanged,
  onPlaybackChanged,
  onPlayWhenReadyChanged,
  onProgressUpdated,
  onSleepTimerChanged,
  pause,
  play,
  remove,
  removeUpcomingTracks,
  type RequestConfig,
  reset,
  retry,
  seekTo,
  setQueue,
  setFavorites,
  setRate,
  setRepeatMode,
  setSleepTimer,
  setupPlayer,
  type SetupPlayerOptions,
  setVolume,
  skip,
  type Track,
  updateNowPlaying,
} from "react-native-audio-browser";

import { deviceFetch } from "../sources/device-fetch.ts";
import { waitUntilConverted } from "./conversion.ts";
import { playbackModule } from "./playback-module.ts";
import { extraButtonCommands } from "./extra-buttons.ts";

// Plays a list with Android's own player, through react-native-audio-browser. That player owns the joins
// between Tracks, and between the files of a Book, and goes on when the phone is locked. What is playing
// is read from it each time instead of remembered here, because Android also pauses it by itself, as
// during a call.

/** Android starts with a second of sound at least, so it can also wait this far before the end. */
const END_SECONDS = 1;

/** The library reports a request once nothing has come for this long. */
const REPORTED_AFTER = 8000;

/**
 * Nothing answers here, so the library treats it as a lost connection and tries again. It is also what
 * the library falls back to when looking up an address takes more than 10 seconds.
 */
const UNREACHABLE = "http://localhost:9/";
/** The library doesn't try again when a file is missing. */
const MISSING = "file:///soundfold/missing";

const failure = playerFailure;
/** Not when it is on this device. */
const isOnServer = ({ url }: PlaybackFile) => Redacted.value(url).startsWith("http");
/** Whether it was found to be neither on this device nor in reach. */
const isNotHere = (entry: Entry): entry is Entry & { found: PlayerFailure } =>
  entry.found instanceof PlayerFailure && entry.found.reason === "not-downloaded";
/** What the build brings can't be looked for this way, and doesn't go away. */
const isStillHere = ({ url }: PlaybackFile) =>
  !Redacted.value(url).startsWith("file:") || new File(Redacted.value(url)).exists;
const messageOf = (error: unknown) => (error instanceof Error ? error.message : undefined);

interface List {
  readonly items: ReadonlyArray<PlaybackItem>;
  readonly start: PlaybackStart;
  readonly resolve: (item: PlaybackItem, signal: AbortSignal) => Promise<PlaybackMedia>;
}

/** An item in the library's queue. */
interface Entry {
  readonly id: string;
  item: PlaybackItem;
  /** What the last lookup gave. */
  found?: PlaybackFile | PlayerFailure;
  /** The files of a Book. Looking it up again can make the server close the ones that are playing. */
  media?: PlaybackMedia;
  /** The parts that have an address from `media`. If Android asks again, it may not have worked. */
  given?: Set<number>;
  /** Android has to know this before it asks for the address. */
  isConversion?: boolean;
  /** When the wait for its conversion began, unless it was heard since. */
  convertingSince?: number;
  /** Whether a file that is gone was already looked up again since anything was heard. */
  renewed?: boolean;
}

/** How long a conversion may keep the first sound away while the server goes on answering. */
const LONGEST_CONVERSION = 60_000;

/** A change to one part of the library's queue. */
interface Exchange {
  /** Where the first one goes in or out. */
  readonly at: number;
  readonly added: ReadonlyArray<Entry>;
  readonly removed: number;
  /** The whole part afterwards. */
  readonly next: ReadonlyArray<Entry>;
}

/**
 * The library removes items one by one, and each takes longer in a long queue. Shuffling 5,000 of them
 * that way stopped the app for more than 45 seconds.
 */
const MOST_REMOVED = 10;

/** What Android shows and does for each button on the lock screen, a headset or a car. */
function handleButtons(press: (command: RemoteCommand) => void) {
  const stopHandling = [
    handleRemotePlay,
    handleRemotePause,
    handleRemoteStop,
    handleRemoteNext,
    handleRemotePrevious,
    handleRemoteSeek,
    handleRemoteJumpForward,
    handleRemoteJumpBackward,
  ];
  handleRemotePlay(() => press({ type: "play" }));
  handleRemotePause(() => press({ type: "pause" }));
  handleRemoteStop(() => press({ type: "pause" }));
  handleRemoteNext(() => press({ type: "next" }));
  handleRemotePrevious(() => press({ type: "previous" }));
  handleRemoteSeek(({ position }) => press({ type: "seek", positionSeconds: position }));
  handleRemoteJumpForward(() => press({ type: "skip-forward" }));
  handleRemoteJumpBackward(() => press({ type: "skip-back" }));
  const ours = playbackModule().addListener("onPlaybackCommand", ({ action }) => {
    const command = extraButtonCommands[action];
    if (command) press(command);
  });
  return () => {
    ours.remove();
    for (const handle of stopHandling) handle(undefined);
  };
}

/** Asks the server for a file that couldn't be played, and fails with what is wrong. */
async function askServer(file: PlaybackFile): Promise<void> {
  const request = new AbortController();
  const timer = setTimeout(() => request.abort(), silenceLimits.server);
  try {
    const reply = await deviceFetch(Redacted.value(file.url), {
      ...(file.headers ? { headers: Redacted.value(file.headers) } : {}),
      credentials: "omit",
      signal: request.signal,
    });
    const reason = audioReplyFailure(reply.status, reply.headers.get("content-type"));
    if (reason) throw reason;
  } catch (error) {
    throw error instanceof PlayerFailure ? error : failure("connection");
  } finally {
    clearTimeout(timer);
    request.abort();
  }
}

/**
 * Without anything after the current item, Android leaves out Next, which skips in a Book. It keeps Next
 * while its own list repeats, so that is on until this long before the end. By then it would load the
 * start again.
 */
const REPEAT_UNTIL = 30;

function checkPosition(item: PlaybackItem | undefined, seconds: number) {
  if (!item || !(seconds >= 0 && seconds <= item.durationSeconds))
    throw failure("invalid-position");
}

/** Starts the one player that the app has. */
export async function startAndroidEngine(
  emit: (event: PlayerEvent) => void,
  press: (command: RemoteCommand) => void,
  /** Notes in the log how a request to the server went. */
  log: (request: Promise<void>, playing: PlaybackItem | undefined) => void,
  car: Pick<BrowserConfiguration, "tabs" | "routes">,
  favouriteChanged?: (id: string, value: boolean) => void,
) {
  // Android keeps the last queue after it closes the app, so an id must not come back.
  const launch = Date.now().toString(36);
  let lastId = 0;
  let list: List | undefined;
  let entries: ReadonlyArray<Entry> = [];
  let index = -1;
  let favouriteIds: ReadonlySet<string> | undefined;
  let repeat: Repeat = "off";
  /** Counts commands that take over from the ones before. */
  let turn = 0;
  let lookups = new AbortController();
  let stopped: PlayerFailure | undefined;
  /** The turn whose error is being looked into. */
  let explaining: number | undefined;
  /** Whether anything of the current item was heard. */
  let started = false;
  /** Whether it stopped and nothing was heard since. */
  let isSilentSinceStop = false;
  let silentSince: number | undefined;
  /** When something last came from the server, as far as is known. */
  let servedAt = 0;
  let published = idlePlayer;
  let sleepTimer: SleepTimer | undefined;
  let sleepingEntry: Entry | undefined;
  let sleepToken = 0;
  let sleepPosition: number | undefined;
  let usualVolume = 1;
  let continuedFade: { readonly volume: number; readonly seconds: number } | undefined;
  let positionRevision = 0;
  let seeking:
    | { readonly from: number; readonly to: number; readonly requestedAt: number }
    | undefined;
  let words: string | undefined;
  /** The options that Android has now. */
  let configured = "";
  /** Whether Android's own list repeats only to keep Next. */
  let keepsNext = false;
  /** Counts the jumps in a conversion, each of which waits for the server. */
  let jumps = 0;
  /** Where the one that waits goes, so that the next one starts from there. */
  let awaited: number | undefined;
  /** Those waiting for something to change. */
  const waiting = new Set<() => void>();

  /** What Android has to know about the Medium. It pauses speech, and only softens music, for others. */
  function optionsFor(item: PlaybackItem | undefined): SetupPlayerOptions {
    const spoken = isSpoken(item);
    const { backSeconds, forwardSeconds } = item?.skips ?? defaultSkips;
    return {
      // Each one wakes the app, also while the phone is locked.
      progressUpdateEventInterval: 1,
      // The shorter limit is kept above. The library would start it at the first failure instead of with
      // the silence, and not at all while the phone is offline.
      retry: {
        firstConnectMaxRetryDurationMs: silenceLimits.stopped,
        maxRetryDurationMs: silenceLimits.stopped,
      },
      // Only for the picture on the button. The core decides how far a press goes.
      backwardJumpInterval: backSeconds,
      forwardJumpInterval: forwardSeconds,
      capabilities: {
        jumpBackward: spoken,
        jumpForward: spoken,
        shuffleMode: false,
        repeatMode: false,
        playbackRate: false,
        favorite: favouriteChanged !== undefined && !spoken,
      },
      android: {
        remoteButtonLayout: spoken
          ? { back: "jump-backward", forward: "jump-forward", overflow: [] }
          : favouriteChanged
            ? { back: "skip-to-previous", forward: "skip-to-next", overflow: ["favorite"] }
            : null,
        audioContentType: spoken ? "speech" : "music",
        handleAudioBecomingNoisy: true,
        wakeMode: "network",
        appKilledPlaybackBehavior: "continue-playback",
      },
    };
  }

  /** Android does this before anything that it is asked later, so nothing waits for it. */
  function configureFor(item: PlaybackItem | undefined) {
    const options = optionsFor(item);
    const key = JSON.stringify(options);
    if (key === configured) return;
    configured = key;
    void setupPlayer(options);
  }

  const makeEntry = (item: PlaybackItem): Entry => ({ id: `${launch}-${(lastId += 1)}`, item });

  const toTrack = ({ id, item, isConversion }: Entry): Track => ({
    id,
    src: `${UNREACHABLE}${id}${isConversion ? ".m3u8" : ""}`,
    title: item.title,
    ...(item.secondLine === undefined ? {} : { artist: item.secondLine }),
    ...(item.cover ? { artwork: Redacted.value(item.cover) } : {}),
    duration: item.durationSeconds,
    ...(favouriteChanged && {
      // Newly queued native IDs have no stamped heart until we give the player one.
      favorited: item.medium === "music" && favouriteIds?.has(item.id) === true,
    }),
    // Our Kotlin reads these. They aren't sent to the server.
    request: {
      headers: {
        "x-soundfold-gain-db": String(item.gainDb),
        ...(isSpoken(item) ? { "x-soundfold-exact-seeking": "true" } : {}),
        ...(item.parts && !isConversion
          ? {
              "x-soundfold-book-parts": JSON.stringify(
                item.parts.map((seconds, part) => ({
                  src: `${UNREACHABLE}${id}/${part}`,
                  durationMs: Math.round(seconds * 1000),
                })),
              ),
            }
          : {}),
      },
    },
  });

  /** Android asks this list whenever it gets a Track, so new ones must be in it first. */
  function syncFavourites(queued = entries) {
    if (favouriteChanged) {
      setFavorites(
        queued.flatMap(({ id, item }) =>
          item.medium === "music" && favouriteIds?.has(item.id) ? [id] : [],
        ),
      );
    }
  }

  function status(): PlayerSnapshot["status"] {
    if (sleepPosition !== undefined) return "paused";
    const { state, error } = getPlayback();
    if (stopped || state === "error") return "failed";
    if (state === "ended") return "ended";
    // Android can also silence the player while it still means to play, as during a call.
    if (!getPlayWhenReady() || state === "paused") return "paused";
    const silent = silentSince === undefined ? 0 : performance.now() - silentSince;
    return error?.retrying === true || silent > silenceLimits.noticeable
      ? "reconnecting"
      : "playing";
  }

  function snapshot(): PlayerSnapshot {
    const item = entries[index]?.item;
    if (!item) return idlePlayer;
    const { position, duration } = getProgress();
    const { state } = getPlayback();
    return {
      status: status(),
      index,
      item,
      positionSeconds:
        sleepPosition ?? awaited ?? Math.min(Math.max(position, 0), item.durationSeconds),
      positionRevision,
      // A conversion has no length until all of it has arrived, so a jump may not land in the right place.
      seekingLimited: (state === "playing" || state === "ready") && duration === 0,
      // It comes back as a float, such as 1.2000000476837158.
      speed: Math.round(getRate() * 100) / 100,
      sleepPaused: sleepPosition !== undefined,
    };
  }

  function publish() {
    let state = snapshot();
    // Native seeks are queued. The first snapshot after asking may still have the old position.
    if (seeking) {
      const { from, to, requestedAt } = seeking;
      const landed = to < from ? state.positionSeconds < from : state.positionSeconds >= to - 0.001;
      // A conversion can clamp or ignore the seek. Rebase on the observed position after
      // two progress intervals so a failed seek can't suppress the rest of the Track.
      if (landed || performance.now() - requestedAt >= 2000) seeking = undefined;
      if (state.positionSeconds !== published.positionSeconds)
        state = { ...state, positionRevision: ++positionRevision };
    }
    const same =
      state.status === published.status &&
      state.item === published.item &&
      state.index === published.index &&
      state.positionSeconds === published.positionSeconds &&
      state.positionRevision === published.positionRevision &&
      state.seekingLimited === published.seekingLimited &&
      state.speed === published.speed &&
      state.sleepPaused === published.sleepPaused;
    if (same) return;
    // The library drops the words when the Track changes.
    const shown = state.index === published.index ? words : undefined;
    words = playbackStatusText(state.status, stopped?.reason);
    if (words !== shown) updateNowPlaying(words === undefined ? null : { artist: words });
    published = state;
    emit({ type: "state", state });
  }

  /** The item that Android goes on with by itself, unless it is the same one again. */
  function nextIndex() {
    if (repeat === "track") return undefined;
    if (index + 1 < entries.length) return index + 1;
    return repeat === "queue" && index > 0 ? 0 : undefined;
  }

  /** Whether the current item was heard to its end, and the next one is awaited. */
  function isAtJoin() {
    const { position, duration } = getProgress();
    return (
      started &&
      duration > END_SECONDS &&
      position > duration - END_SECONDS &&
      nextIndex() !== undefined
    );
  }

  function armBoundary(entry: Entry | undefined) {
    sleepingEntry = entry;
    const boundary = sleepTimer?.kind === "time" ? undefined : sleepTimer;
    const position =
      boundary && boundary.positionSeconds < boundary.item.durationSeconds
        ? Math.round(boundary.positionSeconds * 1000)
        : null;
    playbackModule().sleepAt(entry?.id ?? null, position, ++sleepToken);
  }

  function useTimer(next: SleepTimer | undefined) {
    if (next === sleepTimer) return;
    const before = sleepTimer;
    sleepTimer = next;
    if (before?.kind === "time") {
      clearSleepTimer();
      if (continuedFade) {
        continuedFade = undefined;
        setVolume(usualVolume);
      }
    }
    if (sleepingEntry) armBoundary(undefined);
    if (next?.kind === "time") {
      setSleepTimer(Math.max(0, (next.deadline - Date.now()) / 1000), {
        fadeDuration: sleepFadeSeconds,
      });
    } else if (next) {
      const current = entries[index];
      if (isSleepItem(next.item, current?.item)) armBoundary(current);
    }
    emit({ type: "sleep-timer", timer: next });
  }

  function followSleep(at: number) {
    const current = sleepTimer;
    if (!current) return;
    if (current.kind === "time") {
      if (Date.now() + 1 < current.deadline || getPlayWhenReady()) return;
      const wasPlaying = published.status === "playing" || published.status === "reconnecting";
      if (wasPlaying && getSleepTimer()) return;
      if (wasPlaying && getPlayback().state !== "ended") sleepPosition = snapshot().positionSeconds;
      useTimer(undefined);
    } else if (sleepingEntry) {
      const endedHere = entries[at] === sleepingEntry && getPlayback().state === "ended";
      if (playbackModule().sleepBoundaryFired() === sleepToken || endedHere) {
        sleepPosition = current.positionSeconds;
        useTimer(undefined);
      } else if (entries[at] !== sleepingEntry) {
        useTimer(undefined);
      }
    }
  }

  /** Follows what the player does. The caller says if it has just asked for another item itself. */
  function look(isOurs = false): void {
    const now = list ? (getActiveTrackIndex() ?? -1) : -1;
    followSleep(now);
    // What Android kept from before it closed the app isn't ours to report.
    if (!list) return;
    // Going on to the next item takes a player that plays, so a listener chose this one in the car's
    // Queue. The library only moves there.
    const isPicked =
      !isOurs && now !== index && (published.status === "paused" || published.status === "failed");
    if (now !== index) {
      sleepPosition = undefined;
      seeking = undefined;
      awaited = undefined;
      // Something else was chosen from the car's own list.
      if (stopped) takeOver();
      moveTo(now);
    }
    keepNext();
    const { state, error } = getPlayback();
    if (state === "error") void explain();
    if (state === "playing") {
      started = true;
      isSilentSinceStop = false;
      const entry = entries[index];
      if (entry) {
        entry.renewed = false;
        delete entry.convertingSince;
      }
    }
    if (!stopped && getPlayWhenReady() && (state === "loading" || state === "buffering")) {
      const time = performance.now();
      const isFirst = silentSince === undefined;
      silentSince ??= time;
      const next = isAtJoin() && !sleepingEntry ? nextIndex() : undefined;
      const awaitedEntry = entries[next ?? index];
      // One that was playing gets its time to go on.
      const isNew = next !== undefined || !started || isSilentSinceStop;
      if (isNew && awaitedEntry && isNotHere(awaitedEntry)) {
        // What was found while it loaded ahead can be out of date, so it is looked up once more.
        if (isFirst) tryAnew(awaitedEntry);
        else return stopAt(next, awaitedEntry.found);
      }
      const { isConversion, item } = entries[index] ?? {};
      // For an exact place in a long MP3, Android first reads all that comes before. That can take
      // longer than the limit, which counts only from when nothing more comes.
      if (isSpoken(item) && !isConversion && !error?.retrying) servedAt = time - REPORTED_AFTER;
      const limit = started && !isAtJoin() ? silenceLimits.stopped : silenceLimits.neverStarted;
      if (time - Math.max(silentSince, servedAt) > limit)
        return stopAt(next, failure("connection"));
    } else {
      silentSince = undefined;
    }
    publish();
    for (const check of waiting) check();
    if (isPicked) press({ type: "play" });
  }

  /** Another item is the current one now. */
  function moveTo(now: number) {
    index = now;
    started = false;
    isSilentSinceStop = false;
    silentSince = undefined;
    const item = entries[index]?.item;
    configureFor(item);
    setRate(item?.speed ?? 1);
  }

  /** Stops at what is awaited. The next item becomes the current one first, so that it is what is shown. */
  function stopAt(next: number | undefined, error: PlayerFailure) {
    if (next !== undefined) {
      // Before it opens anything, so that nothing is asked for it.
      stopped = error;
      pause();
      skip(next, 0);
      positionRevision += 1;
      moveTo(next);
    }
    fail(error);
  }

  /** Puts an item in the queue as new, which looks it up now instead of when the next try is due. */
  function tryAnew(entry: Entry) {
    delete entry.found;
    replaceEntry(entry);
  }

  /** Keeps Next for a Book or an Episode that nothing follows. */
  function keepNext() {
    const item = entries[index]?.item;
    const isNeeded =
      item !== undefined &&
      isSpoken(item) &&
      repeat === "off" &&
      index === entries.length - 1 &&
      getPlayback().state !== "ended" &&
      item.durationSeconds - getProgress().position > REPEAT_UNTIL * getRate();
    if (isNeeded === keepsNext) return;
    keepsNext = isNeeded;
    setRepeatMode(isNeeded ? "queue" : repeat);
  }

  function fail(error: PlayerFailure) {
    stopped = error;
    isSilentSinceStop = true;
    pause();
    // The core has to know first that it stopped.
    publish();
    emit({ type: "failure", error });
  }

  /** Finds out why the player gave up, and says so. */
  async function explain() {
    if (stopped || explaining === turn) return;
    const self = turn;
    const gone = entries[(isAtJoin() ? nextIndex() : undefined) ?? index];
    // The server ends the session that an address belongs to, as when it starts again.
    if (
      gone &&
      isSpoken(gone.item) &&
      getPlaybackError()?.kind === "not-found" &&
      gone.found &&
      !(gone.found instanceof PlayerFailure) &&
      !gone.renewed
    ) {
      gone.renewed = true;
      retry();
      return;
    }
    explaining = self;
    const reason = await findReason();
    // Another command took over. If its own try fails too, that one is looked into.
    if (self !== turn) return;
    fail(reason);
    look();
  }

  /** A failure of what Android loads ahead has to say so. */
  const failureOf = (entry: Entry | undefined, { reason, detail }: PlayerFailure) =>
    new PlayerFailure({
      reason,
      ...(detail && { detail }),
      ...(entry && entry !== entries[index] && { item: entry.item }),
    });

  async function findReason(): Promise<PlayerFailure> {
    const error = getPlaybackError();
    const said = error && `${error.code}: ${error.message}`;
    // The one that failed to load may be the next one, which Android loads ahead.
    const failed = [entries[index], entries[nextIndex() ?? index]].find(
      (entry) => entry?.found instanceof PlayerFailure,
    );
    if (failed?.found instanceof PlayerFailure) return failureOf(failed, failed.found);
    switch (error?.kind) {
      case "offline":
      case "unreachable":
      case "server-error":
      case "stalled":
        return failure("connection", said);
      case "not-found":
        return failure("media-missing", said);
      case "rejected":
      case "unplayable":
      case "unknown":
      case undefined: {
        const entry = entries[(isAtJoin() ? nextIndex() : undefined) ?? index];
        const file = entry?.found;
        if (!file || file instanceof PlayerFailure)
          return failureOf(entry, failure("unavailable", said));
        if (!isOnServer(file)) return failureOf(entry, failure("unsupported-media", said));
        return ask(file).then(
          () => failureOf(entry, failure("unsupported-media", said)),
          (reason: unknown) =>
            failureOf(
              entry,
              reason instanceof PlayerFailure ? reason : failure("unavailable", said),
            ),
        );
      }
    }
  }

  function ask(file: PlaybackFile) {
    const asked = askServer(file);
    log(asked, entries[index]?.item);
    return asked;
  }

  /** The files of an item. Those of a Book are kept while the server still has them. */
  async function findFiles(entry: Entry, part: number, { resolve }: List, signal: AbortSignal) {
    const file = entry.media?.files[part];
    // A Download can be removed while it plays.
    if (file && !isOnServer(file) && !isStillHere(file)) delete entry.media;
    if (entry.media && entry.given?.has(part)) {
      const isThere =
        // A new session would start the conversion over.
        (entry.item.parts !== undefined || entry.isConversion === true) &&
        file !== undefined &&
        (!isOnServer(file) ||
          (await ask(file).then(
            () => true,
            (reason: unknown) => {
              if (reason instanceof PlayerFailure && reason.reason === "connection") throw reason;
              return false;
            },
          )));
      if (!isThere) delete entry.media;
    }
    if (!entry.media) {
      entry.given = new Set();
      entry.media = await resolve(entry.item, signal);
    }
    entry.given?.add(part);
    return entry.media.files;
  }

  /** Puts an item in the queue again, with what is known about it by now. */
  function replaceEntry(entry: Entry) {
    const at = entries.indexOf(entry);
    if (at === -1) return;
    const { position } = getProgress();
    entry.given?.clear();
    add(toTrack(entry), at + 1);
    if (at === index) skip(at + 1, position);
    remove(at);
  }

  /** Gives the address of a file, just before Android opens it. It asks again after a failure. */
  async function locate({ id, src }: Track): Promise<RequestConfig> {
    const entry = entries.find((one) => one.id === id);
    // From before Android closed the app: another list replaces it before anything is heard. Or it gave
    // up, but the library goes on trying the next Track, even while paused.
    if (!entry || !list || stopped) return { path: UNREACHABLE };
    const { signal } = lookups;
    const part = Number(/\/(\d+)$/u.exec(src?.slice(UNREACHABLE.length) ?? "")?.[1] ?? 0);
    try {
      const files = await findFiles(entry, part, list, signal);
      signal.throwIfAborted();
      // It is one file, however many the Book has.
      const isConversion = files[0].contentType === HLS;
      const file = files[isConversion ? 0 : part];
      if (!file) throw failure("media-missing");
      if (isConversion !== (entry.isConversion ?? false)) {
        entry.isConversion = isConversion;
        replaceEntry(entry);
        return { path: UNREACHABLE };
      }
      if (
        isConversion &&
        !(await convert(
          entry,
          file,
          entries[index] === entry ? (awaited ?? getProgress().position) : 0,
          signal,
        ))
      )
        return { path: UNREACHABLE };
      entry.found = file;
      return {
        path: Redacted.value(file.url),
        ...(file.headers ? { headers: { ...Redacted.value(file.headers) } } : {}),
      };
    } catch (error) {
      if (signal.aborted) return { path: UNREACHABLE };
      entry.found =
        error instanceof PlayerFailure ? error : failure("unavailable", messageOf(error));
      // The library tries again, because the Source can be back before this is to be heard.
      return { path: isOutOfReach(entry.found) ? UNREACHABLE : MISSING };
    } finally {
      look();
    }
  }

  /** Ends once the server has made enough to play from there, or with false when that takes long. */
  function convert(entry: Entry, file: PlaybackFile, seconds: number, signal: AbortSignal) {
    const since = (entry.convertingSince ??= performance.now());
    const converted = waitUntilConverted(file, seconds, signal, () => {
      const now = performance.now();
      // The first start may take longer when the server is there and working.
      if (!started && silentSince !== undefined && now - since < LONGEST_CONVERSION)
        silentSince = now;
    });
    log(
      converted.then(() => {}),
      entries[index]?.item,
    );
    return converted;
  }

  /** Ends when something is true, or when another command takes over. */
  function until(condition: () => boolean): Promise<void> {
    const self = turn;
    return new Promise((done, failed) => {
      const check = () => {
        if (self === turn && !condition() && !stopped) return;
        waiting.delete(check);
        if (self === turn && stopped) failed(stopped);
        else done();
      };
      waiting.add(check);
      check();
    });
  }

  /** Starts a command that takes over from the ones before. */
  function takeOver() {
    turn += 1;
    stopped = undefined;
    for (const check of waiting) check();
  }

  /** Makes sure that Android has done what it was asked, because play and pause don't wait for it. */
  function settle() {
    getActiveTrackIndex();
    look(true);
  }

  /**
   * Ends when the current item can be played, or there seems to be no connection. Whoever loads it can
   * then play it, which shows "Reconnecting…" and starts the limit.
   */
  const untilLoaded = () =>
    Promise.race([
      until(() => {
        const { state, error } = getPlayback();
        // Why it failed is found out first.
        const isLoading = state === "loading" || state === "buffering" || state === "error";
        return error?.retrying === true || (entries[index]?.found !== undefined && !isLoading);
      }),
      new Promise<void>((done) => setTimeout(done, silenceLimits.noticeable)),
    ]);

  playbackModule().install();
  const stopHandling = handleButtons(press);
  configureBrowser({ ...car, media: { resolve: locate }, androidControllerOfflineError: false });
  await setupPlayer(optionsFor(undefined));
  const follow = () => look();
  const foreground = AppState.addEventListener("change", (state) => {
    // While paused, Android can sleep through a native uptime deadline.
    if (state === "active" && sleepTimer?.kind === "time") look();
  });
  const listeners = [
    onPlaybackChanged.addListener(follow),
    onPlayWhenReadyChanged.addListener(follow),
    onActiveTrackChanged.addListener(({ lastTrack, lastPosition }) => {
      // The native player reports the actual position it left, including the last partial tick.
      const item = published.item;
      if (
        item &&
        lastTrack &&
        entries[published.index]?.id === lastTrack.id &&
        !seeking &&
        published.positionRevision === positionRevision &&
        lastPosition > published.positionSeconds
      ) {
        emit({
          type: "state",
          state: {
            ...published,
            positionSeconds: Math.min(lastPosition, item.durationSeconds),
          },
        });
      }
      follow();
    }),
    onProgressUpdated.addListener(follow),
    onSleepTimerChanged.addListener((native) => {
      if (native || sleepTimer?.kind !== "time" || getSleepTimer()) return;
      const remaining = (sleepTimer.deadline - Date.now()) / 1000;
      if (remaining > 0.001) {
        // The library restores its starting volume on pause. Continue from the current
        // point in its -50 dB ramp if there was already a fade.
        const { volume, seconds } = continuedFade ?? {
          volume: usualVolume,
          seconds: sleepFadeSeconds,
        };
        if (remaining < seconds) {
          const faded = volume * 10 ** ((-50 / 20) * (1 - remaining / seconds));
          continuedFade = { volume: faded, seconds: remaining };
          setVolume(faded);
        }
        setSleepTimer(remaining, { fadeDuration: sleepFadeSeconds });
      } else if (list) look();
      else useTimer(undefined);
    }),
  ];

  if (favouriteChanged) {
    listeners.push(
      onFavoriteChanged.addListener(({ track, favorited }) => {
        const item = entries.find(({ id }) => id === track.id)?.item;
        if (item?.medium === "music") favouriteChanged(item.id, favorited);
      }),
    );
  }

  /** What has to go and come so that a part of Android's queue, from `from`, holds these items. */
  function compare(
    from: number,
    old: ReadonlyArray<Entry>,
    items: ReadonlyArray<PlaybackItem>,
  ): Exchange {
    const shorter = Math.min(old.length, items.length);
    const isSame = (one: Entry | undefined, item: PlaybackItem | undefined) =>
      one?.item.id === item?.id && one?.item.gainDb === item?.gainDb;
    let start = 0;
    while (start < shorter && isSame(old[start], items[start])) start++;
    let end = 0;
    while (end < shorter - start && isSame(old.at(-1 - end), items.at(-1 - end))) end++;

    const added = items.slice(start, items.length - end).map(makeEntry);
    const next = [...old.slice(0, start), ...added, ...old.slice(old.length - end)];
    return { at: from + start, added, removed: old.length - start - end, next };
  }

  function exchange({ at, added, removed }: Exchange) {
    // In this order, there is something to go on with if the current item ends just now.
    if (added.length > 0) add(added.map(toTrack), at);
    if (removed > 0) remove(Array.from({ length: removed }, (_, one) => at + added.length + one));
  }

  /** Puts these around the current item, which is at `now`. It takes everything else away at once. */
  function surround(now: number, earlier: ReadonlyArray<Entry>, later: ReadonlyArray<Entry>): void {
    const wasEnded = getPlayback().state === "ended";
    if (now > 0) move(now, 0);
    removeUpcomingTracks();
    if (later.length > 0) add(later.map(toTrack));
    if (earlier.length > 0) add(earlier.map(toTrack), 0);
    // The current item ended while nothing came after it.
    const hasEnded = !wasEnded && getPlayback().state === "ended";
    if (hasEnded && later.length > 0) skip(earlier.length + 1, 0);
  }

  return {
    snapshot: () => {
      // A list is changed around what is heard now.
      look();
      return snapshot();
    },
    syncFavourites: (ids: ReadonlySet<string> | undefined) => {
      favouriteIds = ids;
      syncFavourites();
    },
    prepare: async (next: List) => {
      const current = next.items[next.start.index];
      checkPosition(current, next.start.positionSeconds);
      if (
        sleepTimer &&
        sleepTimer.kind !== "time" &&
        (!isSleepItem(sleepTimer.item, current) ||
          next.start.positionSeconds >= sleepTimer.positionSeconds)
      )
        useTimer(undefined);
      sleepPosition = undefined;
      lookups.abort();
      lookups = new AbortController();
      jumps += 1;
      list = next;
      seeking = undefined;
      awaited = undefined;
      positionRevision += 1;
      entries = next.items.map(makeEntry);
      syncFavourites();
      pause();
      configureFor(next.items[next.start.index]);
      setQueue(entries.map(toTrack), next.start.index, next.start.positionSeconds);
      index = -1;
      if (sleepTimer && sleepTimer.kind !== "time") armBoundary(entries[next.start.index]);
      takeOver();
      settle();
      await untilLoaded();
    },
    changeList: (items: ReadonlyArray<PlaybackItem>, at: number) => {
      const current = items[at];
      if (!list || !current) throw failure("invalid-position");
      look();
      // Android may have gone on to the next one just now, so what is meant isn't always at `index`.
      const same = entries.findIndex(({ item }) => item === current);
      const before = same === -1 ? index : same;
      const later = compare(before + 1, entries.slice(before + 1), items.slice(at + 1));
      const earlier = compare(0, entries.slice(0, before), items.slice(0, at));
      syncFavourites([...entries, ...later.added, ...earlier.added]);
      if (later.removed + earlier.removed > MOST_REMOVED) {
        surround(before, earlier.next, later.next);
      } else {
        exchange(later);
        exchange(earlier);
      }
      entries = [...earlier.next, ...entries.slice(before, before + 1), ...later.next];
      for (const [position, item] of items.entries()) {
        const entry = entries[position];
        if (entry) entry.item = item;
      }
      list = { ...list, items, start: { index: 0, positionSeconds: 0 } };
      index += at - before;
      // A Book can have other skip lengths now.
      configureFor(current);
      settle();
    },
    setRepeat: (mode: Repeat) => {
      repeat = mode;
      keepsNext = false;
      setRepeatMode(mode);
      if (list) keepNext();
    },
    play: async () => {
      if (!list) throw failure("invalid-position");
      if (sleepTimer?.kind === "time" && sleepTimer.deadline <= Date.now() && !getPlayWhenReady())
        useTimer(undefined);
      const { state } = getPlayback();
      const leftAtEnd = sleepPosition !== undefined && state === "ended";
      sleepPosition = undefined;
      if (leftAtEnd) {
        settle();
        return;
      }
      const current = entries[index];
      // While the phone says it is offline, the library would wait for that to change, but the
      // Source can answer all the same.
      const wasAway = stopped !== undefined && isOutOfReach(stopped);
      const at = stopped && isAtJoin() ? nextIndex() : undefined;
      const next = at === undefined ? undefined : entries[at];
      takeOver();
      if (next && at !== undefined) {
        // As new, it is tried now, and not when the library's next try is due.
        add(toTrack(next), at);
        remove(at + 1);
      } else if (current && (wasAway || isNotHere(current))) tryAnew(current);
      if (state === "ended") {
        positionRevision += 1;
        seeking = undefined;
        skip(list.start.index, list.start.positionSeconds);
      }
      play();
      settle();
      await until(() => getPlayback().state === "playing" || !getPlayWhenReady());
    },
    pause: () => {
      const failed = stopped;
      takeOver();
      stopped = failed;
      pause();
      settle();
    },
    unload: () => {
      useTimer(undefined);
      sleepPosition = undefined;
      seeking = undefined;
      awaited = undefined;
      jumps += 1;
      lookups.abort();
      lookups = new AbortController();
      list = undefined;
      entries = [];
      index = -1;
      syncFavourites();
      takeOver();
      // The library keeps the last queue, with its titles, for after a restart.
      reset();
      clearPersistedSession();
      publish();
    },
    seek: async (seconds: number) => {
      const entry = entries[index];
      checkPosition(entry?.item, seconds);
      publish();
      if (sleepTimer && sleepTimer.kind !== "time" && seconds >= sleepTimer.positionSeconds)
        useTimer(undefined);
      sleepPosition = undefined;
      jumps += 1;
      const jump = jumps;
      if (entry?.isConversion && entry.found && !(entry.found instanceof PlayerFailure)) {
        awaited = seconds;
        positionRevision += 1;
        publish();
        // Android gives up on a piece that isn't there yet.
        await convert(entry, entry.found, seconds, lookups.signal).catch(() => false);
        if (jump !== jumps || entries[index] !== entry) return;
        awaited = undefined;
      }
      const from = snapshot().positionSeconds;
      seeking =
        seconds === from ? undefined : { from, to: seconds, requestedAt: performance.now() };
      positionRevision += 1;
      seekTo(seconds);
      settle();
    },
    skipTo: async (at: number) => {
      checkPosition(entries[at]?.item, 0);
      if (at !== index && sleepTimer && sleepTimer.kind !== "time") useTimer(undefined);
      sleepPosition = undefined;
      jumps += 1;
      takeOver();
      seeking = undefined;
      awaited = undefined;
      positionRevision += 1;
      skip(at, 0);
      settle();
      await untilLoaded();
    },
    setSpeed: (speed: number) => {
      if (!(speed > 0 && Number.isFinite(speed))) throw failure("invalid-position");
      setRate(speed);
      settle();
    },
    setVolume: (volume: number) => {
      if (!(volume >= 0 && volume <= 1)) throw failure("invalid-position");
      usualVolume = volume;
      setVolume(volume);
    },
    setSleepTimer: useTimer,
    close: () => {
      foreground.remove();
      for (const stopListening of listeners) stopListening();
      useTimer(undefined);
      stopHandling();
      lookups.abort();
      list = undefined;
      pause();
    },
  };
}
