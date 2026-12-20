<?php

declare(strict_types=1);

namespace BlazingSun\Api\Tests\Unit;

use BlazingSun\Api\Content\Content;
use BlazingSun\Api\Page\Assets;
use BlazingSun\Api\Page\PageCache;
use BlazingSun\Api\Page\PageController;
use BlazingSun\Api\Page\PageRenderer;
use BlazingSun\Api\Page\PageView;
use BlazingSun\Api\View\Templates;
use PHPUnit\Framework\TestCase;

final class PageControllerTest extends TestCase
{
    private string $directory;

    private int $loads = 0;

    /** @var list<array{tag: string, date: string, url: string, notes: list<string>, assets: array<string, int>}> what GitHub has of Remote Control */
    private array $releases = [];

    protected function setUp(): void
    {
        $this->directory = sys_get_temp_dir() . '/blazing-page-' . bin2hex(random_bytes(4));
        mkdir($this->directory);
        file_put_contents("$this->directory/asset-manifest.json", '{"src/main.js":{"file":"assets/main-abc.js","css":["assets/main-abc.css"]},"src/chat/main.js":{"file":"assets/chat-abc.js","css":["assets/chat-abc.css"]},"src/bingo/main.js":{"file":"assets/bingo-abc.js","css":["assets/bingo-abc.css"]},"src/dominoes/main.js":{"file":"assets/dominoes-abc.js","css":["assets/dominoes-abc.css"]},"src/lines/main.js":{"file":"assets/lines-abc.js","css":["assets/lines-abc.css"]},"src/space/shell.js":{"file":"assets/space-abc.js","imports":["_shared.js"]},"src/account/main.js":{"file":"assets/account-abc.js","css":["assets/account-abc.css"]},"src/snow/main.js":{"file":"assets/snow-abc.js","css":["assets/snow-abc.css"]},"src/weather/main.js":{"file":"assets/weather-abc.js","css":["assets/weather-abc.css"]},"src/remote-control/main.js":{"file":"assets/remote-control-abc.js","css":["assets/remote-control-abc.css"]},"_shared.js":{"file":"assets/shared-abc.js","css":["assets/shared-abc.css"],"imports":["src/space/shell.js"]}}');
    }

    protected function tearDown(): void
    {
        array_map('unlink', glob("$this->directory/*/*") ?: []);
        array_map('unlink', glob("$this->directory/*.*") ?: []);
        @rmdir("$this->directory/cache");
        rmdir($this->directory);
    }

    private function controller(Content $content, string $siteUrl = 'https://example.test'): PageController
    {
        return new PageController(
            function () use ($content): Content {
                $this->loads++;
                return $content;
            },
            fn (string $entry): Assets => Assets::load("$this->directory/asset-manifest.json", "$this->directory/hot", $entry),
            new PageCache("$this->directory/cache"),
            new PageRenderer(new Templates(dirname(__DIR__, 2) . '/templates')),
            $siteUrl,
            2026,
            releases: fn (): array => $this->releases,
        );
    }

