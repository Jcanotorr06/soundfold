import { expect, type Page } from "@playwright/test";

import { madeUpFlac, madeUpWav, startAudioServer } from "./made-up-audio.ts";
import { followAddress, signInForShell } from "./signed-in-shell.ts";

interface MadeUpTrack {
  readonly id: string;
  readonly hertz: number;
  readonly seconds: number;
  readonly gainDb?: number;
  /** Samples per second, for FLAC. */
  readonly rate?: number;
}

const audioOf = ({ id, hertz, seconds: length, rate }: MadeUpTrack) =>
  id.endsWith(".flac") ? madeUpFlac(hertz, length, rate) : madeUpWav(hertz, length);

export async function openDevelopmentPage(page: Page, server: string, key?: string) {
  await page.goto("/player-development/");
  await signInForShell(page, server, key);
  await followAddress(page, "/player-development");
}

/** Opens the development page, with one album of these Tracks loaded. */
export async function openPlayer(page: Page, tracks: ReadonlyArray<MadeUpTrack>) {
  const library = {
    albums: [{ id: "album", name: "Album", artist: "Made Up", coverArt: "cover" }],
    songs: tracks.map(({ id, seconds, gainDb }, index) => ({
      id,
      title: `Track ${index + 1}`,
      artist: "Made Up",
      albumId: "album",
      duration: seconds,
      track: index + 1,
      replayGain: gainDb === undefined ? {} : { trackGain: gainDb, trackPeak: 0.5 },
    })),
  };
  const files = Object.fromEntries(tracks.map((track) => [track.id, audioOf(track)]));
  const audio = await startAudioServer(files, library);
  await openDevelopmentPage(page, audio.address);
  await expect(page.getByLabel("album")).toHaveValue("album");
  await page.getByLabel("gain").selectOption("track");
  return audio;
}

export const press = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true }).click();
export const shown = (page: Page, name: "title" | "status" | "position" | "failure") =>
  page.getByTestId(name);
export const seconds = async (page: Page) => Number(await shown(page, "position").textContent());
export const untilPosition = (page: Page, from: number) =>
  expect.poll(() => seconds(page), { intervals: [50], timeout: 20_000 }).toBeGreaterThan(from);

export async function load(page: Page) {
  await press(page, "load");
  await expect(shown(page, "title")).toHaveText("Track 1");
}

export async function play(page: Page) {
  await load(page);
  await press(page, "play");
}

/**
 * Keeps what the app gives the browser's media controls, because a page can't press them itself. Call
 * it before opening the page.
 */
export async function catchMediaKeys(page: Page) {
  await page.addInitScript(() => {
    const { mediaSession } = navigator;
    const register = mediaSession.setActionHandler.bind(mediaSession);
    mediaSession.setActionHandler = (action, handler) => {
      addEventListener(`press-${action}`, (event) => {
        const seekTime = event instanceof CustomEvent ? Number(event.detail) : 0;
        handler?.({ action, seekTime });
      });
      register(action, handler);
    };
  });
  return (action: MediaSessionAction, seekTime = 0) =>
    page.evaluate(([name, detail]) => dispatchEvent(new CustomEvent(`press-${name}`, { detail })), [
      action,
      seekTime,
    ] as const);
}
