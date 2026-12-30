import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { expect, test } from "vite-plus/test";

test("rejects unknown and incompatible dependencies and accepts a compatible dual licence", () => {
  const folder = mkdtempSync(join(tmpdir(), "soundfold-licences-"));
  const command = fileURLToPath(new URL("./check-licences.ts", import.meta.url));
  const check = (license?: string) => {
    writeFileSync(
      join(folder, "package.json"),
      JSON.stringify({ name: "planted-dependency", version: "1.2.3", license }),
    );
    return spawnSync(process.execPath, [command], {
      input: JSON.stringify([{ path: folder }]),
      encoding: "utf8",
    });
  };
  try {
    for (const license of [undefined, "GPL-2.0-only", "MIT AND LicenseRef-Unknown"]) {
      const result = check(license);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("planted-dependency@1.2.3");
    }
    expect(check("(BSD-3-Clause OR GPL-2.0-only)").status).toBe(0);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
