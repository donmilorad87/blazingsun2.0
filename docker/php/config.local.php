<?php

// Local Docker credentials only (see docker-compose.yml). Production config is written from GitHub secrets.
return [
    'db' => [
        'host' => 'mysql',
        'port' => '3306',
        'name' => 'blazingsun',
        'user' => 'blazingsun',
        'password' => 'blazingsun',
    ],
    'migration_token' => 'local-dev-token',
    // The address the site is opened at (HTTPS reverse proxy); used in e-mail links and canonical URLs.
    'site_url' => 'https://local.blazingsun.com',
    'paths' => [
        'dist' => '/var/www/dist',
        'uploads' => '/var/www/uploads',
        // Without SMTP_HOST in .env, e-mails are written here instead of being sent.
        'mail' => '/var/www/server/storage/mail',
    ],
    // Outgoing e-mail (bingo activation), from .env SMTP_* via docker-compose.yml. Empty SMTP_HOST: e-mails are
    // written to server/storage/mail instead of being sent.
    'mail' => [
        'host' => getenv('SMTP_HOST') ?: '',
        'port' => getenv('SMTP_PORT') ?: '465',
        'username' => getenv('SMTP_USERNAME') ?: '',
        'password' => getenv('SMTP_PASSWORD') ?: '',
        'from_name' => 'Blazing Sun',
    ],
    // Stripe test keys for the wallet of Blazing Sun in Space, from .env STRIPE_SECRET / STRIPE_WEBHOOK_SECRET
    // (empty: the wallet shows "Stripe configured: no" and takes no payments).
    'stripe' => [
        'secret' => getenv('STRIPE_SECRET') ?: '',
        'webhook_secret' => getenv('STRIPE_WEBHOOK_SECRET') ?: '',
    ],
    // The OpenWeatherMap API key of /weather/, from .env OPENWEATHER_KEY (empty: the page says the forecast is not set up).
    'weather' => [
        'key' => getenv('OPENWEATHER_KEY') ?: '',
    ],
    // The Roulette Room's WebRTC: with TURN_SECRET in .env, the local coturn (docker compose up -d coturn) at TURN_HOST
    // is its STUN and TURN server, and GET /api/roulette-room/ice mints one-hour credentials; without it, a public STUN server.
    'webrtc' => getenv('TURN_SECRET') ? [
        'stun' => ['stun:' . (getenv('TURN_HOST') ?: '192.168.0.109') . ':3478'],
        'turn_urls' => ['turn:' . (getenv('TURN_HOST') ?: '192.168.0.109') . ':3478?transport=udp', 'turn:' . (getenv('TURN_HOST') ?: '192.168.0.109') . ':3478?transport=tcp'],
        'turn_secret' => getenv('TURN_SECRET'),
    ] : [],
    // Local admin login from .env ADMIN_USERNAME / ADMIN_PASSWORD (docker-compose.yml passes them; default blazingsun / blazingsun).
    'admin' => [
        'username' => getenv('ADMIN_USERNAME') ?: 'blazingsun',
        // shortcut: hashed on every request with a cheap bcrypt cost, fine locally only; the deploy writes an argon2id hash.
        'password_hash' => password_hash(getenv('ADMIN_PASSWORD') ?: 'blazingsun', PASSWORD_BCRYPT, ['cost' => 4]),
    ],
    // The roulette's admin (/games/roulette/admin, where the physics settings are saved): admin / admin locally,
    // or ROULETTE_ADMIN_USERNAME / ROULETTE_ADMIN_PASSWORD when the environment has them.
    'roulette_admin' => [
        'username' => getenv('ROULETTE_ADMIN_USERNAME') ?: 'admin',
        // shortcut: hashed on every request with a cheap bcrypt cost, fine locally only; the deploy writes an argon2id hash.
        'password_hash' => password_hash(getenv('ROULETTE_ADMIN_PASSWORD') ?: 'admin', PASSWORD_BCRYPT, ['cost' => 4]),
    ],
];
