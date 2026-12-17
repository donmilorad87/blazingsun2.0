<?php

declare(strict_types=1);

namespace BlazingSun\Api\Tests\Unit;

use BlazingSun\Api\Content\ValidationException;
use BlazingSun\Api\Gdpr\Anonymize;
use BlazingSun\Api\Gdpr\ConsentCookie;
use BlazingSun\Api\Gdpr\Csv;
use BlazingSun\Api\Gdpr\GdprSettings;
use BlazingSun\Api\Gdpr\PersonalData;
use BlazingSun\Api\Gdpr\Zip;
use PHPUnit\Framework\TestCase;

/** The pure parts of the GDPR module: settings and granularity, the signed consent cookie, anonymisation, CSV, ZIP. */
final class GdprCoreTest extends TestCase
{
    private const string SECRET = 'test-secret';

    private const string ID = '0f8fad5b-d9cb-469f-a165-70867728950e';

    /** @return array<string, mixed> settings with one statistics service and one marketing service */
    private function settings(): array
    {
        return GdprSettings::update(GdprSettings::defaults(), 'banner', [
            'position' => 'bottom',
            'categories' => GdprSettings::defaults()['categories'],
            'services' => [
                ['key' => 'analytics', 'name' => 'Analytics', 'category' => 'statistics', 'provider' => 'Example', 'purpose' => 'Counts visits', 'duration' => '1 year', 'cookies' => '_ga,_ga_*', 'block' => 'example-analytics.test', 'script' => ''],
                ['key' => 'ads', 'name' => 'Ads', 'category' => 'marketing', 'provider' => 'Ads Inc', 'purpose' => 'Ads', 'duration' => '90 days', 'cookies' => '_ads', 'block' => 'ads.test/pixel', 'script' => '<script>ads()</script>'],
                ['key' => 'ads_two', 'name' => 'More ads', 'category' => 'marketing', 'provider' => 'Ads Inc', 'purpose' => 'Ads', 'duration' => '', 'cookies' => '', 'block' => '', 'script' => ''],
            ],
        ], true);
    }

    public function testPrivacyByDefaultOptInWithOnlyNecessaryServicesOn(): void
    {
        $defaults = GdprSettings::defaults();

        self::assertTrue($defaults['enabled']);
        self::assertSame('optin', $defaults['mode']);
        self::assertTrue($defaults['respect_gpc']);
        self::assertTrue($defaults['consent_mode']);
        self::assertTrue($defaults['block_external']);
        self::assertSame(180, $defaults['cookie_days']);
        self::assertSame(['necessary', 'preferences', 'statistics', 'marketing', 'third_party'], array_column(GdprSettings::categories($defaults), 'key'));
        self::assertSame(['gdpr_consent', 'session', 'theme', 'language'], array_column(GdprSettings::services($defaults), 'key'), 'the built-in services');
        self::assertSame([], GdprSettings::allowedCategories($defaults, []), 'nothing optional is allowed without a choice');
        self::assertTrue(GdprSettings::isAllowed($defaults, [], 'necessary'));
        self::assertTrue(GdprSettings::isAllowed($defaults, [], 'session'), 'necessary services are always on');
        self::assertSame(24, $defaults['consent_months']);
        self::assertSame(36, $defaults['closed_request_months']);
        self::assertNull($defaults['inactive_account_months']);
        self::assertSame(16, $defaults['minimum_age']);
    }

    public function testACategoryIsAllowedOnlyWhenAllItsServicesAre(): void
    {
        $settings = $this->settings();

        self::assertSame([], GdprSettings::allowedCategories($settings, ['ads']), 'one of two marketing services is not the whole category');
        self::assertSame(['marketing'], GdprSettings::allowedCategories($settings, ['ads', 'ads_two']));
        self::assertTrue(GdprSettings::isAllowed($settings, ['ads'], 'ads'), 'a service key needs only that service');
        self::assertFalse(GdprSettings::isAllowed($settings, ['ads'], 'marketing'), 'a category key needs the whole category');
        self::assertSame(['third_party'], GdprSettings::allowedCategories($settings, ['third_party']), 'a category without services is allowed by its own key');
        self::assertSame(['preferences', 'statistics', 'marketing', 'third_party'], GdprSettings::allowedCategories($settings, GdprSettings::consentKeys($settings)), 'accept all');
    }

