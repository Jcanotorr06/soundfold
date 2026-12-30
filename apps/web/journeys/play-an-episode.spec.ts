import { expect, type Page, test } from "@playwright/test";

import { expectNoAxeViolations } from "./axe.ts";
import { madeUpFlac } from "./made-up-audio.ts";
import { routeAudiobookshelf, signInForBooks } from "./made-up-books.ts";
import { followAddress } from "./signed-in-shell.ts";
import { waitUntilSaved } from "./wait-until-saved.ts";

// Playwright's WebKit for Windows has no FLAC.
test.skip(
  ({ browserName }) => browserName === "webkit" && process.platform === "win32",
  "This WebKit has no FLAC.",
);

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const bar = (page: Page) => page.getByRole("region", { name: "Player" });
const main = (page: Page) => page.getByRole("main");
const speed = (page: Page) => page.getByRole("combobox", { name: "Speed" });
const row = (page: Page, title: string) =>
  main(page).locator("li[aria-setsize]").filter({ hasText: title });
const position = async (page: Page) =>
  Number(await page.getByRole("slider", { name: "Position" }).inputValue());
/** Waits until it plays there, within a few seconds. */
const untilPlaysFrom = (page: Page, seconds: number) =>
  expect
    .poll(async () => (await position(page)) - seconds, { intervals: [100] })
    .toBeGreaterThanOrEqual(1);
const choose = async (page: Page, menu: string, item: string) => {
  await button(page, `More for ${menu}`).click();
  await page.getByRole("menuitem", { name: item }).click();
};

/** Opens the page of a Show that can be played. */
async function openShow(page: Page) {
  await routeAudiobookshelf(page, [], {
    file: madeUpFlac(440, 120),
    contentType: "audio/flac",
  });
  await page.goto("/");
  await button(page, "Connect Audiobookshelf").click();
  await signInForBooks(page);
  await expect(page.getByRole("heading", { level: 1, name: "Welcome to Soundfold" })).toBeVisible();
  await followAddress(page, "/library/shows/harbour");
  await expect(row(page, "Fog Signal")).toContainText("55 s left");
}

