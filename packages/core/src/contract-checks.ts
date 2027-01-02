import * as Data from "effect/Data";
import * as Deferred from "effect/Deferred";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Result from "effect/Result";
import type * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";
import type { CoverStore } from "./covers.ts";
import type { DownloaderService } from "./downloader.ts";
import {
  type PlaybackFile,
  type PlaybackItem,
  type PlaybackMedia,
  PlayerFailure,
  type PlayerService,
  type PlayerSnapshot,
  type RemoteCommand,
} from "./player.ts";
import type {
  BooksAndShowsSourceService,
  Favourite,
  MusicPlaylistService,
  MusicSourceService,
  QueueSharing,
  SourceConnection,
  SourceSession,
  SpokenMedia,
  Track,
} from "./sources.ts";
import type { SecureStorageService, StorageFailure, StorageService } from "./storage.ts";

export class ContractViolation extends Data.TaggedError("ContractViolation")<{
  readonly check: string;
  readonly timedOut?: true;
}> {}

function check(passed: boolean, name: string) {
  return passed ? Effect.void : Effect.fail(new ContractViolation({ check: name }));
}

/** With quotes, an accent, an emoji and a null character, which text in a database can lose. */
const LONG_TEXT = `"Émile's" \u{1F3A7}\0 ${"x".repeat(100_000)}`;

/** Opens the same disposable data twice, as an app does before and after a restart. */
export function checkStorage(open: Effect.Effect<StorageService, StorageFailure, Scope.Scope>) {
  const place = { area: "places", key: "fixture" } as const;
  const edit = { area: "pending-edits", key: "fixture" } as const;
  const beforeRestart = Effect.gen(function* () {
    const storage = yield* open;
    yield* check((yield* storage.read(place)) === undefined, "missing-storage-record");
    yield* storage.write([
      { ...place, value: "42" },
      { ...edit, value: "pending" },
    ]);
    yield* check((yield* storage.read(place)) === "42", "write-place");
    yield* check((yield* storage.read(edit)) === "pending", "storage-areas-are-independent");
    yield* check((yield* storage.keys("places")).join() === "fixture", "list-records-of-one-area");
    yield* storage.write([{ ...place, value: undefined }]);
    yield* check((yield* storage.read(place)) === undefined, "remove-storage-record");
    yield* check((yield* storage.keys("places")).length === 0, "list-no-removed-record");
    yield* check((yield* storage.read(edit)) === "pending", "remove-only-target-record");
    yield* storage.write([]);
    yield* storage.write([
      { ...place, value: "50" },
      { ...place, value: LONG_TEXT },
    ]);
    yield* check((yield* storage.read(place)) === LONG_TEXT, "last-change-to-a-record-wins");
    // Neither waits for the other here, as when a setting changes while a Place is saved.
    yield* Effect.all(
      Array.from({ length: 20 }, (_, index) =>
        storage.write([{ area: "library", key: String(index), value: String(index) }]),
      ),
      { concurrency: "unbounded" },
    );
  });
  const afterRestart = Effect.gen(function* () {
    const storage = yield* open;
    yield* check((yield* storage.read(place)) === LONG_TEXT, "keep-record-after-restart");
    yield* check((yield* storage.read(edit)) === "pending", "keep-every-area-after-restart");
    const all = yield* Effect.all(
      Array.from({ length: 20 }, (_, index) =>
        storage.read({ area: "library", key: String(index) }),
      ),
      { concurrency: "unbounded" },
    );
    yield* check(
      all.every((value, index) => value === String(index)),
      "keep-writes-made-at-once",
    );
  });
  return Effect.andThen(Effect.scoped(beforeRestart), Effect.scoped(afterRestart));
}

export function checkSecureStorage(storage: SecureStorageService) {
  return Effect.gen(function* () {
    yield* check((yield* storage.read("music")) === undefined, "missing-credential");
    yield* storage.write("music", Redacted.make("fixture-key"));
    yield* storage.write("books-and-shows", Redacted.make("fixture-token"));
    const key = yield* storage.read("music");
    yield* check(key !== undefined && Redacted.value(key) === "fixture-key", "read-credential");
    yield* storage.write("music", undefined);
    yield* check((yield* storage.read("music")) === undefined, "remove-credential");
    const token = yield* storage.read("books-and-shows");
    yield* check(
      token !== undefined && Redacted.value(token) === "fixture-token",
      "keep-other-credential",
    );
  });
}

/** Opens the same disposable covers twice, as before and after a restart. */
export function checkCovers(
  open: Effect.Effect<CoverStore, never, Scope.Scope>,
  addresses: { readonly picture: Redacted.Redacted; readonly notAPicture: Redacted.Redacted },
) {
  const beforeRestart = Effect.gen(function* () {
    const covers = yield* open;
    yield* check((yield* covers.find("al-1_a/b")) === undefined, "missing-cover");
    yield* check((yield* covers.keep("al-1_a/b", addresses.picture)) !== "", "keep-cover");
    yield* check((yield* covers.find("al-1_a/b")) !== undefined, "find-kept-cover");
    yield* check((yield* covers.find("al-1_a:b")) === undefined, "covers-are-independent");
    // As when Navidrome answers "200 OK" with an error document.
    const refused = yield* Effect.result(covers.keep("al-2", addresses.notAPicture));
    yield* check(Result.isFailure(refused), "refuse-what-is-no-picture");
    yield* check((yield* covers.find("al-2")) === undefined, "keep-only-pictures");
  });
  const afterRestart = Effect.gen(function* () {
    const covers = yield* open;
    yield* check((yield* covers.find("al-1_a/b")) !== undefined, "keep-cover-after-restart");
  });
  return Effect.andThen(Effect.scoped(beforeRestart), Effect.scoped(afterRestart));
}

