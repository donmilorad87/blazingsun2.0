<?php

declare(strict_types=1);

namespace BlazingSun\Api\Gdpr;

use BlazingSun\Api\Page\PageView;
use Closure;
use Twig\Markup;

/**
 * What the public page needs of the GDPR module: the cookie banner and dialog (templates/gdpr/banner.html.twig),
 * the cookie declaration (templates/gdpr/declaration.html.twig), the Consent Mode default printed first in <head>,
 * and the blocking of what needs consent in the finished HTML (ScriptBlocker).
 *
 * Every text is a label of the admin portal (scope "gdpr", per language); an empty one is the English text here.
 *
 * @phpstan-import-type Settings from GdprSettings
 */
final class GdprPage
{
    /** label => [what the admin portal calls it, the English text] */
    public const array TEXTS = [
        'banner_text' => ['Cookie banner: text', 'We use cookies to make this site work and, with your permission, to remember your preferences and measure how the site is used.'],
        'notice_label' => ['Cookie banner: name (screen readers)', 'Cookie notice'],
        'privacy_link' => ['Cookie banner: link to the privacy policy', 'Privacy policy'],
        'options' => ['Button: options', 'Options'],
        'reject_all' => ['Button: reject all', 'Reject all'],
        'reject_optout' => ['Button: reject all, in opt-out mode', 'Do not sell or share my personal information'],
        'accept_all' => ['Button: accept all', 'Accept all'],
        'save' => ['Button: save choices', 'Save choices'],
        'save_error' => ['Cookie banner: the choice could not be saved', 'Your choice could not be saved. Please try again.'],
        'back' => ['Button: back', 'Back'],
        'close' => ['Button: close (screen readers)', 'Close'],
        'about' => ['Button: about a category (screen readers, before its name)', 'About'],
        'dialog_title' => ['Cookie options: title', 'Cookie options'],
        'dialog_intro' => ['Cookie options: text', 'Choose which cookies and scripts you allow. You can change this at any time.'],
        'empty_category' => ['Cookie options: a category without services', 'Nothing in this category is in use right now.'],
        'fab_label' => ['Cookie settings button (screen readers)', 'Cookie settings'],
        'embed_text' => ['Held-back content: text', 'This content comes from another site, which may set cookies.'],
        'allow' => ['Held-back content: allow button (before the service name)', 'Allow'],
        'change_choices' => ['Cookie declaration: change button', 'Change your cookie choices'],
        'decl_title' => ['Cookie declaration: title', 'Cookies on this site'],
        'decl_name' => ['Cookie declaration: name column', 'Name'],
        'decl_provider' => ['Cookie declaration: provider column', 'Provider'],
        'decl_purpose' => ['Cookie declaration: purpose column', 'Purpose'],
        'decl_cookies' => ['Cookie declaration: cookies column', 'Cookies'],
        'decl_duration' => ['Cookie declaration: duration column', 'Kept for'],
        'dur_session' => ['Duration: until the browser closes', 'Until you log out or close the browser'],
        'dur_days' => ['Duration: days ({days} is the number)', '{days} days'],
        'dur_removed' => ['Duration: until removed', 'Until you change it'],
        'cat_necessary' => ['Category: necessary', 'Necessary'],
        'cat_necessary_text' => ['Category: necessary, text', 'Needed for the site to work: logging in, security and remembering your cookie choices. They cannot be switched off.'],
        'cat_preferences' => ['Category: preferences', 'Preferences'],
        'cat_preferences_text' => ['Category: preferences, text', 'Remember choices such as the light or dark theme between visits.'],
        'cat_statistics' => ['Category: statistics', 'Statistics'],
        'cat_statistics_text' => ['Category: statistics, text', 'Help us understand how the site is used, so we can improve it.'],
        'cat_marketing' => ['Category: marketing', 'Marketing'],
        'cat_marketing_text' => ['Category: marketing, text', 'Used to show you relevant advertising and to measure advertising campaigns.'],
        'cat_third_party' => ['Category: third-party content', 'Third-party content'],
        'cat_third_party_text' => ['Category: third-party content, text', 'Videos, maps and tools loaded from other companies, which may set their own cookies.'],
        'svc_gdpr_consent' => ['Service: cookie consent', 'Cookie consent'],
        'svc_gdpr_consent_text' => ['Service: cookie consent, purpose', 'Stores your cookie choices.'],
        'svc_session' => ['Service: login session', 'Login session'],
        'svc_session_text' => ['Service: login session, purpose', 'Keeps you logged in. Set only when you log in.'],
        'svc_theme' => ['Service: theme', 'Light / dark theme'],
        'svc_theme_text' => ['Service: theme, purpose', 'Remembers the theme you chose (stored in your browser).'],
        'svc_language' => ['Service: language', 'Language'],
        'svc_language_text' => ['Service: language, purpose', 'Your language is part of the page address: nothing is stored.'],
        'request_link' => ['Privacy policy page: link to the privacy request form', 'Make a privacy request'],
    ];

    private const string SITE = 'Blazing Sun';

    /** @var Settings|null */
    private ?array $settings = null;

    /** @param Closure(): Settings $loadSettings read once, when a page is rendered (a cached page needs nothing) */
    public function __construct(private readonly Closure $loadSettings, private readonly string $siteUrl)
    {
    }

