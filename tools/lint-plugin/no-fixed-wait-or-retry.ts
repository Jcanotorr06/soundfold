import { defineRule, type ESTree } from "vite-plus/lint/plugins";

const WAIT =
  "Wait for the event this test needs, or move the TestClock. Never wait for a fixed time.";
const RETRY = "Fix or remove a test that fails at random. Never retry it.";
const TIMERS = new Set(["setTimeout", "setInterval"]);
const EFFECT_WAITS = new Set(["sleep", "delay"]);

function memberName(node: ESTree.Node): string | null {
  return node.type === "MemberExpression" && !node.computed && node.property.type === "Identifier"
    ? node.property.name
    : null;
}

// Under it.effect the clock is the TestClock, so only it.live and TestClock.withLive really wait.
function runsOnRealClock(node: ESTree.Node): boolean {
  for (let current = node.parent; current; current = current.parent) {
    if (current.type !== "CallExpression") continue;
    const name = memberName(current.callee);
    if (name === "live" || name === "withLive") return true;
  }
  return false;
}

export const noFixedWaitOrRetry = defineRule({
  meta: { type: "problem" },
  create(context) {
    return {
      ImportDeclaration(node) {
        if (/^(node:)?timers\/promises$/u.test(node.source.value))
          context.report({ node, message: WAIT });
      },
      CallExpression(node) {
        const { callee } = node;
        const member = memberName(callee);
        if (callee.type === "Identifier" && TIMERS.has(callee.name)) {
          context.report({ node, message: WAIT });
        } else if (member === "waitForTimeout") {
          context.report({ node, message: WAIT });
        } else if (member !== null && EFFECT_WAITS.has(member) && runsOnRealClock(node)) {
          context.report({ node, message: WAIT });
        } else if (member === "flakyTest") {
          context.report({ node, message: RETRY });
        }
      },
      Property(node) {
        if (node.key.type !== "Identifier" || !["retry", "retries"].includes(node.key.name)) return;
        context.report({ node, message: RETRY });
      },
    };
  },
});
