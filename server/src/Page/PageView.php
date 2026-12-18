<?php

declare(strict_types=1);

namespace BlazingSun\Api\Page;

use BlazingSun\Api\Content\Content;
use BlazingSun\Api\Content\Definitions;
use BlazingSun\Api\Content\LongText;
use BlazingSun\Api\Content\RichText;
use BlazingSun\Api\Content\Validator;
use Twig\Markup;

/**
 * Everything templates/page.html.twig needs for one language. Its methods return finished HTML (Twig\Markup,
 * which the template prints as it is; any plain string the template prints is escaped by Twig):
 * plain text is escaped, rich text keeps only <em>/<b> (RichText), URLs were validated on save and are escaped too.
 *
 * @phpstan-import-type Language from Content
 */
final readonly class PageView
{
    public string $schemaJson;

    public function __construct(
        public Content $content,
        public string $lang,
        public Assets $assets,
        public string $siteUrl,
        public int $year,
        /** null: the home page; "chat", "video-chat", "bingo", "terms" or "privacy": that page (same header and footer). */
        public ?string $product = null,
        /** The logged-in account's username (rendered into the header), or null for the cached page every visitor gets. */
        public ?string $account = null,
        /** @var array<string, mixed>|null an account's CV (CvData), on its page /cv/{username}/ */
        public ?array $cv = null,
        /** @var list<array<string, mixed>> Remote Control's releases (GithubReleases), on its page */
        public array $releases = [],
    ) {
        assert($content->language($lang) !== null, "unknown language $lang");
        assert($siteUrl !== '' && !str_ends_with($siteUrl, '/'), 'site URL without trailing slash');
        $languages = array_column($content->languages, 'iso2');
        $this->schemaJson = SchemaGraph::toScript(SchemaGraph::build(
            $this->path($lang),
            $lang,
            $languages,
            RichText::toPlain((string) $this->text('labels', 'meta_title')),
            RichText::toPlain((string) $this->text('labels', 'meta_description')),
        ));
    }

    /** URL path of a language's page: the main language lives at /, the others at /{iso2}/. */
    public function path(string $iso2): string
    {
        return $iso2 === $this->content->mainLanguage() ? '/' : "/$iso2/";
    }

    /** URL path of the page being rendered (home or product page) in a language. */
    public function pagePath(string $iso2, ?string $product): string
    {
        return $this->path($iso2) . ($product === null ? '' : "$product/");
    }

    public function url(string $iso2): string
    {
        return $this->siteUrl . $this->path($iso2);
    }

    /** Translated text, escaped. */
    public function text(string $scope, string $field): Markup
    {
        return self::markup(self::escape($this->content->text($scope, $field, $this->lang)));
    }

    /** Translated text that may contain <em>/<b>. */
    public function rich(string $scope, string $field): Markup
    {
        return self::markup(RichText::toHtml($this->content->text($scope, $field, $this->lang)));
    }

    /** Translated long text (headings, paragraphs, lists) as HTML. */
    public function long(string $scope, string $field): Markup
    {
        return self::markup(LongText::toHtml($this->content->text($scope, $field, $this->lang)));
    }

    /** Untranslated value, escaped. */
    public function value(string $scope, string $field): Markup
    {
        return self::markup(self::escape($this->content->value($scope, $field)));
    }

    /** @return list<string> item scopes of a section group, in order */
    public function items(string $section, string $group = 'items'): array
    {
        return array_map(Content::itemScope(...), $this->content->itemIds($section, $group));
    }

    /** The sun on its arc as a section's progress mark (a CV's sections use it too): rising at step 0, setting at the last of $steps. */
    public static function sun(int $step, int $steps): Markup
    {
        assert($step >= 0 && $steps >= 1 && $step < $steps, "step $step of $steps");
        $angle = M_PI * (0.95 - 0.9 * $step / max(1, $steps - 1));
        $sun = sprintf(
            '<svg class="eyebrow__sun" viewBox="0 0 40 18" aria-hidden="true" focusable="false"><path d="M2 17a18 16 0 0 1 36 0"/><line x1="0" y1="17" x2="40" y2="17"/><circle cx="%.1f" cy="%.1f" r="3"/></svg>',
            20 + 18 * cos($angle),
            17 - 16 * sin($angle),
        );

        return self::markup($sun);
    }

    /** @return Language */
    public function currentLanguage(): array
    {
        return $this->content->language($this->lang) ?? $this->content->languages[0];
    }

    /** @param array<string, string> $attributes */
    public function image(string $scope, string $field, string $sizes, array $attributes): Markup
    {
        return self::markup(Picture::html($this->content->image($scope, $field), $sizes, $attributes));
    }

    /** The big sun/moon of a theme. It keeps the image's own aspect ratio (426 × 426 when unknown, e.g. an SVG without width/height). */
    public function orb(string $field): Markup
    {
        $media = $this->content->image('header', $field);

        return $this->image('header', $field, '(max-width: 700px) min(330px, 72vw), min(500px, 40vw)', [
            'loading' => 'lazy',
            'class' => 'theme-orb__image',
            'alt' => '',
            'width' => (string) (($media['width'] ?? 0) ?: 426),
            'height' => (string) (($media['height'] ?? 0) ?: 426),
        ]);
    }

    /**
     * @param Language $language
     * @param array<string, string> $attributes
     */
    public function flag(array $language, array $attributes): Markup
    {
        $media = $language['flag_media_id'] === null ? null : $this->content->mediaById($language['flag_media_id']);

        return self::markup(Picture::html($media, '24px', ['class' => 'flag', 'alt' => '', ...$attributes]));
    }

    /** Link attributes and text of a contact item (phone, e-mail or link). */
    public function contactLink(string $scope): Markup
    {
        $type = $this->content->value($scope, 'type');
        $value = $this->content->value($scope, 'value');
        $label = $this->content->text($scope, 'label', $this->lang);
        $icon = $this->content->value($scope, 'icon');
        $shown = $label !== '' ? $label : $value;

        [$href, $external] = match ($type) {
            'phone' => ['tel:' . preg_replace('/[^0-9+]/', '', $value), false],
            'email' => ['mailto:' . $value, false],
            // Admin input, but a "javascript:" value would still run on click.
            default => [Validator::isUrl($value) ? $value : '#', true],
        };
        // A phone number never wraps in the middle.
        $text = self::escape($type === 'phone' ? str_replace(' ', "\u{00A0}", $shown) : $shown);
        $prefix = $icon === '' ? '' : self::escape($icon) . ($type === 'phone' ? '&nbsp;' : ' ');

        return self::markup(sprintf('<a class="contact__link" href="%s"%s>%s%s</a>', self::escape($href), $external ? ' target="_blank" rel="noopener"' : '', $prefix, $text));
    }

    /** Extra attributes for a link that leaves the page. */
    public function linkTarget(string $href): Markup
    {
        return self::markup(str_starts_with($href, 'http') ? ' target="_blank" rel="noopener"' : '');
    }

    /** The JSON-LD schema graph, already safe inside a script element. */
    public function schema(): Markup
    {
        return self::markup($this->schemaJson);
    }

    private static function markup(string $html): Markup
    {
        return new Markup($html, 'UTF-8');
    }

    public static function escape(string $value): string
    {
        return htmlspecialchars($value, ENT_QUOTES | ENT_SUBSTITUTE | ENT_HTML5, 'UTF-8');
    }
}
