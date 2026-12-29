import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import * as path from "node:path";
import { parseArgs } from "node:util";

import { fail, requireAndroidSdk, requireJava, windows } from "./android-sdk.ts";

const looks = [
  { name: "light", night: "no", scale: "1.0" },
  { name: "dark", night: "yes", scale: "1.0" },
  { name: "text-200-percent", night: "yes", scale: "2.0" },
] as const;

const cliOptions = {
  journey: { type: "string" },
  look: { type: "string" },
  "skip-build": { type: "boolean" },
  "skip-prebuild": { type: "boolean" },
  help: { type: "boolean", short: "h" },
} as const;

const help = `Usage: pnpm --filter @soundfold/android journeys [options]

  --journey <name>   Run one journey, named by its YAML filename without .yaml.
  --look <look>     Run in light, dark or text-200-percent.
  --skip-build      Run against the installed app.
  --skip-prebuild   Build and install using the last generated native project.
  --help, -h        Show these options.
`;

const nativeSettings = [
  "EXPO_PUBLIC_CORE_CHECKS",
  "EXPO_PUBLIC_PLAYER_DEVELOPMENT",
  "EXPO_NO_DOTENV",
  "NODE_ENV",
] as const;
const nativeStamp = "android/.soundfold-journey-prebuild";

function nativeConfiguration() {
  const inputs = [
    "app.json",
    "package.json",
    "../../pnpm-lock.yaml",
    "../../pnpm-workspace.yaml",
    "../../packages/design/src/LICENSE.phosphor",
    "src/playback/check-tone.ts",
    ...["plugins", "fonts", "icons"].flatMap((folder) =>
      readdirSync(folder, { withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => path.join(folder, entry.name)),
    ),
    ...readdirSync(".").filter((file) => file === ".env" || file.startsWith(".env.")),
  ];
  const hash = createHash("sha256");
  for (const input of inputs.toSorted()) {
    hash
      .update(input)
      .update("\0")
      .update(createHash("sha256").update(readFileSync(input)).digest());
  }
  return JSON.stringify({
    settings: nativeSettings.map((name) => [name, process.env[name] ?? ""]),
    inputs: hash.digest("hex"),
  });
}

function run(
  command: string,
  args: ReadonlyArray<string>,
  options: { cwd?: string; signal?: AbortSignal } = {},
) {
  // The Windows batch entry points need cmd. Arguments are fixed, generated locally or validated below.
  const child = windows
    ? spawn("cmd.exe", ["/d", "/c", command, ...args], { ...options, stdio: "inherit" })
    : spawn(command, args, { ...options, stdio: "inherit" });
  return new Promise<void>((resolve, reject) => {
    child.once("error", reject);
    child.once("close", (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`${command} exited with ${code ?? signal}`));
    });
  });
}

const checks = {
  "cover-light": process.env.EXPO_PUBLIC_COVER_LIGHT === "1",
  notices: process.env.EXPO_PUBLIC_NOTICES === "1",
  "core-checks": process.env.EXPO_PUBLIC_CORE_CHECKS === "1",
};

function namedJourney(name: string) {
  if (/^[a-z0-9-]+$/u.test(name)) {
    const flow = `journeys/${name}.yaml`;
    if (existsSync(flow)) {
      if (name === "play-an-album" && checks["core-checks"]) {
        throw new Error(
          "play-an-album needs the real player. Run it with EXPO_PUBLIC_CORE_CHECKS unset.",
        );
      }
      return flow;
    }
    for (const [check, enabled] of Object.entries(checks)) {
      if (name !== check) continue;
      if (!enabled) {
        const setting = check.toUpperCase().replaceAll("-", "_");
        throw new Error(`The ${name} journey needs EXPO_PUBLIC_${setting}=1 in the app build.`);
      }
      return `${check}-journeys/${name}.yaml`;
    }
  }
  throw new Error(
    `Unknown Android journey "${name}". Use a journey's YAML filename without .yaml.`,
  );
}

