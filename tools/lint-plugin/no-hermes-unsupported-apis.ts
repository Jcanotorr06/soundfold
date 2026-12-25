// Adapted from T3 Code. MIT, Copyright (c) 2026 T3 Tools Inc. See LICENSE.t3code.
import { defineRule, type ESTree } from "vite-plus/lint/plugins";

// What Hermes lacked in React Native 0.88, asked on a device. Everything inside one of these counts too.
// Intl.PluralRules and Intl.Locale aren't here, because apps/android adds them.
const UNSUPPORTED_GLOBAL_APIS = new Map([
  [
    "Intl.Segmenter",
    "Use a portable implementation or a simpler character-counting approximation.",
  ],
  ["Intl.ListFormat", "Write the list as a message in Lingui."],
  ["Intl.RelativeTimeFormat", "Write the time as a message in Lingui."],
  ["Intl.DurationFormat", "Write the length as a message in Lingui."],
  ["Intl.DisplayNames", "Write the names as messages in Lingui."],
  ["Array.fromAsync", "Use a loop with for await."],
  ["RegExp.escape", "Compare plain text instead."],
  ["Temporal", "Use Date, or DateTime from Effect."],
  ["Uint8Array.fromBase64", "Use atob."],
  ["crypto", "Have the app pass in what makes the ID, random value or hash."],
]);

const UNSUPPORTED_METHODS = new Map([
  [
    "toSorted",
    "Hermes does not implement Array#toSorted. Copy the array first: [...array].sort(...).",
  ],
]);

function memberName(node: ESTree.MemberExpression): string | null {
  const { property } = node;
  if (!node.computed && property.type === "Identifier") return property.name;
  if (property.type === "Literal" && typeof property.value === "string") return property.value;
  if (property.type === "TemplateLiteral" && property.expressions.length === 0)
    return property.quasis[0]?.value.cooked ?? null;
  return null;
}

function globalApiPath(node: ESTree.Node): string | null {
  if (node.type === "Identifier") return node.name;
  if (node.type !== "MemberExpression") return null;
  const object = globalApiPath(node.object);
  const property = memberName(node);
  if (object === null || property === null) return null;
  return ["globalThis", "global", "window"].includes(object) ? property : `${object}.${property}`;
}

export const noHermesUnsupportedApis = defineRule({
  meta: {
    type: "problem",
  },
  create(context) {
    function checkApi(node: ESTree.CallExpression | ESTree.NewExpression) {
      const path = globalApiPath(node.callee);
      for (const [api, replacement] of UNSUPPORTED_GLOBAL_APIS) {
        if (path !== api && !path?.startsWith(`${api}.`)) continue;
        context.report({
          node: node.callee,
          message: `Hermes does not implement ${api}. ${replacement}`,
        });
        return;
      }
      if (node.type !== "CallExpression" || node.callee.type !== "MemberExpression") return;
      const name = memberName(node.callee);
      const message = name === null ? undefined : UNSUPPORTED_METHODS.get(name);
      if (message !== undefined) context.report({ node: node.callee.property, message });
    }
    return { NewExpression: checkApi, CallExpression: checkApi };
  },
});
