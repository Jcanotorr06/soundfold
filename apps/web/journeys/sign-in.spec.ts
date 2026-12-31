import { expect, test } from "@playwright/test";

import { expectNoAxeViolations } from "./axe.ts";

const address = "http://127.0.0.1:14533";

test("signs in to Navidrome from the keyboard and asks again after reload", async ({
  page,
  request,
}) => {
  test.skip(
    process.env.SOUNDFOLD_SOURCE_FIXTURES !== "1",
    "Start the Docker fixture to run this journey.",
  );
  // Home would show the Queue that an earlier check left on the server. This saves an empty one.
  const emptied = await request.get(`${address}/rest/savePlayQueueByIndex`, {
    params: { u: "fixture", p: "soundfold-test", v: "1.16.1", c: "journeys", f: "json" },
  });
  expect(await emptied.json()).toMatchObject({ "subsonic-response": { status: "ok" } });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Connect a Source" })).toBeFocused();
  await expectNoAxeViolations(page);

  await page.keyboard.press("Tab");
  await expect(page.getByRole("textbox", { name: "Server address" })).toBeFocused();
  await page.keyboard.type(address);
  await page.keyboard.press("Tab");
  await page.keyboard.press("Space");
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Username")).toBeFocused();
  await page.keyboard.type("fixture");
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Password", { exact: true })).toBeFocused();
  await page.keyboard.type("soundfold-test");
  await page.keyboard.press("Enter");

  await expect(page.getByRole("checkbox", { name: /confirm that http:/i })).toBeVisible();
  await expect(page.getByRole("button", { name: "Connect", exact: true })).toBeDisabled();
  await expect(page.getByRole("checkbox", { name: /confirm that http:/i })).toBeFocused();
  await page.keyboard.press("Space");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");

  await expect(page.getByRole("heading", { name: "Welcome to Soundfold" })).toBeFocused();
  await page.getByRole("link", { name: "Settings" }).press("Enter");
  await expect(page.getByText("Navidrome · fixture")).toBeVisible();
  await expect(page.getByText(address, { exact: true })).toBeVisible();
  await page.reload();

  await expect(page.getByRole("heading", { name: "Sign in again" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Server address" })).toHaveValue(address);
  await expect(page.getByLabel("API key (recommended)")).toHaveValue("");
  await page.getByRole("checkbox", { name: "Use a password" }).press("Space");
  await expect(page.getByLabel("Username")).toHaveValue("fixture");
  await expect(page.getByLabel("Password", { exact: true })).toHaveValue("");
});
