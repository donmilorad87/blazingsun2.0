<?php

declare(strict_types=1);

namespace BlazingSun\Api\Models;

use BlazingSun\Api\Database\Connection;
use BlazingSun\Api\Gdpr\GdprSettings;
use RuntimeException;

/**
 * gdpr_settings: the module's settings (one JSON document), the consent-signing secret and the last retention run.
 *
 * @phpstan-import-type Settings from GdprSettings
 */
final class GdprSettingsStore
{
    /** @var Settings|null read once per request */
    private ?array $settings = null;

    public function __construct(private readonly Connection $connection)
    {
    }

    /** @return Settings */
    public function settings(): array
    {
        return $this->settings ??= GdprSettings::normalize($this->json('settings') ?? []);
    }

    /** @param Settings $settings as GdprSettings::update() returned them */
    public function save(array $settings): void
    {
        $this->write('settings', $settings);
        $this->settings = $settings;
    }

    /** The server's HMAC secret for consent ids (made by the migration; never leaves the server). */
    public function secret(): string
    {
        $secret = $this->connection->scalar("SELECT value FROM gdpr_settings WHERE name = 'secret'");
        if (!is_string($secret) || strlen($secret) < 32) {
            throw new RuntimeException('The GDPR signing secret is missing: run the migrations');
        }

        return $secret;
    }

    /** @return array<mixed>|null the summary of the last retention run */
    public function lastRun(): ?array
    {
        return $this->json('last_retention');
    }

    /** @param array<string, int> $summary */
    public function saveLastRun(array $summary): void
    {
        $this->write('last_retention', $summary);
    }

    /** @return array<mixed>|null */
    private function json(string $name): ?array
    {
        $value = $this->connection->scalar('SELECT value FROM gdpr_settings WHERE name = ?', [$name]);
        if (!is_string($value)) {
            return null;
        }
        $decoded = json_decode($value, true, 16);
        if (!is_array($decoded)) {
            error_log("[gdpr] the stored $name is not JSON; the defaults are used");

            return null;
        }

        return $decoded;
    }

    /** @param array<mixed> $value */
    private function write(string $name, array $value): void
    {
        $this->connection->execute(
            'INSERT INTO gdpr_settings (name, value) VALUES (?, ?) ON DUPLICATE KEY UPDATE value = VALUES(value)',
            [$name, json_encode($value, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)],
        );
    }
}
