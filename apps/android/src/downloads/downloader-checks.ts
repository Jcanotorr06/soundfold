import { checkDownloader, type PlaybackFile } from "@soundfold/core";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";

import { deviceFetch } from "../sources/device-fetch.ts";
import { makeAndroidDownloader } from "./android-downloader.ts";

const BYTES = 1_000_000;
/** tools/download-server.ts */
const SERVER = "http://localhost:14380";

const removeAll = Effect.scoped(
  Effect.flatMap(makeAndroidDownloader, (downloader) =>
    Effect.forEach(["fixture", "lost", "missing"], downloader.remove),
  ),
);

/** What every Downloader must do, with files from a server on the computer. */
export const checkAndroidDownloader = Effect.gen(function* () {
  const run = String(Date.now());
  const file = (path: string): PlaybackFile => ({
    url: Redacted.make(`${SERVER}/${path}?bytes=${String(BYTES)}`),
    durationSeconds: 30,
  });
  yield* checkDownloader(yield* makeAndroidDownloader, {
    file: file("file/fixture"),
    lostPartway: file(`lost-partway/${run}`),
    missing: file("missing"),
    bytes: BYTES,
    beginnings: Effect.promise(async () => {
      const reply = await deviceFetch(`${SERVER}/beginnings/${run}`, {});
      return (await reply.text()).split(",").map(Number);
    }),
  });
}).pipe(Effect.scoped, (checks) =>
  Effect.andThen(removeAll, Effect.ensuring(checks, Effect.ignore(removeAll))),
);
