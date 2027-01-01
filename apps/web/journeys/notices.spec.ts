import { expect, type Page, test } from "@playwright/test";

import { expectNoAxeViolations } from "./axe.ts";
import { enlargeText } from "./enlarge-text.ts";
import { pressTimes } from "./keyboard.ts";

// Which notice shows, and for how long, is tested in packages/core. This checks the strip itself, with
// a clock that the test controls.

const strip = (page: Page) => page.locator("[aria-live=polite][aria-atomic=true]");
const press = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).click();
const undo = (page: Page) => page.getByRole("button", { name: "Undo" });

/** Lets the test decide how much time goes by. */
const stopClock = (page: Page) => page.clock.pauseAt(Date.now() + 60_000);

test.beforeEach(async ({ page }) => {
  await page.goto("/notices/");
  await expect(page.getByRole("heading", { name: "notices" })).toBeVisible();
});

test("a failure waits for Undo, and neither takes focus", async ({ page }) => {
  await stopClock(page);
  await expect(strip(page)).toBeEmpty();
  await press(page, "replace");
  await press(page, "skip");
  await expect(strip(page)).toContainText("Queue replaced");
  await expect(page.getByRole("button", { name: "skip" })).toBeFocused();
  await page.clock.runFor(10_000);
  await expect(strip(page)).toHaveText("Skipped “halogen”: the file can't be played");
  await expect(page.getByRole("button", { name: "skip" })).toBeFocused();
});

test("Undo stays while it has the pointer", async ({ page }) => {
  await stopClock(page);
  await press(page, "replace");
  await page.clock.runFor(8000);
  await strip(page).getByText("Queue replaced").hover();
  await page.clock.runFor(60_000);
  await expect(undo(page)).toBeVisible();
  await page.getByRole("heading", { name: "notices" }).hover();
  await page.clock.runFor(1500);
  await expect(undo(page)).toBeVisible();
  await page.clock.runFor(500);
  await expect(strip(page)).toBeEmpty();
});

test("F6 reaches Undo, which stays while it has focus and then gives it back", async ({ page }) => {
  await stopClock(page);
  await press(page, "replace");
  await page.keyboard.press("F6");
  await expect(undo(page)).toBeFocused();
  await page.clock.runFor(60_000);
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("taken")).toHaveText("undone");
  await expect(strip(page)).toBeEmpty();
  await expect(page.getByRole("button", { name: "replace" })).toBeFocused();
});

test("a notice stays on other pages, and a dismissed failure isn't repeated", async ({ page }) => {
  await press(page, "skip");
  await page.getByRole("link", { name: "Library" }).click();
  await expect(strip(page)).toContainText("Skipped");
  await page.goBack();
  await press(page, "Dismiss");
  await press(page, "skip");
  await expect(strip(page)).toBeEmpty();
  await press(page, "clear");
  await press(page, "skip");
  await expect(strip(page)).toContainText("Skipped");
});

test("the strip sits just above the bottom bar, with text at 200%", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await enlargeText(page);
  await press(page, "skip");
  const notice = await page.getByText("Skipped").boundingBox();
  const bar = await page.getByRole("navigation").boundingBox();
  if (!notice || !bar) throw new Error("Both are on the screen.");
  expect(notice.y + notice.height).toBeLessThanOrEqual(bar.y);
  expect(bar.y - notice.y - notice.height).toBeLessThan(150);
  expect(bar.y + bar.height).toBeLessThanOrEqual(640);
  expect(notice.y).toBeGreaterThanOrEqual(0);
  await expect(page.getByRole("button", { name: "Dismiss" })).toBeInViewport({ ratio: 1 });
});

test("going to the strip doesn't scroll the page", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 640 });
  await press(page, "skip");
  await page.keyboard.press("F6");
  await expect(page.getByRole("button", { name: "Dismiss" })).toBeFocused();
  expect(await page.evaluate(() => scrollY)).toBe(0);
});

for (const size of ["100%", "200%"]) {
  test(`what has focus is never behind the strip, with text at ${size}`, async ({
    browserName,
    page,
  }) => {
    test.skip(
      browserName === "webkit",
      "No key reaches buttons in Playwright's WebKit on Windows.",
    );
    await page.setViewportSize({ width: 390, height: 844 });
    if (size === "200%") await enlargeText(page);
    await press(page, "skip");
    // Past clear, then to the last of the 12 below it.
    await pressTimes(page, "Tab", 13);
    const button = page.getByRole("button", { name: "12", exact: true });
    await expect(button).toBeFocused();
    const [focused, notice] = await Promise.all([button.boundingBox(), strip(page).boundingBox()]);
    if (!focused || !notice) throw new Error("Both are on the screen.");
    expect(focused.y + focused.height).toBeLessThanOrEqual(notice.y);
  });
}

test("a newer notice doesn't replace the one with focus", async ({ page }) => {
  await press(page, "move");
  await page.keyboard.press("F6");
  // As a failure would, while the listener's hands are on the strip.
  await page.getByRole("button", { name: "skip" }).dispatchEvent("click");
  await expect(page.getByRole("button", { name: "Go back" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("taken")).toHaveText("back");
  await expect(strip(page)).toContainText("Skipped");
});

test("notices pass axe", async ({ page }) => {
  await press(page, "skip");
  await expectNoAxeViolations(page);
  await press(page, "replace");
  // Its time limit stops, so it stays for the whole check.
  await page.keyboard.press("F6");
  await expectNoAxeViolations(page);
});
