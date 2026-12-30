import {
  type AudioCapabilities,
  type RunningMusicLibrary,
  type PlayerEvent,
  PlayerFailure,
  type PlayerService,
  type RemoteCommand,
  logOperation,
} from "@soundfold/core";
import * as Effect from "effect/Effect";
import * as FiberSet from "effect/FiberSet";
import * as PubSub from "effect/PubSub";
import * as Result from "effect/Result";
import * as Stream from "effect/Stream";
import { onOnlineChanged } from "react-native-audio-browser";

import { startAndroidEngine } from "./android-engine.ts";

// The native player also observes device connectivity for its own reconnection.
export { getOnline as isDeviceOnline } from "react-native-audio-browser";
export const observeDeviceNetwork = (changed: (online: boolean) => void) =>
  onOnlineChanged.addListener(changed);

/**
 * What Soundfold plays as it is. A Source converts anything else. Every phone has these decoders:
 * https://developer.android.com/media/platform/supported-formats
 */
const androidCapabilities: AudioCapabilities = [
  { contentType: "audio/flac", codec: "flac" },
  { contentType: "audio/mpeg", codec: "mp3" },
  { contentType: "audio/mp4", codec: "aac" },
  { contentType: "audio/ogg", codec: "opus" },
  { contentType: "audio/ogg", codec: "vorbis" },
  { contentType: "audio/wav", codec: "pcm" },
];

/** Runs a command. Anything it throws but a PlayerFailure is a mistake of our own. */
const command = (work: () => Promise<void> | void) =>
  Effect.promise(async () => {
    try {
      await work();
      return undefined;
    } catch (error) {
      if (error instanceof PlayerFailure) return error;
      throw error;
    }
  }).pipe(Effect.flatMap((error) => (error ? Effect.fail(error) : Effect.void)));

/** Plays music, Books and Episodes on Android. Start it once, because Android has one player. */
export const makeAndroidPlayer = Effect.fnUntraced(function* (
  car: Parameters<typeof startAndroidEngine>[3],
  favourites?: RunningMusicLibrary["favourites"],
  refreshEdits?: Effect.Effect<void>,
) {
  const events = yield* PubSub.unbounded<PlayerEvent>();
  yield* Effect.addFinalizer(() => PubSub.shutdown(events));
  const run = yield* FiberSet.makeRuntimePromise();
  const send = (event: PlayerEvent) => void PubSub.publishUnsafe(events, event);
  /**
   * The press that made Android start the app comes before anyone can observe, so it waits here. Missing
   * once someone does.
   */
  let early: Array<RemoteCommand> | undefined = [];
  function press(remote: RemoteCommand) {
    if (early) early.push(remote);
    else send({ type: "remote", command: remote });
  }
  // A native tap already changed its heart. Restore the core's value if saving failed.
  const saveFavourite = (id: string, value: boolean) => {
    if (favourites)
      void run(
        favourites
          .set({ kind: "track", id }, value)
          .pipe(Effect.andThen(Effect.sync(() => syncFavourites()))),
      );
  };
  const engine = yield* Effect.acquireRelease(
    Effect.promise(() =>
      startAndroidEngine(
        send,
        press,
        (request) =>
          void run(
            Effect.exit(
              logOperation(
                "server.audio",
                command(() => request),
              ),
            ),
          ),
        car,
        favourites ? saveFavourite : undefined,
      ),
    ),
    ({ close }) => Effect.sync(close),
  );

  function syncFavourites() {
    engine.syncFavourites(favourites?.state.getState()?.trackIds);
  }
  if (favourites) {
    syncFavourites();
    yield* Effect.acquireRelease(
      Effect.sync(() => favourites.state.subscribe(syncFavourites)),
      (unsubscribe) => Effect.sync(unsubscribe),
    );
  }
  if (refreshEdits) {
    yield* Effect.acquireRelease(
      Effect.sync(() =>
        onOnlineChanged.addListener((online) => {
          if (online) void run(refreshEdits);
        }),
      ),
      (unsubscribe) => Effect.sync(unsubscribe),
    );
  }

  const player: PlayerService = {
    capabilities: androidCapabilities,
    prepare: (plan) =>
      command(() =>
        engine.prepare({
          ...plan,
          resolve: async (item, signal) => {
            // The engine gives up a mistake of our own like any failure, so it is noted here.
            const media = Effect.tapDefect(plan.resolve(item), () =>
              Effect.logError("player.resolve"),
            );
            const result = await run(Effect.result(media), { signal });
            if (Result.isFailure(result)) throw result.failure;
            return result.success;
          },
        }),
      ),
    changeList: (items, index) => command(() => engine.changeList(items, index)),
    setRepeat: (repeat) => command(() => engine.setRepeat(repeat)),
    play: command(engine.play),
    pause: command(engine.pause),
    seek: (positionSeconds) => command(() => engine.seek(positionSeconds)),
    skipTo: (index) => command(() => engine.skipTo(index)),
    setSpeed: (speed) => command(() => engine.setSpeed(speed)),
    setVolume: (volume) => command(() => engine.setVolume(volume)),
    snapshot: Effect.sync(engine.snapshot),
    observe: Effect.map(PubSub.subscribe(events), (subscription) => {
      const waiting = early ?? [];
      early = undefined;
      waiting.forEach(press);
      return Stream.fromSubscription(subscription);
    }),
  };
  /** Does what a headset button does, for the checks. */
  return { player, press };
});
