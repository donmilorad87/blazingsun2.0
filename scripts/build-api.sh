#!/usr/bin/env bash
# Copies the runtime PHP API into dist/api/ (deployed to public_html/api/).
# Only runtime files: no tests or dev config, and vendor/ without the dev tools (only Twig, dompdf for the CV's PDF, and what they need).
# config/config.php is written later, at deploy time. Needs Composer.
set -euo pipefail
cd "$(dirname "$0")/.."

target=dist/api
rm -rf "$target"
mkdir -p "$target"
cp server/public/index.php server/public/page.php server/public/.htaccess "$target/"
cp -r server/src server/routes server/migrations server/templates server/content "$target/"
# The platform check that deploy.sh runs on the server before anything changes there (not web-reachable: see .htaccess).
mkdir -p "$target/bin"
cp server/bin/check-platform.php "$target/bin/"
# The daily GDPR task, run by cron on the host (docs/ADMIN_PORTAL.md, "GDPR").
cp server/bin/gdpr-retention.php "$target/bin/"
# The Roulette Room's settle task, run every minute by the hub keepalive cron (docs/roulette-room.md).
cp server/bin/room-roulette-settle.php "$target/bin/"
# The platform check is skipped: the build machine's PHP is not the server's (which runs the PHP the app needs).
cp server/composer.json server/composer.lock "$target/"
composer install --working-dir="$target" --no-dev --optimize-autoloader --classmap-authoritative --no-interaction --no-progress --ignore-platform-reqs --quiet
rm "$target/composer.json" "$target/composer.lock"

# Blazing Sun 0 (the 2019 project, served at /legacy/blazing-sun/ with its own PHP backend): copied as it is.
# dist/old and dist/slotm: where they were built before they moved under /legacy/.
rm -rf dist/old dist/slotm dist/legacy
mkdir -p dist/legacy
cp -r old dist/legacy/blazing-sun
rm dist/legacy/blazing-sun/README.md

# Slot 0 (2020, served at /legacy/slot-machine/, with its own small PHP backend): copied as it is.
cp -r slotm dist/legacy/slot-machine
rm dist/legacy/slot-machine/README.md

echo "Packaged PHP API into $target ($(find "$target" -type f | wc -l) files)"
