import { expect, test } from "@playwright/test";

test("the browser's storage passes the shared checks and its own", async ({ page }) => {
  await page.goto("/core-checks/");
  await page.getByRole("button", { name: "run" }).click();
  await expect(page.getByRole("listitem")).toHaveText([
    "storage: passed",
    "only-the-newest-writes: passed",
    "works-after-clearing: passed",
  ]);
});
