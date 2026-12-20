<?php

declare(strict_types=1);

namespace BlazingSun\Api\Tests\Unit;

use BlazingSun\Api\Config\Config;
use BlazingSun\Api\Config\ConfigException;
use PHPUnit\Framework\TestCase;

final class ConfigTest extends TestCase
{
    /** @return array<string, mixed> */
    private function validValues(): array
    {
        return [
            'db' => [
                'host' => 'localhost',
                'port' => '3306',
                'name' => 'u1_blazingsun',
                'user' => 'u1_blazingsun',
                'password' => 's3cr3t',
            ],
            'migration_token' => 'token-123',
        ];
    }

    public function testBuildsDsnAndExposesCredentials(): void
    {
        $config = Config::fromArray($this->validValues());

        self::assertSame('mysql:host=localhost;port=3306;dbname=u1_blazingsun;charset=utf8mb4', $config->dsn());
        self::assertSame('u1_blazingsun', $config->dbUser());
        self::assertSame('s3cr3t', $config->dbPassword());
        self::assertSame('token-123', $config->migrationToken());
    }

    public function testMissingKeysAreReportedByNameWithoutLeakingValues(): void
    {
        $values = $this->validValues();
        unset($values['db']['password'], $values['db']['host']);

        $this->expectException(ConfigException::class);
        $this->expectExceptionMessage('db.host, db.password');
        (void) Config::fromArray($values);
    }

    public function testEmptyStringCountsAsMissing(): void
    {
        $values = $this->validValues();
        $values['db']['name'] = '';

        $this->expectException(ConfigException::class);
        $this->expectExceptionMessage('db.name');
        (void) Config::fromArray($values);
    }

    public function testRejectsNonNumericPort(): void
    {
        $values = $this->validValues();
        $values['db']['port'] = '33a6';

        $this->expectException(ConfigException::class);
        $this->expectExceptionMessage('db.port');
        (void) Config::fromArray($values);
    }

    public function testMigrationTokenMayBeEmptyToDisableTheEndpoint(): void
    {
        $values = $this->validValues();
        $values['migration_token'] = '';

        self::assertSame('', Config::fromArray($values)->migrationToken());
    }

    public function testOptionalSettingsHaveDefaults(): void
    {
        $config = Config::fromArray($this->validValues());

        self::assertSame('https://blazingsun.space', $config->siteUrl());
        self::assertSame('/srv/dist', $config->path('dist', '/srv/dist/'));
        self::assertSame('', $config->adminUsername());
    }

    public function testReadsSiteUrlPathsAndAdmin(): void
    {
        $config = Config::fromArray([...$this->validValues(),
            'site_url' => 'http://local.blazingsun.com/',
            'paths' => ['uploads' => '/var/www/uploads/'],
            'admin' => ['username' => 'admin', 'password_hash' => '$argon2id$x'],
        ]);

        self::assertSame('http://local.blazingsun.com', $config->siteUrl());
        self::assertSame('/var/www/uploads', $config->path('uploads', '/other'));
        self::assertSame('admin', $config->adminUsername());
        self::assertSame('$argon2id$x', $config->adminPasswordHash());
    }

    public function testTheRouletteAdminIsOffUnlessConfigured(): void
    {
        self::assertSame(['username' => '', 'password_hash' => ''], Config::fromArray($this->validValues())->rouletteAdmin());

        $config = Config::fromArray([...$this->validValues(), 'roulette_admin' => ['username' => 'admin', 'password_hash' => '$2y$x']]);
        self::assertSame(['username' => 'admin', 'password_hash' => '$2y$x'], $config->rouletteAdmin());
    }

    public function testRejectsASiteUrlWithAPath(): void
    {
        $this->expectException(ConfigException::class);
        (void) Config::fromArray([...$this->validValues(), 'site_url' => 'https://example.com/blog']);
    }

    public function testMailIsOffByDefaultAndUsesImplicitTlsWhenConfigured(): void
    {
        $base = ['db' => ['host' => 'h', 'port' => '3306', 'name' => 'n', 'user' => 'u', 'password' => 'p']];

        self::assertNull(Config::fromArray($base)->mail());
        self::assertSame(
            ['transport' => 'ssl://smtp.example.test:465', 'username' => 'bingo@example.test', 'password' => 'secret', 'from_address' => 'bingo@example.test', 'from_name' => 'Blazing Sun'],
            Config::fromArray([...$base, 'mail' => ['host' => 'smtp.example.test', 'username' => 'bingo@example.test', 'password' => 'secret']])->mail(),
        );
        self::assertSame('ssl://smtp.example.test:2465', Config::fromArray([...$base, 'mail' => ['host' => 'smtp.example.test', 'port' => 2465]])->mail()['transport'] ?? null);
    }

    public function testStripeKeysAreOptional(): void
    {
        $config = Config::fromArray($this->validValues());
        self::assertSame(['', ''], [$config->stripeSecret(), $config->stripeWebhookSecret()]);

        $config = Config::fromArray([...$this->validValues(), 'stripe' => ['secret' => 'sk_test_1', 'webhook_secret' => 'whsec_1']]);
        self::assertSame(['sk_test_1', 'whsec_1'], [$config->stripeSecret(), $config->stripeWebhookSecret()]);
    }

    public function testWebrtcOffersAPublicStunServerAndNoTurnUnlessConfigured(): void
    {
        self::assertSame(['stun' => ['stun:stun.l.google.com:19302'], 'turn_key_id' => '', 'turn_api_token' => '', 'turn_urls' => [], 'turn_secret' => ''], Config::fromArray($this->validValues())->webrtc());

        // A LAN needs no STUN; anything but a stun: url is dropped.
        $config = Config::fromArray([...$this->validValues(), 'webrtc' => ['stun' => [], 'turn_key_id' => 'key-1', 'turn_api_token' => 'token-1', 'turn_urls' => ['turn:10.0.0.2:3478', 'stun:x', 'turns:t.test:5349'], 'turn_secret' => 's']]);
        self::assertSame(['stun' => [], 'turn_key_id' => 'key-1', 'turn_api_token' => 'token-1', 'turn_urls' => ['turn:10.0.0.2:3478', 'turns:t.test:5349'], 'turn_secret' => 's'], $config->webrtc());
        self::assertSame(['stun:a.test:3478'], Config::fromArray([...$this->validValues(), 'webrtc' => ['stun' => ['stun:a.test:3478', 'http://x', 5]]])->webrtc()['stun']);
    }
}
