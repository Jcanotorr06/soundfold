#!/bin/sh
# Checks the message of every commit since <base>, except merge commits. GitHub writes those from
# the PR's title, which has its own check, and its description, which has longer lines than allowed.
# Usage: sh tools/check-commits.sh origin/develop <head>
set -eu
commits=$(git rev-list --no-merges "$1..$2")
failed=0
for commit in $commits; do
  git log -1 --format=%B "$commit" | pnpm exec commitlint || failed=1
done
exit $failed
