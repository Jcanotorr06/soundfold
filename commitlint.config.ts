import { RuleConfigSeverity, type UserConfig } from "@commitlint/types";

const SCOPES = ["core", "sources", "design", "text", "web", "desktop", "android"];

const config: UserConfig = {
  extends: ["@commitlint/config-conventional"],
  // By default it lets through fixup!, Merge, Revert and bare version messages.
  defaultIgnores: false,
  rules: { "scope-enum": [RuleConfigSeverity.Error, "always", SCOPES] },
};

export default config;
