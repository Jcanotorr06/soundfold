import { expect, type Page, test } from "@playwright/test";

import { expectNoAxeViolations } from "./axe.ts";
import { enlargeText } from "./enlarge-text.ts";
import { pressTimes } from "./keyboard.ts";
import { type AudioServer, madeUpFlac, startAudioServer } from "./made-up-audio.ts";
import { routeAudiobookshelf, signInForBooks } from "./made-up-books.ts";
import { holdBackLibrary } from "./made-up-library.ts";
import { openShell, routeNavidrome, signInForShell } from "./signed-in-shell.ts";

test.describe.configure({ mode: "parallel" });

const main = (page: Page) => page.getByRole("main");
const box = (page: Page) => page.getByRole("searchbox", { name: "What do you want to hear?" });
const results = (page: Page) => main(page).getByRole("listitem");
const heading = (page: Page, name: string) => page.getByRole("heading", { level: 1, name });

/** Opens Search with a library of each Medium, with focus in the search box. */
async function openSearch(page: Page) {
  await routeAudiobookshelf(page);
  await openShell(page, "/settings");
  await page.getByRole("button", { name: /(?:Connect|again to) Audiobookshelf$/u }).click();
  await signInForBooks(page);
  await expect(page.getByText("Audiobookshelf · fixture")).toBeVisible();
  await page.keyboard.press("Control+k");
  await expect(box(page)).toBeFocused();
}

test("only the keyboard finds a Track, and plays it with the rest of its album", async ({
  browserName,
  page,
}) => {
  test.skip(browserName === "webkit" && process.platform === "win32", "This WebKit has no FLAC.");
  const songs = ["Slipway", "Undertow", "Ebb"].map((title, index) => ({
    id: `${title}.flac`,
    title,
    artist: "Made Up",
    albumId: "album",
    coverArt: "cover",
    duration: 40,
    track: index + 1,
  }));
  const files = Object.fromEntries(songs.map(({ id }) => [id, madeUpFlac(440, 40)]));
  const albums = [{ id: "album", name: "Cold Harbour", artist: "Made Up", coverArt: "cover" }];
  const server: AudioServer = await startAudioServer(files, { albums, songs });
  await page.goto("/");
  await signInForShell(page, server.address);

  await page.keyboard.press("Control+k");
  await expect(box(page)).toBeFocused();
  // Two letters changed places.
  await page.keyboard.type("undretow");
  await expect(results(page)).toHaveText([/^Undertow.*Track · Made Up$/u]);
  await expect(page.getByRole("status").getByText("1 result")).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(results(page).getByRole("button", { name: /^Undertow/u })).toBeFocused();
  await page.keyboard.press("Enter");

  const bar = page.getByRole("region", { name: "Player" });
  await expect(bar.getByText("Undertow")).toBeVisible();
  await expect(bar.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
  await expect.poll(() => server.requests[0]).toBe("Undertow.flac");
  await page.getByRole("button", { name: "Queue", exact: true }).press("Enter");
  const queue = page.getByRole("complementary", { name: "Queue" });
  await expect(queue.getByRole("listitem")).toHaveText([/Slipway/u, /Undertow/u, /Ebb/u]);
  await server.close();
});

test("one list has every Medium, and the filters narrow it to one", async ({ page }) => {
  await openSearch(page);
  await page.keyboard.type("NUNEZ");
  const everything = [
    /^Ana Núñez.*Author · 2 Books$/u,
    // Then what is hers, the latest played first.
    /^The Signal.*Show · Ana Núñez$/u,
    /^First Light.*Book · Ana Núñez$/u,
    /^Night Tide.*Book · Ana Núñez, Ben Ode$/u,
  ];
  await expect(results(page)).toHaveText(everything);
  await expect(page.getByRole("status").getByText("4 results")).toBeVisible();
  await expectNoAxeViolations(page);

  await page.keyboard.press("Tab");
  await expect(page.getByRole("tab", { name: "All" })).toBeFocused();
  await pressTimes(page, "ArrowRight", 3);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("tab", { name: "Shows" })).toHaveAttribute("aria-selected", "true");
  await expect(results(page)).toHaveText([/^The Signal/u]);
  await page.getByRole("tab", { name: "Music" }).click();
  await expect(page.getByRole("status").getByText("Nothing found")).toBeVisible();
  await page.getByRole("tab", { name: "All" }).click();
  await expect(results(page)).toHaveText(everything);

  await page.setViewportSize({ width: 390, height: 844 });
  await expectNoAxeViolations(page);
  await enlargeText(page);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBe(0);
});

test("a result opens its page, and going back finds the same results", async ({ page }) => {
  await openSearch(page);
  await page.keyboard.type("day 5");
  await expect(results(page).first()).toHaveText(/^Day 5.*Episode · Every Day$/u);
  await results(page)
    .getByRole("link", { name: /^Day 5 /u })
    .press("Enter");
  await expect(heading(page, "Day 5")).toBeFocused();
  await page.goBack();
  await expect(box(page)).toHaveValue("day 5");
  await expect(results(page).first()).toHaveText(/^Day 5/u);
  await expect(heading(page, "Search")).toBeFocused();

  // The last words are selected, so the next ones take their place.
  await page.keyboard.press("Control+k");
  await page.keyboard.type("morning");
  await expect(results(page)).toHaveText([/^Morning.*Playlist · 4 Tracks$/u]);
  await results(page).getByRole("link").press("Enter");
  await expect(heading(page, "Morning")).toBeFocused();
});

test("while the library loads, search covers what has arrived and says so", async ({ page }) => {
  await routeNavidrome(page);
  const letGo = await holdBackLibrary(page);
  await page.goto("/");
  await signInForShell(page);
  await page.keyboard.press("Control+k");
  await expect(box(page)).toBeFocused();
  // One of the albums that Home asks for first.
  await page.keyboard.type("album 60");
  await expect(results(page).first()).toHaveText(/^Album 60.*Album · Made Up$/u);
  await expect(page.getByText("Your library is still loading.")).toBeVisible();
  await box(page).fill("album 05");
  await expect(page.getByRole("status").getByText("Nothing found yet")).toBeVisible();
  letGo();
  await expect(results(page)).toHaveCount(3);
  await expect(page.getByText("Your library is still loading.")).toHaveCount(0);
});
