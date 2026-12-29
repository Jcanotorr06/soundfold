import {
  idlePlayer,
  type PlaybackFile,
  type PlaybackItem,
  type PlaybackMedia,
  type PlaybackStart,
  PlayerFailure,
  type PlayerEvent,
  type PlayerSnapshot,
  type Repeat,
  silenceLimits,
} from "@soundfold/core";
import * as Redacted from "effect/Redacted";

import { audioFragment, flacStart, mp3Start } from "./audio-mp4.ts";
import type { Bytes } from "./bytes.ts";
import { readFlacTrack } from "./flac-track.ts";
import {
  canJoinFlac,
  type GaplessBuffer,
  openGaplessBuffer,
  openMediaBuffer,
} from "./gapless-buffer.ts";
import { failure, openFile, readFileBytes } from "./media-file.ts";
import { readMp3Frames } from "./mp3-frames.ts";
import { makeOutput } from "./output.ts";

// Plays a list of music through two audio elements. FLAC Tracks that follow each other share one
// element, so there is no gap between them. Anything else gets the other element, loaded beforehand.
// Everything is decided again on each tick from what the element says, so a missed event can't leave
// the wrong gain, item or status behind.

/** How much to load before it is needed. */
const AHEAD_SECONDS = 60;
const MP3 = "audio/mpeg";
// oxlint-disable-next-line lingui/no-unlocalized-strings -- The browser matches a MIME type.
const MP3_IN_MP4 = 'audio/mp4; codecs="mp3"';
const mp3BufferType = () =>
  "MediaSource" in globalThis
    ? [MP3, MP3_IN_MP4].find((type) => MediaSource.isTypeSupported(type))
    : undefined;
const RETRY = 2000;
const TICK = 250;
/** An element whose time stands still for this long is silent. */
const STILL = 400;
/** An element that loads its own file says nothing when the server stops sending. */
const SILENT_ELEMENT = 10_000;
/** How close to the end of a Track counts as its end, when the next one hasn't arrived. */
const END_SECONDS = 0.15;

const clamp = (value: number, highest: number) => Math.min(Math.max(value, 0), highest);

/** A Track that an element holds. */
interface Section {
  /** Counts what is heard one after the other. A repeated item has several turns. */
  readonly turn: number;
  index: number;
  item: PlaybackItem;
  /** Where it starts in the element's own time. */
  readonly start: number;
  /** Known once all of it has arrived. */
  end?: number;
  /** Whether it can be heard already. */
  ready: boolean;
  seekingLimited?: boolean;
}

interface Deck {
  readonly element: HTMLAudioElement;
  sections: Array<Section>;
  /** Missing when the element loads the file itself. */
  buffer?: GaplessBuffer | undefined;
  mp3?: boolean;
}

type JoiningDeck = Pick<Required<Deck>, "element"> & { readonly buffer: GaplessBuffer };

interface List {
  readonly items: ReadonlyArray<PlaybackItem>;
  readonly start: PlaybackStart;
  readonly resolve: (item: PlaybackItem, signal: AbortSignal) => Promise<PlaybackMedia>;
}

interface Loader {
  readonly stop: AbortController;
  /** Lets a command go on once the first try found no connection. */
  readonly onLost: () => void;
  turn: number;
  item: PlaybackItem | undefined;
  scanningMp3Since?: number;
}

function makeDeck(): Deck {
  const element = new Audio();
  // Without it, the browser plays silence for a file from another server.
  element.crossOrigin = "anonymous";
  element.preload = "auto";
  return { element, sections: [] };
}