export type DownloaderCheckFixture = {
  readonly file: PlaybackFile;
  /** As long as `file`. The first time it is asked for, the connection is lost partway. */
  readonly lostPartway: PlaybackFile;
  readonly missing: PlaybackFile;
  /** The server answers "200 OK" with a document that says what went wrong. */
  readonly errorDocument: PlaybackFile;
  /** The server answers "200 OK" without a single byte, as when a conversion fails. */
  readonly empty: PlaybackFile;
  readonly bytes: number;
  /** At which byte each request for `lostPartway` began. */
  readonly beginnings: Effect.Effect<ReadonlyArray<number>>;
};

const failureReason = (transfer: ReturnType<DownloaderService["transfer"]>) =>
  Effect.match(transfer, { onFailure: ({ reason }) => reason, onSuccess: () => undefined });

export function checkDownloader(downloader: DownloaderService, fixture: DownloaderCheckFixture) {
  const { bytes } = fixture;
  return Effect.gen(function* () {
    const events = yield* downloader.observe;
    const spaceUsed = downloader.spaceUsedBytes;
    yield* check((yield* spaceUsed) === 0, "empty-download-storage");
    yield* check((yield* downloader.files).length === 0, "list-no-download");

    yield* downloader.keepRunning({ finished: 0, total: 1, overCellular: true });
    yield* events.pipe(
      Stream.filter((event) => event.type === "running"),
      Stream.take(1),
      Stream.runDrain,
    );
    yield* check(yield* downloader.hasAllowedNetwork, "say-that-a-network-is-allowed");
    yield* check((yield* downloader.spaceLeftBytes) >= 2 * bytes, "say-how-much-fits");
    yield* check((yield* downloader.bytesOf("fixture")) === 0, "measure-no-download");
    const transfer = downloader.transfer("fixture", fixture.file);
    // As when a stopped attempt hasn't quite ended before the next one begins.
    const [url] = yield* Effect.all([transfer, transfer], { concurrency: "unbounded" });
    yield* check((yield* spaceUsed) === bytes, "count-downloaded-bytes");
    const progress = yield* events.pipe(
      Stream.filter((event) => event.type === "progress"),
      Stream.takeUntil(({ receivedBytes }) => receivedBytes === bytes),
      Stream.runLast,
    );
    yield* check(
      Option.getOrUndefined(progress)?.key === "fixture" &&
        Option.getOrUndefined(progress)?.totalBytes === bytes,
      "report-download-progress",
    );
    yield* transfer;
    yield* check((yield* spaceUsed) === bytes, "retry-does-not-double-count");

    const lost = yield* failureReason(downloader.transfer("lost", fixture.lostPartway));
    yield* check(lost === "connection", "report-lost-connection");
    const kept = (yield* spaceUsed) - bytes;
    yield* check(kept > 0 && kept < bytes, "keep-what-arrived");
    yield* check((yield* downloader.bytesOf("lost")) === kept, "measure-half-a-file");
    yield* check((yield* downloader.bytesOf("fixture")) === bytes, "measure-a-download");
    const files = new Map((yield* downloader.files).map((file) => [file.key, file.url]));
    yield* check(files.size === 2 && files.has("lost"), "list-every-download");
    yield* check(files.get("lost") === undefined, "give-no-address-of-half-a-file");
    const listed = files.get("fixture");
    yield* check(
      listed !== undefined && Redacted.value(listed) === Redacted.value(url),
      "list-where-a-download-is",
    );
    yield* downloader.transfer("lost", fixture.lostPartway);
    yield* check((yield* spaceUsed) === 2 * bytes, "finish-after-lost-connection");
    yield* check(
      (yield* fixture.beginnings).join() === `0,${String(kept)}`,
      "carry-on-from-where-it-was",
    );

    const missing = yield* failureReason(downloader.transfer("missing", fixture.missing));
    yield* check(missing === "missing", "report-missing-file");
    yield* check((yield* spaceUsed) === 2 * bytes, "keep-nothing-of-a-missing-file");
    const refused = yield* failureReason(downloader.transfer("document", fixture.errorDocument));
    yield* check(refused === "unavailable", "report-error-document");
    yield* check((yield* spaceUsed) === 2 * bytes, "keep-no-error-document");
    yield* check((yield* downloader.files).length === 2, "list-no-error-document");
    const empty = yield* failureReason(downloader.transfer("empty", fixture.empty));
    yield* check(empty === "unavailable", "report-empty-file");
    yield* check((yield* downloader.files).length === 2, "list-no-empty-file");

    yield* downloader.remove("lost");
    yield* check((yield* spaceUsed) === bytes, "remove-only-one-download");
    yield* downloader.remove("fixture");
    yield* check((yield* spaceUsed) === 0, "release-downloaded-bytes");
    yield* check((yield* downloader.files).length === 0, "list-no-removed-download");
  }).pipe(Effect.ensuring(Effect.ignore(downloader.keepRunning(undefined))), Effect.scoped);
}

export type PlayerCheckFixture = {
  readonly media: (id: string) => PlaybackMedia;
  readonly finishItem: Effect.Effect<void>;
  readonly press: (command: RemoteCommand) => Effect.Effect<void>;
};

/** Plays the last moment of an item, so that a real player itself has to get to the next one. */
export const finishItem = (player: PlayerService) =>
  Effect.gen(function* () {
    const events = yield* player.observe;
    const before = yield* player.snapshot;
    const nearEnd = (before.item?.durationSeconds ?? 0) - 0.5;
    // A repeated item stays the same one, and only its position starts over.
    let wasNearEnd = false;
    yield* Effect.orDie(player.seek(nearEnd));
    yield* events.pipe(
      Stream.filter((event) => event.type === "state"),
      Stream.takeUntil(({ state }) => {
        if (state.status === "ended" || state.status === "failed" || state.sleepPaused) return true;
        wasNearEnd ||= state.positionSeconds >= nearEnd;
        return wasNearEnd && state.positionSeconds > 0 && state.positionSeconds < nearEnd;
      }),
      Stream.runDrain,
    );
  }).pipe(Effect.scoped);

