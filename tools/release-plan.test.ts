import { describe, expect, it } from "vite-plus/test";

import { planRelease } from "./release-plan.ts";

const changelog = `# Changelog

## 0.2.0

- Soundfold works in the car.

## 0.1.0

The first release.

- Listen to music, audiobooks and podcasts.
`;
const candidate = (version: string, tags: ReadonlyArray<string> = []) =>
  planRelease({ branch: `release/${version}`, version, tags, changelog, run: 7 });

describe("a push to a release branch", () => {
  it("makes the next candidate, with the changelog entry of its version", () => {
    expect(candidate("0.1.0")).toEqual({
      kind: "candidate",
      version: "0.1.0-rc.1",
      versionCode: 10_001,
      notes: "The first release.\n\n- Listen to music, audiobooks and podcasts.",
    });
    const tags = ["v0.1.0-rc.1", "v0.1.0-rc.9", "v0.1.0-rc.10", "v0.2.0-rc.30"];
    expect(candidate("0.1.0", tags)).toMatchObject({ version: "0.1.0-rc.11" });
  });

  it("works the same on a hotfix branch", () => {
    const plan = planRelease({
      branch: "hotfix/0.1.0",
      version: "0.1.0",
      tags: [],
      changelog,
      run: 7,
    });
    expect(plan).toMatchObject({ kind: "candidate", version: "0.1.0-rc.1" });
  });

  it("stops when the branch isn't ready to be released", () => {
    const onBranch = { branch: "release/0.2.0", tags: [], changelog, run: 7 };
    expect(() => planRelease({ ...onBranch, version: "0.1.0" })).toThrow(/0\.1\.0/u);
    expect(() => candidate("0.3.0")).toThrow(/CHANGELOG\.md/u);
    expect(() => candidate("0.1.0", ["v0.1.0"])).toThrow(/already/u);
    expect(() => candidate("0.1.0", ["v0.1.0-rc.98"])).toThrow(/98/u);
    expect(() =>
      planRelease({
        branch: "release/0.100.0",
        version: "0.100.0",
        tags: [],
        changelog: "## 0.100.0\n\nFixes.",
        run: 7,
      }),
    ).toThrow(/at most 99/u);
  });
});

describe("a push to main", () => {
  const onMain = { branch: "main", changelog, run: 7 };

  it("releases a version that has no tag yet", () => {
    expect(planRelease({ ...onMain, version: "0.2.0", tags: ["v0.1.0", "v0.2.0-rc.1"] })).toEqual({
      kind: "release",
      version: "0.2.0",
      versionCode: 20_099,
      notes: "- Soundfold works in the car.",
    });
  });

  it("releases nothing before the first version is set", () => {
    expect(planRelease({ ...onMain, version: "0.0.0", tags: [] })).toBeUndefined();
  });

  it("never releases a version twice", () => {
    expect(() => planRelease({ ...onMain, version: "0.1.0", tags: ["v0.1.0"] })).toThrow(
      /already/u,
    );
  });
});

const code = (branch: string, version: string, ...tags: ReadonlyArray<string>) =>
  planRelease({ branch, version, tags, changelog: `## ${version}\n\nFixes.`, run: 7 })
    ?.versionCode ?? 0;

it("gives every APK in the sequence a higher version code", () => {
  const codes = [
    code("release/0.1.0", "0.1.0"),
    code("release/0.1.0", "0.1.0", "v0.1.0-rc.1"),
    code("release/0.1.0", "0.1.0", "v0.1.0-rc.97"),
    code("main", "0.1.0"),
    code("hotfix/0.1.1", "0.1.1"),
    code("main", "0.1.1"),
    code("release/0.2.0", "0.2.0"),
    code("main", "0.99.99"),
    code("release/1.0.0", "1.0.0"),
  ];
  expect(new Set(codes).size).toBe(codes.length);
  expect(codes).toEqual(codes.toSorted((a, b) => a - b));
});

it("builds Soundfold Dev from develop, each run installing over the last", () => {
  expect(planRelease({ branch: "develop", version: "0.0.0", tags: [], changelog, run: 7 })).toEqual(
    { kind: "dev", version: "0.0.0-dev.7", versionCode: 7, notes: "" },
  );
});

it("refuses any other branch", () => {
  expect(() =>
    planRelease({ branch: "feat/queue", version: "0.1.0", tags: [], changelog, run: 7 }),
  ).toThrow(/feat\/queue/u);
});
