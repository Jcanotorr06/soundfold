import { defineRule, type ESTree } from "vite-plus/lint/plugins";

// Tailwind classes that have a twin with "start" and "end". Others, such as object-left, have none.
const PHYSICAL = [
  // The value tells pl-4 and left-4 from words such as "pl-PL" and "left-handed".
  /^(?:(?:scroll-)?[mp][lr]|left|right)-(?:[\d[(]|(?:px|auto|full)$|safe(?:-|$))/u,
  /^(?:border|rounded)-(?:[lr]|[tb][lr])(?:-|$)/u,
  /^(?:text|float|clear)-(?:left|right)$/u,
  /^\[[a-z-]*(?:left|right)[a-z-]*:/u,
];

// The same for React Native's style objects. These names appear nowhere but in styles.
const PHYSICAL_STYLE =
  /^(?:(?:margin|padding)(?:Left|Right)|border(?:Left|Right)(?:Color|Width)|border(?:Top|Bottom)(?:Left|Right)Radius)$/u;

function keyName(key: ESTree.Node, computed: boolean): string | null {
  if (!computed && key.type === "Identifier") return key.name;
  return key.type === "Literal" && typeof key.value === "string" ? key.value : null;
}

// An object can hold "left" for other reasons, such as the insets of a screen.
function isInStyle(node: ESTree.Node): boolean {
  for (let current = node.parent; current; current = current.parent) {
    if (current.type === "JSXAttribute")
      return current.name.type === "JSXIdentifier" && /style$/iu.test(current.name.name);
    if (current.type === "CallExpression") {
      const { callee } = current;
      return (
        callee.type === "MemberExpression" &&
        callee.object.type === "Identifier" &&
        callee.object.name === "StyleSheet"
      );
    }
  }
  return false;
}

/** Takes off the variants, such as `md:` or `data-[side=left]:`, and the signs `!` and `-`. */
function bareClass(name: string): string {
  let depth = 0;
  let start = 0;
  for (let index = 0; index < name.length; index += 1) {
    const character = name[index];
    if (character === "[" || character === "(") depth += 1;
    else if (character === "]" || character === ")") depth -= 1;
    else if (character === ":" && depth === 0) start = index + 1;
  }
  return name.slice(start).replace(/^[!-]+|!$/gu, "");
}

export function leftRightClasses(text: string): Array<string> {
  return text
    .split(/[\s;]+/u)
    .filter((name) => PHYSICAL.some((pattern) => pattern.test(bareClass(name))));
}

// Styles written with "start" and "end" let a right-to-left layout be added later.
export const noLeftRight = defineRule({
  meta: { type: "problem" },
  create(context) {
    function check(node: ESTree.Node, text: string) {
      for (const name of leftRightClasses(text)) {
        context.report({
          node,
          message: `Write "${name}" with start or end, as in ms-4 or text-end.`,
        });
      }
    }
    return {
      Property(node) {
        const name = keyName(node.key, node.computed);
        if (name === null) return;
        const { value } = node;
        const isPhysical =
          PHYSICAL_STYLE.test(name) ||
          (/^(?:left|right)$/u.test(name) && isInStyle(node)) ||
          (name === "textAlign" &&
            value.type === "Literal" &&
            (value.value === "left" || value.value === "right"));
        if (!isPhysical) return;
        context.report({
          node,
          message: `Write "${name}" with start or end, as in marginStart or textAlign: "start".`,
        });
      },
      Literal(node) {
        if (typeof node.value === "string") check(node, node.value);
      },
      TemplateElement(node) {
        check(node, node.value.raw);
      },
    };
  },
});
