<?php

declare(strict_types=1);

namespace BlazingSun\Api\Page;

use BlazingSun\Api\Content\Content;
use BlazingSun\Api\Cv\CvData;
use Closure;
use Dom\HTMLDocument;

/**
 * Serves / (main language) and /{iso2}/ (the others), and under each the product pages chat/ and video-chat/, the
 * games (games/ lists them: games/bingo/, games/dominoes/, games/lines/, games/solitaire/, games/mines/, games/freecell/, games/spider/, games/hearts/, games/chess/ and games/jamb/), the account's pages, Blazing Sun in Space (space/; a page whose script shows
 * the product's own page in a frame; its games, games/slot/ and games/roulette/, are documents of their own that
 * public/page.php hands to the API's SpacePageController), the list of products (products/) and
 * the text pages terms/ and privacy/. A cached page is returned without touching the database; otherwise the content is
 * loaded, rendered and cached. /{main}/ redirects to /, unknown paths are 404.
 *
 * In-page visits (the browser's PageRouter, like Inertia): a request with the header X-Blazing-Visit gets the same
 * page as JSON instead of HTML: its address, language, title, bundles and the HTML of every element marked
 * data-region, which the router swaps into the open page.
 *
 * @phpstan-import-type User from \BlazingSun\Api\Account\UserStore
 * @phpstan-import-type ProfileData from \BlazingSun\Api\Account\Profile
 * @phpstan-type PageResponse array{status: int, headers: array<string, string>, body: string}
 */
