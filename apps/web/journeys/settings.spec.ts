import { chromium, expect, type Page, test } from "@playwright/test";

import { openShell, routeNavidrome, signInForShell } from "./signed-in-shell.ts";

import { expectNoAxeViolations } from "./axe.ts";
import { DARK, LIGHT } from "./base-colors.ts";
import { enlargeText } from "./enlarge-text.ts";

const option = (page: Page, group: string, name: string) =>
  page.getByRole("radiogroup", { name: group }).getByRole("radio", { name });
const background = (page: Page) =>
  page.evaluate(() => getComputedStyle(document.body).backgroundColor);

const choose = async (page: Page, group: string, name: string) => {
  await option(page, group, name).click();
  await expect(option(page, group, name)).toBeChecked();
};

/** A reload in the middle of a save stops it. The browser reads only once earlier saves are done. */
const waitUntilSaved = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const opening = indexedDB.open("soundfold");
        opening.addEventListener("error", () => reject(opening.error ?? new Error("No database.")));
        opening.addEventListener("success", () => {
          const database = opening.result;
          const reading = database.transaction(database.objectStoreNames);
          reading.objectStore("records").count();
          reading.addEventListener("complete", () => {
            database.close();
            resolve();
          });
        });
      }),
  );

test("settings are kept after a reload and in a new tab", async ({ context, page }) => {
  await openShell(page, "/settings");
  await expect(option(page, "Appearance", "Follow the device")).toBeChecked();
  await expect(option(page, "Reduce motion", "Follow the device")).toBeChecked();
  expect(await background(page)).toBe(LIGHT.background);

  await choose(page, "Appearance", "Dark");
  await choose(page, "Reduce motion", "Always on");
  expect(await background(page)).toBe(DARK.background);
  await waitUntilSaved(page);
  await page.reload();
  await signInForShell(page);
  await expect(option(page, "Appearance", "Dark")).toBeChecked();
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
  await openShell(page, "/settings");
  await choose(page, "Appearance", "Light");
  expect(await background(page)).toBe(LIGHT.background);
  await choose(page, "Appearance", "Follow the device");
  expect(await background(page)).toBe(DARK.background);
});

test("a saved theme is there at once, without melting into it", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "no-preference" });
  await openShell(page, "/settings");
  await choose(page, "Appearance", "Dark");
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
  await expect(option(page, "Appearance", "Dark")).toBeChecked();
  const seen = await page.evaluate(() => (globalThis as unknown as { seen: Array<string> }).seen);
  expect(new Set(seen)).toEqual(new Set([DARK.background]));
});

test("the arrow keys choose, and the page passes axe with text at 200%", async ({ page }) => {
  await openShell(page, "/settings");
  await option(page, "Appearance", "Follow the device").focus();
  await page.keyboard.press("ArrowDown");
  await expect(option(page, "Appearance", "Light")).toBeChecked();
  await page.keyboard.press("ArrowDown");
  await expect(option(page, "Appearance", "Dark")).toBeChecked();
  await choose(page, "Appearance", "Follow the device");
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
  await openShell(page, "/settings");
  await choose(page, "Appearance", "Dark");
  await waitUntilSaved(page);
  const closed = first.waitForEvent("close");
  const devTools = await first.newCDPSession(page);
  devTools.send("Browser.crash").catch(() => {});
  await closed;

  const second = await chromium.launchPersistentContext(profile, baseURL ? { baseURL } : {});
  const again = await second.newPage();
  await routeNavidrome(again);
  await again.goto("/settings");
  await signInForShell(again);
  await expect(option(again, "Appearance", "Dark")).toBeChecked();
  await second.close();
});

test("the app opens and settings work when the browser refuses storage", async ({ page }) => {
  // A sandboxed page is one that the browser itself refuses storage and locks.
  await page.route("**/*", async (route) => {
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
  await openShell(page, "/settings");
  await expect(page.getByRole("status")).toContainText("couldn't be saved");
  await choose(page, "Appearance", "Dark");
  expect(await background(page)).toBe(DARK.background);
  await openShell(page, "/settings");
  await expect(option(page, "Appearance", "Follow the device")).toBeChecked();
});

test("the app opens after its storage was cleared, and saves again", async ({ page }) => {
  await openShell(page, "/settings");
  await choose(page, "Appearance", "Dark");
  await waitUntilSaved(page);
  // As when the listener clears the site's data while the app is open.
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        indexedDB.deleteDatabase("soundfold").addEventListener("success", () => resolve());
      }),
  );
  await choose(page, "Appearance", "Light");
  await waitUntilSaved(page);
  await expect(page.getByRole("status")).toBeEmpty();
  await openShell(page, "/settings");
  await expect(option(page, "Appearance", "Light")).toBeChecked();
});
