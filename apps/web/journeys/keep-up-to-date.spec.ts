import { expect, type Locator, type Page, test } from "@playwright/test";

import { expectNoAxeViolations } from "./axe.ts";
import { connectBooks, routeAudiobookshelf } from "./made-up-books.ts";
import { type Library, makeLibrary } from "./made-up-library.ts";
import { openShell, sourceRow } from "./signed-in-shell.ts";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const album = (page: Page, name: string) =>
  page.getByRole("list").getByRole("link", { name: new RegExp(`^${name}`, "u") });
const refresh = (page: Page) => button(page, "Refresh");
const topOf = (item: Locator) => item.evaluate((one) => one.getBoundingClientRect().top);

/** A server whose library can change while the app is open. */
function makeChangingLibrary() {
  const { albums, songs, playlists } = makeLibrary();
  const library = { albums: [...albums], songs: [...songs], playlists } satisfies Library;
  return {
    library,
    /** Its name puts it before all others. */
    addAlbum(name: string) {
      const [first, song] = [albums[0], songs[0]];
      if (!first || !song) throw new Error("The library is empty.");
      const id = name.toLowerCase();
      library.albums.push({ ...first, id, name });
      library.songs.push({ ...song, id: `${id}-1`, title: `${name} song`, albumId: id });
    },
    removeAlbum(gone: string) {
      library.albums = library.albums.filter(({ id }) => id !== gone);
      library.songs = library.songs.filter(({ albumId }) => albumId !== gone);
    },
  };
}

/** Scrolls down until this is drawn, because only what is near the window is. */
async function scrollTo(page: Page, item: Locator) {
  await expect(async () => {
    await page.mouse.wheel(0, 400);
    await expect(item).toBeVisible({ timeout: 100 });
  }).toPass();
}

/** Scrolls until this is in the middle of the window, and gives where that is. */
async function lookAt(item: Locator) {
  await item.evaluate((one) => one.scrollIntoView({ block: "center" }));
  // The rows around it are drawn, which can still move it a little.
  let before = Number.NaN;
  await expect
    .poll(async () => {
      const [last, now] = [before, await topOf(item)];
      before = now;
      return Math.abs(now - last);
    })
    .toBeLessThan(1);
  return before;
}

/** Presses the button without scrolling to it, as a check in the background would come. */
const refreshOutOfSight = async (page: Page) => {
  const replies = page.waitForResponse(/\/rest\/search3/u);
  await page
    .getByRole("main")
    .getByRole("button", { name: "Refresh", exact: true })
    .evaluate((one: HTMLElement) => one.click());
  await replies;
  await expect(refresh(page)).not.toHaveAttribute("aria-disabled", "true");
};

test("Refresh finds a new album, keeps focus, and says when it has finished", async ({ page }) => {
  const server = makeChangingLibrary();
  await openShell(page, "/library", server.library);
  await expect(album(page, "Album 01")).toBeVisible();
  server.addAlbum("Aardvark");
  await refresh(page).focus();
  await page.keyboard.press("Enter");
  await expect(album(page, "Aardvark")).toBeVisible();
  await expect(page.getByText("Finished looking for changes")).toBeAttached();
  await expect(refresh(page)).toBeFocused();
  await expectNoAxeViolations(page);
});

test("Home has the button too", async ({ page }) => {
  const server = makeChangingLibrary();
  await openShell(page, "/", server.library);
  await expect(album(page, "Album 60")).toBeVisible();
  server.addAlbum("Aardvark");
  await refresh(page).click();
  await expect(page.getByText("Finished looking for changes")).toBeAttached();
  await page.getByRole("link", { name: "Library", exact: true }).click();
  await expect(album(page, "Aardvark")).toBeVisible();
});

