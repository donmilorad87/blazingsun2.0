<?php

declare(strict_types=1);

namespace BlazingSun\Api\Gdpr;

use BlazingSun\Api\Content\ValidationException;

/**
 * The GDPR module's settings (one JSON document, Models\GdprSettingsStore) and the rules that follow from them:
 * categories and services, which keys a visitor can consent to, when a category counts as allowed (§3.3), what the
 * page blocker holds back (§3.7). Pure functions: no database, no clock.
 *
 * A consent "key" is a service key or a category key. A category with services is allowed only when every one of
 * its services is; a category without services is allowed by its own key. Necessary is always allowed.
 *
 * @phpstan-type Category array{key: string, label: string, description: string}
 * @phpstan-type Service array{key: string, name: string, category: string, provider: string, purpose: string, duration: string, cookies: string, block: string, script: string}
 * @phpstan-type Settings array<string, mixed>
 */
final class GdprSettings
{
    public const int MAX_CATEGORIES = 20;

    public const int MAX_SERVICES = 50;

    public const int MAX_SCRIPT_BYTES = 20_000;

    public const int MAX_COOKIE_DAYS = 395;

    public const int MAX_NOTIFY_EMAILS = 5;

    public const array MODES = ['optin', 'optout'];

    public const array POSITIONS = ['bottom', 'center', 'corner'];

    public const array ACTIONS = ['accept_all', 'reject_all', 'save', 'withdraw', 'gpc'];

    public const array DEFAULT_CATEGORIES = ['necessary', 'preferences', 'statistics', 'marketing', 'third_party'];

    /** A consent key: it goes into the cookie, joined by "." (so no dots in it). */
    public const string KEY_PATTERN = '/^[a-z0-9_]{1,32}$/';

    /** The site's own cookies and storage, always listed first; their texts are labels (scope "gdpr"). */
    public const array BUILT_IN = [
        ['key' => 'gdpr_consent', 'category' => 'necessary', 'cookies' => 'gdpr_consent', 'duration' => 'cookie_days'],
        ['key' => 'session', 'category' => 'necessary', 'cookies' => 'blazing_*', 'duration' => 'session'],
        ['key' => 'theme', 'category' => 'preferences', 'cookies' => 'blazing-theme', 'duration' => 'until removed'],
        ['key' => 'language', 'category' => 'preferences', 'cookies' => '', 'duration' => ''],
    ];

    private const array SECTIONS = ['banner', 'compliance', 'contacts', 'retention'];

    /** @return Settings */
    public static function defaults(): array
    {
        return [
            'enabled' => true,
            'mode' => 'optin',
            'position' => 'bottom',
            'cookie_days' => 180,
            'respect_gpc' => true,
            'consent_mode' => true,
            'block_external' => true,
            'block_fail_open' => false,
            'consent_version' => 1,
            'minimum_age' => 16,
            'categories' => array_map(static fn (string $key): array => ['key' => $key, 'label' => '', 'description' => ''], self::DEFAULT_CATEGORIES),
            'services' => [],
            'controller' => ['name' => '', 'address' => '', 'email' => '', 'phone' => ''],
            'dpo' => ['name' => '', 'email' => '', 'phone' => ''],
            'authority' => ['name' => '', 'url' => ''],
            'notify_emails' => [],
            'consent_months' => 24,
            'closed_request_months' => 36,
            'inactive_account_months' => null,
            'inactive_warning_days' => 30,
        ];
    }