final readonly class PageController
{
    /**
     * @param Closure(): Content $content
     * @param Closure(string): Assets $assets the tags of one Vite entry
     * @param (Closure(string): (array{user: User, profile: ProfileData, content: Content}|null))|null $cv
     *        an account's CV by its username: the account, its profile and its own content; null when there is none
     */
    public function __construct(
        private Closure $content,
        private Closure $assets,
        private PageCache $cache,
        private PageRenderer $renderer,
        private string $siteUrl,
        private int $year,
        private ?Closure $cv = null,
        /** @var (Closure(): list<array<string, mixed>>)|null Remote Control's releases (GithubReleases), newest first */
        private ?Closure $releases = null,
    ) {
    }

    /** Pages with their own script (page => Vite entry); terms/ and privacy/ are plain text pages. */
    private const array APPS = ['chat' => 'src/chat/main.js', 'video-chat' => 'src/chat/main.js', 'games/bingo' => 'src/bingo/main.js', 'games/dominoes' => 'src/dominoes/main.js', 'games/lines' => 'src/lines/main.js', 'games/solitaire' => 'src/solitaire/main.js', 'games/mines' => 'src/mines/main.js', 'games/freecell' => 'src/freecell/main.js', 'games/spider' => 'src/spider/main.js', 'games/hearts' => 'src/hearts/main.js', 'games/chess' => 'src/chess/main.js', 'games/jamb' => 'src/jamb/main.js', 'login' => 'src/account/main.js', 'register' => 'src/account/main.js', 'forgot-password' => 'src/account/main.js', 'settings' => 'src/account/main.js', 'settings/wallet' => 'src/account/main.js', 'settings/cv' => 'src/account/cv.js', 'settings/privacy' => 'src/account/main.js', 'privacy-request' => 'src/account/main.js', 'space' => 'src/space/shell.js', 'snow' => 'src/snow/main.js', 'weather' => 'src/weather/main.js', 'remote-control' => 'src/remote-control/main.js'];

    public const string VISIT_HEADER = 'X-Blazing-Visit';

    /**
     * @param bool $visit true for an in-page visit (answers JSON)
     * @param string|null $account the logged-in account's username: its page is rendered for it (the name in the
     *        header, no layout shift) and never read from or written to the cache, which all visitors share
     * @return PageResponse
     */
    public function handle(string $path, bool $visit = false, ?string $account = null): array
    {
        if (preg_match('~^/(?:([a-z]{2})/)?cv/([A-Za-z0-9_-]{1,32})/?$~', $path, $cv) === 1) {
            return $this->cvPage($cv[1], $cv[2], $visit, $account);
        }
        if (preg_match('~^/(?:([a-z]{2})(?:/|$))?(?:(chat|video-chat|login|register|forgot-password|settings|settings/wallet|settings/cv|settings/privacy|privacy-request|products|games|games/bingo|games/dominoes(?:/[^/]+)?|games/lines|games/solitaire|games/mines|games/freecell|games/spider|games/hearts|games/chess(?:/[^/]+)?|games/jamb(?:/[^/]+)?|terms|privacy|space|snow|weather|remote-control|ticket-buddy)/?)?$~', $path, $match) !== 1) {
            return self::notFound();
        }
        $key = ($match[1] ?? '') === '' ? 'main' : $match[1];
        $slug = ($match[2] ?? '') === '' ? null : $match[2];
        // games/{dominoes,chess,jamb}/{room}/ is the game's page as well: its script reads the name of the room from the address.
        $product = $slug !== null && preg_match('~^(games/(?:dominoes|chess|jamb))/~', $slug, $room) === 1 ? $room[1] : $slug;
        $cacheKey = $product === null ? $key : $key . '-' . str_replace('/', '-', $product);
        // Remote Control shows its releases: a new release is a new page (the list itself is kept for 15 minutes).
        // shortcut: the page of an older release stays on disk until the next admin save clears the cache.
        $releases = $product === 'remote-control' && $this->releases !== null ? ($this->releases)() : [];
        if ($releases !== []) {
            $cacheKey .= '-' . hash('xxh32', json_encode($releases, JSON_THROW_ON_ERROR));
        }
        $assets = ($this->assets)('src/main.js');
        $entry = self::APPS[$product ?? ''] ?? null;
        if ($entry !== null) {
            $assets = $assets->with(($this->assets)($entry));
        }

        $html = $account === null ? $this->cache->read($cacheKey, $assets->version, $this->year) : null;
        $address = ($key === 'main' ? '/' : "/$key/") . ($slug === null ? '' : "$slug/");
        if ($html !== null) {
            return $visit ? self::visit($html, $address, $assets) : self::page($html, false);
        }

        $content = ($this->content)();
        $main = $content->mainLanguage();
        if ($key === $main) {
            return ['status' => 301, 'headers' => ['Location' => $slug === null ? '/' : "/$slug/", 'Cache-Control' => 'no-cache'], 'body' => ''];
        }
        $lang = $key === 'main' ? $main : $key;
        if ($content->language($lang) === null) {
            return self::notFound();
        }

        $html = $this->renderer->render(new PageView($content, $lang, $assets, $this->siteUrl, $this->year, $product, $account, releases: $releases));
        if ($account === null) {
            $this->cache->store($cacheKey, $assets->version, $this->year, $html);
        }

        return $visit ? self::visit($html, $address, $assets) : self::page($html, $account !== null);
    }

    /**
     * /cv/{username}/ (and /{iso2}/cv/{username}/): an account's CV, between the site's header and footer. Shown to
     * everybody once its owner published it, before that to the owner only; anything else is a 404, the same for
     * an unknown name as for a CV that is not published.
     * shortcut: rendered on every request (five queries), cache it per account if a CV gets real traffic.
     *
     * @return PageResponse
     */
    private function cvPage(string $key, string $username, bool $visit, ?string $account): array
    {
        $found = $this->cv === null ? null : ($this->cv)($username);
        if ($found === null || (!$found['profile']['cv_published'] && $found['user']['username'] !== $account)) {
            return self::notFound();
        }
        $content = $found['content'];
        $main = $content->mainLanguage();
        $name = $found['user']['username'];
        if ($key === $main) {
            return ['status' => 301, 'headers' => ['Location' => "/cv/$name/", 'Cache-Control' => 'no-cache'], 'body' => ''];
        }
        $lang = $key === '' ? $main : $key;
        if ($content->language($lang) === null) {
            return self::notFound();
        }
        $design = $found['profile']['cv_page'];
        // A language of the site this CV is not offered in: its main page.
        if (!in_array($lang, array_column(CvData::languages($content, $design['languages']), 'iso2'), true)) {
            return ['status' => 302, 'headers' => ['Location' => "/cv/$name/", 'Cache-Control' => 'no-cache'], 'body' => ''];
        }
        $assets = ($this->assets)('src/main.js');
        $view = new PageView($content, $lang, $assets, $this->siteUrl, $this->year, "cv/$name", $account, CvData::build($found['user'], $found['profile'], $content, $lang));
        $html = $this->renderer->render($view);

        // A page with its own header, footer or background is loaded as a whole (PageRouter reloads on a plain page).
        return $visit && !CvData::ownPage($design) ? self::visit($html, $view->pagePath($lang, "cv/$name"), $assets) : self::page($html, true);
    }

    /** @return PageResponse */
    private static function page(string $html, bool $personal): array
    {
        return [
            'status' => 200,
            'headers' => [
                'Content-Type' => 'text/html; charset=utf-8',
                // Always revalidate: an admin save must show up on the next load. A page with an account's name in it
                // is for that browser only, never for a shared cache.
                'Cache-Control' => $personal ? 'private, no-cache' : 'no-cache',
                // The same address answers HTML or JSON (an in-page visit): caches must keep them apart.
                'Vary' => self::VISIT_HEADER,
                'X-Content-Type-Options' => 'nosniff',
                'Referrer-Policy' => 'strict-origin-when-cross-origin',
            ],
            'body' => $html,
        ];
    }

    /**
     * The page as the JSON of an in-page visit, taken from its finished HTML.
     * shortcut: the HTML is parsed on every visit (about a millisecond), cache the JSON next to the page if it shows up in profiles.
     *
     * @return PageResponse
     */
    private static function visit(string $html, string $address, Assets $assets): array
    {
        $document = HTMLDocument::createFromString($html, LIBXML_NOERROR);
        $regions = [];
        foreach ($document->querySelectorAll('[data-region]') as $element) {
            $regions[(string) $element->getAttribute('data-region')] = $document->saveHtml($element);
        }

        return [
            'status' => 200,
            'headers' => [
                'Content-Type' => 'application/json; charset=utf-8',
                'Cache-Control' => 'no-store',
                'Vary' => self::VISIT_HEADER,
                self::VISIT_HEADER => 'true',
                'X-Content-Type-Options' => 'nosniff',
            ],
            'body' => json_encode([
                'url' => $address,
                'lang' => (string) $document->documentElement?->getAttribute('lang'),
                'title' => $document->title,
                'assets' => ['css' => $assets->css, 'js' => $assets->js],
                'regions' => $regions,
            ], JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE),
        ];
    }

    /** @return PageResponse */
    private static function notFound(): array
    {
        return [
            'status' => 404,
            'headers' => ['Content-Type' => 'text/html; charset=utf-8', 'Cache-Control' => 'no-cache'],
            'body' => "<!DOCTYPE html>\n<html lang=\"en\"><head><meta charset=\"utf-8\"><title>Not found</title></head><body><p>Page not found. <a href=\"/\">Go to the home page</a>.</p></body></html>\n",
        ];
    }
}
