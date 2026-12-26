import { expect, test, type Page } from "@playwright/test";

import { expectNoAxeViolations } from "./axe.ts";
import { routeNavidrome, signInForShell } from "./signed-in-shell.ts";

const address = "http://127.0.0.1:14378";
const listener = { username: "fixture", password: "soundfold-test" };

async function fillSignIn(page: Page) {
  await page.getByRole("textbox", { name: "Server address" }).fill(address);
  await page.getByLabel("Username").fill(listener.username);
  await page.getByLabel("Password", { exact: true }).fill(listener.password);
  const connect = page.getByRole("button", { name: "Connect", exact: true });
  await connect.click();
  await page.getByRole("checkbox", { name: /confirm that http:/i }).check();
  await connect.click();
}

test("refuses Audiobookshelf before v3", async ({ page }) => {
  const respond = Promise.withResolvers<void>();
  await page.route(`${address}/status`, async (route) => {
    await respond.promise;
    await route.fulfill({
      json: { app: "audiobookshelf", serverVersion: "2.33.0" },
      headers: { "access-control-allow-origin": "*" },
    });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Connect Audiobookshelf" }).press("Enter");
  await fillSignIn(page);
  try {
    await expect(page.getByRole("button", { name: "Connect Navidrome" })).toBeDisabled();
  } finally {
    respond.resolve();
  }
  await expect(page.getByRole("alert")).toContainText("Audiobookshelf v3 or later");
});

test("connects Audiobookshelf first or from Settings with its exact browser origin", async ({
  page,
  request,
  baseURL,
  browserName,
}) => {
  test.skip(
    process.env.SOUNDFOLD_SOURCE_FIXTURES !== "1",
    "Start the Docker fixture to run this journey.",
  );
  test.skip(
    browserName !== "chromium",
    "The fixture origin settings are shared by browser workers.",
  );
  if (!baseURL) throw new Error("The journey needs a browser origin.");
  const origin = new URL(baseURL).origin;
  const login = await request.post(`${address}/login`, {
    data: { ...listener, username: "fixture-admin" },
  });
  expect(login.ok()).toBe(true);
  const reply = (await login.json()) as {
    user: { accessToken: string };
    serverSettings: { allowedOrigins: string[] };
  };
  const original = reply.serverSettings.allowedOrigins;
  const otherOrigins = original.filter((entry) => entry !== origin);
  const setAllowedOrigins = async (allowedOrigins: string[]) => {
    const response = await request.patch(`${address}/api/settings`, {
      headers: { Authorization: `Bearer ${reply.user.accessToken}` },
      data: { allowedOrigins },
    });
    expect(response.ok()).toBe(true);
  };

  try {
    await setAllowedOrigins(otherOrigins);
    await page.clock.install();
    await page.goto("/");
    await page.getByRole("button", { name: "Connect Audiobookshelf" }).press("Enter");
    await expect(page.getByRole("heading", { name: "Connect a Source" })).toBeFocused();
    await expectNoAxeViolations(page);
    await fillSignIn(page);
    const alert = page.getByRole("alert");
    await expect(alert).toContainText("allowedOrigins");
    await expect(alert).toContainText(origin);

    await setAllowedOrigins([...otherOrigins, origin]);
    await page.getByRole("button", { name: "Connect", exact: true }).press("Enter");
    await expect(page.getByText("Audiobooks", { exact: true })).toBeVisible();
    await expect(page.getByText("Podcasts", { exact: true })).toBeVisible();
    await expect(page.getByText("Music", { exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Connect Navidrome" })).toHaveCount(0);
    const refreshed = page.waitForResponse(
      (response) =>
        response.url() === `${address}/auth/refresh` && response.request().method() === "POST",
    );
    await page.clock.fastForward("01:01:00");
    expect((await refreshed).ok()).toBe(true);
    await expect(page.getByText("Audiobooks", { exact: true })).toBeVisible();

    await page.getByRole("link", { name: "Settings" }).first().press("Enter");
    await expect(page.getByText("Audiobookshelf · fixture")).toBeVisible();
    await expect(page.getByRole("button", { name: "Connect Navidrome" })).toBeVisible();

    await page.reload();
    await expect(page.getByRole("heading", { name: "Sign in again" })).toBeVisible();
    await expect(page.getByLabel("Username")).toHaveValue(listener.username);
    await expect(page.getByLabel("Password", { exact: true })).toHaveValue("");

    // This context has no remembered Source, so Navidrome can be the first connection.
    const other = await page.context().browser()?.newPage();
    if (!other) throw new Error("The journey needs a second browser context.");
    try {
      await routeNavidrome(other);
      await other.goto(baseURL);
      await signInForShell(other);
      await expect(other.getByText("Audiobooks", { exact: true })).toHaveCount(0);
      await other.getByRole("link", { name: "Settings" }).first().press("Enter");
      await other.getByRole("button", { name: "Connect Audiobookshelf" }).press("Enter");
      await fillSignIn(other);
      await expect(other.getByText("Audiobookshelf · fixture")).toBeVisible();
      await other.getByRole("link", { name: "Home" }).first().press("Enter");
      await expect(other.getByText("Music", { exact: true })).toBeVisible();
      await expect(other.getByText("Audiobooks", { exact: true })).toBeVisible();
      await expect(other.getByText("Podcasts", { exact: true })).toBeVisible();
    } finally {
      await other.close();
    }
  } finally {
    await setAllowedOrigins(original);
  }
});
