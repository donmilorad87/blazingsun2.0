<?php

declare(strict_types=1);

namespace BlazingSun\Api\Account;

use BlazingSun\Api\Content\Definitions;
use BlazingSun\Api\Content\ValidationException;

/**
 * What an account says about itself in its settings, used by its CV (/cv/{username}/ and the PDF): name, job title,
 * where and how to reach it, its socials, and the CV's template and visibility. One JSON document per account
 * (Models\Profiles); every save goes through validate(), so what is stored is always this shape.
 *
 * @phpstan-type Social array{network: string, url: string}
 * @phpstan-type PageDesign array{header: string, label: string, logo: string, links: list<array{label: string, url: string}>, footer: string, footer_text: string, background: string, layout: string, image: string, tile: bool, languages: list<string>}
 * @phpstan-type ProfileData array{full_name: string, job_title: string, birth_date: string, city: string, country: string, phone: string, show_email: bool, socials: list<Social>, cv_page: PageDesign, cv_template: string, letter_template: string, cv_published: bool}
 */
final class Profile
{
    public const int MAX_SOCIALS = 12;

    /** network => its name; "website" and "other" take any https address. */
    public const array NETWORKS = [
        'linkedin' => 'LinkedIn', 'github' => 'GitHub', 'gitlab' => 'GitLab', 'x' => 'X', 'facebook' => 'Facebook',
        'instagram' => 'Instagram', 'pinterest' => 'Pinterest', 'youtube' => 'YouTube', 'tiktok' => 'TikTok',
        'threads' => 'Threads', 'mastodon' => 'Mastodon', 'bluesky' => 'Bluesky', 'stackoverflow' => 'Stack Overflow',
        'dribbble' => 'Dribbble', 'behance' => 'Behance', 'medium' => 'Medium', 'telegram' => 'Telegram',
        'whatsapp' => 'WhatsApp', 'website' => 'Website', 'other' => 'Other',
    ];

    public const int MAX_LINKS = 6;

    /** What a CV's page can choose for its header, footer and background; the first of each is the site's own. */
    public const array PAGE_CHOICES = [
        'header' => ['site' => 'Blazing Sun header', 'own' => 'My own header', 'off' => 'No header'],
        'footer' => ['site' => 'Blazing Sun footer', 'own' => 'My own footer'],
        'background' => ['site' => 'Blazing Sun sky', 'plain' => 'Plain (white, dark in the dark theme)', 'image' => 'My own image or pattern'],
        // The CV itself: the site's glass panels, or a sheet of paper laid out as one of the PDF templates.
        'layout' => ['site' => 'Blazing Sun', ...Definitions::CV_TEMPLATES],
    ];

    /** A full https address: it becomes a link on a public page and in the PDF. */
    private const string HTTPS = '~^https://[a-z0-9.-]+\.[a-z]{2,}(/[^\s<>"\']*)?$~i';

    /** Plain one-line texts: field => longest allowed. */
    private const array TEXTS = ['full_name' => 80, 'job_title' => 120, 'birth_date' => 40, 'city' => 80, 'country' => 80];

    /** @return ProfileData an account that has not filled in anything; its CV is not public */
    public static function empty(): array
    {
        return ['full_name' => '', 'job_title' => '', 'birth_date' => '', 'city' => '', 'country' => '', 'phone' => '', 'show_email' => false, 'socials' => [], 'cv_page' => self::emptyPage(), 'cv_template' => array_key_first(Definitions::CV_TEMPLATES), 'letter_template' => array_key_first(Definitions::CV_TEMPLATES), 'cv_published' => false];
    }

    /** @return PageDesign the site's own header, footer, sky and every language */
    public static function emptyPage(): array
    {
        return ['header' => 'site', 'label' => '', 'logo' => '', 'links' => [], 'footer' => 'site', 'footer_text' => '', 'background' => 'site', 'layout' => 'site', 'image' => '', 'tile' => true, 'languages' => []];
    }

    /**
     * What was stored, as a full profile: anything missing or of the wrong type is the empty value (a document
     * written before a field existed).
     *
     * @param array<mixed> $stored
     * @return ProfileData
     */
    public static function fromStored(array $stored): array
    {
        try {
            return self::validate([...self::empty(), ...array_intersect_key($stored, self::empty())]);
        } catch (ValidationException $error) {
            error_log('[profile] a stored profile is not valid, shown as empty: ' . $error->getMessage());

            return self::empty();
        }
    }

    /**
     * @param array<mixed> $input the whole profile, as the settings page sends it
     * @return ProfileData
     */
    public static function validate(array $input): array
    {
        $errors = [];
        $profile = self::empty();
        foreach (self::TEXTS as $field => $max) {
            $text = self::line($input[$field] ?? '');
            if ($text === null || mb_strlen($text) > $max) {
                $errors[$field] = "At most $max characters, on one line";
                continue;
            }
            $profile[$field] = $text;
        }
        $phone = self::line($input['phone'] ?? '') ?? '';
        if ($phone !== '' && preg_match('/^\+?[0-9][0-9 ()\/-]{4,24}$/', $phone) !== 1) {
            $errors['phone'] = 'A phone number: digits, spaces, ( ) - and a + in front';
        }
        $profile['phone'] = $phone;
        foreach (['show_email', 'cv_published'] as $flag) {
            if (!is_bool($input[$flag] ?? false)) {
                $errors[$flag] = 'Expected true or false';
                continue;
            }
            $profile[$flag] = $input[$flag] ?? false;
        }
        foreach (['cv_template', 'letter_template'] as $field) {
            $template = $input[$field] ?? $profile[$field];
            if (!is_string($template) || !isset(Definitions::CV_TEMPLATES[$template])) {
                $errors[$field] = 'Choose one of: ' . implode(', ', array_keys(Definitions::CV_TEMPLATES));
                continue;
            }
            $profile[$field] = $template;
        }
        $profile['socials'] = self::socials($input['socials'] ?? [], $errors);
        $profile['cv_page'] = self::page($input['cv_page'] ?? [], $errors);
        if ($errors !== []) {
            throw new ValidationException($errors);
        }

        return $profile;
    }