    public function testTheConsentVersionBumpsWhenCategoriesOrServicesChangeOnly(): void
    {
        $settings = $this->settings();
        self::assertSame(2, $settings['consent_version']);

        $same = GdprSettings::update($settings, 'banner', ['position' => 'center', 'categories' => $settings['categories'], 'services' => $settings['services']], true);
        self::assertSame(2, $same['consent_version'], 'moving the banner asks nobody again');
        self::assertSame('center', $same['position']);

        $again = GdprSettings::update($same, 'compliance', [...$same, 'reconsent' => true], true);
        self::assertSame(3, $again['consent_version'], '"Ask every visitor again"');
    }

    public function testInvalidSettingsAreRefusedWithFieldErrors(): void
    {
        try {
            GdprSettings::update(GdprSettings::defaults(), 'banner', [
                'position' => 'top',
                'categories' => [['key' => 'necessary', 'label' => '', 'description' => ''], ['key' => 'Bad Key!', 'label' => '', 'description' => '']],
                'services' => [['key' => 'necessary', 'name' => '', 'category' => 'nowhere']],
            ], true);
            self::fail('expected a validation error');
        } catch (ValidationException $error) {
            self::assertArrayHasKey('position', $error->errors);
            self::assertArrayHasKey('categories.1.key', $error->errors);
            self::assertArrayHasKey('categories.1.label', $error->errors);
            self::assertArrayHasKey('services.0.key', $error->errors);
            self::assertArrayHasKey('services.0.name', $error->errors);
            self::assertArrayHasKey('services.0.category', $error->errors);
        }
        $this->expectException(ValidationException::class);
        GdprSettings::update(GdprSettings::defaults(), 'compliance', ['mode' => 'optin', 'cookie_days' => 400, 'minimum_age' => 16], true);
    }

    public function testScriptsAreKeptAsTheyWereForAnAdminWhoMayNotSaveThem(): void
    {
        $settings = $this->settings();
        $services = $settings['services'];
        $services[1]['script'] = '<script>evil()</script>';

        $kept = GdprSettings::update($settings, 'banner', ['position' => 'bottom', 'categories' => $settings['categories'], 'services' => $services], false);

        self::assertSame('<script>ads()</script>', $kept['services'][1]['script']);
    }

    public function testBlockRulesMapUrlFragmentsToServicesAndOtherDomainsToThirdParty(): void
    {
        $settings = $this->settings();

        self::assertSame(['example-analytics.test' => 'analytics', 'ads.test/pixel' => 'ads'], GdprSettings::blockRules($settings));
        self::assertSame('third_party', GdprSettings::externalKey($settings));
    }

