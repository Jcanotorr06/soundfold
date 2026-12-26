import { checkSecureStorage, checkStorage } from "@soundfold/core";
import * as Effect from "effect/Effect";
import { deleteDatabaseAsync } from "expo-sqlite";

import { makeDeviceCredentials } from "./device-credentials.ts";
import { openDeviceStorage } from "./device-storage.ts";

const FILE = "checks.db";
const remove = Effect.promise(() => deleteDatabaseAsync(FILE).catch(() => {}));

const testCredentials = makeDeviceCredentials("interface-checks");
const removeCredentials = Effect.andThen(
  testCredentials.write("music", undefined),
  testCredentials.write("books-and-shows", undefined),
);

/** What the device's own storage must do, which is what every version of Storage must do. */
export const deviceChecks = {
  "device secure storage": removeCredentials.pipe(
    Effect.andThen(checkSecureStorage(testCredentials)),
    Effect.ensuring(Effect.ignore(removeCredentials)),
  ),
  "device storage": remove.pipe(
    Effect.andThen(checkStorage(openDeviceStorage(FILE))),
    Effect.ensuring(remove),
  ),
};
