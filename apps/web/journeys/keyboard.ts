import type { Page } from "@playwright/test";

export async function pressTimes(page: Page, key: string, times: number) {
  for (let pressed = 0; pressed < times; pressed += 1) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- There is one keyboard.
    await page.keyboard.press(key);
  }
}
