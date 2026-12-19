#!/bin/bash
# Run every minute by an hPanel cron on the host: /bin/bash /home/u383076216/blazing-hub/keepalive.sh
# Starts the live hub (hub.php, Swoole) if it does not answer on its socket: Hostinger stops background processes after
# about an hour. A hub that answers is never touched. scripts/start-hub.sh installs this file as keepalive.sh beside
# hub.php at every deploy. Tests: tests/ci/hub-keepalive.test.sh
sock="$HOME/domains/blazingsun.space/public_html/api/storage/hub.sock"
cd "$(dirname "$0")" || exit 1
[ "$(curl --silent --max-time 5 --unix-socket "$sock" http://hub/health)" = ok ] && exit 0
[ -f hub.php ] || { echo "$(date -Is) keepalive: hub.php missing" >> hub.log; exit 1; }
echo "$(date -Is) keepalive: hub down, starting" >> hub.log
# A hub process that does not answer is stopped first; the number in hub.pid may belong to another process by now.
old="$(cat hub.pid 2>/dev/null)"
if [[ "$old" =~ ^[0-9]+$ ]] && grep --quiet --text 'hub\.php' "/proc/$old/cmdline" 2>/dev/null; then
	kill "$old" && sleep 1
fi
nohup php hub.php "$sock" >> hub.log 2>&1 < /dev/null &
echo $! > hub.pid
