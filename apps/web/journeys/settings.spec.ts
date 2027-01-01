import { chromium, expect, type Page, test } from "@playwright/test";

import { connectBooks, routeAudiobookshelf, signInForBooks } from "./made-up-books.ts";
import {
  followAddress,
  openShell,
  routeNavidrome,
  signInForShell,
  sourceRow,
} from "./signed-in-shell.ts";

import { expectNoAxeViolations } from "./axe.ts";
import { DARK, LIGHT } from "./base-colors.ts";
import { brokenWords, enlargeText } from "./enlarge-text.ts";
import { waitUntilSaved } from "./wait-until-saved.ts";

const option = (page: Page, group: string, name: string) =>
  page.getByRole("radiogroup", { name: group }).getByRole("radio", { name });
const background = (page: Page) =>
  page.evaluate(() => getComputedStyle(document.body).backgroundColor);

const choose = async (page: Page, group: string, name: string) => {
  await option(page, group, name).click();
  await expect(option(page, group, name)).toBeChecked();
};
const openAppearance = async (page: Page) => {
  await openShell(page, "/settings");
  await page.getByRole("link", { name: /^Appearance/u }).click();
};

test("About identifies the build and links to its shipped licences", async ({ page, request }) => {
  await openShell(page, "/settings");
  await page.getByRole("link", { name: /^About Version \d/u }).focus();
  await page.keyboard.press("Enter");
  const heading = page.getByRole("heading", { name: "About", exact: true });
  await expect(heading).toBeFocused();
  await expect(page.getByText(/^Version \d+\.\d+\.\d+/u)).toBeVisible();
  await expect(page.getByText(/GPL-3\.0-or-later/u)).toBeVisible();
  await expect(page.getByText(/Apple App Store/u)).toBeVisible();
  await expect(page.getByRole("link", { name: "View source code" })).toHaveAttribute(
    "href",
    "https://github.com/Jcanotorr06/soundfold",
  );
  const address = await page
    .getByRole("link", { name: "Third-party licences" })
    .getAttribute("href");
  const response = await request.get(address ?? "");
  expect(response.ok()).toBe(true);
  const licences = await response.text();
  for (const name of [
    "commissioner",
    "mona-sans",
    "Phosphor Icons",
    "shadcn/ui",
    "hls.js",
    "url-toolkit",
    "rolldown",
  ]) {
    expect(licences).toContain(name);
  }
  expect(licences).not.toContain("@playwright/test");
  await expectNoAxeViolations(page);
});

test("settings are kept after a reload and in a new tab", async ({ context, page }) => {
  await openAppearance(page);
  await expect(option(page, "Theme", "System")).toBeChecked();
  await expect(option(page, "Reduce motion", "Follow the device")).toBeChecked();
  expect(await background(page)).toBe(LIGHT.background);

  await choose(page, "Theme", "Dark");
  await choose(page, "Reduce motion", "Always on");
  expect(await background(page)).toBe(DARK.background);
  await waitUntilSaved(page);
  await page.reload();
  await signInForShell(page);
  await expect(option(page, "Theme", "Dark")).toBeChecked();
  await expect(option(page, "Reduce motion", "Always on")).toBeChecked();
  expect(await background(page)).toBe(DARK.background);

  await page.close();
  const next = await context.newPage();
  await next.goto("/");
  await expect(next.getByRole("heading", { level: 1 })).toBeVisible();
  expect(await background(next)).toBe(DARK.background);
});

test("light stays light on a dark device, and following it goes back", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await openAppearance(page);
  await choose(page, "Theme", "Light");
  expect(await background(page)).toBe(LIGHT.background);
  await choose(page, "Theme", "System");
  expect(await background(page)).toBe(DARK.background);
});

test("a saved theme is there at once, without melting into it", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "no-preference" });
  await openAppearance(page);
  await choose(page, "Theme", "Dark");
  await waitUntilSaved(page);
  await page.addInitScript(() => {
    const seen: Array<string> = [];
    Object.assign(globalThis, { seen });
    new MutationObserver(() => {
      if (document.querySelector("h1")) seen.push(getComputedStyle(document.body).backgroundColor);
    }).observe(document, { childList: true, subtree: true });
  });
  await page.reload();
  await signInForShell(page);
  await expect(option(page, "Theme", "Dark")).toBeChecked();
  const seen = await page.evaluate(() => (globalThis as unknown as { seen: Array<string> }).seen);
  expect(new Set(seen)).toEqual(new Set([DARK.background]));
});

test("the arrow keys choose, and the page passes axe with text at 200%", async ({ page }) => {
  await openAppearance(page);
  await option(page, "Theme", "System").focus();
  await page.keyboard.press("ArrowDown");
  await expect(option(page, "Theme", "Light")).toBeChecked();
  await page.keyboard.press("ArrowDown");
  await expect(option(page, "Theme", "Dark")).toBeChecked();
  await choose(page, "Theme", "System");
  await expectNoAxeViolations(page);

  await page.setViewportSize({ width: 320, height: 640 });
  await enlargeText(page);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBe(0);
});

