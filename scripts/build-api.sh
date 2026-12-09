#!/usr/bin/env bash
# Copies the runtime PHP API into dist/api/ (deployed to public_html/api/).
# Only runtime files: no tests or dev config, and vendor/ without the dev tools (only Twig and what it needs).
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
# The platform check is skipped: the build machine's PHP is not the server's (which runs the PHP the app needs).
cp server/composer.json server/composer.lock "$target/"
composer install --working-dir="$target" --no-dev --optimize-autoloader --classmap-authoritative --no-interaction --no-progress --ignore-platform-reqs --quiet
rm "$target/composer.json" "$target/composer.lock"

# Blazing Sun Old (the 2019 project, served at /old/ with its own PHP backend): copied as it is.
rm -rf dist/old
cp -r old dist/old
rm dist/old/README.md

# Slot Machine Old (2020, served at /slotm/ as it always was, with its own small PHP backend): copied as it is.
rm -rf dist/slotm
cp -r slotm dist/slotm
rm dist/slotm/README.md

echo "Packaged PHP API into $target ($(find "$target" -type f | wc -l) files)"
