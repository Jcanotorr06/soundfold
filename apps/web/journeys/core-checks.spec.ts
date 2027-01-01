import { expect, test } from "@playwright/test";

import { madeUpCover } from "./made-up-library.ts";

test("the browser's storage and covers pass the shared checks and their own", async ({ page }) => {
  const headers = { "access-control-allow-origin": "*" };
  await page.route("https://covers.test/cover", (route) =>
    route.fulfill({ body: madeUpCover("cover"), contentType: "image/bmp", headers }),
  );
  await page.route("https://covers.test/error", (route) => route.fulfill({ json: {}, headers }));
  await page.goto("/core-checks/");
  await page.getByRole("button", { name: "run" }).click();
  await expect(page.getByRole("listitem")).toHaveText([
    "covers: passed",
    "storage: passed",
    "only-the-newest-writes: passed",
    "works-after-clearing: passed",
  ]);
});
