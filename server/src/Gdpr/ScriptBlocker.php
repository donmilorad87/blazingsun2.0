<?php

declare(strict_types=1);

namespace BlazingSun\Api\Gdpr;

use Closure;
use Dom\Element;
use Dom\HTMLDocument;
use Throwable;

/**
 * Holds back what needs consent in a finished page (§3.7), on its DOM (PHP 8.4's HTML5 parser), not with regexes:
 *
 * - <script src>, <iframe src>, <video|audio|embed src>, <object data>, <source src|srcset> (not in a <picture>):
 *   when a URL matches a service's `block` fragment, or (block_external) comes from another site;
 * - <img src|srcset>, <picture><source srcset>: a tracking pixel (at most 2 × 2 px) from another site, or any URL
 *   matching a service;
 * - <link rel=stylesheet|preconnect|preload|dns-prefetch> (web fonts) matching a service.
 *
 * Each URL attribute moves to data-gdpr-<attribute> and the element gets data-gdpr-consent="<key>"; a script also
 * gets type="text/plain" (a module keeps data-gdpr-type="module"). src/js/gdpr/CookieConsent.js switches it on once
 * the key is allowed. Inline scripts are held back by writing them as type="text/plain" data-gdpr-consent; the
 * admin's snippets are printed in <template data-gdpr-consent> (inert, and not part of the DOM this sees). The
 * site's own files never are. "Another site" is decided the way a browser reads the URL (see hostOf).
 *
 * When the parser fails the page fails closed: every other site's <script src> / <iframe src> is neutralised at
 * string level (unless the setting block_fail_open is on).
 *
 * @phpstan-import-type Settings from GdprSettings
 */
