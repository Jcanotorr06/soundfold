import { expect, type Page, test } from "@playwright/test";

import { routeAudiobookshelf, signInForBooks } from "../journeys/made-up-books.ts";
import { answerAsNavidrome } from "../journeys/made-up-library.ts";
import { routeNavidrome, signInForShell } from "../journeys/signed-in-shell.ts";

// Measures how a very large library loads, sorts, scrolls and is searched. It makes up its own.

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

/** Says how long the browser needed between two frames, while something goes on. */
async function reportFrames(page: Page, name: string, meanwhile: () => Promise<void>) {
  const frames = await page.evaluateHandle(() => {
    const gaps: Array<number> = [];
    let before = performance.now();
    let isOver = false;
    requestAnimationFrame(function next(now) {
      gaps.push(now - before);
      before = now;
      if (!isOver) requestAnimationFrame(next);
    });
    return {
      end: () => {
        isOver = true;
        return gaps.slice(2);
      },
    };
  });
  await meanwhile();
  const gaps = await frames.evaluate(({ end }) => end());
  const sorted = gaps.toSorted((one, other) => one - other);
  const at = (share: number) => (sorted[Math.floor(sorted.length * share)] ?? 0).toFixed(1);
  const late = gaps.filter((gap) => gap > 25).length;
  report(
    `${name}: ${gaps.length} frames, ${late} came late. Half came within ${at(0.5)} ms, 99% within ${at(0.99)} ms, and the slowest took ${at(0.9999)} ms`,
  );
}

const reportScroll = (page: Page, name: string, pixelsAFrame: number) =>
  reportFrames(page, name, () =>
    page.evaluate(
      ({ step, length }) =>
        new Promise<void>((resolve) => {
          const start = performance.now();
          requestAnimationFrame(function next(now) {
            scrollBy(0, step);
            if (now - start < length) requestAnimationFrame(next);
            else resolve();
          });
        }),
      { step: pixelsAFrame, length: SCROLL },
    ),
  );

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

test("Search over 50,000 Tracks, 2,000 Books and 600 Episodes", async ({ page }) => {
  test.setTimeout(120_000);
  await routeAudiobookshelf(
    page,
    Array.from({ length: 2000 }, (_, index) => ({
      id: `book-${index}`,
      libraryId: "main",
      title: `Volume ${index}`,
      authors: [`Author ${index % 300}`],
    })),
  );
  await routeNavidrome(page);
  await page.route("**/rest/search3**", (route) => answerAsNavidrome(route, { albums, songs }));
  await page.goto("/");
  await signInForShell(page);
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("button", { name: /Audiobookshelf$/u }).click();
  await signInForBooks(page);
  await expect(page.getByText("Audiobookshelf · fixture")).toBeVisible();
  await page.keyboard.press("Control+k");
  await expect(page.getByRole("progressbar", { name: "Loading your library" })).toHaveCount(0, {
    timeout: 90_000,
  });
  /** Looks at every frame, because other checks look too seldom to time it. */
  const untilFirstIs = (start: string) =>
    page
      .waitForFunction(
        (expected) => document.querySelector("main li")?.textContent.startsWith(expected),
        start,
      )
      .then(() => undefined);
  await reportFrames(page, "Type 10 letters a second", async () => {
    await reportTime("Results for the first letter", async () => {
      await page.keyboard.type("t");
      await untilFirstIs("");
    });
    await page.keyboard.type("rack 4999", { delay: 100 });
    await reportTime("Results for one more letter", async () => {
      await page.keyboard.type("8");
      await untilFirstIs("Track 49998");
    });
  });
});
