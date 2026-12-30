#!/bin/sh
# Runs a script, such as test, in every app and package that has it and that changed since <base> or
# uses one that did. With "test", the core tests always run.
# Usage: sh tools/test-affected.sh origin/develop test
set -eu
base=$1
script=$2

# The PR workflow and local verify both start the fixtures for this change.
if ! git diff --quiet "$base...HEAD" -- packages/sources tools/source-fixtures .github/workflows/pr.yml; then
  export SOUNDFOLD_SOURCE_FIXTURES=1
fi

# Without this, a renamed script would pass by running nothing.
if ! grep -q "\"$script\":" apps/*/package.json packages/*/package.json; then
  echo "No app or package has a script called $script." >&2
  exit 1
fi

# pnpm sees only changes inside a package, and these files affect them all.
if git diff --quiet "$base...HEAD" -- .github .githooks '*.config.ts' 'tsconfig*.json' package.json pnpm-lock.yaml pnpm-workspace.yaml tools/licences.ts tools/shipped-licences.ts; then
  # The docs belong to the root project, whose own test script runs every test.
  set -- --filter "...[$(git merge-base "$base" HEAD)]" --filter '!soundfold'
  if [ "$script" = test ]; then set -- "$@" --filter @soundfold/core --fail-if-no-match; fi
  exec pnpm "$@" run --if-present "$script"
fi
exec pnpm --recursive run --if-present "$script"
