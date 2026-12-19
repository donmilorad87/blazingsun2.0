#!/usr/bin/env bash
# Tests for the concurrency rules of .github/workflows/ci-cd.yml: GitHub keeps one pending run per group and
# cancels the older one, so runs on master must not share a group, and deploys must share exactly one.
# Run: tests/ci/workflow-concurrency.test.sh
set -euo pipefail

workflow="$(cd "$(dirname "$0")/../.." && pwd)/.github/workflows/ci-cd.yml"
failures=0

block() { # block <indent of the "concurrency:" key>: that block's two settings, without comments
	awk -v key="$1concurrency:" '$0 == key { left = 2; next } left && !/^ *#/ { print; left-- }' "$workflow"
}

expect() { # expect <description> <text> <fragment the text must contain>
	if [[ "$2" == *"$3"* ]]; then
		echo "  ✅ $1"
	else
		echo "  ❌ $1 (wanted \"$3\")"; echo "$2" | sed 's/^/       /'
		failures=$((failures + 1))
	fi
}

echo "ci-cd.yml concurrency"
runs="$(block '')"
deploy="$(block '    ')"
expect "every run on master has a group of its own"  "$runs"   "github.ref == 'refs/heads/master' && github.run_id"
expect "other refs keep one group per ref"           "$runs"   "|| github.ref }}"
expect "only superseded PR runs are cancelled"       "$runs"   "cancel-in-progress: \${{ github.event_name == 'pull_request' }}"
expect "deploys share one group"                     "$deploy" "group: deploy-production"
expect "a running deploy is never cancelled"         "$deploy" "cancel-in-progress: false"

(( failures == 0 )) || { echo "$failures failed"; exit 1; }
echo "all passed"
