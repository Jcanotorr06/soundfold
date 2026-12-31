import { Directory, Paths } from "expo-file-system";
// oxlint-disable-next-line no-restricted-imports -- The one place that adds the header.
import { fetch } from "expo/fetch";

type Options = Omit<NonNullable<Parameters<typeof fetch>[1]>, "headers"> & {
  readonly headers?: Readonly<Record<string, string>>;
};

/**
 * Asks a server, and keeps nothing of the reply on the device. Android would keep it with its whole
 * address, which holds a credential for a cover. Expo ignores the `cache` option, so it takes this header.
 */
export const deviceFetch = (address: string, { headers, ...options }: Options) =>
  fetch(address, { ...options, headers: { ...headers, "Cache-Control": "no-store" } });

/** Removes the replies that Android kept for builds without that header. */
export function removeKeptReplies() {
  const replies = new Directory(Paths.cache, "http-cache");
  if (replies.exists) replies.delete();
}
