import { expect, it, vi } from "vite-plus/test";

import type { CoverPixels } from "./cover-light.ts";
import { lightReader, unlit } from "./light-reader.ts";
import { madeUpCover } from "./made-up-covers.ts";

const red = { id: "red", address: "https://covers.test/red?salt=1" };
const reader = () => vi.fn(async (_address: string): Promise<CoverPixels> => madeUpCover("red"));

it("reads and blurs a cover once, even when its address changes", async () => {
  const read = reader();
  const lightOf = lightReader(read);
  const first = await lightOf(red);
  expect(first.light.backdrop).toMatch(/^data:image\/png;base64,/u);
  expect(await lightOf({ ...red, address: "https://covers.test/red?salt=2" })).toBe(first);
  expect(read).toHaveBeenCalledTimes(1);
});

it("gives the base palette for a cover it can't read, and tries again next time", async () => {
  const read = reader().mockRejectedValueOnce(new Error("The server is out of reach."));
  const lightOf = lightReader(read);
  expect(await lightOf(red)).toBe(unlit);
  expect((await lightOf(red)).light.backdrop).toBeDefined();
});

it("doesn't hide a fault of its own", async () => {
  const broken = { width: 2, height: 2 } as CoverPixels;
  await expect(lightReader(async () => broken)(red)).rejects.toThrow(TypeError);
});

it("forgets the cover that was shown longest ago", async () => {
  const read = reader();
  const lightOf = lightReader(read, 2);
  const show = (...ids: ReadonlyArray<string>) =>
    Promise.all(ids.map((id) => lightOf({ id, address: id })));
  await show("a", "b", "a", "c");
  read.mockClear();
  await show("a", "c");
  expect(read).not.toHaveBeenCalled();
  await show("b");
  expect(read).toHaveBeenCalledTimes(1);
});
