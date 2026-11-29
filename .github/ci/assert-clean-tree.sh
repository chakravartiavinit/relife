#!/bin/sh
# Fails when the steps before it changed a tracked file or left an untracked one (a lockfile rewrite, a generated
# file that was not committed). Ignored build output (.next, dist) does not count.
set -eu
changes=$(git status --porcelain)
if [ -n "$changes" ]; then
  echo "$changes"
  echo "::error::The build changed tracked files or added untracked ones. Run it locally and commit the result."
  exit 1
fi
echo "Working tree is clean."
