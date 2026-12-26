import { t } from "@lingui/core/macro";
import {
  audioReplyFailure,
  idlePlayer,
  type PlaybackFile,
  type PlaybackItem,
  type PlaybackMedia,
  type PlaybackStart,
  type PlayerEvent,
  PlayerFailure,
  type PlayerSnapshot,
  type RemoteCommand,
} from "@soundfold/core";
import * as Redacted from "effect/Redacted";
import { requireNativeModule } from "expo";
import { fetch } from "expo/fetch";
import {
  add,
  type BrowserConfiguration,
  configureBrowser,
  getActiveTrackIndex,
  getOnline,
  getPlayback,
  getPlaybackError,
  getPlayWhenReady,
  getProgress,
  handleRemoteJumpBackward,
  handleRemoteJumpForward,
  handleRemoteNext,
  handleRemotePause,
  handleRemotePlay,
  handleRemotePrevious,
  handleRemoteSeek,
  handleRemoteStop,
  onActiveTrackChanged,
  onPlaybackChanged,
  onPlayWhenReadyChanged,
  onProgressUpdated,
  pause,
  play,
  remove,
  type RequestConfig,
  seekTo,
  setQueue,
  setRate,
  setupPlayer,
  setVolume,
  skip,
  type Track,
  updateNowPlaying,
} from "react-native-audio-browser";

// Plays a list of music with Android's own player, through react-native-audio-browser. That player owns
// the joins between Tracks and goes on when the phone is locked. What is playing is read from it each
// time instead of remembered here, because Android also pauses it by itself, as during a call.

/** How long to go on trying in silence. docs/failures-and-diagnostics.md#the-connection-drops */
const NEVER_STARTED_LIMIT = 12_000;
const STOPPED_LIMIT = 120_000;
/** Silence for this long shows as "Reconnecting…", even if no request has failed yet. */
const NOTICEABLE = 3000;
/** Android starts with a second of sound at least, so it can also wait this far before the end. */
const END_SECONDS = 1;
/** A server that says nothing for this long counts as gone. */
const SILENT_SERVER = 10_000;

/**
 * Nothing answers here, so the library treats it as a lost connection and tries again. It is also what
 * the library falls back to when looking up an address takes more than 10 seconds.
 */
const UNREACHABLE = "http://localhost:9/";
/** The library doesn't try again when a file is missing. */
const MISSING = "file:///soundfold/missing";

const failure = (reason: PlayerFailure["reason"]) => new PlayerFailure({ reason });

interface List {
  readonly items: ReadonlyArray<PlaybackItem>;
  readonly start: PlaybackStart;
  readonly resolve: (item: PlaybackItem, signal: AbortSignal) => Promise<PlaybackMedia>;
}

/** An item in the library's queue. */
interface Entry {
  readonly id: string;
  readonly item: PlaybackItem;
  /** What the last lookup gave. */
  found?: PlaybackFile | PlayerFailure;
}

interface PlaybackModule {
  readonly install: () => void;
}

/** What Android shows and does for each button on the lock screen, a headset or a car. */
function handleButtons(press: (command: RemoteCommand) => void) {
  handleRemotePlay(() => press({ type: "play" }));
  handleRemotePause(() => press({ type: "pause" }));
  handleRemoteStop(() => press({ type: "pause" }));
  handleRemoteNext(() => press({ type: "next" }));
  handleRemotePrevious(() => press({ type: "previous" }));
  handleRemoteSeek(({ position }) => press({ type: "seek", positionSeconds: position }));
  handleRemoteJumpForward(({ interval }) => press({ type: "jump", seconds: interval }));
  handleRemoteJumpBackward(({ interval }) => press({ type: "jump", seconds: -interval }));
}

/** Asks what the server answers for a file that couldn't be played. */
async function askServer(file: PlaybackFile): Promise<PlayerFailure> {
  const request = new AbortController();
  const timer = setTimeout(() => request.abort(), SILENT_SERVER);
  try {
    const reply = await fetch(Redacted.value(file.url), {
      ...(file.headers ? { headers: Redacted.value(file.headers) } : {}),
      credentials: "omit",
      signal: request.signal,
    });
    return (
      audioReplyFailure(reply.status, reply.headers.get("content-type")) ??
      failure("unsupported-media")
    );
  } catch {
    return failure("connection");
  } finally {
    clearTimeout(timer);
    request.abort();
  }
}

function checkPosition(item: PlaybackItem | undefined, seconds: number) {
  if (!item || !(seconds >= 0 && seconds <= item.durationSeconds))
    throw failure("invalid-position");
}