/** The real players need about half a minute for the longest checks, which wait for a lost connection twice. */
const withinLimit = <Failure, Needs>(
  checks: Effect.Effect<void, Failure, Needs>,
  currentStep: () => string,
) =>
  Effect.timeoutOrElse(checks, {
    duration: "55 seconds",
    orElse: () => Effect.fail(new ContractViolation({ check: currentStep(), timedOut: true })),
  });

export function checkPlayer(player: PlayerService, fixture: PlayerCheckFixture) {
  return Effect.gen(function* () {
    let step = "observe-player";
    yield* Effect.gen(function* () {
      const changed = yield* player.observe;
      const requests: string[] = [];
      const first = {
        id: "first",
        title: "Fixture Track",
        medium: "music",
        durationSeconds: 60,
        gainDb: 0,
        speed: 1,
      } as const;
      const next = { ...first, id: "next" };
      const last = { ...first, id: "last" };
      const replacement = { ...last, id: "replacement" };
      step = "prepare-at-starting-position";
      yield* player.prepare({
        items: [first, next, last],
        start: { index: 0, positionSeconds: 35 },
        resolve: (item) =>
          Effect.sync(() => {
            requests.push(item.id);
            return fixture.media(item.id);
          }),
      });
      yield* check(!requests.includes(last.id), "resolve-media-late");
      const start = yield* player.snapshot;
      yield* check(
        start.status === "paused" && start.item?.id === first.id && start.positionSeconds === 35,
        step,
      );
      step = "play-prepared-item";
      yield* player.play;
      yield* check((yield* player.snapshot).status === "playing", step);
      step = "pause-playing-item";
      yield* player.pause;
      const paused = yield* player.snapshot;
      yield* check(paused.status === "paused", step);
      step = "seek-within-track";
      yield* player.seek(42);
      yield* check((yield* player.snapshot).positionSeconds === 42, step);
      step = "edit-upcoming-while-playing";
      yield* player.play;
      yield* player.changeList([first, next, replacement], 0);
      const current = yield* player.snapshot;
      yield* check(
        current.status === "playing" &&
          current.item?.id === first.id &&
          current.positionSeconds >= 42,
        step,
      );
      step = "skip-loads-next-item";
      yield* player.skipTo(1);
      yield* check(
        (yield* player.snapshot).item?.id === next.id && requests.includes(next.id),
        step,
      );
      step = "player-owns-item-joins";
      yield* fixture.finishItem;
      yield* check((yield* player.snapshot).item?.id === replacement.id, step);
      step = "report-end-of-list";
      yield* fixture.finishItem;
      yield* check((yield* player.snapshot).status === "ended", step);
      step = "emit-play-pause-position-and-item-changes";
      const states = yield* changed.pipe(
        Stream.filter((event) => event.type === "state"),
        Stream.takeUntil(({ state }) => state.status === "ended"),
        Stream.runCollect,
      );
      yield* check(
        states.some(({ state }) => state.status === "playing" && state.item?.id === first.id) &&
          states.some(
            ({ state }) =>
              state.status === "paused" &&
              state.positionSeconds === 42 &&
              state.positionRevision !== paused.positionRevision,
          ) &&
          states.some(
            ({ state }) => state.status === "playing" && state.item?.id === replacement.id,
          ),
        step,
      );
      step = "report-remote-play";
      const remoteEvents = yield* player.observe;
      yield* fixture.press({ type: "play" });
      const remote = yield* Stream.runHead(
        Stream.filter(remoteEvents, (event) => event.type === "remote"),
      );
      yield* check(Option.isSome(remote) && remote.value.command.type === "play", step);

      for (const reason of ["connection", "not-downloaded"] as const) {
        step = "stop-after-failed-join";
        yield* player.prepare({
          items: [first, next],
          start: { index: 0, positionSeconds: 0 },
          resolve: (item) =>
            item.id === first.id
              ? Effect.succeed(fixture.media(item.id))
              : Effect.fail(new PlayerFailure({ reason })),
        });
        yield* player.play;
        const errors = yield* player.observe;
        yield* fixture.finishItem;
        yield* check((yield* player.snapshot).status === "failed", step);
        step = "report-stream-failure";
        const told = yield* Stream.runCollect(
          Stream.takeUntil(errors, (event) => event.type === "failure"),
        );
        const failure = told.at(-1);
        yield* check(failure?.type === "failure" && failure.error.reason === reason, step);
        step = "report-that-it-stopped-before-why";
        const stopped = told.findLast((event) => event.type === "state");
        yield* check(stopped?.type === "state" && stopped.state.status === "failed", step);
        step = "return-typed-player-failure";
        const retry = yield* Effect.result(player.play);
        yield* check(Result.isFailure(retry) && retry.failure.reason === reason, step);
      }
      step = "events-continue-after-failure";
      yield* player.pause;
      const afterError = yield* player.observe;
      yield* fixture.press({ type: "pause" });
      const afterFailure = yield* Stream.runHead(
        Stream.filter(afterError, (event) => event.type === "remote"),
      );
      yield* check(Option.isSome(afterFailure), step);

      const resolve = (item: PlaybackItem) => Effect.succeed(fixture.media(item.id));
      const beginning = { index: 0, positionSeconds: 0 };
      step = "sleep-at-the-end-before-the-next-track";
      yield* player.prepare({ items: [first, next], start: beginning, resolve });
      yield* player.setSleepTimer({ kind: "track", item: first, positionSeconds: 60 });
      yield* player.play;
      yield* fixture.finishItem;
      const slept = yield* player.snapshot;
      yield* check(
        slept.status === "paused" &&
          slept.sleepPaused === true &&
          slept.item?.id === first.id &&
          slept.positionSeconds === 60,
        step,
      );

      step = "end-a-list-that-got-shorter";
      yield* player.prepare({ items: [first, next], start: beginning, resolve });
      yield* player.play;
      yield* player.changeList([first], 0);
      yield* fixture.finishItem;
      yield* check((yield* player.snapshot).status === "ended", step);

      step = "change-the-list-on-both-sides-while-playing";
      yield* player.prepare({
        items: [last, first, next],
        start: { index: 1, positionSeconds: 20 },
        resolve,
      });
      yield* player.play;
      yield* player.changeList([replacement, next, first, last], 2);
      const moved = yield* player.snapshot;
      yield* check(
        moved.status === "playing" &&
          moved.index === 2 &&
          moved.item?.id === first.id &&
          moved.positionSeconds >= 20,
        step,
      );
      step = "skip-back-in-a-changed-list";
      yield* player.skipTo(1);
      yield* check((yield* player.snapshot).item?.id === next.id, step);

      step = "change-thousands-of-items-while-playing";
      // As when the longest Queue is shuffled. One by one, that took a phone most of a minute.
      const many = Array.from({ length: 2500 }, (_, at) => ({ ...replacement, id: `many-${at}` }));
      const longest = [...many, first, ...many];
      yield* player.prepare({
        items: longest,
        start: { index: many.length, positionSeconds: 20 },
        resolve,
      });
      yield* player.play;
      const [took] = yield* Effect.timed(player.changeList([first, next, ...many, ...many], 0));
      const shuffled = yield* player.snapshot;
      yield* check(
        Duration.toSeconds(took) < 5 &&
          shuffled.status === "playing" &&
          shuffled.index === 0 &&
          shuffled.item?.id === first.id &&
          shuffled.positionSeconds >= 20,
        step,
      );
      step = "skip-in-a-long-changed-list";
      yield* player.skipTo(1);
      yield* check((yield* player.snapshot).item?.id === next.id, step);

      step = "repeat-the-list";
      yield* player.changeList([first, next], 1);
      yield* player.setRepeat("queue");
      yield* fixture.finishItem;
      const wrapped = yield* player.snapshot;
      yield* check(wrapped.status === "playing" && wrapped.index === 0, step);
      step = "repeat-an-item";
      yield* player.setRepeat("track");
      yield* fixture.finishItem;
      yield* fixture.finishItem;
      const repeated = yield* player.snapshot;
      yield* check(repeated.status === "playing" && repeated.index === 0, step);
      step = "stop-repeating";
      yield* player.setRepeat("off");
      yield* fixture.finishItem;
      yield* check((yield* player.snapshot).index === 1, step);

      step = "replace-a-list-that-still-loads";
      yield* player
        .prepare({ items: [first], start: beginning, resolve: () => Effect.never })
        .pipe(Effect.ignore, Effect.forkScoped({ startImmediately: true }));
      // A player that makes this wait for the address never gets past here.
      yield* player.pause;
      yield* player.prepare({ items: [last], start: beginning, resolve });
      yield* check((yield* player.snapshot).item?.id === last.id, step);

      step = "play-a-list-that-still-loads";
      const address = yield* Deferred.make<void>();
      const loading = yield* player
        .prepare({
          items: [first],
          start: beginning,
          resolve: (item) => Effect.andThen(Deferred.await(address), resolve(item)),
        })
        .pipe(Effect.forkScoped({ startImmediately: true }));
      const playing = yield* Effect.forkScoped(player.play, { startImmediately: true });
      yield* Deferred.succeed(address, undefined);
      yield* Fiber.join(loading);
      yield* Fiber.join(playing);
      const played = yield* player.snapshot;
      yield* check(played.status === "playing" && played.item?.id === first.id, step);

      step = "unload-what-plays";
      yield* player.unload;
      const unloaded = yield* player.snapshot;
      yield* check(unloaded.status === "idle" && unloaded.item === undefined, step);
      yield* check(Result.isFailure(yield* Effect.result(player.play)), step);
      yield* player.prepare({ items: [next], start: beginning, resolve });
      yield* check((yield* player.snapshot).item?.id === next.id, "prepare-after-unloading");
    }).pipe(Effect.scoped, (checks) => withinLimit(checks, () => step));
  });
}

