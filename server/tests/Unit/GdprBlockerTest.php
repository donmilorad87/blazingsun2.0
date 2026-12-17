<?php

declare(strict_types=1);

namespace BlazingSun\Api\Tests\Unit;

use BlazingSun\Api\Gdpr\GdprSettings;
use BlazingSun\Api\Gdpr\ScriptBlocker;
use Dom\HTMLDocument;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use RuntimeException;

/** §3.7: the final HTML, parsed as a DOM, with everything that needs consent held back. */
final class GdprBlockerTest extends TestCase
{
    /** @param (\Closure(string): HTMLDocument)|null $parse */
    private function blocker(bool $blockExternal = true, ?\Closure $parse = null, bool $failOpen = false): ScriptBlocker
    {
        $settings = GdprSettings::update(GdprSettings::defaults(), 'banner', [
            'position' => 'bottom',
            'categories' => GdprSettings::defaults()['categories'],
            'services' => [
                ['key' => 'analytics', 'name' => 'Analytics', 'category' => 'statistics', 'block' => 'stats.example.test', 'cookies' => '_ga'],
                ['key' => 'fonts', 'name' => 'Web fonts', 'category' => 'third_party', 'block' => 'fonts.example.test'],
            ],
        ], true);
        $settings['block_external'] = $blockExternal;
        $settings['block_fail_open'] = $failOpen;

        return new ScriptBlocker($settings, 'blazingsun.space', ['/assets/main-abc.js'], $parse);
    }

    public function testExternalScriptsFramesPixelsAndFontsWaitForTheirKey(): void
    {
        $html = '<!DOCTYPE html><html><head>'
            . '<link rel="stylesheet" href="https://fonts.example.test/css?family=X">'
            . '<link rel="preconnect" href="https://fonts.example.test">'
            . '<link rel="stylesheet" href="/assets/main.css">'
            . '<script type="module" src="/assets/main-abc.js"></script>'
            . '<script src="https://stats.example.test/s.js" async></script>'
            . '<script type="module" src="https://cdn.other.test/m.js"></script>'
            . '</head><body>'
            . '<iframe src="https://www.youtube.test/embed/1" title="Video"></iframe>'
            . '<img src="https://pixel.other.test/p.gif" width="1" height="1" alt="">'
            . '<img src="https://images.other.test/photo.jpg" width="300" height="200" alt="A photo">'
            . '<img src="https://stats.example.test/collect?x=1" alt="">'
            . '<script>inline()</script>'
            . '<script type="text/plain" data-gdpr-consent="statistics">tagged()</script>'
            . '<template data-gdpr-consent="analytics"><script src="https://stats.example.test/t.js"></script></template>'
            . '</body></html>';

        $blocked = $this->blocker()->block($html);

        self::assertStringContainsString('<link rel="stylesheet" data-gdpr-href="https://fonts.example.test/css?family=X" data-gdpr-consent="fonts">', $blocked);
        self::assertStringContainsString('<link rel="preconnect" data-gdpr-href="https://fonts.example.test" data-gdpr-consent="fonts">', $blocked);
        self::assertStringContainsString('<link rel="stylesheet" href="/assets/main.css">', $blocked, 'own files load');
        self::assertStringContainsString('<script type="module" src="/assets/main-abc.js"></script>', $blocked);
        self::assertStringContainsString('<script async="" type="text/plain" data-gdpr-src="https://stats.example.test/s.js" data-gdpr-consent="analytics"></script>', $blocked);
        self::assertStringContainsString('<script type="text/plain" data-gdpr-src="https://cdn.other.test/m.js" data-gdpr-consent="third_party" data-gdpr-type="module"></script>', $blocked, 'block_external');
        self::assertStringContainsString('<iframe title="Video" data-gdpr-src="https://www.youtube.test/embed/1" data-gdpr-consent="third_party"></iframe>', $blocked);
        self::assertStringContainsString('data-gdpr-src="https://pixel.other.test/p.gif" data-gdpr-consent="third_party"', $blocked, 'a tracking pixel');
        self::assertStringContainsString('data-gdpr-src="https://stats.example.test/collect?x=1" data-gdpr-consent="analytics"', $blocked, 'an image whose URL matches a service');
        self::assertStringContainsString('<img src="https://images.other.test/photo.jpg" width="300" height="200" alt="A photo">', $blocked, 'an ordinary picture loads');
        self::assertStringContainsString('<script>inline()</script>', $blocked);
        self::assertStringContainsString('<script type="text/plain" data-gdpr-consent="statistics">tagged()</script>', $blocked);
        self::assertStringContainsString('<template data-gdpr-consent="analytics"><script src="https://stats.example.test/t.js"></script></template>', $blocked, 'admin snippets are inert already');
    }

