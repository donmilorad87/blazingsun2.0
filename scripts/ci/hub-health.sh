#!/usr/bin/env bash
# Fails unless the live site's API reports its live hub up: GET $SITE_URL/api/health → "hub": "ok". Prints the answer.
# Run after scripts/start-hub.sh (scripts/deploy.sh, .github/workflows/hub.yml): it checks the hub the way the site's
# PHP reaches it, through its socket file. Tries a few times, as a hub that was just started may need a moment.
# Usage: SITE_URL=https://blazingsun.space scripts/ci/hub-health.sh
set -euo pipefail

SITE_URL="${SITE_URL:-https://blazingsun.space}"
tries="${HUB_HEALTH_TRIES:-5}"
wait_sec="${HUB_HEALTH_WAIT_SEC:-3}"
[[ "$tries" =~ ^[1-9][0-9]?$ && "$wait_sec" =~ ^[0-9]+$ ]] || { echo "HUB_HEALTH_TRIES must be 1-99, HUB_HEALTH_WAIT_SEC a number" >&2; exit 2; }

health=""
for (( try = 1; try <= tries; try++ )); do
	health="$(curl --silent --show-error --fail --max-time 30 -A "blazingsun-deploy" "$SITE_URL/api/health" 2>&1 || true)"
	if jq --exit-status '.hub == "ok"' <<< "$health" > /dev/null 2>&1; then
		echo "hub: ok"
		exit 0
	fi
	(( try == tries )) || sleep "$wait_sec"
done
echo "the live hub is down: $SITE_URL/api/health answered: $health" >&2
exit 1
