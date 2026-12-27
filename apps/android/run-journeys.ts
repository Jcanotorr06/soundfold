import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import * as path from "node:path";

const windows = process.platform === "win32";
const sdk = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT;
const adb =
  sdk === undefined ? "adb" : path.join(sdk, "platform-tools", windows ? "adb.exe" : "adb");

function run(command: string, args: ReadonlyArray<string>, cwd?: string) {
  // The Windows batch entry points need cmd. Arguments are fixed, generated locally or validated below.
  const result = windows
    ? spawnSync("cmd.exe", ["/d", "/c", command, ...args], { cwd, stdio: "inherit" })
    : spawnSync(command, args, { cwd, stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw new Error(`${command} exited with ${result.status ?? result.signal}`);
}

const serial = execFileSync(adb, ["get-serialno"], { encoding: "utf8" }).trim();
if (!/^[\w.:[\]-]+$/u.test(serial)) throw new Error(`Unexpected ADB device serial: ${serial}`);
const device = (...args: ReadonlyArray<string>) =>
  execFileSync(adb, ["-s", serial, ...args], { maxBuffer: 32 * 1024 * 1024 });
const abi = device("shell", "getprop", "ro.product.cpu.abi").toString().trim();
if (!/^(arm64-v8a|armeabi-v7a|x86_64|x86)$/u.test(abi)) {
  throw new Error(`Unsupported Android processor: ${abi}`);
}

run("pnpm", ["prebuild"]);
run(
  windows ? ".\\gradlew.bat" : "./gradlew",
  ["--no-daemon", ":app:assembleRelease", `-PreactNativeArchitectures=${abi}`],
  "android",
);
console.log(
  device("install", "-r", "android/app/build/outputs/apk/release/app-release.apk")
    .toString()
    .trim(),
);

const nightMode = /^Night mode: (yes|no|auto|custom_schedule|custom_bedtime)$/u.exec(
  device("shell", "cmd", "uimode", "night").toString().trim(),
)?.[1];
if (nightMode === undefined) throw new Error("Could not read the device's night mode.");
const fontScale = device("shell", "settings", "--user", "current", "get", "system", "font_scale")
  .toString()
  .trim();
if (!/^(?:null|\d+(?:\.\d+)?)$/u.test(fontScale)) {
  throw new Error(`Unexpected Android font scale: ${fontScale}`);
}

const setNightMode = (mode: string) => device("shell", "cmd", "uimode", "night", mode);
const setFontScale = (scale: string) =>
  device("shell", "settings", "--user", "current", "put", "system", "font_scale", scale);
mkdirSync("test-results", { recursive: true });
const output = mkdtempSync("test-results/android-");
console.log(`Android journey results are in ${path.resolve(output)}`);

/** These builds check Android's one player on a screen of their own, so the app gets a silent one. */
const hasPretendPlayer =
  process.env.EXPO_PUBLIC_CORE_CHECKS === "1" || process.env.EXPO_PUBLIC_PLAYBACK_PROOF === "1";

const runJourneys = (folder: string, results: string) =>
  run("maestro", [
    "--device",
    serial,
    "test",
    "--test-output-dir",
    path.join(output, results),
    ...(hasPretendPlayer ? ["--exclude-tags", "real-player"] : []),
    folder,
  ]);

const fixturePorts = ["tcp:14533", "tcp:14378"];
const forwarded = device("reverse", "--list").toString().split(/\r?\n/u);
const added: string[] = [];
try {
  for (const port of fixturePorts) {
    const before = forwarded.find((line) => line.split(/\s+/u)[1] === port);
    if (before?.trim().endsWith(` ${port} ${port}`)) continue;
    if (before) throw new Error(`The test device already forwards ${port} elsewhere.`);
    device("reverse", "--no-rebind", port, port);
    added.push(port);
  }
  for (const [name, night, scale] of [
    ["light", "no", "1.0"],
    ["dark", "yes", "1.0"],
    ["text-200-percent", "yes", "2.0"],
  ] as const) {
    setNightMode(night);
    setFontScale(scale);
    runJourneys("journeys", name);
    writeFileSync(path.join(output, `${name}.png`), device("exec-out", "screencap", "-p"));
    if (process.env.EXPO_PUBLIC_COVER_LIGHT === "1") {
      runJourneys("cover-light-journeys", `cover-light-${name}`);
    }
    if (process.env.EXPO_PUBLIC_NOTICES === "1") runJourneys("notices-journeys", `notices-${name}`);
    if (name === "light" && process.env.EXPO_PUBLIC_CORE_CHECKS === "1") {
      runJourneys("core-checks-journeys", "core-checks");
    }
    if (name === "light" && process.env.EXPO_PUBLIC_PLAYBACK_PROOF === "1") {
      runJourneys("playback-journeys", "playback-proof");
    }
  }
} finally {
  try {
    for (const port of added) device("reverse", "--remove", port);
  } finally {
    try {
      setNightMode(nightMode);
    } finally {
      if (fontScale === "null")
        device("shell", "settings", "--user", "current", "delete", "system", "font_scale");
      else setFontScale(fontScale);
    }
  }
}
