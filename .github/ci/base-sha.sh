#!/bin/sh
# Prints the commit a CI run compares against, so a check covers the whole change and not only the last push.
#   EVENT=<github.event_name> BEFORE=<github.event.before> MERGE_BASE_SHA=<merge_group.base_sha> sh .github/ci/base-sha.sh
# pull_request: the checkout is the merge commit, so its first parent is the base branch tip. `before` is NOT used: on a
#   second push it is the previous PR head, and a secret added in the first push would no longer be checked.
# merge_group: the queue's base. push and others: `before` when it is a real commit here, else the first parent.
set -eu
zero=0000000000000000000000000000000000000000
case "${EVENT:-}" in
  pull_request|pull_request_target) git rev-parse HEAD^1 ;;
  merge_group) if [ -n "${MERGE_BASE_SHA:-}" ]; then echo "$MERGE_BASE_SHA"; else git rev-parse HEAD^1; fi ;;
  *)
    before=${BEFORE:-}
    if [ -n "$before" ] && [ "$before" != "$zero" ] && git cat-file -e "$before^{commit}" 2>/dev/null; then
      echo "$before"
    else
      git rev-parse HEAD^1
    fi
    ;;
esac
