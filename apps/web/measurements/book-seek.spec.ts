import { expect, type Page, test } from "@playwright/test";

import { startAudioServer } from "../journeys/made-up-audio.ts";
import { openDevelopmentPage, press, untilPosition } from "../journeys/player-page.ts";
import { recordOutput } from "../journeys/record-output.ts";
import { milliseconds, seekError } from "../journeys/recorded-sound.ts";
import { followAddress } from "../journeys/signed-in-shell.ts";
import {
  FIXTURE_SECONDS,
  FIXTURE_SWEEP,
  fixtureBook,
  LONG_SWEEP,
  THREE_HOURS,
  threeHourBook,
} from "./long-books.ts";
import { hearFrom, seek } from "./seek-error.ts";

const MEBIBYTE = 1024 * 1024;

const report = (description: string) =>
  test.info().annotations.push({ type: "result", description });

async function openBook(page: Page, server: string, duration: number, resume = 0, files = 1) {
  await openDevelopmentPage(page, server);
  const query = new URLSearchParams({
    book: Array.from({ length: files }, () => `${server}/book.mpeg`).join("|"),
    duration: Array.from({ length: files }, () => duration).join("|"),
    resume: String(resume),
  });
  await followAddress(page, `/player-development?${query}`);
  await expect(page.getByTestId("ready-position")).toHaveText(String(resume));
}

// Each is after the noise that starts every ten seconds.
for (const target of [605, 125, 336, 46]) {
  test(`Seek: to ${target} s in the 12-minute VBR MP3`, async ({ page }) => {
    const recording = await recordOutput(page);
    const audio = await startAudioServer({ "book.mpeg": await fixtureBook() });
    try {
      await openBook(page, audio.address, FIXTURE_SECONDS);
      await seek(page, target);
      await expect(page.getByTestId("seeking-limited")).toHaveText("false");
      await press(page, "play");
      await untilPosition(page, target + 1.7);
      const error = seekError(await recording(), target, FIXTURE_SWEEP);
      report(`${milliseconds(error)} from the reference`);
      expect(Math.abs(error)).toBeLessThanOrEqual(1);
    } finally {
      await audio.close();
    }
  });
}

declare global {
  var bookBytes: number;
  var bookSeekTiming: { elapsed: number; bytes: number } | undefined;
}

/** Count bytes the browser delivers to the engine, without counting HTTP headers or bytes buffered below the response stream. */
async function countBookBytes(page: Page) {
  await page.addInitScript(() => {
    globalThis.bookBytes = 0;
    const original = globalThis.fetch.bind(globalThis);
    globalThis.fetch = async (...request) => {
      const response = await original(...request);
      if (!response.url.endsWith("/book.mpeg") || !response.body) return response;
      const counted = response.body.pipeThrough(
        new TransformStream<Uint8Array, Uint8Array>({
          transform(chunk, output) {
            globalThis.bookBytes += chunk.byteLength;
            output.enqueue(chunk);
          },
        }),
      );
      return new Response(counted, response);
    };
  });
}

test("Seek: cold jump near the end of a three-hour VBR MP3", async ({ page }) => {
  test.setTimeout(180_000);
  await countBookBytes(page);
  const recording = await recordOutput(page);
  const file = await threeHourBook();
  const audio = await startAudioServer({ "book.mpeg": file });
  try {
    await openBook(page, audio.address, THREE_HOURS);
    const target = 10_405;
    await page.getByLabel("seconds").fill(String(target));
    const button = page.getByRole("button", { name: "seek", exact: true });
    await button.evaluate((control, seconds) => {
      const ready = document.querySelector('[data-testid="ready-position"]');
      if (!ready) throw new Error("The Book controls are missing.");
      control.addEventListener(
        "click",
        () => {
          const started = performance.now();
          const before = globalThis.bookBytes;
          const observe = new MutationObserver(() => {
            if (ready.textContent !== String(seconds)) return;
            globalThis.bookSeekTiming = {
              elapsed: (performance.now() - started) / 1000,
              bytes: globalThis.bookBytes - before,
            };
            observe.disconnect();
          });
          observe.observe(ready, { childList: true, characterData: true, subtree: true });
        },
        { once: true, capture: true },
      );
    }, target);
    await button.click();
    await expect(page.getByTestId("ready-position")).toHaveText(String(target));
    const timing = await page.evaluate(() => globalThis.bookSeekTiming);
    if (!timing) throw new Error("The seek time wasn't recorded.");
    const { elapsed, bytes } = timing;
    report(
      `${(bytes / MEBIBYTE).toFixed(2)} of ${(file.length / MEBIBYTE).toFixed(2)} MiB read in ${milliseconds(elapsed)}`,
    );
    expect(bytes).toBeGreaterThan(0);
    await expect(page.getByTestId("seeking-limited")).toHaveText("false");
    await press(page, "play");
    await untilPosition(page, target + 1.7);
    const error = seekError(await recording(), target, LONG_SWEEP);
    report(`${milliseconds(error)} from the reference`);
    expect(Math.abs(error)).toBeLessThanOrEqual(1);
  } finally {
    await audio.close();
  }
});

