import { expect, it } from "vite-plus/test";

import { archesPath } from "./arches.ts";

it("draws one arch per Chapter, as wide as the Chapter is long", () => {
  expect(archesPath([0, 900, 1800], 3600, 100)).toBe(
    "M0 21A12.5 18 0 0 1 25 21A12.5 18 0 0 1 50 21A25 18 0 0 1 100 21",
  );
  // An opening before the first Chapter, and one that starts where the file has already ended.
  expect(archesPath([1800, 4000], 3600, 100)).toBe("M0 21A25 18 0 0 1 50 21A25 18 0 0 1 100 21");
  expect(archesPath([], 3600, 100)).toBe("M0 21A50 18 0 0 1 100 21");
});
