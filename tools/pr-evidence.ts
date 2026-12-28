import { spawnSync } from "node:child_process";
import { basename } from "node:path";

function git(args: string[], input?: string) {
  const result = spawnSync("git", args, {
    encoding: "utf8",
    input,
    stdio: ["pipe", "pipe", "inherit"],
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`git ${args[0]} failed.`);
  return result.stdout.trim();
}

function publishEvidence() {
  const [pr, ...paths] = process.argv.slice(2);
  if (!pr || !/^[1-9][0-9]*$/.test(pr) || paths.length === 0) {
    throw new Error("Usage: pnpm --silent pr:evidence <PR number> <image> [image ...]");
  }

  const images = paths.map((path) => ({ path, name: basename(path) }));
  if (new Set(images.map(({ name }) => name)).size !== images.length) {
    throw new Error("Give each image in this upload a different filename.");
  }

  const target = git(["remote", "get-url", "--push", "origin"]);
  const githubRemote =
    /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/i;
  let repository = githubRemote.exec(target)?.[1];
  if (!repository) {
    // URL rewrites can replace the GitHub address with a different transport.
    const origin = git(["config", "--get", "remote.origin.url"]);
    const configuredPush = git(["config", "--default", origin, "--get", "remote.origin.pushurl"]);
    repository = githubRemote.exec(configuredPush)?.[1];
  }
  if (!repository)
    throw new Error("Set origin to push to the GitHub repository that holds the PR.");

  const entries = images.map(({ path, name }) => {
    const blob = git(["hash-object", "-w", "--no-filters", "--", path]);
    return `100644 blob ${blob}\t${name}\0`;
  });
  const tree = git(["mktree", "-z"], entries.join(""));
  const tag = `refs/tags/evidence/pr-${pr}`;
  const [previous] = git(["ls-remote", "--refs", target, tag]).split("\t");
  if (previous) {
    git([
      "fetch",
      "--no-tags",
      "--no-prune",
      "--no-write-fetch-head",
      "--no-auto-maintenance",
      target,
      previous,
    ]);
  }

  // Each batch has its own tree. Linking the commits keeps earlier images reachable.
  const parents = previous ? ["-p", previous] : [];
  const commit = git(["commit-tree", tree, ...parents, "-m", `docs: add pictures for PR #${pr}`]);
  git([
    "push",
    "--quiet",
    "--no-follow-tags",
    `--force-with-lease=${tag}:${previous ?? ""}`,
    target,
    `${commit}:${tag}`,
  ]);

  for (const { name } of images) {
    const label = name.replaceAll(/[\\[\]`*_<>!]/g, "\\$&").replaceAll(/[\r\n]/g, " ");
    const path = encodeURIComponent(name).replaceAll("(", "%28").replaceAll(")", "%29");
    console.log(`![${label}](https://github.com/${repository}/blob/${commit}/${path}?raw=true)`);
  }
}

try {
  publishEvidence();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
