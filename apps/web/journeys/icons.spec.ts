import { expect, test } from "@playwright/test";

// The page looks the same without its icons, and a static server can answer a wrong address with
// index.html, so nothing else shows a broken one.
test("the tab and home screen icons load", async ({ page }) => {
  await page.goto("/nowhere/deeper");
  const addresses = await page
    .locator("link[rel~='icon'], link[rel='apple-touch-icon']")
    .evaluateAll((links) => links.map((link) => (link as HTMLLinkElement).href));
  expect(addresses).toHaveLength(3);

  const manifest = await page
    .locator("link[rel='manifest']")
    .evaluate((link) => (link as HTMLLinkElement).href);
  const { icons } = (await (await page.request.get(manifest)).json()) as {
    icons: Array<{ src: string; sizes: string }>;
  };
  const fromManifest = icons.map(({ src }) => new URL(src, manifest).href);

  const sizes = await page.evaluate(
    (all) =>
      Promise.all(
        all.map(async (src) => {
          const image = new Image();
          image.src = src;
          await image.decode();
          return `${image.naturalWidth}x${image.naturalHeight}`;
        }),
      ),
    [...addresses, ...fromManifest],
  );
  expect(sizes.slice(addresses.length)).toEqual(icons.map((icon) => icon.sizes));
});

test("the licence of the icons ships with the app", async ({ request }) => {
  const licence = await request.get("/licences/phosphor.txt");
  expect(await licence.text()).toContain("Copyright (c) 2023 Phosphor Icons");
});
