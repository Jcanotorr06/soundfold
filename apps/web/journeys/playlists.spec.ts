import { expect, type Locator, type Page, test } from "@playwright/test";

import { expectNoAxeViolations } from "./axe.ts";
import { NO_COLOR } from "./base-colors.ts";
import { pressTimes } from "./keyboard.ts";
import { makeLibrary } from "./made-up-library.ts";
import { followAddress, openShell, signInForShell } from "./signed-in-shell.ts";

const heading = (page: Page, name: string) => page.getByRole("heading", { level: 1, name });
const tiles = (page: Page) => page.getByRole("listitem").getByRole("link");
const tile = (page: Page, name: RegExp) => tiles(page).filter({ hasText: name });
const table = (page: Page, name: string) => page.getByRole("grid", { name });
const rows = (page: Page, name: string) => table(page, name).locator("tbody").getByRole("row");
const sortBy = (page: Page) => page.getByRole("combobox", { name: "Sort by" });
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const menuItems = (page: Page) => page.getByRole("menu").last().getByRole("menuitem");
const queue = (page: Page) => page.getByRole("complementary", { name: "Queue" });
const player = (page: Page) => page.getByRole("region", { name: "Player" });

/** Goes on with Tab until it is there. Focus moves at once, so there is nothing to wait for. */
async function tabTo(page: Page, target: Locator, key = "Tab") {
  const isThere = () => target.evaluate((element) => element === document.activeElement);
  for (let pressed = 0; pressed < 60; pressed += 1) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- There is one keyboard.
    if (await isThere()) return;
    // oxlint-disable-next-line eslint/no-await-in-loop -- As above.
    await page.keyboard.press(key);
  }
  await expect(target).toBeFocused();
}

async function openPlaylists(page: Page, library = makeLibrary()) {
  await openShell(page, "/library", library);
  await page.getByRole("tab", { name: "Playlists" }).click();
  await expect(tiles(page).first()).toBeVisible();
  return library;
}

test("playlists show their owner, and play or shuffle from their menu", async ({ page }) => {
  await openPlaylists(page);
  await expect(tiles(page)).toHaveText([
    /^Morning4 Tracks$/u,
    /^Never played2 Tracks$/u,
    /^Party1 TrackBy somebody$/u,
    /^Someday0 Tracks$/u,
  ]);
  await expectNoAxeViolations(page);
  await sortBy(page).selectOption("Recently added");
  await expect(tiles(page).first()).toContainText("Party");
  await expect(page).toHaveURL("/library?view=playlists&sort=recently-added");

  await button(page, "More for Never played").click();
  await expect(menuItems(page)).toHaveText([
    "Play",
    "Shuffle",
    "Play next",
    "Add to Queue",
    "Add to playlist",
  ]);
  await menuItems(page)
    .filter({ hasText: /^Play$/u })
    .click();
  await expect(player(page)).toContainText("Track 1 of Album 04");
  await button(page, "More for Party").click();
  await menuItems(page).filter({ hasText: "Shuffle" }).click();
  await expect(player(page)).toContainText("Track 1 of Album 06");
  // There is nothing to do with an empty one.
  await expect(button(page, "More for Someday")).toHaveCount(0);
});

test("a playlist's table starts in its own order, and plays the rest from a Track", async ({
  page,
}) => {
  await openPlaylists(page);
  await tile(page, /Morning/u).click();
  await expect(heading(page, "Morning")).toBeFocused();
  await expect(page.getByText("4 Tracks")).toBeVisible();
  // Its cover is made of those of several albums, so no color is right.
  await expect(page.locator("[data-slot=fade]")).toHaveCSS("--fade", NO_COLOR);
  const own = [/Album 03/u, /Track 2 of Album 01/u, /Album 02/u, /Album 03/u];
  await expect(rows(page, "Morning")).toHaveText(own);
  await expect(sortBy(page)).toHaveValue("playlist");
  await expectNoAxeViolations(page);

  // The same Track is in it twice, and each row is on its own.
  await rows(page, "Morning").first().getByRole("checkbox").click();
  await expect(table(page, "Morning").getByRole("row", { selected: true })).toHaveCount(1);
  await expect(page.getByText("1 Track selected")).toBeVisible();
  await page.keyboard.press("Escape");

  await rows(page, "Morning").nth(2).click();
  await expect(player(page)).toContainText("Track 1 of Album 02");
  await button(page, "Queue").click();
  await expect(queue(page).getByRole("listitem")).toHaveText(own);

  await page.getByRole("columnheader", { name: "Title" }).getByRole("button").click();
  await expect(rows(page, "Morning")).toHaveText([
    /Track 1 of Album 02/u,
    /Track 1 of Album 03/u,
    /Track 1 of Album 03/u,
    /Track 2 of Album 01/u,
  ]);
  await expect(page).toHaveURL("/library/playlists/morning?sort=name");
  await page.reload();
  await signInForShell(page);
  await expect(sortBy(page)).toHaveValue("name");
  await sortBy(page).selectOption("Playlist order");
  await expect(rows(page, "Morning")).toHaveText(own);
  await expect(page).toHaveURL("/library/playlists/morning");
});

