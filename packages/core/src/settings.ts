import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import { createStore } from "zustand/vanilla";
import { logOperation } from "./observability.ts";
import { defaultSkips, type Medium, mediums } from "./player.ts";
import type { ReplayGain } from "./replay-gain.ts";
import { StorageFailure, type StorageChange, type StorageService } from "./storage.ts";
import { openStoredData } from "./stored-data.ts";

export interface Settings {
  readonly theme: "device" | "light" | "dark";
  readonly reduceMotion: "device" | "always";
  /** What the Library tab opens on: the Medium that was browsed last. */
  readonly libraryMedium: Medium;
  /** From 0 to 1. Only browsers and Windows have one, because a phone has buttons for it. */
  readonly volume: number;
  readonly replayGain: ReplayGain;
  /** For each Book that hasn't been given a speed of its own. */
  readonly bookSpeed: number;
  readonly bookBackSeconds: number;
  readonly bookForwardSeconds: number;
  /** For each Show that hasn't been given a speed of its own. */
  readonly showSpeed: number;
  readonly showBackSeconds: number;
  readonly showForwardSeconds: number;
  /** Whether resuming a Book or an Episode goes back a little. docs/listening.md#resuming */
  readonly goBackOnResume: boolean;
  /** Without it, Downloads wait for a network that costs nothing extra. Only phones have Downloads. */
  readonly downloadsOverCellular: boolean;
  /** How much space Downloads may use, in billions of bytes, as Android counts them too. */
  readonly downloadsLimitGigabytes: number;
  /**
   * What the listener calls this device, for their other devices. Empty while they haven't named it, and
   * then the app knows a name. docs/listening.md#the-shared-queue
   */
  readonly deviceName: string;
  /** Those of a server's libraries that this device leaves out of its lists, by their keys. */
  readonly hiddenLibraries: ReadonlyArray<string>;
}

/** The longest name for a device, in characters. */
export const MOST_DEVICE_NAME = 60;

/** What this device is called. The app gives the usual name for it, such as its model. */
export const deviceNameOf = ({ deviceName }: Pick<Settings, "deviceName">, usual: string) =>
  deviceName || usual;
/** The setting for what the listener typed. Without a name of its own, it has the usual one again. */
export function namedAs(typed: string, usual: string): Pick<Settings, "deviceName"> {
  const name = typed.trim();
  return { deviceName: name === usual ? "" : name };
}

/** The speeds to choose from: 0.5 to 3, in steps of 0.1. docs/listening.md#settings */
export const speedChoices: ReadonlyArray<number> = Array.from(
  { length: 26 },
  (_, step) => (step + 5) / 10,
);
/** The skip lengths to choose from, in seconds. */
export const skipChoices: ReadonlyArray<number> = [5, 10, 15, 30, 45, 60];

export const GIGABYTE = 1_000_000_000;
/** The limits to choose from, in gigabytes. */
export const downloadsLimitChoices: ReadonlyArray<number> = [1, 2, 5, 10, 20, 50, 100, 200, 500];
const USUAL_DOWNLOADS_LIMIT = 10;

const themes: ReadonlyArray<Settings["theme"]> = ["device", "light", "dark"];
const motions: ReadonlyArray<Settings["reduceMotion"]> = ["device", "always"];
const replayGains: ReadonlyArray<ReplayGain> = ["automatic", "album", "track", "off"];

const HiddenLibraries = Schema.fromJsonString(Schema.Array(Schema.String));
const none: ReadonlyArray<string> = [];

const record = (key: keyof Settings) => ({ area: "settings", key }) as const;

/**
 * What the listener has set. It needs nothing but Storage, so that the first screen can follow it, and
 * works without that too: a setting then lasts until the app closes.
 */
