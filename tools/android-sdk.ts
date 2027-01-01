import { spawnSync } from "node:child_process";
import * as path from "node:path";

export const windows = process.platform === "win32";

export function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

function runs(command: string, arg: string): boolean {
  return spawnSync(command, [arg], { stdio: "ignore", timeout: 5000 }).status === 0;
}

export function requireJava(): void {
  const home = process.env.JAVA_HOME;
  const executable = (name: string) => {
    const file = windows ? `${name}.exe` : name;
    return home === undefined || home === "" ? file : path.resolve(home, "bin", file);
  };
  const java = spawnSync(executable("java"), ["-version"], { encoding: "utf8", timeout: 5000 });
  const version = /version "(?:1\.)?(\d+)\b/u.exec(`${java.stderr}${java.stdout}`)?.[1];
  if (
    java.status !== 0 ||
    version === undefined ||
    Number(version) < 17 ||
    !runs(executable("javac"), "-version")
  ) {
    fail("Java JDK not found. Set JAVA_HOME to your JDK directory (Java 17 or later).");
  }
}

export function requireAndroidSdk(): { readonly sdk: string; readonly adb: string } {
  const home = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
  if (home) {
    const sdk = path.resolve(home);
    const adb = path.join(sdk, "platform-tools", windows ? "adb.exe" : "adb");
    if (runs(adb, "version")) {
      process.env.ANDROID_HOME = sdk;
      return { sdk, adb };
    }
  }
  return fail(
    "Android SDK not found. Set ANDROID_HOME to your Android SDK directory and install Android SDK Platform-Tools.",
  );
}
