import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { expect, type Page, test } from "@playwright/test";

import { startAudioServer } from "../journeys/made-up-audio.ts";
import { openDevelopmentPage, press, untilPosition } from "../journeys/player-page.ts";
import { recordOutput } from "../journeys/record-output.ts";
import { milliseconds, type Recording, wavesIn } from "../journeys/recorded-sound.ts";
import { followAddress } from "../journeys/signed-in-shell.ts";

const AUDIOBOOKSHELF = "http://127.0.0.1:14378";
const FIXTURE_SECONDS = 720;
const THREE_HOURS = 3 * 60 * 60;
const LONG_SWEEP = 0.3;
const MEBIBYTE = 1024 * 1024;

const report = (description: string) =>
  test.info().annotations.push({ type: "result", description });

interface BookItem {
  readonly id: string;
  readonly media: {
    readonly metadata: { readonly title: string };
    readonly audioFiles: ReadonlyArray<{ readonly ino: string }>;
  };
}

async function askAudiobookshelf(path: string, options?: RequestInit) {
  const reply = await fetch(`${AUDIOBOOKSHELF}${path}`, options);
  if (!reply.ok) throw new Error(`Audiobookshelf answered ${reply.status}.`);
  return reply;
}

async function askForJson<Reply>(path: string, options: RequestInit): Promise<Reply> {
  const reply: unknown = await (await askAudiobookshelf(path, options)).json();
  return reply as Reply;
}

/** The long Book of the Audiobookshelf fixture, which is an MP3 with a variable bitrate. */
async function fixtureBook() {
  const { user } = await askForJson<{ user: { accessToken: string } }>("/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ username: "fixture", password: "soundfold-test" }),
  });
  const options = { headers: { authorization: `Bearer ${user.accessToken}` } };
  const { libraries } = await askForJson<{ libraries: Array<{ id: string; mediaType: string }> }>(
    "/api/libraries",
    options,
  );
  const library = libraries.find(({ mediaType }) => mediaType === "book");
  const { results } = await askForJson<{ results: Array<BookItem> }>(
    `/api/libraries/${library?.id}/items`,
    options,
  );
  const id = results.find(({ media }) => media.metadata.title === "A Long Séjour")?.id;
  const { media } = await askForJson<BookItem>(`/api/items/${id}`, options);
  const file = await askAudiobookshelf(
    `/api/items/${id}/file/${media.audioFiles[0]?.ino}`,
    options,
  );
  return Buffer.from(await file.arrayBuffer());
}

/** A sweep with different amounts of hard-to-compress noise across the file. */
async function threeHourBook() {
  const directory = await mkdtemp(join(tmpdir(), "soundfold-book-"));
  const compose = fileURLToPath(
    new URL("../../../tools/source-fixtures/compose.yaml", import.meta.url),
  );
  try {
    await promisify(execFile)("docker", [
      "compose",
      "-f",
      compose,
      "run",
      "--rm",
      "--no-deps",
      "-T",
      "--volume",
      `${directory}:/measure`,
      "--entrypoint",
      "ffmpeg",
      "fixtures",
      "-hide_banner",
      "-loglevel",
      "error",
      "-f",
      "lavfi",
      "-i",
      String.raw`aevalsrc=0.12*sin(2*PI*(220*t+${LONG_SWEEP / 2}*t*t))+0.10*lt(mod(t\,900)\,150)*lt(mod(t\,10)\,2)*(2*random(0)-1):s=22050:d=${THREE_HOURS}`,
      "-c:a",
      "libmp3lame",
      "-q:a",
      "4",
      "/measure/book.mp3",
    ]);
    return await readFile(join(directory, "book.mp3"));
  } finally {
    await rm(join(directory, "book.mp3"), { force: true });
    await rmdir(directory);
  }
}

/** Compare the decoded output with the fixture's original frequency sweep. */
function seekError(recording: Recording, target: number, sweep: number) {
  const onset = recording.samples.findIndex((sample) => Math.abs(sample) > 0.05);
  if (onset < 0) throw new Error("Nothing was heard.");
  const start = onset / recording.rate;
  const part = wavesIn(recording).filter(({ at }) => at > start + 0.3 && at < start + 1.3);
  const [first, last] = [part.at(0), part.at(-1)];
  if (!first || !last) throw new Error("Nothing was heard in the comparison window.");
  const hertz = (part.length - 1) / (last.at - first.at);
  return (hertz - 220) / sweep - ((first.at + last.at) / 2 - start) - target;
}

async function openBook(page: Page, server: string, duration: number, resume = 0) {
  await openDevelopmentPage(page, server);
  const query = new URLSearchParams({
    book: `${server}/book.mpeg`,
    duration: String(duration),
    resume: String(resume),
  });
  await followAddress(page, `/player-development?${query}`);
  await expect(page.getByTestId("ready-position")).toHaveText(String(resume));
}

async function seek(page: Page, target: number) {
  await page.getByLabel("seconds").fill(String(target));
  await press(page, "seek");
  await expect(page.getByTestId("ready-position")).toHaveText(String(target));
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
      const error = seekError(await recording(), target, 0.8);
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
    const error = seekError(await recording(), target, 0.8);
    report(`${milliseconds(error)} from the reference`);
    expect(Math.abs(error)).toBeLessThanOrEqual(1);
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
      expect(Math.abs(seekError(await recording(), 46, 0.8))).toBeLessThan(5);
      report("played through the browser with seeking marked limited");
    } finally {
      await audio.close();
    }
  });
}
