import { defineRule } from "vite-plus/lint/plugins";

// The core and the Sources report failures as typed errors, which exceptions would bypass.
export const noExceptions = defineRule({
  meta: { type: "problem" },
  create(context) {
    return {
      ThrowStatement(node) {
        context.report({
          node,
          message: "Fail with a typed error (Effect.fail), or Effect.die for a bug.",
        });
      },
      TryStatement(node) {
        context.report({
          node,
          message: "Wrap code that can throw in Effect.try or Effect.tryPromise.",
        });
      },
    };
  },
});
