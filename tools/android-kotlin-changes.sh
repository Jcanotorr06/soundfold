#!/bin/sh
# Print the changes that require a native Android check in the PR workflow and local verify.
set -eu
git diff --name-only "$1...HEAD" -- '*.kt' '*.kts' patches apps/android/modules apps/android/plugins apps/android/app.json apps/android/app.config.ts apps/android/package.json pnpm-workspace.yaml pnpm-lock.yaml .github/workflows/pr.yml tools/android-kotlin-changes.sh tools/licences.ts tools/shipped-licences.ts
