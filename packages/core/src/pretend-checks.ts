import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import {
  checkBooksAndShowsSource,
  checkCovers,
  checkDownloader,
  checkMusicSource,
  checkPlayer,
  checkSecureStorage,
  checkSpokenAudio,
  checkStorage,
  type ContractViolation,
  type PlayerCheckFixture,
} from "./contract-checks.ts";
import { makePretendCovers, type CoverUnavailable } from "./covers.ts";
import { Downloader, type DownloadFailure } from "./downloader.ts";
import type { PlayerFailure } from "./player.ts";
import { makePretendDownloader } from "./pretend-downloader.ts";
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
      const file = { url: Redacted.make("fixture://audio"), durationSeconds: 60 };
      const fixture: PlayerCheckFixture = {
        media: () => ({ files: [file] }),
        finishItem: Effect.flatMap(player.snapshot, ({ item, positionSeconds, speed }) =>
          advance(item ? (item.durationSeconds - positionSeconds) / speed : 0),
        ),
        press: pressButton ?? press,
      };
      yield* checkPlayer(player, fixture);
      // Playing takes no time here, so something has to move it on.
      yield* Effect.forkScoped(Effect.forever(Effect.andThen(Effect.yieldNow, advance(0.5))));
      yield* checkSpokenAudio(player, fixture);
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
  downloader: Effect.scoped(
    Effect.flatMap(makePretendDownloader(128, 256), ({ downloader, fixture }) =>
      Downloader.use((service) => checkDownloader(service, fixture)).pipe(
        Effect.provideService(Downloader, downloader),
      ),
    ),
  ),
};