/** What every Player must do with a Book of two files, each a minute long. */
export function checkSpokenAudio(
  player: PlayerService,
  fixture: Pick<PlayerCheckFixture, "media" | "finishItem">,
) {
  let step = "prepare-in-a-later-file";
  return Effect.gen(function* () {
    const track = {
      id: "first",
      title: "Fixture Track",
      medium: "music",
      durationSeconds: 60,
      gainDb: 0,
      speed: 1,
    } as const;
    const book = {
      ...track,
      id: "book",
      title: "Fixture Book",
      medium: "audiobook",
      durationSeconds: 120,
      parts: [60, 60],
      // Not one that every kind of number can hold exactly.
      speed: 1.2,
      skips: { backSeconds: 10, forwardSeconds: 45 },
    } as const;
    const prepare = (index: number, positionSeconds: number) =>
      player.prepare({
        items: [book, track],
        start: { index, positionSeconds },
        resolve: (item) =>
          Effect.succeed({
            files:
              item.id === book.id
                ? [...fixture.media("first").files, ...fixture.media("next").files]
                : fixture.media(item.id).files,
          }),
      });
    const isAt = (state: PlayerSnapshot, positionSeconds: number, speed: number) =>
      state.index === 0 &&
      state.item?.id === book.id &&
      state.positionSeconds === positionSeconds &&
      state.speed === speed;

    yield* prepare(0, 80);
    const resumed = yield* player.snapshot;
    yield* check(resumed.status === "paused" && isAt(resumed, 80, 1.2), step);
    step = "seek-across-book-files-as-one-item";
    yield* player.seek(20);
    yield* check(isAt(yield* player.snapshot, 20, 1.2), step);
    step = "keep-a-changed-speed-across-files";
    yield* player.setSpeed(2.7);
    yield* player.seek(90);
    yield* check(isAt(yield* player.snapshot, 90, 2.7), step);

    step = "play-on-from-one-file-to-the-next";
    const changes = yield* player.observe;
    yield* player.seek(59);
    yield* player.play;
    const heard = yield* changes.pipe(
      Stream.filter((event) => event.type === "state"),
      Stream.takeUntil(({ state }) => state.positionSeconds > 61 || state.status === "failed"),
      Stream.runCollect,
    );
    const seekedAt = heard.findIndex(({ state }) => state.positionSeconds === 59);
    const joined = heard.slice(seekedAt).map(({ state }) => state);
    yield* check(
      seekedAt >= 0 &&
        joined.every(
          ({ item, index, status }) =>
            item?.id === book.id && index === 0 && status !== "failed" && status !== "ended",
        ) &&
        joined.every(
          ({ positionSeconds }, at) => positionSeconds >= (joined[at - 1]?.positionSeconds ?? 0),
        ),
      step,
    );

    step = "each-item-has-its-own-speed";
    yield* player.skipTo(1);
    yield* check((yield* player.snapshot).speed === 1, step);
    yield* player.skipTo(0);
    yield* check((yield* player.snapshot).speed === 1.2, step);
    step = "go-on-from-a-book-at-the-speed-of-music";
    yield* player.play;
    yield* fixture.finishItem;
    const music = yield* player.snapshot;
    yield* check(music.item?.id === track.id && music.speed === 1, step);

    step = "sleep-at-a-chapter-boundary-in-a-later-file";
    yield* prepare(0, 60.5);
    const bedtime = yield* player.observe;
    yield* player.setSleepTimer({ kind: "chapter", item: book, positionSeconds: 62 });
    yield* player.play;
    yield* bedtime.pipe(
      Stream.filter((event) => event.type === "state" && event.state.sleepPaused === true),
      Stream.take(1),
      Stream.runDrain,
    );
    const slept = yield* player.snapshot;
    yield* check(slept.status === "paused" && isAt(slept, 62, 1.2), step);
  }).pipe(Effect.scoped, (checks) => withinLimit(checks, () => step));
}

