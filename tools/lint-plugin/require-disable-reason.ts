// Adapted from T3 Code. MIT, Copyright (c) 2026 T3 Tools Inc. See LICENSE.t3code.
import { defineRule } from "vite-plus/lint/plugins";

const EFFECT_DIRECTIVE = /^\s*\*?\s*@effect-diagnostics/u;

// TypeScript's own directives are covered by typescript/ban-ts-comment.
export const requireDisableReason = defineRule({
  meta: { type: "suggestion" },
  create(context) {
    const { sourceCode } = context;
    return {
      Program() {
        for (const directive of sourceCode.getDisableDirectives().directives) {
          if (directive.type === "enable") continue;
          if (directive.type === "disable") {
            context.report({
              loc: directive.node.loc,
              message: "Disable the rule on one line only: use oxlint-disable-next-line.",
            });
          } else if (!directive.justification?.trim()) {
            context.report({
              loc: directive.node.loc,
              message: "Say why in the same comment: `-- reason`.",
            });
          }
        }
        for (const comment of sourceCode.getAllComments()) {
          if (!EFFECT_DIRECTIVE.test(comment.value)) continue;
          context.report({
            loc: comment.loc,
            message: "Write this as `oxlint-disable-next-line effecttsgo/<rule> -- reason`.",
          });
        }
      },
    };
  },
});
