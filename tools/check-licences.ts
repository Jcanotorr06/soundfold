import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { approvedPackageLicence, packageLicence } from "./licences.ts";

interface Package {
  readonly path: string;
  readonly from?: string;
  readonly version?: string;
  readonly resolved?: string;
  readonly dependencies?: Record<string, Package>;
  readonly devDependencies?: Record<string, Package>;
  readonly optionalDependencies?: Record<string, Package>;
}

// oxlint-disable-next-line typescript/no-unsafe-assignment -- pnpm supplies the package tree.
const roots: Package[] = JSON.parse(readFileSync(0, "utf8"));
const packages = new Map<string, Package>();

function collect(entry: Package) {
  if (!packages.has(entry.path)) packages.set(entry.path, entry);
  for (const child of [
    ...Object.values(entry.dependencies ?? {}),
    ...Object.values(entry.devDependencies ?? {}),
    ...Object.values(entry.optionalDependencies ?? {}),
  ])
    collect(child);
}

for (const root of roots) collect(root);
if (packages.size === 0) throw new Error("pnpm did not list any packages");

const registry = "https://registry.npmjs.org/";
const skipped = new Map<string, { name: string; version: string }>();
for (const entry of packages.values()) {
  try {
    if (existsSync(join(entry.path, "package.json"))) {
      packageLicence(entry.path);
    } else {
      // Optional packages for other platforms still have a pinned registry version in the tree.
      const { from: name, version, resolved } = entry;
      if (name === undefined || version === undefined || !resolved?.startsWith(registry))
        throw new Error(`No published licence metadata can be found for ${entry.path}`);
      skipped.set(`${name}@${version}`, { name, version });
    }
  } catch (error) {
    report(error);
  }
}

await Promise.all(
  [...skipped].map(async ([id, { name, version }]) => {
    try {
      const response = await fetch(
        `${registry}${encodeURIComponent(name)}/${encodeURIComponent(version)}`,
        {
          signal: AbortSignal.timeout(15_000),
        },
      );
      if (!response.ok) throw new Error(`registry returned ${response.status.toString()}`);
      const metadata = await response.json();
      const licence =
        typeof metadata === "object" && metadata !== null && "license" in metadata
          ? metadata.license
          : undefined;
      approvedPackageLicence(name, version, licence);
    } catch (error) {
      report(
        new Error(
          `Could not verify ${id}: ${error instanceof Error ? error.message : String(error)}`,
        ),
      );
    }
  }),
);

function report(error: unknown) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