    public function testWithoutBlockExternalOnlyServiceUrlsAreHeldBack(): void
    {
        $blocked = $this->blocker(false)->block('<!DOCTYPE html><html><head></head><body><iframe src="https://www.youtube.test/embed/1"></iframe><script src="https://stats.example.test/s.js"></script></body></html>');

        self::assertStringContainsString('<iframe src="https://www.youtube.test/embed/1"></iframe>', $blocked);
        self::assertStringContainsString('data-gdpr-consent="analytics"', $blocked);
    }

    public function testAPageWithNothingToHoldBackIsReturnedByteForByte(): void
    {
        $html = "<!DOCTYPE html>\n<html lang=\"en\"><head><script type=\"module\" src=\"/assets/main-abc.js\"></script></head><body><a href=\"https://www.linkedin.com/\">x</a>\n</body></html>\n";

        self::assertSame($html, $this->blocker()->block($html));
        self::assertSame($html, $this->blocker()->block($html), 'idempotent');
    }

    public function testSubdomainsOfTheSiteAreItsOwn(): void
    {
        $html = '<!DOCTYPE html><html><head><script src="https://talkila.blazingsun.space/x.js"></script></head><body></body></html>';

        self::assertSame($html, $this->blocker()->block($html));
    }

    /** @return array<string, array{string}> URLs a browser loads from evil.test, however they are spelled */
    public static function otherSiteUrls(): array
    {
        return [
            'backslashes after the scheme' => ['https:\\\\evil.test/x.js'],
            'slash backslash' => ['/\\evil.test/x.js'],
            'two backslashes' => ['\\\\evil.test/x.js'],
            'a tab in the scheme' => ["ht\ttps://evil.test/x.js"],
            'a newline in the host' => ["https://ev\nil.test/x.js"],
            'protocol-relative' => ['//evil.test/x.js'],
            'one slash' => ['https:/evil.test/x.js'],
            'the site as user info' => ['https://blazingsun.space@evil.test/x.js'],
            'backslash before @' => ['https://evil.test\\@blazingsun.space/x.js'],
            'upper case, trailing dot' => ['HTTPS://EVIL.TEST./x.js'],
            'look-alike suffix' => ['https://evilblazingsun.space/x.js'],
        ];
    }

    #[DataProvider('otherSiteUrls')]
    public function testUrlsAreReadTheWayABrowserReadsThem(string $url): void
    {
        $html = '<!DOCTYPE html><html><head></head><body><script src="' . htmlspecialchars($url) . '"></script></body></html>';

        $blocked = $this->blocker()->block($html);

        self::assertStringNotContainsString(' src=', $blocked);
        self::assertStringContainsString('type="text/plain"', $blocked);
        self::assertStringContainsString('data-gdpr-consent="third_party"', $blocked);
    }

    public function testTheSitesOwnUrlsStayInAnySpelling(): void
    {
        $html = '<!DOCTYPE html><html><head></head><body><script src="/x.js"></script><script src="x.js"></script><script src="https://user@blazingsun.space/x.js"></script>'
            . '<script src="https:\\\\www.blazingsun.space\\x.js"></script><iframe src="about:blank"></iframe><img src="data:image/gif;base64,R0lG" width="1" height="1" alt=""></body></html>';

        self::assertSame($html, $this->blocker()->block($html));
    }

    public function testTheElementCapNeverSkipsAScriptOrAFrame(): void
    {
        $html = '<!DOCTYPE html><html><head></head><body>' . str_repeat('<img src="/a.png" alt="">', 2500)
            . '<script src="https://evil.test/x.js"></script><iframe src="https://evil.test/f"></iframe></body></html>';

        $blocked = $this->blocker()->block($html);

        self::assertStringContainsString('data-gdpr-src="https://evil.test/x.js"', $blocked);
        self::assertStringContainsString('data-gdpr-src="https://evil.test/f"', $blocked);
    }

