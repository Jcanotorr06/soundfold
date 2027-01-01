import { t } from "@lingui/core/macro";
import {
  audioReplyFailure,
  type DownloadEvent,
  DownloadFailure,
  type DownloaderService,
  type PlayerFailure,
} from "@soundfold/core";
import * as Effect from "effect/Effect";
import * as PubSub from "effect/PubSub";
import * as Redacted from "effect/Redacted";
import * as Stream from "effect/Stream";
import { AppRegistry, PermissionsAndroid, Platform } from "react-native";

import { downloadsModule, type TransferResult } from "./downloads-module.ts";

// Keeps timers going while the app has no screen. Our Kotlin starts and ends it, so it never ends by itself.
// oxlint-disable-next-line lingui/no-unlocalized-strings -- Our Kotlin knows the task by this name.
AppRegistry.registerHeadlessTask("SoundfoldDownloads", () => () => new Promise(() => {}));

const ANDROID_13 = 33;

/** Ask only at the first Download. Downloads also work without it, but then Android shows no notification. */
export const askToShowDownloads = Effect.promise(async () => {
  if (Number(Platform.Version) < ANDROID_13) return;
  const permission = PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS;
  if (permission) await PermissionsAndroid.request(permission);
});

const replyReasons: Partial<Record<PlayerFailure["reason"], DownloadFailure["reason"]>> = {
  "sign-in-required": "sign-in-required",
  "media-missing": "missing",
  connection: "connection",
};

function failureOf(result: TransferResult): DownloadFailure | undefined {
  if (result.result === "finished") return undefined;
  if (result.result !== "reply") return new DownloadFailure({ reason: result.result });
  const reason = audioReplyFailure(result.status, result.contentType)?.reason;
  return new DownloadFailure({ reason: (reason && replyReasons[reason]) ?? "unavailable" });
}

let attempts = 0;

/** Moves files with our own Kotlin, which goes on while the screen is locked and after the app was closed. */
export const makeAndroidDownloader = Effect.gen(function* () {
  const android = downloadsModule();
  const events = yield* PubSub.unbounded<DownloadEvent>();
  yield* Effect.addFinalizer(() => PubSub.shutdown(events));
  const publish = (event: DownloadEvent) => PubSub.publishUnsafe(events, event);
  let isKept = false;

  yield* Effect.acquireRelease(
    Effect.sync(() => [
      android.addListener("onProgress", ({ key, receivedBytes, totalBytes }) => {
        publish({
          type: "progress",
          key,
          receivedBytes,
          ...(totalBytes !== null && { totalBytes }),
        });
      }),
      android.addListener("onRunning", () => {
        // Android can start the app for its Downloads before anything here asks for it.
        if (isKept) publish({ type: "running" });
      }),
    ]),
    (listeners) =>
      Effect.sync(() => {
        for (const listener of listeners) listener.remove();
      }),
  );

  return {
    keepRunning: (work) =>
      Effect.promise(async () => {
        if (work === undefined) {
          isKept = false;
          await android.stopRunning();
          return;
        }
        const begins = !isKept;
        isKept = true;
        const { total } = work;
        const current = Math.min(work.finished + 1, total);
        const isRunning = await android.keepRunning({
          ...work,
          title: t`Downloading ${current} of ${total}`,
          channelName: t`Downloads`,
        });
        if (begins && isRunning) publish({ type: "running" });
      }),
    transfer: (key, file) =>
      Effect.callback<void, DownloadFailure>((resume) => {
        const attempt = (attempts += 1);
        const moving = android.transfer(
          attempt,
          key,
          Redacted.value(file.url),
          file.headers ? Redacted.value(file.headers) : {},
        );
        void moving.then(
          (result) => {
            const failure = failureOf(result);
            resume(failure ? Effect.fail(failure) : Effect.void);
          },
          (defect: unknown) => resume(Effect.die(defect)),
        );
        // Waits for it, so that the next attempt finds the file closed.
        return Effect.promise(async () => {
          android.cancel(attempt);
          await moving;
        });
      }),
    remove: (key) => Effect.promise(() => android.remove(key)),
    spaceUsedBytes: Effect.promise(() => android.spaceUsed()),
    observe: Effect.map(PubSub.subscribe(events), Stream.fromSubscription),
  } satisfies DownloaderService;
});
