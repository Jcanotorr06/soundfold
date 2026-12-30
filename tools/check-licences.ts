import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { packageLicence } from "./licences.ts";

const packages = new Set(readFileSync(0, "utf8").split(/\r?\n/u).filter(Boolean));
if (packages.size === 0) throw new Error("pnpm did not list any installed packages");

for (const directory of packages) {
  // pnpm also lists optional packages skipped for the host platform.
  if (!existsSync(join(directory, "package.json"))) continue;
  try {
    packageLicence(directory);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