test("Up Next can be edited from the library and the player", async ({ page }, testInfo) => {
  await openShow(page);
  await page.screenshot({ path: testInfo.outputPath("web-show-after.png") });
  await button(page, "Add Ferry Bell to Up Next").press("Enter");
  await page.getByRole("menuitem", { name: "Add last in Up Next" }).press("Enter");
  await choose(page, "Fog Signal", "Add first in Up Next");
  await row(page, "Ferry Bell").getByRole("link").click();
  await button(page, "Add to Up Next").click();
  await page.screenshot({ path: testInfo.outputPath("web-episode-after.png") });
  await page.getByRole("menuitem", { name: "Add first in Up Next" }).click();

  await followAddress(page, "/library?medium=podcast&view=up-next");
  await expect(main(page).getByRole("tab", { name: "Up Next" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  const libraryUpNext = main(page).getByRole("tabpanel", { name: "Up Next", exact: true });
  const rows = libraryUpNext.getByRole("listitem");
  await expect(rows).toHaveText([/Ferry Bell/u, /Fog Signal/u]);
  await libraryUpNext.getByRole("button", { name: "More for Ferry Bell" }).press("Enter");
  await page.getByRole("menuitem", { name: "Move down" }).press("Enter");
  await expect(rows).toHaveText([/Fog Signal/u, /Ferry Bell/u]);
  await rows.last().scrollIntoViewIfNeeded();
  const grip = rows.first().locator("span.cursor-grab");
  const source = await grip.boundingBox();
  const target = await rows.last().boundingBox();
  if (!source || !target) throw new Error("The Up Next rows are off-screen");
  await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2);
  await page.mouse.down();
  await page.mouse.move(source.x + source.width / 2, target.y + target.height - 4, { steps: 8 });
  const marker = libraryUpNext.locator("li[aria-hidden=true]");
  await expect
    .poll(async () => (await marker.boundingBox())?.y)
    .toBeCloseTo(target.y + target.height, 0);
  await page.mouse.up();
  await expect(rows).toHaveText([/Ferry Bell/u, /Fog Signal/u]);
  await page.screenshot({ path: testInfo.outputPath("web-shows-after.png") });
  await libraryUpNext.getByRole("button", { name: "More for Ferry Bell" }).press("Enter");
  await page.getByRole("menuitem", { name: "Remove" }).press("Enter");
  await expect(libraryUpNext.getByRole("button", { name: "More for Fog Signal" })).toBeFocused();
  await expect(rows).toHaveText([/Fog Signal/u]);

  await followAddress(page, "/library/shows/harbour");
  await button(page, "Play Ferry Bell").click();
  await expect(bar(page)).toContainText("Ferry Bell");
  await bar(page).getByRole("button", { name: "Up Next" }).click();
  const panel = page.getByRole("complementary", { name: "Up Next" });
  await expect(panel.getByRole("listitem")).toHaveText([/Fog Signal/u]);
  await panel.getByRole("button", { name: "Close Up Next" }).click();
  await expect(bar(page).getByRole("button", { name: "Up Next" })).toBeFocused();
  await page.getByRole("link", { name: "Open the player" }).click();
  await button(page, "Up Next").press("Enter");
  await expect(main(page).getByRole("listitem")).toHaveText([/Fog Signal/u]);
  await expectNoAxeViolations(page);
  await page.screenshot({ path: testInfo.outputPath("web-player-after.png") });
  await page.emulateMedia({ colorScheme: "dark" });
  await expectNoAxeViolations(page);
  await button(page, "More for Fog Signal").press("Enter");
  await page.getByRole("menuitem", { name: "Remove" }).press("Enter");
  await expect(main(page)).toContainText("No Episodes in Up Next.");
});

test("Episodes play from the row and the page, each from its own Place", async ({ page }) => {
  await openShow(page);
  await button(page, "Play Ferry Bell").click();
  await expect(bar(page)).toContainText("Ferry BellThe Harbour");
  await untilPlaysFrom(page, 0);
  await button(page, "Resume Fog Signal").press("Enter");
  // It was heard on another device, so it goes back 30 seconds.
  await untilPlaysFrom(page, 35);
  expect(await position(page)).toBeLessThan(45);
  await expect(bar(page)).toContainText("Fog SignalThe Harbour");
  await expect(page.locator("[data-slot=swells] path").first()).toBeAttached();

  await button(page, "Notes").click();
  const notes = page.getByRole("complementary", { name: "Notes" });
  await expect(notes).toContainText("Ana meets Ben.");
  await expectNoAxeViolations(page);
  await button(page, "Close the notes").click();
  await expect(button(page, "Notes")).toBeFocused();

  await page.getByRole("link", { name: "Open the player" }).click();
  await expect(main(page)).toContainText("Fog SignalThe Harbour");
  await button(page, "Notes").press("Enter");
  await expect(main(page)).toContainText("Ana meets Ben.");
  await expectNoAxeViolations(page);
  // Space pauses, because no control has the focus.
  await page.getByRole("heading", { level: 1, name: "Player" }).focus();
  await page.keyboard.press("Space");
  await expect(button(page, "Play")).toBeVisible();
  const before = await position(page);
  await button(page, "Forward 30 seconds").click();
  await expect.poll(() => position(page)).toBeGreaterThanOrEqual(before + 29);
  await button(page, "Back 15 seconds").click();
  await expect.poll(() => position(page)).toBeLessThan(before + 17);
  const left = await position(page);

  await waitUntilSaved(page);
  await page.reload();
  await signInForBooks(page);
  // Paused where it was, before anything is loaded.
  await expect(main(page)).toContainText("Fog Signal");
  expect(Math.abs((await position(page)) - left)).toBeLessThanOrEqual(1);
  await choose(page, "Fog Signal", "Go to Show");
  await row(page, "Fog Signal").getByRole("link").click();
  await main(page).getByRole("button", { name: "Resume", exact: true }).click();
  await untilPlaysFrom(page, left);
});

test("a Show keeps its speed, and Settings have that of the others", async ({ page }) => {
  await openShow(page);
  await speed(page).selectOption("1.5×");
  await button(page, "Play Ferry Bell").click();
  await expect(bar(page).getByRole("combobox", { name: "Speed" })).toHaveValue("1.5");
  await untilPlaysFrom(page, 0);
  await bar(page).getByRole("combobox", { name: "Speed" }).selectOption("1.2×");
  await expect(main(page).getByRole("combobox", { name: "Speed" })).toHaveValue("1.2");

  await followAddress(page, "/settings");
  const shows = page.getByRole("region", { name: "Shows" });
  await shows.getByRole("combobox", { name: "Speed" }).selectOption("2×");
  await shows.getByRole("combobox", { name: "Skip forward" }).selectOption("1 minute");
  await expectNoAxeViolations(page);
  await expect(bar(page).getByRole("combobox", { name: "Speed" })).toHaveValue("1.2");
  await bar(page).getByRole("button", { name: "Forward 60 seconds" }).click();
  await untilPlaysFrom(page, 60);
  await followAddress(page, "/library/shows/tide");
  await expect(main(page).getByRole("combobox", { name: "Speed" })).toHaveValue("2");
});

test("marking an Episode as finished changes every list at once", async ({ page }) => {
  await openShow(page);
  await page.getByRole("checkbox", { name: "Unfinished only" }).check();
  await choose(page, "Fog Signal", "Mark as finished");
  await expect(row(page, "Fog Signal")).toHaveCount(0);
  // The button that had it has gone.
  await expect(page.getByRole("heading", { level: 1, name: "The Harbour" })).toBeFocused();
  await expect(row(page, "Ferry Bell")).toBeVisible();
  await page.getByRole("checkbox", { name: "Unfinished only" }).uncheck();
  await expect(row(page, "Fog Signal")).toContainText("Finished");
  await expectNoAxeViolations(page);

  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Library" })
    .click();
  await page.getByRole("tab", { name: "Shows", exact: true }).first().click();
  const unfinished = page
    .getByRole("region", { name: "Unfinished Episodes" })
    .getByRole("listitem");
  await expect(unfinished).toHaveText([/^Slack Water/u, /^Episode 9/u]);
  await followAddress(page, "/library/episodes/fog");
  await choose(page, "Fog Signal", "Mark as unfinished");
  await expect(main(page).getByRole("button", { name: "Play", exact: true })).toBeVisible();
});

test("a new Episode that plays leaves New Episodes, and focus stays on the page", async ({
  page,
}) => {
  await openShow(page);
  await followAddress(page, "/library?medium=podcast&view=new-episodes");
  await button(page, "Play Ferry Bell").press("Enter");
  await expect(bar(page)).toContainText("Ferry BellThe Harbour");
  await expect(row(page, "Ferry Bell")).toHaveCount(0, { timeout: 15_000 });
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
  await expect(row(page, "Episode 10")).toBeVisible();
});