export function checkSourceConnection<SignIn>(input: {
  readonly source: SourceConnection<SignIn>;
  readonly signIn: readonly [string, SignIn];
}) {
  const { source, signIn } = input;
  return Effect.gen(function* () {
    yield* check((yield* source.signInState) === "signed-out", "source-initially-signed-out");
    let saved: SourceSession | undefined;
    const session = yield* source.signIn(...signIn, (value) =>
      Effect.sync(() => {
        saved = value;
      }),
    );
    yield* check(
      saved === session && Redacted.isRedacted(session),
      "source-saves-redacted-session",
    );
    yield* check((yield* source.signInState) === "signed-in", "source-sign-in");
    yield* source.checkReachability;
    yield* source.disconnect;
    yield* check((yield* source.signInState) === "signed-out", "source-sign-out");
    yield* source.restore(signIn[0], session, () => Effect.void);
    yield* check((yield* source.signInState) === "signed-in", "restore-source-sign-in");
    yield* source.checkReachability;
    return session;
  });
}

/** Whether both have the same items, in any order. */
const hasSame = (
  items: ReadonlyArray<{ readonly id: string }>,
  others: ReadonlyArray<{ readonly id: string }>,
) => {
  const ids = new Set(items.map(({ id }) => id));
  return items.length === others.length && others.every(({ id }) => ids.has(id));
};

/** Reads a signed-in Source's whole library, and gives one of its Tracks. */
export function checkMusicLibrary(
  source: Pick<
    MusicSourceService,
    "readLibrary" | "readMusicForHome" | "readScan" | "resolveCover"
  >,
) {
  return Effect.gen(function* () {
    const parts = yield* Stream.runCollect(source.readLibrary);
    const tracks = parts.flatMap((part) => part.tracks);
    const albums = new Map(parts.flatMap((part) => part.albums).map((album) => [album.id, album]));
    const track = tracks[0];
    if (!track) return yield* new ContractViolation({ check: "music-fixture-has-track" });
    yield* check(new Set(tracks.map(({ id }) => id)).size === tracks.length, "read-tracks-once");
    yield* check(
      tracks.every(({ albumId }) => albums.has(albumId)),
      "read-album-of-every-track",
    );
    const scan = yield* source.readScan;
    yield* check(
      scan.finishedAt !== undefined && scan.trackCount === tracks.length,
      "read-finished-scan",
    );
    const forHome = yield* Stream.runCollect(source.readMusicForHome);
    const newest = forHome.flatMap((part) => part.albums);
    const oldest = Math.min(...newest.map(({ addedAt = 0 }) => addedAt));
    const idsForHome = new Set(newest.map(({ id }) => id));
    yield* check(
      newest.length > 0 &&
        Array.from(albums.values()).every(
          ({ id, addedAt = 0 }) => idsForHome.has(id) || addedAt <= oldest,
        ),
      "read-newest-albums-for-home",
    );
    yield* check(
      hasSame(
        forHome.flatMap((part) => part.tracks),
        tracks.filter(({ albumId }) => idsForHome.has(albumId)),
      ),
      "read-their-tracks-for-home",
    );
    const cover = albums.get(track.albumId)?.coverId;
    if (cover)
      yield* check(Redacted.isRedacted(yield* source.resolveCover(cover)), "resolve-music-cover");
    return track;
  });
}

/** Runs the same edit checks on a Track, its album and its artists against every Music Source. */
export const checkMusicFavourites = Effect.fnUntraced(function* (
  source: Pick<MusicSourceService, "readFavourites" | "setFavourite">,
  track: Pick<Track, "id" | "albumId" | "artistIds">,
) {
  const items: ReadonlyArray<Favourite> = [
    { kind: "track", id: track.id },
    { kind: "album", id: track.albumId },
    ...track.artistIds.map((id) => ({ kind: "artist" as const, id })),
  ];
  const { items: before } = yield* source.readFavourites;
  for (const item of items) {
    const matches = ({ kind, id }: Favourite) => kind === item.kind && id === item.id;
    const wasFavourite = before.some(matches);
    yield* Effect.gen(function* () {
      yield* source.setFavourite(item, true);
      yield* check((yield* source.readFavourites).items.some(matches), "read-written-favourite");
      yield* source.setFavourite(item, false);
      yield* check(!(yield* source.readFavourites).items.some(matches), "read-removed-favourite");
    }).pipe(Effect.ensuring(Effect.orDie(source.setFavourite(item, wasFavourite))));
  }
});