    /**
     * What was stored, completed with the defaults (a document written before a setting existed). Values of the
     * wrong type fall back to the default; it never throws.
     *
     * @param array<mixed> $stored
     * @return Settings
     */
    public static function normalize(array $stored): array
    {
        $defaults = self::defaults();
        $settings = $defaults;
        foreach ($defaults as $name => $default) {
            $value = $stored[$name] ?? null;
            if ($value !== null && (gettype($value) === gettype($default) || ($name === 'inactive_account_months' && is_int($value)))) {
                $settings[$name] = is_array($default) && !array_is_list($default) && is_array($value) ? [...$default, ...array_intersect_key(array_map(strval(...), array_filter($value, is_scalar(...))), $default)] : $value;
            }
        }
        $settings['categories'] = self::cleanCategories(is_array($settings['categories']) ? $settings['categories'] : []);
        $settings['services'] = self::cleanServices(is_array($settings['services']) ? $settings['services'] : [], array_column($settings['categories'], 'key'));
        $settings['notify_emails'] = array_values(array_filter(is_array($settings['notify_emails']) ? $settings['notify_emails'] : [], is_string(...)));
        $settings['cookie_days'] = min(self::MAX_COOKIE_DAYS, max(1, (int) $settings['cookie_days']));
        $settings['consent_version'] = max(1, (int) $settings['consent_version']);
        $settings['mode'] = in_array($settings['mode'], self::MODES, true) ? $settings['mode'] : 'optin';
        $settings['position'] = in_array($settings['position'], self::POSITIONS, true) ? $settings['position'] : 'bottom';

        return $settings;
    }

    /**
     * One admin screen's changes, validated. The consent version goes up when the categories or services change,
     * or when the admin asks every visitor again (compliance: reconsent).
     *
     * @param Settings $current
     * @param array<mixed> $input
     * @param bool $allowScripts false: service scripts stay as they were stored
     * @return Settings
     * @throws ValidationException listing every invalid field
     */
    public static function update(array $current, string $section, array $input, bool $allowScripts): array
    {
        $errors = [];
        $next = match ($section) {
            'banner' => self::updateBanner($current, $input, $allowScripts, $errors),
            'compliance' => self::updateCompliance($current, $input, $errors),
            'contacts' => self::updateContacts($current, $input, $errors),
            'retention' => self::updateRetention($current, $input, $errors),
            default => throw ValidationException::single('section', 'Unknown settings: one of ' . implode(', ', self::SECTIONS)),
        };
        // The consent log proves every cookie still in a browser (Art. 7(1)): it must outlive the cookie.
        if ($errors === [] && in_array($section, ['compliance', 'retention'], true) && (int) $next['consent_months'] * 30 < (int) $next['cookie_days']) {
            $field = $section === 'compliance' ? 'cookie_days' : 'consent_months';
            $errors[$field] = 'Consent records must be kept at least as long as the cookie: ' . $next['consent_months'] . ' months of records cover at most ' . ((int) $next['consent_months'] * 30) . ' days of cookie';
        }
        if ($errors !== []) {
            throw new ValidationException($errors);
        }

        return $next;
    }

    /**
     * @return list<Category> necessary first
     * @param Settings $settings
     */
    public static function categories(array $settings): array
    {
        /** @var list<Category> $categories */
        $categories = $settings['categories'];

        return $categories;
    }

    /**
     * The built-in services followed by the admin's. A built-in's name and purpose are labels (empty here).
     *
     * @param Settings $settings
     * @return list<Service>
     */
    public static function services(array $settings): array
    {
        $keys = array_column(self::categories($settings), 'key');
        $services = [];
        foreach (self::BUILT_IN as $builtIn) {
            if (in_array($builtIn['category'], $keys, true)) {
                $services[] = ['key' => $builtIn['key'], 'name' => '', 'category' => $builtIn['category'], 'provider' => '', 'purpose' => '', 'duration' => $builtIn['duration'], 'cookies' => $builtIn['cookies'], 'block' => '', 'script' => ''];
            }
        }
        /** @var list<Service> $own */
        $own = $settings['services'];

        return [...$services, ...$own];
    }

    /**
     * category key => its service keys
     *
     * @param Settings $settings
     * @return array<string, list<string>>
     */
    public static function categoryServices(array $settings): array
    {
        $map = array_fill_keys(array_column(self::categories($settings), 'key'), []);
        foreach (self::services($settings) as $service) {
            $map[$service['category']][] = $service['key'];
        }

        return $map;
    }

