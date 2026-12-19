#!/usr/bin/env bash
# Keeps the live hub (server/bin/hub.php, a Swoole server) running on the host, over SSH: starts it if it does not
# answer on its socket, starts it again if its code changed, and prints what it found: "running", "started" or
# "restarted". Fails if the hub does not answer in the end.
#
# The hub runs on the host's PHP CLI (with ext-swoole) from the account's home folder (HUB_DIR, outside the site) and
# listens on a socket file in the API's storage, where PHP looks for it. The host stops background processes after
# about an hour: an hPanel cron runs keepalive.sh (scripts/hub-keepalive.sh, installed here) every minute, and this runs
# at every deploy (scripts/deploy.sh) and on a schedule (.github/workflows/hub.yml).
# Credentials: environment variables (GitHub Actions vars/secrets) or, locally, .env, as for the deploy.
set -euo pipefail
cd "$(dirname "$0")/.."

if [[ -f .env ]]; then
	set -a
	# shellcheck disable=SC1091
	source .env
	set +a
fi
: "${SSH_HOST:?missing — set it in .env or as a variable}" "${SSH_PORT:?missing}" "${SSH_USER:?missing}" "${DEPLOY_PATH:?missing}" "${SSH_KEY_FILE:?missing}"
[[ "$DEPLOY_PATH" != /* && "$DEPLOY_PATH" != *..* ]] \
	|| { echo "DEPLOY_PATH must be relative to the SSH home and contain no '..' (got: $DEPLOY_PATH)" >&2; exit 1; }
# Its folder, relative to the SSH home and outside the site.
HUB_DIR="${HUB_DIR:-blazing-hub}"
[[ "$HUB_DIR" =~ ^[A-Za-z0-9_-]+$ ]] || { echo "HUB_DIR must be a plain folder name (got: $HUB_DIR)" >&2; exit 1; }

ssh_opts=(-p "$SSH_PORT" -i "$SSH_KEY_FILE" -o BatchMode=yes -o IdentitiesOnly=yes
	-o StrictHostKeyChecking=yes -o UserKnownHostsFile="$PWD/deploy/known_hosts" -o ConnectTimeout=30)
remote() { # remote <script>: runs a bash script in DEPLOY_PATH on the server
	ssh "${ssh_opts[@]}" "$SSH_USER@$SSH_HOST" "cd $(printf '%q' "$DEPLOY_PATH") && bash -euo pipefail -s" <<< "$1"
}

remote "mkdir -p \"\$HOME/$HUB_DIR\" api/storage"
rsync -z --chmod=F644 -e "ssh ${ssh_opts[*]}" server/bin/hub.php "$SSH_USER@$SSH_HOST:$HUB_DIR/hub.php.new"
rsync -z --chmod=F700 -e "ssh ${ssh_opts[*]}" scripts/hub-keepalive.sh "$SSH_USER@$SSH_HOST:$HUB_DIR/keepalive.sh"
remote "$(cat <<HUB
socket="\$PWD/api/storage/hub.sock"
cd "\$HOME/$HUB_DIR"
# One hub start at a time: keepalive.sh (the cron, every minute) skips while this holds hub.lock; this waits for it.
exec 9>> hub.lock
flock --wait 30 9 || { echo "another hub start held hub.lock for 30 s" >&2; exit 1; }
healthy() { [[ "\$(curl --silent --max-time 5 --unix-socket "\$socket" http://hub/health || true)" == ok ]]; }
# Not \`php -r\`: the host forbids eval (DISEVAL), which made this check fail and the hub never start (2026-12-18).
[[ \$'\\n'"\$(php -m)"\$'\\n' == *\$'\\nswoole\\n'* ]] || { echo "the host's PHP has no swoole extension" >&2; exit 1; }
state=running
if ! healthy || ! cmp --silent hub.php.new hub.php; then
	state=\$(healthy && echo restarted || echo started)
	# Only a process that really is the hub is stopped: the number in hub.pid may belong to another one by now.
	old="\$(cat hub.pid 2>/dev/null || true)"
	# (server.mjs: the Node hub that ran before it.)
	if [[ "\$old" =~ ^[0-9]+\$ ]] && grep --quiet --text --extended-regexp 'hub\\.php|server\\.mjs' "/proc/\$old/cmdline" 2>/dev/null; then
		kill "\$old" || true
		sleep 1
	fi
	cp hub.php.new hub.php
	# Its log stays small: only the last lines are kept once it passes a megabyte.
	if [[ -f hub.log ]] && (( \$(stat --format=%s hub.log) > 1048576 )); then
		tail -n 1000 hub.log > hub.log.old && mv hub.log.old hub.log
	fi
	# The Node hub's runtime and code are not needed any more.
	rm -rf node server.mjs server.mjs.new
	nohup php hub.php "\$socket" >> hub.log 2>&1 < /dev/null 9>&- &
	echo \$! > hub.pid
	sleep 2
fi
healthy || { echo "the hub does not answer; last lines of its log:" >&2; tail -n 5 hub.log >&2; exit 1; }
echo "\$state"
HUB
)"
