import { expect, type Page, test } from "@playwright/test";

import { answerAsNavidrome } from "../journeys/made-up-library.ts";
import { routeNavidrome, signInForShell } from "../journeys/signed-in-shell.ts";

// Measures how a very large library loads, sorts and scrolls. It makes up its own.

const ALBUMS = 4000;
const TRACKS = 50_000;
/** How long each kind of scrolling lasts, in milliseconds. */
const SCROLL = 5000;

const albums = Array.from({ length: ALBUMS }, (_, index) => ({
  id: `album-${index}`,
  name: `Album ${(index * 7919) % ALBUMS}`,
  artist: `Artist ${index % 500}`,
  artists: [{ id: `artist-${index % 500}` }],
  created: new Date(Date.UTC(2020, 0, 1) + index * 3_600_000).toISOString(),
}));
const songs = Array.from({ length: TRACKS }, (_, index) => {
  const { id, artist, artists, created } = albums[index % ALBUMS] ?? {};
  return {
    id: `track-${index}`,
    title: `Track ${(index * 7919) % TRACKS}`,
    artist,
    artists,
    albumId: id,
    created,
    duration: 60 + (index % 300),
    track: 1 + Math.floor(index / ALBUMS),
  };
});

const report = (description: string) => {
  test.info().annotations.push({ type: "result", description });
};

/** Scrolls for a while, and says how long the browser needed between two frames. */
async function reportScroll(page: Page, name: string, pixelsAFrame: number) {
  const gaps = await page.evaluate(
    ({ step, length }) =>
      new Promise<Array<number>>((resolve) => {
        const between: Array<number> = [];
        const start = performance.now();
        let before = start;
        requestAnimationFrame(function next(now) {
          between.push(now - before);
          before = now;
          scrollBy(0, step);
          if (now - start < length) requestAnimationFrame(next);
          else resolve(between.slice(2));
        });
      }),
    { step: pixelsAFrame, length: SCROLL },
  );
  const sorted = gaps.toSorted((one, other) => one - other);
  const at = (share: number) => (sorted[Math.floor(sorted.length * share)] ?? 0).toFixed(1);
  const late = gaps.filter((gap) => gap > 25).length;
  report(
    `${name}: ${gaps.length} frames, ${late} came late. Half came within ${at(0.5)} ms, 99% within ${at(0.99)} ms, and the slowest took ${at(0.9999)} ms`,
  );
}

async function reportTime(name: string, action: () => Promise<void>) {
  const start = performance.now();
  await action();
  report(`${name}: ${Math.round(performance.now() - start)} ms`);
}

test("A table of 50,000 Tracks", async ({ page }) => {
  test.setTimeout(120_000);
  await routeNavidrome(page);
  await page.route("**/rest/search3**", (route) => answerAsNavidrome(route, { albums, songs }));
  await page.goto("/");
  await signInForShell(page);
  await page.getByRole("link", { name: "Library" }).click();
  await page.getByRole("tab", { name: "Tracks" }).click();
  await reportTime("From signing in until all of it is there", () =>
    expect(page.getByRole("progressbar", { name: "Loading your library" })).toHaveCount(0, {
      timeout: 90_000,
    }),
  );
  const table = page.getByRole("grid", { name: "Tracks" });
  await expect(table).toHaveAttribute("aria-rowcount", String(TRACKS + 1));
  const first = table.locator("tbody").getByRole("row").first();
  await reportTime("Sort by album, for the first time", async () => {
    await table.getByRole("button", { name: "Album" }).click();
    await expect(first).toContainText("Album 0");
  });
  await reportTime("Sort by title, backwards", async () => {
    await table.getByRole("button", { name: "Title" }).click();
    await table.getByRole("button", { name: "Title" }).click();
    await expect(first).toContainText("Track 49999");
  });
  await reportScroll(page, "Scroll slowly", 20);
  await reportScroll(page, "Scroll fast", 400);
  await reportScroll(page, "Scroll by several windows a frame", 4000);
});
