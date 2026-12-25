// Adapted from T3 Code. MIT, Copyright (c) 2026 T3 Tools Inc. See LICENSE.t3code.
import { defineRule, type ESTree } from "vite-plus/lint/plugins";

const MEMO_HOOKS = new Set(["useCallback", "useMemo"]);

function calledName(callee: ESTree.Node): string | null {
  if (callee.type === "Identifier") return callee.name;
  if (
    callee.type === "MemberExpression" &&
    !callee.computed &&
    callee.object.type === "Identifier" &&
    callee.object.name === "React" &&
    callee.property.type === "Identifier"
  ) {
    return callee.property.name;
  }
  return null;
}

export const noManualMemo = defineRule({
  meta: { type: "suggestion" },
  create(context) {
    return {
      CallExpression(node) {
        const name = calledName(node.callee);
        if (name === null || !MEMO_HOOKS.has(name)) return;
        context.report({
          node: node.callee,
          message: `Drop ${name}: React Compiler does this. Write the plain value or function.`,
        });
      },
    };
  },
});
