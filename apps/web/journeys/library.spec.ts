import { expect, type Locator, type Page, test } from "@playwright/test";

import { expectNoAxeViolations } from "./axe.ts";
import { NO_COLOR } from "./base-colors.ts";
import { enlargeText } from "./enlarge-text.ts";
import { pressTimes } from "./keyboard.ts";
import { routeAudiobookshelf, signInForBooks } from "./made-up-books.ts";
import { answerAsNavidrome, holdBackLibrary } from "./made-up-library.ts";
import { openShell, routeNavidrome, signInForShell } from "./signed-in-shell.ts";

const albums = (page: Page) => page.getByRole("list").getByRole("link", { name: /^Album \d/ });
const album = (page: Page, number: string) => albums(page).filter({ hasText: `Album ${number}` });
const sortBy = (page: Page) => page.getByRole("combobox", { name: "Sort by" });
const loading = (page: Page) => page.getByRole("progressbar", { name: "Loading your library" });
const heading = (page: Page, name: string) => page.getByRole("heading", { level: 1, name });
/**
 * The fonts of ours that have loaded and cover this letter. A browser loads one only once some text needs
 * it, but this doesn't say which text that was.
 */
const loadedFontsCovering = (page: Page, letter: string) =>
  page.evaluate(
    (code) => {
      const covers = ({ unicodeRange }: FontFace) =>
        unicodeRange.split(",").some((range) => {
          const [first = 0, last = first] = range
            .replace(/\s*U\+/iu, "")
            .split("-")
            .map((end) => Number.parseInt(end, 16));
          return first <= code && code <= last;
        });
      return [...document.fonts]
        .filter((font) => font.status === "loaded" && covers(font))
        .map(({ family }) => family.replaceAll(/["']/gu, ""));
    },
    letter.codePointAt(0) ?? 0,
  );
const tooWide = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test("the library loads behind a thin line, and is there at once the next time", async ({
  page,
}) => {
  await routeNavidrome(page);
  let letGo = await holdBackLibrary(page);
  await page.goto("/");
  await signInForShell(page);
  await page.getByRole("link", { name: "Library" }).click();
  await expect(loading(page)).toBeVisible();
  // Only what Home asked for first.
  await expect(albums(page)).toHaveCount(20);
  await expect(albums(page).first()).toContainText("Album 41");
  letGo();
  await expect(albums(page).first()).toContainText("Album 01");
  await expect(loading(page)).toHaveCount(0);

  await page.reload();
  letGo = await holdBackLibrary(page);
  await signInForShell(page);
  await expect(albums(page).first()).toContainText("Album 01");
  await expect(loading(page)).toHaveCount(0);
  letGo();
});

test("albums sort by name, by year and by recently added", async ({ page }) => {
  await openShell(page, "/library");
  await expect(albums(page).first()).toContainText("Album 01");
  await sortBy(page).selectOption("Recently added");
  await expect(albums(page).first()).toContainText("Album 60");
  await expect(page).toHaveURL("/library?sort=recently-added");
  await sortBy(page).selectOption("Year");
  await expect(albums(page).first()).toContainText("Album 01");
  await sortBy(page).selectOption("Name");
  await expect(page).toHaveURL("/library");
});

test("an album opens from the keyboard, and Back returns to its place", async ({ page }) => {
  await openShell(page, "/library");
  await sortBy(page).selectOption("Recently added");
  await expect(albums(page).first()).toContainText("Album 60");
  // Only what is near the window is drawn.
  await expect(album(page, "01")).toHaveCount(0);
  await expect(page.getByRole("listitem").first()).toHaveAttribute("aria-setsize", "60");
  await page.keyboard.press("End");
  const link = album(page, "01");
  await expect(link).toBeInViewport();
  // Focusing a partly visible link can scroll it before Enter navigates.
  await link.focus();
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  await expect(link).toBeInViewport({ ratio: 1 });
  const top = await link.evaluate((tile) => tile.getBoundingClientRect().top);
  await page.keyboard.press("Enter");

  await expect(heading(page, "Album 01")).toBeFocused();
  await expect(page).toHaveTitle("Album 01 · Soundfold");
  await expect(page.getByText("2020 · 2 Tracks · 3 min")).toBeVisible();
  const tracks = page.getByRole("list").getByRole("listitem").filter({ hasText: "Track" });
  await expect(tracks).toHaveText([/1Track 1 of Album 01.*1 minute 5 seconds/, /A Guest/]);
  await expect(page.getByRole("navigation").locator("[aria-current]")).toHaveText("Library");

  await page.goBack();
  await expect(link).toBeInViewport();
  await expect(sortBy(page)).toHaveValue("recently-added");
  // Firefox can round the restored scroll position to a whole CSS pixel.
  await expect
    .poll(
      async () => {
        const box = await link.boundingBox();
        return box === null ? Infinity : Math.abs(box.y - top);
      },
      { message: "the album is within one CSS pixel of its previous position" },
    )
    .toBeLessThanOrEqual(1);
});

test("the pages read well in light and dark, and at 200% text", async ({ page }) => {
  await openShell(page, "/library");
  await expect(album(page, "02")).toBeVisible();
  for (const colorScheme of ["light", "dark"] as const) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- Each check needs its own colors.
    await page.emulateMedia({ colorScheme });
    // oxlint-disable-next-line eslint/no-await-in-loop -- As above.
    await expectNoAxeViolations(page);
  }
  await page.setViewportSize({ width: 320, height: 640 });
  await enlargeText(page);
  expect(await tooWide(page)).toBe(0);
  await album(page, "01").click();
  await expect(heading(page, "Album 01")).toBeVisible();
  // The page takes the color of its own cover.
  await expect(page.locator("[data-slot=fade]")).not.toHaveCSS("--fade", NO_COLOR);
  expect(await tooWide(page)).toBe(0);
  for (const colorScheme of ["dark", "light"] as const) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- Each check needs its own colors.
    await page.emulateMedia({ colorScheme });
    // oxlint-disable-next-line eslint/no-await-in-loop -- As above.
    await expectNoAxeViolations(page);
  }
});

test("titles in Greek, Cyrillic and accented letters are in the app's own font", async ({
  page,
}) => {
  await routeNavidrome(page);
  const madeUp = ["Ωδή στη θάλασσα", "Жаркое лето", "Příběh řeky"].map((name, index) => ({
    id: `album-${index}`,
    name,
    artist: "Made Up",
    created: "2020-01-01T00:00:00Z",
  }));
  const songs = madeUp.map(({ id, name, artist }) => ({
    id: `${id}-1`,
    title: name,
    artist,
    albumId: id,
    duration: 65,
    track: 1,
  }));
  await page.route("**/rest/search3**", (route) =>
    answerAsNavidrome(route, { albums: madeUp, songs }),
  );
  await page.goto("/");
  await signInForShell(page);
  await page.getByRole("link", { name: "Library" }).click();
  await expect(page.getByRole("link", { name: "Příběh řeky" })).toBeVisible();
  for (const letter of ["Ω", "Ж", "ř"]) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- The fonts load together, and one page answers.
    await expect.poll(() => loadedFontsCovering(page, letter)).toEqual(["Commissioner Variable"]);
  }
  await page.getByRole("link", { name: "Příběh řeky" }).click();
  await expect(heading(page, "Příběh řeky")).toBeVisible();
  // Headings keep the wide font.
  await expect.poll(() => loadedFontsCovering(page, "ř")).toContain("Mona Sans Variable");
});

