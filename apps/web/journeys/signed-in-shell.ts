import { expect, type Page } from "@playwright/test";

import { answerAsNavidrome } from "./made-up-library.ts";

const address = "https://navidrome.test";

/** Most journeys use a made-up library. The sign-in journeys use the real fixtures. */
export async function routeNavidrome(page: Page) {
  await page.route(`${address}/rest/**`, answerAsNavidrome);
}

export async function signInForShell(page: Page) {
  await page.getByRole("textbox", { name: "Server address" }).fill(address);
  await page.getByLabel("API key (recommended)").fill("made-up-key");
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
}

export async function openShell(page: Page, path = "/") {
  await routeNavidrome(page);
  await page.goto("/");
  await signInForShell(page);
  if (path === "/nowhere") {
    // Follow an invalid URL within this document, so its in-memory credentials still exist.
    await page.evaluate(() => {
      const state: unknown = history.state;
      history.pushState(state, "", "/nowhere");
      dispatchEvent(new PopStateEvent("popstate", { state }));
    });
  } else if (path !== "/") {
    await page.getByRole("navigation", { name: "Main" }).locator(`a[href="${path}"]`).click();
  }
}
