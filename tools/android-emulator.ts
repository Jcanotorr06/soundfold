import { execFileSync, spawn, spawnSync, type ChildProcess } from "node:child_process";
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
import { createConnection } from "node:net";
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

function emulatorName(adb: string, serial: string): string | undefined {
  const result = spawnSync(adb, ["-s", serial, "emu", "avd", "name"], {
    encoding: "utf8",
    timeout: 2000,
  });
  if (result.status !== 0 || !result.stdout.trimEnd().endsWith("\nOK")) return undefined;
  return result.stdout.split("\n")[0]?.trim() || undefined;
}

function findEmulator(adb: string, name: string): string | undefined {
  const devices = adbCommand(adb, ["devices"]);
  for (const [serial] of devices.matchAll(/^emulator-\d+(?=\s)/gmu)) {
    if (emulatorName(adb, serial) === name) return serial;
  }
  return undefined;
}

async function waitForBoot(adb: string, name: string, child: ChildProcess): Promise<string> {
  let startupError: Error | undefined;
  child.once("error", (error) => {
    startupError = error;
  });
  const interrupt = () => {
    startupError = new Error("Emulator startup was interrupted.");
  };
  process.once("SIGINT", interrupt);
  process.once("SIGTERM", interrupt);
  try {
    // The emulator binds a free console/ADB port pair. Find it by the generated AVD name.
    const deadline = performance.now() + 5 * 60_000;
    while (performance.now() < deadline) {
      if (startupError) throw startupError;
      if (child.exitCode !== null || child.signalCode !== null)
        throw new Error("Emulator exited during startup.");
      const serial = findEmulator(adb, name);
      if (serial) {
        const boot = spawnSync(adb, ["-s", serial, "shell", "getprop", "sys.boot_completed"], {
          encoding: "utf8",
          timeout: 5000,
        });
        if (boot.status === 0 && boot.stdout.trim() === "1") return serial;
      }
      // oxlint-disable-next-line eslint/no-await-in-loop -- Each poll needs a fresh boot state.
      await setTimeout(1000);
    }
    throw new Error("Emulator did not finish booting within five minutes.");
  } finally {
    process.removeListener("SIGINT", interrupt);
    process.removeListener("SIGTERM", interrupt);
  }
}

function stopFailedLaunch(child: ChildProcess): void {
  if (child.pid === undefined || child.exitCode !== null || child.signalCode !== null) return;
  // Before ADB registers, only the launcher we spawned and its QEMU subprocess are known.
  if (windows) {
    execFileSync("taskkill.exe", ["/pid", String(child.pid), "/t", "/f"], {
      timeout: 10000,
      stdio: "pipe",
    });
  } else {
    process.kill(-child.pid, "SIGKILL");
  }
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
  const marker = path.join(directory, owned);
  console.error(`Starting ${name}. Emulator log: ${log}`);

  const args = ["create", "avd", "--name", name, "--package", image, "--device", "pixel_6"];
  const options = { env, input: "no\n", encoding: "utf8" } as const;
  // cmd needs one quoted command string for a batch file whose path may contain spaces.
  // The arguments are fixed, generated, or validated as an SDK package ID below.
  const created = windows
    ? spawnSync(
        "cmd.exe",
        ["/d", "/v:off", "/s", "/c", `""%SOUNDFOLD_AVDMANAGER%" "${args.join('" "')}""`],
        {
          ...options,
          env: { ...env, SOUNDFOLD_AVDMANAGER: manager },
          windowsVerbatimArguments: true,
        },
      )
    : spawnSync(manager, args, options);
  if (created.status !== 0) {
    writeFileSync(marker, name);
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

  try {
    const serial = await waitForBoot(adb, name, child);
    writeFileSync(marker, `${name}\n${serial}`);
    console.log(serial);
  } catch (error) {
    stopFailedLaunch(child);
    writeFileSync(marker, name);
    throw error;
  }
}

function consoleClosed(port: number): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const socket = createConnection({ host: "127.0.0.1", port });
    socket.setTimeout(2000, () => socket.destroy(new Error("Emulator console did not respond.")));
    socket.once("connect", () => {
      socket.destroy();
      resolve(false);
    });
    socket.once("error", (error) => {
      if ("code" in error && error.code === "ECONNREFUSED") resolve(true);
      else reject(error);
    });
  });
}

async function remove(name: string): Promise<void> {
  const directory = path.join(tmpdir(), name);
  const marker = path.join(directory, owned);
  if (
    !lstatSync(directory, { throwIfNoEntry: false })?.isDirectory() ||
    !lstatSync(marker, { throwIfNoEntry: false })?.isFile()
  ) {
    fail(`No temporary Soundfold emulator named ${name} has finished starting.`);
  }
  const [recordedName, serial] = readFileSync(marker, "utf8").split("\n");
  if (recordedName !== name) fail(`No temporary Soundfold emulator named ${name}.`);

  if (serial !== undefined) {
    const port = /^emulator-(\d{4,5})$/u.exec(serial)?.[1];
    if (port === undefined) fail(`Invalid serial for temporary emulator ${name}.`);
    const { adb } = requireAndroidSdk();
    const runningName = emulatorName(adb, serial);
    if (runningName === name) {
      adbCommand(adb, ["-s", serial, "emu", "kill"]);
      adbCommand(adb, ["-s", serial, "wait-for-disconnect"]);
    } else if (runningName === undefined && !(await consoleClosed(Number(port)))) {
      fail(
        `Could not identify the emulator on ${serial}. Try removal again when ADB can reach it.`,
      );
    }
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
    target.startsWith(prefix) &&
    /^[a-z0-9]{6}$/iu.test(target.slice(prefix.length))
  ) {
    await remove(target);
  } else {
    fail(
      "Use emulator:start '<installed system image package>' or emulator:remove <soundfold-avd-name>.",
    );
  }
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
