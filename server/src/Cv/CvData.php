<?php

declare(strict_types=1);

namespace BlazingSun\Api\Cv;

use BlazingSun\Api\Account\Avatars;
use BlazingSun\Api\Account\Profile;
use BlazingSun\Api\Account\UserStore;
use BlazingSun\Api\Content\Content;
use BlazingSun\Api\Content\Definitions;
use BlazingSun\Api\Content\RichText;

/**
 * An account's CV in one language as plain data: what the page /cv/{username}/ and every PDF template show. Built
 * from the account, its profile (settings) and its content (the CV editor). All texts are plain: the page escapes
 * them (Twig), the PDF draws them as text.
 *
 * @phpstan-import-type User from UserStore
 * @phpstan-import-type ProfileData from Profile
 * @phpstan-type Point array{text: string, sub: bool}
 * @phpstan-type Letter array{date: string, recipient: list<string>, subject: string, greeting: string, paragraphs: list<string>, closing: string}
 * @phpstan-type CvSection array{slug: string, anchor: string, title: string, description: string, items: list<array<string, mixed>>}
 * @phpstan-type Cv array{username: string, name: string, job_title: string, headline: string, summary: string, avatar: string|null, facts: list<string>, phone: string, email: string, socials: list<array{network: string, name: string, url: string, text: string}>, links: list<array{label: string, url: string}>, sections: list<CvSection>, template: string, published: bool, lang: string, page: array<string, mixed>, languages: list<array<string, mixed>>, letter?: Letter}
 */
final class CvData
{
    /** The sections in the order a CV lists them, with the fields of their items. */
    private const array ORDER = [
        'experience' => ['period', 'title', 'company', 'text', 'points'],
        'skills' => ['title', 'level', 'text'],
        'portfolio' => ['title', 'url', 'image'],
        'education' => ['period', 'title', 'school', 'text'],
        'cv' => ['title', 'text'],
        'projects' => ['category', 'name', 'text', 'role', 'tech', 'url', 'repo', 'image'],
        'stack' => ['title', 'text'],
    ];

    /**
     * @param User $user
     * @param ProfileData $profile
     * @return Cv
     */
    public static function build(array $user, array $profile, Content $content, string $lang): array
    {
        assert($content->language($lang) !== null, "unknown language $lang");
        $definitions = Definitions::cvSections();
        $sections = [];
        foreach (self::ORDER as $slug => $fields) {
            $items = [];
            foreach ($content->itemIds($slug, 'items') as $id) {
                $items[] = self::item($slug, $fields, $content, Content::itemScope($id), $lang);
            }
            if ($items === []) {
                continue;
            }
            $scope = Content::sectionScope($slug);
            $title = $content->text($scope, 'title', $lang);
            $sections[] = [
                'slug' => $slug,
                'anchor' => $definitions[$slug]['anchor'],
                'title' => $title !== '' ? $title : $definitions[$slug]['label'],
                'description' => $content->text($scope, 'description', $lang),
                'items' => $items,
            ];
        }

        return [
            'username' => $user['username'],
            'name' => $profile['full_name'] !== '' ? $profile['full_name'] : $user['username'],
            'job_title' => $profile['job_title'],
            'headline' => RichText::toPlain($content->text('section:hero', 'title', $lang)),
            'summary' => $content->text('section:about', 'quote', $lang),
            'avatar' => Avatars::url($user['avatar']),
            'facts' => array_values(array_filter([$profile['birth_date'], $profile['city'], $profile['country']], static fn (string $fact): bool => $fact !== '')),
            'phone' => $profile['phone'],
            'email' => $profile['show_email'] ? $user['email'] : '',
            'socials' => array_map(static fn (array $social): array => [
                'network' => $social['network'],
                'name' => Profile::NETWORKS[$social['network']],
                'url' => $social['url'],
                'text' => rtrim((string) preg_replace('~^https://(www\.)?~i', '', $social['url']), '/'),
            ], $profile['socials']),
            'links' => self::links($content, $lang),
            'sections' => $sections,
            'template' => $profile['cv_template'],
            'published' => $profile['cv_published'],
            'lang' => $lang,
            'page' => [
                ...$profile['cv_page'],
                'logo' => CvImages::url($profile['cv_page']['logo']),
                'image' => CvImages::url($profile['cv_page']['image']),
                'own' => self::ownPage($profile['cv_page']),
            ],
            'languages' => self::languages($content, $profile['cv_page']['languages']),
        ];
    }

    /**
     * Whether the page has a design of its own. Such a page is always loaded as a whole: the in-page navigation
     * only swaps the parts that differ between the site's pages, and its header, footer and sky are not among them.
     *
     * @param array{header: string, footer: string, background: string, ...} $page
     */
    public static function ownPage(array $page): bool
    {
        return $page['header'] !== 'site' || $page['footer'] !== 'site' || $page['background'] !== 'site';
    }