export function startWebEngine(
  emit: (event: PlayerEvent) => void,
  /** Keeps a record of each request for audio. */
  log: (request: Promise<unknown>) => void,
) {
  const decks = [makeDeck(), makeDeck()] as const;
  const output = makeOutput(decks.map(({ element }) => element));

  let list: List | undefined;
  let index = -1;
  /** The turn of the current item. See Section. */
  let turn = 0;
  let repeat: Repeat = "off";
  let active: Deck = decks[0];
  /** The position to report until the sound moves on from it. */
  let resting: number | undefined;
  /** Whether the listener wants to hear something. */
  let wanted = false;
  /** Whether the element is still paused because the sound output is opening. */
  let opening = false;
  let finished: "ended" | "failed" | undefined;
  /** Whether the last request failed because of the connection. */
  let lost = false;
  /** Whether anything of the current item was heard. */
  let started = false;
  let lastTime = 0;
  let movedAt = 0;
  let silentSince: number | undefined;
  /** When the element last got something from the server. */
  let servedAt = 0;
  let loader: Loader | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let published = idlePlayer;
  let positionRevision = 0;
  /** Where the element last had to load its file again. */
  let brokenOff: { readonly index: number; readonly from: number } | undefined;
  /** Tracks that the browser couldn't play from our own buffer. */
  const notJoined = new Set<string>();
  const approximateMp3 = new Set<string>();
  /** Those waiting for something to change. Each looks again on every tick. */
  const waiting = new Set<() => void>();
  /** Ends the play command that is under way. */
  let answerPlay: ((error?: PlayerFailure) => void) | undefined;

  const otherDeck = () => (active === decks[0] ? decks[1] : decks[0]);
  /** The one that was loaded last. */
  const lastDeck = () => [otherDeck(), active].find((deck) => deck.sections.length > 0);
  const item = () => list?.items[index];
  /** Which item comes at a turn from the current one on. */
  function indexAt(at: number) {
    if (at === turn || repeat === "track") return index;
    const length = list?.items.length ?? 0;
    const next = index + at - turn;
    if (repeat === "queue") return next % length;
    return next < length ? next : undefined;
  }
  const itemAt = (at: number) => list?.items[indexAt(at) ?? -1];
  const isMoving = () => performance.now() - movedAt < STILL;
  const sectionAt = (deck: Deck, time: number) =>
    // Times that were added up can be a hair too small.
    deck.sections.findLast((section) => section.start <= time + 0.001);

  function position() {
    if (resting !== undefined) return resting;
    const time = active.element.currentTime;
    const section = sectionAt(active, time);
    return section?.turn === turn ? clamp(time - section.start, section.item.durationSeconds) : 0;
  }

  function status(): PlayerSnapshot["status"] {
    if (index < 0) return "idle";
    if (finished) return finished;
    if (!wanted) return "paused";
    const scan = loader?.turn === turn ? loader.scanningMp3Since : undefined;
    const waitingSince = Math.min(silentSince ?? Infinity, scan ?? Infinity);
    const silent = performance.now() - waitingSince;
    return (lost && !isMoving()) || silent > silenceLimits.noticeable ? "reconnecting" : "playing";
  }

  function snapshot(): PlayerSnapshot {
    const current = item();
    if (!current) return idlePlayer;
    const { element, buffer, sections } = active;
    const { seekable } = element;
    const direct = !buffer && sections[0]?.turn === turn && sections[0].ready;
    const reachable = direct && seekable.length > 0 ? seekable.end(seekable.length - 1) : 0;
    return {
      status: status(),
      index,
      item: current,
      positionSeconds: position(),
      positionRevision,
      seekingLimited:
        direct && (sections[0]?.seekingLimited === true || reachable < current.durationSeconds - 1),
    };
  }

  function publish() {
    const state = snapshot();
    const same =
      state.status === published.status &&
      state.item === published.item &&
      state.index === published.index &&
      state.positionSeconds === published.positionSeconds &&
      state.positionRevision === published.positionRevision &&
      state.seekingLimited === published.seekingLimited;
    if (same) return;
    published = state;
    emit({ type: "state", state });
  }

  /** Keep the last fraction heard before the next Track takes over the media position. */
  function publishEndOfTrack() {
    const current = item();
    if (
      !current ||
      published.index !== index ||
      published.positionRevision !== positionRevision ||
      resting !== undefined
    )
      return;
    emit({ type: "state", state: { ...published, positionSeconds: current.durationSeconds } });
  }

  /** Waits until something is true. Ticks and commands make it look again. */
  function until(condition: () => boolean, signal: AbortSignal): Promise<void> {
    return new Promise((done, stopped) => {
      const stop = () => {
        waiting.delete(check);
        stopped(signal.reason);
      };
      const check = () => {
        if (!condition()) return;
        waiting.delete(check);
        signal.removeEventListener("abort", stop);
        done();
      };
      if (signal.aborted) return stop();
      signal.addEventListener("abort", stop, { once: true });
      waiting.add(check);
      check();
    });
  }

  function empty(deck: Deck) {
    output.silence(deck.element);
    deck.element.pause();
    deck.sections = [];
    deck.buffer?.close();
    deck.buffer = undefined;
    deck.mp3 = false;
    if (!deck.element.hasAttribute("src")) return;
    deck.element.removeAttribute("src");
    deck.element.load();
  }

  function stopLoading() {
    loader?.stop.abort();
    loader = undefined;
  }

  function setSpeed(speed: number) {
    for (const { element } of decks) {
      // Loading a file goes back to the default.
      element.defaultPlaybackRate = speed;
      element.playbackRate = speed;
    }
  }

  function moveTo(nextTurn: number, next: number) {
    if (nextTurn !== turn) started = false;
    turn = nextTurn;
    index = next;
    silentSince = undefined;
    movedAt = performance.now();
    setSpeed(item()?.speed ?? 1);
  }

  const levelsOf = (deck: Deck) =>
    deck.sections.map((section) => ({
      from: section.start,
      gain: 10 ** (section.item.gainDb / 20),
    }));

  function followGain() {
    output.follow(active.element, levelsOf(active));
  }

  async function playElement() {
    opening = true;
    await output.opened();
    opening = false;
    const deck = active;
    if (!wanted || !sectionAt(deck, deck.element.currentTime)?.ready || !deck.element.paused)
      return;
    followGain();
    deck.element.play().catch((error: unknown) => {
      // Any other refusal is because the file changed, or comes with an error event.
      if (!(error instanceof DOMException && error.name === "NotAllowedError")) return;
      if (deck === active && wanted) halt(failure("unavailable"));
    });
  }

  /** Pauses because of a problem. Playing again is the listener's choice. */
  function halt(error: PlayerFailure) {
    const answer = answerPlay;
    answerPlay = undefined;
    wanted = false;
    active.element.pause();
    output.rest();
    answer?.(error);
    tick();
  }

  function fail(error: PlayerFailure) {
    resting = position();
    stopLoading();
    decks.forEach(empty);
    finished = "failed";
    halt(error);
    emit({ type: "failure", error });
  }

  /** Follows what the element plays. */
  function look() {
    const now = performance.now();
    const time = active.element.currentTime;
    if (time !== lastTime && !active.element.paused && !active.element.seeking) {
      movedAt = now;
      resting = undefined;
    }
    lastTime = time;
    const section = sectionAt(active, time);
    if (section && section.turn > turn) {
      publishEndOfTrack();
      moveTo(section.turn, section.index);
      resting = undefined;
      // A list that repeats would otherwise add to them forever.
      active.sections = active.sections.filter((one) => one.turn >= turn - 2);
    }
    if (isMoving() && !active.element.paused && section?.turn === turn) {
      started = true;
      silentSince = undefined;
      answerPlay?.();
      return;
    }
    if (!wanted) return;
    silentSince ??= now;
    const silent = now - silentSince;
    const isAtEnd = section?.turn === turn && time >= (section.end ?? Infinity) - END_SECONDS;
    const next = indexAt(turn + 1);
    if (isAtEnd && !isMoving() && next !== undefined) {
      // Heard to the end, and the next one hasn't arrived.
      publish();
      moveTo(turn + 1, next);
      resting = 0;
    } else if (silent > (started ? silenceLimits.stopped : silenceLimits.neverStarted)) {
      fail(failure("connection"));
    } else if (
      !active.buffer &&
      section?.ready &&
      now - Math.max(silentSince, servedAt) > SILENT_ELEMENT
    ) {
      reload();
    }
  }

  function tick() {
    clearTimeout(timer);
    if (list && !finished) look();
    if (active.sections.length > 0) followGain();
    publish();
    for (const check of waiting) check();
    if (!wanted) return;
    const { currentTime, playbackRate } = active.element;
    const joins = active.sections.map(({ start }) => ((start - currentTime) * 1000) / playbackRate);
    // Just after the next join, so that the Track shown changes with the sound.
    timer = setTimeout(tick, Math.min(TICK, ...joins.filter((join) => join > 0)) + 1);
  }

  /** Whether a turn is far enough ahead to load it later. */
  function isFarAhead(at: number, seconds: number) {
    let away = seconds - position();
    for (let between = turn; between < at; between++) away += itemAt(between)?.durationSeconds ?? 0;
    return away > AHEAD_SECONDS;
  }

  /** Waits a little before the next try, or until the browser says it is online again. */
  async function untilRetry(signal: AbortSignal) {
    const again = performance.now() + RETRY;
    const timeout = setTimeout(tick, RETRY);
    const online = Promise.withResolvers<void>();
    const answer = () => online.resolve();
    addEventListener("online", answer);
    try {
      await Promise.race([until(() => performance.now() >= again, signal), online.promise]);
      await until(() => wanted, signal);
    } finally {
      clearTimeout(timeout);
      removeEventListener("online", answer);
    }
  }

  /** Goes on trying while the connection is down. The silence limit ends it. */
  async function reach<A>(self: Loader, work: () => Promise<A>): Promise<A> {
    const { signal } = self.stop;
    try {
      const result = await work();
      signal.throwIfAborted();
      // The first start may take longer when the server is there and sending.
      if (!started && silentSince !== undefined) silentSince = performance.now();
      if (lost) {
        lost = false;
        tick();
      }
      return result;
    } catch (error) {
      signal.throwIfAborted();
      if (!(error instanceof PlayerFailure) || error.reason !== "connection") throw error;
    }
    lost = true;
    tick();
    self.onLost();
    await untilRetry(signal);
    return reach(self, work);
  }

  /** Makes a Track that just became ready heard, if it is its turn. */
  function arrive(deck: Deck, section: Section) {
    section.ready = true;
    servedAt = performance.now();
    if (section.turn === turn) {
      if (deck !== active) switchTo(deck);
      void playElement();
    }
    tick();
  }

  function switchTo(deck: Deck) {
    const old = active;
    active = deck;
    lastTime = deck.element.currentTime;
    empty(old);
  }

  async function lookUp(next: PlaybackItem, signal: AbortSignal): Promise<PlaybackFile> {
    if (!list) throw failure("unavailable");
    const [file] = (await list.resolve(next, signal)).files;
    return file;
  }

  function open(file: PlaybackFile, from: number, signal: AbortSignal) {
    const request = openFile(file, from, signal);
    log(request);
    return request;
  }

  async function loadDirectly(
    deck: Deck,
    file: PlaybackFile,
    from: number,
    signal: AbortSignal,
    isSecondTry = false,
  ): Promise<void> {
    signal.throwIfAborted();
    // An element can't send headers.
    if (file.headers) throw failure("unsupported-media");
    const { element } = deck;
    const outcome = Promise.withResolvers<boolean>();
    const settle = (ok: boolean) => () => outcome.resolve(ok);
    const [good, bad] = [settle(true), settle(false)];
    const toStart = () => {
      if (from > 0) element.currentTime = from;
    };
    let quiet = setTimeout(bad, SILENT_ELEMENT);
    const onProgress = () => {
      clearTimeout(quiet);
      quiet = setTimeout(bad, SILENT_ELEMENT);
    };
    element.addEventListener("loadedmetadata", toStart, { once: true });
    element.addEventListener("canplay", good);
    element.addEventListener("error", bad);
    element.addEventListener("progress", onProgress);
    signal.addEventListener("abort", bad);
    element.src = Redacted.value(file.url);
    try {
      if (await outcome.promise) return;
    } finally {
      clearTimeout(quiet);
      element.removeEventListener("loadedmetadata", toStart);
      element.removeEventListener("canplay", good);
      element.removeEventListener("error", bad);
      element.removeEventListener("progress", onProgress);
      signal.removeEventListener("abort", bad);
    }
    signal.throwIfAborted();
    // The element doesn't say what the server answered.
    const code = element.error?.code;
    const answer = await open(file, 0, signal);
    answer.close();
    if (code === undefined || code === MediaError.MEDIA_ERR_NETWORK) throw failure("connection");
    // A connection that drops early looks like a broken file.
    if (isSecondTry) throw failure("unsupported-media");
    return loadDirectly(deck, file, from, signal, true);
  }

  /** Loads what the element is playing again, from where it is. */
  function reload(isBroken = false) {
    const from = position();
    const isStuck = brokenOff?.index === index && Math.abs(brokenOff.from - from) < 1;
    brokenOff = { index, from };
    if (isStuck && isBroken) return fail(failure("unsupported-media"));
    const kept = silentSince;
    startAgain(index, from, isStuck);
    silentSince = kept;
  }

  async function append(
    { buffer, element }: JoiningDeck,
    bytes: ReadonlyArray<Bytes>,
    startSeconds: number | undefined,
    signal: AbortSignal,
    canWaitForRoom = true,
  ): Promise<void> {
    try {
      await buffer.append(bytes, startSeconds);
      return;
    } catch (error) {
      signal.throwIfAborted();
      if (
        !canWaitForRoom ||
        !(error instanceof DOMException && error.name === "QuotaExceededError")
      )
        throw failure("unsupported-media");
    }
    // The browser's memory for this is full. It makes room as it plays.
    const { currentTime } = element;
    await until(() => Math.abs(element.currentTime - currentTime) > 1, signal);
    return append({ buffer, element }, bytes, startSeconds, signal, canWaitForRoom);
  }

  /** Adds a FLAC Track behind the one before it, or answers that it needs an element of its own. */
  async function joinTrack(
    deck: Deck,
    { element, buffer }: JoiningDeck,
    section: Section,
    file: PlaybackFile,
    from: number,
    self: Loader,
  ): Promise<boolean> {
    const { signal } = self.stop;
    let current = file;
    let format: unknown;
    let end = 0;
    const openAtByte = async (byte: number) => {
      // The address may have changed since, as after a renewed sign-in.
      if (lost) current = await lookUp(section.item, signal);
      return open(current, byte, signal);
    };
    const parts = readFlacTrack(openAtByte, (work) => reach(self, work), from);
    for await (const part of parts) {
      const { frames } = part;
      if (!buffer.takes(part.format.sampleRate)) return false;
      const beginning = format === part.format ? [] : [flacStart(part.format)];
      ({ format } = part);
      await append(
        { element, buffer },
        [...beginning, audioFragment(frames)],
        section.start,
        signal,
      );
      signal.throwIfAborted();
      const last = frames.at(-1) ?? frames[0];
      end = (last.firstSample + last.samples) / part.format.sampleRate;
      if (!section.ready) {
        const target = section.start + Math.min(from, end);
        // Even at 0: without a seek, Firefox now and then plays the first FLAC frame twice.
        if (from > 0 || target === 0) element.currentTime = target;
        arrive(deck, section);
      }
      await until(() => !isFarAhead(section.turn, end), signal);
    }
    if (!section.ready) throw failure("unsupported-media");
    section.end = section.start + end;
    return true;
  }

  /** Streams original MP3 frames with timestamps counted from the start of the file. */
  async function loadMp3(
    deck: Deck,
    section: Section,
    file: PlaybackFile,
    from: number,
    type: string,
    self: Loader,
  ) {
    const { signal } = self.stop;
    const input = readFileBytes(
      async (byte) => {
        if (lost) file = await lookUp(section.item, signal);
        return open(file, byte, signal);
      },
      (work) => reach(self, work),
    );

    const { element } = deck;
    const target = Math.min(from, Math.max(0, section.item.durationSeconds - 0.1));
    let end = 0;
    let buffer: GaplessBuffer | undefined;
    // Useful bytes extend the connection deadline, but the listener is still waiting for sound.
    self.scanningMp3Since = performance.now();
    try {
      for await (const { sampleRate, channels, frames } of readMp3Frames(input.read, target)) {
        const first = frames[0].firstSample / sampleRate;
        const start = buffer === undefined;
        if (!buffer) {
          buffer = openMediaBuffer(element, type);
          deck.buffer = buffer;
          deck.mp3 = true;
        }
        const bytes =
          type === MP3
            ? frames.map((frame) => frame.bytes)
            : [...(start ? [mp3Start(sampleRate, channels)] : []), audioFragment(frames)];
        await append(
          { element, buffer },
          bytes,
          start && type === MP3 ? first : undefined,
          signal,
          section.ready,
        );
        signal.throwIfAborted();
        const last = frames.at(-1) ?? frames[0];
        end = (last.firstSample + last.samples) / sampleRate;
        if (!section.ready && end > target + 0.05) {
          delete self.scanningMp3Since;
          element.currentTime = target;
          arrive(deck, section);
        }
        await until(() => !isFarAhead(section.turn, end), signal);
      }
      if (!section.ready) {
        // The Source's duration can be rounded up, leaving no frame after the requested time.
        if (end === 0 || target > end + 1) throw failure("unsupported-media");
        delete self.scanningMp3Since;
        element.currentTime = Math.min(target, Math.max(0, end - 0.05));
        arrive(deck, section);
      }
      section.end = end;
    } finally {
      delete self.scanningMp3Since;
      input.close();
    }
  }

  /** Lets an element end after what it has, and gives the other one once that is free. */
  async function nextDeck(last: Deck | undefined, signal: AbortSignal): Promise<Deck> {
    await last?.buffer?.finish();
    // The one that isn't playing holds one more stretch at most.
    await until(() => otherDeck().sections.length === 0, signal);
    return otherDeck();
  }

  /** Loads one item behind what `last` holds, and gives the element that now has it. */
  async function loadItem(
    at: number,
    seconds: number,
    last: Deck | undefined,
    self: Loader,
  ): Promise<Deck | undefined> {
    const { signal } = self.stop;
    self.turn = at;
    self.item = undefined;
    const previous = last?.sections.at(-1);
    if (previous) await until(() => !isFarAhead(at, 0), signal);
    const next = itemAt(at);
    if (!next) return last;
    self.item = next;
    const find = () => reach(self, () => lookUp(next, signal));
    let file = await find();
    const joins = file.contentType === "audio/flac" && canJoinFlac() && !notJoined.has(next.id);
    const spokenMp3 = next.medium !== "music" && (file.contentType === MP3 || file.codec === "mp3");
    const type = spokenMp3 && !approximateMp3.has(next.id) ? mp3BufferType() : undefined;
    const hold = (deck: Deck): Section => {
      const start = deck.sections.at(-1)?.end ?? 0;
      const section = {
        turn: at,
        index: indexAt(at) ?? index,
        item: itemAt(at) ?? next,
        start,
        ready: false,
      };
      deck.sections.push(section);
      return section;
    };
    /** Waits for the other element. By then the address may be old. */
    const change = async () => {
      const other = await nextDeck(last, signal);
      file = await find();
      return other;
    };
    const canFollow = last && (!previous || (joins && last.buffer && !last.mp3));
    const deck = canFollow ? last : await change();
    if (joins) {
      const join = (target: Deck) => {
        const { element } = target;
        const buffer = (target.buffer ??= openGaplessBuffer(element));
        return joinTrack(target, { element, buffer }, hold(target), file, seconds, self);
      };
      if (await join(deck)) return deck;
      deck.sections.pop();
      const other = await change();
      await join(other);
      return other;
    }
    if (type) {
      const section = hold(deck);
      try {
        await loadMp3(deck, section, file, seconds, type, self);
        return deck;
      } catch (error) {
        signal.throwIfAborted();
        if (!(error instanceof PlayerFailure) || error.reason !== "unsupported-media") throw error;
        approximateMp3.add(next.id);
        if (deck === active) {
          if (section.ready) positionRevision += 1;
          seconds = position();
          resting = seconds;
        }
        empty(deck);
        file = await find();
      }
    }
    const section = hold(deck);
    section.seekingLimited = spokenMp3;
    await reach(self, async () => {
      if (lost) file = await lookUp(next, signal);
      const loading = loadDirectly(deck, file, seconds, signal);
      log(loading);
      await loading;
    });
    arrive(deck, section);
    return deck;
  }

  /** Loads the list from one turn on, each item a little before it is needed. */
  async function load(from: number, seconds: number, first: Deck | undefined, self: Loader) {
    if (lost) await untilRetry(self.stop.signal);
    let deck = first;
    for (let at = from; itemAt(at); at++) {
      // oxlint-disable-next-line no-await-in-loop -- Each item waits until the one before it is loaded.
      deck = await loadItem(at, at === from ? seconds : 0, deck, self);
    }
    await deck?.buffer?.finish();
  }

  /** Answers once the first item can be played, or the first try found no connection. */
  function startLoading(from: number, seconds: number, first?: Deck): Promise<void> {
    stopLoading();
    const outcome = Promise.withResolvers<void>();
    const self: Loader = {
      stop: new AbortController(),
      onLost: outcome.resolve,
      turn: from,
      item: undefined,
    };
    loader = self;
    const { signal } = self.stop;
    void until(
      () => decks.some((deck) => deck.sections.some((s) => s.turn >= from && s.ready)),
      signal,
    )
      // Another command took over.
      .then(outcome.resolve, outcome.resolve);
    load(from, seconds, first, self).then(
      () => {
        if (loader === self) loader = undefined;
        outcome.resolve();
      },
      (error: unknown) => {
        if (signal.aborted) return;
        loader = undefined;
        if (!(error instanceof PlayerFailure)) reportError(error);
        const reason = error instanceof PlayerFailure ? error : failure("unavailable");
        if (self.turn === turn) {
          outcome.reject(reason);
          fail(reason);
          return;
        }
        // It is tried again when its turn comes.
        const broken = decks.find((deck) => deck.sections.at(-1)?.turn === self.turn);
        const section = broken?.sections.pop();
        if (broken?.sections.length === 0) empty(broken);
        else if (section) void broken?.buffer?.cut(section.start);
        void lastDeck()?.buffer?.finish();
      },
    );
    return outcome.promise;
  }

  function openAt(next: number, seconds: number, isRetry = false): Promise<void> {
    positionRevision += 1;
    stopLoading();
    decks.forEach(empty);
    [active] = decks;
    finished = undefined;
    lost = isRetry;
    moveTo(next === index ? turn : turn + 1, next);
    lastTime = 0;
    movedAt = 0;
    resting = seconds;
    const loading = startLoading(turn, seconds, active);
    tick();
    return loading;
  }

  /** A problem shows in the state, because no command waits for it. */
  function startAgain(next: number, seconds: number, isRetry = false) {
    openAt(next, seconds, isRetry).catch(() => {});
  }

  function onEnded(deck: Deck) {
    if (deck !== active || !list) return;
    const last = deck.sections.at(-1);
    if (!last) return;
    const nextTurn = last.turn + 1;
    const next = indexAt(nextTurn);
    if (next === undefined) {
      moveTo(last.turn, last.index);
      resting = item()?.durationSeconds ?? 0;
      wanted = false;
      finished = "ended";
      stopLoading();
      output.rest();
      tick();
      return;
    }
    if (turn !== nextTurn) {
      publishEndOfTrack();
      moveTo(nextTurn, next);
    }
    resting = 0;
    const other = otherDeck();
    if (other.sections[0]?.turn === nextTurn) {
      switchTo(other);
      void playElement();
      tick();
    } else if (loader?.turn === nextTurn) tick();
    else startAgain(next, 0);
  }

  function onError(deck: Deck) {
    const section = sectionAt(deck, deck.element.currentTime);
    // While it is loading, the loader sees this itself.
    const { error } = deck.element;
    if (!section?.ready || !error) return;
    if (deck.mp3) approximateMp3.add(section.item.id);
    else if (deck.buffer) notJoined.add(section.item.id);
    if (deck === active) return reload(!deck.buffer && error.code !== MediaError.MEDIA_ERR_NETWORK);
    // Load it again, a moment later and before anything else.
    const [first] = deck.sections;
    stopLoading();
    empty(deck);
    lost = true;
    if (first) startLoading(first.turn, 0, active).catch(() => {});
  }

  for (const deck of decks) {
    const { element } = deck;
    for (const type of ["timeupdate", "playing", "waiting", "seeked"])
      element.addEventListener(type, () => {
        if (deck === active) tick();
      });
    element.addEventListener("progress", () => {
      if (deck === active) servedAt = performance.now();
    });
    element.addEventListener("ended", () => onEnded(deck));
    element.addEventListener("error", () => onError(deck));
    element.addEventListener("pause", () => {
      // The browser pauses too, such as when headphones are unplugged on a phone.
      if (deck !== active || !wanted || opening || element.ended || !element.paused) return;
      if (sectionAt(deck, element.currentTime)?.ready) pause();
    });
  }

  function pause() {
    if (finished) return;
    wanted = false;
    answerPlay?.();
    const { element } = active;
    element.pause();
    const { currentTime } = element;
    // Firefox starts again with the whole FLAC frame that it stopped in. The sound would then be late,
    // and the next Track's gain early. A seek takes it to the exact place.
    if (active.buffer) element.currentTime = currentTime;
    output.rest();
    tick();
  }

  const isPosition = (at: number, seconds: number) => {
    const target = list?.items[at];
    return (
      target !== undefined &&
      Number.isFinite(seconds) &&
      seconds >= 0 &&
      seconds <= target.durationSeconds
    );
  };

  /** Moves within what is loaded when possible, because that is immediate. */
  async function jump(next: number, seconds: number): Promise<void> {
    if (!isPosition(next, seconds)) throw failure("invalid-position");
    publish();
    if (finished) {
      if (finished === "ended") wanted = false;
      return openAt(next, seconds);
    }
    const isThere = (s: Section) =>
      s.index === next && s.ready && (next !== index || s.turn === turn);
    const deck = decks.find(({ sections }) => sections.some(isThere));
    const section = deck?.sections.find(isThere);
    if (!deck || !section) return openAt(next, seconds);
    let target = section.start + seconds;
    if (deck.buffer) {
      if (!deck.buffer.holds(target)) return openAt(next, seconds);
    } else {
      const { seekable } = deck.element;
      if (seekable.length > 0) target = Math.min(target, seekable.end(seekable.length - 1));
    }
    if (deck !== active) switchTo(deck);
    else if (deck.buffer) output.limitDuringSeek(deck.element, levelsOf(deck), target);
    if (section.turn !== turn) moveTo(section.turn, next);
    positionRevision += 1;
    resting = target - section.start;
    silentSince = undefined;
    deck.element.currentTime = target;
    lastTime = deck.element.currentTime;
    movedAt = 0;
    void playElement();
    tick();
  }

  /** Throws away what was loaded ahead but comes no more, and loads what comes instead. */
  function keepWhatFits() {
    const isKept = (at: number, loaded: PlaybackItem) => at <= turn || itemAt(at)?.id === loaded.id;
    const changed = decks
      .flatMap((deck) => deck.sections)
      .filter((section) => !isKept(section.turn, section.item))
      .map((section) => section.turn);
    if (loader?.item && !isKept(loader.turn, loader.item)) changed.push(loader.turn);
    const first = Math.min(...changed);
    if (changed.length > 0) {
      stopLoading();
      for (const deck of decks) {
        const cut = deck.sections.find((section) => section.turn >= first);
        if (!cut) continue;
        if (deck !== active) empty(deck);
        else {
          deck.sections = deck.sections.filter((section) => section.turn < first);
          void deck.buffer?.cut(cut.start);
        }
      }
    }
    // What stays may have another gain now, as when the Queue no longer plays an album in order.
    for (const section of decks.flatMap((deck) => deck.sections)) {
      // Nobody knows where those behind are now, so they are loaded again to go back to them.
      section.index = section.turn < turn ? -1 : (indexAt(section.turn) ?? -1);
      if (section.turn >= turn) section.item = itemAt(section.turn) ?? section.item;
    }
    if (active.sections.length > 0) followGain();
    if (loader || finished) return;
    const last = lastDeck();
    const next = (last?.sections.at(-1)?.turn ?? turn) + 1;
    if (itemAt(next)) startLoading(next, 0, last).catch(() => {});
    else void last?.buffer?.finish();
  }

  return {
    snapshot: () => {
      // A list is changed around what is heard now, which may have changed since the last tick.
      if (list && !finished) look();
      return snapshot();
    },
    prepare: async (plan: List) => {
      const before = list;
      list = plan;
      if (!isPosition(plan.start.index, plan.start.positionSeconds)) {
        list = before;
        throw failure("invalid-position");
      }
      approximateMp3.clear();
      wanted = false;
      started = false;
      answerPlay?.();
      active.element.pause();
      output.rest();
      await openAt(plan.start.index, plan.start.positionSeconds);
    },
    changeList: (items: ReadonlyArray<PlaybackItem>, at: number) => {
      if (!list || !items[at]) throw failure("invalid-position");
      list = { ...list, items, start: { index: 0, positionSeconds: 0 } };
      index = at;
      keepWhatFits();
      tick();
    },
    setRepeat: (value: Repeat) => {
      repeat = value;
      if (list) keepWhatFits();
    },
    play: async (): Promise<void> => {
      if (!list) throw failure("invalid-position");
      output.open();
      if (wanted && isMoving()) return;
      answerPlay?.();
      const { promise, resolve: done, reject } = Promise.withResolvers<void>();
      const answer = (error?: PlayerFailure) => {
        if (answerPlay === answer) answerPlay = undefined;
        if (error) reject(error);
        else done();
      };
      answerPlay = answer;
      wanted = true;
      silentSince = undefined;
      if (finished === "ended") startAgain(list.start.index, list.start.positionSeconds);
      else if (finished) startAgain(index, position());
      else {
        void playElement();
        tick();
      }
      return promise;
    },
    pause,
    seek: (seconds: number) => jump(index, seconds),
    skipTo: (next: number) => jump(next, 0),
    setSpeed: (value: number) => {
      if (!Number.isFinite(value) || value <= 0) throw failure("invalid-position");
      setSpeed(value);
      tick();
    },
    setVolume: (value: number) => {
      if (!(value >= 0 && value <= 1)) throw failure("invalid-position");
      output.setVolume(value);
      if (active.sections.length > 0) followGain();
    },
    close: () => {
      wanted = false;
      answerPlay?.();
      clearTimeout(timer);
      stopLoading();
      decks.forEach(empty);
      output.close();
    },
  };
}
