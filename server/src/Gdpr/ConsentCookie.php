<?php

declare(strict_types=1);

namespace BlazingSun\Api\Gdpr;

use RuntimeException;

/**
 * The visitor's consent cookie (§3.4): `gdpr_consent = v{version}~{uuid}~{unix}~{key.key…}~{signature}`.
 * The uuid, the time ({unix}, issued_at) and the signature come from the server (POST /api/gdpr/consent); the
 * signature is the first 32 hex characters of HMAC-SHA256(secret, "uuid|version|issued_at|sorted keys joined by ,").
 * The server trusts a cookie only when the signature verifies, the version is the current one and it was issued at
 * most cookie_days ago (and not more than MAX_CLOCK_SKEW seconds in the future).
 */
final class ConsentCookie
{
    public const string NAME = 'gdpr_consent';

    public const int MAX_KEYS = 100;

    public const string UUID = '/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/';

    public const int MAX_CLOCK_SKEW = 300;

    /** @param list<string> $keys */
    public static function signature(string $secret, string $id, int $version, int $issuedAt, array $keys): string
    {
        if ($secret === '') {
            // Signing with an empty key would let anybody forge consent cookies.
            throw new RuntimeException('The GDPR signing secret is empty: run the migrations');
        }
        sort($keys, SORT_STRING);

        return substr(hash_hmac('sha256', $id . '|' . $version . '|' . $issuedAt . '|' . implode(',', $keys), $secret), 0, 32);
    }

    /** @param list<string> $keys */
    public static function value(string $id, int $version, int $time, array $keys, string $signature): string
    {
        return 'v' . $version . '~' . $id . '~' . $time . '~' . implode('.', $keys) . '~' . $signature;
    }

    /** @return array{id: string, time: int, keys: list<string>}|null null when malformed, stale, expired or not signed by us */
    public static function parse(string $cookie, int $version, string $secret, int $now, int $maxAgeDays): ?array
    {
        $parts = explode('~', $cookie);
        if (count($parts) !== 5 || $parts[0] !== 'v' . $version || preg_match(self::UUID, $parts[1]) !== 1 || !ctype_digit($parts[2])) {
            return null;
        }
        $keys = $parts[3] === '' ? [] : explode('.', $parts[3]);
        if (count($keys) > self::MAX_KEYS || array_filter($keys, static fn (string $key): bool => preg_match(GdprSettings::KEY_PATTERN, $key) !== 1) !== []) {
            return null;
        }
        $issuedAt = (int) $parts[2];
        if ($issuedAt < $now - $maxAgeDays * 86400 || $issuedAt > $now + self::MAX_CLOCK_SKEW || !hash_equals(self::signature($secret, $parts[1], $version, $issuedAt, $keys), $parts[4])) {
            return null;
        }

        return ['id' => $parts[1], 'time' => $issuedAt, 'keys' => $keys];
    }
}
