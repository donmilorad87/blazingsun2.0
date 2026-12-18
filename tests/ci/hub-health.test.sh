#!/usr/bin/env bash
# Tests for scripts/ci/hub-health.sh, with /api/health answers served as files (curl reads file:// URLs).
# Run: tests/ci/hub-health.test.sh
set -euo pipefail

script="$(cd "$(dirname "$0")/../.." && pwd)/scripts/ci/hub-health.sh"
site="$(mktemp -d)"
trap 'rm -rf "$site"' EXIT
mkdir -p "$site/api"
failures=0

expect() { # expect <pass|fail> <description> <health body, or "missing"> [expected output fragment]
	local want="$1" name="$2" body="$3" fragment="${4:-}" output status
	rm -f "$site/api/health"
	[[ "$body" == missing ]] || printf '%s' "$body" > "$site/api/health"
	output="$(SITE_URL="file://$site" HUB_HEALTH_TRIES=2 HUB_HEALTH_WAIT_SEC=0 "$script" 2>&1)" && status=pass || status=fail
	if [[ "$status" == "$want" && ( -z "$fragment" || "$output" == *"$fragment"* ) ]]; then
		echo "  ✅ $name"
	else
		echo "  ❌ $name (wanted $want${fragment:+ containing \"$fragment\"}, got $status)"; echo "$output" | sed 's/^/       /'
		failures=$((failures + 1))
	fi
}

echo "hub-health.sh"
expect pass "a hub that answers passes"           '{"status":"ok","database":"ok","visits":1,"webp":true,"hub":"ok"}' 'hub: ok'
expect fail "a hub that is down fails"            '{"status":"ok","database":"ok","visits":1,"webp":true,"hub":"down"}' 'hub is down'
expect fail "an API without the hub field fails"  '{"status":"ok","database":"ok","visits":1,"webp":true}' 'hub is down'
expect fail "a hub field in some other value fails" '{"status":"ok","note":"\"hub\":\"ok\" soon","hub":"down"}' 'hub is down'
expect fail "an API that does not answer fails"   missing 'hub is down'

(( failures == 0 )) || { echo "$failures failed"; exit 1; }
echo "all passed"
