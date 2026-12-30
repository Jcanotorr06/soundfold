import { readFileSync } from "node:fs";

import { defineRule, type ESTree } from "vite-plus/lint/plugins";

import { classesIn, splitClass } from "./tailwind-classes.ts";

// These utility families can take a named color. Match the family first so a width like
// border-s-2 or a position like from-20% isn't mistaken for a color.
const COLOR_UTILITY =
  /^(?:accent|bg|border(?:-[xysetrbl])?|caret|decoration|divide(?:-[xy])?|fill|from|outline|placeholder|ring(?:-offset)?|(?:drop-|inset-|text-)?shadow|stroke|text|to|via)-(.+)$/u;
const NAMED_VALUE = /^[a-z][\w-]*$/iu;
const NON_COLOR = [
  /^text-(?:xs|sm|base|lg|xl|left|center|right|justify|start|end|wrap|nowrap|balance|pretty|ellipsis|clip|shadow)$/u,
  /^bg-(?:(?:blend|clip|conic|gradient|linear|origin|position|radial|repeat|size)(?:-|$)|(?:auto|contain|cover|fixed|local|no-repeat|none|scroll)$)/u,
  /^bg-(?:top|right|bottom|left|center)(?:-(?:top|right|bottom|left))?$/u,
  /^border-(?:[xysetrbl]|collapse|separate)$|^border-spacing-/u,
  /^(?:border|divide|outline)-(?:solid|dashed|dotted|double|hidden|none)$/u,
  /^(?:divide-[xy]-reverse|fill-none|outline-offset-.+|ring-inset|accent-auto)$/u,
  /^decoration-(?:auto|from-font|solid|double|dotted|dashed|wavy)$/u,
  /^(?:(?:drop-|inset-|text-)?shadow)-(?:xs|sm|md|lg|xl|none|inner)$/u,
];

const android = new URL("../../apps/android/src/", import.meta.url);

function androidUtilities() {
  const styles = readFileSync(new URL("styles.css", android), "utf8");
  const tokens = readFileSync(new URL("tokens.css", android), "utf8");
  const colors = new Set(["current", "inherit", "transparent"]);
  for (const [, name] of styles.matchAll(/^\s*--color-([\w-]+)\s*:/gmu)) {
    if (name !== undefined) colors.add(name);
  }
  const utilities = new Set<string>();
  for (const [, name] of tokens.matchAll(/^\s*--text-((?:\w+-)*\w+)\s*:/gmu)) {
    if (name !== undefined) utilities.add("text-" + name);
  }
  for (const [, name] of styles.matchAll(/^\s*@utility\s+([\w-]+)\s*\{/gmu)) {
    if (name !== undefined) utilities.add(name);
  }
  return { colors, utilities };
}

let known: ReturnType<typeof androidUtilities> | undefined;

export const noUnknownAndroidColor = defineRule({
  meta: { type: "problem" },
  create(context) {
    const { colors, utilities } = (known ??= androidUtilities());

    function check(node: ESTree.Node, text: string) {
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
