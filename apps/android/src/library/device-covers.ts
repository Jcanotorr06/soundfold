import { CoverUnavailable, type OpenCovers } from "@soundfold/core";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import { Directory, File, Paths } from "expo-file-system";
import { fetch } from "expo/fetch";

const attempt = <A>(work: (signal: AbortSignal) => A | Promise<A>) =>
  Effect.tryPromise({ try: async (signal) => work(signal), catch: () => new CoverUnavailable() });

/** A name that is safe in a file's address, and never the same for two texts. */
const nameOf = (text: string) =>
  text.replace(/[^\w-]/gu, (letter) => `~${letter.codePointAt(0)?.toString(16) ?? ""}~`);

/** Drops what other accounts left. */
function openFolder(library: string, name: string) {
  const covers = new Directory(Paths.cache, library);
  const folder = new Directory(covers, name);
  folder.create({ intermediates: true, idempotent: true });
  for (const other of covers.list()) if (other.name !== name) other.delete();
  return folder;
}

/**
 * Keeps covers as files in Android's cache, which it empties by itself when space runs out. Each library
 * keeps its own, because opening one account's covers drops those of any other.
 */
export const openDeviceCovers =
  (library: "covers" | "book-covers"): OpenCovers =>
  ({ address, username }) =>
    Effect.sync(() => {
      const account = nameOf(`${username} ${address}`);
      let folder: Directory | undefined;
      let writes = 0;
      const fileOf = (coverId: string) =>
        new File((folder ??= openFolder(library, account)), nameOf(coverId));

      return {
        find: (coverId) =>
          attempt(() => {
            const file = fileOf(coverId);
            return file.exists ? file.uri : undefined;
          }),
        keep: (coverId, remote) =>
          attempt(async (signal) => {
            const reply = await fetch(Redacted.value(remote), { signal, credentials: "omit" });
            // Navidrome also answers "200 OK" when something went wrong.
            if (!reply.ok || !reply.headers.get("content-type")?.startsWith("image/"))
              throw new Error("Not a cover.");
            const file = fileOf(coverId);
            // If the app closes halfway, only the file with the temporary name is damaged.
            const partial = new File(file.parentDirectory, `${(writes += 1)}.part`);
            await partial.write(await reply.bytes());
            await partial.move(file, { overwrite: true });
            return file.uri;
          }),
      };
    });
