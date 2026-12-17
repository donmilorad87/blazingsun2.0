<?php

declare(strict_types=1);

namespace BlazingSun\Api\Tests\Unit;

use BlazingSun\Api\Content\Definitions;
use BlazingSun\Api\Gdpr\GdprPage;
use BlazingSun\Api\Gdpr\GdprSettings;
use BlazingSun\Api\Page\Assets;
use BlazingSun\Api\Page\PageCache;
use BlazingSun\Api\Page\PageController;
use BlazingSun\Api\Page\PageRenderer;
use BlazingSun\Api\View\Templates;
use PHPUnit\Framework\TestCase;

/** §3.2, §3.6, §3.7 and §3.10 on the rendered page: banner, dialog, Consent Mode default, blocking, declaration. */
final class GdprPageTest extends TestCase
{
    private string $directory;

    protected function setUp(): void
    {
        $this->directory = sys_get_temp_dir() . '/blazing-gdpr-page-' . bin2hex(random_bytes(4));
        mkdir($this->directory);
        file_put_contents("$this->directory/asset-manifest.json", '{"src/main.js":{"file":"assets/main-abc.js","css":["assets/main-abc.css"]},"src/account/main.js":{"file":"assets/account-abc.js","css":["assets/account-abc.css"]}}');
    }

    protected function tearDown(): void
    {
        array_map('unlink', glob("$this->directory/*/*") ?: []);
        array_map('unlink', glob("$this->directory/*.*") ?: []);
        @rmdir("$this->directory/cache");
        rmdir($this->directory);
    }

    /**
     * @param array<string, mixed> $settings
     * @param array<string, array<string, array<string, string>>> $values
     */
    private function render(string $path, array $settings, array $values = []): string
    {
        $controller = new PageController(
            static fn () => ContentFixture::make($values),
            fn (string $entry): Assets => Assets::load("$this->directory/asset-manifest.json", "$this->directory/hot", $entry),
            new PageCache("$this->directory/cache"),
            new PageRenderer(new Templates(dirname(__DIR__, 2) . '/templates'), new GdprPage(static fn (): array => $settings, 'https://example.test')),
            'https://example.test',
            2026,
        );

        return $controller->handle($path)['body'];
    }

    /** @return array<string, mixed> */
    private function settings(): array
    {
        return GdprSettings::update(GdprSettings::defaults(), 'banner', [
            'position' => 'corner',
            'categories' => GdprSettings::defaults()['categories'],
            'services' => [
                ['key' => 'video', 'name' => 'Videos <b>', 'category' => 'third_party', 'provider' => 'Tube', 'purpose' => 'Plays videos', 'cookies' => 'VISITOR_*', 'block' => 'tube.example.test', 'script' => '<script src="https://tube.example.test/api.js"></script>'],
            ],
        ], true);
    }

    public function testEveryPageHasTheBannerTheDialogAndTheReopenButton(): void
    {
        $html = $this->render('/', $this->settings());

        self::assertStringContainsString('<div id="cookie-consent" class="cookie-consent cookie-consent--corner" data-version="2" data-days="180" data-mode="optin" data-gpc="1"', $html);
        self::assertStringContainsString('data-gdpr-action="reject">Reject all</button>', $html);
        self::assertStringContainsString('data-gdpr-action="accept">Accept all</button>', $html);
        self::assertStringContainsString('<button type="button" class="cookie-consent__fab" data-gdpr-consent-open hidden aria-label="Cookie settings">', $html);
        self::assertStringContainsString('<dialog class="cookie-consent__dialog" aria-labelledby="cookie-consent-title">', $html);
        self::assertStringContainsString('<input type="checkbox" class="cookie-consent__switch" role="switch" id="cookie-consent-cat-necessary" data-gdpr-category="necessary" checked disabled>', $html);
        self::assertStringContainsString('<input type="checkbox" class="cookie-consent__switch" role="switch" id="cookie-consent-cat-marketing" data-gdpr-category="marketing">', $html, 'no optional switch starts on');
        self::assertStringContainsString('Videos &lt;b&gt;<small class="cookie-consent__purpose">Plays videos</small>', $html, 'service names are escaped');
        self::assertStringContainsString('<template data-gdpr-consent="video"><script src="https://tube.example.test/api.js"></script></template>', $html, 'the admin\'s snippet is inert until allowed');
        self::assertStringContainsString('<a href="/privacy/">Privacy policy</a>', $html);
        self::assertMatchesRegularExpression('/data-hash="[0-9a-f]{64}"/', $html);
    }

    public function testTheConsentModeDefaultIsTheFirstScriptInTheHead(): void
    {
        $html = $this->render('/', $this->settings());

        $head = substr($html, 0, (int) strpos($html, '</head>'));
        self::assertStringContainsString('gtag("consent","default",{ad_storage:g("marketing")', $head);
        self::assertSame(strpos($head, '<script>window.dataLayer'), strpos($head, '<script'), 'before every other script');
        self::assertStringNotContainsString('gtag(', $this->render('/sr/', [...$this->settings(), 'consent_mode' => false]), 'switched off (another page: this one is cached)');
    }

    public function testOptOutModeNamesTheRefusalAsTheLawAsks(): void
    {
        self::assertStringContainsString('data-gdpr-action="reject">Do not sell or share my personal information</button>', $this->render('/', [...$this->settings(), 'mode' => 'optout']));
    }

    public function testTextsAreLabelsOfTheAdminPortalInEveryLanguage(): void
    {
        $html = $this->render('/sr/', $this->settings(), ['gdpr' => ['accept_all' => ['sr' => 'Prihvati <sve>']]]);

        self::assertStringContainsString('data-gdpr-action="accept">Prihvati &lt;sve&gt;</button>', $html);
        self::assertStringContainsString('data-gdpr-action="reject">Reject all</button>', $html, 'an empty label is the English text');
        self::assertContains('banner_text', array_column(Definitions::settings()['gdpr'], 'name'));
        self::assertCount(count(GdprPage::TEXTS), Definitions::settings()['gdpr']);
    }

    public function testTheModuleSwitchedOffPrintsNothing(): void
    {
        $html = $this->render('/', [...$this->settings(), 'enabled' => false]);

        self::assertStringNotContainsString('cookie-consent', $html);
        self::assertStringNotContainsString('gtag(', $html);
    }

    public function testThePrivacyPageHasTheCookieDeclarationAndTheRequestLink(): void
    {
        $html = $this->render('/privacy/', $this->settings());

        self::assertStringContainsString('<a class="btn" href="/privacy-request/">Make a privacy request</a>', $html);
        self::assertStringContainsString('<button type="button" class="cookie-consent__btn" data-gdpr-consent-open>Change your cookie choices</button>', $html);
        self::assertStringContainsString('<tr><th scope="row">Videos &lt;b&gt;</th><td>Tube</td><td>Plays videos</td><td>VISITOR_*</td><td></td></tr>', $html);
        self::assertStringContainsString('<tr><th scope="row">Cookie consent</th><td>Blazing Sun</td><td>Stores your cookie choices.</td><td>gdpr_consent</td><td>180 days</td></tr>', $html);
    }

    public function testThePrivacyPagesOfTheAccountAndTheGuestExist(): void
    {
        $settings = $this->render('/settings/privacy/', $this->settings());
        self::assertStringContainsString('data-account="privacy"', $settings);
        self::assertStringContainsString('<script type="module" src="/assets/account-abc.js"></script>', $settings);
        self::assertStringContainsString('data-account="privacy-request"', $this->render('/privacy-request/', $this->settings()));
    }
}