    /** @return array<string, mixed>|null what the templates print; null while the module is switched off */
    public function view(PageView $page): ?array
    {
        $settings = $this->settings();
        if (!$settings['enabled']) {
            return null;
        }
        /** @var array<string, string> $texts */
        $texts = [];
        foreach (self::TEXTS as $key => [, $english]) {
            $text = $page->content->text('gdpr', $key, $page->lang);
            $texts[$key] = $text !== '' ? $text : $english;
        }
        $categories = $this->categories($settings, $texts);
        $map = GdprSettings::categoryServices($settings);
        $snippets = [];
        foreach (GdprSettings::services($settings) as $service) {
            if (trim($service['script']) !== '') {
                // HTML the admin saved for exactly this purpose: printed as it is (necessary) or inert until allowed.
                $snippets[] = ['key' => $service['key'], 'necessary' => $service['category'] === 'necessary', 'script' => new Markup($service['script'], 'UTF-8')];
            }
        }
        $shown = [$texts, $categories, $settings['mode']];

        return [
            'position' => $settings['position'],
            'mode' => $settings['mode'],
            'version' => $settings['consent_version'],
            'days' => $settings['cookie_days'],
            'gpc' => $settings['respect_gpc'],
            'consent_mode' => $settings['consent_mode'],
            'texts' => $texts,
            'reject' => $settings['mode'] === 'optout' ? $texts['reject_optout'] : $texts['reject_all'],
            'categories' => $categories,
            'snippets' => $snippets,
            'map' => json_encode($map, JSON_THROW_ON_ERROR),
            // sha256 of everything the banner and the dialog say: logged with every decision as what was shown.
            'hash' => hash('sha256', json_encode($shown, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE)),
            'consent_script' => $settings['consent_mode'] ? new Markup(self::consentModeScript($map, (int) $settings['consent_version'], $settings['mode'] === 'optout', (bool) $settings['respect_gpc']), 'UTF-8') : null,
        ];
    }

    /** The finished page with everything that needs consent held back. */
    public function block(string $html, PageView $page): string
    {
        $host = strtolower((string) parse_url($this->siteUrl, PHP_URL_HOST));

        return (new ScriptBlocker($this->settings(), $host, [...$page->assets->js, ...$page->assets->css]))->block($html);
    }

    /** @return Settings */
    private function settings(): array
    {
        return $this->settings ??= ($this->loadSettings)();
    }

    /**
     * @param Settings $settings
     * @param array<string, string> $texts
     * @return list<array{key: string, label: string, description: string, necessary: bool, services: list<array<string, string>>}>
     */
    private function categories(array $settings, array $texts): array
    {
        $services = GdprSettings::services($settings);
        $categories = [];
        foreach (GdprSettings::categories($settings) as $category) {
            $key = $category['key'];
            $own = array_values(array_filter($services, static fn (array $service): bool => $service['category'] === $key));
            $categories[] = [
                'key' => $key,
                'label' => $category['label'] !== '' ? $category['label'] : ($texts["cat_$key"] ?? $key),
                'description' => $category['description'] !== '' ? $category['description'] : ($texts["cat_{$key}_text"] ?? ''),
                'necessary' => $key === 'necessary',
                'services' => array_map(fn (array $service): array => [
                    'key' => $service['key'],
                    'name' => $service['name'] !== '' ? $service['name'] : ($texts["svc_{$service['key']}"] ?? $service['key']),
                    'purpose' => $service['purpose'] !== '' ? $service['purpose'] : ($texts["svc_{$service['key']}_text"] ?? ''),
                    'provider' => $service['provider'] !== '' ? $service['provider'] : self::SITE,
                    'duration' => $this->duration($service['duration'], (int) $settings['cookie_days'], $texts),
                    'cookies' => $service['cookies'],
                ], $own),
            ];
        }

        return $categories;
    }

    /** @param array<string, string> $texts */
    private function duration(string $duration, int $days, array $texts): string
    {
        return match ($duration) {
            'cookie_days' => str_replace('{days}', (string) $days, $texts['dur_days']),
            'session' => $texts['dur_session'],
            'until removed' => $texts['dur_removed'],
            default => $duration,
        };
    }

    /**
     * Google Consent Mode v2 (§3.6): the default state, before any other script. A category is granted when the
     * consent cookie (current version) allows the whole of it; in opt-out mode, before any choice, everything is,
     * unless the browser sends Global Privacy Control. The values are JSON made here (no visitor input).
     *
     * @param array<string, list<string>> $map
     */
    private static function consentModeScript(array $map, int $version, bool $optOut, bool $gpc): string
    {
        $json = json_encode(['map' => $map, 'version' => 'v' . $version, 'optout' => $optOut, 'gpc' => $gpc], JSON_THROW_ON_ERROR | JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT);

        return 'window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}(function(s){var c=document.cookie.match(/(?:^|;\s*)gdpr_consent=([^;]*)/),p=c?decodeURIComponent(c[1]).split("~"):[],k=p.length===5&&p[0]===s.version?(p[3]?p[3].split("."):[]):null,'
            . 'all=k===null&&s.optout&&!(s.gpc&&navigator.globalPrivacyControl===true);function g(x){var v=s.map[x]||[];return all||(k!==null&&(v.length?v.every(function(y){return k.indexOf(y)>=0}):k.indexOf(x)>=0))?"granted":"denied"}'
            . 'gtag("consent","default",{ad_storage:g("marketing"),ad_user_data:g("marketing"),ad_personalization:g("marketing"),analytics_storage:g("statistics"),functionality_storage:g("preferences"),personalization_storage:g("preferences"),security_storage:"granted",wait_for_update:500})})(' . $json . ');';
    }
}
