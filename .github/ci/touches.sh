#!/bin/sh
# Exits 0 when a file changed between <base> and HEAD matches <regex>, 1 when none does, 2 on a git error.
#   sh .github/ci/touches.sh <base> <regex>
# Lets a job inside ci.yml decide whether to run, so it stays under ci-ok (a path-filtered workflow cannot be required).
set -u
base=${1:?usage: touches.sh <base> <regex>}
re=${2:?usage: touches.sh <base> <regex>}
if ! files=$(git diff --name-only "$base" HEAD); then
  echo "touches: cannot diff $base against HEAD" >&2
  exit 2
fi
hits=$(printf '%s\n' "$files" | grep -E "$re" || true)
if [ -n "$hits" ]; then
  printf 'changed:\n%s\n' "$hits"
  exit 0
fi
echo "no changed file matches $re"
exit 1
