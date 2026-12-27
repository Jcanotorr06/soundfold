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
  silenceLimits,
} from "@soundfold/core";
import * as Redacted from "effect/Redacted";
import { requireNativeModule } from "expo";
import { fetch } from "expo/fetch";
import {
  add,
  type BrowserConfiguration,
  configureBrowser,
  getActiveTrackIndex,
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
  onFavoriteChanged,
  onPlaybackChanged,
  onPlayWhenReadyChanged,
  onProgressUpdated,
  pause,
  play,
  remove,
  type RequestConfig,
  seekTo,
  setQueue,
  setFavorites,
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

/** Android starts with a second of sound at least, so it can also wait this far before the end. */
const END_SECONDS = 1;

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
  handleRemoteJumpForward(({ interval }) => press({ type: "jump", seconds: interval }));
  handleRemoteJumpBackward(({ interval }) => press({ type: "jump", seconds: -interval }));
  return () => {
    for (const handle of stopHandling) handle(undefined);
  };
}

/** Asks the server for a file that couldn't be played, and fails with what is wrong. */
async function askServer(file: PlaybackFile): Promise<void> {
  const request = new AbortController();
  const timer = setTimeout(() => request.abort(), silenceLimits.server);
  try {
    const reply = await fetch(Redacted.value(file.url), {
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

function checkPosition(item: PlaybackItem | undefined, seconds: number) {
  if (!item || !(seconds >= 0 && seconds <= item.durationSeconds))
    throw failure("invalid-position");
}

/** Starts the one player that the app has. */
export async function startAndroidEngine(
  emit: (event: PlayerEvent) => void,
  press: (command: RemoteCommand) => void,
  /** Notes in the log how a request to the server went. */
  log: (request: Promise<void>) => void,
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
  /** Counts commands that take over from the ones before. */
  let turn = 0;
  let lookups = new AbortController();
  let stopped: PlayerFailure | undefined;
  /** The turn whose error is being looked into. */
  let explaining: number | undefined;
  /** Whether anything of the current item was heard. */
  let started = false;
  let silentSince: number | undefined;
  let published = idlePlayer;
  let positionRevision = 0;
  let seeking:
    | { readonly from: number; readonly to: number; readonly requestedAt: number }
    | undefined;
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
    ...(favouriteChanged && {
      // Newly queued native IDs have no stamped heart until we give the player one.
      favorited: item.medium === "music" && favouriteIds?.has(item.id) === true,
    }),
    // Our Kotlin reads this. It isn't sent to the server.
    request: { headers: { "x-soundfold-gain-db": String(item.gainDb) } },
  });

  function syncFavourites() {
    if (favouriteChanged) {
      setFavorites(
        entries.flatMap(({ id, item }) =>
          item.medium === "music" && favouriteIds?.has(item.id) ? [id] : [],
        ),
      );
    }
  }

  function status(): PlayerSnapshot["status"] {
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
      positionSeconds: Math.min(Math.max(position, 0), item.durationSeconds),
      positionRevision,
      // A conversion has no length until all of it has arrived, so a jump may not land in the right place.
      seekingLimited: (state === "playing" || state === "ready") && duration === 0,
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

  /** Whether the current item was heard to its end, and the next one is awaited. */
  function isAtJoin() {
    const { position, duration } = getProgress();
    return (
      started &&
      duration > END_SECONDS &&
      position > duration - END_SECONDS &&
      index + 1 < entries.length
    );
  }

  /** Follows what the player does. The caller says if it has just asked for another item itself. */
  function look(isOurs = false) {
    // What Android kept from before it closed the app isn't ours to report.
    if (!list) return;
    const now = getActiveTrackIndex() ?? -1;
    // Going on to the next item takes a player that plays, so a listener chose this one in the car's
    // Queue. The library only moves there.
    const isPicked =
      !isOurs && now !== index && (published.status === "paused" || published.status === "failed");
    if (now !== index) {
      seeking = undefined;
      // Something else was chosen from the car's own list.
      if (stopped) takeOver();
      index = now;
      started = false;
      silentSince = undefined;
      setRate(entries[index]?.item.speed ?? 1);
    }
    const { state } = getPlayback();
    if (state === "error") void explain();
    if (state === "playing") started = true;
    if (!stopped && getPlayWhenReady() && (state === "loading" || state === "buffering")) {
      silentSince ??= performance.now();
      const limit = started && !isAtJoin() ? silenceLimits.stopped : silenceLimits.neverStarted;
      if (performance.now() - silentSince > limit) fail(failure("connection"));
    } else {
      silentSince = undefined;
    }
    publish();
    for (const check of waiting) check();
    if (isPicked) press({ type: "play" });
  }

  function fail(error: PlayerFailure) {
    stopped = error;
    pause();
    emit({ type: "failure", error });
  }

  /** Finds out why the player gave up, and says so. */
  async function explain() {
    if (stopped || explaining === turn) return;
    const self = turn;
    explaining = self;
    const reason = await findReason();
    // Another command took over. If its own try fails too, that one is looked into.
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
        const file = entries[isAtJoin() ? index + 1 : index]?.found;
        if (!file || file instanceof PlayerFailure) return failure("unavailable");
        const asked = askServer(file);
        log(asked);
        return asked.then(
          () => failure("unsupported-media"),
          (reason: unknown) => (reason instanceof PlayerFailure ? reason : failure("unavailable")),
        );
      }
    }
  }

  /** Gives the address of a Track, just before Android opens it. It asks again after a failure. */
  async function locate({ id }: Track): Promise<RequestConfig> {
    const entry = entries.find((one) => one.id === id);
    // From before Android closed the app: another list replaces it before anything is heard. Or it gave
    // up, but the library goes on trying the next Track, even while paused.
    if (!entry || !list || stopped) return { path: UNREACHABLE };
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

  // oxlint-disable-next-line lingui/no-unlocalized-strings -- This is the Kotlin module's registered name.
  const native = requireNativeModule<PlaybackModule>("SoundfoldPlayback");
  native.install();
  const stopHandling = handleButtons(press);
  configureBrowser({ ...car, media: { resolve: locate }, androidControllerOfflineError: false });
  await setupPlayer({
    // Each one wakes the app, also while the phone is locked.
    progressUpdateEventInterval: 1,
    // The shorter limit is kept above. The library would start it at the first failure instead of with
    // the silence, and not at all while the phone is offline.
    retry: {
      firstConnectMaxRetryDurationMs: silenceLimits.stopped,
      maxRetryDurationMs: silenceLimits.stopped,
    },
    capabilities: {
      shuffleMode: false,
      repeatMode: false,
      playbackRate: false,
      favorite: favouriteChanged !== undefined,
    },
    android: {
      ...(favouriteChanged && {
        remoteButtonLayout: {
          back: "skip-to-previous",
          forward: "skip-to-next",
          overflow: ["favorite"],
        },
      }),
      audioContentType: "music",
      handleAudioBecomingNoisy: true,
      wakeMode: "network",
      appKilledPlaybackBehavior: "continue-playback",
    },
  });
  const follow = () => look();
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
  ];

  if (favouriteChanged) {
    listeners.push(
      onFavoriteChanged.addListener(({ track, favorited }) => {
        const item = entries.find(({ id }) => id === track.id)?.item;
        if (item?.medium === "music") favouriteChanged(item.id, favorited);
      }),
    );
  }

  return {
    snapshot,
    syncFavourites: (ids: ReadonlySet<string> | undefined) => {
      favouriteIds = ids;
      syncFavourites();
    },
    prepare: async (next: List) => {
      checkPosition(next.items[next.start.index], next.start.positionSeconds);
      lookups.abort();
      lookups = new AbortController();
      list = next;
      seeking = undefined;
      positionRevision += 1;
      entries = next.items.map(makeEntry);
      syncFavourites();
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
      syncFavourites();
      // In this order, there is something to go on with if the current item ends just now.
      if (added.length > 0) add(added.map(toTrack), kept);
      if (removed.length > 0) remove(removed);
      look();
    },
    play: async () => {
      if (!list) throw failure("invalid-position");
      const { state } = getPlayback();
      const next = stopped && isAtJoin() ? entries[index + 1] : undefined;
      takeOver();
      if (next) {
        // As new, it is tried now, and not when the library's next try is due.
        add(toTrack(next), index + 1);
        remove(index + 2);
      }
      if (state === "ended") {
        // The start may be gone from a list that was changed.
        const isThere = entries[list.start.index] !== undefined;
        positionRevision += 1;
        seeking = undefined;
        skip(isThere ? list.start.index : 0, isThere ? list.start.positionSeconds : 0);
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
    seek: (seconds: number) => {
      checkPosition(entries[index]?.item, seconds);
      publish();
      const from = snapshot().positionSeconds;
      seeking =
        seconds === from ? undefined : { from, to: seconds, requestedAt: performance.now() };
      positionRevision += 1;
      seekTo(seconds);
      settle();
    },
    skipTo: async (at: number) => {
      checkPosition(entries[at]?.item, 0);
      takeOver();
      seeking = undefined;
      positionRevision += 1;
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
      stopHandling();
      lookups.abort();
      list = undefined;
      pause();
    },
  };
}
