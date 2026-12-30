import { readFileSync, readdirSync } from "node:fs";
import { join, sep } from "node:path";

const compatible = new Set([
  "0BSD",
  "Apache-2.0",
  "BlueOak-1.0.0",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "CC0-1.0",
  "GPL-2.0-or-later",
  "GPL-3.0-only",
  "GPL-3.0-or-later",
  "ISC",
  "MIT",
  "MPL-2.0",
  "OFL-1.1",
  "Python-2.0",
  "Unlicense",
  "(BSD-3-Clause OR GPL-2.0)",
  "(BSD-3-Clause OR GPL-2.0-only)",
  "(MIT OR Apache-2.0)",
  "(MIT OR CC0-1.0)",
]);

export interface LicenceNotice {
  readonly name: string;
  readonly licence: string;
  readonly text: string;
}

/** The actual installed manifest preserves aliases, pnpm patches and resolved versions. */
export function packageLicence(directory: string) {
  // oxlint-disable-next-line typescript/no-unsafe-assignment -- Check registry metadata before using it.
  const manifest: { name?: unknown; version?: unknown; license?: unknown } = JSON.parse(
    readFileSync(join(directory, "package.json"), "utf8"),
  );
  const { name, version, license } = manifest;
  if (typeof name !== "string") throw new Error(`${directory} has no package name`);

  const browsersData = name === "caniuse-lite" && license === "CC-BY-4.0";
  if (typeof license !== "string" || (!compatible.has(license) && !browsersData)) {
    const id = typeof version === "string" ? `${name}@${version}` : name;
    throw new Error(
      `${id} has an unapproved licence (${typeof license === "string" ? license : "unknown"})`,
    );
  }

  return { name: typeof version === "string" ? `${name} ${version}` : name, licence: license };
}

/** Finds the owning installed package, including scoped packages and pnpm's nested store. */
export function packageDirectories(files: Iterable<string>) {
  const directories = new Set<string>();
  for (const file of files) {
    const parts = file.replaceAll("\\", "/").split("/");
    const modules = parts.lastIndexOf("node_modules");
    const name = parts[modules + 1];
    if (modules < 0 || name === undefined || name.startsWith(".")) continue;
    directories.add(parts.slice(0, modules + (name.startsWith("@") ? 3 : 2)).join(sep));
  }
  return directories;
}

export function packageNotices(directories: Iterable<string>): LicenceNotice[] {
  const notices = new Map<string, LicenceNotice>();
  for (const directory of directories) {
    const entry = packageLicence(directory);
    const files = readdirSync(directory, { withFileTypes: true })
      .filter(
        (file) =>
          file.isFile() && /^(licen[cs]e|copying|ofl|notice|patents)(?:$|[.-])/iu.test(file.name),
      )
      .map(({ name }) => name)
      .toSorted();
    const text = files
      .map((file) => readFileSync(join(directory, file), "utf8").trim())
      .join("\n\n");
    notices.set(entry.name, { ...entry, text });
  }
  return [...notices.values()].toSorted((a, b) => a.name.localeCompare(b.name, "en"));
}
