<?php

declare(strict_types=1);

namespace BlazingSun\Api\Gdpr;

use BlazingSun\Api\Auth\LoginThrottle;
use BlazingSun\Api\Http\HttpException;
use BlazingSun\Api\Models\GdprConsents;
use BlazingSun\Api\Models\GdprRecords;
use BlazingSun\Api\Models\GdprSettingsStore;
use Closure;

/**
 * The consent endpoint's work (§3.4): checks a decision against the current settings, gives it a uuid, logs it as
 * proof and signs it. Rate limit: MAX_PER_MINUTE decisions per IP address (an IPv6 /64 counts as one).
 */
final readonly class ConsentRecorder
{
    public const int MAX_BODY_BYTES = 4096;

    public const int MAX_PER_MINUTE = 10;

    /** @param Closure(): int $clock */
    public function __construct(
        private GdprSettingsStore $settings,
        private GdprConsents $consents,
        private GdprRecords $records,
        private LoginThrottle $throttle,
        private Closure $clock,
    ) {
    }

    /**
     * @param array<mixed> $input {action, services[], consent_version, banner_hash, page, locale}
     * @return array{consent_id: string, issued_at: int, signature: string}
     */
    public function record(array $input, string $ip, string $userAgent, ?int $userId): array
    {
        $key = substr(hash('sha256', 'gdpr-consent|' . Anonymize::limiterKey($ip)), 0, 45);
        if ($this->throttle->failures($key, 60) >= self::MAX_PER_MINUTE) {
            throw new HttpException(429, 'Too many cookie choices from this network. Try again in a minute.');
        }
        $this->throttle->recordFailure($key);

        $settings = $this->settings->settings();
        $version = (int) $settings['consent_version'];
        [$action, $keys] = self::choice($settings, $input);
        if (($input['consent_version'] ?? null) !== $version) {
            throw new HttpException(409, 'The cookie settings have changed. Reload the page and choose again.');
        }
        $hash = $input['banner_hash'] ?? null;
        if (!is_string($hash) || preg_match('/^[0-9a-f]{64}$/', $hash) !== 1) {
            throw new HttpException(422, 'Missing banner_hash');
        }
        $page = is_string($input['page'] ?? null) ? (string) parse_url($input['page'], PHP_URL_PATH) : '';
        $locale = is_string($input['locale'] ?? null) && preg_match('/^[a-z]{2}$/', $input['locale']) === 1 ? $input['locale'] : '';

        $id = GdprRecords::uuid();
        $now = ($this->clock)();
        $this->consents->record(
            $id,
            $userId,
            $action,
            $keys,
            GdprSettings::allowedCategories($settings, $keys),
            $version,
            ($this->records->currentPolicies()['privacy'] ?? null)['version'] ?? null,
            $hash,
            $locale,
            mb_substr($page, 0, 255),
            Anonymize::ip($ip),
            Anonymize::userAgent($userAgent),
            $now,
        );

        return ['consent_id' => $id, 'issued_at' => $now, 'signature' => ConsentCookie::signature($this->settings->secret(), $id, $version, $now, $keys)];
    }

    /**
     * The action and the allowed keys, checked: only keys a visitor can consent to; reject_all and gpc allow
     * nothing, accept_all allows everything.
     *
     * @param array<string, mixed> $settings
     * @param array<mixed> $input
     * @return array{0: string, 1: list<string>}
     */
    private static function choice(array $settings, array $input): array
    {
        $action = $input['action'] ?? null;
        if (!is_string($action) || !in_array($action, GdprSettings::ACTIONS, true)) {
            throw new HttpException(422, 'Unknown action');
        }
        $keys = $input['services'] ?? null;
        if (!is_array($keys) || !array_is_list($keys) || count($keys) > ConsentCookie::MAX_KEYS) {
            throw new HttpException(422, 'services must be a list of keys');
        }
        $known = GdprSettings::consentKeys($settings);
        $keys = array_values(array_unique(array_filter($keys, is_string(...))));
        if (count($keys) !== count($input['services']) || array_diff($keys, $known) !== []) {
            throw new HttpException(422, 'Unknown service: ' . implode(', ', array_slice(array_diff($keys, $known), 0, 5)));
        }
        $expected = match ($action) {
            'reject_all', 'gpc' => [],
            'accept_all' => $known,
            default => null,
        };
        if ($expected !== null && array_diff($expected, $keys) !== [] || $expected === [] && $keys !== []) {
            throw new HttpException(422, "The services do not match $action");
        }
        sort($keys, SORT_STRING);

        return [$action, $keys];
    }
}
