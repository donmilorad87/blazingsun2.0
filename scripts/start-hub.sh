#!/usr/bin/env bash
# Keeps the live hub (hub/server.mjs) running on the host, over SSH: starts it if it does not answer on its socket,
# starts it again if its code changed, and prints what it found: "running", "started" or "restarted". Fails if the
# hub does not answer in the end.
#
# The hub is a Node process in the account's home folder (HUB_DIR, outside the site) that listens on a socket file
# in the API's storage, where PHP looks for it. The host has no Node, so one is fetched once and its checksum
# checked. The host stops background processes after about an hour and has no cron: so this runs at every deploy
# (scripts/deploy.sh) and on a schedule (.github/workflows/hub.yml).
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
# Its folder (relative to the SSH home, outside the site) and the Node it runs on, with the checksum nodejs.org
# publishes for that archive (SHASUMS256.txt).
HUB_DIR="${HUB_DIR:-blazing-hub}"
HUB_NODE=v22.11.0
HUB_NODE_SHA256=4f862bab52039835efbe613b532238b6e4dde98d139a34e6923193e073438b13
[[ "$HUB_DIR" =~ ^[A-Za-z0-9_-]+$ ]] || { echo "HUB_DIR must be a plain folder name (got: $HUB_DIR)" >&2; exit 1; }

ssh_opts=(-p "$SSH_PORT" -i "$SSH_KEY_FILE" -o BatchMode=yes -o IdentitiesOnly=yes
	-o StrictHostKeyChecking=yes -o UserKnownHostsFile="$PWD/deploy/known_hosts" -o ConnectTimeout=30)
remote() { # remote <script>: runs a bash script in DEPLOY_PATH on the server
	ssh "${ssh_opts[@]}" "$SSH_USER@$SSH_HOST" "cd $(printf '%q' "$DEPLOY_PATH") && bash -euo pipefail -s" <<< "$1"
}

remote "mkdir -p \"\$HOME/$HUB_DIR\" api/storage"
rsync -z --chmod=F644 -e "ssh ${ssh_opts[*]}" hub/server.mjs "$SSH_USER@$SSH_HOST:$HUB_DIR/server.mjs.new"
remote "$(cat <<HUB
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
)"
