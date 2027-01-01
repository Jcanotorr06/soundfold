import { checkCovers, checkSecureStorage, checkStorage, ContractViolation } from "@soundfold/core";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import { File } from "expo-file-system";
import { defaultDatabaseDirectory, deleteDatabaseAsync } from "expo-sqlite";

import { openDeviceCovers } from "../library/device-covers.ts";
import { makeDeviceCredentials } from "./device-credentials.ts";
import { openDeviceStorage } from "./device-storage.ts";

const FILE = "checks.db";
const remove = Effect.promise(() => deleteDatabaseAsync(FILE).catch(() => {}));

const testCredentials = makeDeviceCredentials("interface-checks");
const removeCredentials = Effect.andThen(
  testCredentials.write("music", undefined),
  testCredentials.write("books-and-shows", undefined),
);

/** SQLite itself says that this file is no database, and only lets go of a closed one. */
const beginsDamagedFileAgain = Effect.gen(function* () {
  const setting = { area: "settings", key: "fixture" } as const;
  const place = { area: "places", key: "fixture" } as const;
  let timesLost = 0;
  const open = openDeviceStorage(
    FILE,
    Effect.sync(() => (timesLost += 1)),
  );
  const file = new File(`file://${defaultDatabaseDirectory}`, FILE);
  file.create({ overwrite: true, intermediates: true });
  yield* Effect.promise(() => file.write("x".repeat(10_000)));
  yield* Effect.scoped(
    Effect.flatMap(open, (storage) =>
      storage.write([
        { ...setting, value: "dark" },
        { ...place, value: "42" },
      ]),
    ),
  );
  const kept = yield* Effect.scoped(Effect.flatMap(open, (storage) => storage.read(place)));
  if (kept !== "42") return yield* new ContractViolation({ check: "save-in-new-file" });
  if (timesLost !== 1) return yield* new ContractViolation({ check: "tell-lost-once" });
});

/** What the device's own storage must do, which is what every version of Storage must do. */
export const deviceChecks = {
  "device secure storage": removeCredentials.pipe(
    Effect.andThen(checkSecureStorage(testCredentials)),
    Effect.ensuring(Effect.ignore(removeCredentials)),
  ),
  // From the Audiobookshelf fixture, which serves a picture without signing in.
  "device covers": Effect.suspend(() =>
    checkCovers(openDeviceCovers("music")({ address: "checks", username: String(Date.now()) }), {
      picture: Redacted.make("http://localhost:14378/favicon.ico"),
      notAPicture: Redacted.make("http://localhost:14378/status"),
    }),
  ),
  "device storage": remove.pipe(
    Effect.andThen(checkStorage(openDeviceStorage(FILE, Effect.void))),
    Effect.ensuring(remove),
  ),
  "damaged device storage": remove.pipe(
    Effect.andThen(beginsDamagedFileAgain),
    Effect.ensuring(remove),
  ),
};
