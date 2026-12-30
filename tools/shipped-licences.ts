import { readFileSync } from "node:fs";
import { join } from "node:path";

import { type LicenceNotice, packageDirectories, packageNotices } from "./licences.ts";

// Build tools send their module paths and any stylesheet paths that were compiled into the app.
const files = readFileSync(0, "utf8").split(/\r?\n/u).filter(Boolean);
const read = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8").trim();
const permission = read("../README.md")
  .split("\n")
  .find((line) => line.startsWith("**App Store exception.** "));
if (permission === undefined) throw new Error("The README has no App Store exception");

const soundfold: LicenceNotice = {
  name: "Soundfold",
  licence: "GPL-3.0-or-later",
  text: permission.replaceAll("**", "") + "\n\n" + read("../LICENSE"),
};
const packages = packageDirectories(files);
const notices = packageNotices(packages);
const phosphor: LicenceNotice = {
  name: "Phosphor Icons",
  licence: "MIT",
  text: read("../packages/design/src/LICENSE.phosphor"),
};
const app = process.argv[2];
if (app === "android") {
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
  console.log(JSON.stringify([soundfold, phosphor, ...fonts, ...sqlite, ...notices]));
} else if (app === "web") {
  const shadcn: LicenceNotice = {
    name: "shadcn/ui",
    licence: "MIT",
    text: read("../apps/web/src/components/ui/LICENSE.shadcn"),
  };
  for (const notice of [phosphor, shadcn, ...notices]) {
    console.log(`${notice.name} (${notice.licence})\n${notice.text}\n`);
  }
} else if (app === "soundfold") {
  console.log(`${soundfold.licence}\n\n${soundfold.text}`);
} else if (app === "android-projects") {
  console.log(JSON.stringify(packageNotices(files)));
} else {
  throw new Error(`Unknown licence report: ${app ?? ""}`);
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
