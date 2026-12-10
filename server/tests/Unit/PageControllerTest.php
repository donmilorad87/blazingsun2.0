<?php

declare(strict_types=1);

namespace BlazingSun\Api\Tests\Unit;

use BlazingSun\Api\Content\Content;
use BlazingSun\Api\Page\Assets;
use BlazingSun\Api\Page\PageCache;
use BlazingSun\Api\Page\PageController;
use BlazingSun\Api\Page\PageRenderer;
use BlazingSun\Api\View\Templates;
use PHPUnit\Framework\TestCase;

final class PageControllerTest extends TestCase
{
    private string $directory;

    private int $loads = 0;

    protected function setUp(): void
    {
        $this->directory = sys_get_temp_dir() . '/blazing-page-' . bin2hex(random_bytes(4));
        mkdir($this->directory);
        file_put_contents("$this->directory/asset-manifest.json", '{"src/main.js":{"file":"assets/main-abc.js","css":["assets/main-abc.css"]},"src/chat/main.js":{"file":"assets/chat-abc.js","css":["assets/chat-abc.css"]},"src/bingo/main.js":{"file":"assets/bingo-abc.js","css":["assets/bingo-abc.css"]},"src/dominoes/main.js":{"file":"assets/dominoes-abc.js","css":["assets/dominoes-abc.css"]},"src/lines/main.js":{"file":"assets/lines-abc.js","css":["assets/lines-abc.css"]},"src/space/shell.js":{"file":"assets/space-abc.js","imports":["_shared.js"]},"src/snow/main.js":{"file":"assets/snow-abc.js","css":["assets/snow-abc.css"]},"_shared.js":{"file":"assets/shared-abc.js","css":["assets/shared-abc.css"],"imports":["src/space/shell.js"]}}');
    }

    protected function tearDown(): void
    {
        array_map('unlink', glob("$this->directory/*/*") ?: []);
        array_map('unlink', glob("$this->directory/*.*") ?: []);
        @rmdir("$this->directory/cache");
        rmdir($this->directory);
    }

    private function controller(Content $content): PageController
    {
        return new PageController(
            function () use ($content): Content {
                $this->loads++;
                return $content;
            },
            fn (string $entry): Assets => Assets::load("$this->directory/asset-manifest.json", "$this->directory/hot", $entry),
            new PageCache("$this->directory/cache"),
            new PageRenderer(new Templates(dirname(__DIR__, 2) . '/templates')),
            'https://example.test',
            2026,
        );
    }

    private function content(): Content
    {
        return ContentFixture::make([
            'section:hero' => ['title' => ['en' => 'Building <em>digital</em> <script>alert(1)</script>', 'sr' => 'Gradimo']],
            'section:about' => ['nav_label' => ['en' => 'About & me']],
            'labels' => ['meta_title' => ['en' => 'Site "title"']],
            'header' => ['icon_dark' => ['' => '1']],
            'item:7' => ['label' => ['en' => 'Hire me'], 'href' => ['' => 'https://example.com/?a=1&b="2"'], 'style' => ['' => 'primary']],
        ]);
    }

    public function testRendersTheMainLanguageAtRootWithEscapedContent(): void
    {
        $response = $this->controller($this->content())->handle('/');
        $html = $response['body'];

        self::assertSame(200, $response['status']);
        self::assertStringContainsString('<html lang="en">', $html);
        self::assertStringContainsString('<h1>Building <em>digital</em> &lt;script&gt;alert(1)&lt;/script&gt;</h1>', $html);
        self::assertStringContainsString('<title>Site &quot;title&quot;</title>', $html);
        self::assertStringContainsString('<a href="#about">About &amp; me</a>', $html);
        self::assertStringContainsString('href="https://example.com/?a=1&amp;b=&quot;2&quot;" target="_blank" rel="noopener">Hire me</a>', $html);
        self::assertStringContainsString('<link rel="alternate" hreflang="sr" href="https://example.test/sr/">', $html);
        self::assertStringContainsString('<link rel="stylesheet" href="/assets/main-abc.css">', $html);
        self::assertStringContainsString('/images/responsive/flag-gb-24.webp 24w', $html);
        self::assertStringContainsString('© 2015 - 2026', $html);
        self::assertStringNotContainsString('<script>alert', $html);
    }

