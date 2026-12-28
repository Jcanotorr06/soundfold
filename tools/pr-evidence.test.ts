import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterEach, beforeEach, expect, test } from "vite-plus/test";

const command = fileURLToPath(new URL("./pr-evidence.ts", import.meta.url));
let directory: string;
let remote: string;
const url = "https://github.com/example/soundfold.git";

function git(args: string[], cwd = directory) {
  return execFileSync("git", args, { cwd, encoding: "utf8", stdio: "pipe" }).trim();
}

function publish(cwd: string, ...paths: string[]) {
  return execFileSync(process.execPath, [command, "42", ...paths], {
    cwd,
    encoding: "utf8",
    stdio: "pipe",
  }).trim();
}

function initCheckout(cwd: string) {
  git(["init", "--initial-branch=work", cwd]);
  git(["config", "user.name", "Soundfold test"], cwd);
  git(["config", "user.email", "test@example.com"], cwd);
  git(["config", "commit.gpgSign", "false"], cwd);
  git(["remote", "add", "origin", url], cwd);
  git(["config", `url.${pathToFileURL(remote).href}.insteadOf`, url], cwd);
}

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "soundfold-evidence-"));
  remote = join(directory, "remote.git");
  git(["init", "--bare", remote]);
  initCheckout(directory);
  writeFileSync(join(directory, "tracked.txt"), "committed");
  git(["add", "tracked.txt"]);
  git(["commit", "-m", "initial checkout"]);
});

afterEach(() => {
  rmSync(directory, { recursive: true, force: true });
});

test("publishes images by commit without changing a dirty checkout", { timeout: 30_000 }, () => {
  const branch = git(["symbolic-ref", "HEAD"]);
  const head = git(["rev-parse", "HEAD"]);
  const tracked = join(directory, "tracked.txt");
  writeFileSync(tracked, "staged");
  git(["add", "tracked.txt"]);
  const index = readFileSync(join(directory, ".git", "index"));
  writeFileSync(tracked, "unstaged");

  const image = "browser before (#1).png";
  const after = "browser-after.png";
  writeFileSync(join(directory, image), "before bytes");
  writeFileSync(join(directory, after), "after bytes");

  const markdown = publish(directory, image, join(directory, after));
  const commit = git(["rev-parse", "refs/tags/evidence/pr-42"], remote);
  expect(markdown).toBe(
    `![${image}](https://github.com/example/soundfold/blob/${commit}/browser%20before%20%28%231%29.png?raw=true)\n` +
      `![${after}](https://github.com/example/soundfold/blob/${commit}/browser-after.png?raw=true)`,
  );
  expect(git(["show", `${commit}:${image}`], remote)).toBe("before bytes");
  expect(git(["show", `${commit}:${after}`], remote)).toBe("after bytes");
  expect(git(["for-each-ref", "--format=%(refname)"], remote)).toBe("refs/tags/evidence/pr-42");
  expect(git(["rev-list", commit], remote)).toBe(commit);
  expect(git(["symbolic-ref", "HEAD"])).toBe(branch);
  expect(git(["rev-parse", "HEAD"])).toBe(head);
  expect(readFileSync(join(directory, ".git", "index"))).toEqual(index);
  expect(readFileSync(tracked, "utf8")).toBe("unstaged");
  expect(readFileSync(join(directory, image), "utf8")).toBe("before bytes");
  expect(readFileSync(join(directory, after), "utf8")).toBe("after bytes");
});

test(
  "keeps earlier image links when another checkout uploads a new batch",
  { timeout: 30_000 },
  () => {
    const image = "library.png";
    const tag = "refs/tags/evidence/pr-42";
    writeFileSync(join(directory, image), "before bytes");
    const before = publish(directory, image);
    const first = git(["rev-parse", tag], remote);

    const secondCheckout = join(directory, "second-checkout");
    initCheckout(secondCheckout);
    git(["remote", "set-url", "origin", "https://github.com/example/upstream.git"], secondCheckout);
    git(["remote", "set-url", "--push", "origin", url], secondCheckout);
    writeFileSync(join(secondCheckout, image), "after bytes");
    const after = publish(secondCheckout, image);
    const second = git(["rev-parse", tag], remote);

    expect(before).toContain(`/blob/${first}/library.png?raw=true`);
    expect(after).toContain(
      `https://github.com/example/soundfold/blob/${second}/library.png?raw=true`,
    );
    expect(git(["rev-list", second], remote).split(/\r?\n/)).toEqual([second, first]);
    expect(git(["show", `${first}:${image}`], remote)).toBe("before bytes");
    expect(git(["show", `${second}:${image}`], remote)).toBe("after bytes");
  },
);
