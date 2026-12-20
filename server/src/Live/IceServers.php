<?php

declare(strict_types=1);

namespace BlazingSun\Api\Live;

use BlazingSun\Api\Http\HttpException;
use Closure;

/**
 * The ICE servers a page hands to RTCPeerConnection (the Roulette Room's peer-to-peer moves): the configured STUN
 * servers, or, once a Cloudflare Realtime TURN key is configured, short-lived TURN credentials minted for the asking
 * account (https://developers.cloudflare.com/realtime/turn/generate-credentials/). The key's API token stays here:
 * only the minted username and credential reach a browser.
 *
 * @phpstan-type IceServer array{urls: list<string>, username?: string, credential?: string}
 */
final readonly class IceServers
{
    private const string MINT_URL = 'https://rtc.live.cloudflare.com/v1/turn/keys/%s/credentials/generate-ice-servers';
    /** How long minted credentials work: a page that stays open longer connects to newcomers through the hub. */
    public const int TTL_SEC = 14_400;
    private const int MAX_SERVERS = 8;
    private const int MAX_URLS = 12;
    private const int MAX_SECRET_LEN = 512;
    private const string URL_PATTERN = '~^(stun|turns?):[A-Za-z0-9.:\-\[\]?=&_]{1,200}$~';

    /**
     * @param list<string> $stun STUN urls offered without a TURN key ([] on a LAN: host addresses suffice)
     * @param string $turnKeyId the Cloudflare TURN key id; '' = no TURN
     * @param string $turnToken that key's API token (secret)
     * @param Closure(string, string, list<string>, ?string): array{status: int, body: string} $send an HTTP request (Stripe::send)
     * @param Closure(string): void $log
     */
    public function __construct(private array $stun, private string $turnKeyId, private string $turnToken, private Closure $send, private Closure $log)
    {
    }

    /** @return list<IceServer> */
    public function servers(): array
    {
        $stun = $this->stun === [] ? [] : [['urls' => $this->stun]];
        if ($this->turnKeyId === '' || $this->turnToken === '') {
            return $stun;
        }
        try {
            $answer = ($this->send)(
                'POST',
                sprintf(self::MINT_URL, rawurlencode($this->turnKeyId)),
                ['Authorization: Bearer ' . $this->turnToken, 'Content-Type: application/json'],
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