test("an album that isn't there leads back to the library", async ({ page }) => {
  await openShell(page, "/library");
  await expect(album(page, "01")).toBeVisible();
  await page.goto("/library/albums/nowhere");
  await signInForShell(page);
  await expect(page.getByText("This album isn't in your library.")).toBeVisible();
  await page.getByRole("link", { name: "Go to Library" }).click();
  await expect(heading(page, "Library")).toBeFocused();
});
test("the Library, Favourites and player show the same hearts", async ({ page }) => {
  await routeNavidrome(page);
  const starred = {
    song: new Set<string>(["album-02-2"]),
    album: new Set<string>(),
    artist: new Set<string>(),
  };
  await page.route(/\/rest\/(getStarred2|star|unstar)$/u, async (route) => {
    const request = route.request();
    const endpoint = new URL(request.url()).pathname.split("/").at(-1);
    const params = new URLSearchParams(request.postData() ?? "");
    for (const [kind, name] of [
      ["song", "id"],
      ["album", "albumId"],
      ["artist", "artistId"],
    ] as const) {
      const id = params.get(name);
      if (id === null) continue;
      if (endpoint === "star") starred[kind].add(id);
      else starred[kind].delete(id);
    }
    await route.fulfill({
      headers: { "access-control-allow-origin": "*" },
      json: {
        "subsonic-response": {
          status: "ok",
          type: "navidrome",
          serverVersion: "0.66.0",
          ...(endpoint === "getStarred2" && {
            starred2: {
              song: Array.from(starred.song, (id) => ({ id })),
              album: Array.from(starred.album, (id) => ({ id })),
              artist: Array.from(starred.artist, (id) => ({ id })),
            },
          }),
        },
      },
    });
  });

  await page.goto("/");
  await signInForShell(page);
  await page.getByRole("link", { name: "Library", exact: true }).click();
  await album(page, "01").click();
  const heart = (title: string) =>
    page.getByRole("button", { name: `Favourite: ${title}`, exact: true });
  await heart("Album 01").click();
  await expect(heart("Album 01")).toHaveAttribute("aria-pressed", "true");
  await heart("Track 1 of Album 01").click();
  await page.getByRole("button", { name: "More for Album 01" }).click();
  await page.getByRole("menuitem", { name: "Go to artist" }).click();
  await expect(heading(page, "Made Up")).toBeVisible();
  await heart("Made Up").click();
  await page.getByRole("link", { name: "Library", exact: true }).click();
  await page.getByRole("tab", { name: "Favourites" }).click();
  await expect(heart("Track 1 of Album 01")).toHaveAttribute("aria-pressed", "true");
  await expect(heart("Track 2 of Album 02")).toHaveAttribute("aria-pressed", "true");
  const lists = page.getByRole("tablist", { name: "Favourites" });
  await lists.getByRole("tab", { name: "Artists" }).click();
  await expect(page.getByRole("listitem").getByRole("link")).toHaveText([/^Made Up/u]);
  await expect(heart("Made Up")).toHaveAttribute("aria-pressed", "true");
  await lists.getByRole("tab", { name: "Albums" }).click();
  await expect(album(page, "01")).toBeVisible();
  await expect(page).toHaveURL("/library?view=favourites&list=albums");
  await expectNoAxeViolations(page);
  await lists.getByRole("tab", { name: "Tracks" }).press("Enter");
  await expectNoAxeViolations(page);
  await page.getByRole("button", { name: "More for Track 1 of Album 01" }).click();
  await page.getByRole("menuitem", { name: "Go to album" }).click();
  await expect(heading(page, "Album 01")).toBeVisible();
  await page.goBack();
  await page.getByRole("button", { name: /^Track 2 of Album 02/u }).click();
  await page.getByRole("link", { name: "Open the player" }).click();
  await expect(heart("Track 2 of Album 02")).toHaveAttribute("aria-pressed", "true");
  await heart("Track 2 of Album 02").click();
  await expect(heart("Track 2 of Album 02")).toHaveAttribute("aria-pressed", "false");
});

