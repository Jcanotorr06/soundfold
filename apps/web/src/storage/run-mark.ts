import type { RunMark } from "@soundfold/core";
import * as Effect from "effect/Effect";

import { attemptLocal } from "./attempt-local.ts";

const KEY = "soundfold/in-use";

/**
 * Says that this tab is in use. It is kept in localStorage, because a browser that closes a page still
 * finishes a change to that, but not to a database.
 */
export function openRunMark(
  /** The mark is then of the tab that had the app until now, which may not have removed it yet. */
  tookOver: boolean,
): RunMark {
  // So that a tab that was taken over doesn't remove the mark of the next one.
  const mine = attemptLocal(() => crypto.randomUUID()) ?? "";
  return {
    wasLeft: Effect.sync(() => {
      const isLeft = attemptLocal(() => localStorage.getItem(KEY)) != null;
      // It is told once, and then this tab may remove it.
      if (isLeft) attemptLocal(() => localStorage.setItem(KEY, mine));
      return isLeft && !tookOver;
    }),
    set: (inUse) =>
      Effect.sync(() =>
        attemptLocal(() => {
          if (inUse) localStorage.setItem(KEY, mine);
          else if (localStorage.getItem(KEY) === mine) localStorage.removeItem(KEY);
        }),
      ),
  };
}
