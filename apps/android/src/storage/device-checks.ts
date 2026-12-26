import { checkStorage } from "@soundfold/core";
import * as Effect from "effect/Effect";
import { deleteDatabaseAsync } from "expo-sqlite";

import { openDeviceStorage } from "./device-storage.ts";

const FILE = "checks.db";
const remove = Effect.promise(() => deleteDatabaseAsync(FILE).catch(() => {}));

/** What the device's own storage must do, which is what every version of Storage must do. */
export const deviceChecks = {
  "device storage": remove.pipe(
    Effect.andThen(checkStorage(openDeviceStorage(FILE))),
    Effect.ensuring(remove),
  ),
};