final readonly class ScriptBlocker
{
    /** Caps the cheap image and link checks on a pathological page; the LOADERS are always all checked. */
    private const int MAX_ELEMENTS = 2000;

    private const int PIXEL = 2;

    /** Elements that load code, frames or players. */
    private const string LOADERS = 'script[src], iframe[src], video[src], audio[src], embed[src], object[data], source[src], source[srcset]';

    /** The URL attributes held back, per tag (srcset first: restored first, an <img> then fetches only once); others: src. */
    private const array URL_ATTRIBUTES = ['link' => ['href'], 'object' => ['data'], 'img' => ['srcset', 'src'], 'source' => ['srcset', 'src']];

    /** Schemes a browser reads as `scheme:host` with any number of slashes or backslashes. */
    private const string SPECIAL_SCHEME = '#^(?:https?|wss?|ftp):#i';

    /** @var array<string, string> */
    private array $rules;

    private string $externalKey;

    /** @var Closure(string): HTMLDocument */
    private Closure $parse;

    /**
     * @param Settings $settings
     * @param string $siteHost the site's host name: it and its subdomains are the site's own
     * @param list<string> $ownFiles URLs that always load (the page's bundles, also from the Vite dev server)
     * @param (Closure(string): HTMLDocument)|null $parse the HTML parser (tests make it fail)
     */
    public function __construct(private array $settings, private string $siteHost, private array $ownFiles = [], ?Closure $parse = null)
    {
        $this->rules = GdprSettings::blockRules($settings);
        $this->externalKey = GdprSettings::externalKey($settings);
        $this->parse = $parse ?? static fn (string $html): HTMLDocument => HTMLDocument::createFromString($html, LIBXML_NOERROR);
    }

    /** The page with everything that needs consent held back; the same string when there was nothing to hold back. */
    public function block(string $html): string
    {
        if (!$this->settings['enabled'] || preg_match('/<(script|iframe|img|link|video|audio|embed|object|source)\b/i', $html) !== 1) {
            return $html;
        }
        try {
            return $this->transform($html);
        } catch (Throwable $error) {
            // The class only: a message could quote the page's URLs (paths, queries).
            error_log('[gdpr] the page blocker failed (' . $error::class . ')' . (($this->settings['block_fail_open'] ?? false) === true ? '; served unblocked (block_fail_open)' : '; other sites\' scripts and frames held back'));

            return ($this->settings['block_fail_open'] ?? false) === true ? $html : $this->neutralise($html);
        }
    }

    private function transform(string $html): string
    {
        $document = ($this->parse)($html);
        $changed = false;
        foreach ($document->querySelectorAll(self::LOADERS) as $element) {
            $changed = $this->hold($element) || $changed;
        }
        foreach ($document->querySelectorAll('img[src], img[srcset], link[href]') as $index => $element) {
            if ($index >= self::MAX_ELEMENTS) {
                error_log('[gdpr] a page has more than ' . self::MAX_ELEMENTS . ' images and links; the rest are not checked');
                break;
            }
            $changed = $this->hold($element) || $changed;
        }

        return $changed ? $document->saveHtml() : $html;
    }

    /** Holds one element back if it needs a key; true when it did. */
    private function hold(Element $element): bool
    {
        if ($element->hasAttribute('data-gdpr-consent')) {
            return false;
        }
        $tag = strtolower($element->localName);
        $attributes = array_values(array_filter(self::URL_ATTRIBUTES[$tag] ?? ['src'], $element->hasAttribute(...)));
        $urls = [];
        foreach ($attributes as $attribute) {
            $value = trim((string) $element->getAttribute($attribute));
            array_push($urls, ...($attribute === 'srcset' ? self::srcsetUrls($value) : [$value]));
        }
        $key = $this->keyFor($element, $tag, $urls);
        if ($key === '') {
            return false;
        }
        if ($tag === 'script') {
            $type = (string) $element->getAttribute('type');
            $element->removeAttribute('src');
            $element->setAttribute('type', 'text/plain');
            $element->setAttribute('data-gdpr-src', $urls[0]);
            $element->setAttribute('data-gdpr-consent', $key);
            if ($type !== '' && $type !== 'text/javascript') {
                $element->setAttribute('data-gdpr-type', $type);
            }

            return true;
        }
        foreach ($attributes as $attribute) {
            $element->setAttribute("data-gdpr-$attribute", trim((string) $element->getAttribute($attribute)));
            $element->removeAttribute($attribute);
        }
        $element->setAttribute('data-gdpr-consent', $key);

        return true;
    }

    /**
     * The key an element needs: a service's when one of its URLs matches one; the external key for another site's
     * loader (block_external) or tracking pixel; else ''.
     *
     * @param list<string> $urls
     */
    private function keyFor(Element $element, string $tag, array $urls): string
    {
        $urls = array_values(array_filter($urls, fn (string $url): bool => $url !== '' && !in_array($url, $this->ownFiles, true)));
        if ($tag === 'link' && preg_match('/(^|\s)(stylesheet|preconnect|preload|dns-prefetch)(\s|$)/i', (string) $element->getAttribute('rel')) !== 1) {
            return '';
        }
        foreach ($urls as $url) {
            foreach ($this->rules as $fragment => $key) {
                if (str_contains($url, (string) $fragment)) {
                    return $key;
                }
            }
        }
        if ($tag === 'link' || array_filter($urls, $this->isExternal(...)) === []) {
            return '';
        }
        if ($tag === 'img') {
            return $this->isPixel($element) ? $this->externalKey : '';
        }
        // A <picture>'s sources are images: only a service's URL holds them back.
        $inPicture = $tag === 'source' && strtolower((string) $element->parentElement?->localName) === 'picture';

        return !$inPicture && $this->settings['block_external'] ? $this->externalKey : '';
    }

    /** @return list<string> the candidate URLs of a srcset ("a.png 1x, b.png 2x") */
    private static function srcsetUrls(string $srcset): array
    {
        return array_values(array_filter(array_map(static fn (string $candidate): string => preg_match('/^\S+/', trim($candidate), $url) === 1 ? $url[0] : '', explode(',', $srcset))));
    }

    private function isExternal(string $url): bool
    {
        $host = self::hostOf($url);

        return $host !== '' && $host !== $this->siteHost && !str_ends_with($host, '.' . $this->siteHost);
    }

    /**
     * The host a browser loads $url from ('' for a relative or non-network URL), read as the WHATWG URL parser does
     * and not as parse_url: tab/CR/LF are removed, "\" is "/", a special scheme takes any number of slashes
     * ("https:\\evil.test", "https:/evil.test"), "//host" and "/\host" are other hosts, the host follows the last "@".
     */
    private static function hostOf(string $url): string
    {
        $url = str_replace(['\\', "\t", "\n", "\r"], ['/', '', '', ''], trim($url, "\x00..\x20"));
        if (preg_match(self::SPECIAL_SCHEME, $url, $scheme) === 1) {
            $rest = substr($url, strlen($scheme[0]));
        } elseif (str_starts_with($url, '//')) {
            $rest = $url;
        } else {
            return '';
        }
        $rest = ltrim($rest, '/');
        $authority = substr($rest, 0, strcspn($rest, '/?#'));
        $at = strrpos($authority, '@');
        $authority = $at === false ? $authority : substr($authority, $at + 1);
        $host = str_starts_with($authority, '[') ? (string) strstr($authority, ']', true) . ']' : explode(':', $authority, 2)[0];

        return rtrim(strtolower($host), '.');
    }

    /**
     * The fallback when the parser fails: every <script src> and <iframe src> of another site gets its src renamed
     * to data-gdpr-src (without a consent key it never loads), a script also type="text/plain" — inserted first,
     * since the first of two equal attributes wins in HTML.
     */
    private function neutralise(string $html): string
    {
        return (string) preg_replace_callback('/<(script|iframe)\b(?:[^>"\']|"[^"]*"|\'[^\']*\')*>/i', function (array $tag): string {
            $src = '/(?<=[\s"\'\/])src\s*=\s*(?|"([^"]*)"|\'([^\']*)\'|([^\s>]+))/i';
            if (preg_match($src, $tag[0], $url) !== 1 || !$this->isExternal(html_entity_decode($url[1], ENT_QUOTES | ENT_HTML5))) {
                return $tag[0];
            }
            $held = (string) preg_replace('/(?<=[\s"\'\/])src(?=\s*=)/i', 'data-gdpr-src', $tag[0], 1);

            return strtolower($tag[1]) === 'script' ? substr_replace($held, ' type="text/plain"', 7, 0) : $held;
        }, $html);
    }

    private function isPixel(Element $element): bool
    {
        $width = $element->getAttribute('width');
        $height = $element->getAttribute('height');

        return $width !== null && $height !== null && ctype_digit($width) && ctype_digit($height) && (int) $width <= self::PIXEL && (int) $height <= self::PIXEL;
    }
}
