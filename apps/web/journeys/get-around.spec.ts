import { expect, type Page, test } from "@playwright/test";

import { openShell, signInForShell } from "./signed-in-shell.ts";

import { expectNoAxeViolations } from "./axe.ts";
import { enlargeText } from "./enlarge-text.ts";
import { pressTimes } from "./keyboard.ts";

const pages = [
  { link: "Library", address: "/library", heading: "Library" },
  { link: "Search", address: "/search", heading: "Search" },
  { link: "Settings", address: "/settings", heading: "Settings" },
  { link: "Home", address: "/", heading: "Welcome to Soundfold" },
];
const NARROW = { width: 390, height: 844 };

const navigation = (page: Page) => page.getByRole("navigation", { name: "Main" });
const heading = (page: Page, name: string) => page.getByRole("heading", { level: 1, name });
const middleOf = async (page: Page) => {
  const box = await navigation(page).boundingBox();
  return box ? box.y + box.height / 2 : Number.NaN;
};

for (const { link, address, heading: name } of pages) {
  test(`${link} opens from its link, after a reload, and with text at 200%`, async ({ page }) => {
    await openShell(page, link === "Home" ? "/library" : "/");
    const current = navigation(page).locator("[aria-current]");
    await navigation(page).getByRole("link", { name: link }).click();
    await expect(page).toHaveURL(address);
    await expect(page).toHaveTitle(`${link} · Soundfold`);
    await expect(current).toHaveText(link);
    // So that a screen reader says where the listener is now.
    await expect(heading(page, name)).toBeFocused();

    await page.reload();
    await signInForShell(page);
    await expect(current).toHaveText(link);
    await expect(heading(page, name)).toBeVisible();
    await expectNoAxeViolations(page);

    await page.setViewportSize({ width: 320, height: 640 });
    await enlargeText(page);
    const tooWide = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(tooWide).toBe(0);
  });
}

test("the back and forward buttons work", async ({ page }) => {
  await openShell(page, "/");
  await navigation(page).getByRole("link", { name: "Library" }).click();
  await expect(heading(page, "Library")).toBeFocused();
  await navigation(page).getByRole("link", { name: "Search" }).click();
  await expect(heading(page, "Search")).toBeFocused();
  await page.goBack();
  await expect(heading(page, "Library")).toBeFocused();
  await page.goBack();
  await expect(heading(page, "Welcome to Soundfold")).toBeFocused();
  await page.goForward();
  await expect(heading(page, "Library")).toBeFocused();
});

test("navigation is at the top, or at the bottom of a narrow window", async ({ page }) => {
  await openShell(page, "/");
  expect(await middleOf(page)).toBeLessThan(100);

  await page.setViewportSize(NARROW);
  await expect.poll(() => middleOf(page)).toBeGreaterThan(NARROW.height - 100);
  await expect(navigation(page).getByRole("link")).toHaveText(["Home", "Library", "Search"]);
  await expect(navigation(page).locator("svg")).toHaveCount(3);
  await page.getByRole("link", { name: "Settings" }).click();
  await expect(heading(page, "Settings")).toBeVisible();
  await expectNoAxeViolations(page);
});

test("Ctrl+K opens Search, and only the keyboard gets around", async ({ browserName, page }) => {
  await openShell(page, "/library");
  await expect(heading(page, "Library")).toBeVisible();
  await page.keyboard.press("Control+k");
  await expect(page).toHaveURL("/search");
  // Ready to type.
  await expect(page.getByRole("searchbox")).toBeFocused();

  const home = navigation(page).getByRole("link", { name: "Home" });
  // Safari reaches links with Option+Tab, but no key does in Playwright's WebKit on Windows.
  if (browserName === "webkit") await home.focus();
  // Settings, Search, Library, then Home.
  else await pressTimes(page, "Shift+Tab", 4);
  await expect(home).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(heading(page, "Welcome to Soundfold")).toBeFocused();
});