    /**
     * Every key a visitor can allow: the optional categories and the services in them.
     *
     * @param Settings $settings
     * @return list<string>
     */
    public static function consentKeys(array $settings): array
    {
        $keys = [];
        foreach (self::categoryServices($settings) as $category => $services) {
            if ($category !== 'necessary') {
                array_push($keys, $category, ...$services);
            }
        }

        return $keys;
    }

    /**
     * The categories fully allowed by a set of keys (§3.3).
     *
     * @param Settings $settings
     * @param list<string> $keys
     * @return list<string>
     */
    public static function allowedCategories(array $settings, array $keys): array
    {
        $allowed = [];
        foreach (self::categoryServices($settings) as $category => $services) {
            $whole = $services === [] ? in_array($category, $keys, true) : array_diff($services, $keys) === [];
            if ($category !== 'necessary' && $whole) {
                $allowed[] = $category;
            }
        }

        return $allowed;
    }

    /**
     * @param Settings $settings
     * @param list<string> $keys what the visitor allowed
     */
    public static function isAllowed(array $settings, array $keys, string $key): bool
    {
        $map = self::categoryServices($settings);
        if ($key === 'necessary' || in_array($key, $map['necessary'] ?? [], true)) {
            return true;
        }

        return isset($map[$key]) ? in_array($key, self::allowedCategories($settings, $keys), true) : in_array($key, $keys, true);
    }

    /**
     * URL fragment => the service key it needs ('' for a necessary service: always loads).
     *
     * @param Settings $settings
     * @return array<string, string>
     */
    public static function blockRules(array $settings): array
    {
        $rules = [];
        foreach (self::services($settings) as $service) {
            foreach (array_filter(explode(',', $service['block'])) as $fragment) {
                $rules[$fragment] = $service['category'] === 'necessary' ? '' : $service['key'];
            }
        }

        return $rules;
    }

    /**
     * The key other domains' scripts and frames need when no service claims them: third_party, else the last
     * optional category.
     *
     * @param Settings $settings
     */
    public static function externalKey(array $settings): string
    {
        $keys = array_values(array_diff(array_column(self::categories($settings), 'key'), ['necessary']));

        return in_array('third_party', $keys, true) ? 'third_party' : (string) end($keys);
    }

    /**
     * @param Settings $current
     * @param array<mixed> $input
     * @param array<string, string> $errors
     * @return Settings
     */
    private static function updateBanner(array $current, array $input, bool $allowScripts, array &$errors): array
    {
        $position = $input['position'] ?? '';
        if (!in_array($position, self::POSITIONS, true)) {
            $errors['position'] = 'Choose bottom, center or corner';
        }
        $rows = is_array($input['categories'] ?? null) ? array_values($input['categories']) : [];
        if (count($rows) > self::MAX_CATEGORIES) {
            $errors['categories'] = 'At most ' . self::MAX_CATEGORIES . ' categories';
        }
        $categories = [['key' => 'necessary', 'label' => '', 'description' => '']];
        foreach (array_slice($rows, 0, self::MAX_CATEGORIES) as $index => $row) {
            $row = is_array($row) ? $row : [];
            $key = self::text($row['key'] ?? '', 32);
            if ($key === 'necessary') {
                $categories[0] = ['key' => 'necessary', 'label' => self::text($row['label'] ?? '', 80), 'description' => self::text($row['description'] ?? '', 500)];
                continue;
            }
            $category = ['key' => $key, 'label' => self::text($row['label'] ?? '', 80), 'description' => self::text($row['description'] ?? '', 500)];
            if (preg_match(self::KEY_PATTERN, $key) !== 1) {
                $errors["categories.$index.key"] = 'Small letters, digits and _ (up to 32)';
            } elseif (in_array($key, array_column($categories, 'key'), true)) {
                $errors["categories.$index.key"] = 'Used twice';
            }
            if ($category['label'] === '' && !in_array($key, self::DEFAULT_CATEGORIES, true)) {
                $errors["categories.$index.label"] = 'A name is required';
            }
            $categories[] = $category;
        }
        $categoryKeys = array_column($categories, 'key');
        $stored = array_column(self::services($current), 'script', 'key');
        $services = [];
        $serviceRows = is_array($input['services'] ?? null) ? array_values($input['services']) : [];
        if (count($serviceRows) > self::MAX_SERVICES) {
            $errors['services'] = 'At most ' . self::MAX_SERVICES . ' services';
        }
        $taken = [...$categoryKeys, ...array_column(self::BUILT_IN, 'key')];
        foreach (array_slice($serviceRows, 0, self::MAX_SERVICES) as $index => $row) {
            $row = is_array($row) ? $row : [];
            $service = self::service($row);
            if (preg_match(self::KEY_PATTERN, $service['key']) !== 1 || in_array($service['key'], $taken, true)) {
                $errors["services.$index.key"] = 'A key of small letters, digits and _ that no category or other service has';
            }
            if ($service['name'] === '') {
                $errors["services.$index.name"] = 'A name is required';
            }
            if (!in_array($service['category'], $categoryKeys, true)) {
                $errors["services.$index.category"] = 'Choose one of the categories';
            }
            $service['script'] = $allowScripts ? substr(is_string($row['script'] ?? null) ? $row['script'] : '', 0, self::MAX_SCRIPT_BYTES) : (string) ($stored[$service['key']] ?? '');
            $taken[] = $service['key'];
            $services[] = $service;
        }
        $next = [...$current, 'position' => $position, 'categories' => $categories, 'services' => $services];
        if ($categories !== $current['categories'] || $services !== $current['services']) {
            $next['consent_version'] = (int) $current['consent_version'] + 1;
        }

        return $next;
    }