/** Adds Tracks to the listener's first own playlist, against every Music Source. */
export const checkMusicPlaylists = Effect.fnUntraced(function* (
  source: MusicPlaylistService,
  trackId: string,
) {
  const listed = (yield* source.readPlaylists).items.find(({ editable }) => editable);
  if (!listed) return yield* new ContractViolation({ check: "music-fixture-has-playlist" });
  const before = yield* source.readPlaylist(listed.id);
  yield* check(
    listed.revision !== undefined &&
      before.revision === listed.revision &&
      before.trackIds.length === listed.trackCount,
    "read-listed-playlist",
  );
  yield* source.addPlaylistTracks(listed.id, [trackId, "not-a-track", trackId]);
  const after = yield* source.readPlaylist(listed.id);
  yield* check(
    after.trackIds.join() === [...before.trackIds, trackId, trackId].join(),
    "add-known-tracks-at-the-end",
  );
  yield* check(after.revision !== before.revision, "revise-changed-playlist");
  const missing = yield* Effect.result(source.addPlaylistTracks("not-a-playlist", [trackId]));
  yield* check(
    Result.isFailure(missing) && missing.failure.reason === "missing",
    "miss-unknown-playlist",
  );
});

/** Runs against both the pretend Music Source and Navidrome's disposable fixture account. */
export const checkMusicPlays = Effect.fnUntraced(function* (
  source: Pick<MusicSourceService, "reportPlay" | "readLastPlayedAt">,
  trackId: string,
) {
  const last = yield* source.readLastPlayedAt(trackId);
  const playedAt = Math.max(1_700_000_000_123, (last ?? 0) + 1);
  yield* source.reportPlay(trackId, playedAt);
  yield* check((yield* source.readLastPlayedAt(trackId)) === playedAt, "read-original-play-time");
  yield* source.reportPlay(trackId, playedAt - 1);
  yield* check((yield* source.readLastPlayedAt(trackId)) === playedAt, "keep-newest-play-time");
});

/**
 * Shares a Queue between two devices of one account, and leaves nothing playing. Each has its own sign-in,
 * because a server can take everything that comes with one API key for one device.
 */
export const checkSharedQueue = Effect.fnUntraced(function* (
  source: QueueSharing,
  otherSource: QueueSharing,
  trackId: string,
) {
  const [phone, browser] = ["Soundfold on Émile's phone", "Soundfold on Contract Check"];
  // The same Track twice, so that only the index tells which one is current.
  const place = { trackIds: [trackId, trackId], index: 1, positionSeconds: 1.5 };
  yield* source.saveQueue({ ...place, device: phone });
  const first = yield* source.readQueue;
  yield* check(
    first?.tracks.length === 2 &&
      first.tracks.every((track) => track.id === trackId && track.durationSeconds > 0) &&
      first.index === 1 &&
      first.positionSeconds === 1.5 &&
      first.device === phone,
    "read-written-queue",
  );
  yield* checkServerClock(source);
  yield* otherSource.saveQueue({ ...place, index: 0, device: browser });
  const second = yield* source.readQueue;
  yield* check(
    second?.device === browser &&
      second.index === 0 &&
      second.savedAt >= (first?.savedAt ?? Number.POSITIVE_INFINITY),
    "tell-who-saved-the-queue-last",
  );

  const entryOf = (device: string) =>
    Effect.map(source.readNowPlaying, (entries) =>
      entries.filter((entry) => entry.device === device),
    );
  yield* source.reportNowPlaying(trackId, phone, 0);
  yield* otherSource.reportNowPlaying(trackId, browser, 2);
  const [atPhone, atBrowser] = [yield* entryOf(phone), yield* entryOf(browser)];
  yield* check(
    atPhone.length === 1 && atBrowser.length === 1 && atBrowser[0]?.trackId === trackId,
    "tell-two-playing-devices-apart",
  );
  const apart = (atPhone[0]?.startedAt ?? 0) - (atBrowser[0]?.startedAt ?? 0);
  yield* check(apart > 1000 && apart < 3000, "tell-where-a-device-is-in-its-track");
  yield* source.reportStopped(trackId, phone);
  yield* check(
    (yield* entryOf(phone)).length === 0 && (yield* entryOf(browser)).length === 1,
    "stop-one-of-two-devices",
  );
  yield* otherSource.reportStopped(trackId, browser);
});

export function checkMusicSource(input: {
  readonly source: MusicSourceService;
  readonly signIn: readonly [string, Parameters<MusicSourceService["signIn"]>[1]];
}) {
  const { source, signIn } = input;
  return Effect.gen(function* () {
    const session = yield* checkSourceConnection(input);
    const track = yield* checkMusicLibrary(source);
    const media = yield* source.resolveTrack(track.id, []);
    yield* check(media.files.length === 1, "resolve-track-file");
    yield* checkSharedQueue(source, source, track.id);
    yield* checkMusicFavourites(source, track);
    yield* checkMusicPlaylists(source, track.id);
    yield* checkMusicPlays(source, track.id);
    yield* source.disconnect;
    const read = yield* Effect.result(source.readQueue);
    yield* check(
      Result.isFailure(read) && read.failure.reason === "sign-in-required",
      "music-disconnect-requires-sign-in",
    );
    yield* source.restore(signIn[0], session, () => Effect.void);
    yield* check((yield* source.readQueue)?.positionSeconds === 1.5, "restore-music-session");
  });
}

