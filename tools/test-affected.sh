#!/bin/sh
# Runs the core tests, and the tests of every package that changed since <base> or uses one that did.
# Usage: sh tools/test-affected.sh origin/develop
set -eu
base=$1

# pnpm sees only changes inside a package, and these files affect them all.
if git diff --quiet "$base...HEAD" -- .github .githooks '*.config.ts' 'tsconfig*.json' package.json pnpm-lock.yaml pnpm-workspace.yaml; then
  # The docs belong to the root project, whose own test script runs every test.
  exec pnpm --filter @soundfold/core --filter "...[$(git merge-base "$base" HEAD)]" --filter '!soundfold' \
    --fail-if-no-match run test
fi
exec pnpm test
