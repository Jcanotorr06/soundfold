import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Latch from "effect/Latch";
import { makePretendStorage } from "./pretend-storage.ts";
import { deviceNameOf, makeSettings, namedAs } from "./settings.ts";
import { noStorage, Storage, StorageFailure, type StorageService } from "./storage.ts";

/** Starts the settings as an app does, from what is stored. */
const start = Effect.fnUntraced(function* (storage: StorageService) {
  const settings = yield* makeSettings;
  yield* settings.open.pipe(Effect.provideService(Storage, storage));
  return settings;
});

it.effect("settings are as the listener left them after a restart", () =>
  Effect.gen(function* () {
    const storage = yield* makePretendStorage;
    const first = yield* start(storage);
    expect(first.state.getState()).toEqual({
      theme: "device",
      reduceMotion: "device",
      libraryMedium: "music",
      volume: 1,
      replayGain: "automatic",
      bookSpeed: 1,
      bookBackSeconds: 15,
      bookForwardSeconds: 30,
      showSpeed: 1,
      showBackSeconds: 15,
      showForwardSeconds: 30,
      goBackOnResume: true,
      downloadsOverCellular: false,
      downloadsLimitGigabytes: 10,
      deviceName: "",
      hiddenLibraries: [],
      saved: true,
    });
    yield* first.change({ theme: "dark" });
    yield* first.change({ reduceMotion: "always" });
    yield* first.change({ libraryMedium: "podcast", volume: 0.35, replayGain: "off" });
    yield* first.change({ bookSpeed: 1.3, bookBackSeconds: 5, bookForwardSeconds: 60 });
    yield* first.change({ goBackOnResume: false, deviceName: "Küche" });
    yield* first.change({ hiddenLibraries: ["one", "two"] });
    yield* first.change({ downloadsOverCellular: true, downloadsLimitGigabytes: 50 });

    const second = yield* start(storage);
    expect(second.state.getState()).toEqual({
      theme: "dark",
      reduceMotion: "always",
      libraryMedium: "podcast",
      volume: 0.35,
      replayGain: "off",
      bookSpeed: 1.3,
      bookBackSeconds: 5,
      bookForwardSeconds: 60,
      showSpeed: 1,
      showBackSeconds: 15,
      showForwardSeconds: 30,
      goBackOnResume: false,
      downloadsOverCellular: true,
      downloadsLimitGigabytes: 50,
      deviceName: "Küche",
      hiddenLibraries: ["one", "two"],
      saved: true,
    });
  }),
);

it.effect("a change made while an earlier one is being saved is saved too", () =>
  Effect.gen(function* () {
    const storage = yield* makePretendStorage;
    const disk = yield* Latch.make();
    const settings = yield* start({
      ...storage,
      write: (changes) => Effect.andThen(disk.await, storage.write(changes)),
    });
    const both = yield* Effect.forkChild(
      Effect.all([settings.change({ theme: "dark" }), settings.change({ theme: "light" })], {
        concurrency: "unbounded",
      }),
      { startImmediately: true },
    );
    expect(settings.state.getState().theme).toBe("light");
    yield* disk.open;
    yield* Fiber.join(both);
    expect((yield* start(storage)).state.getState().theme).toBe("light");
  }),
);

it.effect("a setting works without storage, and is saved with the next one that can be", () =>
  Effect.gen(function* () {
    const storage = yield* makePretendStorage;
    let full = true;
    const settings = yield* start({
      ...storage,
      write: (changes) =>
        Effect.suspend(() =>
          full ? Effect.fail(new StorageFailure({ reason: "full" })) : storage.write(changes),
        ),
    });
    expect(yield* Effect.flip(settings.change({ theme: "dark" }))).toMatchObject({
      reason: "full",
    });
    expect(settings.state.getState()).toMatchObject({ theme: "dark", saved: false });

    full = false;
    yield* settings.change({ reduceMotion: "always" });
    expect(settings.state.getState().saved).toBe(true);
    expect((yield* start(storage)).state.getState()).toMatchObject({
      theme: "dark",
      reduceMotion: "always",
    });
  }),
);

it.effect("settings start on their defaults when storage is refused", () =>
  Effect.gen(function* () {
    const settings = yield* start(noStorage);
    expect(settings.state.getState()).toEqual({
      theme: "device",
      reduceMotion: "device",
      libraryMedium: "music",
      volume: 1,
      replayGain: "automatic",
      bookSpeed: 1,
      bookBackSeconds: 15,
      bookForwardSeconds: 30,
      showSpeed: 1,
      showBackSeconds: 15,
      showForwardSeconds: 30,
      goBackOnResume: true,
      downloadsOverCellular: false,
      downloadsLimitGigabytes: 10,
      deviceName: "",
      hiddenLibraries: [],
      saved: false,
    });
    yield* Effect.flip(settings.change({ theme: "dark" }));
    expect(settings.state.getState().theme).toBe("dark");
  }),
);

it.effect("opening again keeps what was saved since, not an old change that couldn't be", () =>
  Effect.gen(function* () {
    const storage = yield* makePretendStorage;
    const first = yield* start(noStorage);
    yield* Effect.flip(first.change({ theme: "dark" }));
    // Another tab takes over, and then the first takes it back.
    const second = yield* start(storage);
    yield* second.change({ theme: "light" });
    yield* first.open.pipe(Effect.provideService(Storage, storage));
    yield* first.change({ reduceMotion: "always" });
    expect((yield* start(storage)).state.getState()).toEqual(first.state.getState());
    expect(first.state.getState().theme).toBe("light");
  }),
);

it.each([
  ["  Küche ", "Küche"],
  ["", "Pixel 9"],
  ["   ", "Pixel 9"],
  ["Pixel 9", "Pixel 9"],
])("a device named %j is called %s", (typed, name) => {
  expect(deviceNameOf(namedAs(typed, "Pixel 9"), "Pixel 9")).toBe(name);
});

it("a device keeps its usual name when that is typed, also if it changes later", () => {
  expect(namedAs("Pixel 9", "Pixel 9")).toEqual({ deviceName: "" });
});
