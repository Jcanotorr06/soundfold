import type { StoreApi } from "zustand/vanilla";
import type { makeKeptItems } from "./kept-items.ts";
import type { Settings } from "./settings.ts";
import { sortByName } from "./sorting.ts";
import type { LibraryName } from "./sources.ts";
import type { SourceKind } from "./storage.ts";

/** One of the libraries that a server divides a Medium into, and whether this device shows it. */
export type ServerLibrary = {
  readonly id: string;
  readonly title: string;
  /** What the setting knows it by. */
  readonly key: string;
  readonly isHidden: boolean;
};

export type FollowedSettings = Pick<
  StoreApi<Pick<Settings, "hiddenLibraries">>,
  "getState" | "subscribe"
>;

const none: ReadonlyArray<ServerLibrary> = [];

/** The setting after one library was hidden or shown again. */
export const withLibraryHidden = (
  hiddenLibraries: Settings["hiddenLibraries"],
  { key }: Pick<ServerLibrary, "key">,
  isHidden: boolean,
): Pick<Settings, "hiddenLibraries"> => ({
  hiddenLibraries: [...hiddenLibraries.filter((one) => one !== key), ...(isHidden ? [key] : [])],
});

/**
 * Which of a server's libraries of one Medium this device leaves out of its lists. When it would leave
 * out all of them, it shows them all, because the ones it did show can be gone from the server.
 */
export function makeServerLibraries(
  source: SourceKind,
  kept: Pick<ReturnType<typeof makeKeptItems<LibraryName>>, "all">,
  settings: FollowedSettings | undefined,
) {
  let address = "";
  let last = settings?.getState().hiddenLibraries;
  let known: ReadonlyArray<ServerLibrary> | undefined;
  let hidden: ReadonlySet<string> | undefined;

  function all() {
    if (known) return known;
    const set = settings?.getState().hiddenLibraries ?? [];
    const libraries = sortByName(kept.all()).map(({ id, title }) => ({
      id,
      title,
      key: JSON.stringify([source, address, id]),
    }));
    const isAll = libraries.every(({ key }) => set.includes(key));
    known =
      libraries.length === 0
        ? none
        : libraries.map(({ id, title, key }) => ({
            id,
            title,
            key,
            isHidden: !isAll && set.includes(key),
          }));
    return known;
  }

  function forget() {
    known = undefined;
    hidden = undefined;
  }
  return {
    all,
    isHidden: ({ libraryId }: Pick<LibraryName, "libraryId">) => {
      hidden ??= new Set(all().flatMap(({ id, isHidden }) => (isHidden ? [id] : [])));
      return libraryId !== undefined && hidden.has(libraryId);
    },
    /** Call this when the copy changes. */
    forget,
    /** Call this when another server's copy is opened. */
    open(next: string) {
      address = next;
      forget();
    },
    /** Calls back when the listener hides or shows a library. Gives a way to stop. */
    subscribe: (changed: () => void) =>
      settings?.subscribe(({ hiddenLibraries }) => {
        if (hiddenLibraries === last) return;
        last = hiddenLibraries;
        forget();
        changed();
      }) ?? (() => {}),
  };
}
