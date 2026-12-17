<?php

declare(strict_types=1);

namespace BlazingSun\Api\Content;

use BlazingSun\Api\Gdpr\GdprPage;

/**
 * What can be edited: the fixed page sections with their fields and item groups, plus header, footer and UI labels.
 * One source of truth: the API validates against it and the admin portal builds its forms from it.
 *
 * Field types:
 *   text  — translated plain text           rich  — translated text, only <em> and <b> allowed
 *   plain — one value for every language    url   — link: https://…, http://…, mailto:…, tel:… or #anchor
 *   select — one of `options`               image — id of an uploaded media file
 *   long  — translated long text in blocks (headings, paragraphs, lists), see LongText
 *
 * @phpstan-type Field array{name: string, label: string, type: string, required: bool, options?: list<string>}
 * @phpstan-type Group array{label: string, max: int, fields: list<Field>}
 * @phpstan-type Section array{label: string, anchor: string, nav: bool, fields: list<Field>, groups: array<string, Group>}
 */
final class Definitions
{
    /** Upper bound for items in one group (bounded loops, bounded page size). */
    public const int MAX_ITEMS = 30;

    public const int MAX_LANGUAGES = 20;

    /** A CV lists more skills and projects than a home page shows cards. */
    public const int MAX_CV_SKILLS = 60;

    public const int MAX_CV_PROJECTS = 60;

    public const array SETTING_SCOPES = ['header', 'footer', 'labels', 'legal', 'gdpr'];

    /**
     * The sections of the home page the admin edits, in page order: the banner's title and the contact box. The rest
     * of the home page (the products and the games) is not content: it is the site's own pages.
     *
     * @return array<string, Section> slug => section
     */
    public static function sections(): array
    {
        return [
            'hero' => self::section('Home banner', '', false, [self::field('title', 'Title', 'rich', true)], []),
            'contact' => self::shared()['contact'],
        ];
    }

    /**
     * Sections whose item groups a CV has too (cvSections): the contact box of the home page, and what the home page
     * showed while it was a CV itself.
     *
     * @return array<string, Section>
     */
    private static function shared(): array
    {
        return [
            'stack' => self::section('Capabilities', 'stack', true, self::head(), [
                'items' => self::group('Capabilities', [
                    self::field('title', 'Title', 'text', true),
                    self::field('text', 'Text', 'rich', true),
                ]),
            ]),
            'experience' => self::section('Experience', 'experience', true, self::head(), [
                'items' => self::group('Jobs', [
                    self::field('period', 'Period (e.g. 2020 — 2023)', 'text', true),
                    self::field('title', 'Role', 'text', true),
                    self::field('company', 'Company', 'plain', true),
                    self::field('text', 'Description', 'text'),
                ]),
            ]),
            'projects' => self::section('Selected work', 'projects', true, self::head(), [
                'items' => self::group('Projects', [
                    self::field('category', 'Category', 'text'),
                    self::field('name', 'Name', 'text', true),
                    self::field('text', 'Description', 'text'),
                    self::field('tech', 'Technologies (e.g. PHP · SQL)', 'plain'),
                    self::field('url', 'Link (optional)', 'url'),
                ]),
            ]),
            'cv' => self::section('Expanded CV', 'cv-highlights', true, self::head(), [
                'items' => self::group('Cards', [
                    self::field('title', 'Title', 'text', true),
                    self::field('text', 'Text', 'text', true),
                ]),
            ]),
            'contact' => self::section('Contact', 'contact', true, self::head(), [
                'items' => self::group('Contact links', [
                    self::field('type', 'Type', 'select', true, ['phone', 'email', 'link']),
                    self::field('value', 'Phone, e-mail or URL', 'plain', true),
                    self::field('label', 'Shown text (empty: the value)', 'text'),
                    self::field('icon', 'Icon (a character, e.g. ☎)', 'plain'),
                ], 10),
            ]),
        ];
    }

