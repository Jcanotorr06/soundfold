import { execFile, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer as createHttpServer } from "node:http";
import { connect, createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";

import {
  decibels,
  longestQuietInside,
  measureJoin,
  milliseconds,
  type Recording,
  soundEnds,
} from "@soundfold/web/recorded-sound";

// Measures the Android player on a connected phone, and prints tables to paste into the PR.
// docs/testing.md#audio-output

const APP = "io.github.jcanotorr06.soundfold";
const SCREEN = "soundfold://player-development";
const NAVIDROME = 14533;
/** Where the app asks for a made-up newer Place. */
const PLACE = 8100;

/** Each is one tone of ten seconds, cut into two Tracks. */
const ALBUMS = {
  FLAC: "The Échoes 2",
  MP3: "The Échoes 10",
  Opus: "La Brújula 2",
  AAC: "La Brújula 10",
  "ALAC, converted": "A Méridian",
};
const TONE = 997;
const ALBUM_SECONDS = 10;
const JOIN_SECONDS = 246_000 / 48_000;

const ask = promisify(execFile);
const adb = async (...args: ReadonlyArray<string>) => (await ask("adb", args)).stdout;
/** One command for the phone's own shell. */
const phone = (command: string) => adb("shell", command);

/** What the lock screen, headsets and the car are told. */
async function readSession() {
  const all = await phone("dumpsys media_session");
  const own = all.slice(all.indexOf(`package=${APP}`));
  const state = /state=PlaybackState \{state=(\w+)/u.exec(own)?.[1] ?? "NONE";
  const words = /metadata: .*description=(.*)/u.exec(own)?.[1] ?? "";
  return { state, words: words.replace(/, null$/u, "").trim() };
}

async function until(what: string, seconds: number, isDone: () => Promise<boolean>) {
  if (await isDone()) return;
  if (seconds <= 0) throw new Error(`This took too long: ${what}`);
  await sleep(250);
  await until(what, seconds - 0.25, isDone);
}
const untilState = (state: string, seconds: number) =>
  until(`waiting for ${state}`, seconds, async () => (await readSession()).state === state);

/**
 * Records what the phone's apps play until the time is over. The phone itself is silent meanwhile. Its
 * whole output would come with a volume of its own, which can be too low to measure.
 */
async function record(seconds: number, work: () => Promise<void>): Promise<Recording> {
  const folder = mkdtempSync(path.join(tmpdir(), "soundfold-sound-"));
  const file = path.join(folder, "output.wav");
  const recorder = spawn("scrcpy", [
    "--no-video",
    "--no-window",
    "--no-control",
    "--audio-source=playback",
    "--audio-codec=raw",
    `--record=${file}`,
    `--time-limit=${seconds}`,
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
function findSound(recording: Recording) {
  const ends = soundEnds(recording);
  if (ends.first === -1) throw new Error("The recording is silent.");
  return ends;
}

async function open(request: Readonly<Record<string, string>>) {
  const params = new URLSearchParams({ ...request, run: String(Date.now()) });
  // URLSearchParams writes a space as "+", which the app would show.
  const link = `${SCREEN}?${params.toString().replaceAll("+", "%20")}`;
  // Android can lose a link to an app that it closed but still lists. A running one may have
  // connections that go around a cut. The app loads the album only while the display is on.
  await phone(`input keyevent KEYCODE_WAKEUP; am force-stop ${APP}`);
  await phone(`am start -W -a android.intent.action.VIEW -d '${link}' ${APP}`);
}

/** As a headset sends it. */
const pressPlay = () => phone("cmd media_session dispatch play");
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
async function playLocked(request: Readonly<Record<string, string>>) {
  await open({ ...request, paused: "1" });
  await untilState("PAUSED", 15);
  await lock();
  await pressPlay();
  await untilState("PLAYING", 15);
}

/** Plays every album in one list, so that a recording has all the joins. */
async function measureJoins() {
  const names = Object.keys(ALBUMS);
  const total = names.length * ALBUM_SECONDS;
  for (const gain of ["album", "track"]) {
    // oxlint-disable-next-line no-await-in-loop -- The phone has one player.
    const recording = await record(total + 12, async () => {
      await playLocked({ album: Object.values(ALBUMS).join("|"), gain });
    });
    const { rate } = recording;
    const { first, last } = findSound(recording);
    console.log(
      `\nWith the ${gain}'s gain, locked: ${milliseconds((last - first) / rate)} long instead of ` +
        `${total} s, at most ${milliseconds(longestQuietInside(recording))} quiet anywhere\n`,
    );
    console.log("| Join | Quiet | Shift in the wave | Change in level |");
    console.log("| --- | --- | --- | --- |");
    for (const [place, name] of names.entries()) {
      const joinSeconds = first / rate + place * ALBUM_SECONDS + JOIN_SECONDS;
      const join = measureJoin(recording, { hertz: TONE, joinSeconds });
      const level = decibels(join.levelAfter / join.levelBefore);
      console.log(
        `| ${name} | ${milliseconds(join.quietSeconds)} | ${join.slipSamples.toFixed(2)} samples | ${level} |`,
      );
    }
  }
}

/**
 * Stands between the phone and Navidrome, sends sound no faster than it plays, and can be cut. Then it
 * either refuses every request at once, or takes them and stays silent.
 */
async function startConnection(isSilent: boolean) {
  const sockets = new Set<Socket>();
  let isCut = false;
  const server = createServer((socket) => {
    if (isCut && !isSilent) return void socket.destroy();
    if (isCut) {
      sockets.add(socket);
      socket.on("error", () => {});
      socket.on("close", () => sockets.delete(socket));
      return undefined;
    }
    const upstream = connect(NAVIDROME, "127.0.0.1");
    for (const end of [socket, upstream]) {
      sockets.add(end);
      end.on("error", () => {});
      end.on("close", () => {
        sockets.delete(end);
        socket.destroy();
        upstream.destroy();
      });
    }
    let isSound = false;
    socket.on("data", (chunk) => {
      isSound = chunk.toString("latin1").includes("/rest/stream");
      upstream.write(chunk);
    });
    upstream.on("data", (chunk) => {
      if (isCut) return;
      socket.write(chunk);
      if (!isSound) return;
      upstream.pause();
      setTimeout(() => upstream.resume(), (chunk.length / PACE) * 1000);
    });
  });
  server.listen(0, "127.0.0.1");
  await new Promise((done) => server.on("listening", done));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("No port to listen on.");
  await adb("reverse", `tcp:${NAVIDROME}`, `tcp:${address.port}`);
  return {
    cut: () => {
      isCut = true;
      if (!isSilent) for (const socket of sockets) socket.destroy();
    },
    restore: () => {
      isCut = false;
      // Those that were left waiting would never get an answer.
      for (const socket of sockets) socket.destroy();
    },
    close: async () => {
      await adb("reverse", `tcp:${NAVIDROME}`, `tcp:${NAVIDROME}`);
      for (const socket of sockets) socket.destroy();
      server.close();
    },
  };
}
/** Bytes in a second. It is a little more than the FLAC album needs, so that a cut is soon heard. */
const PACE = 25_000;

/** Prints what the lock screen shows each time it changes. */
async function watch(seconds: number, isDone: (state: string) => boolean) {
  const start = Date.now();
  let shown = "";
  while (Date.now() - start < seconds * 1000) {
    // oxlint-disable-next-line no-await-in-loop -- It looks again until the time is over.
    const { state, words } = await readSession();
    const line = `${state}, ${words}`;
    if (line !== shown) console.log(`${((Date.now() - start) / 1000).toFixed(1)} s: ${line}`);
    shown = line;
    if (isDone(state)) return;
    // oxlint-disable-next-line no-await-in-loop -- As above.
    await sleep(250);
  }
}

/** Cuts the connection for a while, during playback or before the first sound. */
async function measureCut(seconds: number, isBeforeStart: boolean, isSilent: boolean) {
  const connection = await startConnection(isSilent);
  try {
    if (isBeforeStart) connection.cut();
    if (isBeforeStart) {
      await open({ album: ALBUMS.FLAC });
    } else {
      await playLocked({ album: ALBUMS.FLAC });
      connection.cut();
    }
    console.log(`Cut for ${seconds} seconds`);
    await watch(seconds, () => false);
    connection.restore();
    console.log("Restored");
    await watch(8, () => false);
    if ((await readSession()).state === "PLAYING") return;
    console.log("Play, as a headset sends it");
    await pressPlay();
    await watch(15, (state) => state === "PLAYING");
  } finally {
    await connection.close();
  }
}

/** Presses Play on a headset after Android has closed the app. */
async function measureColdStart() {
  const place = { album: ALBUMS.FLAC, index: 1, positionSeconds: 1 };
  const answerAfter = 700;
  let pressedAt = 0;
  const since = () => `${((Date.now() - pressedAt) / 1000).toFixed(2)} s`;
  const server = createHttpServer((_, response) => {
    console.log(`${since()}: the app asks for a newer Place`);
    setTimeout(() => {
      console.log(`${since()}: it gets one, in the second Track`);
      response.end(JSON.stringify(place));
    }, answerAfter);
  });
  server.listen(PLACE, "127.0.0.1");
  await adb("reverse", `tcp:${PLACE}`, `tcp:${PLACE}`);
  try {
    // Something else to go back to, if the app wrongly starts there.
    await open({ album: ALBUMS.MP3, at: "2", paused: "1" });
    await untilState("PAUSED", 15);
    await phone(`input keyevent KEYCODE_HOME; cmd activity stop-app ${APP}`);
    if ((await phone(`pidof ${APP} || true`)).trim() !== "") throw new Error("It still runs.");
    const recording = await record(20, async () => {
      pressedAt = Date.now();
      await pressPlay();
      await untilState("PLAYING", 15);
      console.log(`${since()}: it plays ${(await readSession()).words}`);
    });
    const { first, last } = findSound(recording);
    const left = ALBUM_SECONDS - JOIN_SECONDS - place.positionSeconds;
    console.log(
      `All that was heard: ${milliseconds((last - first) / recording.rate)}. ` +
        `From the newer Place to the end is ${milliseconds(left)}.`,
    );
  } finally {
    server.close();
    await adb("reverse", "--remove", `tcp:${PLACE}`);
  }
}

const [what, seconds, silent] = process.argv.slice(2);
switch (what) {
  case "joins":
    await measureJoins();
    break;
  case "cut":
    await measureCut(Number(seconds ?? 60), false, silent === "silent");
    break;
  case "cut-before-start":
    await measureCut(Number(seconds ?? 20), true, silent === "silent");
    break;
  case "cold-start":
    await measureColdStart();
    break;
  case undefined:
  default:
    throw new Error(
      "Pass joins, cut [seconds] [silent], cut-before-start [seconds] [silent] or cold-start.",
    );
}
