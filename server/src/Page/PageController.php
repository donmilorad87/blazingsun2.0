<?php

declare(strict_types=1);

namespace BlazingSun\Api\Page;

use BlazingSun\Api\Content\Content;
use BlazingSun\Api\Space\RouletteGame;
use Closure;
use Dom\HTMLDocument;

/**
 * Serves / (main language) and /{iso2}/ (the others), and under each the product pages chat/ and video-chat/, the
 * games (games/ lists them: games/bingo/, games/slot/, games/roulette/, games/dominoes/, games/lines/, games/solitaire/, games/mines/, games/freecell/, games/spider/, games/hearts/, games/chess/ and games/jamb/), the account's pages, Blazing Sun in Space (space/; like
 * games/slot/ a page whose script shows the product's own page in a frame), the list of products (products/) and
 * the text pages terms/ and privacy/. A cached page is returned without touching the database; otherwise the content is
 * loaded, rendered and cached. /{main}/ redirects to /, unknown paths are 404.
 *
 * In-page visits (the browser's PageRouter, like Inertia): a request with the header X-Blazing-Visit gets the same
 * page as JSON instead of HTML: its address, language, title, bundles and the HTML of every element marked
 * data-region, which the router swaps into the open page.
 *
 * @phpstan-type PageResponse array{status: int, headers: array<string, string>, body: string}
 */
final readonly class PageController
{
    /**
     * @param Closure(): Content $content
     * @param Closure(string): Assets $assets the tags of one Vite entry
     */
    public function __construct(
        private Closure $content,
        private Closure $assets,
        private PageCache $cache,
        private PageRenderer $renderer,
        private string $siteUrl,
        private int $year,
    ) {
    }

    /** Pages with their own script (page => Vite entry); terms/ and privacy/ are plain text pages. */
    private const array APPS = ['chat' => 'src/chat/main.js', 'video-chat' => 'src/chat/main.js', 'games/bingo' => 'src/bingo/main.js', 'games/dominoes' => 'src/dominoes/main.js', 'games/lines' => 'src/lines/main.js', 'games/solitaire' => 'src/solitaire/main.js', 'games/mines' => 'src/mines/main.js', 'games/freecell' => 'src/freecell/main.js', 'games/spider' => 'src/spider/main.js', 'games/hearts' => 'src/hearts/main.js', 'games/chess' => 'src/chess/main.js', 'games/jamb' => 'src/jamb/main.js', 'games/slot' => 'src/space/shell.js', 'games/roulette' => 'src/space/shell.js', 'login' => 'src/account/main.js', 'register' => 'src/account/main.js', 'forgot-password' => 'src/account/main.js', 'profile' => 'src/account/main.js', 'space' => 'src/space/shell.js', 'snow' => 'src/snow/main.js'];

    public const string VISIT_HEADER = 'X-Blazing-Visit';

    /**
     * @param bool $visit true for an in-page visit (answers JSON)
     * @param string|null $account the logged-in account's username: its page is rendered for it (the name in the
     *        header, no layout shift) and never read from or written to the cache, which all visitors share
     * @return PageResponse
     */
    public function handle(string $path, bool $visit = false, ?string $account = null): array
    {
        // The roulette's tables (/games/roulette/mini/) and its admin page (/games/roulette/admin/) are its page: the
        // frame in it shows the table or the admin page (src/space/shell.js).
        $table = preg_match('~^(.*/games/roulette)/(' . implode('|', [...array_keys(RouletteGame::TABLES), 'admin']) . ')/?$~', $path, $tableMatch) === 1 ? $tableMatch[2] : null;
        if ($table !== null) {
            $path = $tableMatch[1] . '/';
        }
        if (preg_match('~^/(?:([a-z]{2})(?:/|$))?(?:(chat|video-chat|login|register|forgot-password|profile|products|games|games/bingo|games/dominoes(?:/[^/]+)?|games/lines|games/solitaire|games/mines|games/freecell|games/spider|games/hearts|games/chess(?:/[^/]+)?|games/jamb(?:/[^/]+)?|games/slot|games/roulette|terms|privacy|space|snow)/?)?$~', $path, $match) !== 1) {
            return self::notFound();
        }
        $key = ($match[1] ?? '') === '' ? 'main' : $match[1];
        $slug = ($match[2] ?? '') === '' ? null : $match[2];
        // games/{dominoes,chess,jamb}/{room}/ is the game's page as well: its script reads the name of the room from the address.
        $product = $slug !== null && preg_match('~^(games/(?:dominoes|chess|jamb))/~', $slug, $room) === 1 ? $room[1] : $slug;
        $cacheKey = $product === null ? $key : $key . '-' . str_replace('/', '-', $product);
        $assets = ($this->assets)('src/main.js');
        $entry = self::APPS[$product ?? ''] ?? null;
        if ($entry !== null) {
            $assets = $assets->with(($this->assets)($entry));
        }

        $html = $account === null ? $this->cache->read($cacheKey, $assets->version, $this->year) : null;
        $address = ($key === 'main' ? '/' : "/$key/") . ($slug === null ? '' : "$slug/") . ($table === null ? '' : "$table/");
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

        $html = $this->renderer->render(new PageView($content, $lang, $assets, $this->siteUrl, $this->year, $product, $account));
        if ($account === null) {
            $this->cache->store($cacheKey, $assets->version, $this->year, $html);
        }

        return $visit ? self::visit($html, $address, $assets) : self::page($html, $account !== null);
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