test("others' playlists and smart ones play, but can't be added to", async ({ page }) => {
  await openPlaylists(page);
  await tile(page, /Party/u).click();
  await expect(heading(page, "Party")).toBeFocused();
  await expect(page.getByText("By somebody")).toBeVisible();
  await button(page, "Play").first().click();
  await expect(player(page)).toContainText("Track 1 of Album 06");
  await button(page, "More for Party").click();
  await menuItems(page).filter({ hasText: "Add to playlist" }).click();
  await expect(menuItems(page)).toHaveText(["Morning", "Someday"]);
});

test("a playlist is empty or missing only once that is certain", async ({ page }) => {
  await openPlaylists(page);
  await tile(page, /Someday/u).click();
  await expect(page.getByText("There is nothing in this playlist yet.")).toBeVisible();
  await expect(button(page, "Shuffle")).toHaveCount(0);
  await followAddress(page, "/library/playlists/nowhere");
  await expect(page.getByText("This playlist isn't in your library.")).toBeVisible();
});

test("without a playlist to add to, no menu offers it", async ({ page }) => {
  await openShell(page, "/library", { ...makeLibrary(), playlists: [] });
  await button(page, "More for Album 01").click();
  await expect(menuItems(page)).toHaveText(["Play next", "Add to Queue", "Go to artist"]);
  await page.keyboard.press("Escape");
  await page.getByRole("tab", { name: "Playlists" }).click();
  await expect(page.getByText("There are no playlists on your server yet.")).toBeVisible();
});

test("albums, playlists, selected Tracks and the player add to a playlist", async ({ page }) => {
  const { playlists } = await openPlaylists(page);
  const someday = playlists.find(({ id }) => id === "empty")?.songIds;
  async function addTo(name: string) {
    await menuItems(page).filter({ hasText: "Add to playlist" }).click();
    await menuItems(page).filter({ hasText: name }).click();
    await expect(page.getByText(`Added to ${name}`)).toBeAttached();
  }

  await button(page, "More for Party").click();
  await addTo("Someday");
  await expect.poll(() => someday).toEqual(["album-06-1"]);
  await expect(tile(page, /Someday/u)).toContainText("1 Track");

  await page.getByRole("tab", { name: "Albums" }).click();
  await button(page, "More for Album 01").click();
  await addTo("Someday");
  await expect.poll(() => someday?.slice(1)).toEqual(["album-01-1", "album-01-2"]);

  await page.getByRole("tab", { name: "Tracks" }).click();
  await page.getByRole("checkbox", { name: "Select Track 1 of Album 07" }).click();
  await page.getByRole("checkbox", { name: "Select Track 1 of Album 08" }).click();
  await page
    .getByRole("region", { name: "Selection" })
    .getByRole("button", { name: "Add to playlist" })
    .click();
  await expectNoAxeViolations(page, "[role=menu]");
  await menuItems(page).filter({ hasText: "Someday" }).click();
  await expect.poll(() => someday?.slice(3)).toEqual(["album-07-1", "album-08-1"]);

  await rows(page, "Tracks").first().click();
  await player(page).getByRole("link", { name: "Open the player" }).click();
  await button(page, "More for Track 1 of Album 01").click();
  await expect(menuItems(page)).toHaveText(["Add to playlist", "Go to album", "Go to artist"]);
  await addTo("Someday");
  await expect.poll(() => someday?.slice(5)).toEqual(["album-01-1"]);
  await expectNoAxeViolations(page);
});

test("a Track is added to a playlist using only the keyboard", async ({ browserName, page }) => {
  const library = makeLibrary();
  await openShell(page, "/library", library);
  const views = page.getByRole("tablist", { name: "View" });
  await expect(tile(page, /Album 01/u)).toBeVisible();
  await tabTo(page, views.getByRole("tab", { name: "Albums" }));
  await pressTimes(page, "ArrowRight", 2);
  await page.keyboard.press("Enter");
  await expect(views.getByRole("tab", { name: "Tracks" })).toHaveAttribute("aria-selected", "true");
  await tabTo(page, rows(page, "Tracks").first());
  await page.keyboard.press("ArrowDown");
  await tabTo(page, button(page, "More for Track 1 of Album 02"));
  await page.keyboard.press("Enter");
  await expect(menuItems(page).first()).toBeFocused();
  await pressTimes(page, "ArrowDown", 2);
  await expect(menuItems(page).filter({ hasText: "Add to playlist" })).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(menuItems(page).filter({ hasText: "Morning" })).toBeFocused();
  await expectNoAxeViolations(page, "[role=menu]");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Added to Morning")).toBeAttached();
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(button(page, "More for Track 1 of Album 02")).toBeFocused();
  await expect.poll(() => library.playlists[0]?.songIds.at(-1)).toBe("album-02-1");

  await tabTo(page, views.getByRole("tab", { name: "Tracks" }), "Shift+Tab");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  // Safari reaches links with Option+Tab, but no key does in Playwright's WebKit on Windows.
  if (browserName === "webkit") await tile(page, /Morning/u).focus();
  else await tabTo(page, tile(page, /Morning/u));
  await expect(tile(page, /Morning/u)).toContainText("5 Tracks");
  await page.keyboard.press("Enter");
  await expect(heading(page, "Morning")).toBeFocused();
  await expect(rows(page, "Morning")).toHaveCount(5);
  await expect(rows(page, "Morning").last()).toContainText("Track 1 of Album 02");
});