    public function testALoggedInAccountGetsItsNameInTheHeaderFromTheServerAndNeverInTheSharedCache(): void
    {
        $controller = $this->controller($this->content());
        $controller->handle('/'); // the shared cached page exists

        $mine = $controller->handle('/', false, 'mi<lo>rad');
        self::assertStringContainsString('data-account-name>mi&lt;lo&gt;rad</button>', $mine['body']);
        self::assertStringContainsString('<html lang="en" class="logged">', $mine['body']);
        self::assertSame('private, no-cache', $mine['headers']['Cache-Control']);

        $visitor = $controller->handle('/');
        self::assertStringContainsString('data-account-name>Profile</button>', $visitor['body']);
        self::assertStringNotContainsString('mi&lt;lo&gt;rad', $visitor['body']);
        self::assertStringNotContainsString('class="logged"', $visitor['body']);
    }

    public function testTheBannerIsItsTitleAndButtonsOnly(): void
    {
        $html = $this->controller($this->content())->handle('/')['body'];

        self::assertStringNotContainsString('hero__lead', $html);
        self::assertStringNotContainsString('hero__available', $html);
    }

    public function testSectionEyebrowsShowTheSunCrossingTheSkyInsteadOfNumbers(): void
    {
        $html = $this->controller($this->content())->handle('/')['body'];

        self::assertStringNotContainsString('01 / ', $html);
        self::assertSame(6, substr_count($html, '<svg class="eyebrow__sun"'), 'one sun per section after the banner');
        // Profile: the sun has just risen on the left; Contact: it is setting on the right.
        preg_match_all('/<svg class="eyebrow__sun".*?<circle cx="([\d.]+)"/s', $html, $suns);
        self::assertLessThan(10, (float) $suns[1][0]);
        self::assertGreaterThan(30, (float) $suns[1][5]);
    }

    public function testOtherLanguagesHaveTheirOwnPathAndFallBackToMain(): void
    {
        $html = $this->controller($this->content())->handle('/sr/')['body'];

        self::assertStringContainsString('<html lang="sr">', $html);
        self::assertStringContainsString('<h1>Gradimo</h1>', $html);
        self::assertStringContainsString('Hire me', $html, 'untranslated button falls back to English');
        self::assertStringContainsString('<link rel="canonical" href="https://example.test/sr/">', $html);
        self::assertStringContainsString('<a href="/sr/" hreflang="sr" lang="sr" class="is-active" aria-current="page">', $html);
    }

    public function testTermsAndPrivacyAreTextPagesWrittenInTheAdminAndLinkedFromTheFooter(): void
    {
        $content = ContentFixture::make([
            'legal' => [
                'terms_title' => ['en' => 'Terms & Conditions', 'sr' => 'Uslovi'],
                'terms_text' => ['en' => "Be nice.\n\n## Accounts\n\n- One <script>x</script> each\n- **No** cheating"],
                'privacy_title' => ['en' => 'Privacy Policy'],
                'privacy_text' => ['en' => 'We store little.'],
            ],
        ]);
        $controller = $this->controller($content);

        $terms = $controller->handle('/terms/')['body'];
        self::assertStringContainsString('<title>Terms &amp; Conditions | ', $terms);
        self::assertStringContainsString("<h1>Terms &amp; Conditions</h1>\n\t\t\t<p>Be nice.</p>\n<h2>Accounts</h2>\n<ul>\n<li>One &lt;script&gt;x&lt;/script&gt; each</li>\n<li><b>No</b> cheating</li>\n</ul>", $terms);
        self::assertStringNotContainsString('noindex', $terms);
        self::assertStringNotContainsString('chat-abc', $terms, 'a text page loads no app');
        self::assertStringContainsString('<a href="/terms/" aria-current="page">Terms &amp; Conditions</a>', $terms);
        self::assertStringContainsString('<a href="/privacy/">Privacy Policy</a>', $terms);

        $privacy = $controller->handle('/sr/privacy')['body'];
        self::assertStringContainsString('<p>We store little.</p>', $privacy, 'falls back to the main language');
        self::assertStringContainsString('<a href="/sr/terms/">Uslovi</a>', $privacy);
        self::assertStringContainsString('<a href="/terms/">Terms &amp; Conditions</a>', $controller->handle('/')['body'], 'the home page footer links to them');
        self::assertSame(404, $controller->handle('/terms/more')['status']);
    }

