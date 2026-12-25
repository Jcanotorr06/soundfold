import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Result from "effect/Result";
import * as Stream from "effect/Stream";
import type { DownloaderService } from "./downloader.ts";
import { PlayerFailure, type PlayerService, type RemoteCommand } from "./player.ts";
import type { BooksAndShowsSourceService, MusicSourceService, SourceSession } from "./sources.ts";
import type { SecureStorageService, StorageService } from "./storage.ts";

export class ContractViolation extends Data.TaggedError("ContractViolation")<{
  readonly check: string;
}> {}

function check(passed: boolean, name: string) {
  return passed ? Effect.void : Effect.fail(new ContractViolation({ check: name }));
}

/** Run with a fresh instance backed by disposable data. */
export function checkStorage(storage: StorageService) {
  return Effect.gen(function* () {
    const place = { area: "places", key: "fixture" } as const;
    const edit = { area: "pending-edits", key: "fixture" } as const;
    yield* check((yield* storage.read(place)) === undefined, "missing-storage-record");
    yield* storage.write([
      { ...place, value: "42" },
      { ...edit, value: "pending" },
    ]);
    yield* check((yield* storage.read(place)) === "42", "write-place");
    yield* check((yield* storage.read(edit)) === "pending", "storage-areas-are-independent");
    yield* storage.write([{ ...place, value: undefined }]);
    yield* check((yield* storage.read(place)) === undefined, "remove-storage-record");
    yield* check((yield* storage.read(edit)) === "pending", "remove-only-target-record");
  });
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

const fixtureFile = { url: Redacted.make("fixture://audio"), durationSeconds: 30 };

export function checkDownloader(downloader: DownloaderService, fixtureBytes: number) {
  return Effect.gen(function* () {
    yield* check((yield* downloader.spaceUsedBytes) === 0, "empty-download-storage");
    yield* downloader.transfer("fixture", fixtureFile);
    yield* check((yield* downloader.spaceUsedBytes) === fixtureBytes, "count-downloaded-bytes");
    yield* downloader.transfer("fixture", fixtureFile);
    yield* check(
      (yield* downloader.spaceUsedBytes) === fixtureBytes,
      "retry-does-not-double-count",
    );
    yield* downloader.remove("fixture");
    yield* check((yield* downloader.spaceUsedBytes) === 0, "release-downloaded-bytes");
  });
}

export type PlayerCheckFixture = {
  readonly media: (id: string) => {
    readonly files: readonly [typeof fixtureFile, ...Array<typeof fixtureFile>];
  };
  readonly finishItem: Effect.Effect<void>;
  readonly press: (command: RemoteCommand) => Effect.Effect<void>;
};

export function checkPlayer(player: PlayerService, fixture: PlayerCheckFixture) {
  return Effect.scoped(
    Effect.gen(function* () {
      const changed = yield* player.observe;
      const requests: string[] = [];
      const book = {
        id: "book",
        title: "Fixture Book",
        medium: "audiobook",
        durationSeconds: 60,
        gainDb: 0,
        speed: 1.5,
      } as const;
      const next = { ...book, id: "next" };
      const last = { ...book, id: "last" };
      yield* player.prepare({
        items: [book, next, last],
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
        start.status === "paused" && start.item?.id === book.id && start.positionSeconds === 35,
        "prepare-at-logical-book-position",
      );
      yield* player.play;
      yield* check((yield* player.snapshot).status === "playing", "play-prepared-item");
      yield* player.pause;
      yield* check((yield* player.snapshot).status === "paused", "pause-playing-item");
      yield* player.seek(42);
      yield* check((yield* player.snapshot).positionSeconds === 42, "seek-across-book-files");
      yield* player.play;
      yield* player.skipTo(1);
      yield* check(
        (yield* player.snapshot).item?.id === next.id && requests.includes(next.id),
        "skip-loads-next-item",
      );
      yield* fixture.finishItem;
      yield* check((yield* player.snapshot).item?.id === last.id, "player-owns-item-joins");
      yield* fixture.finishItem;
      yield* check((yield* player.snapshot).status === "ended", "report-end-of-list");
      yield* fixture.press({ type: "play" });
      const remote = yield* Stream.runHead(
        Stream.filter(changed, (event) => event.type === "remote"),
      );
      yield* check(
        Option.isSome(remote) && remote.value.command.type === "play",
        "report-remote-play",
      );

      yield* player.prepare({
        items: [book, next],
        start: { index: 0, positionSeconds: 0 },
        resolve: (item) =>
          item.id === book.id
            ? Effect.succeed(fixture.media(item.id))
            : Effect.fail(new PlayerFailure({ reason: "connection" })),
      });
      yield* player.play;
      yield* fixture.finishItem;
      yield* check((yield* player.snapshot).status === "failed", "stop-after-failed-join");
      const errors = yield* player.observe;
      const retry = yield* Effect.result(player.play);
      yield* check(
        Result.isFailure(retry) && retry.failure.reason === "connection",
        "return-typed-player-failure",
      );
      yield* player.pause;
      // Acquiring a new subscription is valid after an error.
      yield* fixture.press({ type: "pause" });
      const afterFailure = yield* Stream.runHead(
        Stream.filter(errors, (event) => event.type === "remote"),
      );
      yield* check(Option.isSome(afterFailure), "events-continue-after-failure");
    }),
  );
}

export function checkMusicSource(input: {
  readonly source: MusicSourceService;
  readonly signIn: Parameters<MusicSourceService["signIn"]>;
}) {
  const { source, signIn } = input;
  return Effect.gen(function* () {
    yield* source.checkReachability;
    const session = yield* source.signIn(...signIn);
    yield* check((yield* source.signInState) === "signed-in", "music-sign-in");
    const { tracks } = yield* source.readLibrary;
    const track = tracks[0];
    if (!track) return yield* new ContractViolation({ check: "music-fixture-has-track" });
    const media = yield* source.resolveTrack(track.id, []);
    yield* check(media.files.length === 1, "resolve-track-file");
    yield* source.saveQueue({
      trackIds: [track.id],
      index: 0,
      positionSeconds: 12,
      device: "contract-check",
    });
    const queue = yield* source.readQueue;
    yield* check(
      queue?.trackIds[0] === track.id &&
        queue.positionSeconds === 12 &&
        queue.device === "contract-check",
      "read-written-queue",
    );
    yield* source.setFavourite({ kind: "track", id: track.id }, true);
    yield* check(
      (yield* source.readFavourites).some(({ kind, id }) => kind === "track" && id === track.id),
      "read-written-favourite",
    );
    yield* source.disconnect;
    const read = yield* Effect.result(source.readQueue);
    yield* check(
      Result.isFailure(read) && read.failure.reason === "sign-in-required",
      "music-disconnect-requires-sign-in",
    );
    yield* source.restore(signIn[0], session);
    yield* check((yield* source.readQueue)?.positionSeconds === 12, "restore-music-session");
  });
}

export function checkBooksAndShowsSource(input: {
  readonly source: BooksAndShowsSourceService;
  readonly signIn: Parameters<BooksAndShowsSourceService["signIn"]>;
}) {
  const { source, signIn } = input;
  return Effect.gen(function* () {
    yield* source.checkReachability;
    const session: SourceSession = yield* source.signIn(...signIn);
    yield* check((yield* source.signInState) === "signed-in", "spoken-sign-in");
    const book = (yield* source.readBooks)[0];
    const show = (yield* source.readShows)[0];
    if (!book || !show)
      return yield* new ContractViolation({ check: "spoken-fixture-has-book-and-show" });
    const episode = (yield* source.readEpisodes(show.id))[0];
    if (!episode) return yield* new ContractViolation({ check: "spoken-fixture-has-episode" });
    const item = { kind: "book", id: book.id } as const;
    const media = yield* source.resolveSpoken(item, []);
    yield* check(media.files.length > 1, "resolve-all-parts-of-fixture-book");
    yield* source.saveProgress(item, { positionSeconds: 35, finished: false, dismissed: false });
    yield* check(
      (yield* source.readProgress(item))?.positionSeconds === 35,
      "read-written-book-progress",
    );
    yield* check(
      (yield* source.readProgress({ kind: "episode", id: episode.id })) === undefined,
      "keep-progress-per-item",
    );
    yield* source.saveBookmark(book.id, { positionSeconds: 35, title: "Fixture Bookmark" });
    yield* check(
      (yield* source.readBookmarks(book.id))[0]?.positionSeconds === 35,
      "read-written-bookmark",
    );
    yield* source.changeUpNext([{ kind: "add", episodeId: episode.id }]);
    yield* check((yield* source.readUpNext).includes(episode.id), "read-written-up-next");
    yield* source.disconnect;
    const read = yield* Effect.result(source.readProgress(item));
    yield* check(
      Result.isFailure(read) && read.failure.reason === "sign-in-required",
      "spoken-disconnect-requires-sign-in",
    );
    yield* source.restore(signIn[0], session);
    yield* check(
      (yield* source.readProgress(item))?.positionSeconds === 35,
      "restore-spoken-session",
    );
  });
}
