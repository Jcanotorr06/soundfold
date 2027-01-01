import { expect, type Page, test } from "@playwright/test";

import { openShell, routeNavidrome, signInForShell } from "./signed-in-shell.ts";

import { expectNoAxeViolations } from "./axe.ts";
import { DARK } from "./base-colors.ts";

const elsewhere = (page: Page) =>
  page.getByRole("heading", { name: "Soundfold is open in another tab" });
const useHere = (page: Page) => page.getByRole("button", { name: "Use it here" });
const dark = (page: Page) =>
  page.getByRole("radiogroup", { name: "Theme" }).getByRole("radio", { name: "Dark" });
const openAppearance = async (page: Page) => {
  await openShell(page, "/settings");
  await page.getByRole("link", { name: /^Appearance/u }).click();
};

test("a second tab takes over, and the first can take it back", async ({ context, page }) => {
  await openAppearance(page);
  await expect(dark(page)).toBeVisible();
  const second = await context.newPage();
  await second.goto("/library");
  await expect(elsewhere(second)).toBeVisible();
  await expect(second.getByRole("navigation")).toHaveCount(0);
  await expect(elsewhere(page)).toBeHidden();
  await expectNoAxeViolations(second);

  await useHere(second).press("Enter");
  await expect(second.getByRole("heading", { name: "Sign in again to Navidrome" })).toBeFocused();
  await routeNavidrome(second);
  await signInForShell(second);
  await expect(second.getByRole("heading", { name: "Library" })).toBeFocused();
  await expect(elsewhere(page)).toBeFocused();
  await second.getByRole("link", { name: "Settings" }).click();
  await second.getByRole("link", { name: /^Appearance/u }).click();
  await dark(second).click();

  // Back on the page it was on, with what the other tab set.
  await useHere(page).click();
  await signInForShell(page);
  await expect(dark(page)).toBeChecked();
  await expect(elsewhere(second)).toBeVisible();
});

test("a new tab just opens once the other is closed", async ({ context, page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "All your audio, together." })).toBeVisible();
  await page.close();
  const second = await context.newPage();
  await second.goto("/");
  await expect(second.getByRole("heading", { name: "All your audio, together." })).toBeVisible();
});

test("reloading never mistakes the tab for another one", async ({ page }) => {
  await page.goto("/");
  for (let times = 0; times < 20; times += 1) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- Each reload follows the one before.
    await page.reload();
    // oxlint-disable-next-line eslint/no-await-in-loop -- As above.
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("All your audio, together.");
  }
});

test("coming back from another site opens the app again", async ({ page }) => {
  await page.route("https://elsewhere.test/", (route) =>
    route.fulfill({ contentType: "text/html", body: "<h1>Elsewhere</h1>" }),
  );
  await openShell(page, "/library");
  await expect(page.getByRole("heading", { name: "Library" })).toBeVisible();
  await page.goto("https://elsewhere.test/");
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Sign in again to Navidrome" })).toBeVisible();
  await page.goto("https://elsewhere.test/");
  await page.goto("/library");
  await expect(page.getByRole("heading", { name: "Sign in again to Navidrome" })).toBeVisible();
});

test("the last of two quick takeovers can save", async ({ context, page }) => {
  await openAppearance(page);
  await expect(dark(page)).toBeVisible();
  const slow = await context.newPage();
  const last = await context.newPage();
  for (const tab of [slow, last]) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- Both must find the first tab open.
    await tab.goto("/settings/appearance");
    // oxlint-disable-next-line eslint/no-await-in-loop -- As above.
    await expect(elsewhere(tab)).toBeVisible();
  }
  // Its database stays shut until the last tab has asked for its turn.
  await slow.evaluate(() => {
    const open = indexedDB.open.bind(indexedDB);
    const opened = new Promise((resolve) => addEventListener("let-it-open", resolve));
    indexedDB.open = (name, version) => {
      const request = open(name, version);
      const listen = request.addEventListener.bind(request);
      request.addEventListener = (type: string, listener: EventListener) =>
        listen(type, (event) => void opened.then(() => listener(event)));
      return request;
    };
  });
  await useHere(slow).click();
  await expect(elsewhere(page)).toBeVisible();
  await useHere(last).click();
  await slow.evaluate(() => dispatchEvent(new Event("let-it-open")));
  // It has focus once the slow tab had its turn, and lost it.
  await expect(elsewhere(slow)).toBeFocused();
  await routeNavidrome(last);
  await signInForShell(last);
  await expect(dark(last)).toBeVisible();

  await dark(last).click();
  await expect(dark(last)).toBeChecked();
  await expect(last.getByText("Your settings couldn't be saved.")).toHaveCount(0);
  await useHere(page).click();
  await signInForShell(page);
  await expect(dark(page)).toBeChecked();
});

test("a second tab has the theme that was chosen", async ({ context, page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await openAppearance(page);
  await dark(page).click();
  const second = await context.newPage();
  await second.emulateMedia({ colorScheme: "light" });
  await second.goto("/");
  await expect(elsewhere(second)).toBeVisible();
  await expect(second.locator("body")).toHaveCSS("background-color", DARK.background);
});
