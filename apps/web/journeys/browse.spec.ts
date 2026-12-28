import { expect, type Page, test } from "@playwright/test";

import { expectNoAxeViolations } from "./axe.ts";
import { NO_COLOR } from "./base-colors.ts";
import { enlargeText } from "./enlarge-text.ts";
import { pressTimes } from "./keyboard.ts";
import { openShell, signInForShell } from "./signed-in-shell.ts";

const heading = (page: Page, name: string) => page.getByRole("heading", { level: 1, name });
const tile = (page: Page, name: string | RegExp) =>
  page.getByRole("listitem").getByRole("link", { name });
const tiles = (page: Page) => tile(page, /\d+ albums?$/u);
const sortBy = (page: Page) => page.getByRole("combobox", { name: "Sort by" });
const menuItems = (page: Page) => page.getByRole("menu").getByRole("menuitem");
const fade = (page: Page) => page.locator("[data-slot=fade]");
const table = (page: Page) => page.getByRole("grid", { name: "Tracks" });
/** The Tracks that are drawn, without the headings. */
const rows = (page: Page) => table(page).locator("tbody").getByRole("row");
const row = (page: Page, title: string) => rows(page).filter({ hasText: title });
const column = (page: Page, name: string) => table(page).getByRole("columnheader", { name });
const selected = (page: Page) => table(page).getByRole("row", { selected: true });
const selection = (page: Page) => page.getByRole("region", { name: "Selection" });
const queue = (page: Page) => page.getByRole("complementary", { name: "Queue" });
const queueButton = (page: Page) => page.getByRole("button", { name: "Queue", exact: true });
const tooWide = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

async function openView(page: Page, name: string) {
  await openShell(page, "/library");
  await page.getByRole("tab", { name }).click();
}

test("an artist's page shows their albums, in the color of their own picture", async ({ page }) => {
  await openView(page, "Artists");
  await expect(tiles(page)).toHaveText([/^A Guest60 albums$/u, /^Made Up60 albums$/u]);
  await expectNoAxeViolations(page);
  await sortBy(page).selectOption("Recently added");
  await expect(page).toHaveURL("/library?view=artists&sort=recently-added");
  await tile(page, /A Guest/u).click();
  await expect(heading(page, "A Guest")).toBeFocused();
  await expect(page.getByText("60 albums")).toBeVisible();
  await expect(tile(page, "Album 01")).toBeVisible();
  await expect(fade(page)).not.toHaveCSS("--fade", NO_COLOR);
  await expectNoAxeViolations(page);

  await page.goBack();
  await expect(page.getByRole("tab", { name: "Artists" })).toHaveAttribute("aria-selected", "true");
  await expect(sortBy(page)).toHaveValue("recently-added");
  // This one has no picture, and the cover of one album says nothing about the others.
  await tile(page, /Made Up/u).click();
  await expect(heading(page, "Made Up")).toBeFocused();
  await expect(fade(page)).toHaveCSS("--fade", NO_COLOR);
});

test("a genre's page shows its albums, whatever its name has in it", async ({ page }) => {
  await openView(page, "Genres");
  await expect(tiles(page)).toHaveText([/^Folk2 albums$/u, /^R&B \/ Soul1 album$/u]);
  await tile(page, /R&B/u).click();
  await expect(heading(page, "R&B / Soul")).toBeFocused();
  await expect(tile(page, /Album/u)).toHaveText([/Album 02/u]);
  await expect(page.getByRole("button", { name: /^Favourite: R&B/u })).toHaveCount(0);
  // Its address also works by itself.
  await page.reload();
  await signInForShell(page);
  await expect(heading(page, "R&B / Soul")).toBeVisible();
  await expect(tile(page, /Album/u)).toHaveText([/Album 02/u]);
});

test("an artist or a genre that isn't there leads back to the library", async ({ page }) => {
  await openShell(page, "/library");
  await expect(tile(page, /Album 01/u)).toBeVisible();
  await page.goto("/library/artists/nobody");
  await signInForShell(page);
  await expect(page.getByText("This artist isn't in your library.")).toBeVisible();
  await page.goto("/library/genres/Polka");
  await signInForShell(page);
  await expect(page.getByText("This genre isn't in your library.")).toBeVisible();
  await page.getByRole("link", { name: "Go to Library" }).click();
  await expect(heading(page, "Library")).toBeFocused();
});

