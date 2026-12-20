<?php

declare(strict_types=1);

namespace BlazingSun\Api\Config;

/**
 * Validated application settings. Built from config/config.php, which the deploy writes from GitHub secrets.
 */
final readonly class Config
{
    private const array REQUIRED_DB_KEYS = ['host', 'port', 'name', 'user', 'password'];

    /** dist: the built site; uploads: admin uploads; cache: rendered pages; hot: the Vite dev-server file; chat: chat room files; mail: e-mails written to disk when no SMTP server is configured; roulette: the roulette's saved physics settings. */
    private const array PATHS = ['dist', 'uploads', 'cache', 'hot', 'chat', 'dominoes', 'chess', 'jamb', 'hub', 'mail', 'roulette', 'weather'];

    /** The STUN server offered when the config names none (as the video chat's); [] in the config: none (a LAN). */
    private const array STUN = ['stun:stun.l.google.com:19302'];

    private const array MAIL_KEYS = ['host', 'port', 'username', 'password', 'from_address', 'from_name'];

    /**
     * @param array<string, string> $db
     * @param array<string, string> $paths optional overrides, see PATHS
     * @param array{username: string, password_hash: string} $admin empty strings disable the admin login
     * @param array<string, string> $mail SMTP settings, see MAIL_KEYS; an empty host means "do not send"
     * @param array{secret: string, webhook_secret: string} $stripe empty strings: the wallet takes no payments
     * @param array{username: string, password_hash: string} $rouletteAdmin the roulette's admin (/games/roulette/admin); empty: off
     * @param string $weatherKey the OpenWeatherMap API key of /weather/; empty: no forecast
     * @param array{stun: list<string>, turn_key_id: string, turn_api_token: string, turn_urls: list<string>, turn_secret: string} $webrtc the Roulette Room's ICE servers
     */
    private function __construct(
        private array $db,
        private string $migrationToken,
        private string $siteUrl,
        private array $paths,
        private array $admin,
        private array $mail,
        private array $stripe,
        private array $rouletteAdmin,
        private string $weatherKey,
        private array $webrtc,
    ) {
    }

    /** @param array<string, mixed> $values */
    #[\NoDiscard]
    public static function fromArray(array $values): self
    {
        $db = is_array($values['db'] ?? null) ? $values['db'] : [];

        $missing = [];
        foreach (self::REQUIRED_DB_KEYS as $key) {
            if (!isset($db[$key]) || !is_scalar($db[$key]) || (string) $db[$key] === '') {
                $missing[] = "db.$key";
            }
        }
        if ($missing !== []) {
            // Only key names: config values (passwords) must never reach logs.
            throw new ConfigException('Missing config values: ' . implode(', ', $missing));
        }
        if (!ctype_digit((string) $db['port'])) {
            throw new ConfigException('Invalid config value: db.port must be a number');
        }

        $token = $values['migration_token'] ?? '';
        $siteUrl = rtrim(self::string($values['site_url'] ?? null, 'https://blazingsun.space'), '/');
        if (preg_match('~^https?://[^/\s]+$~', $siteUrl) !== 1) {
            throw new ConfigException('Invalid config value: site_url must be like https://example.com');
        }
        $paths = is_array($values['paths'] ?? null) ? $values['paths'] : [];
        $admin = is_array($values['admin'] ?? null) ? $values['admin'] : [];
        $mail = is_array($values['mail'] ?? null) ? $values['mail'] : [];
        $stripe = is_array($values['stripe'] ?? null) ? $values['stripe'] : [];
        $rouletteAdmin = is_array($values['roulette_admin'] ?? null) ? $values['roulette_admin'] : [];
        $weather = is_array($values['weather'] ?? null) ? $values['weather'] : [];
        $webrtc = is_array($values['webrtc'] ?? null) ? $values['webrtc'] : [];
        $stun = is_array($webrtc['stun'] ?? null) ? self::urls($webrtc['stun'], '~^stun:~') : self::STUN;

        return new self(
            array_map(static fn (mixed $value): string => (string) $value, array_intersect_key($db, array_flip(self::REQUIRED_DB_KEYS))),
            is_string($token) ? $token : '',
            $siteUrl,
            array_filter(array_map(static fn (mixed $path): string => self::string($path, ''), array_intersect_key($paths, array_flip(self::PATHS))), static fn (string $path): bool => $path !== ''),
            ['username' => self::string($admin['username'] ?? null, ''), 'password_hash' => self::string($admin['password_hash'] ?? null, '')],
            array_map(static fn (string $key): string => self::string(is_int($mail[$key] ?? null) ? (string) $mail[$key] : ($mail[$key] ?? null), ''), array_combine(self::MAIL_KEYS, self::MAIL_KEYS)),
            ['secret' => self::string($stripe['secret'] ?? null, ''), 'webhook_secret' => self::string($stripe['webhook_secret'] ?? null, '')],
            ['username' => self::string($rouletteAdmin['username'] ?? null, ''), 'password_hash' => self::string($rouletteAdmin['password_hash'] ?? null, '')],
            self::string($weather['key'] ?? null, ''),
            [
                'stun' => $stun,
                'turn_key_id' => self::string($webrtc['turn_key_id'] ?? null, ''),
                'turn_api_token' => self::string($webrtc['turn_api_token'] ?? null, ''),
                'turn_urls' => is_array($webrtc['turn_urls'] ?? null) ? self::urls($webrtc['turn_urls'], '~^turns?:~') : [],
                'turn_secret' => self::string($webrtc['turn_secret'] ?? null, ''),
            ],
        );
    }

    /** Loads the PHP config file (it returns an array). */
    public static function fromFile(string $path): self
    {
        if (!is_file($path)) {
            throw new ConfigException("Config file not found: $path");
        }
        $values = require $path;
        if (!is_array($values)) {
            throw new ConfigException('Config file must return an array');
        }

        return self::fromArray($values);
    }

    public function dsn(): string
    {
        return sprintf('mysql:host=%s;port=%s;dbname=%s;charset=utf8mb4', $this->db['host'], $this->db['port'], $this->db['name']);
    }

    public function dbUser(): string
    {
        return $this->db['user'];
    }

    public function dbPassword(): string
    {
        return $this->db['password'];
    }

    /** Public origin without trailing slash, for canonical and hreflang URLs. */
    public function siteUrl(): string
    {
        return $this->siteUrl;
    }

    /** Configured path, or $default. $name: one of PATHS */
    public function path(string $name, string $default): string
    {
        return rtrim($this->paths[$name] ?? $default, '/');
    }

    /** Admin login name; empty string disables the admin portal login. */
    public function adminUsername(): string
    {
        return $this->admin['username'];
    }

    /**
     * The roulette's admin login (/games/roulette/admin, where the physics settings are saved): its name and
     * password_hash(); empty strings turn it off.
     *
     * @return array{username: string, password_hash: string}
     */
    public function rouletteAdmin(): array
    {
        return $this->rouletteAdmin;
    }

    /** password_hash() of the admin password (argon2id). */
    public function adminPasswordHash(): string
    {
        return $this->admin['password_hash'];
    }

    /**
     * SMTP settings for outgoing e-mail, or null when no mail server is configured.
     * The connection uses implicit TLS (port 465 by default).
     *
     * @return array{transport: string, username: string, password: string, from_address: string, from_name: string}|null
     */
    public function mail(): ?array
    {
        if ($this->mail['host'] === '') {
            return null;
        }

        return [
            'transport' => sprintf('ssl://%s:%d', $this->mail['host'], (int) ($this->mail['port'] !== '' ? $this->mail['port'] : '465')),
            'username' => $this->mail['username'],
            'password' => $this->mail['password'],
            'from_address' => $this->mail['from_address'] !== '' ? $this->mail['from_address'] : $this->mail['username'],
            'from_name' => $this->mail['from_name'] !== '' ? $this->mail['from_name'] : 'Blazing Sun',
        ];
    }

    /** The OpenWeatherMap API key of /weather/; empty: the page says the forecast is not set up. */
    public function weatherKey(): string
    {
        return $this->weatherKey;
    }

    /**
     * The Roulette Room's WebRTC settings: its STUN urls, the Cloudflare Realtime TURN key ('' = none) and an own TURN
     * server's urls and shared secret ('' = none). The API token and the secret never leave the server (IceServers).
     *
     * @return array{stun: list<string>, turn_key_id: string, turn_api_token: string, turn_urls: list<string>, turn_secret: string}
     */
    public function webrtc(): array
    {
        return $this->webrtc;
    }

    /** Stripe secret key (sk_…) for the wallet of Blazing Sun in Space; empty: no payments. */
    public function stripeSecret(): string
    {
        return $this->stripe['secret'];
    }

    /** Signing secret of the Stripe webhook (whsec_…); empty: the webhook answers 503. */
    public function stripeWebhookSecret(): string
    {
        return $this->stripe['webhook_secret'];
    }

    /**
     * The strings of $values that match $pattern.
     *
     * @param array<mixed> $values
     * @return list<string>
     */
    private static function urls(array $values, string $pattern): array
    {
        return array_values(array_filter($values, static fn (mixed $url): bool => is_string($url) && preg_match($pattern, $url) === 1));
    }

    private static function string(mixed $value, string $default): string
    {
        return is_string($value) && $value !== '' ? $value : $default;
    }

    /** Empty string disables the migrations endpoint. */
    public function migrationToken(): string
    {
        return $this->migrationToken;
    }
}