    public function testTheSignedCookieIsTrustedOnlyWithItsSignatureTheCurrentVersionAndWithinItsLifetime(): void
    {
        $issued = 1_700_000_000;
        $signature = ConsentCookie::signature(self::SECRET, self::ID, 3, $issued, ['statistics', 'analytics']);
        self::assertSame($signature, ConsentCookie::signature(self::SECRET, self::ID, 3, $issued, ['analytics', 'statistics']), 'over the sorted keys');
        self::assertNotSame($signature, ConsentCookie::signature(self::SECRET, self::ID, 3, $issued + 1, ['analytics', 'statistics']), 'over the time it was issued');
        self::assertMatchesRegularExpression('/^[0-9a-f]{32}$/', $signature);
        $cookie = ConsentCookie::value(self::ID, 3, $issued, ['analytics', 'statistics'], $signature);
        self::assertSame('v3~' . self::ID . '~1700000000~analytics.statistics~' . $signature, $cookie);

        $now = $issued + 10 * 86400;
        self::assertSame(['id' => self::ID, 'time' => $issued, 'keys' => ['analytics', 'statistics']], ConsentCookie::parse($cookie, 3, self::SECRET, $now, 180));
        self::assertNull(ConsentCookie::parse($cookie, 4, self::SECRET, $now, 180), 'an older consent version shows the banner again');
        self::assertNull(ConsentCookie::parse($cookie, 3, 'another-secret', $now, 180));
        self::assertNull(ConsentCookie::parse(str_replace('analytics.statistics', 'analytics.statistics.ads', $cookie), 3, self::SECRET, $now, 180), 'keys added by hand break the signature');
        self::assertNull(ConsentCookie::parse(str_replace('~1700000000~', '~1700000001~', $cookie), 3, self::SECRET, $now, 180), 'a renewed time breaks the signature');
        self::assertNull(ConsentCookie::parse('garbage', 3, self::SECRET, $now, 180));
        self::assertNotNull(ConsentCookie::parse($cookie, 3, self::SECRET, $issued + 180 * 86400, 180), 'on the last day of its lifetime');
        self::assertNull(ConsentCookie::parse($cookie, 3, self::SECRET, $issued + 180 * 86400 + 1, 180), 'older than the cookie lifetime');
        self::assertNotNull(ConsentCookie::parse($cookie, 3, self::SECRET, $issued - 300, 180), 'a clock a little behind');
        self::assertNull(ConsentCookie::parse($cookie, 3, self::SECRET, $issued - 301, 180), 'more than 5 minutes in the future');
        $none = ConsentCookie::value(self::ID, 3, $issued, [], ConsentCookie::signature(self::SECRET, self::ID, 3, $issued, []));
        self::assertSame([], ConsentCookie::parse($none, 3, self::SECRET, $now, 180)['keys'] ?? null, 'reject all is a valid choice');
    }

    public function testAnEmptySigningSecretIsAnErrorNeverAConstant(): void
    {
        $this->expectException(\RuntimeException::class);
        ConsentCookie::signature('', self::ID, 3, 1, []);
    }

    public function testConsentProofIsKeptAtLeastAsLongAsTheCookieItProves(): void
    {
        $settings = GdprSettings::update(GdprSettings::defaults(), 'compliance', ['mode' => 'optin', 'cookie_days' => 395, 'minimum_age' => 16], true);
        try {
            GdprSettings::update($settings, 'retention', ['consent_months' => 13, 'closed_request_months' => 36, 'inactive_warning_days' => 30], true);
            self::fail('13 × 30 days is less than 395');
        } catch (ValidationException $error) {
            self::assertArrayHasKey('consent_months', $error->errors);
        }
        $kept = GdprSettings::update($settings, 'retention', ['consent_months' => 14, 'closed_request_months' => 36, 'inactive_warning_days' => 30], true);
        self::assertSame(14, $kept['consent_months']);
        try {
            GdprSettings::update([...$kept, 'cookie_days' => 30, 'consent_months' => 1], 'compliance', ['mode' => 'optin', 'cookie_days' => 31, 'minimum_age' => 16], true);
            self::fail('31 days is more than 1 × 30');
        } catch (ValidationException $error) {
            self::assertArrayHasKey('cookie_days', $error->errors);
        }
    }

    public function testFailOpenIsAnOptInComplianceSetting(): void
    {
        self::assertFalse(GdprSettings::defaults()['block_fail_open']);
        self::assertFalse(GdprSettings::normalize([])['block_fail_open']);
        self::assertTrue(GdprSettings::update(GdprSettings::defaults(), 'compliance', ['mode' => 'optin', 'cookie_days' => 180, 'minimum_age' => 16, 'block_fail_open' => true], true)['block_fail_open']);
        self::assertFalse(GdprSettings::update(GdprSettings::defaults(), 'compliance', ['mode' => 'optin', 'cookie_days' => 180, 'minimum_age' => 16, 'block_fail_open' => 'yes'], true)['block_fail_open']);
    }

