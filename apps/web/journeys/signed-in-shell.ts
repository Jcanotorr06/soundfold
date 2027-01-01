import { expect, type Page } from "@playwright/test";

import { answerAsNavidrome, type Library, makeLibrary } from "./made-up-library.ts";

const address = "https://navidrome.test";

/** Most journeys use a made-up library. The sign-in journeys use the real fixtures. */
export async function routeNavidrome(page: Page, library: Library = makeLibrary()) {
  await page.route(`${address}/rest/**`, (route) => answerAsNavidrome(route, library));
}

/** The welcome's card for a server. */
export const sourceCard = (page: Page, name: "Navidrome" | "Audiobookshelf") =>
  page.getByRole("button", { name: new RegExp(`^${name} `, "u") });

export async function signInForShell(page: Page, server = address, key = "made-up-key") {
  const field = page.getByRole("textbox", { name: "Server address" });
  const card = sourceCard(page, "Navidrome");
  // A browser that remembers the account goes straight to its form.
  await expect(field.or(card)).toBeVisible();
  if (await card.isVisible()) await card.click();
  await field.fill(server);
  await page.getByLabel("API key", { exact: true }).fill(key);
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  if (server.startsWith("http:")) {
    await page.getByRole("checkbox", { name: "my local server" }).check();
    await page.getByRole("button", { name: "Connect", exact: true }).click();
  }
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
}

/** Opens a page that nothing links to within this document, so its in-memory credentials still exist. */
export async function followAddress(page: Page, path: string) {
  await page.evaluate((target) => {
    const state: unknown = history.state;
    history.pushState(state, "", target);
    dispatchEvent(new PopStateEvent("popstate", { state }));
  }, path);
}

export async function openShell(page: Page, path = "/", library?: Library) {
  await routeNavidrome(page, library);
  await page.goto("/");
  await signInForShell(page);
  if (path === "/nowhere") {
    await followAddress(page, path);
  } else if (path !== "/") {
    await page.getByRole("navigation", { name: "Main" }).locator(`a[href="${path}"]`).click();
  }
}