    /**
     * @param array<string, string> $errors
     * @return list<Social>
     */
    private static function socials(mixed $input, array &$errors): array
    {
        if (!is_array($input) || !array_is_list($input) || count($input) > self::MAX_SOCIALS) {
            $errors['socials'] = 'At most ' . self::MAX_SOCIALS . ' socials';

            return [];
        }
        $socials = [];
        foreach ($input as $index => $entry) {
            $network = is_array($entry) ? ($entry['network'] ?? null) : null;
            $url = is_array($entry) ? self::line($entry['url'] ?? null) : null;
            if (!is_string($network) || !isset(self::NETWORKS[$network])) {
                $errors["socials.$index.network"] = 'Unknown network';
                continue;
            }
            // https only: the address becomes a link on a public page and in the PDF.
            if ($url === null || mb_strlen($url) > 200 || preg_match(self::HTTPS, $url) !== 1) {
                $errors["socials.$index.url"] = 'The full address, starting with https://';
                continue;
            }
            $socials[] = ['network' => $network, 'url' => $url];
        }

        return $socials;
    }

    /**
     * The design of the CV's page. Anything left out is the site's own (a profile stored before a choice existed).
     *
     * @param array<string, string> $errors
     * @return PageDesign
     */
    private static function page(mixed $input, array &$errors): array
    {
        $page = self::emptyPage();
        if (!is_array($input)) {
            $errors['cv_page'] = 'Expected the design of the page';

            return $page;
        }
        foreach (self::PAGE_CHOICES as $field => $choices) {
            $choice = $input[$field] ?? $page[$field];
            if (!is_string($choice) || !isset($choices[$choice])) {
                $errors["cv_page.$field"] = 'Choose one of: ' . implode(', ', array_keys($choices));
                continue;
            }
            $page[$field] = $choice;
        }
        foreach (['label' => 60, 'footer_text' => 160] as $field => $max) {
            $text = self::line($input[$field] ?? '');
            if ($text === null || mb_strlen($text) > $max) {
                $errors["cv_page.$field"] = "At most $max characters, on one line";
                continue;
            }
            $page[$field] = $text;
        }
        // Pictures are named by the upload (CvImages): a random name, never a path.
        foreach (['logo', 'image'] as $field) {
            $name = $input[$field] ?? '';
            if (!is_string($name) || ($name !== '' && preg_match(Avatars::NAME, $name) !== 1)) {
                $errors["cv_page.$field"] = 'Upload the picture again';
                continue;
            }
            $page[$field] = $name;
        }
        if (!is_bool($input['tile'] ?? true)) {
            $errors['cv_page.tile'] = 'Expected true or false';
        } else {
            $page['tile'] = $input['tile'] ?? true;
        }
        $languages = $input['languages'] ?? [];
        if (!is_array($languages) || !array_is_list($languages) || count($languages) > 50 || array_filter($languages, static fn (mixed $iso2): bool => !is_string($iso2) || preg_match('/^[a-z]{2}$/', $iso2) !== 1) !== []) {
            $errors['cv_page.languages'] = 'Expected the languages of the site';
        } else {
            $page['languages'] = array_values(array_unique($languages));
        }
        $page['links'] = self::links($input['links'] ?? [], $errors);

        return $page;
    }

    /**
     * The links of the CV's own header: to a part of the CV ("#experience") or anywhere on the web (https).
     *
     * @param array<string, string> $errors
     * @return list<array{label: string, url: string}>
     */
    private static function links(mixed $input, array &$errors): array
    {
        if (!is_array($input) || !array_is_list($input) || count($input) > self::MAX_LINKS) {
            $errors['cv_page.links'] = 'At most ' . self::MAX_LINKS . ' links';

            return [];
        }
        $links = [];
        foreach ($input as $index => $entry) {
            $label = is_array($entry) ? self::line($entry['label'] ?? null) : null;
            $url = is_array($entry) ? self::line($entry['url'] ?? null) : null;
            if ($label === null || $label === '' || mb_strlen($label) > 40) {
                $errors["cv_page.links.$index.label"] = 'A name of at most 40 characters';
                continue;
            }
            if ($url === null || mb_strlen($url) > 200 || (preg_match(self::HTTPS, $url) !== 1 && preg_match('/^#[a-z][a-z0-9-]{0,40}$/', $url) !== 1)) {
                $errors["cv_page.links.$index.url"] = 'A full address starting with https://, or a part of your CV such as #experience';
                continue;
            }
            $links[] = ['label' => $label, 'url' => $url];
        }

        return $links;
    }

    /** A trimmed one-line text, or null when it is not text. */
    private static function line(mixed $value): ?string
    {
        if (!is_string($value)) {
            return null;
        }
        $text = trim((string) preg_replace('/[\x00-\x1F\x7F]/u', '', $value));

        return $text;
    }
}
