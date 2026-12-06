#!/usr/bin/env bash
# Deploys dist/ to Hostinger over SSH:
#   1. writes the PHP API config            4. runs DB migrations (/api stays reachable during maintenance)
#   2. maintenance mode on (.maintenance)   5. checks /api/health
#   3. rsync: only changed files are sent   6. maintenance mode off
#   7. the live hub (hub/server.mjs): started if it does not run, started again if its code changed
# Nothing on the server is ever deleted: public_html also holds other sites (talkila/) and files outside dist/ (PDFs).
# If a step after 2 fails, the site STAYS in maintenance (never half-deployed). Recover: rm <DEPLOY_PATH>/.maintenance
# Credentials come from environment variables (GitHub Actions vars/secrets) or, locally, from .env (see .env.example).
set -euo pipefail
cd "$(dirname "$0")/.."

if [[ -f .env ]]; then
	# Export everything from .env: helper scripts (write-api-config.sh) run as child processes.
	set -a
	# shellcheck disable=SC1091
	source .env
	set +a
fi
: "${SSH_HOST:?missing — set it in .env or as a variable}" "${SSH_PORT:?missing}" "${SSH_USER:?missing}" "${DEPLOY_PATH:?missing}" "${SSH_KEY_FILE:?missing}"
: "${DB_HOST:?missing}" "${DB_PORT:?missing}" "${DB_NAME:?missing}" "${DB_USER:?missing}" "${DB_PASSWORD:?missing}" "${MIGRATION_TOKEN:?missing}"
SITE_URL="${SITE_URL:-https://blazingsun.space}"
# The live hub: its folder (relative to the SSH home, outside the site) and the Node it runs on, with the checksum
# nodejs.org publishes for that archive (SHASUMS256.txt).
HUB_DIR="${HUB_DIR:-blazing-hub}"
HUB_NODE=v22.11.0
HUB_NODE_SHA256=4f862bab52039835efbe613b532238b6e4dde98d139a34e6923193e073438b13
[[ "$HUB_DIR" =~ ^[A-Za-z0-9_-]+$ ]] || { echo "HUB_DIR must be a plain folder name (got: $HUB_DIR)" >&2; exit 1; }
summary="${GITHUB_STEP_SUMMARY:-/dev/null}"
for required in dist/asset-manifest.json dist/.htaccess dist/maintenance.php dist/api/index.php dist/api/page.php dist/api/.htaccess hub/server.mjs; do
	# The .htaccess files route the page and /api/* to PHP; without them every page is a 404 (one was once lost in a CI artifact).
	[[ -f "$required" ]] || { echo "dist/ is incomplete: $required is missing — run npm run build first" >&2; exit 1; }
