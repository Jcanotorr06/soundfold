import { defineRule, type ESTree } from "vite-plus/lint/plugins";

/** The link that a `render` prop draws, as an element or from a function that returns one. */
function linkIn(node: ESTree.Node | null | undefined): string | null {
  if (!node) return null;
  if (node.type === "JSXExpressionContainer") return linkIn(node.expression);
  if (node.type === "ArrowFunctionExpression" || node.type === "FunctionExpression")
    return linkIn(node.body);
  if (node.type === "BlockStatement")
    return node.body.map(linkIn).find((name) => name !== null) ?? null;
  if (node.type === "ReturnStatement") return linkIn(node.argument);
  if (node.type !== "JSXElement") return null;
  const { name } = node.openingElement;
  return name.type === "JSXIdentifier" && /^(?:a|Link)$/u.test(name.name) ? name.name : null;
}

// Base UI announces whatever a Button renders as a button, so a link would lose its role.
export const noLinkInButton = defineRule({
  meta: { type: "problem" },
  create(context) {
    return {
      JSXOpeningElement(node) {
        if (node.name.type !== "JSXIdentifier" || node.name.name !== "Button") return;
        for (const attribute of node.attributes) {
          if (attribute.type !== "JSXAttribute" || attribute.name.name !== "render") continue;
          const link = linkIn(attribute.value);
          if (link === null) continue;
          context.report({
            node: attribute,
            message: `Write <${link} className={buttonVariants()}>, because Button announces a link as a button.`,
          });
        }
      },
    };
  },
});
