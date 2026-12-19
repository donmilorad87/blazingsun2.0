#!/usr/bin/env bash
# Tests for the server side of scripts/start-hub.sh (the deploy's hub start), in a fake home with fake ssh and rsync
# (run locally in that home), a fake curl (answers what $HOME/health holds) and a fake php (a hub that answers) on PATH.
# Run: tests/ci/start-hub.test.sh
set -euo pipefail

root="$(cd "$(dirname "$0")/../.." && pwd)"
work="$(mktemp -d)"
trap 'pkill -f "$work" 2>/dev/null || true; rm -rf "$work"' EXIT
mkdir -p "$work/bin"
cat > "$work/bin/ssh" <<'FAKE'
#!/usr/bin/env bash
cd "$HOME" && bash -c "${@: -1}"
FAKE
cat > "$work/bin/rsync" <<'FAKE'
#!/usr/bin/env bash
dest="${*: -1}"
cp "${@: -2:1}" "$HOME/${dest#*:}"
FAKE
cat > "$work/bin/curl" <<'FAKE'
#!/usr/bin/env bash
cat "$HOME/health" 2>/dev/null || exit 7
FAKE
cat > "$work/bin/php" <<'FAKE'
#!/usr/bin/env bash
[[ "$1" == -m ]] && { printf 'Core\nswoole\n'; exit 0; }
echo "$* $([[ -e "$HOME/released" ]] && echo after-lock)" >> "$HOME/php-started"
printf ok > "$HOME/health"
sleep 5 # a hub that keeps running
FAKE
chmod +x "$work/bin/"*
failures=0

check() { # check <description> <bash condition>
	if eval "$2"; then
		echo "  ✅ $1"
	else
		echo "  ❌ $1 (failed: $2)"; failures=$((failures + 1))
	fi
}

start() { # start: runs start-hub.sh against the fake home $home; output in $out, exit status in $status
	status=0
	out="$(cd "$work" && HOME="$home" PATH="$work/bin:$PATH" SSH_HOST=h SSH_PORT=22 SSH_USER=u DEPLOY_PATH=site \
		SSH_KEY_FILE=/dev/null bash "$root/scripts/start-hub.sh" 2>&1)" || status=$?
}

echo "start-hub.sh"
home="$work/home"; hub="$home/blazing-hub"; mkdir -p "$home/site"
start
check "no hub: starts one and says so" '(( status == 0 )) && [[ "$out" == started ]]'
check "no hub: installs hub.php and keepalive.sh" \
	'[[ -s "$hub/hub.php" && -s "$hub/keepalive.sh" ]]'
check "the started hub does not hold hub.lock" 'flock --nonblock "$hub/hub.lock" true'

start
check "a hub that answers with the same code: left running" '(( status == 0 )) && [[ "$out" == running ]] && (( $(wc -l < "$home/php-started") == 1 ))'

# A keepalive run that is starting the hub holds hub.lock: the deploy waits for it instead of starting a second hub.
rm "$home/health"
flock "$hub/hub.lock" bash -c 'sleep 2; touch "$0/released"' "$home" & holder=$!
sleep 0.3
start
check "the lock is held: waits for it, then starts the hub" \
	'(( status == 0 )) && [[ "$out" == started && "$(tail -n 1 "$home/php-started")" == *after-lock ]]'
kill "$holder" 2>/dev/null || true

(( failures == 0 )) || { echo "$failures failed"; exit 1; }
echo "all passed"
