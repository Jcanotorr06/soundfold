import { t } from "@lingui/core/macro";
import {
  audioReplyFailure,
  type DownloadedFile,
  type DownloadEvent,
  DownloadFailure,
  type DownloaderService,
  type PlayerFailure,
} from "@soundfold/core";
import * as Effect from "effect/Effect";
import * as PubSub from "effect/PubSub";
import * as Redacted from "effect/Redacted";
import * as Stream from "effect/Stream";
import { Directory, File, Paths } from "expo-file-system";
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

/**
 * Whole files and what belongs to unfinished ones. Our Kotlin names them, with the key first, in
 * `DownloadFiles` in Transfers.kt.
 */
const FILE = /^(.+)\.(audio|part|version)$/u;

function findFiles(android: ReturnType<typeof downloadsModule>): ReadonlyArray<DownloadedFile> {
  const found = new Map<string, DownloadedFile>();
  for (const file of new File(android.address("any")).parentDirectory.list()) {
    const [, encoded, kind] = FILE.exec(file.name) ?? [];
    if (encoded === undefined || file instanceof Directory) continue;
    const key = decodeURIComponent(encoded);
    if (kind === "audio" && file.size > 0)
      found.set(key, { key, url: Redacted.make(android.address(key)) });
    else if (!found.has(key)) found.set(key, { key });
  }
  return Array.from(found.values());
}

/** How much of a file is on the phone, whole or not. */
function bytesOf(android: ReturnType<typeof downloadsModule>, key: string) {
  const whole = android.address(key);
  const found = [whole, whole.replace(/audio$/u, "part")]
    .map((address) => new File(address))
    .find((file) => file.exists);
  return found?.size ?? 0;
}

/**
 * When Android reports low storage: with less than 5% of it free, or 500 MiB where that is less.
 * https://android.googlesource.com/platform/frameworks/base/+/refs/heads/main/core/java/android/os/storage/StorageManager.java
 */
const lowBytes = (total: number) => Math.min(total * 0.05, 500 * 1024 * 1024);

/** The module's exceptions can hold an address, so they aren't passed on. */
const unavailable = () => new DownloadFailure({ reason: "unavailable" });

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
      Effect.callback<Redacted.Redacted, DownloadFailure>((resume) => {
        const attempt = (attempts += 1);
        const moving = android.transfer(
          attempt,
          key,
          Redacted.value(file.url),
          file.headers ? Redacted.value(file.headers) : {},
        );
        const end = async () => {
          const failure = failureOf(await moving);
          if (failure) return Effect.fail(failure);
          const address = android.address(key);
          if (new File(address).size > 0) return Effect.succeed(Redacted.make(address));
          // A server that fails to convert can end its reply without a single byte.
          await android.remove(key);
          return Effect.fail(unavailable());
        };
        void end().then(resume, () => resume(Effect.fail(unavailable())));
        // Waits for it, so that the next attempt finds the file closed.
        return Effect.promise(async () => {
          android.cancel(attempt);
          await moving;
        });
      }),
    files: Effect.try({ try: () => findFiles(android), catch: unavailable }),
    bytesOf: (key) => Effect.try({ try: () => bytesOf(android, key), catch: unavailable }),
    remove: (key) => Effect.tryPromise({ try: () => android.remove(key), catch: unavailable }),
    spaceUsedBytes: Effect.tryPromise({ try: () => android.spaceUsed(), catch: unavailable }),
    spaceLeftBytes: Effect.try({
      try: () => Paths.availableDiskSpace - lowBytes(Paths.totalDiskSpace),
      catch: unavailable,
    }),
    // Our Kotlin looks at the network first, and then refuses an empty address. It asks nobody.
    hasAllowedNetwork: Effect.tryPromise({
      try: () => android.transfer((attempts += 1), "network", "", {}),
      catch: unavailable,
    }).pipe(
      Effect.map(({ result }) => result !== "no-allowed-network"),
      // The transfer itself then finds out.
      Effect.orElseSucceed(() => true),
    ),
    observe: Effect.map(PubSub.subscribe(events), Stream.fromSubscription),
  } satisfies DownloaderService;
});
