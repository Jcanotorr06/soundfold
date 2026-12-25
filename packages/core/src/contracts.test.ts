import { it } from "@effect/vitest";
import { pretendChecks } from "./pretend-checks.ts";

for (const [name, run] of Object.entries(pretendChecks)) {
  it.effect(`the pretend ${name} passes the shared checks`, () => run);
}