test("menus lead to each artist, but not to the one whose page it is", async ({ page }) => {
  await openShell(page, "/library");
  await page.getByRole("button", { name: "More for Album 01" }).click();
  await expect(menuItems(page)).toHaveText(["Play next", "Add to Queue", "Go to artist"]);
  await menuItems(page).filter({ hasText: "Go to artist" }).click();
  await expect(heading(page, "Made Up")).toBeFocused();
  await page.getByRole("button", { name: "More for Album 01" }).click();
  await expect(menuItems(page)).toHaveText(["Play next", "Add to Queue"]);
  await page.keyboard.press("Escape");
  await tile(page, "Album 01").click();
  await page.getByRole("button", { name: "More for Track 2 of Album 01" }).click();
  await expect(menuItems(page)).toHaveText([
    "Play next",
    "Add to Queue",
    "Go to A Guest",
    "Go to Made Up",
  ]);
  await menuItems(page).filter({ hasText: "Go to A Guest" }).click();
  await expect(heading(page, "A Guest")).toBeFocused();
});

test("the table sorts by every column, both ways, and Back finds the same order", async ({
  page,
}) => {
  await openView(page, "Tracks");
  const first = rows(page).first();
  await expect(first).toContainText("Track 1 of Album 01");
  await expect(table(page)).toHaveAttribute("aria-rowcount", "121");
  await expect(column(page, "Title")).toHaveAttribute("aria-sort", "ascending");
  await column(page, "Title").getByRole("button").click();
  await expect(first).toContainText("Track 2 of Album 60");
  await expect(column(page, "Title")).toHaveAttribute("aria-sort", "descending");
  await column(page, "Artist").getByRole("button").click();
  // "A Guest" is sorted without its article.
  await expect(first).toContainText("Track 2 of Album 01");
  await expect(column(page, "Title")).not.toHaveAttribute("aria-sort");
  await column(page, "Album").getByRole("button").click();
  await expect(rows(page).nth(1)).toContainText("Track 2 of Album 01");
  await column(page, "Time").getByRole("button").click();
  await expect(first).toContainText("1:05");
  await column(page, "Time").getByRole("button").click();
  await expect(first).toContainText("2:05");
  // The newest are first, as in every view.
  await column(page, "Added").getByRole("button").click();
  await expect(first).toContainText("Track 1 of Album 60");
  await expect(column(page, "Added")).toHaveAttribute("aria-sort", "descending");
  await expect(sortBy(page)).toHaveValue("recently-added");
  await column(page, "Added").getByRole("button").click();
  await expect(first).toContainText("Track 1 of Album 01");
  await expect(page).toHaveURL("/library?view=tracks&sort=recently-added&reversed=true");

  await first.getByRole("button", { name: /^More for/u }).click();
  await menuItems(page).filter({ hasText: "Go to album" }).click();
  await expect(heading(page, "Album 01")).toBeFocused();
  await page.goBack();
  await expect(column(page, "Added")).toHaveAttribute("aria-sort", "ascending");
  await expect(first).toContainText("Track 1 of Album 01");
});

test("a Track in the table plays the rest of the view after it", async ({ page }) => {
  await openView(page, "Tracks");
  await sortBy(page).selectOption("Recently added");
  await row(page, "Track 1 of Album 59").click();
  await expect(row(page, "Track 1 of Album 59")).toHaveAttribute("aria-current", "true");
  await queueButton(page).click();
  await expect(queue(page)).toContainText("120 Tracks");
  const queued = queue(page).getByRole("listitem");
  await expect(queued.filter({ has: page.locator("[aria-current=true]") })).toContainText(
    "Track 1 of Album 59",
  );
  await expect(queued.filter({ hasText: "Track 2 of Album 59" })).toBeVisible();
});

