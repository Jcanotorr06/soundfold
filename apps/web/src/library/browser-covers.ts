import { CoverUnavailable, type OpenCovers } from "@soundfold/core";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";

/** At about 50 KB each, this leaves the browser room for the library itself. */
const MOST = 3000;

const attempt = <A>(work: (signal: AbortSignal) => Promise<A>) =>
  Effect.tryPromise({ try: work, catch: () => new CoverUnavailable() });

const keyOf = (coverId: string) => `/covers/${encodeURIComponent(coverId)}`;

/** Drops what other accounts left, and the covers that were added longest ago. */
async function openCache(library: string, account: string) {
  const name = `${library} ${account}`;
  const names = await caches.keys();
  const others = names.filter((other) => other.startsWith(`${library} `) && other !== name);
  await Promise.all(others.map((other) => caches.delete(other)));
  const cache = await caches.open(name);
  const kept = await cache.keys();
  const extra = kept.slice(0, Math.max(0, kept.length - MOST));
  await Promise.all(extra.map((request) => cache.delete(request)));
  return cache;
}

/**
 * Keeps covers in the browser. A page gets each one as an address of its own, which holds no sign-in
 * and whose colors can be read. Without a cache, as over plain HTTP, covers last until the page closes.
 * Each library keeps its own, because opening one account's covers drops those of any other.
 */
export const openBrowserCovers = (library: "covers" | "book-covers"): OpenCovers =>
  Effect.fnUntraced(function* ({ address, username }) {
    const cache = yield* attempt(() => openCache(library, `${username} ${address}`)).pipe(
      Effect.orElseSucceed(() => undefined),
    );
    const shown = new Set<string>();
    function show(image: Blob) {
      const local = URL.createObjectURL(image);
      shown.add(local);
      return local;
    }
    function release(local: string) {
      URL.revokeObjectURL(local);
      shown.delete(local);
    }
    yield* Effect.addFinalizer(() => Effect.sync(() => shown.forEach(release)));

    return {
      find: (coverId) =>
        attempt(async () => {
          const kept = await cache?.match(keyOf(coverId));
          return kept && show(await kept.blob());
        }),
      keep: (coverId, remote) =>
        attempt(async (signal) => {
          const reply = await fetch(Redacted.value(remote), {
            signal,
            credentials: "omit",
            cache: "no-store",
            redirect: "error",
            referrerPolicy: "no-referrer",
          });
          const type = reply.headers.get("content-type") ?? "";
          // Navidrome also answers "200 OK" when something went wrong.
          if (!reply.ok || !type.startsWith("image/")) throw new Error("Not a cover.");
          const image = await reply.blob();
          // A full disk doesn't stop the cover from being shown.
          await cache
            ?.put(keyOf(coverId), new Response(image, { headers: { "content-type": type } }))
            .catch(() => {});
          return show(image);
        }),
      release,
    };
  });