    public function testChatPagesShareTheSiteHeaderAndFooterAndAddTheChatBundle(): void
    {
        $response = $this->controller($this->content())->handle('/chat/');
        $html = $response['body'];

        self::assertSame(200, $response['status']);
        self::assertStringContainsString('<main id="top" class="wrap chat" data-region="main" data-kind="chat">', $html);
        self::assertStringNotContainsString('site-nav__links', $html, 'the links to the sections are on the home page only');
        self::assertStringContainsString('<a href="/chat/" hreflang="en" class="is-active" aria-current="page">Chat</a>', $html);
        self::assertStringContainsString('<a href="/sr/chat/" hreflang="sr" lang="sr">', $html, 'the language picker stays on the chat page');
        self::assertStringContainsString('<a href="https://talkila.blazingsun.space/" target="_blank" rel="noopener">Talkila</a>', $html);
        self::assertStringContainsString('<a href="https://takovoberry.blazingsun.space/" target="_blank" rel="noopener">Takovoberry</a>', $html);
        self::assertStringContainsString('<footer class="site-footer">', $html);
        self::assertStringContainsString('<meta name="robots" content="noindex, nofollow">', $html);
        self::assertStringContainsString('<link rel="canonical" href="https://example.test/chat/">', $html);
        foreach (['/assets/main-abc.css', '/assets/chat-abc.css', '/assets/main-abc.js', '/assets/chat-abc.js'] as $asset) {
            self::assertStringContainsString("\"$asset\"", $html);
        }
        self::assertStringNotContainsString('class="hero"', $html);
        self::assertStringNotContainsString('application/ld+json', $html);
        self::assertStringNotContainsString('noindex', $this->controller($this->content())->handle('/')['body']);
    }

    public function testVideoChatAndOtherLanguagesOfTheChatPages(): void
    {
        $controller = $this->controller($this->content());

        self::assertStringContainsString('data-kind="video"', $controller->handle('/video-chat')['body']);
        $serbian = $controller->handle('/sr/chat/')['body'];
        self::assertStringContainsString('<html lang="sr">', $serbian);
        self::assertStringContainsString('data-home="/sr/"', $serbian);
        self::assertStringContainsString('<a href="/sr/video-chat/" hreflang="en">Video chat</a>', $serbian);
        self::assertSame('/chat/', $controller->handle('/en/chat/')['headers']['Location'] ?? null);
        self::assertSame(404, $controller->handle('/de/chat/')['status']);
        self::assertSame(404, $controller->handle('/srchat')['status']);
        self::assertSame(404, $controller->handle('/chat/x')['status']);

        $bingo = $controller->handle('/games/bingo/')['body'];
        self::assertStringContainsString('<main id="top" class="wrap chat" data-region="main" data-bingo>', $bingo);
        self::assertStringContainsString('"/assets/bingo-abc.js"', $bingo);
        $dominoes = $controller->handle('/games/dominoes/')['body'];
        self::assertStringContainsString('<main id="top" class="wrap chat" data-region="main" data-dominoes>', $dominoes);
        self::assertStringContainsString('"/assets/dominoes-abc.js"', $dominoes);
        // A room of the game has its own address, served by the same page.
        self::assertSame($dominoes, $controller->handle('/games/dominoes/Our%20table/')['body']);
        self::assertSame($dominoes, $controller->handle('/games/dominoes/Table_1')['body']);
        self::assertSame(404, $controller->handle('/games/dominoes/a/b/')['status']);
        $lines = $controller->handle('/games/lines/')['body'];
        self::assertStringContainsString('<main id="top" class="wrap chat" data-region="main" data-lines>', $lines);
        self::assertStringContainsString('"/assets/lines-abc.js"', $lines);
        self::assertSame(404, $controller->handle('/games/lines/x/')['status']);
        self::assertSame(404, $controller->handle('/games/bingo/Table_1/')['status']);
        self::assertStringNotContainsString('chat-abc', $bingo);
        self::assertStringContainsString('<a href="/games/bingo/" hreflang="en" class="is-active" aria-current="page">Bingo</a>', $bingo);
    }

    public function testServesFromTheCacheWithoutLoadingContent(): void
    {
        $controller = $this->controller($this->content());
        $first = $controller->handle('/');
        $second = $controller->handle('/');

        self::assertSame($first['body'], $second['body']);
        self::assertSame(1, $this->loads);
        (new PageCache("$this->directory/cache"))->clear();
        $controller->handle('/');
        self::assertSame(2, $this->loads);
    }

