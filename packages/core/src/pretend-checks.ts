import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import {
  checkBooksAndShowsSource,
  checkCovers,
  checkDownloader,
  checkMultiFileBook,
  checkMusicSource,
  checkPlayer,
  checkSecureStorage,
  checkStorage,
  type ContractViolation,
  type PlayerCheckFixture,
} from "./contract-checks.ts";
import { makePretendCovers, type CoverUnavailable } from "./covers.ts";
import { Downloader, makePretendDownloader, type DownloadFailure } from "./downloader.ts";
import type { PlayerFailure } from "./player.ts";
import { makePretendPlayer } from "./pretend-player.ts";
import { makePretendServer } from "./pretend-server.ts";
import { makePretendSecureStorage, makePretendStorage } from "./pretend-storage.ts";
import type { SourceFailure } from "./sources.ts";
import { SecureStorage, type SecureStorageFailure, type StorageFailure } from "./storage.ts";

type CheckFailure =
  | ContractViolation
  | CoverUnavailable
  | DownloadFailure
  | PlayerFailure
  | SourceFailure
  | SecureStorageFailure
  | StorageFailure;

export const checkPretendPlayer = (pressButton?: PlayerCheckFixture["press"]) =>
  Effect.scoped(
    Effect.gen(function* () {
      const { player, advance, press } = yield* makePretendPlayer;
      const file = { url: Redacted.make("fixture://audio"), durationSeconds: 30 };
      yield* checkPlayer(player, {
        media: () => ({ files: [{ ...file, durationSeconds: 60 }] }),
        finishItem: Effect.flatMap(player.snapshot, ({ item, positionSeconds }) =>
          advance(item ? (item.durationSeconds - positionSeconds) / item.speed : 0),
        ),
        press: pressButton ?? press,
      });
      yield* checkMultiFileBook(player, { files: [file, file] });
    }),
  );

export const pretendChecks: Record<string, Effect.Effect<void, CheckFailure>> = {
  player: checkPretendPlayer(),
  music: Effect.flatMap(makePretendServer, (server) =>
    checkMusicSource({
      source: server.music(),
      signIn: ["fixture://music", { kind: "api-key", key: Redacted.make("fixture-key") }],
    }),
  ),
  booksAndShows: Effect.flatMap(makePretendServer, (server) =>
    checkBooksAndShowsSource({
      source: server.booksAndShows(),
      changeLibrary: server.signalLibraryChange,
      signIn: [
        "fixture://spoken",
        {
          kind: "password",
          username: "fixture",
          password: Redacted.make("fixture-password"),
        },
      ],
    }),
  ),
  storage: Effect.flatMap(makePretendStorage, (storage) => checkStorage(Effect.succeed(storage))),
  secureStorage: SecureStorage.use(checkSecureStorage).pipe(
    Effect.provideServiceEffect(SecureStorage, makePretendSecureStorage),
  ),
  covers: Effect.flatMap(makePretendCovers, (covers) =>
    checkCovers(Effect.succeed(covers), {
      picture: Redacted.make("fixture://cover.png"),
      notAPicture: Redacted.make("fixture://error.txt"),
    }),
  ),
  downloader: Downloader.use((service) => checkDownloader(service, 128)).pipe(
    Effect.provideServiceEffect(Downloader, makePretendDownloader(128, 128)),
  ),
};
