import { expect, it, vi } from "vite-plus/test";

import type { CoverPixels } from "./cover-light.ts";
import { litScreens, unlit } from "./lit-screens.ts";
import { madeUpCover } from "./made-up-covers.ts";

const red = { id: "red", address: "https://covers.test/red?salt=1" };
const reader = () => vi.fn(async (_address: string): Promise<CoverPixels> => madeUpCover("red"));

it("reads and blurs a cover once, even when its address changes", async () => {
  const read = reader();
  const litBy = litScreens(read);
  const first = await litBy(red);
  expect(first.light.backdrop).toMatch(/^data:image\/png;base64,/u);
  expect(await litBy({ ...red, address: "https://covers.test/red?salt=2" })).toBe(first);
  expect(read).toHaveBeenCalledTimes(1);
});

it("gives the base palette for a cover it can't read, and tries again next time", async () => {
  const read = reader().mockRejectedValueOnce(new Error("The server is out of reach."));
  const litBy = litScreens(read);
  expect(await litBy(red)).toBe(unlit);
  expect((await litBy(red)).light.backdrop).toBeDefined();
});

it("doesn't hide a fault of its own", async () => {
  const broken = { width: 2, height: 2 } as CoverPixels;
  await expect(litScreens(async () => broken)(red)).rejects.toThrow(TypeError);
});

it("forgets the cover that was shown longest ago", async () => {
  const read = reader();
  const litBy = litScreens(read, 2);
  const show = (...ids: ReadonlyArray<string>) =>
    Promise.all(ids.map((id) => litBy({ id, address: id })));
  await show("a", "b", "a", "c");
  read.mockClear();
  await show("a", "c");
  expect(read).not.toHaveBeenCalled();
  await show("b");
  expect(read).toHaveBeenCalledTimes(1);
});
