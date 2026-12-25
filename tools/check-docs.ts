import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import * as path from "node:path";

import GithubSlugger from "github-slugger";
import { fromMarkdown } from "mdast-util-from-markdown";
import { toString } from "mdast-util-to-string";
import { visit } from "unist-util-visit";

// Checks what docs/code-rules.md#docs lists. Links to other websites are never opened.

// Paths the guides may name before they exist. The ticket that adds one removes it here.
const PLANNED = [
  "CHANGELOG.md",
  "apps/android",
  "apps/desktop",
  "apps/web",
  "docs/setup",
  "patches",
];

const GUIDE = /^docs\/(setup\/)?[^/]+\.md$/u;
const NEEDS_ROW = /^docs\/[^/]+\.md$/u;
const PATH_LIKE = /^[\w.@-]+(\/[\w.@-]+)*\/?$/u;
const ROOT_FILE = /^[\w.-]+\.(js|json|md|ts|yaml)$/u;

const files = execFileSync(
  "git",
  ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
  {
    encoding: "utf8",
  },
)
  .split("\0")
  .filter((file) => file !== "" && existsSync(file));

// Compared as text, so that a wrong capital letter fails on Windows as it does on GitHub.
const paths = new Set(["."]);
for (const file of files) {
  for (let current = file; current !== "."; current = path.posix.dirname(current))
    paths.add(current);
}
const rootFolders = new Set(
  [...paths, ...PLANNED].filter((name) => name.includes("/")).map((name) => name.split("/")[0]),
);
const isPlanned = (name: string) =>
  PLANNED.some((planned) => name === planned || name.startsWith(`${planned}/`));

interface Doc {
  readonly text: string;
  readonly headings: Set<string>;
  readonly links: Array<{ readonly url: string; readonly line: number }>;
  readonly code: Array<{ readonly value: string; readonly line: number }>;
}

function read(file: string): Doc {
  const text = readFileSync(file, "utf8");
  const doc: Doc = { text, headings: new Set(), links: [], code: [] };
  const slugger = new GithubSlugger();
  visit(fromMarkdown(text), (node) => {
    const line = node.position?.start.line ?? 0;
    if (node.type === "heading") doc.headings.add(slugger.slug(toString(node)));
    if (node.type === "link" || node.type === "image" || node.type === "definition") {
      doc.links.push({ url: node.url, line });
    }
    if (node.type === "inlineCode" || node.type === "code") {
      for (const value of node.value.split(/\s+/u)) doc.code.push({ value, line });
    }
  });
  return doc;
}

const docs = new Map(
  files.filter((file) => file.endsWith(".md")).map((file) => [file, read(file)]),
);
const problems: Array<string> = [];
const guidesWithRow = new Set<string>();

for (const [file, doc] of docs) {
  const lines = doc.text.split("\n");

  for (const { url, line } of doc.links) {
    if (/^([a-z][a-z\d+.-]*:|\/\/)/iu.test(url)) continue;
    const [linked = "", heading] = decodeURIComponent(url).split("#");
    const from = linked.startsWith("/") ? "." : path.posix.dirname(file);
    const joined = path.posix.join(from, linked).replace(/\/$/u, "");
    const target = linked === "" ? file : joined;

    if (!paths.has(target)) {
      problems.push(`${file}:${line} links to ${url}, which doesn't exist.`);
    } else if (heading !== undefined && docs.get(target)?.headings.has(heading) === false) {
      problems.push(`${file}:${line} links to ${url}, but ${target} has no such heading.`);
    }
    if (file === "AGENTS.md" && lines[line - 1]?.endsWith(`](${url}) |`)) guidesWithRow.add(target);
  }

  if (!GUIDE.test(file)) continue;
  for (const { value, line } of doc.code) {
    const name = value.replace(/\/$/u, "");
    const namesRepoPath =
      ROOT_FILE.test(name) ||
      (PATH_LIKE.test(value) && value.includes("/") && rootFolders.has(name.split("/")[0]));
    if (namesRepoPath && !paths.has(name) && !isPlanned(name)) {
      problems.push(`${file}:${line} names \`${value}\`, which doesn't exist.`);
    }
  }
}

for (const planned of PLANNED) {
  if (paths.has(planned))
    problems.push(`${planned} exists now. Remove it from PLANNED in tools/check-docs.ts.`);
}

for (const file of docs.keys()) {
  if (NEEDS_ROW.test(file) && !guidesWithRow.has(file)) {
    problems.push(`${file} has no row in the table in AGENTS.md.`);
  }
}

if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exitCode = 1;
}
