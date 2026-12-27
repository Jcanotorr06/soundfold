import { execFileSync, spawn, spawnSync } from "node:child_process";
import {
  closeSync,
  existsSync,
  lstatSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { setTimeout } from "node:timers/promises";

import { fail, requireAndroidSdk, requireJava, windows } from "./android-sdk.ts";

const prefix = "soundfold-avd-";
const owned = "soundfold-owner";
const [action, target, ...extra] = process.argv.slice(2);

function avdManager(sdk: string): string {
  const tools = path.join(sdk, "cmdline-tools");
  const versions = existsSync(tools)
    ? readdirSync(tools).toSorted((a, b) => b.localeCompare(a, "en", { numeric: true }))
    : [];
  for (const version of ["latest", ...versions]) {
    const file = path.join(tools, version, "bin", windows ? "avdmanager.bat" : "avdmanager");
    if (existsSync(file)) return file;
  }
  return fail("Install Android SDK Command-line Tools in the SDK at ANDROID_HOME.");
}

function adbCommand(adb: string, args: ReadonlyArray<string>): string {
  return execFileSync(adb, args, {
    encoding: "utf8",
    timeout: 5000,
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function findEmulator(adb: string, name: string): string | undefined {
  const devices = adbCommand(adb, ["devices"]);
  for (const [serial] of devices.matchAll(/^emulator-\d+(?=\s)/gmu)) {
    const result = spawnSync(adb, ["-s", serial, "emu", "avd", "name"], {
      encoding: "utf8",
      timeout: 2000,
    });
    if (result.status === 0 && result.stdout.split("\n")[0]?.trim() === name) return serial;
  }
  return undefined;
}

async function start(image: string): Promise<void> {
  requireJava();
  const { sdk, adb } = requireAndroidSdk();
  const manager = avdManager(sdk);
  const emulator = path.join(sdk, "emulator", windows ? "emulator.exe" : "emulator");
  if (!existsSync(emulator)) fail("Install Android Emulator in the SDK at ANDROID_HOME.");

  const directory = mkdtempSync(path.join(tmpdir(), prefix));
  const name = path.basename(directory);
  const log = path.join(directory, "emulator.log");
  const env = { ...process.env, ANDROID_AVD_HOME: directory };
  writeFileSync(path.join(directory, owned), name);
  console.error(`Starting ${name}. Emulator log: ${log}`);

  const args = ["create", "avd", "--name", name, "--package", image, "--device", "pixel_6"];
  const options = { env, input: "no\n", encoding: "utf8" } as const;
  // cmd needs one quoted command string for a batch file whose path may contain spaces.
  // The arguments are fixed, generated, or validated as an SDK package ID below.
  const created = windows
    ? spawnSync("cmd.exe", ["/d", "/s", "/c", `""%SOUNDFOLD_AVDMANAGER%" "${args.join('" "')}""`], {
        ...options,
        env: { ...env, SOUNDFOLD_AVDMANAGER: manager },
        windowsVerbatimArguments: true,
      })
    : spawnSync(manager, args, options);
  if (created.status !== 0) {
    throw new Error(created.error?.message || created.stderr.trim() || created.stdout.trim());
  }

  const output = openSync(log, "w");
  const child = spawn(
    emulator,
    ["-avd", name, "-no-window", "-no-snapshot", "-no-audio", "-no-boot-anim"],
    { env, detached: true, stdio: ["ignore", output, output], windowsHide: true },
  );
  closeSync(output);
  child.unref();

  let spawnError: Error | undefined;
  child.once("error", (error) => {
    spawnError = error;
  });
  // The emulator chooses and binds a free console/ADB port pair. Find it by the generated AVD name.
  const deadline = performance.now() + 5 * 60_000;
  while (performance.now() < deadline) {
    if (spawnError) throw spawnError;
    if (child.exitCode !== null || child.signalCode !== null)
      throw new Error("Emulator exited during startup.");
    const serial = findEmulator(adb, name);
    if (serial) {
      const boot = spawnSync(adb, ["-s", serial, "shell", "getprop", "sys.boot_completed"], {
        encoding: "utf8",
        timeout: 5000,
      });
      if (boot.status === 0 && boot.stdout.trim() === "1") {
        console.log(serial);
        return;
      }
    }
    // oxlint-disable-next-line eslint/no-await-in-loop -- Each poll needs a fresh boot state.
    await setTimeout(1000);
  }
  throw new Error("Emulator did not finish booting within five minutes.");
}

function remove(name: string): void {
  const directory = path.join(tmpdir(), name);
  const marker = path.join(directory, owned);
  if (
    !lstatSync(directory, { throwIfNoEntry: false })?.isDirectory() ||
    !lstatSync(marker, { throwIfNoEntry: false })?.isFile() ||
    readFileSync(marker, "utf8") !== name
  ) {
    fail(`No temporary Soundfold emulator named ${name}.`);
  }

  const { adb } = requireAndroidSdk();
  const serial = findEmulator(adb, name);
  if (serial) {
    adbCommand(adb, ["-s", serial, "emu", "kill"]);
    adbCommand(adb, ["-s", serial, "wait-for-disconnect"]);
  }
  rmSync(directory, { recursive: true, maxRetries: 10, retryDelay: 100 });
  console.log(`Removed ${name}.`);
}

try {
  if (
    action === "start" &&
    target &&
    extra.length === 0 &&
    /^system-images(?:;[\w.-]+){3}$/u.test(target)
  ) {
    await start(target);
  } else if (
    action === "remove" &&
    target &&
    extra.length === 0 &&
    /^soundfold-avd-[a-z0-9]{6}$/iu.test(target)
  ) {
    remove(target);
  } else {
    fail(
      "Use emulator:start '<installed system image package>' or emulator:remove <soundfold-avd-name>.",
    );
  }
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