    public function testMainLanguagePathRedirectsAndUnknownPathsAre404(): void
    {
        $controller = $this->controller($this->content());

        self::assertSame(['status' => 301, 'location' => '/'], ['status' => $controller->handle('/en/')['status'], 'location' => $controller->handle('/en/')['headers']['Location'] ?? null]);
        self::assertSame(404, $controller->handle('/de/')['status']);
        self::assertSame(404, $controller->handle('/about')['status']);
        self::assertSame(404, $controller->handle('/sr/x')['status']);
    }

    public function testTheSnowPageHasItsCanvasAndBundle(): void
    {
        $html = $this->controller($this->content())->handle('/snow/')['body'];

        self::assertStringContainsString('<main id="top" class="snow" data-region="main" data-snow data-own-sky>', $html);
        self::assertStringContainsString('<canvas id="snow" aria-hidden="true"></canvas>', $html);
        self::assertStringContainsString('<title>Snow |', $html);
        self::assertStringContainsString('"/assets/snow-abc.js"', $html);
        self::assertStringContainsString('/assets/snow-abc.css', $html);
        self::assertStringContainsString('<div class="snow__sound" role="group" aria-label="Record player" hidden>', $html);
    }

    public function testBlazingSunInSpaceAndItsSlotMachineAreFramePages(): void
    {
        $controller = $this->controller($this->content());
        $html = $controller->handle('/space/')['body'];

        self::assertStringContainsString('<main id="top" class="space" data-region="main" data-space data-own-sky>', $html);
        self::assertStringContainsString('<a href="/space/" hreflang="en" class="is-active" aria-current="page">Blazing Sun in Space</a>', $html);
        self::assertStringContainsString('"/assets/space-abc.js"', $html);
        self::assertStringContainsString('"/assets/shared-abc.css"', $html, 'the stylesheet of a chunk the bundle imports');
        $slot = $controller->handle('/games/slot/')['body'];
        self::assertStringContainsString('<main id="top" class="space" data-region="main" data-space data-own-sky>', $slot);
        self::assertStringContainsString('<title>Slot Machine |', $slot);
        self::assertSame('/sr/games/slot/', json_decode($controller->handle('/sr/games/slot/', true)['body'], true)['url']);
        self::assertSame(404, $controller->handle('/space/games/')['status'], '/space/ is one page');
        self::assertSame(404, $controller->handle('/bingo/')['status'], 'the games are under /games/');
        self::assertSame(404, $controller->handle('/games/slot/x/')['status']);
        $roulette = $controller->handle('/games/roulette/')['body'];
        self::assertStringContainsString('<main id="top" class="space" data-region="main" data-space data-own-sky>', $roulette);
        self::assertStringContainsString('<title>Roulette |', $roulette);
        // One roulette: its tables are its page; the roulettes it replaced are gone.
        self::assertStringContainsString('<title>Roulette |', $controller->handle('/games/roulette/triple-zero/')['body']);
        self::assertSame(404, $controller->handle('/games/roulette/quadruple/')['status']);
        // The roulette's admin page (where its physics settings are saved) is its page too.
        self::assertStringContainsString('<title>Roulette |', $controller->handle('/games/roulette/admin/')['body']);
        foreach (['/games/roulette-2/', '/games/roulette-3/', '/games/roulette-4/', '/games/roulette-4/french/'] as $gone) {
            self::assertSame(404, $controller->handle($gone)['status'], $gone);
        }
        self::assertStringContainsString('"/assets/space-abc.js"', $roulette);
    }

    public function testTheGamesPageListsEveryGameAndTheHeaderHasTheMenusOfALoggedInUser(): void
    {
        $html = $this->controller($this->content())->handle('/games/')['body'];

        self::assertStringContainsString('<h1 class="products__title">Games</h1>', $html);
        self::assertStringContainsString('<h3><a href="/games/slot/">Slot Machine</a></h3>', $html);
        self::assertStringContainsString('<h3><a href="/games/roulette/">Roulette</a></h3>', $html);
        // One roulette is listed.
        self::assertSame(1, substr_count($html, '<h3><a href="/games/roulette'));
        // Every game has its icon.
        self::assertSame(12, substr_count($html, '<svg class="products__icon"'));
        self::assertStringContainsString('<h3><a href="/games/bingo/">Bingo</a></h3>', $html);
        self::assertStringContainsString('<a href="/games/" hreflang="en">All games</a>', $html);
        self::assertStringContainsString('<a href="/profile/#wallet">Wallet</a>', $html);
        self::assertStringContainsString('<a href="/login/" data-logout>Log out</a>', $html);
    }