test("Seek: resume a VBR MP3 at its saved position", async ({ page }) => {
  const recording = await recordOutput(page);
  const audio = await startAudioServer({ "book.mpeg": await fixtureBook() });
  try {
    const target = 605;
    await openBook(page, audio.address, FIXTURE_SECONDS, target);
    await expect(page.getByTestId("seeking-limited")).toHaveText("false");
    await press(page, "play");
    await untilPosition(page, target + 1.7);
    const error = seekError(await recording(), target, FIXTURE_SWEEP);
    report(`${milliseconds(error)} from the reference`);
    expect(Math.abs(error)).toBeLessThanOrEqual(1);
  } finally {
    await audio.close();
  }
});

test("Seek: into the second file of a Book, back, and resuming there", async ({ page }) => {
  const recording = await recordOutput(page);
  const audio = await startAudioServer({ "book.mpeg": await fixtureBook() });
  try {
    // The same file twice. A place in the second one is that much further into the Book.
    await openBook(page, audio.address, FIXTURE_SECONDS, FIXTURE_SECONDS + 336, 2);
    await expect(page.getByTestId("seeking-limited")).toHaveText("false");
    const hear = async (target: number) =>
      seekError(await hearFrom(page, target, recording), target % FIXTURE_SECONDS, FIXTURE_SWEEP);
    const jump = async (target: number) => {
      await seek(page, target);
      return hear(target);
    };
    const heard = [
      await hear(FIXTURE_SECONDS + 336),
      await jump(125),
      await jump(FIXTURE_SECONDS + 46),
    ];
    report(`${heard.map(milliseconds).join(", ")} from the reference`);
    for (const error of heard) expect(Math.abs(error)).toBeLessThanOrEqual(1);
  } finally {
    await audio.close();
  }
});

for (const limitation of [
  "a rejected MP3 header",
  "no supported MP3 buffer",
  "an exhausted MP3 buffer quota",
]) {
  test(`Seek: playback still works with ${limitation}`, async ({ page }) => {
    const recording = await recordOutput(page);
    const book = await fixtureBook();
    const rejectedHeader = limitation === "a rejected MP3 header";
    // Browsers tolerate leading junk. The frame reader can't assign a timeline to an unknown header.
    const file = rejectedHeader ? Buffer.concat([Buffer.alloc(32), book]) : book;
    if (limitation === "no supported MP3 buffer") {
      await page.addInitScript(() => {
        const supports = MediaSource.isTypeSupported.bind(MediaSource);
        MediaSource.isTypeSupported = (type) =>
          type !== "audio/mpeg" && !type.includes('"mp3"') && supports(type);
      });
    }
    if (limitation === "an exhausted MP3 buffer quota") {
      await page.addInitScript(() => {
        MediaSource.prototype.addSourceBuffer = () => {
          throw new DOMException(
            "The browser has no room for a SourceBuffer.",
            "QuotaExceededError",
          );
        };
      });
    }
    const audio = await startAudioServer({ "book.mpeg": file });
    try {
      await openBook(page, audio.address, FIXTURE_SECONDS);
      await expect(page.getByTestId("seeking-limited")).toHaveText("true");
      await seek(page, 46);
      await press(page, "play");
      await untilPosition(page, 47.7);
      expect(Math.abs(seekError(await recording(), 46, FIXTURE_SWEEP))).toBeLessThan(5);
      report("played through the browser with seeking marked limited");
    } finally {
      await audio.close();
    }
  });
}
