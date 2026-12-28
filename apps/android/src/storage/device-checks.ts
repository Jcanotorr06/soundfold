import { checkCovers, checkSecureStorage, checkStorage } from "@soundfold/core";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import { deleteDatabaseAsync } from "expo-sqlite";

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

/** What the device's own storage must do, which is what every version of Storage must do. */
export const deviceChecks = {
  "device secure storage": removeCredentials.pipe(
    Effect.andThen(checkSecureStorage(testCredentials)),
    Effect.ensuring(Effect.ignore(removeCredentials)),
  ),
  // From the Audiobookshelf fixture, which serves a picture without signing in.
  "device covers": Effect.suspend(() =>
    checkCovers(openDeviceCovers("covers")({ address: "checks", username: String(Date.now()) }), {
      picture: Redacted.make("http://localhost:14378/favicon.ico"),
      notAPicture: Redacted.make("http://localhost:14378/status"),
    }),
  ),
  "device storage": remove.pipe(
    Effect.andThen(checkStorage(openDeviceStorage(FILE))),
    Effect.ensuring(remove),
  ),
};