/** Reads a signed-in Source's Books, and gives one of them. */
export const checkBooksLibrary = Effect.fnUntraced(function* (
  source: Pick<
    BooksAndShowsSourceService,
    "readBooks" | "readBooksForHome" | "readAllProgress" | "resolveCover"
  >,
) {
  const parts = yield* Stream.runCollect(source.readBooks(() => undefined));
  const books = new Map(parts.flatMap((part) => part.books).map((book) => [book.id, book]));
  // One with a cover and Chapters, because a library can have some without.
  const book = Array.from(books.values()).find(
    ({ coverId, chapters }) => coverId !== undefined && chapters.length > 1,
  );
  if (!book) return yield* new ContractViolation({ check: "spoken-fixture-has-book" });
  yield* check(parts.flatMap((part) => part.books).length === books.size, "read-books-once");
  yield* check(
    Array.from(books.values()).every(({ durationSeconds }) => durationSeconds > 0),
    "leave-out-books-without-audio",
  );
  yield* check(
    parts
      .flatMap((part) => part.collections)
      .some(({ bookIds }) => bookIds.some((id) => books.has(id))),
    "read-books-of-a-collection",
  );
  if (book.coverId)
    yield* check(
      Redacted.isRedacted(yield* source.resolveCover(book.coverId)),
      "resolve-spoken-cover",
    );

  const again = yield* Stream.runCollect(source.readBooks((id) => books.get(id)));
  yield* check(
    again.every((part) => part.books.length === 0) &&
      new Set(again.flatMap((part) => part.unchanged)).size === books.size,
    "read-unchanged-books-only-once",
  );
  const { items: progress } = yield* source.readAllProgress;
  const forHome = (yield* Stream.runCollect(source.readBooksForHome)).flatMap((part) => part.books);
  const idsForHome = new Set(forHome.map(({ id }) => id));
  const newest = Array.from(books.values()).reduce((one, other) =>
    (other.addedAt ?? 0) > (one.addedAt ?? 0) ? other : one,
  );
  yield* check(idsForHome.has(newest.id), "read-newest-book-for-home");
  yield* check(
    progress.every(
      ({ kind, id, positionSeconds, finished, dismissed }) =>
        kind !== "book" ||
        !books.has(id) ||
        finished ||
        dismissed ||
        positionSeconds === 0 ||
        idsForHome.has(id),
    ),
    "read-begun-books-for-home",
  );
  yield* check(
    forHome.every(({ id, chapters }) => books.get(id)?.chapters.length === chapters.length),
    "read-whole-books-for-home",
  );
  return book;
});

/** Reads a signed-in Source's Shows, and gives an Episode of one of them. */
export const checkShowsLibrary = Effect.fnUntraced(function* (
  source: Pick<
    BooksAndShowsSourceService,
    "readShows" | "readShowsForHome" | "readAllProgress" | "readEpisodeNotes"
  >,
) {
  const parts = yield* Stream.runCollect(source.readShows(() => undefined));
  const all = parts.flatMap((part) => part.shows);
  const shows = new Map(all.map((show) => [show.id, show]));
  yield* check(shows.size > 0, "spoken-fixture-has-show");
  yield* check(all.length === shows.size, "read-shows-once");
  yield* check(
    all.every(({ id, episodes }) => episodes.every(({ showId }) => showId === id)),
    "read-episodes-with-their-show",
  );
  const episode = all.flatMap(({ episodes }) => episodes)[0];
  if (!episode) return yield* new ContractViolation({ check: "spoken-fixture-has-episode" });

  const again = yield* Stream.runCollect(source.readShows((id) => shows.get(id)));
  yield* check(
    again.every((part) => part.shows.length === 0) &&
      new Set(again.flatMap((part) => part.unchanged)).size === shows.size,
    "read-unchanged-shows-only-once",
  );
  const few = new Set(all.slice(0, 1).map(({ id }) => id));
  const some = yield* Stream.runCollect(source.readShows(() => undefined, few));
  yield* check(
    some.flatMap((part) => part.shows).every(({ id }) => few.has(id)) &&
      some.some((part) => part.shows.length === 1) &&
      new Set(some.flatMap((part) => part.unchanged)).size === shows.size - 1,
    "read-only-some-shows",
  );
  const { items: progress } = yield* source.readAllProgress;
  const finished = new Set(progress.flatMap((one) => (one.finished ? [one.id] : [])));
  const newest = all
    .flatMap(({ episodes }) => episodes)
    .filter(({ id }) => !finished.has(id))
    .reduce((one, other) => ((other.publishedAt ?? 0) > (one.publishedAt ?? 0) ? other : one));
  const forHome = (yield* Stream.runCollect(
    source.readShowsForHome(newest.publishedAt ?? 0, () => undefined),
  )).flatMap((part) => part.shows);
  yield* check(
    forHome.some(({ id }) => id === newest.showId),
    "read-show-of-new-episode-for-home",
  );
  yield* check(
    forHome.every(({ id, episodes }) => hasSame(episodes, shows.get(id)?.episodes ?? [])),
    "read-whole-shows-for-home",
  );
  yield* source.readEpisodeNotes(episode);
  const gone = yield* Effect.result(source.readEpisodeNotes({ ...episode, id: "missing" }));
  yield* check(
    Result.isFailure(gone) && gone.failure.reason === "missing",
    "say-that-notes-are-missing",
  );
  return episode;
});

/** Runs on the same computer as the server, so a reply that says its time says about the same as this clock. */
const checkServerClock = Effect.fnUntraced(function* ({
  clockAhead = Effect.undefined,
}: Pick<BooksAndShowsSourceService, "clockAhead">) {
  const ahead = yield* clockAhead;
  yield* check(ahead !== undefined && Math.abs(ahead) < 60_000, "read-the-server-clock");
});

/**
 * Writes the Place in a Book or an Episode, also finishing it, replaying it, marking it unfinished and
 * Dismissing it.
 */
