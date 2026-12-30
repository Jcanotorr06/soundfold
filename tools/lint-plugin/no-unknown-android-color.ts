import { readFileSync } from "node:fs";

import { defineRule, type ESTree } from "vite-plus/lint/plugins";

import { classesIn, splitClass } from "./tailwind-classes.ts";

// These utility families can take a named color. Match the family first so a width like
// border-s-2 or a position like from-20% isn't mistaken for a color.
const COLOR_UTILITY =
  /^(?:accent|bg|border(?:-[xysetrbl]|-bs|-be)?|caret|decoration|divide(?:-[xy])?|fill|from|inset-ring|mask-(?:[btlrxy]|conic|linear|radial)-(?:from|to)|outline|placeholder|ring(?:-offset)?|scrollbar-(?:thumb|track)|(?:drop-|inset-|text-)?shadow|stroke|text|to|via)-(.+)$/u;
const NAMED_VALUE = /^[a-z][\w-]*$/iu;
const NON_COLOR = [
  /^text-(?:xs|sm|base|lg|xl|left|center|right|justify|start|end|wrap|nowrap|balance|pretty|ellipsis|clip|shadow)$/u,
  /^bg-(?:(?:blend|clip|conic|gradient|linear|origin|radial|repeat)(?:-|$)|(?:auto|contain|cover|fixed|local|no-repeat|none|scroll)$)/u,
  /^bg-(?:top|right|bottom|left|center)(?:-(?:top|right|bottom|left))?$/u,
  /^border-(?:[xysetrbl]|bs|be|collapse|separate|continuous|circular)$|^border-spacing-/u,
  /^(?:border|divide|outline)-(?:solid|dashed|dotted|double|hidden|none)$/u,
  /^(?:divide-[xy](?:-reverse)?|fill-none|stroke-none|via-none|outline-offset-.+|ring-inset|accent-auto)$/u,
  /^decoration-(?:auto|from-font|solid|double|dotted|dashed|wavy)$/u,
  /^(?:(?:drop-|inset-|text-)?shadow)-(?:xs|sm|md|lg|xl|initial|none|inner)$/u,
];

const android = new URL("../../apps/android/src/", import.meta.url);

function readCss(file: string): string {
  return readFileSync(new URL(file, android), "utf8").replace(/\/\*[\s\S]*?\*\//gu, "");
}

function loadStyleNames() {
  const styles = readCss("styles.css");
  const theme = (styles + readCss("tokens.css")).matchAll(/@theme\b[^{}]*\{([^}]*)\}/gu);
  const colors = new Set(["current", "inherit", "transparent"]);
  const utilities = new Set<string>();
  for (const [, declarations = ""] of theme) {
    for (const [, name, value] of declarations.matchAll(/--color-([\w-]+)\s*:\s*([^;]+)/gu)) {
      if (name === undefined) continue;
      if (value?.trim() === "initial") colors.delete(name);
      else colors.add(name);
    }
    for (const [, name] of declarations.matchAll(/--text-((?:\w+-)*\w+)\s*:/gu)) {
      if (name !== undefined) utilities.add("text-" + name);
    }
  }
  for (const [, name] of styles.matchAll(/@utility\s+([\w-]+)\s*\{/gu)) {
    if (name !== undefined) utilities.add(name);
  }
  return { colors, utilities };
}

let styleNames: ReturnType<typeof loadStyleNames> | undefined;

function isClassText(node: ESTree.Node, text: string): boolean {
  for (let current = node.parent; current; current = current.parent) {
    if (current.type === "JSXAttribute")
      return current.name.type === "JSXIdentifier" && /className$/iu.test(current.name.name);
    if (current.type === "TaggedTemplateExpression") return false;
  }
  // Class lists also live in local constants and lookup tables. Skip sentence-case prose there.
  return !/^\s*[A-Z][a-z]+\s/u.test(text);
}

export const noUnknownAndroidColor = defineRule({
  meta: { type: "problem" },
  create(context) {
    const { colors, utilities } = (styleNames ??= loadStyleNames());

    function check(node: ESTree.Node, text: string) {
      if (!isClassText(node, text)) return;
      for (const name of classesIn(text)) {
        const { bare } = splitClass(name);
        const [utility = ""] = bare.split("/", 1);
        const [, color] = COLOR_UTILITY.exec(utility) ?? [];
        if (color === undefined || !NAMED_VALUE.test(color) || colors.has(color)) continue;
        if (utilities.has(utility) || NON_COLOR.some((pattern) => pattern.test(utility))) continue;
        context.report({
          node,
          message: `"${name}" names a color missing from apps/android/src/styles.css.`,
        });
      }
    }

    return {
      Literal(node) {
        if (typeof node.value === "string") check(node, node.value);
      },
      TemplateElement(node) {
        check(node, node.value.raw);
      },
    };
  },
});
