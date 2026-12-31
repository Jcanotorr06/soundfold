import { expect, type Page, test } from "@playwright/test";

import { expectNoAxeViolations } from "./axe.ts";
import { NO_COLOR } from "./base-colors.ts";
import { holdBackBooks, routeAudiobookshelf, signInForBooks } from "./made-up-books.ts";
import { holdBackLibrary } from "./made-up-library.ts";
import { followAddress, routeNavidrome, signInForShell } from "./signed-in-shell.ts";

const heading = (page: Page, name: string) => page.getByRole("heading", { level: 1, name });
const row = (page: Page) => page.getByRole("region", { name: "Unfinished Books" });
/** What the view or the page lists, without the row of unfinished Books. */
const tiles = (page: Page) =>
  page.locator("ul:not(section ul) > li").getByRole("link", { name: /./u });
const tile = (page: Page, name: string | RegExp) => tiles(page).filter({ hasText: name });
const view = (page: Page, name: string) => page.getByRole("tab", { name, exact: true });
const sortBy = (page: Page) => page.getByRole("combobox", { name: "Sort by" });
const menuItems = (page: Page) => page.getByRole("menu").getByRole("menuitem");
const fade = (page: Page) => page.locator("[data-slot=fade]");

/** Opens the Library with Audiobookshelf as the only Source. */
async function openBooks(page: Page) {
  await routeAudiobookshelf(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Connect Audiobookshelf" }).click();
  await signInForBooks(page);
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Library" })
    .click();
}

test("every library of Books is one, with four views that sort", async ({ page }) => {
  await openBooks(page);
  // By name without its article, and without the ebook.
  await expect(tiles(page)).toHaveText([
    /^First LightAna Núñez$/u,
    /^Night TideAna Núñez, Ben Ode$/u,
    /^Old MapDora Lind$/u,
    /^A Quiet RoomBen Ode$/u,
  ]);
  await expectNoAxeViolations(page);
  await sortBy(page).selectOption("Recently added");
  await expect(tiles(page).first()).toContainText("Old Map");
  await sortBy(page).selectOption("Recently played");
  await expect(tiles(page)).toHaveText([/^Old Map/u, /^A Quiet/u, /^First Light/u, /^Night Tide/u]);

  await view(page, "Authors").click();
  await expect(tiles(page)).toHaveText([
    /^Ana Núñez2 Books$/u,
    /^Ben Ode2 Books$/u,
    /^Dora Lind1 Book$/u,
  ]);
  await expect(sortBy(page)).toHaveValue("name");
  await view(page, "Series").click();
  await expect(tiles(page)).toHaveText([/^The Voyages2 Books$/u]);
  await view(page, "Collections").click();
  await expect(tiles(page)).toHaveText([/^Winter2 Books$/u]);
  await expectNoAxeViolations(page);
});

test("an author, a series and a collection each have a page with their Books", async ({ page }) => {
  await openBooks(page);
  await view(page, "Authors").click();
  await expect(tiles(page)).toHaveCount(3);
  await sortBy(page).selectOption("Recently added");
  await expect(page).toHaveURL("/library?medium=audiobook&view=authors&sort=recently-added");
  await tile(page, "Ana Núñez").click();
  await expect(heading(page, "Ana Núñez")).toBeFocused();
  await expect(tiles(page)).toHaveText([/^First Light/u, /^Night Tide/u]);
  // The picture of an author is their own.
  await expect(fade(page)).not.toHaveCSS("--fade", NO_COLOR);
  await expectNoAxeViolations(page);
  await page.goBack();
  await expect(view(page, "Authors")).toHaveAttribute("aria-selected", "true");
  await expect(sortBy(page)).toHaveValue("recently-added");
  await tile(page, "Ben Ode").click();
  await expect(heading(page, "Ben Ode")).toBeFocused();
  await expect(page.locator("main img").first()).toBeVisible();
  await expect(fade(page)).toHaveCSS("--fade", NO_COLOR);
  await page.goBack();

  await view(page, "Series").click();
  await tile(page, "The Voyages").click();
  await expect(heading(page, "The Voyages")).toBeFocused();
  // 2 comes before 10.
  await expect(tiles(page)).toHaveText([/^First Light/u, /^Night Tide/u]);
  await expect(fade(page)).toHaveCSS("--fade", NO_COLOR);
  await page.goBack();

  await view(page, "Collections").click();
  await tile(page, "Winter").click();
  await expect(heading(page, "Winter")).toBeFocused();
  // In the order that somebody gave them.
  await expect(tiles(page)).toHaveText([/^A Quiet Room/u, /^First Light/u]);
});

test("a Book's page shows its whole cover, its details and its Chapters", async ({ page }) => {
  await openBooks(page);
  await tile(page, "Night Tide").click();
  await expect(heading(page, "Night Tide")).toBeFocused();
  const main = page.getByRole("main");
  await expect(main).toContainText("Ana Núñez, Ben Ode");
  await expect(main).toContainText("Read by Cleo Wren");
  await expect(main).toContainText("2011 · 2 h");
  await expect(main.getByRole("listitem")).toHaveText([
    /^Low water.*30 minutes$/u,
    // This one has no name in the file.
    /^Chapter 2.*1 hour$/u,
    /^High water.*30 minutes$/u,
  ]);
  const cover = await main.locator("img").boundingBox();
  if (!cover) throw new Error("The cover isn't there.");
  expect(cover.height / cover.width).toBeCloseTo(2, 1);
  await expectNoAxeViolations(page);
  await page.getByRole("link", { name: "Book 10 of The Voyages" }).click();
  await expect(heading(page, "The Voyages")).toBeFocused();
  await tile(page, "First Light").click();
  await expect(heading(page, "First Light")).toBeFocused();
  await expect(page.getByRole("heading", { name: "Chapters" })).toHaveCount(0);

  // Its address also works by itself, with what was kept on this device.
  const letGo = await holdBackBooks(page);
  await page.reload();
  await signInForBooks(page);
  await expect(heading(page, "First Light")).toBeVisible();
  letGo();
});

test("menus lead to the Book and to each author, but not to the page that is open", async ({
  page,
}) => {
  await openBooks(page);
  const more = (title: string) =>
    page.locator("ul:not(section ul)").getByRole("button", { name: `More for ${title}` });
  await more("Night Tide").click();
  await expect(menuItems(page)).toHaveText([
    "Mark as finished",
    "Go to Book",
    "Go to Ana Núñez",
    "Go to Ben Ode",
  ]);
  await menuItems(page).filter({ hasText: "Ben Ode" }).click();
  await expect(heading(page, "Ben Ode")).toBeFocused();
  await more("Night Tide").click();
  await expect(menuItems(page)).toHaveText(["Mark as finished", "Go to Book", "Go to Ana Núñez"]);
  await page.keyboard.press("Escape");
  await more("A Quiet Room").click();
  await menuItems(page).filter({ hasText: "Go to Book" }).click();
  await expect(heading(page, "A Quiet Room")).toBeFocused();
  await page.getByRole("button", { name: "More for A Quiet Room" }).click();
  await expect(menuItems(page)).toHaveText(["Mark as unfinished", "Go to author"]);
});

test("the Book menu can finish a Book and mark it unfinished again", async ({ page }) => {
  await openBooks(page);
  await row(page).getByRole("link", { name: "Night Tide" }).click();
  const more = page.getByRole("button", { name: "More for Night Tide" });
  await expect(page.getByRole("button", { name: "Resume", exact: true })).toBeVisible();
  await more.click();
  await page.getByRole("menuitem", { name: "Mark as finished", exact: true }).press("Enter");
  // The bar has one too, for what was played last on another device.
  await expect(
    page.getByRole("main").getByRole("button", { name: "Play", exact: true }),
  ).toBeVisible();
  await more.click();
  await page.getByRole("menuitem", { name: "Mark as unfinished", exact: true }).press("Enter");
  await more.click();
  await expect(page.getByRole("menuitem", { name: "Mark as finished", exact: true })).toBeVisible();
});

test("the row at the top has the unfinished Books, with how far they are", async ({ page }) => {
  await openBooks(page);
  // The latest first, without what is finished or Dismissed.
  await expect(row(page).getByRole("listitem")).toHaveText([/^First Light/u, /^Night Tide/u]);
  await expect(row(page).getByRole("link", { name: "First Light" })).toHaveAccessibleName(
    "First Light Ana Núñez 1 hour 30 minutes left",
  );
  const share = await row(page)
    .locator("[data-slot=progress]")
    .first()
    .evaluate((line) => {
      const heard = line.firstElementChild?.getBoundingClientRect().width ?? 0;
      return heard / line.getBoundingClientRect().width;
    });
  expect(share).toBeCloseTo(0.25, 2);
  await row(page).getByRole("link", { name: "First Light" }).click();
  await expect(heading(page, "First Light")).toBeFocused();
});

/** Opens the Library with both Sources, on Music. One of them can be held back. */
async function openBoth(page: Page, holdBack: typeof holdBackBooks) {
  await routeNavidrome(page);
  await routeAudiobookshelf(page);
  const letGo = await holdBack(page);
  await page.goto("/");
  await signInForShell(page);
  await page.getByRole("link", { name: "Settings" }).first().click();
  await page.getByRole("button", { name: /(?:Connect|again to) Audiobookshelf$/u }).click();
  await signInForBooks(page);
  await expect(page.getByText("Audiobookshelf · fixture")).toBeVisible();
  await page.getByRole("link", { name: "Library" }).first().click();
  return letGo;
}

test("Books don't wait for a slow music server", async ({ page }) => {
  const letGo = await openBoth(page, holdBackLibrary);
  await expect(page.getByRole("progressbar", { name: "Loading your library" })).toBeVisible();
  await view(page, "Books").click();
  await expect(tile(page, "Old Map")).toBeVisible();
  await expect(page.getByRole("progressbar")).toHaveCount(0);
  letGo();
});

test("music doesn't wait for a slow server of Books, and Back finds the right Medium", async ({
  page,
}) => {
  const letGo = await openBoth(page, holdBackBooks);
  await expect(tile(page, "Album 01")).toBeVisible();
  await view(page, "Books").click();
  await expect(page.getByRole("progressbar", { name: "Loading your library" })).toBeVisible();
  await expect(tiles(page)).toHaveCount(0);
  letGo();
  await view(page, "Series").click();
  await tile(page, "The Voyages").click();
  await page.getByRole("link", { name: "Library" }).first().click();
  await view(page, "Music").click();
  await expect(tile(page, "Album 01")).toBeVisible();
  await page.goBack();
  await expect(heading(page, "The Voyages")).toBeFocused();
  await page.goBack();
  await expect(view(page, "Series")).toHaveAttribute("aria-selected", "true");
});

test("each page of the library keeps its Medium, also in its first view", async ({ page }) => {
  const letGo = await openBoth(page, holdBackBooks);
  letGo();
  const library = page.getByRole("link", { name: "Library" }).first();
  await expect(tiles(page).first()).toContainText("Album 01");
  await sortBy(page).selectOption("Year");
  await expect(tiles(page).first()).toContainText("Album 01");
  await tile(page, "Album 02").click();
  await library.click();
  await view(page, "Books").click();
  await sortBy(page).selectOption("Recently added");
  await expect(tiles(page).first()).toContainText("Old Map");
  await tile(page, "Old Map").click();
  await library.click();
  await expect(tile(page, "Old Map")).toBeVisible();
  await view(page, "Music").click();
  await expect(tile(page, "Album 01")).toBeVisible();
  await page.goBack();
  await expect(heading(page, "Old Map")).toBeVisible();
  await page.goBack();
  await expect(tiles(page).first()).toContainText("Old Map");
  await expect(sortBy(page)).toHaveValue("recently-added");
  // Its other views are those of the same Medium.
  await view(page, "Series").click();
  await view(page, "All").click();
  await expect(tile(page, "Old Map")).toBeVisible();
  await page.goBack();
  await expect(heading(page, "Album 02")).toBeVisible();
  await page.goBack();
  await expect(tile(page, "Album 01")).toBeVisible();
  await expect(sortBy(page)).toHaveValue("year");
  // It opens on what was browsed last, also when Back led there.
  await library.click();
  await expect(view(page, "Music")).toHaveAttribute("aria-selected", "true");
});

test("a Book, author, series or collection that isn't there leads back to the library", async ({
  page,
}) => {
  await openBooks(page);
  await expect(tile(page, "Old Map")).toBeVisible();
  const expectMissing = async (path: string, text: string) => {
    await followAddress(page, `/library/${path}`);
    await expect(page.getByText(text)).toBeVisible();
  };
  await expectMissing("books/nothing", "This Book isn't in your library.");
  await expectMissing("authors/nobody", "This author isn't in your library.");
  await expectMissing("series/nothing", "This series isn't in your library.");
  await expectMissing("collections/nothing", "This collection isn't in your library.");
  await page.getByRole("link", { name: "Go to Library" }).click();
  await expect(heading(page, "Library")).toBeFocused();
});
