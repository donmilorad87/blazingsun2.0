<?php

// Copy to config/config.php for local development (git-ignored).
// In production, the deploy job writes config.php from GitHub secrets (scripts/write-api-config.sh).
return [
    'db' => [
        'host' => '127.0.0.1',
        'port' => '3306',
        'name' => 'blazingsun',
        'user' => 'blazingsun',
        'password' => 'change-me',
    ],
    // Bearer token for POST /api/migrations. Empty string disables the endpoint.
    'migration_token' => '',
    // Public origin for canonical and hreflang links (default https://blazingsun.space).
    'site_url' => 'https://blazingsun.space',
    // Optional. dist: the built site (default: the folder above api/). uploads: admin uploads (default: {dist}/uploads).
    'paths' => [],
    // Admin portal login (/adminportal). Empty username disables it. The deploy writes the hash of the
    // ADMIN_PASSWORD secret here; by hand: php -r 'echo password_hash("your password", PASSWORD_ARGON2ID);'
    'admin' => [
        'username' => '',
        'password_hash' => '',
    ],
    // Optional. The Roulette Room's peer-to-peer moves (GET /api/roulette-room/ice). stun: [] on a LAN (default: one
    // public STUN server). A Cloudflare Realtime TURN key (id + API token) makes the server mint short-lived TURN
    // credentials for logged-in accounts; the token stays on the server. The deploy writes these from
    // TURN_KEY_ID / TURN_KEY_API_TOKEN.
    'webrtc' => [
        'stun' => ['stun:stun.l.google.com:19302'],
        'turn_key_id' => '',
        'turn_api_token' => '',
    ],
];
