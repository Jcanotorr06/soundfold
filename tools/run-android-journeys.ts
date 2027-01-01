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
import * as ExpoEnv from "@expo/env";
import { isScalar, isSeq, parseAllDocuments } from "yaml";

import { fail, requireAndroidSdk, requireJava, windows } from "./android-sdk.ts";
import { DOWNLOAD_PORT, startDownloadServer } from "./download-server.ts";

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
  "EXPO_USE_COMMUNITY_AUTOLINKING",
  "__EXPO_CONFIG_MODE",
  "EAS_BUILD",
] as const;
const nativeStamp = "android/.soundfold-journey-prebuild";
const optionalJourneys = {
  "cover-light": "EXPO_PUBLIC_COVER_LIGHT",
  notices: "EXPO_PUBLIC_NOTICES",
  "core-checks": "EXPO_PUBLIC_CORE_CHECKS",
} as const;

function journeyBuildEnvironment() {
  const original = ExpoEnv.getOriginalEnv();
  const release = { ...original };
  ExpoEnv.loadProjectEnv(process.cwd(), { mode: "production", systemEnv: release, silent: true });
  // Prebuild and release bundling load different dotenv modes. Give both the release flags so the
  // bundle, the native assets and the journeys agree.
  const flags = [
    ...Object.values(optionalJourneys),
    "EXPO_PUBLIC_PLAYER_DEVELOPMENT",
    "EXPO_PUBLIC_DOWNLOADS_DEVELOPMENT",
  ];
  for (const name of flags) original[name] = release[name] === "1" ? "1" : "0";
  return original;
}

function nativeConfiguration(env: NodeJS.ProcessEnv) {
  const inputs = [
    "app.json",
    "app.config.ts",
    "package.json",
    "../../package.json",
    "../../pnpm-lock.yaml",
    "../../pnpm-workspace.yaml",
    "../../packages/design/src/LICENSE.phosphor",
    "../../packages/design/src/tokens.ts",
    "src/playback/check-tone.ts",
    ...["plugins", "fonts", "icons"].flatMap((folder) =>
      readdirSync(folder, { withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => path.join(folder, entry.name)),
    ),
    ...readdirSync(".", { withFileTypes: true })
      .filter(
        (file) => !file.isDirectory() && (file.name === ".env" || file.name.startsWith(".env.")),
      )
      .map((file) => file.name),
  ];
  const hash = createHash("sha256");
  for (const input of inputs.toSorted()) {
    hash
      .update(input)
      .update("\0")
      .update(createHash("sha256").update(readFileSync(input)).digest());
  }
  return JSON.stringify({
    settings: nativeSettings.map((name) => [name, env[name]]),
    inputs: hash.digest("hex"),
  });
}

function run(
  command: string,
  args: ReadonlyArray<string>,
  options: { cwd?: string; env?: NodeJS.ProcessEnv; signal?: AbortSignal } = {},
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

function namedJourney(name: string, env: NodeJS.ProcessEnv) {
  if (/^[a-z0-9-]+$/u.test(name)) {
    const flow = `journeys/${name}.yaml`;
    if (existsSync(flow)) {
      const tags: unknown = parseAllDocuments(readFileSync(flow, "utf8"))[0]?.get("tags");
      if (
        env.EXPO_PUBLIC_CORE_CHECKS === "1" &&
        isSeq(tags) &&
        tags.items.some((tag) => isScalar(tag) && tag.value === "real-player")
      ) {
        throw new Error(
          `The ${name} journey needs an app built with the real player. Set EXPO_PUBLIC_CORE_CHECKS=0.`,
        );
      }
      return flow;
    }
    for (const [check, setting] of Object.entries(optionalJourneys)) {
      const optional = `${check}-journeys/${name}.yaml`;
      if (!existsSync(optional)) continue;
      if (env[setting] !== "1") {
        throw new Error(`The ${name} journey needs ${setting}=1 in the app build.`);
      }
      return optional;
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
  const env = journeyBuildEnvironment();
  const journey = values.journey === undefined ? undefined : namedJourney(values.journey, env);
  const hasPretendPlayer = env.EXPO_PUBLIC_CORE_CHECKS === "1";

  const configuration = values["skip-build"] ? undefined : nativeConfiguration(env);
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
  const { adb, sdk } = requireAndroidSdk();
  env.ANDROID_HOME = sdk;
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
      await run("pnpm", ["prebuild"], { env });
      writeFileSync(nativeStamp, configuration);
    }
    await run(
      windows ? ".\\gradlew.bat" : "./gradlew",
      ["--no-daemon", ":app:assembleRelease", `-PreactNativeArchitectures=${abi}`],
      { cwd: "android", env },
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
  if (nightMode !== "yes" && nightMode !== "no") {
    const uiMode = device("shell", "dumpsys", "uimode").toString();
    if (/\bmOverrideOn\/Off=(?:true\/\w+|false\/true)\b/u.test(uiMode)) {
      throw new Error(
        "The device has a temporary night mode override. Switch to a fixed theme before running journeys.",
      );
    }
  }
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
        ...(hasPretendPlayer ? ["--exclude-tags", "real-player"] : []),
        flow,
      ],
      { signal },
    );

  async function runRound({ name, night, scale }: (typeof looks)[number]) {
    console.log(`Running Android journeys in ${name}.`);
    device("shell", "am", "force-stop", "io.github.jcanotorr06.soundfold");
    await run(
      "docker",
      [
        "compose",
        "-f",
        "../../tools/source-fixtures/compose.yaml",
        "run",
        "--rm",
        "-e",
        "SOUNDFOLD_RESET_JOURNEY_DATA=1",
        "ready",
      ],
      { signal },
    );
    signal.throwIfAborted();
    setNightMode(night);
    setFontScale(scale);
    await runJourneys(journey ?? "journeys", name);
    writeFileSync(path.join(output, `${name}.png`), device("exec-out", "screencap", "-p"));
    if (journey !== undefined) return;
    if (env.EXPO_PUBLIC_COVER_LIGHT === "1")
      await runJourneys("cover-light-journeys", `cover-light-${name}`);
    if (env.EXPO_PUBLIC_NOTICES === "1") await runJourneys("notices-journeys", `notices-${name}`);
    if (name === "light" && hasPretendPlayer)
      await runJourneys("core-checks-journeys", "core-checks");
  }

  // The shared Downloader checks need a server that loses a connection.
  const downloads = hasPretendPlayer ? await startDownloadServer(DOWNLOAD_PORT) : undefined;
  const fixturePorts = ["tcp:14533", "tcp:14378", ...(downloads ? [`tcp:${DOWNLOAD_PORT}`] : [])];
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
    downloads?.close();
  }
}

try {
  await main();
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