    public function testMediaEmbedsObjectsAndSourceSetsWaitForTheirKey(): void
    {
        $html = '<!DOCTYPE html><html><head></head><body>'
            . '<video src="https://cdn.evil.test/v.mp4"></video>'
            . '<audio src="https://cdn.evil.test/a.mp3"></audio>'
            . '<video><source src="https://cdn.evil.test/v.webm" type="video/webm"></video>'
            . '<embed src="https://cdn.evil.test/e.swf">'
            . '<object data="https://cdn.evil.test/o.pdf"></object>'
            . '<img srcset="https://stats.example.test/a.png 1x, https://stats.example.test/b.png 2x" src="/a.png" alt="">'
            . '<picture><source srcset="https://stats.example.test/p.webp"><img src="/p.png" alt=""></picture>'
            . '<picture><source srcset="https://images.other.test/p.webp"><img src="/q.png" alt=""></picture>'
            . '<video src="/own.mp4"></video>'
            . '</body></html>';

        $blocked = $this->blocker()->block($html);

        self::assertStringContainsString('<video data-gdpr-src="https://cdn.evil.test/v.mp4" data-gdpr-consent="third_party"></video>', $blocked);
        self::assertStringContainsString('<audio data-gdpr-src="https://cdn.evil.test/a.mp3" data-gdpr-consent="third_party"></audio>', $blocked);
        self::assertStringContainsString('<source type="video/webm" data-gdpr-src="https://cdn.evil.test/v.webm" data-gdpr-consent="third_party">', $blocked);
        self::assertStringContainsString('<embed data-gdpr-src="https://cdn.evil.test/e.swf" data-gdpr-consent="third_party">', $blocked);
        self::assertStringContainsString('<object data-gdpr-data="https://cdn.evil.test/o.pdf" data-gdpr-consent="third_party"></object>', $blocked);
        self::assertStringContainsString('<img alt="" data-gdpr-srcset="https://stats.example.test/a.png 1x, https://stats.example.test/b.png 2x" data-gdpr-src="/a.png" data-gdpr-consent="analytics">', $blocked);
        self::assertStringContainsString('<source data-gdpr-srcset="https://stats.example.test/p.webp" data-gdpr-consent="analytics">', $blocked);
        self::assertStringContainsString('<source srcset="https://images.other.test/p.webp">', $blocked, 'a picture of another site is an ordinary image');
        self::assertStringContainsString('<video src="/own.mp4"></video>', $blocked);
    }

    public function testAFailingBlockerHoldsBackEveryOtherSitesScriptAndFrame(): void
    {
        $log = $this->captureLog();
        $html = '<!DOCTYPE html><html><head><script type="module" src="/assets/main-abc.js"></script>'
            . "<script async src='https://evil.test/x.js?user=42'></script><script data-x=\"a>b\" src=https:\\\\evil.test/y.js></script></head>"
            . '<body><iframe title="Map" src="https://maps.evil.test/embed"></iframe><img src="https://cdn.evil.test/i.png" alt=""></body></html>';

        $blocked = $this->blocker(true, static fn (): HTMLDocument => throw new RuntimeException('parser broke on https://evil.test/x.js?user=42'))->block($html);

        self::assertStringContainsString('<script type="module" src="/assets/main-abc.js">', $blocked, 'own files still load');
        self::assertStringContainsString("<script type=\"text/plain\" async data-gdpr-src='https://evil.test/x.js?user=42'>", $blocked);
        self::assertStringContainsString('<script type="text/plain" data-x="a>b" data-gdpr-src=https:\\\\evil.test/y.js>', $blocked);
        self::assertStringContainsString('<iframe title="Map" data-gdpr-src="https://maps.evil.test/embed">', $blocked);
        $written = (string) file_get_contents($log);
        self::assertStringContainsString('[gdpr] the page blocker failed (RuntimeException)', $written);
        self::assertStringNotContainsString('user=42', $written, 'no URL, path or query in the log');
    }

    public function testFailOpenServesThePageAsItIs(): void
    {
        $this->captureLog();
        $html = '<!DOCTYPE html><html><head><script src="https://evil.test/x.js"></script></head><body></body></html>';

        self::assertSame($html, $this->blocker(true, static fn (): HTMLDocument => throw new RuntimeException('broken'), true)->block($html));
    }

    private string $previousLog = '';

    private string $logFile = '';

    /** Sends error_log() to a temporary file for this test; tearDown() puts it back. */
    private function captureLog(): string
    {
        $this->previousLog = (string) ini_get('error_log');
        $this->logFile = (string) tempnam(sys_get_temp_dir(), 'gdpr-log');
        ini_set('error_log', $this->logFile);

        return $this->logFile;
    }

    protected function tearDown(): void
    {
        if ($this->logFile !== '') {
            ini_set('error_log', $this->previousLog);
            unlink($this->logFile);
        }
    }
}