    public function testRateLimitsCountAnIpv6SubscribersWhole64AsOneClient(): void
    {
        self::assertSame('203.0.113.77', Anonymize::limiterKey('203.0.113.77'));
        self::assertSame('2001:db8:85a3:8d3::/64', Anonymize::limiterKey('2001:db8:85a3:8d3:1319:8a2e:370:7348'));
        self::assertSame(Anonymize::limiterKey('2001:db8:85a3:8d3::1'), Anonymize::limiterKey('2001:db8:85a3:8d3:ffff::2'));
        self::assertNotSame(Anonymize::limiterKey('2001:db8:85a3:8d3::1'), Anonymize::limiterKey('2001:db8:85a3:8d4::1'));
        self::assertSame('::ffff:203.0.113.77', Anonymize::limiterKey('::ffff:203.0.113.77'), 'an IPv4-mapped address is one IPv4 client');
        self::assertSame('unknown', Anonymize::limiterKey('unknown'));
    }

    public function testAnExportWithBrokenUtf8IsStillWrittenWithReplacementCharacters(): void
    {
        $data = (new \ReflectionClass(PersonalData::class))->newInstanceWithoutConstructor();
        $export = ['schema' => PersonalData::SCHEMA, 'exported_at' => '2026-01-01T00:00:00+00:00', 'subject' => ['id' => 1, 'email' => 'a@example.test'], 'groups' => [
            ['key' => 'profile', 'label' => 'Profile', 'items' => [['bio' => "caf\xC3 ok"]]],
        ]];

        $zip = $data->zip($export);

        self::assertStringContainsString("\"bio\": \"caf\u{FFFD} ok\"", $zip);
    }

    public function testIpAddressesAreAnonymisedAndUserAgentsTruncated(): void
    {
        self::assertSame('203.0.113.0', Anonymize::ip('203.0.113.77'));
        self::assertSame('2001:db8:85a3::', Anonymize::ip('2001:db8:85a3:8d3:1319:8a2e:370:7348'), 'the last 80 bits');
        self::assertNull(Anonymize::ip('not an ip'));
        self::assertSame(255, strlen(Anonymize::userAgent(str_repeat('a', 400))));
        self::assertSame('Ž', Anonymize::userAgent('Ž'), 'never cuts a character in half');
    }

    public function testCsvIsUtf8AndSafeFromFormulaInjection(): void
    {
        $csv = Csv::build(['name', 'note'], [['=SUM(A1)', '+1'], ['-2', '@cmd'], ["\tx", 'plain, "quoted"'], ['Žika', 7]]);

        self::assertStringStartsWith("\u{FEFF}name,note\r\n", $csv);
        self::assertStringContainsString("'=SUM(A1),'+1\r\n", $csv);
        self::assertStringContainsString("'-2,'@cmd\r\n", $csv);
        self::assertStringContainsString("\"'\tx\",\"plain, \"\"quoted\"\"\"\r\n", $csv);
        self::assertStringContainsString("Žika,7\r\n", $csv);
    }

    public function testZipArchivesCanBeReadBack(): void
    {
        $zip = Zip::build(['my-data.json' => '{"a":1}', 'my-data.html' => '<p>Ž</p>']);
        // Stored (no compression): each file is its local header, its name and its bytes; then the directory.
        self::assertStringStartsWith("PK\x03\x04", $zip);
        self::assertStringContainsString("my-data.json{\"a\":1}PK\x03\x04", $zip);
        self::assertStringContainsString('my-data.html<p>Ž</p>PK', $zip);
        self::assertSame(2, substr_count($zip, "PK\x01\x02"));
        $end = unpack('Vsignature/vdisk/vstart/ventries/vtotal/Vsize/Voffset', substr($zip, -22));
        self::assertIsArray($end);
        self::assertSame(0x06054b50, $end['signature']);
        self::assertSame(2, $end['total']);
        $second = unpack('Vcrc', substr($zip, $end['offset'] + 46 + strlen('my-data.json') + 16, 4));
        self::assertIsArray($second);
        self::assertSame(crc32('<p>Ž</p>'), $second['crc']);
    }
}