    /**
     * @param Settings $current
     * @param array<mixed> $input
     * @param array<string, string> $errors
     * @return Settings
     */
    private static function updateCompliance(array $current, array $input, array &$errors): array
    {
        $mode = $input['mode'] ?? '';
        if (!in_array($mode, self::MODES, true)) {
            $errors['mode'] = 'Choose opt-in or opt-out';
        }
        $days = self::int($input, 'cookie_days', 1, self::MAX_COOKIE_DAYS, $errors);
        $age = self::int($input, 'minimum_age', 13, 18, $errors);

        return [
            ...$current,
            'enabled' => ($input['enabled'] ?? true) === true,
            'mode' => $mode,
            'respect_gpc' => ($input['respect_gpc'] ?? false) === true,
            'consent_mode' => ($input['consent_mode'] ?? false) === true,
            'block_external' => ($input['block_external'] ?? false) === true,
            'block_fail_open' => ($input['block_fail_open'] ?? false) === true,
            'cookie_days' => $days,
            'minimum_age' => $age,
            'consent_version' => (int) $current['consent_version'] + (($input['reconsent'] ?? false) === true ? 1 : 0),
        ];
    }

    /**
     * @param Settings $current
     * @param array<mixed> $input
     * @param array<string, string> $errors
     * @return Settings
     */
    private static function updateContacts(array $current, array $input, array &$errors): array
    {
        $next = $current;
        foreach (['controller' => ['name', 'address', 'email', 'phone'], 'dpo' => ['name', 'email', 'phone'], 'authority' => ['name', 'url']] as $group => $fields) {
            $values = is_array($input[$group] ?? null) ? $input[$group] : [];
            foreach ($fields as $field) {
                $value = self::text($values[$field] ?? '', $field === 'address' ? 300 : 200);
                if ($value !== '' && $field === 'email' && filter_var($value, FILTER_VALIDATE_EMAIL) === false) {
                    $errors["$group.$field"] = 'Enter a valid e-mail address';
                }
                if ($value !== '' && $field === 'url' && preg_match('~^https://\S+$~', $value) !== 1) {
                    $errors["$group.$field"] = 'An https:// address';
                }
                $next[$group][$field] = $value;
            }
        }
        $emails = is_array($input['notify_emails'] ?? null) ? $input['notify_emails'] : [];
        $next['notify_emails'] = [];
        foreach (array_slice($emails, 0, self::MAX_NOTIFY_EMAILS) as $index => $email) {
            $email = self::text($email, 254);
            if ($email === '') {
                continue;
            }
            if (filter_var($email, FILTER_VALIDATE_EMAIL) === false) {
                $errors["notify_emails.$index"] = 'Enter a valid e-mail address';
            }
            $next['notify_emails'][] = $email;
        }

        return $next;
    }

