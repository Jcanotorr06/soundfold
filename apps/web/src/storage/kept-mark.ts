import { attemptLocal } from "./attempt-local.ts";

/**
 * Says that the database has held Places or unsent edits. It is kept in localStorage, which the listener
 * clears together with the database, so that only a database that was lost by itself leaves it behind.
 */
export function openKeptMark(database: string) {
  const key = `${database}/only-here`;
  let isSet = false;
  return {
    set() {
      if (isSet) return;
      isSet = true;
      attemptLocal(() => localStorage.setItem(key, "1"));
    },
    /** Whether it was there. It isn't any more. */
    take() {
      const wasThere = attemptLocal(() => localStorage.getItem(key)) != null;
      if (wasThere) attemptLocal(() => localStorage.removeItem(key));
      return wasThere;
    },
  };
}
