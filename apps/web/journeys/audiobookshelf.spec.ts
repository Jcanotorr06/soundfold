import { expect, type Page, test } from "@playwright/test";

import {
  audiobookshelf as address,
  fillSignIn,
  listener,
  openFixtureSettings,
} from "./audiobookshelf-fixture.ts";
import { expectNoAxeViolations } from "./axe.ts";
import { routeNavidrome, signInForShell } from "./signed-in-shell.ts";

/** On Home whether or not there is something to go on with, which takes the place of the welcome. */
const justAdded = (page: Page) => page.getByRole("region", { name: "Just added" });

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
  const { allowedOrigins: original, allowOrigins } = await openFixtureSettings(request);
  const otherOrigins = original.filter((entry) => entry !== origin);

  try {
    await allowOrigins(otherOrigins);
    await page.clock.install();
    await page.goto("/");
    await page.getByRole("button", { name: "Connect Audiobookshelf" }).press("Enter");
    await expect(page.getByRole("heading", { name: "Connect a Source" })).toBeFocused();
    await expectNoAxeViolations(page);
    await fillSignIn(page);
    const alert = page.getByRole("alert");
    await expect(alert).toContainText("allowedOrigins");
    await expect(alert).toContainText(origin);

    await allowOrigins([...otherOrigins, origin]);
    await page.getByRole("button", { name: "Connect", exact: true }).press("Enter");
    await expect(justAdded(page)).toContainText("Book · ");
    await expect(justAdded(page)).not.toContainText("Album · ");
    await expect(page.getByRole("button", { name: "Connect Navidrome" })).toHaveCount(0);
    const refreshed = page.waitForResponse(
      (response) =>
        response.url() === `${address}/auth/refresh` && response.request().method() === "POST",
    );
    await page.clock.fastForward("01:01:00");
    expect((await refreshed).ok()).toBe(true);
    await expect(justAdded(page)).toContainText("Book · ");

    await page.getByRole("link", { name: "Settings" }).first().press("Enter");
    await expect(page.getByText("Audiobookshelf · fixture")).toBeVisible();
    await expect(page.getByRole("button", { name: "Connect Navidrome" })).toBeVisible();

    await page.reload();
    await expect(page.getByRole("heading", { name: "Sign in again" })).toBeVisible();
    await expect(page.getByLabel("Username")).toHaveValue(listener.username);
    await expect(page.getByLabel("Password", { exact: true })).toHaveValue("");

    // This context has no remembered Source, so Navidrome can be the first connection.
    const context = await page.context().browser()?.newContext();
    const other = await context?.newPage();
    if (!context || !other) throw new Error("The journey needs a second browser context.");
    const connectFromSettings = async () => {
      await other.getByRole("link", { name: "Settings" }).first().press("Enter");
      await other
        .getByRole("button", { name: /(?:Connect|again to) Audiobookshelf$/u })
        .press("Enter");
      await fillSignIn(other);
      await expect(other.getByText("Audiobookshelf · fixture")).toBeVisible();
    };
    try {
      await routeNavidrome(other);
      await other.goto(baseURL);
      await signInForShell(other);
      await expect(other.getByText("Audiobooks", { exact: true })).toHaveCount(0);
      await connectFromSettings();
      await other.getByRole("link", { name: "Home" }).first().press("Enter");
      await expect(justAdded(other)).toContainText("Album · ");
      await expect(justAdded(other)).toContainText("Book · ");

      // The library reopens on what was last browsed, which music comes before until then.
      const medium = (name: string) => other.getByRole("tab", { name });
      await other.getByRole("link", { name: "Library" }).press("Enter");
      await expect(medium("Music")).toHaveAttribute("aria-selected", "true");
      await expect(medium("Shows")).toBeVisible();
      await medium("Music").press("ArrowRight");
      await medium("Books").press("Enter");
      await expect(medium("Books")).toHaveAttribute("aria-selected", "true");
      await expectNoAxeViolations(other);
      await other.reload();
      await signInForShell(other);
      await connectFromSettings();
      await other.getByRole("link", { name: "Library" }).press("Enter");
      await expect(medium("Books")).toHaveAttribute("aria-selected", "true");
    } finally {
      await context.close();
    }
  } finally {
    await allowOrigins(original);
  }
});