    /**
     * @param Settings $current
     * @param array<mixed> $input
     * @param array<string, string> $errors
     * @return Settings
     */
    private static function updateRetention(array $current, array $input, array &$errors): array
    {
        $inactive = $input['inactive_account_months'] ?? null;

        return [
            ...$current,
            'consent_months' => self::int($input, 'consent_months', 1, 120, $errors),
            'closed_request_months' => self::int($input, 'closed_request_months', 1, 120, $errors),
            'inactive_account_months' => $inactive === null || $inactive === '' ? null : self::int($input, 'inactive_account_months', 1, 120, $errors),
            'inactive_warning_days' => self::int($input, 'inactive_warning_days', 1, 90, $errors),
        ];
    }

    /**
     * @param array<mixed> $input
     * @param array<string, string> $errors
     */
    private static function int(array $input, string $field, int $min, int $max, array &$errors): int
    {
        $value = $input[$field] ?? null;
        if (!is_int($value) || $value < $min || $value > $max) {
            $errors[$field] = "A whole number from $min to $max";

            return $min;
        }

        return $value;
    }

    /**
     * @param array<mixed> $rows
     * @return list<Category>
     */
    private static function cleanCategories(array $rows): array
    {
        $categories = [['key' => 'necessary', 'label' => '', 'description' => '']];
        foreach (array_slice($rows, 0, self::MAX_CATEGORIES) as $row) {
            $row = is_array($row) ? $row : [];
            $key = self::text($row['key'] ?? '', 32);
            $category = ['key' => $key, 'label' => self::text($row['label'] ?? '', 80), 'description' => self::text($row['description'] ?? '', 500)];
            if ($key === 'necessary') {
                $categories[0] = $category;
            } elseif (preg_match(self::KEY_PATTERN, $key) === 1 && !in_array($key, array_column($categories, 'key'), true)) {
                $categories[] = $category;
            }
        }

        return $categories;
    }

    /**
     * @param array<mixed> $rows
     * @param list<string> $categoryKeys
     * @return list<Service>
     */
    private static function cleanServices(array $rows, array $categoryKeys): array
    {
        $services = [];
        foreach (array_slice($rows, 0, self::MAX_SERVICES) as $row) {
            $service = self::service(is_array($row) ? $row : []);
            $service['script'] = substr(is_array($row) && is_string($row['script'] ?? null) ? $row['script'] : '', 0, self::MAX_SCRIPT_BYTES);
            if (preg_match(self::KEY_PATTERN, $service['key']) === 1 && $service['name'] !== '' && in_array($service['category'], $categoryKeys, true)) {
                $services[] = $service;
            }
        }

        return $services;
    }

    /**
     * @param array<mixed> $row
     * @return Service script empty
     */
    private static function service(array $row): array
    {
        return [
            'key' => self::text($row['key'] ?? '', 32),
            'name' => self::text($row['name'] ?? '', 80),
            'category' => self::text($row['category'] ?? '', 32),
            'provider' => self::text($row['provider'] ?? '', 120),
            'purpose' => self::text($row['purpose'] ?? '', 500),
            'duration' => self::text($row['duration'] ?? '', 80),
            // Names, `prefix*` wildcards and URL fragments only: they end up in data attributes and in document.cookie.
            'cookies' => (string) preg_replace('/[^A-Za-z0-9_\-*,.]/', '', self::text($row['cookies'] ?? '', 500)),
            'block' => (string) preg_replace('/[^A-Za-z0-9_\-.\/,]/', '', self::text($row['block'] ?? '', 500)),
            'script' => '',
        ];
    }

    /** One line of plain text, trimmed and cut to $max characters. */
    private static function text(mixed $value, int $max): string
    {
        return is_string($value) ? mb_substr(trim((string) preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/', '', $value)), 0, $max) : '';
    }
}