done
[[ "$DEPLOY_PATH" != /* && "$DEPLOY_PATH" != *..* ]] \
	|| { echo "DEPLOY_PATH must be relative to the SSH home and contain no '..' (got: $DEPLOY_PATH)" >&2; exit 1; }

ssh_opts=(-p "$SSH_PORT" -i "$SSH_KEY_FILE" -o BatchMode=yes -o IdentitiesOnly=yes
	-o StrictHostKeyChecking=yes -o UserKnownHostsFile="$PWD/deploy/known_hosts" -o ConnectTimeout=30)
remote() { # remote <script>: runs a bash script in DEPLOY_PATH on the server
	ssh "${ssh_opts[@]}" "$SSH_USER@$SSH_HOST" "cd $(printf '%q' "$DEPLOY_PATH") && bash -euo pipefail -s" <<< "$1"
}

maintenance=off
# The API config holds the DB password: it exists in dist/ only during the upload.
on_exit() {
	local status=$?
	rm -f dist/api/config/config.php
	if (( status != 0 )) && [[ "$maintenance" == on ]]; then
		echo "::error title=Deploy failed — site left in maintenance mode::Fix the cause, then redeploy or run: rm $DEPLOY_PATH/.maintenance"
		echo "### ❌ Deploy failed — blazingsun.space is in **maintenance mode** until a redeploy or \`rm .maintenance\`" >> "$summary"
	fi
}
trap on_exit EXIT
scripts/write-api-config.sh dist/api/config/config.php

echo "▶ Maintenance mode on"
remote "touch .maintenance"
maintenance=on
code=$(curl --silent --output /dev/null --write-out '%{http_code}' --max-time 30 -A "blazingsun-deploy" "$SITE_URL/?ci=$RANDOM" || true)
if [[ "$code" == 503 ]]; then
	echo "  maintenance page is live (HTTP 503)"
else
	echo "::warning title=Maintenance page not confirmed::$SITE_URL returned HTTP $code instead of 503 (bot protection, or the new .htaccess is not live yet — it is on the next deploy)."
fi

echo "▶ Uploading changed files (rsync)"
started=$SECONDS
# --delay-updates: changed files are swapped in together at the end, so a failed transfer changes nothing.
# No --delete (see header). .maintenance is the flag file, talkila/ another site: both are never touched.
rsync -rlz --checksum --delay-updates --omit-dir-times --no-perms --no-owner --no-group --chmod=D755,F644 \
	--itemize-changes --exclude='/.maintenance' --exclude='/talkila/' \
	-e "ssh ${ssh_opts[*]}" dist/ "$SSH_USER@$SSH_HOST:$DEPLOY_PATH/" > rsync.log
grep '^<f' rsync.log | head -n 300 || true # only shows the list; rsync's own status is checked above
transferred=$(grep -c '^<f' rsync.log || true)
elapsed=$((SECONDS - started))
echo "  $transferred files sent in ${elapsed}s"

# The page used to be a static index.html; it is rendered by api/page.php now. Remove the old file so it can never be
# served instead. The config holds the DB password: readable by the site's own user only.
remote "rm -f index.html && chmod 600 api/config/config.php"

# Migrations run through the token-protected API endpoint (/api is excluded from maintenance mode).
echo "▶ Running database migrations"
migration_response="$(curl --silent --show-error --fail-with-body --retry 2 --max-time 60 -X POST \
	-H "Authorization: Bearer $MIGRATION_TOKEN" -A "blazingsun-deploy" "$SITE_URL/api/migrations")" || {
	echo "Migrations failed: $migration_response" >&2
	exit 1
}
echo "  migrations: $migration_response"

echo "▶ Checking API health"
health_response="$(curl --silent --show-error --fail-with-body --retry 2 --max-time 30 -A "blazingsun-deploy" "$SITE_URL/api/health")" || {
	echo "Health check failed: $health_response" >&2
	exit 1
}
echo "  health: $health_response"
if [[ "$health_response" == *'"webp":false'* ]]; then
	echo "::warning title=No WebP on the host::PHP GD cannot write WebP here; admin uploads get PNG variants only."
fi

echo "▶ Maintenance mode off"
remote "rm -f .maintenance"
maintenance=off

# The live hub: a Node process in the account's home folder (HUB_DIR, outside the site) that listens on a socket
# file in the API's storage, where PHP looks for it. The host has no Node, so one is fetched once and its checksum
# checked. Without the hub the site works as before (the games ask every two seconds): a failure here is a warning.
echo "▶ Live hub"
hub_status="not running"
if remote "mkdir -p \"\$HOME/$HUB_DIR\" api/storage" \
	&& rsync -z --chmod=F644 -e "ssh ${ssh_opts[*]}" hub/server.mjs "$SSH_USER@$SSH_HOST:$HUB_DIR/server.mjs.new" \
	&& hub_status="$(remote "$(cat <<HUB
socket="\$PWD/api/storage/hub.sock"
cd "\$HOME/$HUB_DIR"
healthy() { [[ "\$(curl --silent --max-time 5 --unix-socket "\$socket" http://hub/health || true)" == ok ]]; }
if [[ ! -x node/bin/node ]]; then
	curl --fail --silent --show-error --location --max-time 300 --output node.tar.gz "https://nodejs.org/dist/$HUB_NODE/node-$HUB_NODE-linux-x64.tar.gz"
	echo "$HUB_NODE_SHA256  node.tar.gz" | sha256sum --check --status
	rm -rf node && mkdir node && tar -xzf node.tar.gz -C node --strip-components=1 && rm node.tar.gz
fi
state=running
if ! healthy || ! cmp --silent server.mjs.new server.mjs; then
	state=\$(healthy && echo restarted || echo started)
	# Only a process that really is the hub is stopped: the number in hub.pid may belong to another one by now.
	old="\$(cat hub.pid 2>/dev/null || true)"
	if [[ "\$old" =~ ^[0-9]+\$ ]] && grep --quiet --text server.mjs "/proc/\$old/cmdline" 2>/dev/null; then
		kill "\$old" || true
		sleep 1
	fi
	cp server.mjs.new server.mjs
	nohup node/bin/node server.mjs "\$socket" >> hub.log 2>&1 < /dev/null &
	echo \$! > hub.pid
	sleep 2
fi
healthy || { echo "the hub does not answer; last lines of its log:" >&2; tail -n 5 hub.log >&2; exit 1; }
echo "\$state"
HUB
)")"; then
	echo "  hub: $hub_status"
else
	hub_status="not running"
	echo "::warning title=Live hub not running::The games fall back to asking every two seconds. See the deploy log; start it by redeploying."
fi

{
	echo "### 🚀 Uploaded $transferred changed files in ${elapsed}s (rsync over SSH)"
	echo
	echo '```text'
	grep '^<f' rsync.log | awk '{print $2}' | head -n 200 || true
	echo '```'
	echo "### 🐘 PHP API"
	echo "- Migrations: \`$migration_response\`"
	echo "- Health: \`$health_response\`"
	echo "- Live hub: \`$hub_status\`"
	echo
} >> "$summary"
