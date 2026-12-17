<?php

declare(strict_types=1);

namespace BlazingSun\Api\Tests\Integration;

use BlazingSun\Api\Gdpr\ConsentCookie;
use BlazingSun\Api\Gdpr\GdprSettings;

/** §3.4 the consent endpoint: validation, the signed id, the proof it logs, the rate limit and §3.3 granularity. */
final class GdprConsentTest extends GdprTestCase
{
    private const string HASH = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';

    protected function setUp(): void
    {
        parent::setUp();
        $this->settings->save(GdprSettings::update($this->settings->settings(), 'banner', [
            'position' => 'bottom',
            'categories' => GdprSettings::defaults()['categories'],
            'services' => [
                ['key' => 'ads', 'name' => 'Ads', 'category' => 'marketing'],
                ['key' => 'ads_two', 'name' => 'More ads', 'category' => 'marketing'],
            ],
        ], true));
    }

    /**
     * @param list<string> $services
     * @param array<string, mixed> $extra
     * @return array<string, mixed>
     */
    private function choice(string $action, array $services, array $extra = []): array
    {
        return ['action' => $action, 'services' => $services, 'consent_version' => 2, 'banner_hash' => self::HASH, 'page' => '/sr/privacy/?utm=1', 'locale' => 'sr', ...$extra];
    }

    /** @return array<string, mixed> */
    private function lastRow(): array
    {
        return $this->connection->select('SELECT * FROM gdpr_consents ORDER BY id DESC LIMIT 1')[0] ?? [];
    }

    public function testADecisionIsLoggedAsProofAndSignedByTheServer(): void
    {
        $keys = GdprSettings::consentKeys($this->settings->settings());
        $response = $this->post('gdpr/consent', $this->choice('accept_all', $keys), ['User-Agent' => str_repeat('x', 300)]);

        self::assertSame(201, $response->status());
        ['consent_id' => $id, 'issued_at' => $issued, 'signature' => $signature] = $response->payload();
        self::assertMatchesRegularExpression(ConsentCookie::UUID, $id);
        self::assertSame($this->now, $issued);
        $cookie = ConsentCookie::value($id, 2, $issued, $keys, $signature);
        self::assertSame($keys, ConsentCookie::parse($cookie, 2, $this->settings->secret(), $this->now, 180)['keys'] ?? null, 'the browser\'s cookie verifies on the server');
        $row = $this->lastRow();
        self::assertSame($id, $row['consent_id']);
        self::assertSame('accept_all', $row['action']);
        self::assertSame('203.0.113.0', $row['ip'], 'anonymised');
        self::assertSame(255, strlen($row['user_agent']));
        self::assertSame('/sr/privacy/', $row['page'], 'the path only, no query');
        self::assertSame('sr', $row['locale']);
        self::assertSame(self::HASH, $row['banner_hash']);
        self::assertSame(1, $row['policy_version']);
        self::assertSame(['preferences', 'statistics', 'marketing', 'third_party'], json_decode($row['categories'], true));
        self::assertNull($row['user_id'], 'a visitor without an account');
    }

    public function testACategoryIsLoggedAsAllowedOnlyWithAllItsServices(): void
    {
        self::assertSame(201, $this->post('gdpr/consent', $this->choice('save', ['ads']))->status());
        self::assertSame([], json_decode($this->lastRow()['categories'], true));

        self::assertSame(201, $this->post('gdpr/consent', $this->choice('save', ['ads_two', 'ads', 'marketing']))->status());
        self::assertSame(['marketing'], json_decode($this->lastRow()['categories'], true));
        self::assertSame(['ads', 'ads_two', 'marketing'], json_decode($this->lastRow()['services'], true), 'sorted');
    }

    public function testInvalidDecisionsAreRefused(): void
    {
        self::assertSame(422, $this->post('gdpr/consent', $this->choice('maybe', []))->status());
        self::assertSame(422, $this->post('gdpr/consent', $this->choice('save', ['unknown']))->status());
        self::assertSame(422, $this->post('gdpr/consent', $this->choice('save', ['session']))->status(), 'necessary services are not a choice');
        self::assertSame(422, $this->post('gdpr/consent', $this->choice('reject_all', ['ads']))->status());
        self::assertSame(422, $this->post('gdpr/consent', $this->choice('gpc', ['ads']))->status());
        self::assertSame(422, $this->post('gdpr/consent', $this->choice('accept_all', ['ads']))->status());
        self::assertSame(422, $this->post('gdpr/consent', $this->choice('save', [], ['banner_hash' => '<script>']))->status());
        self::assertSame(409, $this->post('gdpr/consent', $this->choice('save', [], ['consent_version' => 1]))->status(), 'a page from before the settings changed');
        self::assertSame(413, $this->post('gdpr/consent', $this->choice('save', [], ['page' => str_repeat('/a', 3000)]))->status());
        self::assertSame(0, (int) $this->connection->scalar('SELECT COUNT(*) FROM gdpr_consents'));
    }

    public function testTenDecisionsAMinutePerAddress(): void
    {
        for ($i = 0; $i < 10; $i++) {
            self::assertSame(201, $this->post('gdpr/consent', $this->choice('reject_all', []), [], '198.51.100.7')->status());
        }

        self::assertSame(429, $this->post('gdpr/consent', $this->choice('reject_all', []), [], '198.51.100.7')->status());
        self::assertSame(201, $this->post('gdpr/consent', $this->choice('withdraw', []), [], '198.51.100.8')->status(), 'another address');
    }

    public function testAnIpv6Subscribers64CountsAsOneAddress(): void
    {
        for ($i = 0; $i < 10; $i++) {
            self::assertSame(201, $this->post('gdpr/consent', $this->choice('reject_all', []), [], "2001:db8:1:2::$i")->status());
        }

        self::assertSame(429, $this->post('gdpr/consent', $this->choice('reject_all', []), [], '2001:db8:1:2:ffff::99')->status(), 'the same /64');
        self::assertSame(201, $this->post('gdpr/consent', $this->choice('reject_all', []), [], '2001:db8:1:3::1')->status(), 'another /64');
    }

    public function testALoggedInAccountsDecisionIsLinkedToIt(): void
    {
        $id = $this->loggedInAccount();

        self::assertSame(201, $this->post('gdpr/consent', $this->choice('reject_all', []), ['Cookie' => 'blazing_account=abc'])->status());
        self::assertSame($id, $this->lastRow()['user_id']);
    }
}