    /**
     * The languages the CV is offered in: the chosen ones (none chosen: all), and always the site's main language,
     * which every text falls back to.
     *
     * @param list<string> $chosen
     * @return list<array{iso2: string, iso3: string, name: string, flag_media_id: int|null, is_main: bool}>
     */
    public static function languages(Content $content, array $chosen): array
    {
        return array_values(array_filter($content->languages, static fn (array $language): bool => $chosen === [] || $language['is_main'] || in_array($language['iso2'], $chosen, true)));
    }

    /**
     * The account's cover letter in one language (its "letter" section): the lines of who it is to, and its
     * paragraphs (an empty line between two).
     *
     * @return Letter
     */
    public static function letter(Content $content, string $lang): array
    {
        $text = static fn (string $field): string => trim($content->text('section:letter', $field, $lang));
        $lines = static fn (string $value): array => array_values(array_filter(array_map(trim(...), explode("\n", $value)), static fn (string $line): bool => $line !== ''));

        return [
            'date' => $text('date'),
            'recipient' => $lines($text('recipient')),
            'subject' => $text('subject'),
            'greeting' => $text('greeting'),
            'paragraphs' => array_values(array_filter(array_map(static fn (string $paragraph): string => implode(' ', $lines($paragraph)), preg_split('/\R\s*\R/', $text('body')) ?: []), static fn (string $paragraph): bool => $paragraph !== '')),
            'closing' => $text('closing'),
        ];
    }

    /**
     * Lines of a "points" text: one point per line; a line that starts with "-" belongs under the point above it.
     *
     * @return list<Point>
     */
    public static function points(string $text): array
    {
        $points = [];
        foreach (array_slice(preg_split('/\R/u', $text) ?: [], 0, 200) as $line) {
            $line = trim($line);
            $sub = str_starts_with($line, '-');
            $line = trim(ltrim($line, '-•*'));
            if ($line !== '') {
                $points[] = ['text' => $line, 'sub' => $sub && $points !== []];
            }
        }

        return $points;
    }

    /**
     * @param list<string> $fields
     * @return array<string, mixed>
     */
    private static function item(string $slug, array $fields, Content $content, string $scope, string $lang): array
    {
        $item = [];
        $texts = [];
        foreach ($fields as $field) {
            // A translated field has its text under a language, any other under ''.
            $text = $content->text($scope, $field, $lang);
            $texts[$field] = $text !== '' ? $text : $content->value($scope, $field);
            $item[$field] = $texts[$field];
        }
        if ($slug === 'experience') {
            $item['points'] = self::points($texts['points']);
        }
        if ($slug === 'skills') {
            $item['level'] = max(0, min(10, (int) $texts['level']));
            $item['points'] = self::points($texts['text']);
        }
        if ($slug === 'portfolio' || $slug === 'projects') {
            // A portfolio's image or a project's logo. The page draws the image by its scope (PageView::image); the PDF needs a PNG file of it.
            $media = $content->image($scope, 'image');
            $widths = is_array($media['variants']['fallbackWidths'] ?? null) ? array_filter($media['variants']['fallbackWidths'], is_int(...)) : [];
            $item['scope'] = $scope;
            $item['image'] = $media !== null;
            $item['image_file'] = $media !== null && $media['kind'] === 'raster' && ($media['variants']['fallback'] ?? '') === 'png' && $widths !== [] ? $media['path'] . '-' . max($widths) . '.png' : '';
        }
        if ($slug === 'stack') {
            $item['text'] = RichText::toPlain($texts['text']);
        }

        return $item;
    }

    /**
     * The contact links of the editor's Contact section (besides the phone, e-mail and socials of the settings).
     *
     * @return list<array{label: string, url: string}>
     */
    private static function links(Content $content, string $lang): array
    {
        $links = [];
        foreach ($content->itemIds('contact', 'items') as $id) {
            $scope = Content::itemScope($id);
            $value = $content->value($scope, 'value');
            $label = $content->text($scope, 'label', $lang);
            $url = match ($content->value($scope, 'type')) {
                'phone' => 'tel:' . preg_replace('/[^0-9+]/', '', $value),
                'email' => 'mailto:' . $value,
                default => $value,
            };
            // The value is free text: only a web, phone or mail address becomes a link ("javascript:" never does).
            if (preg_match('~^(https://|tel:\+?[0-9]|mailto:[^\s@]+@[^\s@]+$)~i', $url) !== 1) {
                continue;
            }
            $links[] = ['label' => $label !== '' ? $label : $value, 'url' => $url];
        }

        return $links;
    }
}
