#!/usr/bin/env bash
# Writes the PHP API config (a PHP file returning an array) from environment variables.
# Used by the deploy (GitHub secrets) and the API smoke test. var_export() escapes every value,
# so passwords with quotes or $ cannot break or inject PHP code.
# Usage: DB_HOST=… DB_PORT=… DB_NAME=… DB_USER=… DB_PASSWORD=… MIGRATION_TOKEN=… \
#        [SITE_URL=…] [ADMIN_USERNAME=… ADMIN_PASSWORD=…] \
#        [SMTP_HOST=… SMTP_PORT=… SMTP_USERNAME=… SMTP_PASSWORD=… MAIL_FROM_NAME=…] \
#        [STRIPE_SECRET=… STRIPE_WEBHOOK_SECRET=…] [OPENWEATHER_KEY=…] [TURN_KEY_ID=… TURN_KEY_API_TOKEN=…] \
#        scripts/write-api-config.sh <output-file>
# TURN_KEY_*: a Cloudflare Realtime TURN key for the Roulette Room's peer-to-peer moves. Empty: no TURN, the pages connect on the LAN only.
# OPENWEATHER_KEY: the OpenWeatherMap API key of /weather/. Empty: the page says the forecast is not set up.
# STRIPE_*: the keys for the wallet of Blazing Sun in Space. Empty STRIPE_SECRET: the wallet takes no payments.
# SMTP_*: the mail server for account activation e-mails (implicit TLS, port 465). Empty SMTP_HOST: e-mails are not sent.
# ADMIN_PASSWORD is the plain password: only its hash (password_hash) is written, the password never reaches the server.
set -euo pipefail

output="${1:?usage: write-api-config.sh <output-file>}"
: "${DB_HOST:?missing}" "${DB_PORT:?missing}" "${DB_NAME:?missing}" "${DB_USER:?missing}" "${DB_PASSWORD:?missing}"
export MIGRATION_TOKEN="${MIGRATION_TOKEN:-}" SITE_URL="${SITE_URL:-https://blazingsun.space}"
export ADMIN_USERNAME="${ADMIN_USERNAME:-}" ADMIN_PASSWORD="${ADMIN_PASSWORD:-}"
export ROULETTE_ADMIN_USERNAME="${ROULETTE_ADMIN_USERNAME:-}" ROULETTE_ADMIN_PASSWORD="${ROULETTE_ADMIN_PASSWORD:-}"
export SMTP_HOST="${SMTP_HOST:-}" SMTP_PORT="${SMTP_PORT:-465}" SMTP_USERNAME="${SMTP_USERNAME:-}" SMTP_PASSWORD="${SMTP_PASSWORD:-}" MAIL_FROM_NAME="${MAIL_FROM_NAME:-Blazing Sun}"
export STRIPE_SECRET="${STRIPE_SECRET:-}" STRIPE_WEBHOOK_SECRET="${STRIPE_WEBHOOK_SECRET:-}"
export OPENWEATHER_KEY="${OPENWEATHER_KEY:-}"
export TURN_KEY_ID="${TURN_KEY_ID:-}" TURN_KEY_API_TOKEN="${TURN_KEY_API_TOKEN:-}"
if [[ -n "$ADMIN_USERNAME" && ${#ADMIN_PASSWORD} -lt 12 ]]; then
	echo "ADMIN_PASSWORD must be at least 12 characters when ADMIN_USERNAME is set" >&2
	exit 1
fi
# The roulette's admin (/games/roulette/admin) is off on a live site unless both are set.
if [[ -n "$ROULETTE_ADMIN_USERNAME" && ${#ROULETTE_ADMIN_PASSWORD} -lt 12 ]]; then
	echo "ROULETTE_ADMIN_PASSWORD must be at least 12 characters when ROULETTE_ADMIN_USERNAME is set" >&2
	exit 1
fi

mkdir -p "$(dirname "$output")"
(umask 077 && php -r '
	$config = [
		"db" => [
			"host" => getenv("DB_HOST"),
			"port" => getenv("DB_PORT"),
			"name" => getenv("DB_NAME"),
			"user" => getenv("DB_USER"),
			"password" => getenv("DB_PASSWORD"),
		],
		"migration_token" => getenv("MIGRATION_TOKEN"),
		"site_url" => getenv("SITE_URL"),
		"admin" => [
			"username" => getenv("ADMIN_USERNAME"),
			"password_hash" => getenv("ADMIN_PASSWORD") === "" ? "" : password_hash(getenv("ADMIN_PASSWORD"), defined("PASSWORD_ARGON2ID") ? PASSWORD_ARGON2ID : PASSWORD_DEFAULT),
		],
		"roulette_admin" => [
			"username" => getenv("ROULETTE_ADMIN_USERNAME"),
			"password_hash" => getenv("ROULETTE_ADMIN_PASSWORD") === "" ? "" : password_hash(getenv("ROULETTE_ADMIN_PASSWORD"), defined("PASSWORD_ARGON2ID") ? PASSWORD_ARGON2ID : PASSWORD_DEFAULT),
		],
		"mail" => [
			"host" => getenv("SMTP_HOST"),
			"port" => getenv("SMTP_PORT"),
			"username" => getenv("SMTP_USERNAME"),
			"password" => getenv("SMTP_PASSWORD"),
			"from_address" => getenv("SMTP_USERNAME"),
			"from_name" => getenv("MAIL_FROM_NAME"),
		],
		"stripe" => [
			"secret" => getenv("STRIPE_SECRET"),
			"webhook_secret" => getenv("STRIPE_WEBHOOK_SECRET"),
		],
		"weather" => [
			"key" => getenv("OPENWEATHER_KEY"),
		],
		"webrtc" => [
			"turn_key_id" => getenv("TURN_KEY_ID"),
			"turn_api_token" => getenv("TURN_KEY_API_TOKEN"),
		],
	];
	echo "<?php\n\n// Generated at deploy time from GitHub secrets. Do not edit or commit.\nreturn " . var_export($config, true) . ";\n";
' > "$output")
php -l "$output" > /dev/null
echo "Wrote API config to $output"