/** How far a tab is from the edge of the window. Its focus outline takes 4 pixels. */
const roomFor = (chosen: Locator) =>
  chosen.evaluate((one) => {
    const { left, right } = one.getBoundingClientRect();
    return Math.min(left, document.documentElement.clientWidth - right);
  });

test("a row of tabs stays on one line, and scrolls until the chosen one is in view", async ({
  page,
}) => {
  await routeAudiobookshelf(page);
  await openShell(page, "/settings");
  await page.getByRole("button", { name: /(?:Connect|again to) Audiobookshelf$/u }).click();
  await signInForBooks(page);
  await expect(page.getByText("Audiobookshelf · fixture")).toBeVisible();
  await page.getByRole("link", { name: "Library" }).click();
  await page.setViewportSize({ width: 320, height: 640 });
  await enlargeText(page);

  const row = (name: string) => page.getByRole("tablist", { name });
  const tab = (list: string, name: string) => row(list).getByRole("tab", { name });
  /** All on one line, in a row that a cut-off tab leaves at the edges of the window. */
  async function expectOneLine(name: string) {
    const tops = await row(name)
      .getByRole("tab")
      .evaluateAll((tabs) => tabs.map((one) => one.getBoundingClientRect().top));
    expect(new Set(tops).size, name).toBe(1);
    expect(await row(name).boundingBox(), name).toMatchObject({ x: 0, width: 320 });
    expect(await tooWide(page), name).toBe(0);
  }

  await tab("Medium", "Music").click();
  await expectOneLine("Medium");
  await expectOneLine("View");
  await tab("View", "Albums").focus();
  await pressTimes(page, "ArrowRight", 5);
  const favourites = tab("View", "Favourites");
  await expect(favourites).toBeFocused();
  await expect.poll(() => roomFor(favourites)).toBeGreaterThanOrEqual(4);
  await page.keyboard.press("Enter");
  await expectOneLine("Favourites");
  await tab("Favourites", "Artists").click();
  await expect.poll(() => roomFor(tab("Favourites", "Artists"))).toBeGreaterThanOrEqual(4);

  await page.getByRole("link", { name: "Search" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Search" })).toBeVisible();
  await expectOneLine("Medium");
  await tab("Medium", "Shows").click();
  await expect.poll(() => roomFor(tab("Medium", "Shows"))).toBeGreaterThanOrEqual(4);

  // The rows are drawn again, with the tabs that were chosen.
  await page.goBack();
  for (const [list, name] of [
    ["Medium", "Music"],
    ["View", "Favourites"],
    ["Favourites", "Artists"],
  ] as const) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- They are on the same page.
    await expect(tab(list, name)).toHaveAttribute("aria-selected", "true");
    // oxlint-disable-next-line eslint/no-await-in-loop -- As above.
    await expect.poll(() => roomFor(tab(list, name)), list).toBeGreaterThanOrEqual(4);
  }
  await page.goForward();
  await expect(tab("Medium", "Shows")).toHaveAttribute("aria-selected", "true");
  await expect.poll(() => roomFor(tab("Medium", "Shows"))).toBeGreaterThanOrEqual(4);
});
