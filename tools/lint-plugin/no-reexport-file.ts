import { defineRule } from "vite-plus/lint/plugins";

const PACKAGE_ENTRY = /[\\/]packages[\\/][^\\/]+[\\/]src[\\/]index\.ts$/u;

// A package has one public entry file, so nothing else should exist only to pass exports on.
export const noReexportFile = defineRule({
  meta: { type: "problem" },
  create(context) {
    if (PACKAGE_ENTRY.test(context.filename)) return {};
    return {
      Program(node) {
        const statements = node.body.filter((statement) => statement.type !== "ImportDeclaration");
        const onlyReexports = statements.every(
          (statement) =>
            statement.type === "ExportAllDeclaration" ||
            (statement.type === "ExportNamedDeclaration" && statement.declaration === null),
        );
        if (statements.length === 0 || !onlyReexports) return;
        context.report({
          node,
          message:
            "Import from the file that defines this. Only a package's entry file re-exports.",
        });
      },
    };
  },
});