async function main() {
  const { values } = parseArgs({ options: cliOptions });
  if (values.help) {
    console.log(help);
    return;
  }
  if (values["skip-build"] && values["skip-prebuild"]) {
    throw new Error("Choose either --skip-build or --skip-prebuild.");
  }
  const rounds =
    values.look === undefined ? looks : looks.filter(({ name }) => name === values.look);
  if (rounds.length === 0) {
    throw new Error(`Unknown look "${values.look}". Choose light, dark or text-200-percent.`);
  }
  const journey = values.journey === undefined ? undefined : namedJourney(values.journey);

  const configuration = values["skip-build"] ? undefined : nativeConfiguration();
  if (values["skip-prebuild"]) {
    if (!existsSync(nativeStamp)) {
      throw new Error(
        "No native project recorded by the journey command. Run once without --skip-prebuild.",
      );
    }
    if (readFileSync(nativeStamp, "utf8") !== configuration) {
      throw new Error(
        "Native build settings or inputs changed. Run again without --skip-prebuild to regenerate the project.",
      );
    }
  }

  requireJava();
  const { adb } = requireAndroidSdk();
  const serial = execFileSync(adb, ["get-serialno"], { encoding: "utf8" }).trim();
  if (!/^[\w.:[\]-]+$/u.test(serial)) throw new Error(`Unexpected ADB device serial: ${serial}`);
  const device = (...args: ReadonlyArray<string>) =>
    execFileSync(adb, ["-s", serial, ...args], { maxBuffer: 32 * 1024 * 1024 });

  if (configuration !== undefined) {
    const abi = device("shell", "getprop", "ro.product.cpu.abi").toString().trim();
    if (!/^(arm64-v8a|armeabi-v7a|x86_64|x86)$/u.test(abi)) {
      throw new Error(`Unsupported Android processor: ${abi}`);
    }
    if (!values["skip-prebuild"]) {
      rmSync(nativeStamp, { force: true });
      await run("pnpm", ["prebuild"]);
      writeFileSync(nativeStamp, configuration);
    }
    await run(
      windows ? ".\\gradlew.bat" : "./gradlew",
      ["--no-daemon", ":app:assembleRelease", `-PreactNativeArchitectures=${abi}`],
      { cwd: "android" },
    );
    console.log(
      device("install", "-r", "android/app/build/outputs/apk/release/app-release.apk")
        .toString()
        .trim(),
    );
  }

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

  const controller = new AbortController();
  const { signal } = controller;
  const interrupt = () => controller.abort(new Error("Android journeys interrupted."));
  const runJourneys = (flow: string, results: string) =>
    run(
      "maestro",
      [
        "--device",
        serial,
        "test",
        "--test-output-dir",
        path.join(output, results),
        ...(checks["core-checks"] ? ["--exclude-tags", "real-player"] : []),
        flow,
      ],
      { signal },
    );

  async function runRound({ name, night, scale }: (typeof looks)[number]) {
    console.log(`Running Android journeys in ${name}.`);
    await run(
      "docker",
      ["compose", "-f", "../../tools/source-fixtures/compose.yaml", "run", "--rm", "ready"],
      { signal },
    );
    signal.throwIfAborted();
    setNightMode(night);
    setFontScale(scale);
    await runJourneys(journey ?? "journeys", name);
    writeFileSync(path.join(output, `${name}.png`), device("exec-out", "screencap", "-p"));
    if (journey !== undefined) return;
    if (checks["cover-light"]) await runJourneys("cover-light-journeys", `cover-light-${name}`);
    if (checks.notices) await runJourneys("notices-journeys", `notices-${name}`);
    if (name === "light" && checks["core-checks"])
      await runJourneys("core-checks-journeys", "core-checks");
  }

  const fixturePorts = ["tcp:14533", "tcp:14378"];
  const forwarded = device("reverse", "--list").toString().split(/\r?\n/u);
  const restore: Array<() => void> = [
    () => setNightMode(nightMode),
    () => {
      if (fontScale === "null")
        device("shell", "settings", "--user", "current", "delete", "system", "font_scale");
      else setFontScale(fontScale);
    },
  ];
  process.on("SIGINT", interrupt);
  process.on("SIGTERM", interrupt);
  try {
    for (const port of fixturePorts) {
      const before = forwarded.find((line) => line.split(/\s+/u)[1] === port);
      if (before?.trim().endsWith(` ${port} ${port}`)) continue;
      if (before) throw new Error(`The test device already forwards ${port} elsewhere.`);
      device("reverse", "--no-rebind", port, port);
      restore.push(() => device("reverse", "--remove", port));
    }
    for (const round of rounds) {
      try {
        // oxlint-disable-next-line eslint/no-await-in-loop -- Each round uses the same device.
        await runRound(round);
      } catch (error) {
        signal.throwIfAborted();
        const reason = error instanceof Error ? error.message : String(error);
        console.error(`Android journey round ${round.name} failed. ${reason}`);
        process.exitCode = 1;
      }
    }
  } finally {
    for (const restoreSetting of restore.toReversed()) {
      try {
        restoreSetting();
      } catch (error) {
        console.error("Could not restore the test device.", error);
        process.exitCode = 1;
      }
    }
    process.off("SIGINT", interrupt);
    process.off("SIGTERM", interrupt);
  }
}

try {
  await main();
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
