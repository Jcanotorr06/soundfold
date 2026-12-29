import { execFile, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";

import { type Recording, soundEnds } from "@soundfold/web/recorded-sound";

// Drives the app on a connected phone and records what it plays, for the measurements.

export const APP = "io.github.jcanotorr06.soundfold";
const SCREEN = "soundfold://player-development";

const ask = promisify(execFile);
export const adb = async (...args: ReadonlyArray<string>) => (await ask("adb", args)).stdout;
/** One command for the phone's own shell. */
export const phone = (command: string) => adb("shell", command);

/** What the lock screen, headsets and the car are told. */
export async function readSession() {
  const all = await phone("cat /proc/uptime; dumpsys media_session");
  const own = all.slice(all.indexOf(`package=${APP}`));
  const [, state = "NONE", position = "0", speed = "0", updated = "0"] =
    /state=PlaybackState \{state=(\w+).*?, position=(\d+).*?, speed=([\d.]+), updated=(\d+)/u.exec(
      own,
    ) ?? [];
  const words = /metadata: .*description=(.*)/u.exec(own)?.[1] ?? "";
  const passed = Number.parseFloat(all) - Number(updated) / 1000;
  return {
    state,
    words: words.replace(/, null$/u, "").trim(),
    speed: Number(speed),
    /** Where it is now. The phone only notes when it last changed. */
    seconds: Number(position) / 1000 + (state === "PLAYING" ? passed * Number(speed) : 0),
  };
}

export async function until(what: string, seconds: number, isDone: () => Promise<boolean>) {
  if (await isDone()) return;
  if (seconds <= 0) throw new Error(`This took too long: ${what}`);
  await sleep(250);
  await until(what, seconds - 0.25, isDone);
}
export const untilState = (state: string, seconds: number) =>
  until(`waiting for ${state}`, seconds, async () => (await readSession()).state === state);

const SETTLE_SECONDS = 1;

/**
 * Records what the phone's apps play until the time is over. The phone itself is silent meanwhile. Its
 * whole output would come with a volume of its own, which can be too low to measure.
 */
export async function record(seconds: number, work: () => Promise<void>): Promise<Recording> {
  const folder = mkdtempSync(path.join(tmpdir(), "soundfold-sound-"));
  const file = path.join(folder, "output.wav");
  const recorder = spawn("scrcpy", [
    "--no-video",
    "--no-window",
    "--no-control",
    "--audio-source=playback",
    "--audio-codec=raw",
    `--record=${file}`,
    `--time-limit=${seconds + SETTLE_SECONDS}`,
  ]);
  let log = "";
  const started = new Promise<void>((done, failed) => {
    const read = (chunk: Buffer) => {
      log += chunk.toString();
      if (log.includes("Recording started")) done();
    };
    recorder.stdout.on("data", read);
    recorder.stderr.on("data", read);
    recorder.on("error", failed);
    recorder.on("close", () => failed(new Error(`scrcpy stopped:\n${log}`)));
  });
  const ended = new Promise((done) => recorder.on("close", done));
  try {
    await started;
    // The phone sends its sound here only a moment later, which would cut off the beginning.
    await sleep(SETTLE_SECONDS * 1000);
    await work();
    await ended;
    return readWav(readFileSync(file));
  } finally {
    recorder.kill();
    await ended;
    rmSync(folder, { recursive: true });
  }
}

/** Reads the left channel. */
function readWav(wav: Buffer): Recording {
  const format = wav.indexOf("fmt ") + 8;
  const channels = wav.readUInt16LE(format + 2);
  const start = wav.indexOf("data") + 8;
  const frames = Math.floor((wav.length - start) / (2 * channels));
  return {
    rate: wav.readUInt32LE(format + 4),
    samples: Float32Array.from(
      { length: frames },
      (_, frame) => wav.readInt16LE(start + frame * 2 * channels) / 32_768,
    ),
  };
}

/** Where the sound begins and ends, in samples. */
export function findSound(recording: Recording) {
  const ends = soundEnds(recording);
  if (ends.first === -1) throw new Error("The recording is silent.");
  return ends;
}

export async function open(request: Readonly<Record<string, string>>) {
  // Android can lose a link to an app that it closed but still lists. A running one may have
  // connections that go around a cut. The app loads the album only while the display is on.
  await phone(`input keyevent KEYCODE_WAKEUP; am force-stop ${APP}`);
  await change(request);
}

/** Opens the screen in the app as it runs. */
export async function change(request: Readonly<Record<string, string>>) {
  const params = new URLSearchParams({ ...request, run: String(Date.now()) });
  // URLSearchParams writes a space as "+", which the app would show.
  const link = `${SCREEN}?${params.toString().replaceAll("+", "%20")}`;
  await phone(`am start -W -a android.intent.action.VIEW -d '${link}' ${APP}`);
}

/** Whether a headset's buttons reach Soundfold. Android sends them to the app that last played. */
async function hasButtons() {
  const sessions = await phone("dumpsys media_session");
  const current = /Media button session is (.*)/u.exec(sessions)?.[1] ?? "null";
  // Without a session, as after Android closed the app, the button starts the last one again.
  const last = /Last MediaButtonReceiver: (.*)/u.exec(sessions)?.[1] ?? "";
  return (current.startsWith("null") ? last : current).includes(APP);
}

/** Presses a button as a headset does, but never in another app that the phone's owner uses. */
export async function press(
  key: "play" | "pause" | "next" | "previous" | "rewind" | "fast-forward",
) {
  if (!(await hasButtons())) throw new Error("The phone's media buttons belong to another app.");
  await phone(`cmd media_session dispatch ${key}`);
}

/** Plays for a moment if another app has the buttons. */
export async function takeButtons(request: Readonly<Record<string, string>>) {
  if (await hasButtons()) return;
  // Recording keeps the phone silent.
  await record(10, async () => {
    await open(request);
    await untilState("PLAYING", 15);
    await until("waiting for the media buttons", 5, hasButtons);
    await press("pause");
    await untilState("PAUSED", 5);
  });
}

/** Behind the lock screen, Android may stop the app before it has loaded anything. */
export async function requireUnlocked() {
  if ((await phone("dumpsys trust")).includes("deviceLocked=1")) {
    throw new Error("Unlock the phone, then run this again.");
  }
}

async function lock() {
  await phone("input keyevent KEYCODE_SLEEP");
  await until(
    "locking the phone",
    10,
    async () => !(await phone("dumpsys power")).includes("mWakefulness=Awake"),
  );
}

/**
 * Plays with the phone locked. Only a headset or the lock screen may start sound then, and not a link, so
 * the album is loaded first.
 */
export async function playLocked(request: Readonly<Record<string, string>>) {
  await open({ ...request, paused: "1" });
  await untilState("PAUSED", 15);
  await lock();
  await press("play");
  await untilState("PLAYING", 15);
}