    public function testTheProductsPageListsTheAppsOfThisSiteAndTheProductsOnTheirOwnAddress(): void
    {
        $response = $this->controller($this->content())->handle('/products/');
        $html = $response['body'];

        self::assertSame(200, $response['status']);
        self::assertStringContainsString('<title>Products | ', $html);
        self::assertStringNotContainsString('noindex', $html);
        self::assertStringContainsString('<main id="top" class="wrap products" data-region="main">', $html);
        self::assertStringContainsString('<h3><a href="/chat/">Chat</a></h3>', $html);
        self::assertStringContainsString('<h3><a href="/games/bingo/">Bingo</a></h3>', $html);
        self::assertStringContainsString('<h3><a href="/space/">Blazing Sun in Space</a></h3>', $html);
        self::assertStringNotContainsString('<h3><a href="/login/">', $html, 'the account pages are not products');
        self::assertStringContainsString('<h3><a href="https://fotobook.blazingsun.space/" target="_blank" rel="noopener">Fotobook</a></h3>', $html);
        self::assertStringContainsString('<a href="/products/" hreflang="en" class="is-active" aria-current="page">All products</a>', $html);
        self::assertStringContainsString('<a href="/sr/products/" hreflang="sr" lang="sr">', $html);
        self::assertStringNotContainsString('src="/assets/chat-abc.js"', $html, 'no app bundle');
    }

    public function testAnInPageVisitGetsThePageAsJsonWithItsRegionsAndBundles(): void
    {
        $controller = $this->controller($this->content());
        $html = $controller->handle('/chat/');
        $response = $controller->handle('/chat/', true);
        $page = json_decode($response['body'], true, 8, JSON_THROW_ON_ERROR);

        self::assertSame(200, $response['status']);
        self::assertSame('application/json; charset=utf-8', $response['headers']['Content-Type']);
        self::assertSame('true', $response['headers'][PageController::VISIT_HEADER]);
        self::assertSame(PageController::VISIT_HEADER, $response['headers']['Vary']);
        self::assertSame(PageController::VISIT_HEADER, $html['headers']['Vary'], 'caches keep the HTML and the JSON of one address apart');
        self::assertSame(1, $this->loads, 'the visit is answered from the cached page');

        self::assertSame(['url', 'lang', 'title', 'assets', 'regions'], array_keys($page));
        self::assertSame(['/chat/', 'en'], [$page['url'], $page['lang']]);
        self::assertStringStartsWith('Chat |', $page['title']);
        self::assertSame(['css' => ['/assets/main-abc.css', '/assets/chat-abc.css'], 'js' => ['/assets/main-abc.js', '/assets/chat-abc.js']], $page['assets']);
        self::assertSame(['nav', 'products-menu', 'languages', 'main', 'legal'], array_keys($page['regions']));
        self::assertStringStartsWith('<main id="top" class="wrap chat" data-region="main" data-kind="chat">', $page['regions']['main']);
        self::assertStringContainsString('<h1 class="chat__title">Private chat rooms</h1>', $page['regions']['main']);
        self::assertStringNotContainsString('<a ', $page['regions']['nav']);
        self::assertStringContainsString('aria-current="page">Chat</a>', $page['regions']['products-menu']);
        self::assertStringContainsString('href="/sr/chat/"', $page['regions']['languages']);
    }

    public function testAnInPageVisitKeepsTextEscapedAndFollowsTheLanguageAndTheUsualStatuses(): void
    {
        $controller = $this->controller($this->content());

        $home = json_decode($controller->handle('/', true)['body'], true, 8, JSON_THROW_ON_ERROR);
        self::assertSame('Site "title"', $home['title']);
        self::assertStringContainsString('Building <em>digital</em> &lt;script&gt;alert(1)&lt;/script&gt;', $home['regions']['main']);
        self::assertStringContainsString('<a href="#about">About &amp; me</a>', $home['regions']['nav']);

        $serbian = json_decode($controller->handle('/sr/products/', true)['body'], true, 8, JSON_THROW_ON_ERROR);
        self::assertSame(['/sr/products/', 'sr'], [$serbian['url'], $serbian['lang']]);

        self::assertSame(301, $controller->handle('/en/chat/', true)['status']);
        self::assertSame(404, $controller->handle('/nope/', true)['status']);
    }
}