test("the table works from the keyboard", async ({ page }) => {
  await openView(page, "Tracks");
  const at = (title: string) => row(page, title);
  // One stop for the whole table, and then the controls of that row.
  await column(page, "Played").getByRole("button").focus();
  await page.keyboard.press("Tab");
  await expect(at("Track 1 of Album 01")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(at("Track 1 of Album 02")).toBeFocused();
  await pressTimes(page, "Tab", 3);
  await expect(at("Track 1 of Album 02").getByRole("button", { name: /^More/u })).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("ArrowUp");
  await expect(at("Track 1 of Album 01")).toBeFocused();

  // Only what is near the window is drawn, and the last one is far away.
  await expect(at("Track 2 of Album 60")).toHaveCount(0);
  await page.keyboard.press("End");
  await expect(at("Track 2 of Album 60")).toBeFocused();
  await expect(at("Track 2 of Album 60")).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("PageUp");
  await expect(at("Track 2 of Album 60")).not.toBeFocused();
  await page.keyboard.press("Home");
  await expect(at("Track 1 of Album 01")).toBeFocused();
  await expect(at("Track 1 of Album 01")).toBeInViewport({ ratio: 1 });

  await page.keyboard.press("Space");
  await expect(selected(page)).toHaveCount(1);
  await pressTimes(page, "Shift+ArrowDown", 2);
  await expect(selected(page)).toHaveCount(3);
  await page.keyboard.press("Shift+ArrowUp");
  await expect(selection(page)).toContainText("2 Tracks selected");
  await page.keyboard.press("Control+a");
  await expect(selection(page)).toContainText("120 Tracks selected");
  await page.keyboard.press("Escape");
  await expect(selection(page)).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(at("Track 1 of Album 02")).toHaveAttribute("aria-current", "true");
  await expect(at("Track 1 of Album 02")).toBeFocused();
});

test("a key opens the menu of a row, which then has focus again", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "Playwright's other browsers don't open menus from keys.");
  await openView(page, "Tracks");
  await row(page, "Track 1 of Album 02").focus();
  await page.keyboard.press("Shift+F10");
  await expect(menuItems(page)).toHaveCount(4);
  await page.keyboard.press("Escape");
  await expect(menuItems(page)).toHaveCount(0);
  await expect(row(page, "Track 1 of Album 02")).toBeFocused();
});

test("Ctrl, Shift and the boxes select, and the menu is for all that is selected", async ({
  page,
}) => {
  await openView(page, "Tracks");
  await row(page, "Track 1 of Album 02").click({ modifiers: ["Control"] });
  await row(page, "Track 1 of Album 05").click({ modifiers: ["Shift"] });
  await expect(selected(page)).toHaveCount(4);
  await page.getByRole("checkbox", { name: "Select Track 1 of Album 04" }).click();
  await expect(selection(page)).toContainText("3 Tracks selected");
  await expectNoAxeViolations(page);

  await row(page, "Track 1 of Album 03").click({ button: "right" });
  await expect(menuItems(page)).toHaveText(["Play next", "Add to Queue"]);
  await menuItems(page).filter({ hasText: "Add to Queue" }).click();
  // The first ones in the Queue, because nothing was playing.
  await queueButton(page).click();
  await expect(queue(page)).toContainText("3 Tracks");
  await expect(queue(page).getByRole("listitem")).toContainText([
    "Track 1 of Album 02",
    "Track 1 of Album 03",
    "Track 1 of Album 05",
  ]);
  await selection(page).getByRole("button", { name: "Play next" }).click();
  await expect(queue(page)).toContainText("6 Tracks");

  // Another Track's menu is for that one alone.
  await row(page, "Track 1 of Album 01").click({ button: "right" });
  await expect(menuItems(page)).toHaveText([
    "Play next",
    "Add to Queue",
    "Go to album",
    "Go to artist",
  ]);
  await expect(selected(page)).toHaveCount(0);
});

test("selected Tracks can be dragged to the Queue", async ({ page }) => {
  await openView(page, "Tracks");
  await row(page, "Track 1 of Album 01").click();
  await row(page, "Track 1 of Album 02").click({ modifiers: ["Control"] });
  await row(page, "Track 1 of Album 03").click({ modifiers: ["Control"] });
  await row(page, "Track 1 of Album 03").dragTo(queueButton(page));
  await queueButton(page).click();
  await expect(queue(page)).toContainText("122 Tracks");
  // One that isn't selected goes alone.
  await row(page, "Track 1 of Album 04").dragTo(queue(page));
  await expect(queue(page)).toContainText("123 Tracks");
});

test("the table fits a narrow window and large text", async ({ page }) => {
  await openView(page, "Tracks");
  await expect(column(page, "Album")).toBeVisible();
  await page.setViewportSize({ width: 390, height: 800 });
  await expect(column(page, "Album")).toBeHidden();
  await expect(row(page, "Track 1 of Album 01")).toContainText("Made Up");
  await expectNoAxeViolations(page);
  await page.setViewportSize({ width: 320, height: 640 });
  await enlargeText(page);
  expect(await tooWide(page)).toBe(0);
  await page.getByRole("tab", { name: "Artists" }).click();
  await expect(tile(page, /A Guest/u)).toBeVisible();
  expect(await tooWide(page)).toBe(0);
});
