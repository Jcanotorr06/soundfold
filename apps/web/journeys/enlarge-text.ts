import type { Page } from "@playwright/test";

/** Doubles the text size. Unlike a browser's own setting, it leaves the narrow window's limit alone. */
export const enlargeText = (page: Page) =>
  page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
