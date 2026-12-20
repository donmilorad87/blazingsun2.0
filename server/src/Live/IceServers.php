<?php

declare(strict_types=1);

namespace BlazingSun\Api\Live;

use BlazingSun\Api\Http\HttpException;
use Closure;

/**
 * The ICE servers a page hands to RTCPeerConnection (the Roulette Room's peer-to-peer moves): the configured STUN
 * servers and, when a TURN server is configured, short-lived credentials for the asking account. Either an own TURN
 * server that shares a secret with this one (coturn's use-auth-secret, the "TURN REST API": username
 * "<expiry>:<account id>", credential base64(HMAC-SHA1(secret, username))), which wins, or a Cloudflare Realtime TURN
 * key (https://developers.cloudflare.com/realtime/turn/generate-credentials/). The secret and the key's API token
 * stay here: only the minted username and credential reach a browser.
 *
 * @phpstan-type IceServer array{urls: list<string>, username?: string, credential?: string}
 */
final readonly class IceServers
{
    private const string MINT_URL = 'https://rtc.live.cloudflare.com/v1/turn/keys/%s/credentials/generate-ice-servers';
    /** How long minted credentials work: a page that stays open longer connects to newcomers through the hub. */
    public const int TTL_SEC = 14_400;
    /** How long credentials of the own TURN server work. */
    public const int SECRET_TTL_SEC = 3600;
    private const int MAX_SERVERS = 8;
    private const int MAX_URLS = 12;
    private const int MAX_SECRET_LEN = 512;
    private const string URL_PATTERN = '~^(stun|turns?):[A-Za-z0-9.:\-\[\]?=&_]{1,200}$~';

    /**
     * @param array{stun: list<string>, turn_key_id: string, turn_api_token: string, turn_urls: list<string>, turn_secret: string} $settings
     *   Config::webrtc(): the STUN urls ([] on a LAN), the Cloudflare key ('' = none) and the own TURN server's urls and shared secret ('' = none)
     * @param Closure(string, string, list<string>, ?string): array{status: int, body: string} $send an HTTP request (Stripe::send)
     * @param Closure(string): void $log
     * @param Closure(): int $now seconds
     */
    public function __construct(private array $settings, private Closure $send, private Closure $log, private Closure $now)
    {
    }

    /** @return list<IceServer> for the account $userId */
    public function servers(int $userId): array
    {
        assert($userId > 0, 'an account');
        ['stun' => $stunUrls, 'turn_key_id' => $keyId, 'turn_api_token' => $token, 'turn_urls' => $turnUrls, 'turn_secret' => $secret] = $this->settings;
        $stun = $stunUrls === [] ? [] : [['urls' => $stunUrls]];
        if ($secret !== '' && $turnUrls !== []) {
            $username = (($this->now)() + self::SECRET_TTL_SEC) . ':' . $userId;

            return [...$stun, ['urls' => $turnUrls, 'username' => $username, 'credential' => base64_encode(hash_hmac('sha1', $username, $secret, true))]];
        }
        if ($keyId === '' || $token === '') {
            return $stun;
        }
        try {
            $answer = ($this->send)(
                'POST',
                sprintf(self::MINT_URL, rawurlencode($keyId)),
                ['Authorization: Bearer ' . $token, 'Content-Type: application/json'],
                json_encode(['ttl' => self::TTL_SEC], JSON_THROW_ON_ERROR),
            );
        } catch (HttpException $error) {
            ($this->log)('[ice] Cloudflare TURN could not be reached: ' . $error->getMessage());

            return $stun;
        }
        $minted = $answer['status'] === 201 || $answer['status'] === 200 ? self::valid(json_decode($answer['body'], true)) : [];
        if ($minted === []) {
            // The answer's body is not logged: it could carry credentials.
            ($this->log)(sprintf('[ice] Cloudflare TURN gave no usable servers (HTTP %d): STUN only', $answer['status']));

            return $stun;
        }

        return $minted;
    }

    /**
     * Only well-formed servers of the answer, and only their urls, username and credential.
     *
     * @return list<IceServer>
     */
    private static function valid(mixed $answer): array
    {
        $servers = [];
        $listed = is_array($answer) && is_array($answer['iceServers'] ?? null) ? array_slice($answer['iceServers'], 0, self::MAX_SERVERS) : [];
        foreach ($listed as $server) {
            $urls = is_array($server) ? (is_string($server['urls'] ?? null) ? [$server['urls']] : ($server['urls'] ?? null)) : null;
            if (!is_array($urls)) {
                continue;
            }
            $urls = array_values(array_filter(array_slice($urls, 0, self::MAX_URLS), static fn (mixed $url): bool => is_string($url) && preg_match(self::URL_PATTERN, $url) === 1));
            if ($urls === []) {
                continue;
            }
            $entry = ['urls' => $urls];
            foreach (['username', 'credential'] as $key) {
                if (is_string($server[$key] ?? null) && $server[$key] !== '' && strlen($server[$key]) <= self::MAX_SECRET_LEN) {
                    $entry[$key] = $server[$key];
                }
            }
            $servers[] = $entry;
        }

        return $servers;
    }
}