    /** The looks a CV can be downloaded in (PDF); the first one is the default. */
    public const array CV_TEMPLATES = ['classic' => 'Classic (two columns)', 'modern' => 'Modern (one column)', 'sidebar' => 'Sidebar', 'compact' => 'Compact', 'banner' => 'Banner', 'aside' => 'Light sidebar', 'elegant' => 'Elegant (serif)', 'split' => 'Split (skills first)'];

    /**
     * The sections of an account's CV (/cv/{username}/), in the order its editor lists them: the home page's item
     * groups with what only a CV has (bullet points of a job, skills with a level, a portfolio of linked
     * images, education, a project's role and repository) and without the home page's own framing: no numbered "before title", menu label, banner buttons
     * or company block, and a section's title is optional (empty: the section's name).
     *
     * @return array<string, Section>
     */
    public static function cvSections(): array
    {
        $head = [self::field('title', 'Title (empty: the name of the section)', 'text'), self::field('description', 'Description', 'text')];
        $home = self::shared();
        $jobs = $home['experience']['groups']['items'];
        $projects = $home['projects']['groups']['items'];

        return [
            'experience' => self::section('Work experience', 'experience', true, $head, [
                'items' => self::group($jobs['label'], [...$jobs['fields'], self::field('points', 'Bullet points (one per line)', 'text')]),
            ]),
            'skills' => self::section('Skills', 'skills', true, $head, [
                'items' => self::group('Skills', [
                    self::field('title', 'Skill or group (e.g. JavaScript)', 'text', true),
                    self::field('level', 'Level (1 to 10; 0: no bar)', 'select', true, ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10']),
                    self::field('text', 'Points (one per line; start a line with - for a point under the one above)', 'text'),
                ], self::MAX_CV_SKILLS),
            ]),
            'portfolio' => self::section('Portfolio', 'portfolio', true, $head, [
                'items' => self::group('Links', [
                    self::field('title', 'Title', 'text', true),
                    self::field('url', 'Link (https://…)', 'url'),
                    self::field('image', 'Image', 'image'),
                ], 12),
            ]),
            'education' => self::section('Education', 'education', true, $head, [
                'items' => self::group('Schools', [
                    self::field('period', 'Period (e.g. 2012 - 2015)', 'text', true),
                    self::field('title', 'Degree or course', 'text', true),
                    self::field('school', 'School', 'text', true),
                    self::field('text', 'Description', 'text'),
                ]),
            ]),
            'projects' => self::section('Projects', 'projects', true, $head, [
                'items' => self::group($projects['label'], [...$projects['fields'], self::field('role', 'Your role', 'text'), self::field('repo', 'Repository (optional)', 'url'), self::field('image', 'Logo (optional)', 'image')], self::MAX_CV_PROJECTS),
            ]),
            'cv' => self::section('More about you', 'more', true, [], ['items' => $home['cv']['groups']['items']]),
            'stack' => self::section('Capabilities', 'stack', true, $head, ['items' => $home['stack']['groups']['items']]),
            'about' => self::section('Summary', 'about', true, [self::field('quote', 'A few sentences about you, under your name', 'text')], []),
            'hero' => self::section('Headline', '', false, [self::field('title', 'One line under your job title', 'rich')], []),
            'contact' => self::section('More contact links', 'contact', true, [], ['items' => $home['contact']['groups']['items']]),
            // Not on the CV's page: a letter to one employer, as a PDF for its owner only, in the CV's templates.
            'letter' => self::section('Cover letter', '', false, [
                self::field('date', 'Date (e.g. 15 December 2026)', 'text'),
                self::field('recipient', 'To: name, company, address (one per line)', 'text'),
                self::field('subject', 'Subject (e.g. Application for Senior Web Engineer)', 'text'),
                self::field('greeting', 'Greeting (e.g. Dear Ms Smith,)', 'text'),
                self::field('body', 'Letter (an empty line between paragraphs)', 'text'),
                self::field('closing', 'Closing (e.g. Kind regards,)', 'text'),
            ], []),
        ];
    }

    /** @return array<string, list<Field>> scope => fields, for header, footer and labels */
    public static function settings(): array
    {
        return [
            'header' => [
                self::field('name_dark', 'Site name (dark theme)', 'text', true),
                self::field('name_light', 'Site name (light theme)', 'text', true),
                self::field('logo_dark', 'Logo (dark theme)', 'image', true),
                self::field('logo_light', 'Logo (light theme)', 'image', true),
                self::field('icon_dark', 'Icon (dark theme): theme switch and hero banner', 'image', true),
                self::field('icon_light', 'Icon (light theme): theme switch and hero banner', 'image', true),
            ],
            'footer' => [
                // All optional: an empty footer is "© 2015 - {year} {the site's name}" on one line.
                self::field('name', 'Name (empty: the site\'s name)', 'plain'),
                self::field('company', 'Company (after the name)', 'plain'),
                self::field('position', 'Second line: position', 'text'),
                self::field('country', 'Second line: country', 'text'),
            ],
            // The pages /terms/ and /privacy/, linked from the footer.
            'legal' => [
                self::field('terms_title', 'Terms and Conditions: title', 'text', true),
                self::field('terms_text', 'Terms and Conditions: text', 'long', true),
                self::field('privacy_title', 'Privacy Policy: title', 'text', true),
                self::field('privacy_text', 'Privacy Policy: text', 'long', true),
            ],
            'labels' => [
                self::field('meta_title', 'Page title (browser tab, search results)', 'text', true),
                self::field('meta_description', 'Meta description', 'text', true),
                self::field('nav_label', 'Main menu (screen readers)', 'text', true),
                self::field('theme_toggle', 'Theme switch button (screen readers)', 'text', true),
                self::field('back_to_top', 'Back-to-top button (screen readers)', 'text', true),
                self::field('cv_download_pdf', 'CV page: Download PDF button', 'text'),
            ],
            // The cookie banner, its dialog and the cookie declaration (GDPR): empty is the English text of GdprPage.
            'gdpr' => array_map(static fn (string $name, array $text): array => self::field($name, $text[0], 'text'), array_keys(GdprPage::TEXTS), GdprPage::TEXTS),
        ];
    }

    public static function isTranslated(string $type): bool
    {
        return $type === 'text' || $type === 'rich' || $type === 'long';
    }

    /**
     * Everything the admin portal needs to build its forms.
     *
     * @return array<string, mixed>
     */
    public static function toArray(): array
    {
        return ['sections' => self::sections(), 'settings' => self::settings()];
    }

    /** @return list<Field> the fields every section except the home banner has */
    private static function head(): array
    {
        return [
            self::field('before_title', 'Before title (the number is added automatically)', 'text', true),
            self::field('title', 'Title', 'text', true),
            self::field('description', 'Description', 'text'),
            self::field('nav_label', 'Main menu label', 'text', true),
        ];
    }

    /**
     * @param list<Field> $fields
     * @return Group
     */
    private static function group(string $label, array $fields, int $max = self::MAX_ITEMS): array
    {
        return ['label' => $label, 'max' => $max, 'fields' => $fields];
    }

    /**
     * @param list<Field> $fields
     * @param array<string, Group> $groups
     * @return Section
     */
    private static function section(string $label, string $anchor, bool $nav, array $fields, array $groups): array
    {
        return ['label' => $label, 'anchor' => $anchor, 'nav' => $nav, 'fields' => $fields, 'groups' => $groups];
    }

    /**
     * @param list<string> $options
     * @return Field
     */
    private static function field(string $name, string $label, string $type, bool $required = false, array $options = []): array
    {
        $field = ['name' => $name, 'label' => $label, 'type' => $type, 'required' => $required];

        return $options === [] ? $field : [...$field, 'options' => $options];
    }
}
