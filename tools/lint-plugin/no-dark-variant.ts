import { defineRule, type ESTree } from "vite-plus/lint/plugins";

import { classesIn, splitClass } from "./tailwind-classes.ts";

export function darkClasses(text: string): Array<string> {
  return classesIn(text).filter((name) => {
    const { variants, bare } = splitClass(name);
    return bare !== "" && variants.some((variant) => /^(?:not-)?dark$/u.test(variant));
  });
}

// The web app's theme variables hold a light and a dark value, and follow the theme forced in
// Settings. A dark: class follows only the device.
export const noDarkVariant = defineRule({
  meta: { type: "problem" },
  create(context) {
    function check(node: ESTree.Node, text: string) {
      for (const name of darkClasses(text)) {
        context.report({
          node,
          message: `Replace "${name}" with a theme variable, which has a light and a dark value.`,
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
