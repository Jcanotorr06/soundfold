export interface ReleasePlan {
  readonly kind: "candidate" | "release" | "dev";
  readonly version: string;
  readonly versionCode: number;
  /** The changelog entry, in Markdown. Soundfold Dev has none. */
  readonly notes: string;
}

// Each version has 100 version codes: 1 to 98 for its candidates, and the last for its release.
const RELEASE = 99;

function versionCode(version: string, build: number): number {
  const [, major, minor, patch] = /^(\d+)\.(\d+)\.(\d+)$/u.exec(version)?.map(Number) ?? [];
  if (major === undefined || minor === undefined || patch === undefined || minor > 99 || patch > 99)
    throw new Error(`${version} must be three numbers, with the last two at most 99.`);
  return ((major * 100 + minor) * 100 + patch) * 100 + build;
}

function changelogEntry(changelog: string, version: string): string {
  const entry = changelog
    .replaceAll("\r\n", "\n")
    .split(/^## /mu)
    .find((section) => section.startsWith(`${version}\n`))
    ?.slice(version.length)
    .trim();
  if (!entry) throw new Error(`CHANGELOG.md has no entry under "## ${version}".`);
  return entry;
}

/** Decides what a run of the release workflow builds, or that there is nothing to release. */
export function planRelease({
  branch,
  version,
  tags,
  changelog,
  run,
}: {
  readonly branch: string;
  /** The version in the root package.json. */
  readonly version: string;
  readonly tags: ReadonlyArray<string>;
  readonly changelog: string;
  /** Goes up by one with each run of the workflow. */
  readonly run: number;
}): ReleasePlan | undefined {
  if (branch === "develop")
    return { kind: "dev", version: `${version}-dev.${run}`, versionCode: run, notes: "" };
  if (branch !== "main" && !/^(?:release|hotfix)\//u.test(branch))
    throw new Error(`Nothing is built from ${branch}.`);

  // No release has this version: it is what package.json has before the first one.
  if (branch === "main" && version === "0.0.0") return undefined;
  if (tags.includes(`v${version}`)) throw new Error(`${version} was already released.`);
  const notes = changelogEntry(changelog, version);
  if (branch === "main")
    return { kind: "release", version, versionCode: versionCode(version, RELEASE), notes };

  if (branch.slice(branch.indexOf("/") + 1) !== version)
    throw new Error(`package.json has version ${version}, which doesn't match ${branch}.`);
  const prefix = `v${version}-rc.`;
  const earlier = tags
    .filter((tag) => tag.startsWith(prefix))
    .map((tag) => Number(tag.slice(prefix.length)));
  const candidate = Math.max(0, ...earlier) + 1;
  if (candidate >= RELEASE)
    throw new Error(`${version} already has ${RELEASE - 1} candidates, the most it can have.`);
  return {
    kind: "candidate",
    version: `${version}-rc.${candidate}`,
    versionCode: versionCode(version, candidate),
    notes,
  };
}
