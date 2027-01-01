import { expect, type Page, test } from "@playwright/test";

import { expectNoAxeViolations } from "./axe.ts";
import { madeUpFlac } from "./made-up-audio.ts";
import {
  loseProgress,
  type MadeUpBook,
  routeAudiobookshelf,
  signInForBooks,
} from "./made-up-books.ts";
import { followAddress, sourceCard } from "./signed-in-shell.ts";
import { waitUntilSaved } from "./wait-until-saved.ts";

// Playwright's WebKit for Windows has no FLAC.
test.skip(
  ({ browserName }) => browserName === "webkit" && process.platform === "win32",
  "This WebKit has no FLAC.",
);

const sound = { file: madeUpFlac(440, 120), contentType: "audio/flac" };
const slackWater: MadeUpBook = {
  id: "slack-water",
  libraryId: "main",
  title: "Slack Water",
  authors: ["Ana Núñez"],
  chapters: [
    { start: 0, title: "The pilot" },
    { start: 40, title: "The lock" },
    { start: 80, title: "" },
  ],
  duration: 120,
  // On another device.
  currentTime: 65,
  audio: sound,
};
const spareRope: MadeUpBook = {
  id: "spare-rope",
  libraryId: "main",
  title: "Spare Rope",
  authors: ["Ben Ode"],
  duration: 120,
  audio: sound,
};

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const main = (page: Page) => page.getByRole("main");
const bar = (page: Page) => page.getByRole("region", { name: "Player" });
const line = (page: Page) => page.getByRole("slider", { name: "Position" });
const speed = (page: Page) => page.getByRole("combobox", { name: "Speed" });
const chapters = (page: Page) => page.getByRole("region", { name: "Chapters" });
const chapter = (page: Page, name: RegExp) => chapters(page).getByRole("button", { name });
const position = async (page: Page) => Number(await line(page).inputValue());
/** Waits until it plays there, within a few seconds. */
const untilPlaysFrom = (page: Page, seconds: number) =>
  expect
    .poll(async () => (await position(page)) - seconds, { intervals: [100] })
    .toBeGreaterThanOrEqual(1);

async function openBook(page: Page, id: string) {
  await followAddress(page, `/library/books/${id}`);
}

async function openLibrary(page: Page) {
  await routeAudiobookshelf(page, [slackWater, spareRope]);
  await page.goto("/");
  await sourceCard(page, "Audiobookshelf").click();
  await signInForBooks(page);
  // Signing in for the first time ends on Home, with the Book that was played last on another device.
  await expect(button(page, "Resume Slack Water")).toBeVisible();
}

test("a Book resumes, with its Chapters, its speed and its own Place", async ({ page }) => {
  await openLibrary(page);
  await openBook(page, "spare-rope");
  // The bar has one too, for the Book from the other device.
  await main(page).getByRole("button", { name: "Play", exact: true }).click();
  await expect(bar(page)).toContainText("Spare RopeBen Ode");
  await untilPlaysFrom(page, 0);
  // It has no Chapters to list.
  await expect(button(page, "Chapters")).toHaveCount(0);

  await openBook(page, "slack-water");
  await button(page, "Resume").press("Enter");
  // It was heard on another device, so it goes back 30 seconds.
  await expect(bar(page)).toContainText("Slack WaterThe pilot");
  await untilPlaysFrom(page, 35);
  expect(await position(page)).toBeLessThan(45);
  await expect(page.locator("[data-slot=arches] path").first()).toHaveAttribute(
    "d",
    /^M0 21(A[\d.]+ 18 0 0 1 [\d.]+ 21){3}$/u,
  );
  await button(page, "Chapters").click();
  await expect(chapters(page).getByRole("listitem")).toHaveCount(3);
  await expectNoAxeViolations(page);
  await button(page, "Close the Chapters").click();
  await expect(button(page, "Chapters")).toBeFocused();

  await page.getByRole("link", { name: "Open the player" }).click();
  await button(page, "Chapters").press("Enter");
  await chapter(page, /^Chapter 3/u).press("Enter");
  await untilPlaysFrom(page, 80);
  await expect(chapter(page, /^Chapter 3/u)).toHaveAttribute("aria-current", "true");
  await expect(page.getByText("You moved to another Chapter")).toBeVisible();
  await expectNoAxeViolations(page);
  await button(page, "Go back").click();
  await expect.poll(() => position(page)).toBeLessThan(60);

  await speed(page).selectOption("1.5×");
  await button(page, "Pause").click();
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
  await expect(page.getByRole("main")).toContainText("Slack Water");
  await expect(speed(page)).toHaveValue("1.5");
  expect(Math.abs((await position(page)) - left)).toBeLessThanOrEqual(1);
  await button(page, "Close the player").click();
  await openBook(page, "slack-water");
  await button(page, "Resume").click();
  await untilPlaysFrom(page, left);

  await openBook(page, "spare-rope");
  await button(page, "Resume").click();
  await expect(speed(page)).toHaveValue("1");
  await expect.poll(() => position(page)).toBeLessThan(15);
});

