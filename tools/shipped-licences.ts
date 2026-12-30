import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  borrowedNotices,
  type LicenceNotice,
  packageDirectories,
  packageNotices,
} from "./licences.ts";

// Build tools send their module paths and any stylesheet paths that were compiled into the app.
const files = readFileSync(0, "utf8").split(/\r?\n/u).filter(Boolean);
const read = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8").trim();

function soundfoldNotice(): LicenceNotice {
  const permission = read("../README.md")
    .split("\n")
    .find((line) => line.startsWith("**App Store exception.** "));
  if (permission === undefined) throw new Error("The README has no App Store exception");
  return {
    name: "Soundfold",
    licence: "GPL-3.0-or-later",
    text: permission.trim().replaceAll("**", "") + "\n\n" + read("../LICENSE"),
  };
}

const app = process.argv[2];
if (app === "android") {
  const packages = packageDirectories(files);
  const fontFiles = process.argv.slice(3);
  const fonts = fontFiles.map((file) => ({
    name: file.replace(/\.ttf$/u, "").replace("MonaSans", "Mona Sans"),
    licence: "OFL-1.1",
    text: readFileSync(
      join(import.meta.dirname, "../apps/android/fonts", file.replace(/\.ttf$/u, "-OFL.txt")),
      "utf8",
    ).trim(),
  }));
  const sqlite = sqliteNotice(packages);
  console.log(
    JSON.stringify([
      soundfoldNotice(),
      ...borrowedNotices(files),
      ...fonts,
      ...sqlite,
      ...packageNotices(packages),
    ]),
  );
} else if (app === "web") {
  const notices = packageNotices(packageDirectories(files));
  const embedded = notices.find(({ name }) => name.startsWith("hls.js "));
  const hls = embedded === undefined ? [] : hlsNotices(embedded.name);
  for (const notice of [...borrowedNotices(files), ...notices, ...hls]) {
    console.log(`${notice.name} (${notice.licence})\n${notice.text}\n`);
  }
} else if (app === "soundfold") {
  const soundfold = soundfoldNotice();
  console.log(`${soundfold.licence}\n\n${soundfold.text}`);
} else if (app === "android-projects") {
  console.log(JSON.stringify(packageNotices(files)));
} else {
  throw new Error(`Unknown licence report: ${app ?? ""}`);
}

function hlsNotices(packageName: string): LicenceNotice[] {
  // These components are compiled into hls.light.mjs by hls.js before it reaches Vite.
  if (packageName !== "hls.js 1.7.5")
    throw new Error(`Review the bundled notices for ${packageName}`);
  const libraries = [
    ["@svta/cml-id3 1.0.6", "Apache-2.0", "cml-id3"],
    ["@svta/cml-utils 1.5.0", "Apache-2.0", "cml-utils"],
    ["eventemitter3 5.0.4", "MIT", "eventemitter3"],
    ["url-toolkit 2.2.5", "Apache-2.0", "url-toolkit"],
  ] as const;
  return libraries.map(([name, licence, file]) => ({
    name,
    licence,
    text: read(`../apps/web/licences/hls/${file}.txt`),
  }));
}

function sqliteNotice(directories: Iterable<string>): LicenceNotice[] {
  const expoSQLite = [...directories].find((file) => file.endsWith("expo-sqlite"));
  if (expoSQLite !== undefined) {
    const header = readFileSync(join(expoSQLite, "vendor/sqlite3/sqlite3.h"), "utf8");
    const version = /^#define SQLITE_VERSION +"([^"]+)"/mu.exec(header)?.[1];
    if (
      version === undefined ||
      !header.includes("The author disclaims copyright to this source code.")
    )
      throw new Error(
        "The SQLite version or public domain notice is missing from its bundled header",
      );
    return [
      {
        name: `SQLite ${version}`,
        licence: "Public domain",
        text: "https://sqlite.org/copyright.html",
      },
    ];
  }
  return [];
}