test("covers that the listener looks at stay where they are while others come and go", async ({
  page,
}) => {
  const server = makeChangingLibrary();
  await openShell(page, "/library", server.library);
  await expect(album(page, "Album 01")).toBeVisible();
  const columns = await page
    .getByRole("listitem")
    .first()
    .locator("..")
    .evaluate((list) => getComputedStyle(list).gridTemplateColumns.split(" ").length);
  const seen = album(page, "Album 40");
  await scrollTo(page, seen);
  const top = await lookAt(seen);
  const steady = () => expect.poll(async () => Math.abs((await topOf(seen)) - top)).toBeLessThan(2);
  // Two rows of them, so that the album stays in its column.
  const added = Array.from({ length: columns * 2 }, (_, index) => `Aa${10 + index}`);
  for (const name of added) server.addAlbum(name);
  await refreshOutOfSight(page);
  await steady();
  for (const name of added.slice(0, columns)) server.removeAlbum(name.toLowerCase());
  await refreshOutOfSight(page);
  await steady();
  // At the top, what is new appears.
  await page.evaluate(() => window.scrollTo({ top: 0 }));
  server.addAlbum("Aa00");
  await refreshOutOfSight(page);
  await expect(album(page, "Aa00")).toBeInViewport();
});

test("a row of the table of Tracks stays where it is, also when a Track above it goes", async ({
  page,
}) => {
  const server = makeChangingLibrary();
  await openShell(page, "/library", server.library);
  await page.getByRole("tab", { name: "Tracks" }).click();
  const seen = page.getByRole("row", { name: /Track 1 of Album 50/u });
  const rows = page.getByRole("row", { name: /^Select Track/u });
  await expect(rows.first()).toBeVisible();
  await scrollTo(page, seen);
  const top = await lookAt(seen);
  for (const name of ["Aa", "Bb", "Cc"]) server.addAlbum(name);
  server.removeAlbum("album-02");
  await refreshOutOfSight(page);
  await expect(page.getByRole("grid")).toHaveAttribute("aria-rowcount", "122");
  // Four rows came or went above it, each 57 pixels high.
  await expect.poll(async () => Math.abs((await topOf(seen)) - top)).toBeLessThan(2);
  // Another order isn't a change of the library, so the page stays where it was scrolled to.
  const scrolled = await page.evaluate(() => scrollY);
  await page.getByRole("combobox", { name: "Sort by" }).evaluate((select) => {
    if (!(select instanceof HTMLSelectElement)) return;
    select.selectedIndex = 1;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await expect(page).toHaveURL(/sort=/u);
  expect(await page.evaluate(() => scrollY)).toBe(scrolled);
});

test("what the server removed leaves the Queue, and a notice says what was current", async ({
  page,
}) => {
  const server = makeChangingLibrary();
  await openShell(page, "/library", server.library);
  await album(page, "Album 02").click();
  await button(page, "Play").click();
  await page.goBack();
  server.removeAlbum("album-02");
  await refresh(page).click();
  await expect(page.getByText("“Track 1 of Album 02” is no longer on your server.")).toBeVisible();
  await expect(album(page, "Album 02")).toHaveCount(0);
});

test("Settings hides one of a server's libraries on this device, but never the last", async ({
  page,
}) => {
  await routeAudiobookshelf(page);
  await openShell(page, "/settings");
  await connectBooks(page);
  await sourceRow(page, "Audiobookshelf").click();
  const libraries = page.getByRole("group", { name: "Book libraries" });
  const [main, more] = [
    libraries.getByRole("checkbox", { name: "Main shelf" }),
    libraries.getByRole("checkbox", { name: "More Books" }),
  ];
  await expect(main).toBeChecked();
  await more.press("Space");
  await expect(more).not.toBeChecked();
  await expect(main).toBeDisabled();
  await expectNoAxeViolations(page);

  await page.getByRole("link", { name: "Library", exact: true }).click();
  await page.getByRole("tab", { name: "Books" }).click();
  // Once among the unfinished Books, and once in the list.
  await expect(album(page, "Night Tide")).toHaveCount(2);
  await expect(album(page, "First Light")).toHaveCount(0);
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await sourceRow(page, "Audiobookshelf").click();
  await more.click();
  await page.getByRole("link", { name: "Library", exact: true }).click();
  await expect(album(page, "First Light").first()).toBeVisible();
});