test("a Place that the server didn't take is offered on the Book's page and in the player", async ({
  page,
}) => {
  await openLibrary(page);
  const keepAgain = await loseProgress(page);
  const offer = main(page).getByRole("button", { name: "Resume from this device" });
  const places = main(page).getByText(/^This device: 0:\d\d\. Server: 1:05\.$/u);
  const resume = main(page).getByRole("button", { name: "Resume", exact: true });

  await openBook(page, "slack-water");
  await expect(resume).toBeVisible();
  await expect(offer).toHaveCount(0);
  await resume.click();
  // The bar already has it, at the server's Place.
  await expect.poll(() => position(page)).toBeLessThan(60);
  await untilPlaysFrom(page, 35);
  await button(page, "Pause").first().click();
  await expect(offer).toBeVisible();
  await expect(places).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: /\S/u })).toHaveCount(0);
  await expectNoAxeViolations(page);

  await page.getByRole("link", { name: "Open the player" }).click();
  await expect(offer).toBeVisible();
  await expect(places).toBeVisible();
  await expectNoAxeViolations(page);

  await keepAgain();
  await offer.press("Enter");
  await expect(offer).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
  await untilPlaysFrom(page, 30);
  // The server's own Place is further on.
  expect(await position(page)).toBeLessThan(60);
  await button(page, "Pause").click();
  await openBook(page, "slack-water");
  await expect(resume).toBeVisible();
  await expect(offer).toHaveCount(0);
});

test("Settings have the speed and the skip lengths of Books", async ({ page }) => {
  await openLibrary(page);
  await openBook(page, "spare-rope");
  await main(page).getByRole("button", { name: "Play", exact: true }).click();
  await untilPlaysFrom(page, 0);
  await followAddress(page, "/settings/books");
  const books = main(page);
  await books.getByRole("combobox", { name: "Speed" }).selectOption("1.2×");
  await books.getByRole("combobox", { name: "Skip back" }).selectOption("5 seconds");
  await books.getByRole("combobox", { name: "Skip forward" }).selectOption("1 minute");
  await expectNoAxeViolations(page);
  await expect(bar(page).getByRole("combobox", { name: "Speed" })).toHaveValue("1.2");
  await bar(page).getByRole("button", { name: "Forward 60 seconds" }).click();
  await untilPlaysFrom(page, 60);
  await bar(page).getByRole("button", { name: "Back 5 seconds" }).click();
  await page.getByRole("link", { name: "Back to Settings" }).click();
  await expect(page.getByRole("link", { name: /^Books/u })).toContainText(
    "1.2× · 5 s back, 1 min forward",
  );
  const goesBack = page.getByRole("switch", { name: "Go back a little when resuming" });
  await expect(goesBack).toBeChecked();
  await goesBack.press("Space");
  await expect(goesBack).not.toBeChecked();
  await waitUntilSaved(page);
  await page.reload();
  await signInForBooks(page);
  await expect(goesBack).not.toBeChecked();
  await page.getByRole("link", { name: /^Books/u }).click();
  await expect(books.getByRole("combobox", { name: "Skip back" })).toHaveValue("5");
});