export const makeSettings = Effect.gen(function* () {
  const store = createStore(
    (): Settings & {
      /** Whether what is set now will still be set after a restart. */
      readonly saved: boolean;
    } => ({
      theme: "device",
      reduceMotion: "device",
      libraryMedium: "music",
      volume: 1,
      replayGain: "automatic",
      bookSpeed: 1,
      bookBackSeconds: defaultSkips.backSeconds,
      bookForwardSeconds: defaultSkips.forwardSeconds,
      showSpeed: 1,
      showBackSeconds: defaultSkips.backSeconds,
      showForwardSeconds: defaultSkips.forwardSeconds,
      goBackOnResume: true,
      downloadsOverCellular: false,
      downloadsLimitGigabytes: USUAL_DOWNLOADS_LIMIT,
      deviceName: "",
      hiddenLibraries: none,
      saved: true,
    }),
  );
  const lock = yield* Semaphore.make(1);
  let storage: StorageService | undefined;
  /** What couldn't be saved yet. */
  let unsaved: Partial<Settings> = {};

  const save = Effect.suspend(() => {
    if (!storage) return Effect.fail(new StorageFailure({ reason: "unavailable" }));
    const saving = unsaved;
    unsaved = {};
    return storage
      .write(
        Object.entries(saving).map(([key, value]): StorageChange => ({
          area: "settings",
          key,
          value: typeof value === "object" ? JSON.stringify(value) : String(value),
        })),
      )
      .pipe(
        // One made in the meantime is newer.
        Effect.tapError(() => Effect.sync(() => (unsaved = { ...saving, ...unsaved }))),
      );
  });

  return {
    state: { getState: store.getState, subscribe: store.subscribe },
    /** Reads what was saved. Changes are saved there from now on. It can be opened again. */
    open: Effect.gen(function* () {
      // An old change that couldn't be saved gives way to what is stored, which may be newer.
      unsaved = {};
      const opened = yield* openStoredData();
      // A value that this version doesn't know counts as not set, and stays stored.
      const theme = yield* opened.read(record("theme"));
      const motion = yield* opened.read(record("reduceMotion"));
      const medium = yield* opened.read(record("libraryMedium"));
      const volume = Number((yield* opened.read(record("volume"))) ?? 1);
      const replayGain = yield* opened.read(record("replayGain"));
      const readChoice = (key: keyof Settings, choices: ReadonlyArray<number>, otherwise: number) =>
        Effect.map(opened.read(record(key)), (stored) =>
          choices.includes(Number(stored)) ? Number(stored) : otherwise,
        );
      const { backSeconds, forwardSeconds } = defaultSkips;
      const bookSpeed = yield* readChoice("bookSpeed", speedChoices, 1);
      const bookBackSeconds = yield* readChoice("bookBackSeconds", skipChoices, backSeconds);
      const bookForwardSeconds = yield* readChoice(
        "bookForwardSeconds",
        skipChoices,
        forwardSeconds,
      );
      const showSpeed = yield* readChoice("showSpeed", speedChoices, 1);
      const showBackSeconds = yield* readChoice("showBackSeconds", skipChoices, backSeconds);
      const showForwardSeconds = yield* readChoice(
        "showForwardSeconds",
        skipChoices,
        forwardSeconds,
      );
      const goBack = yield* opened.read(record("goBackOnResume"));
      const overCellular = yield* opened.read(record("downloadsOverCellular"));
      const downloadsLimitGigabytes = yield* readChoice(
        "downloadsLimitGigabytes",
        downloadsLimitChoices,
        USUAL_DOWNLOADS_LIMIT,
      );
      const deviceName = yield* opened.read(record("deviceName"));
      const hidden = yield* opened.read(record("hiddenLibraries"));
      storage = opened;
      store.setState({
        theme: themes.find((known) => known === theme) ?? "device",
        reduceMotion: motions.find((known) => known === motion) ?? "device",
        libraryMedium: mediums.find((known) => known === medium) ?? "music",
        volume: volume >= 0 && volume <= 1 ? volume : 1,
        replayGain: replayGains.find((known) => known === replayGain) ?? "automatic",
        bookSpeed,
        bookBackSeconds,
        bookForwardSeconds,
        showSpeed,
        showBackSeconds,
        showForwardSeconds,
        goBackOnResume: goBack !== "false",
        downloadsOverCellular: overCellular === "true",
        downloadsLimitGigabytes,
        deviceName: deviceName ?? "",
        hiddenLibraries: Option.getOrElse(
          Schema.decodeUnknownOption(HiddenLibraries)(hidden),
          () => none,
        ),
        saved: true,
        // Made while this was reading. They are about to be saved.
        ...unsaved,
      });
    }).pipe(
      (open) => logOperation("command.settings.open", lock.withPermit(open)),
      Effect.catch(() => Effect.sync(() => store.setState({ saved: false }))),
    ),
    /** Takes effect at once, even if it then can't be saved. */
    change: (change: Partial<Settings>) =>
      logOperation(
        "command.settings.change",
        Effect.suspend(() => {
          store.setState(change);
          unsaved = { ...unsaved, ...change };
          return lock.withPermit(save);
        }).pipe(
          Effect.tap(() => Effect.sync(() => store.setState({ saved: true }))),
          Effect.tapError(() => Effect.sync(() => store.setState({ saved: false }))),
        ),
      ),
  };
});
