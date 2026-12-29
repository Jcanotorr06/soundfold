import { expect, it } from "vite-plus/test";

import { swellsPath } from "./swells.ts";

it("draws swells that join, fill the line and stay inside its box", () => {
  const path = swellsPath(200);
  const swells = path.split("C").map((part) => part.replace("M", "").split(" ").map(Number));
  expect(swells).toHaveLength(5);
  expect(swells.map((points) => points.at(-2))).toEqual([0, 36, 94, 142, 200]);
  const [low] = swells.map((points) => points.at(-1));
  expect(swells.every((points) => points.at(-1) === low)).toBe(true);
  for (const [, bend = Number.NaN] of swells.slice(1)) {
    const top = (low ?? Number.NaN) * 0.25 + bend * 0.75;
    expect(top).toBeGreaterThan(2);
    expect(top).toBeLessThan(10);
  }
});
