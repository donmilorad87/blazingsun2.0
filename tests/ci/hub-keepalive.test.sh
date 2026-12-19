#!/usr/bin/env bash
# Tests for scripts/hub-keepalive.sh (the hPanel cron that starts the live hub when it does not answer), in a fake
# home with a fake curl (answers $FAKE_HEALTH) and a fake php (records that it ran) first on PATH.
# Run: tests/ci/hub-keepalive.test.sh
set -euo pipefail

script="$(cd "$(dirname "$0")/../.." && pwd)/scripts/hub-keepalive.sh"
work="$(mktemp -d)"
trap 'pkill -f "$work" 2>/dev/null || true; rm -rf "$work"' EXIT
mkdir -p "$work/bin"
cat > "$work/bin/curl" <<'FAKE'
#!/usr/bin/env bash
[[ "$*" == *"--unix-socket $HOME/domains/blazingsun.space/public_html/api/storage/hub.sock"* ]] || exit 7
[[ -n "${FAKE_HEALTH:-}" ]] || exit 7
printf '%s' "$FAKE_HEALTH"
FAKE
cat > "$work/bin/php" <<'FAKE'
#!/usr/bin/env bash
echo "$*" >> "$HOME/php-started"
FAKE
chmod +x "$work/bin/curl" "$work/bin/php"
failures=0

check() { # check <description> <bash condition>
	if eval "$2"; then
		echo "  ✅ $1"
	else
		echo "  ❌ $1 (failed: $2)"; failures=$((failures + 1))
	fi
}

run() { # run <health answer, "" = no answer>: a fresh home with hub.php, then the keepalive in it
	home="$work/home-$RANDOM$RANDOM"
	hub="$home/blazing-hub"
	mkdir -p "$hub"
	echo '<?php' > "$hub/hub.php"
	cp "$script" "$hub/keepalive.sh"
	status=0
	HOME="$home" PATH="$work/bin:$PATH" FAKE_HEALTH="$1" /bin/bash "$hub/keepalive.sh" > "$home/out" 2>&1 || status=$?
	for _ in 1 2 3 4 5 6 7 8 9 10; do # the hub is started in the background
		[[ "$1" == ok || -f "$home/php-started" ]] && break
		sleep 0.1
	done
}

echo "hub-keepalive.sh"
run ok
check "a hub that answers: exits 0" '(( status == 0 ))'
check "a hub that answers: no second hub is started" '[[ ! -e "$home/php-started" ]]'
check "a hub that answers: hub.pid and hub.log stay untouched" '[[ ! -e "$hub/hub.pid" && ! -e "$hub/hub.log" ]]'

run ""
check "no answer: exits 0" '(( status == 0 ))'
check "no answer: starts hub.php on the site socket" \
	'[[ "$(cat "$home/php-started")" == "hub.php $home/domains/blazingsun.space/public_html/api/storage/hub.sock" ]]'
check "no answer: writes hub.pid" '[[ "$(cat "$hub/hub.pid")" =~ ^[0-9]+$ ]]'
check "no answer: logs why" 'grep --quiet "keepalive: hub down, starting" "$hub/hub.log"'

run "error"
check "a wrong answer counts as down: starts the hub" '[[ -s "$home/php-started" ]]'

# A hub process that no longer answers is stopped before the new one starts (two would fight over the socket).
home="$work/home-hung"; hub="$home/blazing-hub"; mkdir -p "$hub"; echo '<?php' > "$hub/hub.php"; cp "$script" "$hub/keepalive.sh"
bash -c 'sleep 30; :' "$work/hub.php" & hung=$!
echo "$hung" > "$hub/hub.pid"
HOME="$home" PATH="$work/bin:$PATH" FAKE_HEALTH="" /bin/bash "$hub/keepalive.sh" > /dev/null 2>&1 || true
sleep 0.3
check "a hung hub is stopped" '! kill -0 "$hung" 2>/dev/null'
check "a hung hub is replaced" '[[ -s "$home/php-started" && "$(cat "$hub/hub.pid")" != "$hung" ]]'

# A number in hub.pid that belongs to another process is never killed.
home="$work/home-other"; hub="$home/blazing-hub"; mkdir -p "$hub"; echo '<?php' > "$hub/hub.php"; cp "$script" "$hub/keepalive.sh"
sleep 30 & other=$!
echo "$other" > "$hub/hub.pid"
HOME="$home" PATH="$work/bin:$PATH" FAKE_HEALTH="" /bin/bash "$hub/keepalive.sh" > /dev/null 2>&1 || true
check "another process in hub.pid is left alone" 'kill -0 "$other" 2>/dev/null'
kill "$other" 2>/dev/null || true

run ok; rm "$hub/hub.php"
status=0; HOME="$home" PATH="$work/bin:$PATH" FAKE_HEALTH="" /bin/bash "$hub/keepalive.sh" > /dev/null 2>&1 || status=$?
check "hub.php missing: fails" '(( status == 1 ))'
check "hub.php missing: logs it and starts nothing" 'grep --quiet "hub.php missing" "$hub/hub.log" && [[ ! -e "$home/php-started" ]]'

(( failures == 0 )) || { echo "$failures failed"; exit 1; }
echo "all passed"
