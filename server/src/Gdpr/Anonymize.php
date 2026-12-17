<?php

declare(strict_types=1);

namespace BlazingSun\Api\Gdpr;

/** Data minimisation (§1): what the GDPR records keep of an IP address and a browser. */
final class Anonymize
{
    public const int USER_AGENT_BYTES = 255;

    /** IPv4 with its last octet zeroed, IPv6 with its last 80 bits zeroed; null for anything else. */
    public static function ip(string $ip): ?string
    {
        $packed = @inet_pton($ip);
        if ($packed === false) {
            return null;
        }
        $keep = strlen($packed) === 4 ? 3 : 6;
        $masked = inet_ntop(substr($packed, 0, $keep) . str_repeat("\0", strlen($packed) - $keep));

        return $masked === false ? null : $masked;
    }

    /** A rate limit's client: the address, but an IPv6 subscriber usually holds a whole /64, which counts as one. */
    public static function limiterKey(string $ip): string
    {
        $packed = str_contains($ip, ':') ? @inet_pton($ip) : false;
        // An IPv4-mapped address (::ffff:a.b.c.d) is one IPv4 client.
        if ($packed === false || strlen($packed) !== 16 || str_starts_with($packed, str_repeat("\0", 10) . "\xff\xff")) {
            return $ip;
        }

        return inet_ntop(substr($packed, 0, 8) . str_repeat("\0", 8)) . '/64';
    }

    /** At most 255 bytes, never cut inside a character. */
    public static function userAgent(string $userAgent): string
    {
        return mb_strcut($userAgent, 0, self::USER_AGENT_BYTES, 'UTF-8');
    }
}