    private function content(): Content
    {
        return ContentFixture::make([
            'section:hero' => ['title' => ['en' => 'Building <em>digital</em> <script>alert(1)</script>', 'sr' => 'Gradimo']],
            'section:about' => ['nav_label' => ['en' => 'About & me']],
            'labels' => ['meta_title' => ['en' => 'Site "title"']],
            'header' => ['icon_dark' => ['' => '1'], 'name_light' => ['en' => 'Blazing Sun']],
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
        self::assertStringContainsString('<a class="btn btn--primary" href="#products">Products</a>', $html);
        self::assertStringContainsString('<a class="btn btn--ghost" href="#games">Games</a>', $html);
        self::assertStringContainsString('<link rel="alternate" hreflang="sr" href="https://example.test/sr/">', $html);
        self::assertStringContainsString('<link rel="stylesheet" href="/assets/main-abc.css">', $html);
        self::assertStringContainsString('/images/responsive/flag-gb-24.webp 24w', $html);
        self::assertStringNotContainsString('<script>alert', $html);
    }

    public function testAContactLinkOnlyLinksAnAddressThatIsAUrl(): void
    {
        $content = ContentFixture::make([
            'item:8' => ['type' => ['' => 'link'], 'value' => ['' => 'javascript:alert(1)']],
            'item:9' => ['type' => ['' => 'link'], 'value' => ['' => 'https://github.com/x']],
        ]);
        $view = new PageView($content, 'en', Assets::load("$this->directory/asset-manifest.json", "$this->directory/hot", 'src/main.js'), 'https://example.test', 2026);

        self::assertStringContainsString('href="#"', (string) $view->contactLink('item:8'));
        self::assertStringContainsString('href="https://github.com/x"', (string) $view->contactLink('item:9'));
    }

    public function testOnTheLocalSiteTheProductSitesLinkToTheirLocalHosts(): void
    {
        $html = $this->controller($this->content(), 'https://local.blazingsun.com')->handle('/')['body'];

        self::assertStringContainsString('<a href="https://local.talkila.com/" target="_blank" rel="noopener">Talkila</a>', $html);
        self::assertStringContainsString('<a href="https://local.geogalleries.com/" target="_blank" rel="noopener">Geo Galerija</a>', $html);
        self::assertStringContainsString('<a href="https://local.wordpress.com/" target="_blank" rel="noopener">WordPress Blazing Sun theme</a>', $html);
        self::assertStringNotContainsString('.blazingsun.space/" target="_blank"', $html);
    }

    public function testTheHomePageShowsTheProductsAndTheGamesAndTheFooterIsTheSites(): void
    {
        $html = $this->controller($this->content())->handle('/')['body'];

        foreach (['about', 'stack', 'experience', 'projects', 'cv-highlights'] as $gone) {
            self::assertStringNotContainsString('id="' . $gone . '"', $html, 'the home page is not a CV');
        }
        $products = substr($html, (int) strpos($html, '<section id="products">'), (int) strpos($html, '<section id="games">') - (int) strpos($html, '<section id="products">'));
        self::assertStringContainsString('<h3><a href="/chat/">Chat</a></h3>', $products);
        self::assertStringContainsString('<h3><a href="/weather/">Vremenska prognoza</a></h3>', $products);
        self::assertStringContainsString('<h3><a href="/remote-control/">Remote Control</a></h3>', $products);
        self::assertStringContainsString('<h3><a href="/ticket-buddy/">BS Ticket Buddy</a></h3>', $products);
        self::assertStringContainsString('<h3><a href="https://talkila.blazingsun.space/" target="_blank" rel="noopener">Talkila</a></h3>', $products);
        self::assertStringContainsString('<h3><a href="https://geogallery.blazingsun.space/" target="_blank" rel="noopener">Geo Galerija</a></h3>', $products, 'its live host is geogallery, its local one geogalleries');
        self::assertStringNotContainsString('href="/login/">Log in</a></h3>', $products, 'only the pages of the Products menu');
        $games = substr($html, (int) strpos($html, '<section id="games">'), (int) strpos($html, '<section id="contact"') - (int) strpos($html, '<section id="games">'));
        self::assertStringContainsString('class="panel contact__box"', substr($html, (int) strpos($html, '<section id="contact"')), 'the contact box is under the products and the games');
        self::assertSame(13, substr_count($games, 'products__card--game'));
        self::assertStringContainsString('<h3><a href="/games/chess/">Chess</a></h3>', $games);

        $footer = substr($html, (int) strpos($html, '<footer'));
        self::assertStringContainsString('<span>© 2015 - 2026 Blazing Sun</span>', $footer);
        // Products and Games are in the main menu, not here.
        self::assertStringNotContainsString('/products/', $footer);
        self::assertStringNotContainsString('/games/', $footer);
        self::assertSame(1, substr_count(substr($footer, 0, (int) strpos($footer, '</div>')), '<span>'), 'nothing written in the admin\'s Footer: one line');

        // What the admin's Footer has is shown: a name and a company on the first line, a second line under it.
        $written = ContentFixture::make(['footer' => ['name' => ['' => 'Ana <b>'], 'company' => ['' => 'Acme'], 'position' => ['en' => 'Engineer']]]);
        $serbian = $this->controller($written)->handle('/sr/')['body']; // a page that is not in the cache yet
        $footer = substr($serbian, (int) strpos($serbian, '<footer'));
        self::assertStringContainsString('<span>© 2015 - 2026 Ana &lt;b&gt; · Acme</span>', $footer);
        self::assertStringContainsString('<span>Engineer</span>', $footer);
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
        self::assertSame(3, substr_count($html, '<svg class="eyebrow__sun"'), 'one sun per section after the banner');
        // Products: the sun has just risen on the left; Contact: it is setting on the right.
        preg_match_all('/<svg class="eyebrow__sun".*?<circle cx="([\d.]+)"/s', $html, $suns);
        self::assertLessThan(10, (float) $suns[1][0]);
        self::assertGreaterThan(30, (float) $suns[1][2]);
    }

    public function testOtherLanguagesHaveTheirOwnPathAndFallBackToMain(): void
    {
        $html = $this->controller($this->content())->handle('/sr/')['body'];

        self::assertStringContainsString('<html lang="sr">', $html);
        self::assertStringContainsString('<h1>Gradimo</h1>', $html);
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
        // Bingo is a game: in the Games menu, not among the products.
        self::assertStringContainsString('<a href="/games/bingo/" hreflang="en">Bingo</a>', $bingo);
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

    public function testTheWeatherPageHasItsBundleAndItsTextsInSerbian(): void
    {
        $html = $this->controller($this->content())->handle('/weather/')['body'];

        self::assertStringContainsString('<title>Vremenska prognoza | ', $html);
        self::assertMatchesRegularExpression('~<main id="top" class="wrap chat" data-region="main" data-weather>\s*<h1 class="chat__title">Weather forecast</h1>~', $html);
        self::assertStringContainsString('"/assets/weather-abc.js"', $html);
        self::assertStringContainsString('/assets/weather-abc.css', $html);
        self::assertStringContainsString('<a href="/weather/" hreflang="en" class="is-active" aria-current="page">Vremenska prognoza</a>', $html, 'in the Products menu');

        $serbian = $this->controller($this->content())->handle('/sr/weather/')['body'];
        self::assertStringContainsString('<html lang="sr"', $serbian);
        self::assertStringContainsString('<h1 class="chat__title">Vremenska prognoza</h1>', $serbian);
        self::assertStringContainsString('Prognoza za narednih pet dana', $serbian);
    }

    public function testTheRemoteControlPageLinksTheFiveDownloadsWithoutScript(): void
    {
        $html = $this->controller($this->content())->handle('/remote-control/')['body'];

        self::assertStringContainsString('<title>Remote Control | ', $html);
        self::assertMatchesRegularExpression('~<main id="top" class="wrap products remote" data-region="main" data-remote-control>\s*<h1 class="products__title">Remote Control</h1>~', $html);
        self::assertStringContainsString('"/assets/remote-control-abc.js"', $html);
        self::assertStringContainsString('/assets/remote-control-abc.css', $html);
        self::assertStringContainsString('<a href="/remote-control/" hreflang="en" class="is-active" aria-current="page">Remote Control</a>', $html, 'in the Products menu');
        $base = 'https://github.com/donmilorad87/remote_controll/releases/latest/download/';
        foreach (['windows' => 'RemoteControl-windows-x64.zip', 'macos' => 'RemoteControl-macos.dmg', 'linux' => 'RemoteControl-linux-x64.tar.gz', 'android' => 'RemoteControl-android.apk', 'iphone' => 'RemoteControl-ios-unsigned.ipa'] as $os => $file) {
            self::assertMatchesRegularExpression('~<article class="panel card products__card remote__card" data-os="' . $os . '">.*?<a class="btn btn--ghost remote__download" href="' . preg_quote($base . $file, '~') . '">Download for ~s', $html, $os);
        }
        self::assertStringContainsString('href="https://github.com/donmilorad87/remote_controll/releases"', $html, 'every version and SHA256SUMS.txt');
        self::assertStringContainsString('href="https://github.com/donmilorad87/remote_controll"', $html);
        self::assertStringContainsString('More info → Run anyway', $html);
        self::assertStringContainsString('AltStore or Sideloadly', $html);
        self::assertStringNotContainsString('needs JavaScript', $html);
        self::assertStringNotContainsString('remote__latest', $html, 'no releases known: no version block, the links still work');
        self::assertStringNotContainsString('id="remote-history"', $html);

        $serbian = $this->controller($this->content())->handle('/sr/remote-control/')['body'];
        self::assertStringContainsString('<html lang="sr"', $serbian);
        self::assertStringContainsString('Telefon upravlja računarom', $serbian);
    }

    public function testTheRemoteControlPageShowsTheReleasesEscapedAndANewReleaseAtOnce(): void
    {
        $url = 'https://github.com/donmilorad87/remote_controll/releases/tag/';
        $this->releases = [
            ['tag' => 'v1.2.0', 'date' => '2026-12-18', 'url' => $url . 'v1.2.0', 'notes' => ['Volume keys', '<script>alert(1)</script>'], 'assets' => ['RemoteControl-windows-x64.zip' => 5_242_880, 'RemoteControl-android.apk' => 21_500_000]],
            ['tag' => 'v1.1.0', 'date' => '2026-12-01', 'url' => $url . 'v1.1.0', 'notes' => [], 'assets' => []],
        ];
        $controller = $this->controller($this->content());
        $html = $controller->handle('/remote-control/')['body'];

        self::assertStringContainsString('<p class="remote__latest">Latest version <a href="' . $url . 'v1.2.0">v1.2.0</a> — released <time datetime="2026-12-18">2026-12-18</time></p>', $html);
        self::assertMatchesRegularExpression('~data-os="windows">.*?<p class="project__tech">\.zip · 64-bit · 5\.0 MB</p>~s', $html);
        self::assertMatchesRegularExpression('~data-os="android">.*?<p class="project__tech">\.apk · 20\.5 MB</p>~s', $html);
        self::assertMatchesRegularExpression('~data-os="macos">.*?<p class="project__tech">\.dmg</p>~s', $html, 'no size when the release has no such file');
        self::assertStringContainsString('<section class="remote__history" aria-labelledby="remote-history">', $html);
        self::assertStringContainsString('<li>&lt;script&gt;alert(1)&lt;/script&gt;</li>', $html);
        self::assertStringNotContainsString('<script>alert(1)', $html);
        self::assertStringContainsString('<a href="' . $url . 'v1.1.0">v1.1.0</a>', $html);
        self::assertSame(1, $this->loads);

        self::assertSame($html, $controller->handle('/remote-control/')['body'], 'cached');
        self::assertSame(1, $this->loads);
        array_unshift($this->releases, ['tag' => 'v1.3.0', 'date' => '2026-12-19', 'url' => $url . 'v1.3.0', 'notes' => ['Dark icon'], 'assets' => []]);
        self::assertStringContainsString('Latest version <a href="' . $url . 'v1.3.0">v1.3.0</a>', $controller->handle('/remote-control/')['body'], 'a new release is a new page');
    }

    public function testTheTicketBuddyPageExplainsTheAppAndLinksOnlyItsSource(): void
    {
        $html = $this->controller($this->content())->handle('/ticket-buddy/')['body'];

        self::assertStringContainsString('<title>BS Ticket Buddy | ', $html);
        self::assertMatchesRegularExpression('~<main id="top" class="wrap products ticket" data-region="main">.*?<h1 class="products__title">BS Ticket Buddy</h1>~s', $html);
        self::assertStringContainsString('<a href="/ticket-buddy/" hreflang="en" class="is-active" aria-current="page">BS Ticket Buddy</a>', $html, 'in the Products menu');
        self::assertStringContainsString('<code>/ticket', $html);
        self::assertMatchesRegularExpression('~<ol class="products__steps">(\s*<li>.*?</li>){3}\s*</ol>~s', $html, 'three steps');
        self::assertStringContainsString('Slack · TypeScript · OpenAI · Jira Cloud · Postgres', $html);
        self::assertStringContainsString('Regenerate', $html, 'ticket-buddy v1.1.0: the proposal can be edited or regenerated');
        self::assertStringContainsString('in English', $html, 'ticket-buddy v1.1.0: tickets are written in English by default');
        self::assertStringContainsString('PDF guides', $html);
        self::assertStringContainsString('<img class="ticket__icon" src="/images/ticket-buddy.webp" width="72" height="72" alt="">', $html);
        self::assertStringNotContainsString('needs JavaScript', $html);
        self::assertStringNotContainsString('/assets/remote-control-abc', $html, 'no app bundle');
        $main = substr($html, (int) strpos($html, '<main id="top"'), (int) strpos($html, '</main>') - (int) strpos($html, '<main id="top"'));
        self::assertSame(1, preg_match_all('~<a [^>]*href="https?://~', $main), 'exactly one outbound link');
        self::assertStringContainsString('<a class="btn btn--primary" href="https://github.com/donmilorad87/ticket-buddy" target="_blank" rel="noopener">Source on GitHub</a>', $main);

        $serbian = $this->controller($this->content())->handle('/sr/ticket-buddy/')['body'];
        self::assertStringContainsString('<html lang="sr"', $serbian);
        self::assertStringContainsString('Slack aplikacija', $serbian);
        self::assertStringContainsString('na engleskom', $serbian);
        self::assertStringContainsString('Izvorni kod na GitHub-u</a>', $serbian);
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

    public function testBlazingSunInSpaceIsAFramePageAndItsGamesAreNotPagesOfTheSite(): void
    {
        $controller = $this->controller($this->content());
        $html = $controller->handle('/space/')['body'];

        self::assertStringContainsString('<main id="top" class="space" data-region="main" data-space data-own-sky="dark">', $html);
        self::assertStringContainsString('<a href="/space/" hreflang="en" class="is-active" aria-current="page">Blazing Sun in Space</a>', $html);
        self::assertStringContainsString('"/assets/space-abc.js"', $html);
        self::assertStringContainsString('"/assets/shared-abc.css"', $html, 'the stylesheet of a chunk the bundle imports');
        self::assertSame(404, $controller->handle('/space/games/')['status'], '/space/ is one page');
        self::assertSame(404, $controller->handle('/bingo/')['status'], 'the games are under /games/');
        // The slot machine and the roulette are documents of their own, without the site around them: public/page.php
        // hands them to the API's SpacePageController before this controller is asked.
        foreach (['/games/slot/', '/sr/games/slot/', '/games/roulette/', '/games/roulette/triple-zero/', '/games/roulette/admin/', '/games/roulette-2/'] as $notHere) {
            self::assertSame(404, $controller->handle($notHere)['status'], $notHere);
        }
    }

    public function testTheGamesPageListsEveryGameAndTheHeaderHasTheMenusOfALoggedInUser(): void
    {
        $html = $this->controller($this->content())->handle('/games/')['body'];

        self::assertStringContainsString('<h1 class="products__title">Games</h1>', $html);
        self::assertStringContainsString('<h3><a href="/games/slot/">Slot Machine</a></h3>', $html);
        self::assertStringContainsString('<h3><a href="/games/roulette/">Roulette</a></h3>', $html);
        // One roulette is listed.
        self::assertSame(1, substr_count($html, '<h3><a href="/games/roulette/'));
        self::assertStringContainsString('<h3><a href="/games/roulette-room/">Roulette Room</a></h3>', $html);
        // Every game has its icon.
        self::assertSame(13, substr_count($html, '<svg class="products__icon"'));
        self::assertStringContainsString('<h3><a href="/games/bingo/">Bingo</a></h3>', $html);
        self::assertStringContainsString('<a href="/games/" hreflang="en">All games</a>', $html);
        self::assertStringContainsString('<a href="/settings/">Settings</a>', $html);
        self::assertStringNotContainsString('>Wallet</a>', $html, 'the wallet is a tab of the settings, not an item of the menu');
        // The wallet is a page of the site, started by the account's script.
        $wallet = $this->controller($this->content())->handle('/settings/wallet/');
        self::assertSame(200, $wallet['status']);
        self::assertStringContainsString('data-account="wallet"', $wallet['body']);
        self::assertSame(200, $this->controller($this->content())->handle('/sr/settings/wallet/')['status']);
        self::assertSame(404, $this->controller($this->content())->handle('/wallet/')['status']);
        self::assertStringContainsString('data-account="profile"', $this->controller($this->content())->handle('/settings/')['body']);
        self::assertSame(404, $this->controller($this->content())->handle('/profile/')['status'], 'public/page.php redirects it to /settings/ before this controller is asked');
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
        self::assertStringContainsString('<h3><a href="/weather/">Vremenska prognoza</a></h3>', $html);
        self::assertStringContainsString('<h3><a href="/remote-control/">Remote Control</a></h3>', $html);
        self::assertStringContainsString('<h3><a href="/ticket-buddy/">BS Ticket Buddy</a></h3>', $html);
        self::assertStringNotContainsString('<h3><a href="/games/bingo/">', $html, 'the games have their own page');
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
        self::assertSame(['nav', 'products-menu', 'languages', 'main', 'owner', 'legal'], array_keys($page['regions']));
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
        self::assertStringContainsString('<section id="games">', $home['regions']['main']);

        $serbian = json_decode($controller->handle('/sr/products/', true)['body'], true, 8, JSON_THROW_ON_ERROR);
        self::assertSame(['/sr/products/', 'sr'], [$serbian['url'], $serbian['lang']]);

        self::assertSame(301, $controller->handle('/en/chat/', true)['status']);
        self::assertSame(404, $controller->handle('/nope/', true)['status']);
    }

    /** @param array<string, mixed> $profile */
    private function cvController(array $profile): PageController
    {
        $content = new Content(
            ContentFixture::make()->languages,
            [],
            [['id' => 9, 'section' => 'experience', 'group' => 'items']],
            [
                'header' => ['name_light' => ['en' => 'Blazing Sun']],
                'labels' => ['cv_download_pdf' => ['sr' => 'Preuzmi <PDF>']],
                'item:9' => ['period' => ['en' => '2020'], 'title' => ['en' => 'Developer <script>'], 'company' => ['' => 'Acme'], 'points' => ['en' => "Built APIs\n- in PHP"]],
            ],
            ContentFixture::make()->media,
        );
        $user = ['id' => 5, 'username' => 'ana_dev', 'email' => 'ana@example.test', 'password_hash' => 'x', 'active' => true, 'credits' => 0, 'avatar' => null];

        return new PageController(
            fn (): Content => $content,
            fn (string $entry): Assets => Assets::load("$this->directory/asset-manifest.json", "$this->directory/hot", $entry),
            new PageCache("$this->directory/cache"),
            new PageRenderer(new Templates(dirname(__DIR__, 2) . '/templates')),
            'https://example.test',
            2026,
            static fn (string $username): ?array => strtolower($username) === 'ana_dev' ? ['user' => $user, 'profile' => \BlazingSun\Api\Account\Profile::validate([...\BlazingSun\Api\Account\Profile::empty(), ...$profile]), 'content' => $content] : null,
        );
    }

    public function testAPublishedCvIsAPageOfTheSiteWithItsOwnContentEscaped(): void
    {
        $controller = $this->cvController(['full_name' => 'Ana <i>Dev</i>', 'job_title' => 'Engineer', 'cv_published' => true]);
        $response = $controller->handle('/cv/ana_dev/');
        $html = $response['body'];

        self::assertSame(200, $response['status']);
        self::assertStringContainsString('<title>Ana &lt;i&gt;Dev&lt;/i&gt; · Engineer | Blazing Sun</title>', $html);
        self::assertStringContainsString('<h1>Ana &lt;i&gt;Dev&lt;/i&gt;</h1>', $html);
        self::assertStringContainsString('<h3>Developer &lt;script&gt;</h3>', $html);
        self::assertMatchesRegularExpression('~<div class="eyebrow"><svg class="eyebrow__sun"[^>]*>.*?</svg><span class="cv__step">1 / 1</span></div><h2>Work experience</h2>~', $html);
        self::assertStringContainsString('<li class="cv__point--sub">in PHP</li>', $html);
        self::assertStringContainsString('href="/api/cv/pdf?user=ana_dev&amp;lang=en"', $html);
        self::assertStringNotContainsString('noindex', $html);
        self::assertStringNotContainsString('ana@example.test', $html, 'the e-mail address is shown only when its owner says so');
        self::assertStringContainsString('<html lang="sr">', $controller->handle('/sr/cv/ana_dev/')['body']);
        self::assertSame('/cv/ana_dev/', $controller->handle('/en/cv/ana_dev/')['headers']['Location']);
        self::assertSame('/cv/ana_dev/', json_decode($controller->handle('/cv/ana_dev/', true)['body'], true)['url']);
    }

    public function testTheCvPdfButtonIsALabelOfTheSiteInEveryLanguageWithAnEnglishFallback(): void
    {
        $controller = $this->cvController(['full_name' => 'Ana', 'cv_published' => true]);

        self::assertStringContainsString('target="_blank" rel="noopener">Preuzmi &lt;PDF&gt;</a>', $controller->handle('/sr/cv/ana_dev/')['body']);
        self::assertStringContainsString('target="_blank" rel="noopener">Download PDF</a>', $controller->handle('/cv/ana_dev/')['body'], 'no label written yet: the button still has its text');
        self::assertContains('cv_download_pdf', array_column(\BlazingSun\Api\Content\Definitions::settings()['labels'], 'name'), 'editable in the admin portal');
    }

    public function testACvThatIsNotPublishedIsShownToItsOwnerOnly(): void
    {
        $controller = $this->cvController(['cv_published' => false]);

        self::assertSame(404, $controller->handle('/cv/ana_dev/')['status']);
        self::assertSame(404, $controller->handle('/cv/ana_dev/', false, 'somebody_else')['status']);
        self::assertSame(404, $controller->handle('/cv/nobody/', false, 'ana_dev')['status']);
        $own = $controller->handle('/cv/ana_dev/', false, 'ana_dev');
        self::assertSame(200, $own['status']);
        self::assertStringContainsString('Only you can see this page', $own['body']);
        self::assertStringContainsString('<meta name="robots" content="noindex, nofollow">', $own['body']);
        self::assertSame('private, no-cache', $own['headers']['Cache-Control']);
    }

    public function testACvWithItsOwnDesignHasItsOwnHeaderFooterAndBackgroundAndIsLoadedAsAWhole(): void
    {
        $controller = $this->cvController(['full_name' => 'Ana', 'cv_published' => true, 'cv_page' => [
            'header' => 'own', 'label' => 'Ana <CV>', 'links' => [['label' => 'Work', 'url' => '#experience'], ['label' => 'Blog', 'url' => 'https://ana.example/']],
            'footer' => 'own', 'footer_text' => 'By hand', 'background' => 'image', 'image' => '0123456789abcdef01234567.webp', 'languages' => ['en'],
        ]]);
        $response = $controller->handle('/cv/ana_dev/', true);
        $html = $response['body'];

        self::assertStringStartsWith('<!doctype html>', strtolower($html), 'not an in-page visit: the header and footer differ from the open page');
        self::assertStringContainsString('<span class="brand__name">Ana &lt;CV&gt;</span>', $html);
        self::assertStringContainsString('<a href="#experience">Work</a>', $html);
        self::assertStringContainsString('<a href="https://ana.example/" target="_blank" rel="noopener">Blog</a>', $html);
        self::assertStringNotContainsString('id="products-menu"', $html);
        self::assertStringContainsString('<span>© 2026 Ana</span>', $html);
        self::assertStringContainsString('<span>By hand</span>', $html);
        self::assertStringContainsString('<style>:root { --cv-image: url("/uploads/cv/0123456789abcdef01234567.webp"); }</style>', $html);
        self::assertStringContainsString('class="cv cv--image cv--tile" data-region="main" data-own-sky data-own-page', $html);
        self::assertStringNotContainsString('hreflang="sr"', $html, 'offered in English only');
        self::assertSame(['status' => 302, 'location' => '/cv/ana_dev/'], ['status' => $controller->handle('/sr/cv/ana_dev/')['status'], 'location' => $controller->handle('/sr/cv/ana_dev/')['headers']['Location']]);

        $bare = $this->cvController(['cv_published' => true, 'cv_page' => ['header' => 'off', 'background' => 'image']])->handle('/cv/ana_dev/')['body'];
        self::assertStringNotContainsString('<header class="site-header">', $bare);
        self::assertStringContainsString('class="cv cv--no-header cv--plain cv--tile"', $bare, 'no picture uploaded: plain');
        self::assertStringNotContainsString('--cv-image', $bare);
    }

    public function testACvLaidOutAsAPdfTemplateIsASheetWithTheContactLinesInItsStrip(): void
    {
        $site = $this->cvController(['full_name' => 'Ana', 'city' => 'Belgrade', 'cv_published' => true])->handle('/cv/ana_dev/')['body'];
        self::assertStringContainsString('<span>© 2026 Ana</span>', substr($site, (int) strpos($site, '<footer')), 'the footer of a CV is its owner\'s, not the site\'s');
        self::assertStringNotContainsString('cv--paper', $site);
        self::assertStringNotContainsString('cv__side', $site);

        $sheet = $this->cvController(['full_name' => 'Ana', 'city' => 'Belgrade', 'cv_published' => true, 'cv_page' => ['layout' => 'sidebar']])->handle('/cv/ana_dev/')['body'];
        self::assertStringContainsString('class="cv cv--paper cv--t-sidebar" data-region="main"', $sheet);
        self::assertSame(1, substr_count($sheet, '<li>Belgrade</li>'));
        self::assertGreaterThan(strpos($sheet, '<aside class="cv__side"'), strpos($sheet, '<li>Belgrade</li>'), 'the contact lines are in the strip');
        self::assertStringNotContainsString('class="eyebrow"', substr($sheet, (int) strpos($sheet, '<main'), (int) strpos($sheet, '</main>') - (int) strpos($sheet, '<main')), 'no sun over the titles of a sheet');
    }
}