export const checkSpokenProgress = Effect.fnUntraced(function* (
  source: Pick<
    BooksAndShowsSourceService,
    "readProgress" | "saveProgress" | "readAllProgress" | "dismiss" | "clockAhead"
  >,
  item: SpokenMedia,
  durationSeconds: number,
) {
  const read = source.readProgress(item);
  const save = (positionSeconds: number, finished = false) =>
    source.saveProgress(item, { durationSeconds, positionSeconds, finished, dismissed: false });
  const nearEnd = durationSeconds - 1;
  yield* save(0);
  yield* save(nearEnd);
  const almost = yield* read;
  yield* check(almost?.positionSeconds === nearEnd && !almost.finished, "save-near-the-end");
  yield* source.dismiss(item);
  const dismissed = yield* read;
  yield* check(
    dismissed?.dismissed === true &&
      dismissed.positionSeconds === nearEnd &&
      !dismissed.finished &&
      dismissed.updatedAt >= (almost?.updatedAt ?? 0),
    "dismiss-and-keep-the-place",
  );
  yield* save(durationSeconds, true);
  yield* check((yield* read)?.finished === true, "mark-finished");
  yield* save(5);
  const replay = yield* read;
  yield* check(replay?.dismissed === false, "bring-back-dismissed");
  yield* check(replay?.positionSeconds === 5 && !replay.finished, "replay-finished");
  yield* save(durationSeconds, true);
  yield* save(0);
  const reset = yield* read;
  yield* check(reset?.positionSeconds === 0 && !reset.finished, "mark-unfinished");
  yield* save(35);
  yield* check((yield* read)?.positionSeconds === 35, "read-written-progress");
  yield* check(
    (yield* source.readAllProgress).items.some(
      (progress) =>
        progress.kind === item.kind && progress.id === item.id && progress.positionSeconds === 35,
    ),
    "read-all-written-progress",
  );
  yield* checkServerClock(source);
});

type BookmarkSource = Pick<
  BooksAndShowsSourceService,
  "readAllBookmarks" | "readBookmarks" | "saveBookmark" | "removeBookmark"
>;

/** Bookmark positions are the same in the book and account reads, even in another session. */
export const checkBookBookmarks = Effect.fnUntraced(function* (
  source: BookmarkSource,
  bookId: string,
  other: BookmarkSource = source,
) {
  const positionSeconds = 35.25;
  const title = "The turning point";
  const renamed = "The crossing";
  yield* source.saveBookmark(bookId, { positionSeconds, title });
  yield* Effect.ensuring(
    Effect.gen(function* () {
      yield* check(
        (yield* other.readAllBookmarks).items.some(
          (item) =>
            item.bookId === bookId &&
            item.positionSeconds === positionSeconds &&
            item.title === title,
        ),
        "read-written-bookmark",
      );
      yield* other.saveBookmark(bookId, { positionSeconds, title: renamed });
      const entries = (yield* source.readBookmarks(bookId)).filter(
        (item) => item.positionSeconds === positionSeconds,
      );
      yield* check(entries.length === 1 && entries[0]?.title === renamed, "rename-bookmark");
      yield* other.removeBookmark(bookId, positionSeconds);
      yield* check(
        !(yield* source.readAllBookmarks).items.some(
          (item) => item.bookId === bookId && item.positionSeconds === positionSeconds,
        ),
        "remove-bookmark",
      );
    }),
    source.removeBookmark(bookId, positionSeconds).pipe(Effect.ignore),
  );
});

/** Changes something in a signed-in Source's libraries, and waits until it says so. */
export const checkLibraryChanges = Effect.fnUntraced(function* <E>(
  source: Pick<BooksAndShowsSourceService, "libraryChanges">,
  changeLibrary: Effect.Effect<void, E>,
) {
  const changes = yield* source.libraryChanges;
  yield* changeLibrary;
  yield* check(Option.isSome(yield* Stream.runHead(changes)), "report-library-change");
});

export function checkBooksAndShowsSource(input: {
  readonly source: BooksAndShowsSourceService;
  readonly signIn: readonly [string, Parameters<BooksAndShowsSourceService["signIn"]>[1]];
  readonly changeLibrary?: Effect.Effect<void>;
}) {
  const { source, signIn, changeLibrary } = input;
  return Effect.scoped(
    Effect.gen(function* () {
      const session = yield* checkSourceConnection(input);
      if (changeLibrary) yield* checkLibraryChanges(source, changeLibrary);
      const book = yield* checkBooksLibrary(source);
      const episode = yield* checkShowsLibrary(source);
      const item = { kind: "book", id: book.id } as const;
      const media = yield* source.resolveSpoken(item, []);
      yield* check(media.files.length > 1, "resolve-all-parts-of-fixture-book");
      const originals = yield* source.resolveOriginals(item);
      yield* check(originals.files.length === book.parts?.length, "resolve-originals-of-book");
      yield* checkSpokenProgress(source, item, book.durationSeconds);
      const { id, showId } = episode;
      const heard = { kind: "episode", id, showId } as const;
      const original = yield* source.resolveOriginals(heard);
      yield* check(original.files.length === 1, "resolve-original-of-episode");
      yield* check((yield* source.readProgress(heard)) === undefined, "keep-progress-per-item");
      yield* checkSpokenProgress(source, heard, episode.durationSeconds);
      yield* checkBookBookmarks(source, book.id);
      const { libraryId } = episode;
      if (libraryId) {
        yield* source.changeUpNext({ kind: "add", episode: { id, showId, libraryId }, at: "last" });
        yield* check(
          (yield* source.readUpNext).some((queued) => queued.id === id),
          "read-written-up-next",
        );
        yield* source.changeUpNext({ kind: "remove", episodeId: id });
      }
      yield* source.disconnect;
      const read = yield* Effect.result(source.readProgress(item));
      yield* check(
        Result.isFailure(read) && read.failure.reason === "sign-in-required",
        "spoken-disconnect-requires-sign-in",
      );
      yield* source.restore(signIn[0], session, () => Effect.void);
      yield* check(
        (yield* source.readProgress(item))?.positionSeconds === 35,
        "restore-spoken-session",
      );
    }),
  );
}