test("settings are kept after the browser is killed", async ({
  baseURL,
  browserName,
}, testInfo) => {
  test.skip(browserName !== "chromium", "The other browsers have no command that crashes them.");
  const profile = testInfo.outputPath("profile");
  const first = await chromium.launchPersistentContext(profile, baseURL ? { baseURL } : {});
  const page = await first.newPage();
  await openAppearance(page);
  await choose(page, "Theme", "Dark");
  await waitUntilSaved(page);
  const closed = first.waitForEvent("close");
  const devTools = await first.newCDPSession(page);
  devTools.send("Browser.crash").catch(() => {});
  await closed;

  const second = await chromium.launchPersistentContext(profile, baseURL ? { baseURL } : {});
  const again = await second.newPage();
  await routeNavidrome(again);
  await again.goto("/settings/appearance");
  await signInForShell(again);
  await expect(option(again, "Theme", "Dark")).toBeChecked();
  await second.close();
});

test("the app opens and settings work when the browser refuses storage", async ({ page }) => {
  // A sandboxed page is one that the browser itself refuses storage and locks. WebKit also offers
  // the page's own blob: addresses here, which Playwright can't fetch.
  await page.route(/^http/u, async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      headers: {
        ...response.headers(),
        "access-control-allow-origin": "*",
        "content-security-policy": "sandbox allow-scripts allow-forms",
      },
    });
  });
  await openAppearance(page);
  await expect(page.getByRole("status")).toContainText("couldn't be saved");
  await choose(page, "Theme", "Dark");
  expect(await background(page)).toBe(DARK.background);
  await openAppearance(page);
  await expect(option(page, "Theme", "System")).toBeChecked();
});

test("the app opens after its storage was cleared, and saves again", async ({ page }) => {
  await openAppearance(page);
  await choose(page, "Theme", "Dark");
  await waitUntilSaved(page);
  // As when the listener clears the site's data while the app is open.
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        indexedDB.deleteDatabase("soundfold").addEventListener("success", () => resolve());
      }),
  );
  await choose(page, "Theme", "Light");
  await waitUntilSaved(page);
  await expect(page.getByRole("status")).toBeEmpty();
  await openAppearance(page);
  await expect(option(page, "Theme", "Light")).toBeChecked();
});

test("a narrow window opens Settings from Home, which say what is set and lead back", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await routeAudiobookshelf(page);
  await openShell(page);
  const row = (name: string) => page.getByRole("link", { name });
  const backToSettings = row("Back to Settings");
  await row("Settings").click();
  await expect(sourceRow(page, "Navidrome", "Connected$")).toBeVisible();
  await expect(row("Music ReplayGain: Automatic")).toBeVisible();
  // Nothing plays Books or Shows yet.
  await expect(page.getByRole("link", { name: /^(?:Books|Shows)/u })).toHaveCount(0);
  await expect(page.getByRole("switch")).toHaveCount(0);

  await row("Appearance System").click();
  await expect(page.getByRole("heading", { name: "Appearance" })).toBeFocused();
  await choose(page, "Theme", "Dark");
  await choose(page, "Reduce motion", "Always on");
  await backToSettings.click();
  await expect(row("Appearance Dark · Reduced motion")).toBeVisible();
  await row("Music ReplayGain: Automatic").click();
  await choose(page, "ReplayGain", "Off");
  await backToSettings.click();
  await expect(row("Music ReplayGain: Off")).toBeVisible();

  await sourceRow(page, "Audiobookshelf", "Not connected$").click();
  await expect(page.getByRole("heading", { name: "Connect Audiobookshelf" })).toBeFocused();
  await page.getByRole("button", { name: "Back to Settings" }).click();
  await expect(page.getByRole("heading", { name: "Settings" })).toBeFocused();
  await sourceRow(page, "Audiobookshelf").click();
  await signInForBooks(page);
  await expect(sourceRow(page, "Audiobookshelf", "Connected$")).toBeVisible();
  // A screen reader hears the lengths in full.
  await expect(row("Shows 1× · 15 seconds back, 30 seconds forward")).toBeVisible();
  await expect(page.getByRole("switch")).toBeChecked();
  await expectNoAxeViolations(page);
  await row("Back to Home").click();
  await expect(row("Settings")).toBeVisible();
});

test("large text breaks no word of Settings", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await routeAudiobookshelf(page);
  await openShell(page, "/");
  await connectBooks(page);
  for (const one of ["", "/appearance", "/music", "/books", "/audiobookshelf", "/about"]) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- One page at a time.
    await followAddress(page, `/settings${one}`);
    // oxlint-disable-next-line eslint/no-await-in-loop -- As above.
    await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
    // oxlint-disable-next-line eslint/no-await-in-loop -- As above.
    await enlargeText(page);
    // An address has nowhere else to break.
    // oxlint-disable-next-line eslint/no-await-in-loop -- As above.
    const broken = (await brokenWords(page)).filter((word) => !word.startsWith("https:"));
    expect(broken, `on /settings${one}`).toEqual([]);
  }
});

test("a wide window has Settings in one column in the middle", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openShell(page, "/settings");
  await expect(page.getByRole("link", { name: "Back to Home" })).toBeHidden();
  const column = await page.getByRole("link", { name: /^Appearance/u }).boundingBox();
  expect(column?.width).toBeLessThan(700);
  expect((column?.x ?? 0) + (column?.width ?? 0) / 2).toBeCloseTo(640, -1);
});