/** Starts the one player that the app has. */
export async function startAndroidEngine(
  emit: (event: PlayerEvent) => void,
  press: (command: RemoteCommand) => void,
  car: Pick<BrowserConfiguration, "tabs" | "routes">,
) {
  // Android keeps the last queue after it closes the app, so an id must not come back.
  const launch = Date.now().toString(36);
  let lastId = 0;
  let list: List | undefined;
  let entries: ReadonlyArray<Entry> = [];
  let index = -1;
  /** Counts commands that take over from the ones before. */
  let turn = 0;
  let lookups = new AbortController();
  let stopped: PlayerFailure | undefined;
  /** Whether the reason for the player's own error is being looked up. */
  let explaining = false;
  /** Whether anything of the current item was heard. */
  let started = false;
  let silentSince: number | undefined;
  let published = idlePlayer;
  let words: string | undefined;
  /** Those waiting for something to change. */
  const waiting = new Set<() => void>();

  const makeEntry = (item: PlaybackItem): Entry => ({ id: `${launch}-${(lastId += 1)}`, item });

  const toTrack = ({ id, item }: Entry): Track => ({
    id,
    src: `${UNREACHABLE}${id}`,
    title: item.title,
    ...(item.secondLine === undefined ? {} : { artist: item.secondLine }),
    ...(item.cover ? { artwork: Redacted.value(item.cover) } : {}),
    duration: item.durationSeconds,
    // Our Kotlin reads this. It isn't sent to the server.
    request: { headers: { "x-soundfold-gain-db": String(item.gainDb) } },
  });

  function status(): PlayerSnapshot["status"] {
    const { state, error } = getPlayback();
    if (stopped || state === "error") return "failed";
    if (state === "ended") return "ended";
    // Android can also silence the player while it still means to play, as during a call.
    if (!getPlayWhenReady() || state === "paused") return "paused";
    const silent = silentSince === undefined ? 0 : performance.now() - silentSince;
    return error?.retrying === true || silent > NOTICEABLE ? "reconnecting" : "playing";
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
      positionSeconds: Math.min(Math.max(position, 0), item.durationSeconds),
      // A conversion has no length until all of it has arrived, so a jump may not land in the right place.
      seekingLimited: (state === "playing" || state === "ready") && duration === 0,
    };
  }

  function publish() {
    const state = snapshot();
    const same =
      state.status === published.status &&
      state.item === published.item &&
      state.index === published.index &&
      state.positionSeconds === published.positionSeconds &&
      state.seekingLimited === published.seekingLimited;
    if (same) return;
    // The library drops the words when the Track changes.
    const shown = state.index === published.index ? words : undefined;
    words =
      state.status === "reconnecting"
        ? t`Reconnecting…`
        : state.status === "failed"
          ? t`Try again`
          : undefined;
    if (words !== shown) updateNowPlaying(words === undefined ? null : { artist: words });
    published = state;
    emit({ type: "state", state });
  }

  /**
   * Whether an item that never started has had its time, where the library would allow the longer limit.
   * It does so while the phone itself is offline, and while it waits for the next item.
   */
  function hasOverrun(isRetrying = false) {
    if (!started) return isRetrying && !getOnline();
    const { position, duration } = getProgress();
    return duration > 0 && position > duration - END_SECONDS && index + 1 < entries.length;
  }

  /** Follows what the player does. */
  function look() {
    // What Android kept from before it closed the app isn't ours to report.
    if (!list) return;
    const now = getActiveTrackIndex() ?? -1;
    if (now !== index) {
      index = now;
      started = false;
      silentSince = undefined;
      setRate(entries[index]?.item.speed ?? 1);
    }
    const { state, error } = getPlayback();
    if (state === "error") void explain();
    if (state === "playing") started = true;
    if (getPlayWhenReady() && (state === "loading" || state === "buffering")) {
      silentSince ??= performance.now();
      if (performance.now() - silentSince > NEVER_STARTED_LIMIT && hasOverrun(error?.retrying))
        fail(failure("connection"));
    } else {
      silentSince = undefined;
    }
    publish();
    for (const check of waiting) check();
  }

  function fail(error: PlayerFailure) {
    stopped = error;
    // It also stops trying.
    pause();
    emit({ type: "failure", error });
  }

  /** Finds out why the player gave up, and says so. */
  async function explain() {
    if (stopped || explaining) return;
    explaining = true;
    const self = turn;
    const reason = await findReason();
    explaining = false;
    if (self !== turn) return;
    fail(reason);
    look();
  }

  async function findReason(): Promise<PlayerFailure> {
    const error = getPlaybackError();
    // The one that failed to load may be the next one, which Android loads ahead.
    const failed = [entries[index], entries[index + 1]].find(
      (entry) => entry?.found instanceof PlayerFailure,
    );
    if (failed?.found instanceof PlayerFailure) return failed.found;
    switch (error?.kind) {
      case "offline":
      case "unreachable":
      case "server-error":
      case "stalled":
        return failure("connection");
      case "not-found":
        return failure("media-missing");
      case "rejected":
      case "unplayable":
      case "unknown":
      case undefined: {
        const file = entries[index]?.found;
        return file && !(file instanceof PlayerFailure) ? askServer(file) : failure("unavailable");
      }
    }
  }

  /** Gives the address of a Track, just before Android opens it. It asks again after a failure. */
  async function locate({ id }: Track): Promise<RequestConfig> {
    const entry = entries.find((one) => one.id === id);
    // From before Android closed the app. Another list replaces it before anything is heard.
    if (!entry || !list) return { path: UNREACHABLE };
    const { signal } = lookups;
    try {
      const [file] = (await list.resolve(entry.item, signal)).files;
      entry.found = file;
      return {
        path: Redacted.value(file.url),
        ...(file.headers ? { headers: { ...Redacted.value(file.headers) } } : {}),
      };
    } catch (error) {
      if (signal.aborted) return { path: UNREACHABLE };
      entry.found = error instanceof PlayerFailure ? error : failure("unavailable");
      return { path: entry.found.reason === "connection" ? UNREACHABLE : MISSING };
    } finally {
      look();
    }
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
    look();
  }

  /** Ends when the current item can be played, or the first try found no connection. */
  const untilLoaded = () =>
    until(() => {
      const { state, error } = getPlayback();
      const isLoading = state === "loading" || state === "buffering";
      return error?.retrying === true || (entries[index]?.found !== undefined && !isLoading);
    });

  // oxlint-disable-next-line lingui/no-unlocalized-strings -- This is the Kotlin module's registered name.
  const native = requireNativeModule<PlaybackModule>("SoundfoldPlayback");
  native.install();
  handleButtons(press);
  configureBrowser({ ...car, media: { resolve: locate }, androidControllerOfflineError: false });
  await setupPlayer({
    // Each one wakes the app, also while the phone is locked.
    progressUpdateEventInterval: 1,
    retry: {
      firstConnectMaxRetryDurationMs: NEVER_STARTED_LIMIT,
      maxRetryDurationMs: STOPPED_LIMIT,
    },
    capabilities: { shuffleMode: false, repeatMode: false, playbackRate: false },
    android: {
      audioContentType: "music",
      handleAudioBecomingNoisy: true,
      wakeMode: "network",
      appKilledPlaybackBehavior: "continue-playback",
    },
  });
  const listeners = [
    onPlaybackChanged.addListener(look),
    onPlayWhenReadyChanged.addListener(look),
    onActiveTrackChanged.addListener(look),
    onProgressUpdated.addListener(look),
  ];

  return {
    snapshot,
    prepare: async (next: List) => {
      checkPosition(next.items[next.start.index], next.start.positionSeconds);
      lookups.abort();
      lookups = new AbortController();
      list = next;
      entries = next.items.map(makeEntry);
      pause();
      setQueue(entries.map(toTrack), next.start.index, next.start.positionSeconds);
      index = -1;
      takeOver();
      settle();
      await untilLoaded();
    },
    updateUpcoming: (items: ReadonlyArray<PlaybackItem>) => {
      if (!list) throw failure("invalid-position");
      look();
      const from = index + 1;
      const old = entries.slice(from);
      const changed = items.findIndex((item, at) => {
        const before = old[at]?.item;
        return before?.id !== item.id || before.gainDb !== item.gainDb;
      });
      // Android may have loaded the first ones already.
      const kept = from + (changed === -1 ? items.length : changed);
      const added = items.slice(kept - from).map(makeEntry);
      const removed = Array.from(entries.slice(kept).keys(), (at) => kept + added.length + at);
      entries = [...entries.slice(0, kept), ...added];
      // In this order, there is something to go on with if the current item ends just now.
      if (added.length > 0) add(added.map(toTrack), kept);
      if (removed.length > 0) remove(removed);
      look();
    },
    play: async () => {
      if (!list) throw failure("invalid-position");
      const { state } = getPlayback();
      takeOver();
      if (state === "ended") skip(list.start.index, list.start.positionSeconds);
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
    seek: (seconds: number) => {
      checkPosition(entries[index]?.item, seconds);
      seekTo(seconds);
      settle();
    },
    skipTo: async (at: number) => {
      checkPosition(entries[at]?.item, 0);
      takeOver();
      skip(at, 0);
      settle();
      await untilLoaded();
    },
    setSpeed: (speed: number) => {
      if (!(speed > 0 && Number.isFinite(speed))) throw failure("invalid-position");
      setRate(speed);
    },
    setVolume: (volume: number) => {
      if (!(volume >= 0 && volume <= 1)) throw failure("invalid-position");
      setVolume(volume);
    },
    close: () => {
      for (const stopListening of listeners) stopListening();
      lookups.abort();
      list = undefined;
      pause();
    },
  };
}
